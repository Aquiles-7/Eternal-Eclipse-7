/**
 * Tests of `firestore.rules` against the Firestore emulator. Run with `npm run test:rules`
 * (needs Java and the Firebase CLI). Every document here is fictitious; the `demo-` project id
 * keeps the emulator from ever reaching a real project.
 */
import {
  RulesTestContext,
  RulesTestEnvironment,
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Firestore,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const PROJECT_ID = 'demo-eternal-eclipse';

/** Users by role; the uid is the key of their `allowedUsers` document. */
const ADMIN = 'admin-uid';
const VIEWER = 'viewer-uid';
const TEXT_ADMIN = 'text-admin-uid';
const STRANGER = 'stranger-uid';

let env: RulesTestEnvironment;

const LEGACY = JSON.stringify({ series: [] });

function seriesData(change: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: 'Serie de prueba',
    subtitle: '',
    synopsis: 'Ficticia.',
    image: 'images/series/prueba.webp',
    backdrop: '',
    seasonCount: 1,
    episodeCount: 1,
    updatedAt: serverTimestamp(),
    ...change,
  };
}

function seasonData(change: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    number: 1,
    title: '',
    image: '',
    episodes: [{ number: 1, title: 'Piloto', driveLink: '', image: '' }],
    updatedAt: serverTimestamp(),
    ...change,
  };
}

function catalogData(change: Record<string, unknown> = {}): Record<string, unknown> {
  return { title: 'Sitio de prueba', updatedAt: serverTimestamp(), ...change };
}

function db(context: RulesTestContext): Firestore {
  return context.firestore() as unknown as Firestore;
}

const asAdmin = () => db(env.authenticatedContext(ADMIN));
const asViewer = () => db(env.authenticatedContext(VIEWER));
const asTextAdmin = () => db(env.authenticatedContext(TEXT_ADMIN));
const asStranger = () => db(env.authenticatedContext(STRANGER));
const asGuest = () => db(env.unauthenticatedContext());

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const store = db(context);
    await setDoc(doc(store, 'allowedUsers', ADMIN), { enabled: true, admin: true });
    await setDoc(doc(store, 'allowedUsers', VIEWER), {});
    await setDoc(doc(store, 'allowedUsers', TEXT_ADMIN), { enabled: true, admin: 'true' });
    await setDoc(doc(store, 'settings', 'catalog'), { title: 'Sitio', updatedAt: new Date() });
    await setDoc(doc(store, 'series', 'existente'), { ...seriesData(), updatedAt: new Date() });
    await setDoc(doc(store, 'series', 'existente', 'seasons', '1'), {
      ...seasonData(),
      updatedAt: new Date(),
    });
    await setDoc(doc(store, 'content', 'series'), { data: LEGACY });
    await setDoc(doc(store, 'otros', 'doc'), { x: 1 });
  });
});

/** Every read the app does, plus a few it never should. */
function reads(store: Firestore): Record<string, () => Promise<unknown>> {
  return {
    catalog: () => getDoc(doc(store, 'settings', 'catalog')),
    seriesList: () => getDocs(collection(store, 'series')),
    series: () => getDoc(doc(store, 'series', 'existente')),
    seasons: () => getDocs(collection(store, 'series', 'existente', 'seasons')),
    legacy: () => getDoc(doc(store, 'content', 'series')),
  };
}

/** One write to each path. */
function writes(store: Firestore): Record<string, () => Promise<unknown>> {
  return {
    catalog: () => setDoc(doc(store, 'settings', 'catalog'), catalogData()),
    series: () => setDoc(doc(store, 'series', 'nueva'), seriesData()),
    season: () =>
      setDoc(doc(store, 'series', 'existente', 'seasons', '2'), seasonData({ number: 2 })),
    deleteSeries: () => deleteDoc(doc(store, 'series', 'existente')),
    legacy: () => setDoc(doc(store, 'content', 'series'), { data: LEGACY }),
    allowedUser: () => setDoc(doc(store, 'allowedUsers', STRANGER), { admin: true }),
  };
}

describe.each([
  ['without a session', asGuest],
  ['outside allowedUsers', asStranger],
])('a user %s', (_who, as) => {
  it.each(Object.keys(reads({} as Firestore)))('cannot read %s', async (name) => {
    await assertFails(reads(as())[name]());
  });

  it.each(Object.keys(writes({} as Firestore)))('cannot write %s', async (name) => {
    await assertFails(writes(as())[name]());
  });
});

describe.each([
  ['without admin', asViewer],
  ['with admin as the text "true"', asTextAdmin],
])('an allowed user %s', (_who, as) => {
  it.each(Object.keys(reads({} as Firestore)))('can read %s', async (name) => {
    await assertSucceeds(reads(as())[name]());
  });

  it.each(Object.keys(writes({} as Firestore)))('cannot write %s', async (name) => {
    await assertFails(writes(as())[name]());
  });
});

describe('allowedUsers', () => {
  it('lets a user read only their own document', async () => {
    await assertSucceeds(getDoc(doc(asViewer(), 'allowedUsers', VIEWER)));
    await assertFails(getDoc(doc(asViewer(), 'allowedUsers', ADMIN)));
    await assertFails(getDoc(doc(asAdmin(), 'allowedUsers', VIEWER)));
  });

  it('lets a user outside the list check their own (missing) document', async () => {
    const snapshot = await assertSucceeds(getDoc(doc(asStranger(), 'allowedUsers', STRANGER)));
    expect(snapshot.exists()).toBe(false);
  });

  it('cannot be listed, not even by an admin', async () => {
    await assertFails(getDocs(collection(asAdmin(), 'allowedUsers')));
  });

  it('cannot be written, not even by an admin or for oneself', async () => {
    await assertFails(setDoc(doc(asAdmin(), 'allowedUsers', STRANGER), {}));
    await assertFails(updateDoc(doc(asViewer(), 'allowedUsers', VIEWER), { admin: true }));
    await assertFails(deleteDoc(doc(asAdmin(), 'allowedUsers', VIEWER)));
  });
});

