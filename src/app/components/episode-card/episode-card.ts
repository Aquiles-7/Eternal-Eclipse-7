import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Episode } from '../../models/series.model';
import { episodeLink } from '../../services/display';
import { MediaImage } from '../media-image/media-image';

@Component({
  selector: 'app-episode-card',
  imports: [RouterLink, MediaImage],
  templateUrl: './episode-card.html',
  host: { class: 'block h-full' },
})
export class EpisodeCard {
  readonly episode = input.required<Episode>();

  protected readonly link = computed(() => episodeLink(this.episode()));
}
