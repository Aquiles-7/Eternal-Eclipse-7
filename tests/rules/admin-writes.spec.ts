/**
 * The admin panel writes (src/app/firebase/firestore-writes.ts, the code that ships) run
 * against `firestore.rules` on the emulator: transactions, batches and version checks.
 * Fictitious data only; `demo-` project id.
 */
import { RulesTestEnvironment, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { Firestore, Timestamp, doc, getDoc, setDoc } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createSeries,
  deleteSeason,
  deleteSeries,
  importCatalog,
  saveCatalog,
  saveSeason,
  updateSeries,
} from '../../src/app/firebase/firestore-writes';
import { ImportPlan, SeasonEntry, SeriesFields } from '../../src/app/models/series.model';
import { AdminError } from '../../src/app/services/admin-error';

const ADMIN = 'admin-uid';
const VIEWER = 'viewer-uid';
const TEXT_ADMIN = 'text-admin-uid';

let env: RulesTestEnvironment;

const fields: SeriesFields = {
  title: 'Serie de prueba',
  subtitle: 'Ficticia',
  synopsis: '',
  image: 'images/series/prueba.webp',
  backdrop: '',
};

const season = (number: number, episodes = 1): SeasonEntry => ({
  number,
  title: '',
  image: '',
  episodes: Array.from({ length: episodes }, (_, index) => ({
    number: index + 1,
    title: '',
    driveLink: '',
    image: '',
  })),
});

const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const asAdmin = () => as(ADMIN);

/** Reads with the rules disabled. */
async function stored(path: string): Promise<Record<string, unknown> | undefined> {
  let data: Record<string, unknown> | undefined;
  await env.withSecurityRulesDisabled(async (context) => {
    const snapshot = await getDoc(doc(context.firestore() as unknown as Firestore, path));
    data = snapshot.exists() ? snapshot.data() : undefined;
  });
  return data;
}

async function version(path: string): Promise<number> {
  return ((await stored(path))?.['updatedAt'] as Timestamp).toMillis();
}

async function reason(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => undefined,
    (failure: unknown) => failure,
  );
  expect(error).toBeInstanceOf(AdminError);
  return (error as AdminError).reason;
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-eternal-eclipse',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const store = context.firestore() as unknown as Firestore;
    await setDoc(doc(store, 'allowedUsers', ADMIN), { admin: true });
    await setDoc(doc(store, 'allowedUsers', VIEWER), {});
    await setDoc(doc(store, 'allowedUsers', TEXT_ADMIN), { admin: 'true' });
  });
});

