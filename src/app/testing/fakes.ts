import { Provider } from '@angular/core';
import { vi } from 'vitest';
import { SeriesData } from '../models/series.model';
import { ACCESS_SOURCE, AccessSource } from '../services/access.service';
import { ADMIN_BACKEND, AdminBackend } from '../services/admin.service';
import { AUTH_BACKEND, AuthBackend, AuthUser } from '../services/auth.service';
import { CONTENT_STORAGE } from '../services/content-cache';
import { RawDoc, countEpisodes } from '../services/series-content';
import { CatalogSnapshot, SERIES_SOURCE, SeriesSource } from '../services/series.service';

export const TEST_USER: AuthUser = { uid: 'user-1', email: 'ana@example.com' };

/** In-memory authentication: starts with `initialUser` and accepts one email and password. */
export class FakeAuthBackend implements AuthBackend {
  private callback: ((user: AuthUser | null) => void) | null = null;
  readonly signIn = vi.fn(async (email: string, password: string): Promise<AuthUser> => {
    if (email === TEST_USER.email && password === 'secret') {
      return TEST_USER;
    }
    throw Object.assign(new Error('bad credentials'), { code: 'auth/invalid-credential' });
  });
  readonly signOut = vi.fn(async () => undefined);

  constructor(private readonly initialUser: AuthUser | null = TEST_USER) {}

  onChange(callback: (user: AuthUser | null) => void): void {
    this.callback = callback;
    callback(this.initialUser);
  }

  /** Simulates a session change coming from the provider (e.g. sign-out in another tab). */
  emit(user: AuthUser | null): void {
    this.callback?.(user);
  }
}

/** Content for `SeriesSource` mocks: old content (or how to read it) or a ready source. */
export type FakeContent = SeriesData | (() => Promise<unknown>) | SeriesSource;

/**
 * Source with an empty `series` collection, so the content comes from `content/series`:
 * `data` as the JSON string stored there, or a function returning the raw field.
 */
export function fakeSource(data: SeriesData | (() => Promise<unknown>)): SeriesSource {
  return {
    loadCatalog: vi.fn(async (): Promise<CatalogSnapshot> => ({ settings: undefined, series: [] })),
    loadSeasons: vi.fn(async (): Promise<RawDoc[]> => []),
    loadLegacy: vi.fn(typeof data === 'function' ? data : async () => JSON.stringify(data)),
  };
}

/** Documents of the new model, as the backend hands them over. */
export interface FirestoreFixture {
  /** `settings/catalog`; `undefined` when it does not exist. */
  settings?: unknown;
  /** `series/{id}` documents. */
  series: RawDoc[];
  /** Season documents by series id. */
  seasons: Record<string, RawDoc[]>;
}

/** Fixed `updatedAt` for test documents (milliseconds). */
export const TEST_UPDATED_AT = Date.UTC(2026, 0, 1);

/** The same content as Firestore documents of the new model, with consistent counts. */
export function toFirestore(data: SeriesData): FirestoreFixture {
  return {
    settings:
      data.title === undefined ? undefined : { title: data.title, updatedAt: TEST_UPDATED_AT },
    series: data.series.map(({ id, title, subtitle, synopsis, image, backdrop = '', seasons }) => ({
      id,
      data: {
        title,
        subtitle,
        synopsis,
        image,
        backdrop,
        ...countEpisodes(seasons),
        updatedAt: TEST_UPDATED_AT,
      },
    })),
    seasons: Object.fromEntries(
      data.series.map((series) => [
        series.id,
        series.seasons.map((season) => ({
          id: String(season.number),
          data: { ...season, updatedAt: TEST_UPDATED_AT },
        })),
      ]),
    ),
  };
}

/**
 * Source backed by documents of the new model. `content/series` holds `legacy` (missing when
 * not given), so a test can tell which one was read.
 */
export function fakeFirestoreSource(fixture: FirestoreFixture, legacy?: SeriesData): SeriesSource {
  return {
    loadCatalog: vi.fn(async (): Promise<CatalogSnapshot> => ({
      settings: fixture.settings,
      series: fixture.series,
    })),
    loadSeasons: vi.fn(
      async (seriesId: string): Promise<RawDoc[]> => fixture.seasons[seriesId] ?? [],
    ),
    loadLegacy: vi.fn(async () => (legacy ? JSON.stringify(legacy) : undefined)),
  };
}

function toSource(content: FakeContent): SeriesSource {
  return typeof content === 'object' && 'loadCatalog' in content ? content : fakeSource(content);
}

/**
 * Fields of the user's own `allowedUsers/{uid}` document: `{}` (allowed, not an admin) by
 * default; `{ admin: true }` for an administrator.
 */
export function fakeAccess(data: unknown = {}): AccessSource {
  return { loadAccess: vi.fn(async () => data) };
}

/**
 * In-memory `Storage`, so tests never share the browser's `sessionStorage`. `failWrites`
 * makes `setItem` throw like a full storage.
 */
export class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  failWrites = false;

  get length(): number {
    return this.items.size;
  }

  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) {
      throw new DOMException('Storage is full', 'QuotaExceededError');
    }
    this.items.set(key, String(value));
  }

  removeItem(key: string): void {
    this.items.delete(key);
  }

  clear(): void {
    this.items.clear();
  }
}

/** Admin writes that must not happen in a test that does not expect them. */
const NO_ADMIN_BACKEND = new Proxy({} as AdminBackend, {
  get: (_target, name) => () => Promise.reject(new Error(`Unexpected admin call: ${String(name)}`)),
});

export interface FakeSessionOptions {
  /** Fields of `allowedUsers/{uid}` (default `{}`: not an admin). */
  access?: unknown;
  /** Admin backend; by default the content source when it implements it (`FakeStore`). */
  adminBackend?: AdminBackend;
  /** Storage of the content cache: a new empty `MemoryStorage` by default; `null` for none. */
  storage?: Storage | null;
}

/** Providers for a signed-in (or signed-out) session with the given content. */
export function provideFakeSession(
  content: FakeContent,
  backend: FakeAuthBackend = new FakeAuthBackend(),
  options: FakeSessionOptions = {},
): Provider[] {
  const source = toSource(content);
  const adminBackend =
    options.adminBackend ??
    ('saveCatalog' in source ? (source as unknown as AdminBackend) : NO_ADMIN_BACKEND);
  return [
    { provide: AUTH_BACKEND, useValue: backend },
    { provide: SERIES_SOURCE, useValue: source },
    { provide: ACCESS_SOURCE, useValue: fakeAccess(options.access ?? {}) },
    { provide: ADMIN_BACKEND, useValue: adminBackend },
    {
      provide: CONTENT_STORAGE,
      useValue: options.storage === undefined ? new MemoryStorage() : options.storage,
    },
  ];
}
