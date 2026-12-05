import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Episode, SeriesInfo } from '../../models/series.model';
import { MediaImage } from '../media-image/media-image';

/** Large banner with the series and its latest episode. */
@Component({
  selector: 'app-featured-episode',
  imports: [RouterLink, MediaImage],
  templateUrl: './featured-episode.html',
  host: { class: 'block' },
})
export class FeaturedEpisode {
  readonly series = input.required<SeriesInfo>();
  readonly episode = input.required<Episode>();

  /** The episode's image, or the series image when the episode has none. */
  protected readonly image = computed(() => this.episode().image || this.series().image);
}
