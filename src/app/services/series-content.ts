import { extractDriveId } from '../components/video-player/video-player';
import {
  Catalog,
  SeasonEntry,
  SeriesData,
  SeriesEntry,
  SeriesSummary,
} from '../models/series.model';
import { ContentError } from './content-error';

/** Empty, an `https://` URL, or a path relative to `public/` (no leading slash, no scheme). */
export const IMAGE_PATH_PATTERN = /^$|^https:\/\/\S+$|^(?![/\\])(?![a-z][a-z0-9+.-]*:)\S+$/i;

/**
 * Images in the Firestore documents (stricter than `content/series`): empty, `images/...` or an
 * `https://` URL. Same check as `isImage` in `firestore.rules`.
 */
export const DOC_IMAGE_PATTERN = /^$|^images\/\S+$|^https:\/\/\S+$/;

/** Series id: lowercase letters and digits, optionally separated by single dashes. */
export const SERIES_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Season document id: its number as text, without leading zeros (`"1"` to `"9999"`). */
export const SEASON_ID_PATTERN = /^[1-9][0-9]{0,3}$/;

/**
 * Limits of the Firestore documents. `firestore.rules` enforces the same numbers on every write
 * (except the episode fields, which the rules cannot inspect one by one); keep them in sync.
 */
export const DOC_LIMITS = {
  seriesId: 64,
  title: 200,
  subtitle: 200,
  synopsis: 2000,
  url: 500,
  count: 100000,
  episodesPerSeason: 500,
  number: 9999,
} as const;

/** A Firestore document as handed over by the backend: its id and its fields. */
export interface RawDoc {
  id: string;
  data: unknown;
}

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

/**
 * Checks one episode. `strict` applies the Firestore document rules: `images/...` paths and
 * length limits.
 */
