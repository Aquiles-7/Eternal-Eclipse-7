import { TestBed } from '@angular/core/testing';
import { FakeStore } from '../testing/fake-store';
import { FakeAuthBackend, MemoryStorage, TEST_USER, provideFakeSession } from '../testing/fakes';
import { makeContent } from '../testing/series-data';
import { AdminError } from './admin-error';
import { AdminService } from './admin.service';
import { ACCESS_SOURCE, AccessService } from './access.service';
import { AuthBackend, AuthUser } from './auth.service';
import {
  CONTENT_CACHE_PREFIX,
  CONTENT_CACHE_TTL_MS,
  CONTENT_STORAGE,
  CachedCatalog,
  ContentCache,
  isPermissionDenied,
} from './content-cache';
import { ContentError } from './content-error';
import { SeriesService } from './series.service';

const UID = TEST_USER.uid;
const NOW = Date.UTC(2026, 11, 5, 12);
const catalog: CachedCatalog = { kind: 'firestore', settings: undefined, series: [] };
const seasons = [{ id: '1', data: { number: 1 } }];

const data = makeContent(
  [
    {
      id: 'mi-serie',
      title: 'Mi Serie',
      seasons: [
        { number: 1, episodes: [1, 2] },
        { number: 2, episodes: [1] },
      ],
    },
  ],
  'Mi Sitio',
);

function cacheKeys(storage: Storage): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key?.startsWith(CONTENT_CACHE_PREFIX)) {
      keys.push(key);
    }
  }
  return keys;
}

describe('ContentCache', () => {
  function setup(storage: Storage | null = new MemoryStorage()) {
    TestBed.configureTestingModule({
      providers: [{ provide: CONTENT_STORAGE, useValue: storage }],
    });
    return { cache: TestBed.inject(ContentCache), storage };
  }

  it('returns the catalog and the seasons only to the user that stored them', () => {
    const { cache, storage } = setup();
    cache.setCatalog(UID, catalog, NOW);
    cache.setSeasons(UID, 'mi-serie', seasons, NOW);
    expect(cache.getCatalog(UID, NOW)).toEqual(catalog);
    expect(cache.getSeasons(UID, 'mi-serie', NOW)).toEqual(seasons);
    expect(cache.getSeasons(UID, 'otra', NOW)).toBeUndefined();

    expect(cache.getCatalog('user-2', NOW)).toBeUndefined();
    expect(cache.getSeasons('user-2', 'mi-serie', NOW)).toBeUndefined();
    // Another user's entries are removed, not just skipped.
    expect(cacheKeys(storage!)).toEqual([]);
  });

  it('expires entries after 10 minutes, and ignores entries from the future', () => {
    const { cache } = setup();
    cache.setCatalog(UID, catalog, NOW);
    expect(cache.getCatalog(UID, NOW + CONTENT_CACHE_TTL_MS - 1)).toEqual(catalog);
    expect(cache.getCatalog(UID, NOW + CONTENT_CACHE_TTL_MS)).toBeUndefined();
    expect(cache.getCatalog(UID, NOW)).toBeUndefined();

    cache.setCatalog(UID, catalog, NOW + 60_000);
    expect(cache.getCatalog(UID, NOW)).toBeUndefined();
    expect(CONTENT_CACHE_TTL_MS).toBe(10 * 60 * 1000);
  });

  it.each([
    ['text that is not JSON', '{'],
    ['null', 'null'],
    ['another version', JSON.stringify({ version: 99, uid: UID, savedAt: NOW, value: catalog })],
    ['no date', JSON.stringify({ version: 1, uid: UID, value: catalog })],
    ['an unknown shape', JSON.stringify({ version: 1, uid: UID, savedAt: NOW, value: {} })],
  ])('discards and removes %s', (_case, text) => {
    const { cache, storage } = setup();
    storage!.setItem(`${CONTENT_CACHE_PREFIX}catalog`, text);
    expect(cache.getCatalog(UID, NOW)).toBeUndefined();
    expect(storage!.getItem(`${CONTENT_CACHE_PREFIX}catalog`)).toBeNull();
  });

  it('clears only its own keys', () => {
    const { cache, storage } = setup();
    storage!.setItem('other', 'x');
    cache.setCatalog(UID, catalog, NOW);
    cache.setSeasons(UID, 'a', seasons, NOW);
    cache.setSeasons(UID, 'b', seasons, NOW);
    cache.clear();
    expect(cacheKeys(storage!)).toEqual([]);
    expect(storage!.getItem('other')).toBe('x');
  });

  it('clears on permission errors only', () => {
    const { cache, storage } = setup();
    cache.setCatalog(UID, catalog, NOW);
    cache.clearIfDenied(new ContentError('unavailable', 'offline'));
    expect(cacheKeys(storage!)).toHaveLength(1);
    cache.clearIfDenied(new ContentError('denied', 'no access'));
    expect(cacheKeys(storage!)).toEqual([]);
  });

  it('does nothing without storage', () => {
    const { cache } = setup(null);
    cache.setCatalog(UID, catalog, NOW);
    expect(cache.getCatalog(UID, NOW)).toBeUndefined();
    expect(() => cache.clear()).not.toThrow();
  });

  it('survives a full storage, without leaving an old entry behind', () => {
    const storage = new MemoryStorage();
    const { cache } = setup(storage);
    cache.setCatalog(UID, catalog, NOW);
    storage.failWrites = true;
    expect(() => cache.setCatalog(UID, catalog, NOW + 1)).not.toThrow();
    expect(cache.getCatalog(UID, NOW + 1)).toBeUndefined();
  });

  it('survives a storage that throws on every call', () => {
    const broken = {
      get length(): number {
        throw new Error('blocked');
      },
      key: () => {
        throw new Error('blocked');
      },
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
      clear: () => undefined,
    } as Storage;
    const { cache } = setup(broken);
    expect(() => cache.setCatalog(UID, catalog, NOW)).not.toThrow();
    expect(cache.getCatalog(UID, NOW)).toBeUndefined();
    expect(() => cache.clear()).not.toThrow();
  });

  it.each([
    [new ContentError('denied', 'x'), true],
    [new AdminError('denied', 'x'), true],
    [{ code: 'permission-denied' }, true],
    [new ContentError('unavailable', 'x'), false],
    [new AdminError('conflict', 'x'), false],
    [new Error('x'), false],
    [null, false],
  ])('isPermissionDenied(%s) is %s', (error, denied) => {
    expect(isPermissionDenied(error)).toBe(denied);
  });
});

