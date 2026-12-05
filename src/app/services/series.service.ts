import { Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  Episode,
  EpisodeEntry,
  Season,
  SeasonEntry,
  Series,
  SeriesData,
  SeriesEntry,
} from '../models/series.model';
import { AuthService } from './auth.service';
import { contentErrorMessage } from './content-error';
import { episodeCode, parseSeriesContent } from './series-content';

export { episodeCode } from './series-content';

/** Where the content comes from: the raw `data` field of `content/series`. */
export interface SeriesSource {
  load(): Promise<unknown>;
}

/** Source of the content. Overridable in tests. */
export const SERIES_SOURCE = new InjectionToken<SeriesSource>('SERIES_SOURCE', {
  providedIn: 'root',
  factory: () => ({
    load: () => import('../firebase/firebase-backend').then((m) => m.loadSeriesData()),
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
export function siteTitle(data: SeriesData): string {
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

/**
 * Builds the displayed series, in content order, leaving out series without episodes.
 */
export function buildSeries(entries: readonly SeriesEntry[]): Series[] {
  return entries.flatMap((entry) => {
    const seasons = buildSeasons(entry.seasons, entry);
    const firstEpisode = seasons.at(0)?.episodes.at(0);
    const latestEpisode = seasons.at(-1)?.episodes.at(-1);
    if (!firstEpisode || !latestEpisode) {
      return [];
    }
    const { id, title, subtitle, synopsis, image } = entry;
    const backdrop = entry.backdrop ?? '';
    return [
      { id, title, subtitle, synopsis, image, backdrop, seasons, firstEpisode, latestEpisode },
    ];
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

/**
 * Single entry point to the content. It is loaded after sign-in, validated, kept only in memory
 * and cleared on sign-out.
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

  /** Logo and home tab title; empty while there is no content. */
  readonly siteTitle = computed(() => {
    const data = this.data();
    return data ? siteTitle(data) : '';
  });

  /** Series with at least one episode, in content order. */
  readonly seriesList = computed<readonly Series[]>(() => {
    const data = this.data();
    return data ? buildSeries(data.series) : [];
  });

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

  getSeries(seriesId: string | null | undefined): Series | undefined {
    return this.seriesList().find((series) => series.id === seriesId);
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

/** Parses a route param made only of digits; `undefined` otherwise. */
export function parseRouteNumber(value: string | null | undefined): number | undefined {
  return value && /^\d+$/.test(value) ? Number(value) : undefined;
}
