import { Component, inject } from '@angular/core';
import { SeriesCard } from '../../components/series-card/series-card';
import { SeriesService } from '../../services/series.service';

/** Every series with episodes, as cards. */
@Component({
  selector: 'app-home',
  imports: [SeriesCard],
  templateUrl: './home.html',
})
export class Home {
  private readonly content = inject(SeriesService);

  protected readonly siteTitle = this.content.siteTitle;
  protected readonly seriesList = this.content.seriesList;
}
