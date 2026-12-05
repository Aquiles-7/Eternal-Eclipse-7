import { Component, inject } from '@angular/core';
import { FeaturedEpisode } from '../../components/featured-episode/featured-episode';
import { SeasonCarousel } from '../../components/season-carousel/season-carousel';
import { SeriesService } from '../../services/series.service';

@Component({
  selector: 'app-home',
  imports: [FeaturedEpisode, SeasonCarousel],
  templateUrl: './home.html',
})
export class Home {
  private readonly series = inject(SeriesService);

  protected readonly info = this.series.series;
  protected readonly seasons = this.series.seasons;
  protected readonly latestEpisode = this.series.latestEpisode;
}
