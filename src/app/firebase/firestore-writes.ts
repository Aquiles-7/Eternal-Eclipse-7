/**
 * Writes of the admin panel. Pure functions on a Firestore instance, so the Firestore rules
 * tests run this exact code against the emulator. Only `firebase-backend.ts` (and those tests)
 * import this file; it never initializes Firebase by itself.
 *
 * Every change to a series or to its seasons runs in a transaction that first checks the
 * series `updatedAt` against the one the page loaded, and bumps it: the series `updatedAt`
 * is the version of the whole series, seasons included.
 */
import { FirebaseError } from 'firebase/app';
import {
  DocumentReference,
  Firestore,
  Timestamp,
  Transaction,
  collection,
  doc,
  getDocsFromServer,
  limit,
  query,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { ImportPlan, SeasonEntry, SeriesCounts, SeriesFields } from '../models/series.model';
import { AdminError } from '../services/admin-error';

/** Firestore limit of writes in one transaction or batch. */
export const MAX_WRITES = 500;

function millis(value: unknown): number | null {
  return value instanceof Timestamp ? value.toMillis() : null;
}

/** Turns Firebase errors into an `AdminError`. */
async function write<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof AdminError) {
      throw error;
    }
    const denied = error instanceof FirebaseError && error.code === 'permission-denied';
    throw new AdminError(denied ? 'denied' : 'unavailable', 'Write failed', { cause: error });
  }
}

const catalogRef = (db: Firestore) => doc(db, 'settings', 'catalog');
const seriesRef = (db: Firestore, id: string) => doc(db, 'series', id);
const seasonRef = (db: Firestore, seriesId: string, seasonId: string) =>
  doc(db, 'series', seriesId, 'seasons', seasonId);

/** Fails with `conflict` unless the series exists with the expected `updatedAt`. */
async function checkSeries(
  tx: Transaction,
  ref: DocumentReference,
  expected: number,
): Promise<void> {
  const snapshot = await tx.get(ref);
  if (!snapshot.exists() || millis(snapshot.get('updatedAt')) !== expected) {
    throw new AdminError('conflict', `${ref.path} changed since it was loaded`);
  }
}

/**
 * Saves the site title. `expected` is the `updatedAt` loaded with it (`null` when the
 * document or the field did not exist).
 */
export function saveCatalog(db: Firestore, title: string, expected: number | null): Promise<void> {
  return write(() =>
    runTransaction(db, async (tx) => {
      const ref = catalogRef(db);
      const snapshot = await tx.get(ref);
      const current = snapshot.exists() ? millis(snapshot.get('updatedAt')) : null;
      if (current !== expected) {
        throw new AdminError('conflict', `${ref.path} changed since it was loaded`);
      }
      tx.set(ref, { title, updatedAt: serverTimestamp() });
    }),
  );
}

/** Creates a series without seasons; fails with `series-exists` if the id is taken. */
export function createSeries(db: Firestore, id: string, fields: SeriesFields): Promise<void> {
  return write(() =>
    runTransaction(db, async (tx) => {
      const ref = seriesRef(db, id);
      if ((await tx.get(ref)).exists()) {
        throw new AdminError('series-exists', `${ref.path} already exists`);
      }
      tx.set(ref, { ...fields, seasonCount: 0, episodeCount: 0, updatedAt: serverTimestamp() });
    }),
  );
}

/** Changes the fields of a series (not its id, not its counts). */
export function updateSeries(
  db: Firestore,
  id: string,
  fields: SeriesFields,
  expected: number,
): Promise<void> {
  return write(() =>
    runTransaction(db, async (tx) => {
      const ref = seriesRef(db, id);
      await checkSeries(tx, ref, expected);
      tx.update(ref, { ...fields, updatedAt: serverTimestamp() });
    }),
  );
}

/**
 * Creates or replaces a season and, atomically, the counts of its series. `counts` are those
 * of every season of the series after this change. A new season fails with `season-exists`
 * if its number is taken.
 */
