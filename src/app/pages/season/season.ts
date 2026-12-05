import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EpisodeCard } from '../../components/episode-card/episode-card';
import { SeriesService } from '../../services/series.service';
import { NotFound } from '../not-found/not-found';

@Component({
  selector: 'app-season',
  imports: [RouterLink, EpisodeCard, NotFound],
  templateUrl: './season.html',
})
export class SeasonPage {
  private readonly series = inject(SeriesService);

  /** Route param, bound by the router. */
  readonly seasonNumber = input<string>();

  protected readonly seriesTitle = this.series.seriesTitle;

  protected readonly season = computed(() => this.series.seasonFromParam(this.seasonNumber()));
}
