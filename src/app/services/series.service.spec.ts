import { TestBed } from '@angular/core/testing';
import { SeriesData } from '../models/series.model';
import { FakeAuthBackend, provideFakeSession } from '../testing/fakes';
import { makeContent, makeSeries, makeSeriesData } from '../testing/series-data';
import { AuthService } from './auth.service';
import { ContentError } from './content-error';
import {
  SERIES_SOURCE,
  SeriesService,
  adjacentEpisodes,
  buildSeasons,
  buildSeries,
  episodeCode,
  seasonTitle,
  siteTitle,
  toEpisode,
} from './series.service';

describe('episodeCode', () => {
  it.each([
    [2, 16, 'S02E16'],
    [1, 1, 'S01E01'],
    [10, 5, 'S10E05'],
    [100, 123, 'S100E123'],
  ])('builds the code for season %i, episode %i', (season, episode, code) => {
    expect(episodeCode(season, episode)).toBe(code);
  });
});

describe('toEpisode', () => {
  it('builds the code and name from the numbers', () => {
    const entry = { number: 16, title: 'Piloto', driveLink: 'link', image: 'img.webp' };
    expect(toEpisode(entry, 2, { id: 'mi-serie', title: 'Mi Serie' })).toEqual({
      seriesId: 'mi-serie',
      seasonNumber: 2,
      episodeNumber: 16,
      code: 'S02E16',
      name: 'Mi Serie - S02E16',
      title: 'Piloto',
      driveLink: 'link',
      image: 'img.webp',
    });
  });
});

describe('buildSeasons', () => {
  it('leaves out seasons without episodes', () => {
    const series = makeSeries({
      seasons: [
        { number: 1, episodes: [1] },
        { number: 2, title: 'Vacía' },
      ],
    });
    expect(buildSeasons(series.seasons, series).map((s) => s.number)).toEqual([1]);
  });
});

describe('buildSeries', () => {
  it('keeps the content order and leaves out series without episodes', () => {
    const { series } = makeContent([
      { id: 'b', seasons: [{ number: 1, episodes: [1] }] },
      { id: 'vacia', seasons: [{ number: 1 }] },
      { id: 'a', seasons: [{ number: 1, episodes: [1] }] },
    ]);
    expect(buildSeries(series).map((s) => s.id)).toEqual(['b', 'a']);
  });

  it('uses an empty backdrop when the content has none', () => {
    const { series } = makeContent([
      { id: 'con', backdrop: 'images/series/con.webp', seasons: [{ number: 1, episodes: [1] }] },
      { id: 'sin', seasons: [{ number: 1, episodes: [1] }] },
    ]);
    expect(buildSeries(series).map((s) => s.backdrop)).toEqual(['images/series/con.webp', '']);
  });

  it('finds the first and latest episode of each series', () => {
    const { series } = makeContent([
      {
        seasons: [
          { number: 3, episodes: [2, 7] },
          { number: 1, title: 'Vacía' },
          { number: 2, episodes: [5, 4] },
        ],
      },
    ]);
    const [built] = buildSeries(series);
    expect(built.firstEpisode.code).toBe('S02E04');
    expect(built.latestEpisode.code).toBe('S03E07');
  });
});

describe('adjacentEpisodes', () => {
  const [series] = buildSeries(
    makeContent([
      {
        seasons: [
          { number: 3, episodes: [1] },
          { number: 1, episodes: [2, 1] },
          { number: 2, title: 'Vacía' },
        ],
      },
    ]).series,
  );
  const codes = (seasonNumber: number, episodeNumber: number) => {
    const { previous, next } = adjacentEpisodes(series, { seasonNumber, episodeNumber });
    return [previous?.code, next?.code];
  };

  it('follows season and episode order', () => {
    expect(codes(1, 1)).toEqual([undefined, 'S01E02']);
  });

  it('crosses season boundaries, skipping seasons without episodes', () => {
    expect(codes(1, 2)).toEqual(['S01E01', 'S03E01']);
    expect(codes(3, 1)).toEqual(['S01E02', undefined]);
  });

  it('has no neighbours for a single episode or an unknown one', () => {
    const [single] = buildSeries(makeContent([{ seasons: [{ number: 1, episodes: [1] }] }]).series);
    expect(adjacentEpisodes(single, { seasonNumber: 1, episodeNumber: 1 })).toEqual({});
    expect(adjacentEpisodes(series, { seasonNumber: 2, episodeNumber: 1 })).toEqual({});
  });
});

