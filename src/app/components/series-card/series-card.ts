import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Series } from '../../models/series.model';
import { seriesLink, seriesSummary } from '../../services/display';
import { MediaImage } from '../media-image/media-image';

/** Card on the home page that opens a series. */
@Component({
  selector: 'app-series-card',
  imports: [RouterLink, MediaImage],
  templateUrl: './series-card.html',
  host: { class: 'block h-full' },
})
export class SeriesCard {
  readonly series = input.required<Series>();
  /** Load the image eagerly (first cards, above the fold). */
  readonly eager = input<boolean>(false);

  protected readonly link = computed(() => seriesLink(this.series().id));
  /** The series image, or the first episode's when the series has none. */
  protected readonly image = computed(
    () => this.series().image || this.series().firstEpisode.image,
  );
  protected readonly summary = computed(() => seriesSummary(this.series().seasons));
}