function checkEpisode(
  episode: unknown,
  seriesLabel: string,
  seasonLabel: string,
  seasonNumber: unknown,
  index: number,
  strict = false,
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
    ...checkImage(
      label,
      episode['image'],
      'image',
      strict ? DOC_IMAGE_PATTERN : IMAGE_PATH_PATTERN,
    ),
  ];
  if (!isPositiveInteger(number)) {
    problems.push(`${label}: "number" is not a positive integer`);
  }
  if (strict) {
    problems.push(
      ...checkMaxNumber(label, episode, 'number', DOC_LIMITS.number),
      ...checkLengths(label, episode, {
        title: DOC_LIMITS.title,
        driveLink: DOC_LIMITS.url,
        image: DOC_LIMITS.url,
      }),
    );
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

function checkImage(
  label: string,
  image: unknown,
  field = 'image',
  pattern = IMAGE_PATH_PATTERN,
): string[] {
  return typeof image === 'string' && !pattern.test(image) ? [`${label}: invalid "${field}"`] : [];
}

/** Text fields longer than their limit (fields that are missing or not text are skipped). */
function checkLengths(
  label: string,
  value: Record<string, unknown>,
  limits: Record<string, number>,
): string[] {
  return Object.entries(limits)
    .filter(([field, max]) => typeof value[field] === 'string' && value[field].length > max)
    .map(([field, max]) => `${label}: "${field}" is longer than ${max} characters`);
}

/** A number field above its limit. */
function checkMaxNumber(
  label: string,
  value: Record<string, unknown>,
  field: string,
  max: number,
): string[] {
  const number = value[field];
  return typeof number === 'number' && number > max ? [`${label}: "${field}" is above ${max}`] : [];
}

/** A count: an integer from 0 to `DOC_LIMITS.count`. */
function checkCount(label: string, value: Record<string, unknown>, field: string): string[] {
  const count = value[field];
  if (!(field in value)) {
    return [];
  }
  return Number.isInteger(count) && (count as number) >= 0 && (count as number) <= DOC_LIMITS.count
    ? []
    : [`${label}: "${field}" is not an integer from 0 to ${DOC_LIMITS.count}`];
}

/** `updatedAt`, already converted by the backend to milliseconds. */
function checkTimestamp(label: string, value: Record<string, unknown>): string[] {
  return 'updatedAt' in value && !Number.isFinite(value['updatedAt'])
    ? [`${label}: "updatedAt" is not a timestamp`]
    : [];
}

// ---------------------------------------------------------------------------------------------
// Firestore documents: settings/catalog, series/{seriesId}, series/{seriesId}/seasons/{number}
// ---------------------------------------------------------------------------------------------

const CATALOG_DOC_FIELDS = ['title'];
const OPTIONAL_CATALOG_DOC_FIELDS = ['updatedAt'];
const SERIES_DOC_FIELDS = [
  'backdrop',
  'episodeCount',
  'image',
  'seasonCount',
  'subtitle',
  'synopsis',
  'title',
  'updatedAt',
];
const SEASON_DOC_FIELDS = ['episodes', 'image', 'number', 'title', 'updatedAt'];

/** Every problem in `settings/catalog`; empty when it is valid. */
export function validateCatalogDoc(value: unknown): string[] {
  const label = 'settings/catalog';
  if (!isObject(value)) {
    return [`${label}: not an object`];
  }
  return [
    ...checkFields(label, value, CATALOG_DOC_FIELDS, OPTIONAL_CATALOG_DOC_FIELDS),
    ...checkStrings(label, value, ['title']),
    ...checkLengths(label, value, { title: DOC_LIMITS.title }),
    ...checkTimestamp(label, value),
  ];
}

/** Every problem in `series/{id}`; empty when it is valid. */
export function validateSeriesDoc(id: string, value: unknown): string[] {
  const label = `series/${id}`;
  const problems: string[] = [];
  if (!SERIES_ID_PATTERN.test(id) || id.length > DOC_LIMITS.seriesId) {
    problems.push(`${label}: invalid id`);
  }
  if (!isObject(value)) {
    return [...problems, `${label}: not an object`];
  }
  problems.push(
    ...checkFields(label, value, SERIES_DOC_FIELDS),
    ...checkStrings(label, value, ['title', 'subtitle', 'synopsis', 'image', 'backdrop']),
    ...checkLengths(label, value, {
      title: DOC_LIMITS.title,
      subtitle: DOC_LIMITS.subtitle,
      synopsis: DOC_LIMITS.synopsis,
      image: DOC_LIMITS.url,
      backdrop: DOC_LIMITS.url,
    }),
    ...checkImage(label, value['image'], 'image', DOC_IMAGE_PATTERN),
    ...checkImage(label, value['backdrop'], 'backdrop', DOC_IMAGE_PATTERN),
    ...checkCount(label, value, 'seasonCount'),
    ...checkCount(label, value, 'episodeCount'),
    ...checkTimestamp(label, value),
  );
  if (typeof value['title'] === 'string' && value['title'].trim() === '') {
    problems.push(`${label}: empty "title"`);
  }
  return problems;
}

/** Every problem in `series/{seriesId}/seasons/{id}`; empty when it is valid. */
export function validateSeasonDoc(seriesId: string, id: string, value: unknown): string[] {
  const label = `series/${seriesId}/seasons/${id}`;
  const problems: string[] = [];
  if (!SEASON_ID_PATTERN.test(id)) {
    problems.push(`${label}: invalid id`);
  }
  if (!isObject(value)) {
    return [...problems, `${label}: not an object`];
  }
  const number = value['number'];
  problems.push(
    ...checkFields(label, value, SEASON_DOC_FIELDS),
    ...checkStrings(label, value, ['title', 'image']),
    ...checkLengths(label, value, { title: DOC_LIMITS.title, image: DOC_LIMITS.url }),
    ...checkImage(label, value['image'], 'image', DOC_IMAGE_PATTERN),
    ...checkTimestamp(label, value),
  );
  if (!isPositiveInteger(number)) {
    problems.push(`${label}: "number" is not a positive integer`);
  } else if (String(number) !== id) {
    problems.push(`${label}: "number" does not match the document id`);
  }
  const episodes = value['episodes'];
  if (!Array.isArray(episodes)) {
    problems.push(`${label}: "episodes" is not a list`);
    return problems;
  }
  if (episodes.length > DOC_LIMITS.episodesPerSeason) {
    problems.push(`${label}: more than ${DOC_LIMITS.episodesPerSeason} episodes`);
  }
  episodes.forEach((episode: unknown, index) => {
    problems.push(...checkEpisode(episode, `series "${seriesId}"`, label, number, index, true));
  });
  if (problems.length === 0) {
    problems.push(
      ...repeated((episodes as { number: number }[]).map((episode) => episode.number)).map(
        (episode) => `${label}: repeated episode ${episode}`,
      ),
    );
  }
  return problems;
}

/**
 * Validates `settings/catalog` (`undefined` when it does not exist) and the documents of the
 * `series` collection, and builds the catalog, ordered by series id. Throws a `ContentError`
 * with reason `invalid` listing every problem found.
 */
export function parseCatalog(settings: unknown, series: readonly RawDoc[]): Catalog {
  const problems = [
    ...(settings === undefined ? [] : validateCatalogDoc(settings)),
    ...series.flatMap((doc) => validateSeriesDoc(doc.id, doc.data)),
  ];
  if (problems.length > 0) {
    throw invalid(problems);
  }
  const title = settings === undefined ? '' : (settings as { title: string }).title;
  const summaries = series
    .map((doc): SeriesSummary => {
      const data = doc.data as Record<string, unknown>;
      return {
        id: doc.id,
        title: data['title'] as string,
        subtitle: data['subtitle'] as string,
        synopsis: data['synopsis'] as string,
        image: data['image'] as string,
        backdrop: data['backdrop'] as string,
        seasonCount: data['seasonCount'] as number,
        episodeCount: data['episodeCount'] as number,
      };
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { title, series: summaries };
}

/**
 * Validates the season documents of one series and returns them as entries. Throws a
 * `ContentError` with reason `invalid` listing every problem found.
 */
export function parseSeasons(seriesId: string, seasons: readonly RawDoc[]): SeasonEntry[] {
  const problems = seasons.flatMap((doc) => validateSeasonDoc(seriesId, doc.id, doc.data));
  if (problems.length > 0) {
    throw invalid(problems);
  }
  return seasons.map((doc) => {
    const { number, title, image, episodes } = doc.data as SeasonEntry;
    return {
      number,
      title,
      image,
      episodes: episodes.map(({ number, title, driveLink, image }) => ({
        number,
        title,
        driveLink,
        image,
      })),
    };
  });
}

/** Seasons with episodes and episodes in them: what `seasonCount` and `episodeCount` hold. */
export function countEpisodes(seasons: readonly SeasonEntry[]): {
  seasonCount: number;
  episodeCount: number;
} {
  const withEpisodes = seasons.filter((season) => season.episodes.length > 0);
  return {
    seasonCount: withEpisodes.length,
    episodeCount: withEpisodes.reduce((total, season) => total + season.episodes.length, 0),
  };
}

/**
 * Turns the content of `content/series` (already validated) into a catalog and the seasons of
 * every series, so the rest of the app works the same with either source.
 */
export function catalogFromContent(data: SeriesData): {
  catalog: Catalog;
  seasons: Map<string, SeasonEntry[]>;
} {
  const seasons = new Map<string, SeasonEntry[]>();
  const series = data.series.map((entry): SeriesSummary => {
    seasons.set(entry.id, entry.seasons);
    const { id, title, subtitle, synopsis, image } = entry;
    return {
      id,
      title,
      subtitle,
      synopsis,
      image,
      backdrop: entry.backdrop ?? '',
      ...countEpisodes(entry.seasons),
    };
  });
  return { catalog: { title: data.title ?? '', series }, seasons };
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
