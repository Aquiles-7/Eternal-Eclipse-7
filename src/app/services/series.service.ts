import { Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  Catalog,
  Episode,
  EpisodeEntry,
  Season,
  SeasonEntry,
  Series,
  SeriesEntry,
  SeriesSummary,
} from '../models/series.model';
import { AuthService } from './auth.service';
import { CachedCatalog, ContentCache } from './content-cache';
import { ContentError, contentErrorMessage } from './content-error';
import {
  RawDoc,
  catalogFromContent,
  episodeCode,
  parseCatalog,
  parseSeasons,
  parseSeriesContent,
} from './series-content';

export { episodeCode } from './series-content';

/** Raw `settings/catalog` (`undefined` when it does not exist) and `series` documents. */
export interface CatalogSnapshot {
  settings: unknown;
  series: RawDoc[];
}

/** Where the content comes from. Every method rejects with a `ContentError` on failure. */
export interface SeriesSource {
  /** `settings/catalog` and the `series` collection. */
  loadCatalog(): Promise<CatalogSnapshot>;
  /** The season documents of one series. */
  loadSeasons(seriesId: string): Promise<RawDoc[]>;
  /** The raw `data` field of the old `content/series` document. */
  loadLegacy(): Promise<unknown>;
}

const firebaseBackend = () => import('../firebase/firebase-backend');

/** Source of the content. Overridable in tests. */
export const SERIES_SOURCE = new InjectionToken<SeriesSource>('SERIES_SOURCE', {
  providedIn: 'root',
  factory: () => ({
    loadCatalog: () => firebaseBackend().then((m) => m.loadCatalog()),
    loadSeasons: (seriesId) => firebaseBackend().then((m) => m.loadSeasons(seriesId)),
    loadLegacy: () => firebaseBackend().then((m) => m.loadSeriesData()),
  }),
});

export type ContentStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Display name of an episode: `<series title> - <code>`. */
export function episodeName(seriesTitle: string, code: string): string {
  return `${seriesTitle} - ${code}`;
}

/** Display name of a season: its title, or `Temporada <number>`. */
export function seasonTitle(number: number, title?: string): string {
  return title?.trim() || `Temporada ${number}`;
}

/** Logo and home tab title: the root `title`, or the first series title. */
export function siteTitle(data: {
  title?: string;
  series: readonly Pick<SeriesSummary, 'title'>[];
}): string {
  return data.title?.trim() || data.series[0]?.title.trim() || '';
}

/** Builds an episode from its entry, its season number and its series. */
export function toEpisode(
  entry: EpisodeEntry,
  seasonNumber: number,
  series: Pick<SeriesEntry, 'id' | 'title'>,
): Episode {
  const code = episodeCode(seasonNumber, entry.number);
  return {
    seriesId: series.id,
    seasonNumber,
    episodeNumber: entry.number,
    code,
    name: episodeName(series.title, code),
    title: entry.title,
    driveLink: entry.driveLink,
    image: entry.image,
  };
}

/**
 * Builds the displayed seasons of a series: sorts seasons and episodes numerically, resolves
 * names and codes, and leaves out seasons without episodes.
 */
export function buildSeasons(
  entries: readonly SeasonEntry[],
  series: Pick<SeriesEntry, 'id' | 'title'>,
): Season[] {
  return entries
    .filter((entry) => entry.episodes.length > 0)
    .map((entry) => ({
      seriesId: series.id,
      number: entry.number,
      title: seasonTitle(entry.number, entry.title),
      image: entry.image,
      episodes: entry.episodes
        .map((episode) => toEpisode(episode, entry.number, series))
        .sort((a, b) => a.episodeNumber - b.episodeNumber),
    }))
    .sort((a, b) => a.number - b.number);
}

/** Builds a displayed series from its summary and its seasons; `undefined` without episodes. */
export function buildSeriesFrom(
  summary: SeriesSummary,
  entries: readonly SeasonEntry[],
): Series | undefined {
  const seasons = buildSeasons(entries, summary);
  const firstEpisode = seasons.at(0)?.episodes.at(0);
  const latestEpisode = seasons.at(-1)?.episodes.at(-1);
  return firstEpisode && latestEpisode
    ? { ...summary, seasons, firstEpisode, latestEpisode }
    : undefined;
}

/**
 * Builds the displayed series, in content order, leaving out series without episodes.
 */