/** Authentication that has not reported the session yet. */
class PendingAuthBackend implements AuthBackend {
  callback: ((user: AuthUser | null) => void) | null = null;
  onChange(callback: (user: AuthUser | null) => void): void {
    this.callback = callback;
  }
  signIn = vi.fn();
  signOut = vi.fn(async () => undefined);
}

describe('SeriesService with the session cache', () => {
  /** A new app on the same tab (a page reload): fresh services, same storage and Firestore. */
  function reload(
    store: FakeStore,
    storage: Storage | null,
    backend: AuthBackend = new FakeAuthBackend(),
  ) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: provideFakeSession(store, backend as FakeAuthBackend, { storage }),
    });
    return TestBed.inject(SeriesService);
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not read Firestore again after a reload', async () => {
    const store = FakeStore.from(data);
    const storage = new MemoryStorage();
    let service = reload(store, storage);
    await service.load();
    await service.loadSeasons('mi-serie');

    service = reload(store, storage);
    expect(await service.load()).toBe(true);
    expect(await service.loadSeasons('mi-serie')).toBe(true);
    expect(service.siteTitle()).toBe('Mi Sitio');
    expect(service.getSeries('mi-serie')?.seasons.map((season) => season.number)).toEqual([1, 2]);
    expect(store.loadCatalog).toHaveBeenCalledTimes(1);
    expect(store.loadSeasons).toHaveBeenCalledTimes(1);
  });

  it('caches the old content/series document too', async () => {
    const store = FakeStore.from(null, data);
    const storage = new MemoryStorage();
    await reload(store, storage).load();

    const service = reload(store, storage);
    expect(await service.load()).toBe(true);
    expect(service.getSeries('mi-serie')).toBeDefined();
    expect(store.loadLegacy).toHaveBeenCalledTimes(1);
  });

  it('reads Firestore again after 10 minutes', async () => {
    const store = FakeStore.from(data);
    const storage = new MemoryStorage();
    await reload(store, storage).load();

    vi.setSystemTime(NOW + CONTENT_CACHE_TTL_MS);
    store.touchCatalog({ title: 'Nuevo' });
    const service = reload(store, storage);
    await service.load();
    expect(service.siteTitle()).toBe('Nuevo');
    expect(store.loadCatalog).toHaveBeenCalledTimes(2);
  });

  it('does not give one user the content cached for another', async () => {
    const store = FakeStore.from(data);
    const storage = new MemoryStorage();
    await reload(store, storage).load();

    const other = new FakeAuthBackend({ uid: 'user-2', email: 'otra@example.com' });
    await reload(store, storage, other).load();
    expect(store.loadCatalog).toHaveBeenCalledTimes(2);
  });

  it('does not use or fill the cache before Firebase Auth reports the user', async () => {
    const store = FakeStore.from(data);
    const storage = new MemoryStorage();
    await reload(store, storage).load();
    store.loadCatalog.mockClear();

    const pending = new PendingAuthBackend();
    const service = reload(store, storage, pending);
    await service.load();
    expect(store.loadCatalog).toHaveBeenCalledTimes(1);
  });

  it('clears the cache on sign-out and when the session is lost', async () => {
    const store = FakeStore.from(data);
    const storage = new MemoryStorage();
    const backend = new FakeAuthBackend();
    const service = reload(store, storage, backend);
    await service.load();
    expect(cacheKeys(storage)).not.toEqual([]);

    backend.emit(null);
    expect(cacheKeys(storage)).toEqual([]);
  });

  it('clears the cache on a permission error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = FakeStore.from(data);
    const storage = new MemoryStorage();
    const service = reload(store, storage);
    await service.load();
    store.loadSeasons.mockRejectedValueOnce(new ContentError('denied', 'no access'));
    expect(await service.loadSeasons('mi-serie')).toBe(false);
    expect(cacheKeys(storage)).toEqual([]);
  });

  it('discards invalid cached data and reads Firestore', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = FakeStore.from(data);
    const storage = new MemoryStorage();
    await reload(store, storage).load();
    const key = `${CONTENT_CACHE_PREFIX}catalog`;
    const entry = JSON.parse(storage.getItem(key)!);
    entry.value.series[0].data.title = '';
    storage.setItem(key, JSON.stringify(entry));

    const service = reload(store, storage);
    expect(await service.load()).toBe(true);
    expect(service.getSummary('mi-serie')?.title).toBe('Mi Serie');
    expect(store.loadCatalog).toHaveBeenCalledTimes(2);
  });

  it('discards invalid cached seasons', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = FakeStore.from(data);
    const storage = new MemoryStorage();
    const first = reload(store, storage);
    await first.load();
    await first.loadSeasons('mi-serie');
    const key = `${CONTENT_CACHE_PREFIX}seasons.mi-serie`;
    const entry = JSON.parse(storage.getItem(key)!);
    entry.value[0].data.number = 'x';
    storage.setItem(key, JSON.stringify(entry));

    const service = reload(store, storage);
    await service.load();
    expect(await service.loadSeasons('mi-serie')).toBe(true);
    expect(store.loadSeasons).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['full', () => Object.assign(new MemoryStorage(), { failWrites: true })],
    ['unavailable', () => null],
  ])('keeps working from memory when storage is %s', async (_case, makeStorage) => {
    const store = FakeStore.from(data);
    const service = reload(store, makeStorage());
    expect(await service.load()).toBe(true);
    expect(await service.loadSeasons('mi-serie')).toBe(true);
    expect(service.getSeries('mi-serie')).toBeDefined();
  });

  it('invalidate() clears the cache, so the next load reads Firestore', async () => {
    const store = FakeStore.from(data);
    const storage = new MemoryStorage();
    const service = reload(store, storage);
    await service.load();
    service.invalidate();
    expect(cacheKeys(storage)).toEqual([]);
    await service.load();
    expect(store.loadCatalog).toHaveBeenCalledTimes(2);
  });
});

