import { TestBed } from '@angular/core/testing';
import { SeriesData } from '../models/series.model';
import { FakeStore } from '../testing/fake-store';
import { provideFakeSession } from '../testing/fakes';
import { makeContent } from '../testing/series-data';
import { AdminError } from './admin-error';
import { AdminService } from './admin.service';
import { parseSeriesContent } from './series-content';
import { SeriesService } from './series.service';

const data = makeContent(
  [
    {
      id: 'mi-serie',
      title: 'Mi Serie',
      subtitle: 'Web serie animada',
      seasons: [
        { number: 1, episodes: [1, 2] },
        { number: 2, title: 'Segunda', episodes: [1] },
      ],
    },
    { id: 'otra', title: 'Otra', seasons: [{ number: 1, episodes: [1] }] },
  ],
  'Mi Sitio',
);

const fields = {
  title: 'Nueva',
  subtitle: 'Sub',
  synopsis: '',
  image: 'images/series/nueva.webp',
  backdrop: '',
};

function setup(store = FakeStore.from(data)) {
  TestBed.configureTestingModule({ providers: provideFakeSession(store) });
  return { admin: TestBed.inject(AdminService), store };
}

async function reject(promise: Promise<unknown>): Promise<AdminError> {
  const error = await promise.then(
    () => undefined,
    (failure: unknown) => failure,
  );
  expect(error).toBeInstanceOf(AdminError);
  return error as AdminError;
}