describe('admin writes on the emulator', () => {
  it('saves the catalog, creating it and then checking its version', async () => {
    await saveCatalog(asAdmin(), 'Sitio', null);
    const first = await version('settings/catalog');
    expect(await reason(saveCatalog(asAdmin(), 'Otro', null))).toBe('conflict');
    await saveCatalog(asAdmin(), 'Otro', first);
    expect((await stored('settings/catalog'))?.['title']).toBe('Otro');
  });

  it('creates a series, refuses a taken id and updates it', async () => {
    await createSeries(asAdmin(), 'prueba', fields);
    expect(await stored('series/prueba')).toMatchObject({
      ...fields,
      seasonCount: 0,
      episodeCount: 0,
    });
    expect(await reason(createSeries(asAdmin(), 'prueba', fields))).toBe('series-exists');

    const before = await version('series/prueba');
    await updateSeries(asAdmin(), 'prueba', { ...fields, subtitle: 'Nuevo' }, before);
    expect((await stored('series/prueba'))?.['subtitle']).toBe('Nuevo');
    expect(await reason(updateSeries(asAdmin(), 'prueba', fields, before))).toBe('conflict');
  });

  it('saves and deletes seasons together with the series counts', async () => {
    await createSeries(asAdmin(), 'prueba', fields);
    let current = await version('series/prueba');
    await saveSeason(
      asAdmin(),
      'prueba',
      season(1, 2),
      { seasonCount: 1, episodeCount: 2 },
      current,
      true,
    );
    expect(await stored('series/prueba/seasons/1')).toMatchObject({ number: 1 });
    expect(await stored('series/prueba')).toMatchObject({ seasonCount: 1, episodeCount: 2 });

    // The series version moved: the old one is a conflict, also for a season.
    expect(
      await reason(
        saveSeason(
          asAdmin(),
          'prueba',
          season(2),
          { seasonCount: 2, episodeCount: 3 },
          current,
          true,
        ),
      ),
    ).toBe('conflict');

    current = await version('series/prueba');
    expect(
      await reason(
        saveSeason(
          asAdmin(),
          'prueba',
          season(1),
          { seasonCount: 1, episodeCount: 1 },
          current,
          true,
        ),
      ),
    ).toBe('season-exists');
    await saveSeason(
      asAdmin(),
      'prueba',
      season(1, 3),
      { seasonCount: 1, episodeCount: 3 },
      current,
      false,
    );
    expect(await stored('series/prueba')).toMatchObject({ episodeCount: 3 });

    current = await version('series/prueba');
    await deleteSeason(asAdmin(), 'prueba', '1', { seasonCount: 0, episodeCount: 0 }, current);
    expect(await stored('series/prueba/seasons/1')).toBeUndefined();
    expect(await stored('series/prueba')).toMatchObject({ seasonCount: 0, episodeCount: 0 });
  });

  it('rejects a season the rules consider invalid', async () => {
    await createSeries(asAdmin(), 'prueba', fields);
    const current = await version('series/prueba');
    const tooMany = season(1, 501);
    expect(
      await reason(
        saveSeason(
          asAdmin(),
          'prueba',
          tooMany,
          { seasonCount: 1, episodeCount: 501 },
          current,
          true,
        ),
      ),
    ).toBe('denied');
    expect(await stored('series/prueba/seasons/1')).toBeUndefined();
  });

  it('deletes a series with its seasons', async () => {
    await createSeries(asAdmin(), 'prueba', fields);
    let current = await version('series/prueba');
    await saveSeason(
      asAdmin(),
      'prueba',
      season(1),
      { seasonCount: 1, episodeCount: 1 },
      current,
      true,
    );
    current = await version('series/prueba');
    await saveSeason(
      asAdmin(),
      'prueba',
      season(2),
      { seasonCount: 2, episodeCount: 2 },
      current,
      true,
    );
    current = await version('series/prueba');
    await deleteSeries(asAdmin(), 'prueba', ['1', '2'], current);
    expect(await stored('series/prueba')).toBeUndefined();
    expect(await stored('series/prueba/seasons/1')).toBeUndefined();
    expect(await stored('series/prueba/seasons/2')).toBeUndefined();
  });

  describe('import', () => {
    const plan: ImportPlan = {
      title: 'Sitio importado',
      series: [
        { id: 'una', fields, seasons: [season(1, 2), season(2, 0)] },
        { id: 'otra', fields: { ...fields, title: 'Otra' }, seasons: [season(1)] },
      ],
    };

    it('writes everything at once into an empty collection', async () => {
      await importCatalog(asAdmin(), plan);
      expect((await stored('settings/catalog'))?.['title']).toBe('Sitio importado');
      expect(await stored('series/una')).toMatchObject({ seasonCount: 1, episodeCount: 2 });
      expect(await stored('series/una/seasons/2')).toMatchObject({ episodes: [] });
      expect(await stored('series/otra/seasons/1')).toMatchObject({ number: 1 });
    });

    it('refuses when the collection is not empty', async () => {
      await createSeries(asAdmin(), 'previa', fields);
      expect(await reason(importCatalog(asAdmin(), plan))).toBe('not-empty');
      expect(await stored('series/una')).toBeUndefined();
    });

    it('writes nothing when one document is invalid', async () => {
      const bad: ImportPlan = {
        ...plan,
        series: [
          ...plan.series,
          { id: 'mala', fields: { ...fields, image: 'img/x.webp' }, seasons: [] },
        ],
      };
      expect(await reason(importCatalog(asAdmin(), bad))).toBe('denied');
      expect(await stored('settings/catalog')).toBeUndefined();
      expect(await stored('series/una')).toBeUndefined();
    });

    it('refuses more than 500 writes', async () => {
      const big: ImportPlan = {
        title: '',
        series: [
          {
            id: 'grande',
            fields,
            seasons: Array.from({ length: 500 }, (_, i) => season(i + 1, 0)),
          },
        ],
      };
      expect(await reason(importCatalog(asAdmin(), big))).toBe('too-large');
    });
  });

  it.each([
    ['without admin', VIEWER],
    ['with admin as text', TEXT_ADMIN],
  ])('a user %s cannot write anything', async (_case, uid) => {
    expect(await reason(saveCatalog(as(uid), 'Sitio', null))).toBe('denied');
    expect(await reason(createSeries(as(uid), 'prueba', fields))).toBe('denied');
    expect(await reason(importCatalog(as(uid), { title: '', series: [] }))).toBe('denied');
  });
});
