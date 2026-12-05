import { Injectable, InjectionToken, inject } from '@angular/core';
import { AdminError } from './admin-error';
import { ContentError } from './content-error';
import { RawDoc } from './series-content';

/** How long a cached entry is used: 10 minutes. */
export const CONTENT_CACHE_TTL_MS = 10 * 60 * 1000;

/** Prefix of every key this cache writes, so `clear()` removes only its own entries. */
export const CONTENT_CACHE_PREFIX = 'ee.content.';
const CATALOG_KEY = `${CONTENT_CACHE_PREFIX}catalog`;
const SEASONS_KEY = `${CONTENT_CACHE_PREFIX}seasons.`;
/** Bumped when the stored shape changes; entries of another version are ignored. */
const VERSION = 1;

/**
 * Storage for the content cache: `sessionStorage` (per tab, gone when the tab is closed), or
 * `null` when the browser does not allow it. Never `localStorage` or IndexedDB. Overridable in
 * tests.
 */
export const CONTENT_STORAGE = new InjectionToken<Storage | null>('CONTENT_STORAGE', {
  providedIn: 'root',
  factory: () => {
    try {
      return typeof sessionStorage === 'undefined' ? null : sessionStorage;
    } catch {
      // Accessing `sessionStorage` throws when storage is blocked.
      return null;
    }
  },
});

/** Raw catalog as read from Firestore: the new model or the old `content/series` field. */
export type CachedCatalog =
  { kind: 'firestore'; settings: unknown; series: RawDoc[] } | { kind: 'legacy'; data: unknown };

interface Entry<T> {
  version: number;
  uid: string;
  savedAt: number;
  value: T;
}

/** Whether a failed read or write was a permission error. */
export function isPermissionDenied(error: unknown): boolean {
  if (error instanceof ContentError || error instanceof AdminError) {
    return error.reason === 'denied';
  }
  return (error as { code?: unknown } | null)?.code === 'permission-denied';
}

/**
 * Raw content (catalog and seasons) of the signed-in user, kept in `sessionStorage` for
 * `CONTENT_CACHE_TTL_MS`, so a reload does not read Firestore again. It stores exactly what
 * the backend returned: whoever reads it must validate it with the same parsers as fresh data.
 * Every entry carries the uid it belongs to and is ignored (and removed) for any other user,
 * once expired or when it cannot be read. Storage errors (blocked, full) are swallowed: the app
 * keeps working from memory.
 */
@Injectable({ providedIn: 'root' })
export class ContentCache {
  private readonly storage = inject(CONTENT_STORAGE);

  getCatalog(uid: string, now = Date.now()): CachedCatalog | undefined {
    const value = this.get<CachedCatalog>(CATALOG_KEY, uid, now);
    return isCachedCatalog(value) ? value : this.drop(CATALOG_KEY);
  }

  setCatalog(uid: string, value: CachedCatalog, now = Date.now()): void {
    this.set(CATALOG_KEY, uid, value, now);
  }

  getSeasons(uid: string, seriesId: string, now = Date.now()): RawDoc[] | undefined {
    const key = SEASONS_KEY + seriesId;
    const value = this.get<RawDoc[]>(key, uid, now);
    return Array.isArray(value) ? value : this.drop(key);
  }

  setSeasons(uid: string, seriesId: string, docs: RawDoc[], now = Date.now()): void {
    this.set(SEASONS_KEY + seriesId, uid, docs, now);
  }

  /** Removes every entry of this cache (other keys in the storage are left alone). */
  clear(): void {
    const storage = this.storage;
    if (!storage) {
      return;
    }
    try {
      const keys: string[] = [];
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index);
        if (key?.startsWith(CONTENT_CACHE_PREFIX)) {
          keys.push(key);
        }
      }
      keys.forEach((key) => storage.removeItem(key));
    } catch {
      // Storage unavailable: there is nothing to clear.
    }
  }

  /** Clears the cache after a permission error: the user may have lost access. */
  clearIfDenied(error: unknown): void {
    if (isPermissionDenied(error)) {
      this.clear();
    }
  }

  private get<T>(key: string, uid: string, now: number): T | undefined {
    let text: string | null;
    try {
      text = this.storage?.getItem(key) ?? null;
    } catch {
      return undefined;
    }
    if (text === null) {
      return undefined;
    }
    let entry: Partial<Entry<T>> | null;
    try {
      entry = JSON.parse(text) as Partial<Entry<T>> | null;
    } catch {
      return this.drop(key);
    }
    const age = now - (typeof entry?.savedAt === 'number' ? entry.savedAt : NaN);
    if (
      entry?.version !== VERSION ||
      entry.uid !== uid ||
      !(age >= 0 && age < CONTENT_CACHE_TTL_MS)
    ) {
      return this.drop(key);
    }
    return entry.value;
  }

  private set(key: string, uid: string, value: unknown, now: number): void {
    const entry: Entry<unknown> = { version: VERSION, uid, savedAt: now, value };
    try {
      this.storage?.setItem(key, JSON.stringify(entry));
    } catch {
      // Full or blocked: do not leave an old entry behind; the content stays in memory.
      this.drop(key);
    }
  }

  private drop(key: string): undefined {
    try {
      this.storage?.removeItem(key);
    } catch {
      // Storage unavailable.
    }
    return undefined;
  }
}

function isCachedCatalog(value: unknown): value is CachedCatalog {
  const catalog = value as Partial<{ kind: unknown; series: unknown }> | null | undefined;
  return (
    (catalog?.kind === 'firestore' && Array.isArray(catalog.series)) ||
    (catalog?.kind === 'legacy' && 'data' in catalog)
  );
}
