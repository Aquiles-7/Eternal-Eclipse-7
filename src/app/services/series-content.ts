import { extractDriveId } from '../components/video-player/video-player';
import { SeasonEntry, SeriesData } from '../models/series.model';
import { ContentError } from './content-error';

/** Empty, an `https://` URL, or a path relative to `public/` (no leading slash, no scheme). */
export const IMAGE_PATH_PATTERN = /^$|^https:\/\/\S+$|^(?![/\\])(?![a-z][a-z0-9+.-]*:)\S+$/i;

const SERIES_FIELDS = ['image', 'subtitle', 'synopsis', 'title'];
const SEASON_FIELDS = ['episodes', 'image', 'number', 'title'];
const EPISODE_FIELDS = ['driveLink', 'image', 'number', 'title'];

/** `S<season>E<episode>`, both numbers padded to at least two digits, e.g. `S02E16`. */
export function episodeCode(seasonNumber: number, episodeNumber: number): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `S${pad(seasonNumber)}E${pad(episodeNumber)}`;
}

/**
 * Parses and validates the series content (the JSON stored in `content/series`, field `data`).
 * Throws a `ContentError` with reason `invalid` listing every problem found.
 */
export function parseSeriesContent(raw: unknown): SeriesData {
  if (typeof raw !== 'string') {
    throw invalid(['"data" is not a string']);
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (cause) {
    throw new ContentError('invalid', 'Invalid series content: "data" is not valid JSON', {
      cause,
    });
  }
  const problems = validateSeriesData(value);
  if (problems.length > 0) {
    throw invalid(problems);
  }
  return value as SeriesData;
}

/** Every problem in the series content; empty when it is valid. */
export function validateSeriesData(value: unknown): string[] {
  if (!isObject(value)) {
    return ['root: not an object'];
  }
  const problems = checkFields('root', value, ['seasons', 'series']);
  if (isObject(value['series'])) {
    const series = value['series'];
    problems.push(...checkFields('series', series, SERIES_FIELDS));
    problems.push(...checkStrings('series', series, SERIES_FIELDS));
    if (typeof series['title'] === 'string' && series['title'].trim() === '') {
      problems.push('series: empty "title"');
    }
    problems.push(...checkImage('series', series['image']));
  } else if ('series' in value) {
    problems.push('series: not an object');
  }

  if (!Array.isArray(value['seasons'])) {
    if ('seasons' in value) {
      problems.push('seasons: not a list');
    }
    return problems;
  }
  value['seasons'].forEach((season: unknown, index) => {
    problems.push(...checkSeason(season, index));
  });
  if (problems.length === 0) {
    problems.push(...findRepeatedNumbers(value['seasons'] as SeasonEntry[]).map(repeatedLabel));
  }
  return problems;
}

function checkSeason(season: unknown, index: number): string[] {
  if (!isObject(season)) {
    return [`seasons[${index}]: not an object`];
  }
  const number = season['number'];
  const label = isPositiveInteger(number) ? `season ${number}` : `seasons[${index}]`;
  const problems = [
    ...checkFields(label, season, SEASON_FIELDS),
    ...checkStrings(label, season, ['title', 'image']),
    ...checkImage(label, season['image']),
  ];
  if (!isPositiveInteger(number)) {
    problems.push(`${label}: "number" is not a positive integer`);
  }
  if (!Array.isArray(season['episodes'])) {
    problems.push(`${label}: "episodes" is not a list`);
    return problems;
  }
  season['episodes'].forEach((episode: unknown, episodeIndex) => {
    problems.push(...checkEpisode(episode, label, number, episodeIndex));
  });
  return problems;
}

function checkEpisode(
  episode: unknown,
  seasonLabel: string,
  seasonNumber: unknown,
  index: number,
): string[] {
  if (!isObject(episode)) {
    return [`${seasonLabel}, episodes[${index}]: not an object`];
  }
  const number = episode['number'];
  const label =
    isPositiveInteger(seasonNumber) && isPositiveInteger(number)
      ? episodeCode(seasonNumber, number)
      : `${seasonLabel}, episodes[${index}]`;
  const problems = [
    ...checkFields(label, episode, EPISODE_FIELDS),
    ...checkStrings(label, episode, ['title', 'driveLink', 'image']),
    ...checkImage(label, episode['image']),
  ];
  if (!isPositiveInteger(number)) {
    problems.push(`${label}: "number" is not a positive integer`);
  }
  const driveLink = episode['driveLink'];
  if (typeof driveLink === 'string' && driveLink !== '' && extractDriveId(driveLink) === null) {
    problems.push(`${label}: invalid "driveLink"`);
  }
  return problems;
}

/** Missing and unexpected fields of an object. */
function checkFields(label: string, value: Record<string, unknown>, expected: string[]): string[] {
  const keys = Object.keys(value);
  return [
    ...expected.filter((key) => !keys.includes(key)).map((key) => `${label}: missing "${key}"`),
    ...keys.filter((key) => !expected.includes(key)).map((key) => `${label}: unexpected "${key}"`),
  ];
}

function checkStrings(label: string, value: Record<string, unknown>, fields: string[]): string[] {
  return fields
    .filter((field) => field in value && typeof value[field] !== 'string')
    .map((field) => `${label}: "${field}" is not text`);
}

function checkImage(label: string, image: unknown): string[] {
  return typeof image === 'string' && !IMAGE_PATH_PATTERN.test(image)
    ? [`${label}: invalid "image"`]
    : [];
}

/** Values that appear more than once, each listed once, in order of first repetition. */
function repeated<T>(values: readonly T[]): T[] {
  const seen = new Set<T>();
  const result = new Set<T>();
  for (const value of values) {
    if (seen.has(value)) {
      result.add(value);
    }
    seen.add(value);
  }
  return [...result];
}

/**
 * Describes every repeated season number (`season 2`) and every episode number repeated inside
 * a season (`S02E16`). Empty when nothing is repeated.
 */
export function findRepeatedNumbers(seasons: readonly SeasonEntry[]): string[] {
  const repeatedSeasons = repeated(seasons.map((season) => season.number)).map(
    (number) => `season ${number}`,
  );
  const repeatedEpisodes = seasons.flatMap((season) =>
    repeated(season.episodes.map((episode) => episode.number)).map((number) =>
      episodeCode(season.number, number),
    ),
  );
  return [...repeatedSeasons, ...repeatedEpisodes];
}

function repeatedLabel(label: string): string {
  return `${label}: repeated number`;
}

function invalid(problems: string[]): ContentError {
  return new ContentError('invalid', `Invalid series content:\n- ${problems.join('\n- ')}`);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0;
}
