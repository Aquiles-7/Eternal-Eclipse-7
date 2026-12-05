/** Raw episode as stored inside its season in the content (`content/series`, field `data`). */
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

/** Displayed series: only seasons with episodes, and at least one of them. */
export interface Series {
  id: string;
  title: string;
  subtitle: string;
  synopsis: string;
  image: string;
  /** Empty when the content has none. */
  backdrop: string;
  seasons: Season[];
  /** Lowest season, then lowest episode number. */
  firstEpisode: Episode;
  /** Highest season, then highest episode number. */
  latestEpisode: Episode;
}
