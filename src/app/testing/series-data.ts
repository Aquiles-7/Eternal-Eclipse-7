import { EpisodeEntry, SeasonEntry, SeriesData } from '../models/series.model';

/** A season for tests: episodes may be given as plain numbers or partial entries. */
export interface SeasonFixture extends Partial<Omit<SeasonEntry, 'episodes'>> {
  episodes?: (number | Partial<EpisodeEntry>)[];
}

/** Builds series data for tests, filling every missing field with an empty value. */
export function makeSeriesData(
  seasons: SeasonFixture[],
  series: Partial<SeriesData['series']> = {},
): SeriesData {
  return {
    series: { title: 'Serie', subtitle: '', synopsis: '', image: '', ...series },
    seasons: seasons.map(({ episodes = [], ...season }) => ({
      number: 1,
      title: '',
      image: '',
      ...season,
      episodes: episodes.map((episode) => ({
        number: 1,
        title: '',
        driveLink: '',
        image: '',
        ...(typeof episode === 'number' ? { number: episode } : episode),
      })),
    })),
  };
}
