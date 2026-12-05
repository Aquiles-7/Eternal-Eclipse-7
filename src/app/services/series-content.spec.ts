import example from '../data/series.example.json';
import { makeSeriesData } from '../testing/series-data';
import { ContentError } from './content-error';
import {
  IMAGE_PATH_PATTERN,
  findRepeatedNumbers,
  parseSeriesContent,
  validateSeriesData,
} from './series-content';

function problems(value: unknown): string[] {
  return validateSeriesData(value);
}

function withSeason(season: Record<string, unknown>): unknown {
  return { series: makeSeriesData([]).series, seasons: [season] };
}

const season = { number: 1, title: '', image: '', episodes: [] };
const episode = { number: 1, title: '', driveLink: '', image: '' };

describe('series.example.json', () => {
  it('is valid content', () => {
    expect(parseSeriesContent(JSON.stringify(example))).toEqual(example);
  });
});

describe('parseSeriesContent', () => {
  it('parses a valid JSON string', () => {
    const data = makeSeriesData([{ number: 2, episodes: [16] }], { title: 'Mi Serie' });
    expect(parseSeriesContent(JSON.stringify(data))).toEqual(data);
  });

  it.each([undefined, null, 42, {}])('rejects a "data" that is not a string: %j', (raw) => {
    expect(() => parseSeriesContent(raw)).toThrow(ContentError);
    expect(() => parseSeriesContent(raw)).toThrow('"data" is not a string');
  });

  it('rejects invalid JSON', () => {
    expect(() => parseSeriesContent('{ nope')).toThrow('not valid JSON');
  });

  it('rejects invalid content with reason "invalid" and the problems found', () => {
    try {
      parseSeriesContent('{"series": {}, "seasons": []}');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ContentError);
      expect((error as ContentError).reason).toBe('invalid');
      expect((error as ContentError).message).toContain('series: missing "title"');
    }
  });
});

describe('validateSeriesData', () => {
  it('accepts valid content', () => {
    const data = makeSeriesData([
      {
        number: 1,
        episodes: [1, { number: 2, driveLink: 'https://drive.google.com/file/d/a/view' }],
      },
      { number: 2, image: 'https://example.com/a.jpg' },
    ]);
    expect(problems(data)).toEqual([]);
  });

  it.each([null, [], 'text'])('rejects a root that is not an object: %j', (value) => {
    expect(problems(value)).toEqual(['root: not an object']);
  });

  it('requires both blocks and nothing else', () => {
    expect(problems({ extra: 1 })).toEqual([
      'root: missing "seasons"',
      'root: missing "series"',
      'root: unexpected "extra"',
    ]);
  });

  it('checks the series block', () => {
    expect(
      problems({
        series: { title: ' ', subtitle: 1, synopsis: '', image: '/a.webp' },
        seasons: [],
      }),
    ).toEqual([
      'series: "subtitle" is not text',
      'series: empty "title"',
      'series: invalid "image"',
    ]);
    expect(problems({ series: [], seasons: [] })).toEqual(['series: not an object']);
  });

  it('checks seasons', () => {
    expect(problems({ series: makeSeriesData([]).series, seasons: {} })).toEqual([
      'seasons: not a list',
    ]);
    expect(problems(withSeason({ ...season, number: 0, color: 'red' }))).toEqual([
      'seasons[0]: unexpected "color"',
      'seasons[0]: "number" is not a positive integer',
    ]);
    expect(problems(withSeason({ ...season, number: 3, episodes: null }))).toEqual([
      'season 3: "episodes" is not a list',
    ]);
  });

  it('checks episodes and names them by code', () => {
    const value = withSeason({
      ...season,
      number: 2,
      episodes: [
        { ...episode, number: 16, driveLink: 'https://example.com/v.mp4' },
        { ...episode, number: 1.5, title: 3 },
        'oops',
      ],
    });
    expect(problems(value)).toEqual([
      'S02E16: invalid "driveLink"',
      'season 2, episodes[1]: "title" is not text',
      'season 2, episodes[1]: "number" is not a positive integer',
      'season 2, episodes[2]: not an object',
    ]);
  });

  it('reports repeated numbers', () => {
    const data = makeSeriesData([
      { number: 1, episodes: [3, 3] },
      { number: 1, episodes: [1] },
    ]);
    expect(problems(data)).toEqual(['season 1: repeated number', 'S01E03: repeated number']);
  });
});

describe('findRepeatedNumbers', () => {
  it('finds nothing when every number is unique', () => {
    const { seasons } = makeSeriesData([
      { number: 1, episodes: [1, 2] },
      { number: 2, episodes: [1, 2] },
    ]);
    expect(findRepeatedNumbers(seasons)).toEqual([]);
  });

  it('names a repeated season', () => {
    const { seasons } = makeSeriesData([
      { number: 2, episodes: [1] },
      { number: 3, episodes: [1] },
      { number: 2, episodes: [5] },
    ]);
    expect(findRepeatedNumbers(seasons)).toEqual(['season 2']);
  });

  it('names a repeated episode by its code', () => {
    const { seasons } = makeSeriesData([
      { number: 1, episodes: [16, 17, 16, 16] },
      { number: 2, episodes: [3, 4, 4] },
    ]);
    expect(findRepeatedNumbers(seasons)).toEqual(['S01E16', 'S02E04']);
  });
});

describe('IMAGE_PATH_PATTERN', () => {
  it.each(['', 'images/seasons/s01.webp', 'https://example.com/a.jpg'])('accepts "%s"', (path) => {
    expect(path).toMatch(IMAGE_PATH_PATTERN);
  });

  it.each(['/images/a.webp', 'http://example.com/a.jpg', 'data:image/png;base64,x', 'a b.webp'])(
    'rejects "%s"',
    (path) => {
      expect(path).not.toMatch(IMAGE_PATH_PATTERN);
    },
  );
});
