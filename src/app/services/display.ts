/* Links and labels shared by the screens. */
import { Episode, Season, Series } from '../models/series.model';

/** Router commands for each screen, so every link is built the same way. */
export function seriesLink(seriesId: string): (string | number)[] {
  return ['/series', seriesId];
}

export function seasonLink(season: Pick<Season, 'seriesId' | 'number'>): (string | number)[] {
  return [...seriesLink(season.seriesId), 'seasons', season.number];
}

export function episodeLink(episode: Episode): (string | number)[] {
  return [
    ...seasonLink({ seriesId: episode.seriesId, number: episode.seasonNumber }),
    'episodes',
    episode.episodeNumber,
  ];
}

/** `1 temporada`, `3 episodios`. */
export function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** `2 temporadas · 5 episodios`. */
export function countSummary(seasonCount: number, episodeCount: number): string {
  return `${countLabel(seasonCount, 'temporada', 'temporadas')} · ${countLabel(episodeCount, 'episodio', 'episodios')}`;
}

/** `2 temporadas · 5 episodios`, counted from the displayed seasons. */
export function seriesSummary(seasons: readonly Season[]): string {
  const episodes = seasons.reduce((total, season) => total + season.episodes.length, 0);
  return countSummary(seasons.length, episodes);
}

/** Large background of a series: its backdrop, else its image (empty: gradient). */
export function seriesBackdrop(series: Pick<Series, 'backdrop' | 'image'>): string {
  return series.backdrop || series.image;
}

/** Scripted scrolling: smooth, unless the user prefers reduced motion. */
export function scrollBehavior(): ScrollBehavior {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

/** Card image of a series: its image, else its backdrop (empty: gradient). */
export function seriesCardImage(series: Pick<Series, 'backdrop' | 'image'>): string {
  return series.image || series.backdrop;
}
