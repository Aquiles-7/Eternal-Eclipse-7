import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Episode } from '../../models/series.model';
import { MediaImage } from '../media-image/media-image';

@Component({
  selector: 'app-episode-card',
  imports: [RouterLink, MediaImage],
  templateUrl: './episode-card.html',
  host: { class: 'block h-full' },
})
export class EpisodeCard {
  readonly episode = input.required<Episode>();
}
