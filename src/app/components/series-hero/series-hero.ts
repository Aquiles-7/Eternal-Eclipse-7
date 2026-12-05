import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Series } from '../../models/series.model';
import { episodeLink, seriesSummary } from '../../services/display';
import { MediaImage } from '../media-image/media-image';

/** Large banner with a series, a button to its first episode and one to its latest. */
@Component({
  selector: 'app-series-hero',
  imports: [RouterLink, MediaImage],
  templateUrl: './series-hero.html',
  host: { class: 'block' },
})
export class SeriesHero {
  readonly series = input.required<Series>();

  /** The series image, or the first episode's when the series has none. */
  protected readonly image = computed(
    () => this.series().image || this.series().firstEpisode.image,
  );

  protected readonly summary = computed(() => seriesSummary(this.series().seasons));

  protected readonly episodeLink = episodeLink;
}
