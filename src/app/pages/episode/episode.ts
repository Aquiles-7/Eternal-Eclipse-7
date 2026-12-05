import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { VideoPlayer } from '../../components/video-player/video-player';
import { SeriesService } from '../../services/series.service';
import { NotFound } from '../not-found/not-found';

@Component({
  selector: 'app-episode',
  imports: [RouterLink, NotFound, VideoPlayer],
  templateUrl: './episode.html',
})
export class EpisodePage {
  private readonly series = inject(SeriesService);

  /** Route params, bound by the router. */
  readonly seasonNumber = input<string>();
  readonly episodeNumber = input<string>();

  protected readonly episode = computed(() =>
    this.series.episodeFromParams(this.seasonNumber(), this.episodeNumber()),
  );
}
