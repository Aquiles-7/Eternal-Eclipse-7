import { Component, computed, inject, linkedSignal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MediaImage } from '../../components/media-image/media-image';
import { ScrollRow } from '../../components/scroll-row/scroll-row';
import { SeriesCard } from '../../components/series-card/series-card';
import { episodeLink, seriesBackdrop } from '../../services/display';
import { SeriesService } from '../../services/series.service';

/** Hero with one series at a time (dots switch it, never automatically) and the row of series. */
@Component({
  selector: 'app-home',
  imports: [RouterLink, MediaImage, ScrollRow, SeriesCard],
  templateUrl: './home.html',
})
export class Home {
  private readonly content = inject(SeriesService);

  protected readonly siteTitle = this.content.siteTitle;
  protected readonly seriesList = this.content.seriesList;

  /** Index of the series shown in the hero; back to the first one when the list changes. */
  protected readonly active = linkedSignal({ source: this.seriesList, computation: () => 0 });

  protected readonly featured = computed(() => this.seriesList()[this.active()]);

  protected readonly backdrop = computed(() => {
    const series = this.featured();
    return series ? seriesBackdrop(series) : '';
  });

  protected readonly episodeLink = episodeLink;
}
