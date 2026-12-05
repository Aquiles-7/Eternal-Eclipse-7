import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SeriesSummary } from '../../models/series.model';
import { countSummary, seriesCardImage, seriesLink } from '../../services/display';
import { MediaImage } from '../media-image/media-image';

/** 16:9 card on the home page that opens a series. Uses the counts, not the seasons. */
@Component({
  selector: 'app-series-card',
  imports: [RouterLink, MediaImage],
  templateUrl: './series-card.html',
  host: { class: 'block' },
})
export class SeriesCard {
  readonly series = input.required<SeriesSummary>();

  protected readonly link = computed(() => seriesLink(this.series().id));
  protected readonly image = computed(() => seriesCardImage(this.series()));
  protected readonly summary = computed(() =>
    countSummary(this.series().seasonCount, this.series().episodeCount),
  );
}
