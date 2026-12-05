import example from '../data/series.example.json';
import { TEST_UPDATED_AT, toFirestore } from '../testing/fakes';
import { makeContent, makeSeries, makeSeriesData } from '../testing/series-data';
import { ContentError } from './content-error';
import {
  IMAGE_PATH_PATTERN,
  catalogFromContent,
  parseCatalog,
  parseSeasons,
  validateCatalogDoc,
  validateSeasonDoc,
  validateSeriesDoc,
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

describe('Firestore documents', () => {
  const series = (data: Record<string, unknown> = {}) => ({
    title: 'Mi Serie',
    subtitle: '',
    synopsis: '',
    image: '',
    backdrop: '',
    seasonCount: 1,
    episodeCount: 2,
    updatedAt: TEST_UPDATED_AT,
    ...data,
  });
  const episode = (data: Record<string, unknown> = {}) => ({
    number: 1,
    title: '',
    driveLink: '',
    image: '',
    ...data,
  });
  const season = (data: Record<string, unknown> = {}) => ({
    number: 1,
    title: '',
    image: '',
    episodes: [episode(), episode({ number: 2 })],
    updatedAt: TEST_UPDATED_AT,
    ...data,
  });

  describe('validateCatalogDoc', () => {
    it('accepts a title, with or without updatedAt', () => {
      expect(validateCatalogDoc({ title: 'Mi Sitio', updatedAt: TEST_UPDATED_AT })).toEqual([]);
      expect(validateCatalogDoc({ title: '' })).toEqual([]);
    });

    it.each([
      [null, 'settings/catalog: not an object'],
      [{}, 'settings/catalog: missing "title"'],
      [{ title: 1 }, 'settings/catalog: "title" is not text'],
      [{ title: 'x'.repeat(201) }, 'settings/catalog: "title" is longer than 200 characters'],
      [{ title: '', admin: true }, 'settings/catalog: unexpected "admin"'],
      [{ title: '', updatedAt: 'ayer' }, 'settings/catalog: "updatedAt" is not a timestamp'],
    ])('rejects %j', (value, problem) => {
      expect(validateCatalogDoc(value)).toEqual([problem]);
    });
  });

  describe('validateSeriesDoc', () => {
    it('accepts a valid document', () => {
      expect(validateSeriesDoc('mi-serie', series())).toEqual([]);
      expect(
        validateSeriesDoc(
          'serie-2',
          series({ image: 'images/series/a.webp', backdrop: 'https://example.com/b.webp' }),
        ),
      ).toEqual([]);
    });

    it.each(['Mi-Serie', 'mi_serie', '-mi', 'mi--serie', '', 'a'.repeat(65)])(
      'rejects the id %j',
      (id) => {
        expect(validateSeriesDoc(id, series())).toEqual([`series/${id}: invalid id`]);
      },
    );

    it.each([
      [{ title: '  ' }, 'empty "title"'],
      [{ title: 3 }, '"title" is not text'],
      [{ subtitle: 'x'.repeat(201) }, '"subtitle" is longer than 200 characters'],
      [{ synopsis: 'x'.repeat(2001) }, '"synopsis" is longer than 2000 characters'],
      [{ image: '/images/a.webp' }, 'invalid "image"'],
      [{ image: 'img/a.webp' }, 'invalid "image"'],
      [{ backdrop: 'http://example.com/a.webp' }, 'invalid "backdrop"'],
      [{ seasonCount: -1 }, '"seasonCount" is not an integer from 0 to 100000'],
      [{ episodeCount: 1.5 }, '"episodeCount" is not an integer from 0 to 100000'],
      [{ episodeCount: '2' }, '"episodeCount" is not an integer from 0 to 100000'],
      [{ updatedAt: null }, '"updatedAt" is not a timestamp'],
      [{ extra: '' }, 'unexpected "extra"'],
    ])('rejects %j', (change, problem) => {
      expect(validateSeriesDoc('mi-serie', series(change))).toEqual([
        `series/mi-serie: ${problem}`,
      ]);
    });

    it('requires every field', () => {
      const { subtitle: _subtitle, updatedAt: _updatedAt, ...rest } = series();
      expect(validateSeriesDoc('mi-serie', rest)).toEqual([
        'series/mi-serie: missing "subtitle"',
        'series/mi-serie: missing "updatedAt"',
      ]);
    });
  });

  describe('validateSeasonDoc', () => {
    const label = 'series/mi-serie/seasons/1';

    it('accepts a valid document, also without episodes', () => {
      expect(validateSeasonDoc('mi-serie', '1', season())).toEqual([]);
      expect(validateSeasonDoc('mi-serie', '12', season({ number: 12, episodes: [] }))).toEqual([]);
    });

    it.each(['0', '01', 'uno', '10000', ''])('rejects the id %j', (id) => {
      expect(validateSeasonDoc('mi-serie', id, season())).toContain(
        `series/mi-serie/seasons/${id}: invalid id`,
      );
    });

    it('rejects a number that does not match the id', () => {
      expect(validateSeasonDoc('mi-serie', '2', season())).toEqual([
        'series/mi-serie/seasons/2: "number" does not match the document id',
      ]);
    });

    it.each([
      [{ number: 0 }, '"number" is not a positive integer'],
      [{ episodes: {} }, '"episodes" is not a list'],
      [{ image: 'C:/a.webp' }, 'invalid "image"'],
      [{ title: 'x'.repeat(201) }, '"title" is longer than 200 characters'],
      [{ episodes: [episode(), episode()] }, 'repeated episode 1'],
    ])('rejects %j', (change, problem) => {
      expect(validateSeasonDoc('mi-serie', '1', season(change))).toContain(`${label}: ${problem}`);
    });

    it.each([
      [episode({ driveLink: 'https://example.com/v' }), 'invalid "driveLink"'],
      [episode({ image: '../a.webp' }), 'invalid "image"'],
      [episode({ number: 10000 }), '"number" is above 9999'],
      [episode({ title: 'x'.repeat(201) }), '"title" is longer than 200 characters'],
      [episode({ code: 'S01E01' }), 'unexpected "code"'],
    ])('rejects the episode %j', (item, problem) => {
      const value = season({ episodes: [item] });
      expect(validateSeasonDoc('mi-serie', '1', value)).toEqual([expect.stringContaining(problem)]);
    });

    it('rejects more than 500 episodes', () => {
      const episodes = Array.from({ length: 501 }, (_, index) => episode({ number: index + 1 }));
      expect(validateSeasonDoc('mi-serie', '1', season({ episodes }))).toEqual([
        `${label}: more than 500 episodes`,
      ]);
    });
  });

  describe('parseCatalog', () => {
    it('orders the series by id and uses the catalog title', () => {
      const catalog = parseCatalog({ title: 'Mi Sitio' }, [
        { id: 'zeta', data: series({ title: 'Zeta' }) },
        { id: 'alfa', data: series({ title: 'Alfa', episodeCount: 0 }) },
      ]);
      expect(catalog.title).toBe('Mi Sitio');
      expect(catalog.series).toEqual([
        {
          id: 'alfa',
          title: 'Alfa',
          subtitle: '',
          synopsis: '',
          image: '',
          backdrop: '',
          seasonCount: 1,
          episodeCount: 0,
        },
        expect.objectContaining({ id: 'zeta', title: 'Zeta' }),
      ]);
    });

    it('works without settings/catalog', () => {
      expect(parseCatalog(undefined, [{ id: 'a', data: series() }]).title).toBe('');
    });

    it('lists every problem', () => {
      expect(() =>
        parseCatalog({ title: 1 }, [
          { id: 'ok', data: series() },
          { id: 'MAL', data: series({ title: '' }) },
        ]),
      ).toThrowError(
        expect.objectContaining({
          reason: 'invalid',
          message: expect.stringMatching(
            /settings\/catalog: "title" is not text\n- series\/MAL: invalid id\n- series\/MAL: empty "title"/,
          ),
        }),
      );
    });
  });

  describe('parseSeasons', () => {
    it('returns the entries without updatedAt', () => {
      expect(parseSeasons('mi-serie', [{ id: '1', data: season() }])).toEqual([
        { number: 1, title: '', image: '', episodes: [episode(), episode({ number: 2 })] },
      ]);
    });

    it('rejects an invalid season', () => {
      expect(() => parseSeasons('mi-serie', [{ id: '1', data: season({ number: 2 }) }])).toThrow(
        ContentError,
      );
    });
  });

  describe('catalogFromContent', () => {
    it('counts only seasons with episodes and keeps the content order', () => {
      const data = makeContent(
        [
          {
            id: 'b',
            title: 'B',
            backdrop: 'images/b.webp',
            seasons: [
              { number: 1, episodes: [1, 2] },
              { number: 2, episodes: [] },
              { number: 3, episodes: [1] },
            ],
          },
          { id: 'a', title: 'A' },
        ],
        'Sitio',
      );
      const { catalog, seasons } = catalogFromContent(data);
      expect(catalog.title).toBe('Sitio');
      expect(catalog.series.map((s) => [s.id, s.backdrop, s.seasonCount, s.episodeCount])).toEqual([
        ['b', 'images/b.webp', 2, 3],
        ['a', '', 0, 0],
      ]);
      expect(seasons.get('b')).toHaveLength(3);
      expect(seasons.get('a')).toEqual([]);
    });

    it('matches what the new documents would hold', () => {
      const data = makeContent([{ id: 'x', title: 'X', seasons: [{ number: 1, episodes: [1] }] }]);
      const fixture = toFirestore(data);
      expect(fixture.series.flatMap((doc) => validateSeriesDoc(doc.id, doc.data))).toEqual([]);
      expect(parseCatalog(fixture.settings, fixture.series)).toEqual({
        ...catalogFromContent(data).catalog,
      });
    });
  });
});
