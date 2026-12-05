import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  linkedSignal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { EpisodeThumb } from '../../components/episode-thumb/episode-thumb';
import { VideoPlayer } from '../../components/video-player/video-player';
import { Episode } from '../../models/series.model';
import { countLabel, episodeLink, scrollBehavior, seasonLink } from '../../services/display';
import { SeriesService, adjacentEpisodes } from '../../services/series.service';
import { NotFound } from '../not-found/not-found';

/**
 * Episode player. The first screen holds the name, "Volver", "Anterior" / "Siguiente" and the
 * player, as large as fits; the episodes of the series are listed below it.
 */
@Component({
  selector: 'app-episode',
  imports: [RouterLink, EpisodeThumb, NotFound, VideoPlayer],
  templateUrl: './episode.html',
})
export class EpisodePage {
  private readonly content = inject(SeriesService);

  /** Route params, bound by the router. Moving to another episode reuses the page. */
  readonly seriesId = input<string>();
  readonly seasonNumber = input<string>();
  readonly episodeNumber = input<string>();

  private readonly listSection = viewChild<ElementRef<HTMLElement>>('list');
  private readonly listTitle = viewChild<ElementRef<HTMLElement>>('listTitle');

  protected readonly series = computed(() => this.content.getSeries(this.seriesId()));

  protected readonly episode = computed(() =>
    this.content.episodeFromParams(this.seriesId(), this.seasonNumber(), this.episodeNumber()),
  );

  /** "Volver" goes to the episode's season. */
  protected readonly backLink = computed(() => {
    const episode = this.episode();
    return episode ? seasonLink({ seriesId: episode.seriesId, number: episode.seasonNumber }) : [];
  });

  /** Episodes before and after this one in the series, across seasons. */
  protected readonly adjacent = computed(() => {
    const series = this.series();
    const episode = this.episode();
    return series && episode ? adjacentEpisodes(series, episode) : {};
  });

  /** A new key re-creates the player, so it loads the new video without a history entry. */
  protected readonly playerKey = computed(() => {
    const episode = this.episode();
    return episode ? `${episode.seriesId}/${episode.code}` : '';
  });

  /** Seasons for the list, oldest first. */
  protected readonly seasons = computed(() => this.series()?.seasons ?? []);

  /** The list (and its hint) only make sense when there are other episodes. */
  protected readonly hasList = computed(
    () => this.seasons().reduce((total, season) => total + season.episodes.length, 0) > 1,
  );

  /** Season shown in the list: the episode's own, until another one is picked. */
  protected readonly listSeasonNumber = linkedSignal({
    source: this.episode,
    computation: (episode) => episode?.seasonNumber,
  });

  protected readonly listSeason = computed(
    () =>
      this.seasons().find((season) => season.number === this.listSeasonNumber()) ??
      this.seasons()[0],
  );

  protected isCurrent(item: Episode): boolean {
    const episode = this.episode();
    return (
      item.seasonNumber === episode?.seasonNumber && item.episodeNumber === episode.episodeNumber
    );
  }

  /** "Más episodios": scrolls to the list and moves the focus to its heading. */
  protected showList(): void {
    this.listTitle()?.nativeElement.focus({ preventScroll: true });
    this.listSection()?.nativeElement.scrollIntoView?.({
      behavior: scrollBehavior(),
      block: 'start',
    });
  }

  protected readonly countLabel = countLabel;
  protected readonly episodeLink = episodeLink;
}
