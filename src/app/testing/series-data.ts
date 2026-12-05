import { EpisodeEntry, SeasonEntry, SeriesData, SeriesEntry } from '../models/series.model';

/** A season for tests: episodes may be given as plain numbers or partial entries. */
export interface SeasonFixture extends Partial<Omit<SeasonEntry, 'episodes'>> {
  episodes?: (number | Partial<EpisodeEntry>)[];
}

/** A series for tests: every missing field is filled with an empty value. */
export interface SeriesFixture extends Partial<Omit<SeriesEntry, 'seasons'>> {
  seasons?: SeasonFixture[];
}

/** Builds one series for tests (id `serie`, title `Serie` unless given). */
export function makeSeries({ seasons = [], ...series }: SeriesFixture = {}): SeriesEntry {
  return {
    id: 'serie',
    title: 'Serie',
    subtitle: '',
    synopsis: '',
    image: '',
    ...series,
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

/** Builds content for tests with the given series and, optionally, a site title. */
export function makeContent(series: SeriesFixture[], title?: string): SeriesData {
  return {
    ...(title === undefined ? {} : { title }),
    series: series.map(makeSeries),
  };
}

/** Content with a single series that has the given seasons. */
export function makeSeriesData(seasons: SeasonFixture[], series: SeriesFixture = {}): SeriesData {
  return makeContent([{ ...series, seasons }]);
}