describe('an admin', () => {
  it('creates a series and its season in one batch', async () => {
    const store = asAdmin();
    const batch = writeBatch(store);
    batch.set(doc(store, 'series', 'nueva-serie'), seriesData());
    batch.set(doc(store, 'series', 'nueva-serie', 'seasons', '1'), seasonData());
    await assertSucceeds(batch.commit());
  });

  it('edits and deletes the catalog, series and seasons', async () => {
    const store = asAdmin();
    await assertSucceeds(setDoc(doc(store, 'settings', 'catalog'), catalogData()));
    await assertSucceeds(setDoc(doc(store, 'series', 'existente'), seriesData({ title: 'Otro' })));
    await assertSucceeds(
      updateDoc(doc(store, 'series', 'existente', 'seasons', '1'), {
        title: 'Primera',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      setDoc(doc(store, 'series', 'existente', 'seasons', '12'), seasonData({ number: 12 })),
    );
    await assertSucceeds(deleteDoc(doc(store, 'series', 'existente', 'seasons', '1')));
    await assertSucceeds(deleteDoc(doc(store, 'series', 'existente')));
    await assertSucceeds(deleteDoc(doc(store, 'settings', 'catalog')));
  });

  it('cannot write content/series or other collections', async () => {
    const store = asAdmin();
    await assertFails(setDoc(doc(store, 'content', 'series'), { data: LEGACY }));
    await assertFails(getDoc(doc(store, 'otros', 'doc')));
    await assertFails(setDoc(doc(store, 'otros', 'doc'), { x: 2 }));
    await assertFails(setDoc(doc(store, 'settings', 'otro'), catalogData()));
  });

  describe('is rejected for an invalid catalog', () => {
    it.each([
      ['an extra field', catalogData({ admin: true })],
      ['a missing updatedAt', { title: 'Sitio' }],
      ['a client updatedAt', catalogData({ updatedAt: new Date() })],
      ['a title that is not text', catalogData({ title: 3 })],
      ['a title of 201 characters', catalogData({ title: 'x'.repeat(201) })],
    ])('%s', async (_case, data) => {
      await assertFails(setDoc(doc(asAdmin(), 'settings', 'catalog'), data));
    });
  });

  describe('is rejected for an invalid series', () => {
    it.each([
      ['an extra field', seriesData({ seasons: [] })],
      ['a missing field', (({ subtitle: _s, ...rest }) => rest)(seriesData())],
      ['an empty title', seriesData({ title: '   ' })],
      ['a title of 201 characters', seriesData({ title: 'x'.repeat(201) })],
      ['a synopsis of 2001 characters', seriesData({ synopsis: 'x'.repeat(2001) })],
      ['an image outside images/', seriesData({ image: 'img/a.webp' })],
      ['an http image', seriesData({ backdrop: 'http://example.com/a.webp' })],
      ['an image with spaces', seriesData({ image: 'images/a b.webp' })],
      ['a negative count', seriesData({ seasonCount: -1 })],
      ['a decimal count', seriesData({ episodeCount: 1.5 })],
      ['a count as text', seriesData({ episodeCount: '1' })],
      ['a client updatedAt', seriesData({ updatedAt: new Date() })],
    ])('%s', async (_case, data) => {
      await assertFails(setDoc(doc(asAdmin(), 'series', 'nueva'), data));
    });

    it.each(['Mayus', 'con_guion', '-borde', 'doble--guion', 'a'.repeat(65)])(
      'the id %j',
      async (id) => {
        await assertFails(setDoc(doc(asAdmin(), 'series', id), seriesData()));
      },
    );

    it('accepts an https image and a 64-character id', async () => {
      await assertSucceeds(
        setDoc(
          doc(asAdmin(), 'series', 'a'.repeat(64)),
          seriesData({ image: 'https://example.com/a.webp' }),
        ),
      );
    });
  });

  describe('is rejected for an invalid season', () => {
    const season = (id: string) => doc(asAdmin(), 'series', 'existente', 'seasons', id);

    it.each([
      ['a number that does not match the id', '2', seasonData({ number: 3 })],
      ['a number as text', '2', seasonData({ number: '2' })],
      ['a decimal number', '2', seasonData({ number: 2.5 })],
      ['the id 0', '0', seasonData({ number: 0 })],
      ['a leading zero', '02', seasonData({ number: 2 })],
      ['an id above 9999', '10000', seasonData({ number: 10000 })],
      ['an extra field', '2', seasonData({ number: 2, code: 'S02' })],
      ['episodes that are not a list', '2', seasonData({ number: 2, episodes: {} })],
      [
        'more than 500 episodes',
        '2',
        seasonData({
          number: 2,
          episodes: Array.from({ length: 501 }, (_, index) => ({ number: index + 1 })),
        }),
      ],
      ['a client updatedAt', '2', seasonData({ number: 2, updatedAt: new Date() })],
    ])('%s', async (_case, id, data) => {
      await assertFails(setDoc(season(id), data));
    });

    it('accepts 500 episodes', async () => {
      const episodes = Array.from({ length: 500 }, (_, index) => ({
        number: index + 1,
        title: '',
        driveLink: '',
        image: '',
      }));
      await assertSucceeds(setDoc(season('2'), seasonData({ number: 2, episodes })));
    });

    it('for a series that does not exist', async () => {
      await assertFails(
        setDoc(doc(asAdmin(), 'series', 'no-existe', 'seasons', '1'), seasonData()),
      );
    });
  });
});
