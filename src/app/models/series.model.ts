/** Raw episode as stored inside its season (in `content/series` or in a season document). */
export interface EpisodeEntry {
  /** Episode number within its season. */
  number: number;
  title: string;
  driveLink: string;
  /** Path relative to `public/`, an `https://` URL, or empty. */
  image: string;
}

/** Raw season as stored inside its series, with its episodes. */
export interface SeasonEntry {
  number: number;
  title: string;
  image: string;
  episodes: EpisodeEntry[];
}

/** Raw series as stored in the content, with its seasons. */
export interface SeriesEntry {
  /** Unique slug used in the URL: lowercase letters, digits and single dashes, e.g. `mi-serie`. */
  id: string;
  title: string;
  subtitle: string;
  synopsis: string;
  /** Card image (16:9). */
  image: string;
  /** Optional large background for the home hero and the series page. */
  backdrop?: string;
  seasons: SeasonEntry[];
}

/** The whole content: an optional site title and the list of series. */
export interface SeriesData {
  /** Logo and home tab title. When missing or empty, the first series title is used. */
  title?: string;
  series: SeriesEntry[];
}

/**
 * `settings/catalog` in Firestore. `updatedAt` is in milliseconds (the backend converts the
 * Firestore timestamp); it may be missing on a document created in the console.
 */
export interface CatalogDoc {
  /** Logo and home tab title. When empty, the first series title is used. */
  title: string;
  updatedAt?: number;
}

/** `series/{seriesId}` in Firestore, without its seasons (they live in a subcollection). */
export interface SeriesDoc {
  title: string;
  subtitle: string;
  synopsis: string;
  image: string;
  backdrop: string;
  /** Seasons with at least one episode. */
  seasonCount: number;
  /** Episodes in all its seasons. A series with 0 is not shown outside the admin panel. */
  episodeCount: number;
  /** Milliseconds since the epoch. */
  updatedAt: number;
}

/** `series/{seriesId}/seasons/{number}` in Firestore; the document id is `number` as text. */
export interface SeasonDoc extends SeasonEntry {
  /** Milliseconds since the epoch. */
  updatedAt: number;
}

/** What the home page needs from a series: no seasons, only their counts. */
export interface SeriesSummary {
  id: string;
  title: string;
  subtitle: string;
  synopsis: string;
  image: string;
  /** Empty when the content has none. */
  backdrop: string;
  seasonCount: number;
  episodeCount: number;
}

/** The catalog: site title and every series (with or without episodes), in display order. */
export interface Catalog {
  /** Root title as stored; may be empty. */
  title: string;
  series: SeriesSummary[];
}

/** Episode enriched with the data derived from its numbers and its series. */
export interface Episode {
  seriesId: string;
  seasonNumber: number;
  episodeNumber: number;
  /** `S<season>E<episode>`, both numbers with at least two digits, e.g. `S02E16`. */
  code: string;
  /** `<series title> - <code>`. */
  name: string;
  title: string;
  driveLink: string;
  image: string;
}

export interface Season {
  seriesId: string;
  number: number;
  /** Display name: the season's `title`, or `Temporada <number>`. */
  title: string;
  image: string;
  episodes: Episode[];
}

/** Displayed series once its seasons are loaded: only seasons with episodes, at least one. */
export interface Series extends SeriesSummary {
  seasons: Season[];
  /** Lowest season, then lowest episode number. */
  firstEpisode: Episode;
  /** Highest season, then highest episode number. */
  latestEpisode: Episode;
}

/** Editable fields of a series document (the counts and `updatedAt` are set when saving). */
export interface SeriesFields {
  title: string;
  subtitle: string;
  synopsis: string;
  image: string;
  backdrop: string;
}

/** `seasonCount` and `episodeCount` of a series document. */
export interface SeriesCounts {
  seasonCount: number;
  episodeCount: number;
}

/** Everything the import writes: the catalog title and each series with its seasons. */
export interface ImportPlan {
  title: string;
  series: { id: string; fields: SeriesFields; seasons: SeasonEntry[] }[];
}
