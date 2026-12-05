/**
 * The only module that talks to Firebase. It is loaded lazily (dynamic `import()`), so the
 * Firebase SDK stays out of the initial bundle and tests never load it.
 */
import { FirebaseError, initializeApp } from 'firebase/app';
import {
  User,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  initializeFirestore,
  memoryEagerGarbageCollector,
  memoryLocalCache,
} from 'firebase/firestore';
import { ContentError } from '../services/content-error';
import type { AuthUser } from '../services/auth.service';
import { firebaseConfig } from './firebase.config';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// Memory-only cache with eager garbage collection: documents are not persisted on the device
// and are dropped from the cache as soon as the read finishes.
const firestore = initializeFirestore(app, {
  localCache: memoryLocalCache({ garbageCollector: memoryEagerGarbageCollector() }),
});

/** Firestore document holding the series JSON (field `data`). */
export const CONTENT_DOC_PATH = 'content/series';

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

/** Reads the raw `data` field of `content/series`, always from the server. */
export async function loadSeriesData(): Promise<unknown> {
  try {
    const snapshot = await getDocFromServer(doc(firestore, CONTENT_DOC_PATH));
    if (!snapshot.exists()) {
      throw new ContentError('missing', `${CONTENT_DOC_PATH} does not exist`);
    }
    return snapshot.get('data');
  } catch (error) {
    if (error instanceof ContentError) {
      throw error;
    }
    const denied = error instanceof FirebaseError && error.code === 'permission-denied';
    throw new ContentError(
      denied ? 'denied' : 'unavailable',
      `Could not read ${CONTENT_DOC_PATH}`,
      { cause: error },
    );
  }
}