describe('siteTitle', () => {
  it('uses the root title when present', () => {
    expect(siteTitle(makeContent([{ title: 'Serie' }], ' Mi Sitio '))).toBe('Mi Sitio');
  });

  it.each([undefined, '', '  '])('falls back to the first series title for %j', (title) => {
    expect(siteTitle(makeContent([{ title: 'Primera' }, { title: 'Segunda' }], title))).toBe(
      'Primera',
    );
  });
});

describe('seasonTitle', () => {
  it('uses the title when present', () => {
    expect(seasonTitle(2, ' El regreso ')).toBe('El regreso');
  });

  it.each([undefined, '', '   '])('falls back to "Temporada <n>" for %j', (title) => {
    expect(seasonTitle(2, title)).toBe('Temporada 2');
  });
});

describe('SeriesService', () => {
  const data = makeContent([
    {
      id: 'mi-serie',
      title: 'Mi Serie',
      seasons: [
        { number: 10, episodes: [1] },
        { number: 2, title: 'Segunda', image: 'images/seasons/s02.webp', episodes: [10, 2] },
        { number: 7, title: 'Sin episodios' },
        { number: 1, episodes: [1] },
      ],
    },
    { id: 'otra', title: 'Otra', seasons: [{ number: 1, episodes: [1] }] },
    { id: 'vacia', title: 'Vacía' },
  ]);

  const seasons = (service: SeriesService) => service.getSeries('mi-serie')?.seasons ?? [];

  function setup(content: SeriesData | (() => Promise<unknown>) = data) {
    const backend = new FakeAuthBackend();
    TestBed.configureTestingModule({ providers: provideFakeSession(content, backend) });
    const service = TestBed.inject(SeriesService);
    const source = TestBed.inject(SERIES_SOURCE);
    return { service, source, backend };
  }

  async function loaded(content: SeriesData = data): Promise<SeriesService> {
    const { service } = setup(content);
    expect(await service.load()).toBe(true);
    return service;
  }

  describe('loading', () => {
    it('starts empty and loads on demand', async () => {
      const { service, source } = setup();
      expect(service.status()).toBe('idle');
      expect(service.seriesList()).toEqual([]);
      expect(service.siteTitle()).toBe('');
      expect(source.load).not.toHaveBeenCalled();

      const loading = service.load();
      expect(service.status()).toBe('loading');
      expect(await loading).toBe(true);
      expect(service.status()).toBe('ready');
      expect(service.siteTitle()).toBe('Mi Serie');
    });

    it('loads only once, also with concurrent calls', async () => {
      const { service, source } = setup();
      await Promise.all([service.load(), service.load()]);
      await service.load();
      expect(source.load).toHaveBeenCalledTimes(1);
    });

    it.each([
      [new ContentError('denied', 'x'), 'Tu cuenta no tiene acceso al contenido.'],
      [new ContentError('missing', 'x'), 'No se encontró el contenido.'],
      [
        new Error('offline'),
        'No se pudo cargar el contenido. Revisá tu conexión e intentá de nuevo.',
      ],
    ])('reports a failed read (%s)', async (failure, message) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { service } = setup(() => Promise.reject(failure));
      expect(await service.load()).toBe(false);
      expect(service.status()).toBe('error');
      expect(service.error()).toBe(message);
      expect(service.seriesList()).toEqual([]);
    });

    it('reports invalid content', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { service } = setup(async () => '{"series": {}}');
      expect(await service.load()).toBe(false);
      expect(service.error()).toBe('El contenido tiene un formato inválido.');
    });

    it('can retry after an error', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      let attempts = 0;
      const { service } = setup(async () =>
        ++attempts === 1 ? Promise.reject(new Error('offline')) : JSON.stringify(data),
      );
      expect(await service.load()).toBe(false);
      expect(await service.load()).toBe(true);
      expect(service.error()).toBe('');
      expect(seasons(service)).toHaveLength(3);
    });
  });

  describe('clearing', () => {
    it('forgets the content', async () => {
      const service = await loaded();
      service.clear();
      expect(service.status()).toBe('idle');
      expect(service.seriesList()).toEqual([]);
      expect(service.siteTitle()).toBe('');
    });

    it('forgets the content when the user signs out', async () => {
      const { service } = setup();
      await TestBed.inject(AuthService).whenReady();
      await service.load();
      await TestBed.inject(AuthService).logout();
      expect(service.status()).toBe('idle');
      expect(service.seriesList()).toEqual([]);
    });

    it('forgets the content when the session is lost', async () => {
      const { service, backend } = setup();
      await service.load();
      backend.emit(null);
      expect(service.seriesList()).toEqual([]);
    });

    it('discards a load that finishes after clearing', async () => {
      let resolve!: (value: string) => void;
      const { service } = setup(() => new Promise((r) => (resolve = r)));
      const loading = service.load();
      service.clear();
      resolve(JSON.stringify(data));
      expect(await loading).toBe(false);
      expect(service.status()).toBe('idle');
      expect(service.seriesList()).toEqual([]);
    });
  });

  it('lists only series with episodes, in content order', async () => {
    const service = await loaded();
    expect(service.seriesList().map((s) => s.id)).toEqual(['mi-serie', 'otra']);
    expect(service.getSeries('vacia')).toBeUndefined();
  });

  it('sorts seasons and episodes numerically', async () => {
    const service = await loaded();
    expect(seasons(service).map((s) => s.number)).toEqual([1, 2, 10]);
    expect(service.getSeason('mi-serie', 2)?.episodes.map((e) => e.episodeNumber)).toEqual([2, 10]);
  });

  it('resolves season names and only shows seasons with episodes', async () => {
    const service = await loaded();
    expect(seasons(service).map((s) => [s.number, s.title, s.image])).toEqual([
      [1, 'Temporada 1', ''],
      [2, 'Segunda', 'images/seasons/s02.webp'],
      [10, 'Temporada 10', ''],
    ]);
  });

  it('names episodes after their own series', async () => {
    const service = await loaded();
    expect(service.findEpisode('mi-serie', 2, 10)?.name).toBe('Mi Serie - S02E10');
    expect(service.findEpisode('otra', 1, 1)?.name).toBe('Otra - S01E01');
  });

  it('uses the root title for the site, or the first series title', async () => {
    expect((await loaded()).siteTitle()).toBe('Mi Serie');
    TestBed.resetTestingModule();
    expect((await loaded({ ...data, title: 'Mi Sitio' })).siteTitle()).toBe('Mi Sitio');
  });

  it('finds an episode', async () => {
    const service = await loaded();
    expect(service.findEpisode('mi-serie', 2, 10)?.code).toBe('S02E10');
    expect(service.findEpisode('mi-serie', 2, 3)).toBeUndefined();
    expect(service.findEpisode('mi-serie', 5, 1)).toBeUndefined();
    expect(service.findEpisode('otra', 2, 10)).toBeUndefined();
    expect(service.findEpisode('nada', 1, 1)).toBeUndefined();
  });

  it('exposes the first and latest episode of each series', async () => {
    const series = (await loaded()).getSeries('mi-serie');
    expect(series?.firstEpisode.code).toBe('S01E01');
    expect(series?.latestEpisode.code).toBe('S10E01');
  });

  it('finds seasons and episodes from route params', async () => {
    const service = await loaded();
    expect(service.seasonFromParams('mi-serie', '10')?.number).toBe(10);
    expect(service.seasonFromParams('mi-serie', '02')?.number).toBe(2);
    expect(service.episodeFromParams('mi-serie', '2', '10')?.code).toBe('S02E10');
  });

  it.each([undefined, null, '', 'abc', '2.5', '-2', ' 2', '99', '7'])(
    'finds no season for %j',
    async (value) => {
      const service = await loaded();
      expect(service.seasonFromParams('mi-serie', value)).toBeUndefined();
      expect(service.episodeFromParams('mi-serie', value, '1')).toBeUndefined();
    },
  );

  it.each([undefined, null, '', 'nada', 'vacia', 'MI-SERIE'])(
    'finds no series for %j',
    async (value) => {
      const service = await loaded();
      expect(service.getSeries(value)).toBeUndefined();
      expect(service.seasonFromParams(value, '1')).toBeUndefined();
    },
  );

  it.each([undefined, 'x', '3'])('finds no episode for %j', async (value) => {
    expect((await loaded()).episodeFromParams('mi-serie', '2', value)).toBeUndefined();
  });

  it('handles content without episodes', async () => {
    const service = await loaded(makeSeriesData([], { title: 'Mi Serie' }));
    expect(service.seriesList()).toEqual([]);
    expect(service.siteTitle()).toBe('Mi Serie');
    expect(service.getSeries('serie')).toBeUndefined();
  });
});
