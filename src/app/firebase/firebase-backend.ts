/**
 * The only module that talks to Firebase. It is loaded lazily (dynamic `import()`), so the
 * Firebase SDK stays out of the initial bundle and tests never load it.
 */
import { FirebaseError, initializeApp } from 'firebase/app';
import {
  User,
  browserLocalPersistence,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  DocumentSnapshot,
  QuerySnapshot,
  Timestamp,
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  initializeFirestore,
  memoryEagerGarbageCollector,
  memoryLocalCache,
} from 'firebase/firestore';
import { ContentError } from '../services/content-error';
import type { AuthUser } from '../services/auth.service';
import type { RawDoc } from '../services/series-content';
import type { CatalogSnapshot } from '../services/series.service';
import { firebaseConfig } from './firebase.config';

const app = initializeApp(firebaseConfig);
// Same persistence as getAuth(), but without the popup/redirect resolver: email and password
// sign-in does not need it, and leaving it out avoids loading Google scripts and an auth iframe
// (smaller bundle and a stricter Content-Security-Policy).
const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
});
// Memory-only cache with eager garbage collection: documents are not persisted on the device
// and are dropped from the cache as soon as the read finishes.
const firestore = initializeFirestore(app, {
  localCache: memoryLocalCache({ garbageCollector: memoryEagerGarbageCollector() }),
});

/** Old single document holding the whole content as JSON (field `data`); read as a fallback. */
export const CONTENT_DOC_PATH = 'content/series';
/** Site title. */
export const CATALOG_DOC_PATH = 'settings/catalog';
/** One document per series; its seasons live in the `seasons` subcollection. */
export const SERIES_COLLECTION = 'series';

function toAuthUser(user: User | null): AuthUser | null {
  return user ? { uid: user.uid, email: user.email } : null;
}

export function onAuthChange(callback: (user: AuthUser | null) => void): void {
  onAuthStateChanged(auth, (user) => callback(toAuthUser(user)));
}

export async function signIn(email: string, password: string): Promise<AuthUser> {
  const { user } = await signInWithEmailAndPassword(auth, email, password);
  return { uid: user.uid, email: user.email };
}

export function signOut(): Promise<void> {
  return firebaseSignOut(auth);
}

/**
 * Runs a read and turns Firebase errors into a `ContentError`: `denied` for missing permission,
 * `unavailable` for anything else.
 */
async function read<T>(what: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ContentError) {
      throw error;
    }
    const denied = error instanceof FirebaseError && error.code === 'permission-denied';
    throw new ContentError(denied ? 'denied' : 'unavailable', `Could not read ${what}`, {
      cause: error,
    });
  }
}

/** Document fields with Firestore timestamps turned into milliseconds. */
function plainData(snapshot: DocumentSnapshot): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(snapshot.data() ?? {}).map(([key, value]) => [
      key,
      value instanceof Timestamp ? value.toMillis() : value,
    ]),
  );
}

function toRawDocs(snapshot: QuerySnapshot): RawDoc[] {
  return snapshot.docs.map((item) => ({ id: item.id, data: plainData(item) }));
}

/** Reads the raw `data` field of `content/series`, always from the server. */
export function loadSeriesData(): Promise<unknown> {
  return read(CONTENT_DOC_PATH, async () => {
    const snapshot = await getDocFromServer(doc(firestore, CONTENT_DOC_PATH));
    if (!snapshot.exists()) {
      throw new ContentError('missing', `${CONTENT_DOC_PATH} does not exist`);
    }
    return snapshot.get('data');
  });
}

/**
 * Reads `settings/catalog` (`undefined` when it does not exist) and every document of the
 * `series` collection, always from the server.
 */
export function loadCatalog(): Promise<CatalogSnapshot> {
  return read(`${CATALOG_DOC_PATH} and ${SERIES_COLLECTION}`, async () => {
    const [settings, series] = await Promise.all([
      getDocFromServer(doc(firestore, CATALOG_DOC_PATH)),
      getDocsFromServer(collection(firestore, SERIES_COLLECTION)),
    ]);
    return {
      settings: settings.exists() ? plainData(settings) : undefined,
      series: toRawDocs(series),
    };
  });
}

/** Reads the season documents of one series, always from the server. */
export function loadSeasons(seriesId: string): Promise<RawDoc[]> {
  const path = `${SERIES_COLLECTION}/${seriesId}/seasons`;
  return read(path, async () =>
    toRawDocs(
      await getDocsFromServer(collection(firestore, SERIES_COLLECTION, seriesId, 'seasons')),
    ),
  );
}
