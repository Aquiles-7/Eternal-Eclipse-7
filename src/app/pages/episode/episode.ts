import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { VideoPlayer } from '../../components/video-player/video-player';
import { seasonLink } from '../../services/display';
import { SeriesService } from '../../services/series.service';
import { NotFound } from '../not-found/not-found';

@Component({
  selector: 'app-episode',
  imports: [RouterLink, NotFound, VideoPlayer],
  templateUrl: './episode.html',
})
export class EpisodePage {
  private readonly content = inject(SeriesService);

  /** Route params, bound by the router. */
  readonly seriesId = input<string>();
  readonly seasonNumber = input<string>();
  readonly episodeNumber = input<string>();

  protected readonly episode = computed(() =>
    this.content.episodeFromParams(this.seriesId(), this.seasonNumber(), this.episodeNumber()),
  );

  /** "Volver" goes to the episode's season. */
  protected readonly backLink = computed(() => {
    const episode = this.episode();
    return episode ? seasonLink({ seriesId: episode.seriesId, number: episode.seasonNumber }) : [];
  });
}
