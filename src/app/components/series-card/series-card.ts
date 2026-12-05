import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Series } from '../../models/series.model';
import { seriesCardImage, seriesLink, seriesSummary } from '../../services/display';
import { MediaImage } from '../media-image/media-image';

/** 16:9 card on the home page that opens a series. */
@Component({
  selector: 'app-series-card',
  imports: [RouterLink, MediaImage],
  templateUrl: './series-card.html',
  host: { class: 'block' },
})
export class SeriesCard {
  readonly series = input.required<Series>();

  protected readonly link = computed(() => seriesLink(this.series().id));
  protected readonly image = computed(() => seriesCardImage(this.series()));
  protected readonly summary = computed(() => seriesSummary(this.series().seasons));
}
