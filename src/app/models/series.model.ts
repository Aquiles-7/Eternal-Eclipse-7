/** Series-wide information, as stored in the series content (`content/series`, field `data`). */
export interface SeriesInfo {
  title: string;
  subtitle: string;
  synopsis: string;
  /** Path relative to `public/`, an `https://` URL, or empty. */
  image: string;
}

/** Raw episode as stored inside its season in the series content. */
export interface EpisodeEntry {
  /** Episode number within its season. */
  number: number;
  title: string;
  driveLink: string;
  image: string;
}

/** Raw season as stored in the series content, with its episodes. */
export interface SeasonEntry {
  number: number;
  title: string;
  image: string;
  episodes: EpisodeEntry[];
}

export interface SeriesData {
  series: SeriesInfo;
  seasons: SeasonEntry[];
}

/** Episode enriched with the data derived from its numbers and the series title. */
export interface Episode {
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
  number: number;
  /** Display name: the season's `title`, or `Temporada <number>`. */
  title: string;
  image: string;
  episodes: Episode[];
}