export function buildSeries(entries: readonly SeriesEntry[]): Series[] {
  const { catalog, seasons } = catalogFromContent({ series: [...entries] });
  return catalog.series.flatMap((summary) => {
    const series = buildSeriesFrom(summary, seasons.get(summary.id) ?? []);
    return series ? [series] : [];
  });
}

/** The episodes right before and after one, in series order; missing at either end. */
export interface AdjacentEpisodes {
  previous?: Episode;
  next?: Episode;
}

/**
 * Finds the episodes before and after `episode` in its series: by season, then by number,
 * crossing season boundaries but never into another series.
 */
export function adjacentEpisodes(
  series: Pick<Series, 'seasons'>,
  episode: Pick<Episode, 'seasonNumber' | 'episodeNumber'>,
): AdjacentEpisodes {
  // Seasons and episodes are already sorted by `buildSeasons`.
  const episodes = series.seasons.flatMap((season) => season.episodes);
  const index = episodes.findIndex(
    (item) =>
      item.seasonNumber === episode.seasonNumber && item.episodeNumber === episode.episodeNumber,
  );
  if (index === -1) {
    return {};
  }
  return { previous: episodes[index - 1], next: episodes[index + 1] };
}

/** Catalog and, when they are already known, the seasons of each series. */
interface LoadedCatalog {
  catalog: Catalog;
  seasons: Map<string, readonly SeasonEntry[]>;
}

/** A validated catalog and, when it was read from Firestore, the raw data to cache. */
interface CatalogRead {
  loaded: LoadedCatalog;
  raw?: CachedCatalog;
}

/** Outcome of loading the seasons of a series: `null` when they are loaded. */
type SeasonsOutcome = { error: unknown } | null;

/**
 * Single entry point to the content. After sign-in it loads the catalog (`settings/catalog` and
 * the `series` collection) and, when a page needs them, the seasons of one series. While the
 * `series` collection is empty, or not readable yet, it falls back to `content/series`, which
 * holds everything. Everything is validated and kept in memory; the raw data is also kept in
 * `sessionStorage` for 10 minutes (`ContentCache`), so a reload of the same user does not read
 * Firestore again. Cached data is validated again with the same parsers. Both are cleared on
 * sign-out, on a permission error and after an admin write (`invalidate()`).
 */
@Injectable({ providedIn: 'root' })
export class SeriesService {
  private readonly source = inject(SERIES_SOURCE);
  private readonly cache = inject(ContentCache);
  private readonly auth = inject(AuthService);

  private readonly catalog = signal<Catalog | null>(null);
  /** Seasons of each series already loaded, by series id. */
  private readonly seasonsById = signal<ReadonlyMap<string, readonly SeasonEntry[]>>(new Map());
  private readonly catalogStatus = signal<ContentStatus>('idle');
  private readonly catalogError = signal('');
  /** Message for a failed load of the seasons a page needs. */
  private readonly seasonsError = signal('');
  private pending: Promise<boolean> | null = null;
  private readonly pendingSeasons = new Map<string, Promise<SeasonsOutcome>>();
  /** Bumped by `clear()`, so a load that finishes after it is discarded. */
  private generation = 0;
  /** Set by `invalidate()`: the loaded content is outdated. */
  private stale = false;

  /** `error` also when the seasons of the current page could not be loaded. */
  readonly status = computed<ContentStatus>(() => {
    const status = this.catalogStatus();
    return status === 'ready' && this.seasonsError() ? 'error' : status;
  });
  /** Message for the user when `status` is `error`. */
  readonly error = computed(() => this.catalogError() || this.seasonsError());

  /** Logo and home tab title; empty while there is no content. */
  readonly siteTitle = computed(() => {
    const catalog = this.catalog();
    return catalog ? siteTitle(catalog) : '';
  });

  /** Series with at least one episode (`episodeCount` above 0), in catalog order. */
  readonly seriesList = computed<readonly SeriesSummary[]>(
    () => this.catalog()?.series.filter((series) => series.episodeCount > 0) ?? [],
  );

  /** Listed series whose seasons are loaded and have episodes, by id. */
  private readonly loadedSeries = computed(() => {
    const seasons = this.seasonsById();
    const result = new Map<string, Series>();
    for (const summary of this.seriesList()) {
      const entries = seasons.get(summary.id);
      const series = entries && buildSeriesFrom(summary, entries);
      if (series) {
        result.set(summary.id, series);
      }
    }
    return result;
  });

  constructor() {
    this.auth.signedOut.pipe(takeUntilDestroyed()).subscribe(() => this.clear());
  }

