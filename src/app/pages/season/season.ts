import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EpisodeCard } from '../../components/episode-card/episode-card';
import { countLabel, seriesLink } from '../../services/display';
import { SeriesService } from '../../services/series.service';
import { NotFound } from '../not-found/not-found';

@Component({
  selector: 'app-season',
  imports: [RouterLink, EpisodeCard, NotFound],
  templateUrl: './season.html',
})
export class SeasonPage {
  private readonly content = inject(SeriesService);

  /** Route params, bound by the router. */
  readonly seriesId = input<string>();
  readonly seasonNumber = input<string>();

  protected readonly series = computed(() => this.content.getSeries(this.seriesId()));

  protected readonly season = computed(() =>
    this.content.seasonFromParams(this.seriesId(), this.seasonNumber()),
  );

  protected readonly seriesLink = seriesLink;
  protected readonly countLabel = countLabel;
}
