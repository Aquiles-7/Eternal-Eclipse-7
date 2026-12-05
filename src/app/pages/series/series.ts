import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SeasonCarousel } from '../../components/season-carousel/season-carousel';
import { SeriesHero } from '../../components/series-hero/series-hero';
import { SeriesService } from '../../services/series.service';
import { NotFound } from '../not-found/not-found';

/** A series: banner with its first and latest episodes, and the carousel of its seasons. */
@Component({
  selector: 'app-series',
  imports: [RouterLink, NotFound, SeasonCarousel, SeriesHero],
  templateUrl: './series.html',
})
export class SeriesPage {
  private readonly content = inject(SeriesService);

  /** Route param, bound by the router. */
  readonly seriesId = input<string>();

  protected readonly series = computed(() => this.content.getSeries(this.seriesId()));
}