  /** Loads the catalog unless it is already loaded. Resolves `true` when ready; never rejects. */
  load(): Promise<boolean> {
    if (this.catalogStatus() === 'ready' && !this.stale) {
      return Promise.resolve(true);
    }
    this.stale = false;
    this.pending ??= this.fetchCatalog(this.generation);
    return this.pending;
  }

  /**
   * Loads the seasons of a listed series unless they are already loaded. Resolves `true` when
   * they are; never rejects. A failure is logged but not shown: see `ensureSeasons`.
   */
  async loadSeasons(seriesId: string): Promise<boolean> {
    return (await this.requestSeasons(seriesId)) === null;
  }

  /**
   * For the page being opened: loads the seasons of its series (when it is a listed one) and
   * shows a failure as the content error, with "Reintentar". A page without a series (or with
   * an unknown one) clears a previous failure.
   */
  async ensureSeasons(seriesId: string | null | undefined): Promise<void> {
    this.seasonsError.set('');
    if (!seriesId || !this.getSummary(seriesId)) {
      return;
    }
    const generation = this.generation;
    const outcome = await this.requestSeasons(seriesId);
    if (outcome && generation === this.generation) {
      this.seasonsError.set(contentErrorMessage(outcome.error));
    }
  }

  /**
   * After a change in the admin panel: the next `load()` (on the next navigation) reads
   * everything again from Firestore (the session cache is cleared). The current content stays
   * on screen until then; the seasons are forgotten, so they are read again too.
   */
  invalidate(): void {
    this.cache.clear();
    this.generation++;
    this.pending = null;
    this.pendingSeasons.clear();
    this.seasonsById.set(new Map());
    this.stale = true;
  }

  /** Forgets the content, in memory and in the session cache. */
  clear(): void {
    this.cache.clear();
    this.stale = false;
    this.generation++;
    this.pending = null;
    this.pendingSeasons.clear();
    this.catalog.set(null);
    this.seasonsById.set(new Map());
    this.catalogStatus.set('idle');
    this.catalogError.set('');
    this.seasonsError.set('');
  }

  private async fetchCatalog(generation: number): Promise<boolean> {
    // A refresh after `invalidate()` keeps the current content on screen ("Cargando…" only the
    // first time).
    if (!this.catalog()) {
      this.catalogStatus.set('loading');
    }
    this.catalogError.set('');
    const uid = this.confirmedUid();
    let read: CatalogRead | null = null;
    let failure: unknown;
    try {
      read = await this.readCatalog(uid);
    } catch (error) {
      failure = error;
    }
    if (generation !== this.generation) {
      return false;
    }
    this.pending = null;
    if (read) {
      if (uid && read.raw) {
        this.cache.setCatalog(uid, read.raw);
      }
      this.catalog.set(read.loaded.catalog);
      this.seasonsById.set(read.loaded.seasons);
      this.catalogStatus.set('ready');
      return true;
    }
    this.cache.clearIfDenied(failure);
    console.error(failure);
    this.catalogError.set(contentErrorMessage(failure));
    this.catalogStatus.set('error');
    return false;
  }

  /**
   * The uid whose content may be cached: only once Firebase Auth has reported the session
   * (`user` stays `undefined` until then).
   */
  private confirmedUid(): string | undefined {
    return this.auth.user()?.uid;
  }

  /**
   * The catalog from the session cache of `uid` when it is there and valid; otherwise read from
   * Firestore (`raw` is then what to cache).
   */
  private async readCatalog(uid: string | undefined): Promise<CatalogRead> {
    const cached = uid ? this.cache.getCatalog(uid) : undefined;
    if (cached) {
      try {
        return { loaded: parseRawCatalog(cached) };
      } catch (error) {
        console.warn('Discarding the cached content', error);
        this.cache.clear();
      }
    }
    const raw = await this.fetchRawCatalog();
    return { loaded: parseRawCatalog(raw), raw };
  }

  /**
   * The `series` collection and `settings/catalog`. While the collection is empty, or cannot be
   * read (the rules for it are not deployed yet), the old `content/series` document instead.
   */
  private async fetchRawCatalog(): Promise<CachedCatalog> {
    const snapshot = await this.source.loadCatalog().catch((error: unknown) => {
      if (error instanceof ContentError && error.reason === 'denied') {
        // Whatever is cached may no longer be allowed.
        this.cache.clear();
        return null;
      }
      throw error;
    });
    if (snapshot && snapshot.series.length > 0) {
      return { kind: 'firestore', settings: snapshot.settings, series: snapshot.series };
    }
    return { kind: 'legacy', data: await this.source.loadLegacy() };
  }

