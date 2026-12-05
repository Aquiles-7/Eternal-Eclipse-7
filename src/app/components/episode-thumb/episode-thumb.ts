import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Episode } from '../../models/series.model';
import { episodeLink } from '../../services/display';
import { MediaImage } from '../media-image/media-image';

/**
 * 16:9 episode thumbnail labelled `EP n`; shows a play icon on hover or focus. The episode being
 * watched is highlighted with "Viendo ahora".
 */
@Component({
  selector: 'app-episode-thumb',
  imports: [RouterLink, MediaImage],
  templateUrl: './episode-thumb.html',
  host: { class: 'block' },
})
export class EpisodeThumb {
  readonly episode = input.required<Episode>();
  /** Whether this is the episode being watched. */
  readonly current = input(false);

  protected readonly link = computed(() => episodeLink(this.episode()));

  protected readonly label = computed(() => {
    const { name, title } = this.episode();
    return title ? `${name}: ${title}` : name;
  });
}
