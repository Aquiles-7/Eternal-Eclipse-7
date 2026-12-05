import example from '../data/series.example.json';
import { makeContent, makeSeries, makeSeriesData } from '../testing/series-data';
import { ContentError } from './content-error';
import {
  IMAGE_PATH_PATTERN,
  SERIES_ID_PATTERN,
  findRepeatedNumbers,
  legacySeriesId,
  parseSeriesContent,
  validateSeriesData,
} from './series-content';

function problems(value: unknown): string[] {
  return validateSeriesData(value);
}

function withSeason(season: Record<string, unknown>): unknown {
  return { series: [{ ...makeSeries(), seasons: [season] }] };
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
    const data = makeContent([{ seasons: [{ number: 2, episodes: [16] }] }], 'Mi Sitio');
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
      parseSeriesContent('{"series": [{}]}');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ContentError);
      expect((error as ContentError).reason).toBe('invalid');
      expect((error as ContentError).message).toContain('series[0]: missing "title"');
    }
  });
});

describe('validateSeriesData', () => {
  it('accepts valid content', () => {
    const data = makeContent([
      {
        id: 'uno',
        seasons: [
          {
            number: 1,
            episodes: [1, { number: 2, driveLink: 'https://drive.google.com/file/d/a/view' }],
          },
          { number: 2, image: 'https://example.com/a.jpg' },
        ],
      },
      { id: 'serie-2', image: 'images/series/dos.webp' },
    ]);
    expect(problems(data)).toEqual([]);
  });

  it('accepts a root "title", also empty, and its absence', () => {
    expect(problems(makeContent([{}], 'Mi Sitio'))).toEqual([]);
    expect(problems(makeContent([{}], ''))).toEqual([]);
    expect(problems(makeContent([{}]))).toEqual([]);
    expect(problems({ ...makeContent([{}]), title: 3 })).toEqual(['root: "title" is not text']);
  });

  it.each([null, [], 'text'])('rejects a root that is not an object: %j', (value) => {
    expect(problems(value)).toEqual(['root: not an object']);
  });

  it('requires the list of series and nothing else', () => {
    expect(problems({ extra: 1 })).toEqual(['root: missing "series"', 'root: unexpected "extra"']);
    expect(problems({ series: 3 })).toEqual(['series: not a list']);
    expect(problems({ series: [] })).toEqual(['series: empty list']);
  });

  it('accepts an optional "backdrop" per series and checks it', () => {
    expect(problems(makeContent([{ backdrop: 'images/series/fondo.webp' }]))).toEqual([]);
    expect(problems(makeContent([{ backdrop: '' }]))).toEqual([]);
    expect(problems({ series: [{ ...makeSeries(), backdrop: '/a.webp' }] })).toEqual([
      'series "serie": invalid "backdrop"',
    ]);
    expect(problems({ series: [{ ...makeSeries(), backdrop: 1 }] })).toEqual([
      'series "serie": "backdrop" is not text',
    ]);
  });

  it('checks each series', () => {
    expect(
      problems({
        series: [
          { ...makeSeries(), id: 'mi-serie', title: ' ', subtitle: 1, image: '/a.webp' },
          'oops',
        ],
      }),
    ).toEqual([
      'series "mi-serie": "subtitle" is not text',
      'series "mi-serie": invalid "image"',
      'series "mi-serie": empty "title"',
      'series[1]: not an object',
    ]);
    expect(problems({ series: [{ ...makeSeries(), seasons: {} }] })).toEqual([
      'series "serie": "seasons" is not a list',
    ]);
  });

  it.each(['', 'Mi Serie', 'mi_serie', '-serie', 'serie-', 'a--b', 'ñandú'])(
    'rejects the series id %j',
    (id) => {
      expect(problems({ series: [{ ...makeSeries(), id }] })).toEqual(['series[0]: invalid "id"']);
    },
  );

  it('checks seasons', () => {
    expect(problems(withSeason({ ...season, number: 0, color: 'red' }))).toEqual([
      'series "serie", seasons[0]: unexpected "color"',
      'series "serie", seasons[0]: "number" is not a positive integer',
    ]);
    expect(problems(withSeason({ ...season, number: 3, episodes: null }))).toEqual([
      'series "serie", season 3: "episodes" is not a list',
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
      'series "serie", S02E16: invalid "driveLink"',
      'series "serie", season 2, episodes[1]: "title" is not text',
      'series "serie", season 2, episodes[1]: "number" is not a positive integer',
      'series "serie", season 2, episodes[2]: not an object',
    ]);
  });

  it('reports repeated ids and numbers', () => {
    const data = makeContent([
      {
        id: 'uno',
        seasons: [
          { number: 1, episodes: [3, 3] },
          { number: 1, episodes: [1] },
        ],
      },
      { id: 'uno' },
      { id: 'dos', seasons: [{ number: 1, episodes: [3] }] },
    ]);
    expect(problems(data)).toEqual([
      'series "uno": repeated id',
      'series "uno", season 1: repeated number',
      'series "uno", S01E03: repeated number',
    ]);
  });

  it('allows the same numbers in different series', () => {
    const seasons = [{ number: 1, episodes: [1] }];
    expect(
      problems(
        makeContent([
          { id: 'uno', seasons },
          { id: 'dos', seasons },
        ]),
      ),
    ).toEqual([]);
  });
});