  private requestSeasons(seriesId: string): Promise<SeasonsOutcome> {
    if (this.seasonsById().has(seriesId)) {
      return Promise.resolve(null);
    }
    let pending = this.pendingSeasons.get(seriesId);
    if (!pending) {
      pending = this.fetchSeasons(seriesId, this.generation);
      this.pendingSeasons.set(seriesId, pending);
    }
    return pending;
  }

  private async fetchSeasons(seriesId: string, generation: number): Promise<SeasonsOutcome> {
    const uid = this.confirmedUid();
    let entries = uid ? this.cachedSeasons(uid, seriesId) : undefined;
    let raw: RawDoc[] | undefined;
    let failure: unknown;
    if (!entries) {
      try {
        raw = await this.source.loadSeasons(seriesId);
        entries = parseSeasons(seriesId, raw);
      } catch (error) {
        raw = undefined;
        failure = error;
      }
    }
    if (generation !== this.generation) {
      return { error: new Error('Discarded: the content was cleared') };
    }
    this.pendingSeasons.delete(seriesId);
    if (entries) {
      if (uid && raw) {
        this.cache.setSeasons(uid, seriesId, raw);
      }
      const loaded = entries;
      this.seasonsById.update((map) => new Map(map).set(seriesId, loaded));
      return null;
    }
    this.cache.clearIfDenied(failure);
    console.error(failure);
    return { error: failure };
  }

  /** The cached seasons of a series, validated; `undefined` when missing or invalid. */
  private cachedSeasons(uid: string, seriesId: string): SeasonEntry[] | undefined {
    const cached = this.cache.getSeasons(uid, seriesId);
    if (!cached) {
      return undefined;
    }
    try {
      return parseSeasons(seriesId, cached);
    } catch (error) {
      console.warn('Discarding the cached seasons', error);
      this.cache.clear();
      return undefined;
    }
  }

  /** A listed series (with episodes), whether or not its seasons are loaded. */
  getSummary(seriesId: string | null | undefined): SeriesSummary | undefined {
    return this.seriesList().find((series) => series.id === seriesId);
  }

  /** A listed series with its seasons; `undefined` until they are loaded. */
  getSeries(seriesId: string | null | undefined): Series | undefined {
    return seriesId ? this.loadedSeries().get(seriesId) : undefined;
  }

  getSeason(seriesId: string | null | undefined, seasonNumber: number): Season | undefined {
    return this.getSeries(seriesId)?.seasons.find((season) => season.number === seasonNumber);
  }

  findEpisode(
    seriesId: string | null | undefined,
    seasonNumber: number,
    episodeNumber: number,
  ): Episode | undefined {
    return this.getSeason(seriesId, seasonNumber)?.episodes.find(
      (episode) => episode.episodeNumber === episodeNumber,
    );
  }

  /** Finds a season from route params; `undefined` when invalid or unknown. */
  seasonFromParams(
    seriesId: string | null | undefined,
    seasonParam: string | null | undefined,
  ): Season | undefined {
    const number = parseRouteNumber(seasonParam);
    return number === undefined ? undefined : this.getSeason(seriesId, number);
  }

  /** Finds an episode from route params; `undefined` when invalid or unknown. */
  episodeFromParams(
    seriesId: string | null | undefined,
    seasonParam: string | null | undefined,
    episodeParam: string | null | undefined,
  ): Episode | undefined {
    const episodeNumber = parseRouteNumber(episodeParam);
    return episodeNumber === undefined
      ? undefined
      : this.seasonFromParams(seriesId, seasonParam)?.episodes.find(
          (episode) => episode.episodeNumber === episodeNumber,
        );
  }
}

/** Validates a raw catalog, from Firestore or from the session cache. */
function parseRawCatalog(raw: CachedCatalog): LoadedCatalog {
  return raw.kind === 'firestore'
    ? { catalog: parseCatalog(raw.settings, raw.series), seasons: new Map() }
    : catalogFromContent(parseSeriesContent(raw.data));
}

/** Parses a route param made only of digits; `undefined` otherwise. */
export function parseRouteNumber(value: string | null | undefined): number | undefined {
  return value && /^\d+$/.test(value) ? Number(value) : undefined;
}