describe('AdminService', () => {
  describe('reading', () => {
    it('lists every series by id with its counts and title', async () => {
      const { admin, store } = setup();
      const catalog = await admin.loadCatalog();
      expect(catalog.title).toBe('Mi Sitio');
      expect(catalog.updatedAt).toBe(store.settings?.['updatedAt']);
      expect(catalog.series.map((s) => [s.id, s.seasonCount, s.episodeCount, s.problems])).toEqual([
        ['mi-serie', 2, 3, []],
        ['otra', 1, 1, []],
      ]);
    });

    it('flags invalid documents instead of failing', async () => {
      const { admin, store } = setup();
      store.series.set('rota', { title: '' });
      const row = (await admin.loadCatalog()).series.find((s) => s.id === 'rota');
      expect(row?.problems).toContain('series/rota: empty "title"');
    });

    it('works without settings/catalog', async () => {
      const store = FakeStore.from(makeContent([{ id: 'a', title: 'A' }]));
      const catalog = await setup(store).admin.loadCatalog();
      expect(catalog).toMatchObject({ title: '', updatedAt: null });
    });

    it('loads a series with its seasons in order, and null when it does not exist', async () => {
      const { admin, store } = setup();
      const series = await admin.loadSeries('mi-serie');
      expect(series?.fields).toEqual({
        title: 'Mi Serie',
        subtitle: 'Web serie animada',
        synopsis: '',
        image: '',
        backdrop: '',
      });
      expect(series?.updatedAt).toBe(store.series.get('mi-serie')?.['updatedAt']);
      expect(series?.seasons.map((s) => [s.id, s.entry.episodes.length])).toEqual([
        ['1', 2],
        ['2', 1],
      ]);
      expect(await admin.loadSeries('nada')).toBeNull();
    });

    it('keeps an invalid season editable', async () => {
      const { admin, store } = setup();
      store.seasons.get('otra')!.set('3', { number: 3, episodes: [{ number: 'x' }] });
      const season = (await admin.loadSeries('otra'))?.seasons.find((s) => s.id === '3');
      expect(season?.entry).toEqual({
        number: 3,
        title: '',
        image: '',
        episodes: [{ number: 0, title: '', driveLink: '', image: '' }],
      });
      expect(season?.problems.length).toBeGreaterThan(0);
    });
  });

  describe('writing', () => {
    it('saves the catalog title, checking its version', async () => {
      const { admin, store } = setup();
      const { updatedAt } = await admin.loadCatalog();
      await admin.saveCatalog('Otro Sitio', updatedAt);
      expect(store.settings?.['title']).toBe('Otro Sitio');
      expect((await reject(admin.saveCatalog('Viejo', updatedAt))).reason).toBe('conflict');
    });

    it('rejects an invalid title without writing', async () => {
      const { admin, store } = setup();
      expect((await reject(admin.saveCatalog('x'.repeat(201), null))).reason).toBe('invalid');
      expect(store.saveCatalog).not.toHaveBeenCalled();
    });

    it('creates a series without seasons', async () => {
      const { admin, store } = setup();
      await admin.createSeries('nueva', fields);
      expect(store.series.get('nueva')).toMatchObject({
        ...fields,
        seasonCount: 0,
        episodeCount: 0,
      });
      expect((await reject(admin.createSeries('nueva', fields))).reason).toBe('series-exists');
    });

    it.each([
      ['an invalid id', 'Nueva Serie', fields],
      ['an empty title', 'nueva', { ...fields, title: ' ' }],
      ['an image outside images/', 'nueva', { ...fields, image: 'img/a.webp' }],
    ])('rejects %s without writing', async (_case, id, values) => {
      const { admin, store } = setup();
      expect((await reject(admin.createSeries(id, values))).reason).toBe('invalid');
      expect(store.createSeries).not.toHaveBeenCalled();
    });

    it('updates a series and detects changes made by someone else', async () => {
      const { admin, store } = setup();
      const series = (await admin.loadSeries('mi-serie'))!;
      await admin.updateSeries(series, { ...series.fields, subtitle: 'Nuevo' });
      expect(store.series.get('mi-serie')?.['subtitle']).toBe('Nuevo');
      // `series` still has the old version.
      expect((await reject(admin.updateSeries(series, series.fields))).reason).toBe('conflict');
    });

    it('saves a season and the series counts together', async () => {
      const { admin, store } = setup();
      const series = (await admin.loadSeries('mi-serie'))!;
      const entry = { number: 3, title: '', image: '', episodes: [] };
      await admin.saveSeason(series, entry, true);
      // A season without episodes does not count.
      expect(store.series.get('mi-serie')).toMatchObject({ seasonCount: 2, episodeCount: 3 });

      const fresh = (await admin.loadSeries('mi-serie'))!;
      const episode = { number: 1, title: 'Uno', driveLink: '', image: '' };
      await admin.saveSeason(fresh, { ...entry, episodes: [episode] }, false);
      expect(store.series.get('mi-serie')).toMatchObject({ seasonCount: 3, episodeCount: 4 });
      expect(store.seasons.get('mi-serie')?.get('3')?.['episodes']).toEqual([episode]);
    });

    it('rejects a new season with a number in use, or invalid episodes', async () => {
      const { admin, store } = setup();
      const series = (await admin.loadSeries('mi-serie'))!;
      const season = { number: 2, title: '', image: '', episodes: [] };
      expect((await reject(admin.saveSeason(series, season, true))).reason).toBe('season-exists');
      const episodes = [
        { number: 1, title: '', driveLink: 'https://example.com/video', image: '' },
      ];
      expect(
        (await reject(admin.saveSeason(series, { ...season, number: 5, episodes }, true))).reason,
      ).toBe('invalid');
      expect(store.saveSeason).not.toHaveBeenCalled();
    });

    it('deletes a season and updates the counts', async () => {
      const { admin, store } = setup();
      await admin.deleteSeason((await admin.loadSeries('mi-serie'))!, '1');
      expect(store.seasons.get('mi-serie')?.has('1')).toBe(false);
      expect(store.series.get('mi-serie')).toMatchObject({ seasonCount: 1, episodeCount: 1 });
    });

    it('deletes a series with all its seasons', async () => {
      const { admin, store } = setup();
      await admin.deleteSeries((await admin.loadSeries('mi-serie'))!);
      expect(store.series.has('mi-serie')).toBe(false);
      expect(store.deleteSeries).toHaveBeenCalledWith('mi-serie', ['1', '2'], expect.any(Number));
    });

    it('makes the public pages read Firestore again after a write, even a failed one', async () => {
      const { admin } = setup();
      const content = TestBed.inject(SeriesService);
      const invalidate = vi.spyOn(content, 'invalidate');
      await admin.createSeries('nueva', fields);
      await admin.createSeries('nueva', fields).catch(() => undefined);
      expect(invalidate).toHaveBeenCalledTimes(2);
    });
  });

  describe('import', () => {
    it('copies content/series into an empty collection', async () => {
      const { admin, store } = setup(FakeStore.from(null, data));
      const summary = await admin.prepareImport();
      expect(summary).toMatchObject({
        seriesCount: 2,
        seasonCount: 3,
        episodeCount: 4,
        problems: [],
      });
      await admin.runImport(summary.plan!);
      expect(store.settings?.['title']).toBe('Mi Sitio');
      expect(store.series.get('mi-serie')).toMatchObject({
        subtitle: 'Web serie animada',
        seasonCount: 2,
        episodeCount: 3,
      });
      expect([...store.seasons.get('mi-serie')!.keys()]).toEqual(['1', '2']);
    });

    it('converts the old single-series format', async () => {
      const legacy = {
        series: { title: 'Vieja', subtitle: '', synopsis: '', image: '' },
        seasons: [],
      };
      const store = FakeStore.from(null);
      store.legacy = JSON.stringify(legacy);
      const summary = await setup(store).admin.prepareImport();
      expect(summary.plan?.series.map((s) => s.id)).toEqual(['vieja']);
    });

    it('refuses when the collection is not empty', async () => {
      const summary = await setup(FakeStore.from(data, data)).admin.prepareImport();
      expect(summary.plan).toBeNull();
      expect(summary.problems).toEqual(['Ya hay series en la colección "series".']);
    });

    it('lists what the new model would reject', async () => {
      const legacy = makeContent([
        { id: 'a', title: 'A', image: 'img/a.webp', seasons: [{ number: 1, episodes: [1] }] },
      ]);
      const summary = await setup(FakeStore.from(null, legacy)).admin.prepareImport();
      expect(summary.plan).toBeNull();
      expect(summary.problems).toEqual(['series/a: invalid "image"']);
    });

    it('reports invalid content/series', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const store = FakeStore.from(null);
      store.legacy = '{';
      const summary = await setup(store).admin.prepareImport();
      expect(summary.plan).toBeNull();
      expect(summary.problems[0]).toMatch(/^content\/series no es válido/);
    });
  });

  describe('export', () => {
    const now = new Date('2026-12-05T10:00:00Z');

    function exported(json: string): SeriesData {
      return parseSeriesContent(json);
    }

    it('exports the collection in the content/series format', async () => {
      const { admin } = setup();
      const { filename, json } = await admin.exportCatalog(now);
      expect(filename).toBe('catalogo-2026-12-05.json');
      // Every series carries `backdrop` (empty when it has none).
      expect(exported(json)).toEqual({
        ...data,
        series: data.series.map((series) => ({ ...series, backdrop: series.backdrop ?? '' })),
      });
    });

    it('exports content/series while the collection is empty', async () => {
      const { json } = await setup(FakeStore.from(null, data)).admin.exportCatalog(now);
      expect(exported(json)).toEqual(parseSeriesContent(JSON.stringify(data)));
    });

    it('can be imported again', async () => {
      const { json } = await setup().admin.exportCatalog(now);
      TestBed.resetTestingModule();
      const store = FakeStore.from(null);
      store.legacy = json;
      const { admin } = setup(store);
      const summary = await admin.prepareImport();
      expect(summary.problems).toEqual([]);
    });
  });
});