describe('old single-series format', () => {
  const series = { title: 'Mi Serie Ñandú', subtitle: '', synopsis: 'Sinopsis', image: '' };
  const seasons = [{ number: 1, title: '', image: '', episodes: [{ ...episode, number: 2 }] }];

  it('is still accepted and becomes a list with one series', () => {
    expect(parseSeriesContent(JSON.stringify({ series, seasons }))).toEqual({
      series: [{ id: 'mi-serie-nandu', ...series, seasons }],
    });
  });

  it('keeps an explicit id, a root title and a backdrop', () => {
    const old = { title: 'Sitio', series: { ...series, id: 'propia', backdrop: '' }, seasons };
    expect(parseSeriesContent(JSON.stringify(old))).toEqual({
      title: 'Sitio',
      series: [{ ...series, id: 'propia', backdrop: '', seasons }],
    });
  });

  it('is validated like the current format', () => {
    expect(
      problems({ series: { ...series, title: '' }, seasons: [{ ...season, number: 0 }] }),
    ).toEqual([
      'series "serie": empty "title"',
      'series "serie", seasons[0]: "number" is not a positive integer',
    ]);
    expect(problems({ series, extra: 1 })).toEqual([
      'root: missing "seasons"',
      'root: unexpected "extra"',
    ]);
  });
});

describe('legacySeriesId', () => {
  it.each([
    ['Mi Serie', 'mi-serie'],
    ['  Ñandú: el regreso!  ', 'nandu-el-regreso'],
    ['Serie 2', 'serie-2'],
    ['¿?', 'serie'],
    [undefined, 'serie'],
  ])('turns %j into %j', (title, id) => {
    expect(legacySeriesId(title)).toBe(id);
  });
});

describe('findRepeatedNumbers', () => {
  it('finds nothing when every number is unique', () => {
    const [{ seasons }] = makeSeriesData([
      { number: 1, episodes: [1, 2] },
      { number: 2, episodes: [1, 2] },
    ]).series;
    expect(findRepeatedNumbers(seasons)).toEqual([]);
  });

  it('names a repeated season', () => {
    const [{ seasons }] = makeSeriesData([
      { number: 2, episodes: [1] },
      { number: 3, episodes: [1] },
      { number: 2, episodes: [5] },
    ]).series;
    expect(findRepeatedNumbers(seasons)).toEqual(['season 2']);
  });

  it('names a repeated episode by its code', () => {
    const [{ seasons }] = makeSeriesData([
      { number: 1, episodes: [16, 17, 16, 16] },
      { number: 2, episodes: [3, 4, 4] },
    ]).series;
    expect(findRepeatedNumbers(seasons)).toEqual(['S01E16', 'S02E04']);
  });
});

describe('SERIES_ID_PATTERN', () => {
  it.each(['serie', 'mi-serie', 'serie-2', '2025'])('accepts "%s"', (id) => {
    expect(id).toMatch(SERIES_ID_PATTERN);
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
