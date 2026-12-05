import { extractDriveId } from '../components/video-player/video-player';
import { SeasonEntry, SeriesData, SeriesEntry } from '../models/series.model';
import { ContentError } from './content-error';

/** Empty, an `https://` URL, or a path relative to `public/` (no leading slash, no scheme). */
export const IMAGE_PATH_PATTERN = /^$|^https:\/\/\S+$|^(?![/\\])(?![a-z][a-z0-9+.-]*:)\S+$/i;

/** Series id: lowercase letters and digits, optionally separated by single dashes. */
export const SERIES_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const ROOT_FIELDS = ['series'];
const LEGACY_ROOT_FIELDS = ['series', 'seasons'];
const OPTIONAL_ROOT_FIELDS = ['title'];
const SERIES_FIELDS = ['id', 'image', 'seasons', 'subtitle', 'synopsis', 'title'];
const OPTIONAL_SERIES_FIELDS = ['backdrop'];
/** Id given to the series of old content when its title yields no usable id. */
const LEGACY_SERIES_ID = 'serie';
const SEASON_FIELDS = ['episodes', 'image', 'number', 'title'];
const EPISODE_FIELDS = ['driveLink', 'image', 'number', 'title'];

/** `S<season>E<episode>`, both numbers padded to at least two digits, e.g. `S02E16`. */
export function episodeCode(seasonNumber: number, episodeNumber: number): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `S${pad(seasonNumber)}E${pad(episodeNumber)}`;
}

/**
 * Parses and validates the content (the JSON stored in `content/series`, field `data`).
 * Content in the old single-series format is accepted and converted to the current one.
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
  return (
    isLegacyContent(value) ? fromLegacyContent(value as Record<string, unknown>) : value
  ) as SeriesData;
}

/**
 * Old single-series format: `{ "series": { ... }, "seasons": [ ... ] }`, with `series` as an
 * object instead of a list.
 */
function isLegacyContent(value: unknown): boolean {
  return isObject(value) && isObject(value['series']);
}

/**
 * Wraps old content as a list with one series; its id comes from the title (`mi-serie`) unless
 * it has one. A missing `seasons` becomes empty: the root check already reports it.
 */
function fromLegacyContent(value: Record<string, unknown>): Record<string, unknown> {
  const { series, seasons = [], ...root } = value;
  const entry = series as Record<string, unknown>;
  return { ...root, series: [{ id: legacySeriesId(entry['title']), ...entry, seasons }] };
}

/** `Mi Serie Ñandú` → `mi-serie-nandu`; `serie` when nothing usable is left. */
export function legacySeriesId(title: unknown): string {
  const id =
    typeof title === 'string'
      ? title
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
      : '';
  return id || LEGACY_SERIES_ID;
}

/** Every problem in the content (current or old format); empty when it is valid. */
export function validateSeriesData(value: unknown): string[] {
  if (!isObject(value)) {
    return ['root: not an object'];
  }
  if (isLegacyContent(value)) {
    return [
      ...checkFields('root', value, LEGACY_ROOT_FIELDS, OPTIONAL_ROOT_FIELDS),
      ...validateSeriesData(fromLegacyContent(value)).filter(
        (problem) => !problem.startsWith('root:'),
      ),
    ];
  }
  const problems = [
    ...checkFields('root', value, ROOT_FIELDS, OPTIONAL_ROOT_FIELDS),
    ...checkStrings('root', value, ['title']),
  ];

  const list = value['series'];
  if (!Array.isArray(list)) {
    if ('series' in value) {
      problems.push('series: not a list');
    }
    return problems;
  }
  if (list.length === 0) {
    problems.push('series: empty list');
  }
  list.forEach((series: unknown, index) => {
    problems.push(...checkSeries(series, index));
  });
  if (problems.length === 0) {
    problems.push(...findRepeated(list as SeriesEntry[]));
  }
  return problems;
}

function checkSeries(series: unknown, index: number): string[] {
  if (!isObject(series)) {
    return [`series[${index}]: not an object`];
  }
  const id = series['id'];
  const validId = typeof id === 'string' && SERIES_ID_PATTERN.test(id);
  const label = validId ? seriesLabel(id) : `series[${index}]`;
  const problems = [
    ...checkFields(label, series, SERIES_FIELDS, OPTIONAL_SERIES_FIELDS),
    ...checkStrings(label, series, ['id', 'title', 'subtitle', 'synopsis', 'image', 'backdrop']),
    ...checkImage(label, series['image']),
    ...checkImage(label, series['backdrop'], 'backdrop'),
  ];
  if (typeof id === 'string' && !validId) {
    problems.push(`${label}: invalid "id"`);
  }
  if (typeof series['title'] === 'string' && series['title'].trim() === '') {
    problems.push(`${label}: empty "title"`);
  }
  if (!Array.isArray(series['seasons'])) {
    if ('seasons' in series) {
      problems.push(`${label}: "seasons" is not a list`);
    }
    return problems;
  }
  series['seasons'].forEach((season: unknown, seasonIndex) => {
    problems.push(...checkSeason(season, label, seasonIndex));
  });
  return problems;
}

function checkSeason(season: unknown, seriesLabel: string, index: number): string[] {
  if (!isObject(season)) {
    return [`${seriesLabel}, seasons[${index}]: not an object`];
  }
  const number = season['number'];
  const label = isPositiveInteger(number)
    ? `${seriesLabel}, season ${number}`
    : `${seriesLabel}, seasons[${index}]`;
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
    problems.push(...checkEpisode(episode, seriesLabel, label, number, episodeIndex));
  });
  return problems;
}

function checkEpisode(
  episode: unknown,
  seriesLabel: string,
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
      ? `${seriesLabel}, ${episodeCode(seasonNumber, number)}`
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

/** Missing required fields and unexpected fields of an object. */
function checkFields(
  label: string,
  value: Record<string, unknown>,
  required: string[],
  optional: string[] = [],
): string[] {
  const keys = Object.keys(value);
  const allowed = [...required, ...optional];
  return [
    ...required.filter((key) => !keys.includes(key)).map((key) => `${label}: missing "${key}"`),
    ...keys.filter((key) => !allowed.includes(key)).map((key) => `${label}: unexpected "${key}"`),
  ];
}

function checkStrings(label: string, value: Record<string, unknown>, fields: string[]): string[] {
  return fields
    .filter((field) => field in value && typeof value[field] !== 'string')
    .map((field) => `${label}: "${field}" is not text`);
}

function checkImage(label: string, image: unknown, field = 'image'): string[] {
  return typeof image === 'string' && !IMAGE_PATH_PATTERN.test(image)
    ? [`${label}: invalid "${field}"`]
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
 * a season (`S02E16`) of one series. Empty when nothing is repeated.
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

/** Repeated series ids and, inside each series, repeated season and episode numbers. */
function findRepeated(series: readonly SeriesEntry[]): string[] {
  return [
    ...repeated(series.map((entry) => entry.id)).map((id) => `${seriesLabel(id)}: repeated id`),
    ...series.flatMap((entry) =>
      findRepeatedNumbers(entry.seasons).map(
        (label) => `${seriesLabel(entry.id)}, ${label}: repeated number`,
      ),
    ),
  ];
}

function seriesLabel(id: string): string {
  return `series "${id}"`;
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
