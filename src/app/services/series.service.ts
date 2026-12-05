import { Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  Episode,
  EpisodeEntry,
  Season,
  SeasonEntry,
  SeriesData,
  SeriesInfo,
} from '../models/series.model';
import { AuthService } from './auth.service';
import { contentErrorMessage } from './content-error';
import { episodeCode, parseSeriesContent } from './series-content';

export { episodeCode } from './series-content';

/** Where the series content comes from: the raw `data` field of `content/series`. */
export interface SeriesSource {
  load(): Promise<unknown>;
}

/** Source of the series content. Overridable in tests. */
export const SERIES_SOURCE = new InjectionToken<SeriesSource>('SERIES_SOURCE', {
  providedIn: 'root',
  factory: () => ({
    load: () => import('../firebase/firebase-backend').then((m) => m.loadSeriesData()),
  }),
});

export type ContentStatus = 'idle' | 'loading' | 'ready' | 'error';

const EMPTY_SERIES: SeriesInfo = { title: '', subtitle: '', synopsis: '', image: '' };

/** Display name of an episode: `<series title> - <code>`. */
export function episodeName(seriesTitle: string, code: string): string {
  return `${seriesTitle} - ${code}`;
}

/** Display name of a season: its title, or `Temporada <number>`. */
export function seasonTitle(number: number, title?: string): string {
  return title?.trim() || `Temporada ${number}`;
}

/** Builds an episode from its entry, its season number and the series title. */
export function toEpisode(entry: EpisodeEntry, seasonNumber: number, seriesTitle: string): Episode {
  const code = episodeCode(seasonNumber, entry.number);
  return {
    seasonNumber,
    episodeNumber: entry.number,
    code,
    name: episodeName(seriesTitle, code),
    title: entry.title,
    driveLink: entry.driveLink,
    image: entry.image,
  };
}

/**
 * Builds the displayed seasons: sorts seasons and episodes numerically, resolves names and codes,
 * and leaves out seasons without episodes.
 */
export function buildSeasons(entries: readonly SeasonEntry[], seriesTitle: string): Season[] {
  return entries
    .filter((entry) => entry.episodes.length > 0)
    .map((entry) => ({
      number: entry.number,
      title: seasonTitle(entry.number, entry.title),
      image: entry.image,
      episodes: entry.episodes
        .map((episode) => toEpisode(episode, entry.number, seriesTitle))
        .sort((a, b) => a.episodeNumber - b.episodeNumber),
    }))
    .sort((a, b) => a.number - b.number);
}

/**
 * Single entry point to the series content. The content is loaded after sign-in, validated,
 * kept only in memory and cleared on sign-out.
 */
@Injectable({ providedIn: 'root' })
export class SeriesService {
  private readonly source = inject(SERIES_SOURCE);

  private readonly data = signal<SeriesData | null>(null);
  private readonly currentStatus = signal<ContentStatus>('idle');
  private readonly currentError = signal('');
  private pending: Promise<boolean> | null = null;
  /** Bumped by `clear()`, so a load that finishes after it is discarded. */
  private generation = 0;

  readonly status = this.currentStatus.asReadonly();
  /** Message for the user when `status` is `error`. */
  readonly error = this.currentError.asReadonly();

  readonly series = computed(() => this.data()?.series ?? EMPTY_SERIES);

  readonly seriesTitle = computed(() => this.series().title);

  readonly seasons = computed<readonly Season[]>(() => {
    const data = this.data();
    return data ? buildSeasons(data.seasons, data.series.title) : [];
  });

  /** Most recent episode: highest season, then highest episode number. */
  readonly latestEpisode = computed(() => this.seasons().at(-1)?.episodes.at(-1));

  constructor() {
    inject(AuthService)
      .signedOut.pipe(takeUntilDestroyed())
      .subscribe(() => this.clear());
  }

  /** Loads the content unless it is already loaded. Resolves `true` when ready; never rejects. */
  load(): Promise<boolean> {
    if (this.currentStatus() === 'ready') {
      return Promise.resolve(true);
    }
    this.pending ??= this.fetch(this.generation);
    return this.pending;
  }

  /** Forgets the content. */
  clear(): void {
    this.generation++;
    this.pending = null;
    this.data.set(null);
    this.currentStatus.set('idle');
    this.currentError.set('');
  }

  private async fetch(generation: number): Promise<boolean> {
    this.currentStatus.set('loading');
    this.currentError.set('');
    let data: SeriesData | null = null;
    let failure: unknown;
    try {
      data = parseSeriesContent(await this.source.load());
    } catch (error) {
      failure = error;
    }
    if (generation !== this.generation) {
      return false;
    }
    this.pending = null;
    if (data) {
      this.data.set(data);
      this.currentStatus.set('ready');
      return true;
    }
    console.error(failure);
    this.currentError.set(contentErrorMessage(failure));
    this.currentStatus.set('error');
    return false;
  }

  getSeason(seasonNumber: number): Season | undefined {
    return this.seasons().find((season) => season.number === seasonNumber);
  }

  findEpisode(seasonNumber: number, episodeNumber: number): Episode | undefined {
    return this.getSeason(seasonNumber)?.episodes.find(
      (episode) => episode.episodeNumber === episodeNumber,
    );
  }

  /** Finds a season from a route param; `undefined` when invalid or unknown. */
  seasonFromParam(seasonParam: string | null | undefined): Season | undefined {
    const number = parseRouteNumber(seasonParam);
    return number === undefined ? undefined : this.getSeason(number);
  }

  /** Finds an episode from route params; `undefined` when invalid or unknown. */
  episodeFromParams(
    seasonParam: string | null | undefined,
    episodeParam: string | null | undefined,
  ): Episode | undefined {
    const episodeNumber = parseRouteNumber(episodeParam);
    return episodeNumber === undefined
      ? undefined
      : this.seasonFromParam(seasonParam)?.episodes.find(
          (episode) => episode.episodeNumber === episodeNumber,
        );
  }
}

/** Parses a route param made only of digits; `undefined` otherwise. */
export function parseRouteNumber(value: string | null | undefined): number | undefined {
  return value && /^\d+$/.test(value) ? Number(value) : undefined;
}