describe('admin reads and the session cache', () => {
  function setup(access: unknown = { admin: true }) {
    const store = FakeStore.from(data);
    const storage = new MemoryStorage();
    TestBed.configureTestingModule({
      providers: provideFakeSession(store, undefined, { storage, access }),
    });
    return { store, storage };
  }

  async function fillCache(): Promise<void> {
    const content = TestBed.inject(SeriesService);
    await content.load();
    await content.loadSeasons('mi-serie');
  }

  it('the panel, import and export always read Firestore', async () => {
    const { store } = setup();
    await fillCache();
    const admin = TestBed.inject(AdminService);
    await admin.loadCatalog();
    await admin.loadSeries('mi-serie');
    await admin.prepareImport();
    await admin.exportCatalog();
    expect(store.loadCatalog).toHaveBeenCalledTimes(4);
    expect(store.loadSeasons).toHaveBeenCalledTimes(3);
  });

  it('an admin write clears the cache', async () => {
    const { storage } = setup();
    await fillCache();
    await TestBed.inject(AdminService)
      .saveCatalog('Otro', null)
      .catch(() => undefined);
    expect(cacheKeys(storage)).toEqual([]);
  });

  it('a permission error in the panel clears the cache', async () => {
    const { store, storage } = setup();
    await fillCache();
    store.loadCatalog.mockRejectedValueOnce(new ContentError('denied', 'no access'));
    await expect(TestBed.inject(AdminService).loadCatalog()).rejects.toThrow();
    expect(cacheKeys(storage)).toEqual([]);
  });

  it('never stores the admin flag', async () => {
    const { storage } = setup();
    expect(await TestBed.inject(AccessService).load()).toBe(true);
    expect(storage.length).toBe(0);
  });

  it('a permission error reading allowedUsers clears the cache', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = FakeStore.from(data);
    const storage = new MemoryStorage();
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeSession(store, undefined, { storage }),
        {
          provide: ACCESS_SOURCE,
          useValue: { loadAccess: async () => Promise.reject(new ContentError('denied', 'x')) },
        },
      ],
    });
    await fillCache();
    expect(await TestBed.inject(AccessService).load()).toBe(false);
    expect(cacheKeys(storage)).toEqual([]);
  });
});

describe('revoked access and the session cache', () => {
  it('clears the cache when allowedUsers/{uid} no longer exists', async () => {
    const store = FakeStore.from(data);
    const storage = new MemoryStorage();
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeSession(store, undefined, { storage }),
        { provide: ACCESS_SOURCE, useValue: { loadAccess: async () => undefined } },
      ],
    });
    await TestBed.inject(SeriesService).load();
    expect(cacheKeys(storage)).not.toEqual([]);
    expect(await TestBed.inject(AccessService).load()).toBe(false);
    expect(cacheKeys(storage)).toEqual([]);
  });
});
