import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EpisodeThumb } from '../../components/episode-thumb/episode-thumb';
import { MediaImage } from '../../components/media-image/media-image';
import { ScrollRow } from '../../components/scroll-row/scroll-row';
import {
  countLabel,
  episodeLink,
  seasonLink,
  seriesBackdrop,
  seriesSummary,
} from '../../services/display';
import { SeriesService, parseRouteNumber } from '../../services/series.service';
import { NotFound } from '../not-found/not-found';

/**
 * A series over its backdrop: title, synopsis and "Ver primer episodio" on the left, the list of
 * seasons on the right and the episodes of the selected season at the bottom. Serves both
 * `/series/:seriesId` (season with the lowest number) and `/series/:seriesId/seasons/:seasonNumber`.
 */
@Component({
  selector: 'app-series',
  imports: [RouterLink, EpisodeThumb, MediaImage, NotFound, ScrollRow],
  templateUrl: './series.html',
})
export class SeriesPage {
  private readonly content = inject(SeriesService);

  /** Route params, bound by the router. */
  readonly seriesId = input<string>();
  readonly seasonNumber = input<string>();

  protected readonly series = computed(() => this.content.getSeries(this.seriesId()));

  /** In ascending order (1, 2, 3…): top to bottom, or left to right on mobile. */
  protected readonly seasons = computed(() => this.series()?.seasons ?? []);

  /** The season in the URL, or the lowest-numbered one; `undefined` for an unknown season. */
  protected readonly season = computed(() => {
    const param = this.seasonNumber();
    if (param === undefined) {
      return this.seasons()[0];
    }
    const number = parseRouteNumber(param);
    return this.seasons().find((season) => season.number === number);
  });

  protected readonly backdrop = computed(() => {
    const series = this.series();
    return series ? seriesBackdrop(series) : '';
  });

  protected readonly summary = computed(() => seriesSummary(this.series()?.seasons ?? []));

  protected readonly countLabel = countLabel;
  protected readonly episodeLink = episodeLink;
  protected readonly seasonLink = seasonLink;
}