export function saveSeason(
  db: Firestore,
  seriesId: string,
  season: SeasonEntry,
  counts: SeriesCounts,
  expected: number,
  isNew: boolean,
): Promise<void> {
  return write(() =>
    runTransaction(db, async (tx) => {
      const series = seriesRef(db, seriesId);
      const ref = seasonRef(db, seriesId, String(season.number));
      await checkSeries(tx, series, expected);
      if (isNew && (await tx.get(ref)).exists()) {
        throw new AdminError('season-exists', `${ref.path} already exists`);
      }
      const { number, title, image, episodes } = season;
      tx.set(ref, { number, title, image, episodes, updatedAt: serverTimestamp() });
      tx.update(series, { ...counts, updatedAt: serverTimestamp() });
    }),
  );
}

/** Deletes a season and, atomically, updates the counts of its series. */
export function deleteSeason(
  db: Firestore,
  seriesId: string,
  seasonId: string,
  counts: SeriesCounts,
  expected: number,
): Promise<void> {
  return write(() =>
    runTransaction(db, async (tx) => {
      const series = seriesRef(db, seriesId);
      await checkSeries(tx, series, expected);
      tx.delete(seasonRef(db, seriesId, seasonId));
      tx.update(series, { ...counts, updatedAt: serverTimestamp() });
    }),
  );
}

/** Deletes a series and every season listed in `seasonIds` (all of them, as loaded). */
export function deleteSeries(
  db: Firestore,
  id: string,
  seasonIds: readonly string[],
  expected: number,
): Promise<void> {
  if (seasonIds.length + 1 > MAX_WRITES) {
    return Promise.reject(new AdminError('too-large', `${id} has too many seasons`));
  }
  return write(() =>
    runTransaction(db, async (tx) => {
      const ref = seriesRef(db, id);
      await checkSeries(tx, ref, expected);
      for (const seasonId of seasonIds) {
        tx.delete(seasonRef(db, id, seasonId));
      }
      tx.delete(ref);
    }),
  );
}

/**
 * Writes the whole catalog at once, only while the `series` collection is empty (checked
 * before the transaction and, for every id written, inside it).
 */
export function importCatalog(db: Firestore, plan: ImportPlan): Promise<void> {
  const writes =
    1 + plan.series.length + plan.series.reduce((total, item) => total + item.seasons.length, 0);
  if (writes > MAX_WRITES) {
    return Promise.reject(new AdminError('too-large', `${writes} writes`));
  }
  return write(async () => {
    const existing = await getDocsFromServer(query(collection(db, 'series'), limit(1)));
    if (!existing.empty) {
      throw new AdminError('not-empty', 'The series collection is not empty');
    }
    await runTransaction(db, async (tx) => {
      const refs = plan.series.map((item) => seriesRef(db, item.id));
      for (const ref of refs) {
        if ((await tx.get(ref)).exists()) {
          throw new AdminError('not-empty', `${ref.path} already exists`);
        }
      }
      tx.set(catalogRef(db), { title: plan.title, updatedAt: serverTimestamp() });
      plan.series.forEach((item, index) => {
        const counts = countSeasons(item.seasons);
        tx.set(refs[index], { ...item.fields, ...counts, updatedAt: serverTimestamp() });
        for (const { number, title, image, episodes } of item.seasons) {
          tx.set(seasonRef(db, item.id, String(number)), {
            number,
            title,
            image,
            episodes,
            updatedAt: serverTimestamp(),
          });
        }
      });
    });
  });
}

/** Same as `countEpisodes` in the app (kept here so this file has no app-service imports). */
function countSeasons(seasons: readonly SeasonEntry[]): SeriesCounts {
  const withEpisodes = seasons.filter((season) => season.episodes.length > 0);
  return {
    seasonCount: withEpisodes.length,
    episodeCount: withEpisodes.reduce((total, season) => total + season.episodes.length, 0),
  };
}
