import { Component, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterOutlet } from '@angular/router';
import { LOGIN_PATH } from './auth.guards';
import { AuthService } from './services/auth.service';
import { SeriesService } from './services/series.service';

@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  templateUrl: './app.html',
})
export class App {
  private readonly auth = inject(AuthService);
  private readonly series = inject(SeriesService);

  /** While the session or the content is being resolved. */
  protected readonly loading = computed(
    () => this.auth.user() === undefined || this.series.status() === 'loading',
  );

  constructor() {
    const router = inject(Router);
    // Logout or a lost session: the content is already cleared; show the login page.
    this.auth.signedOut
      .pipe(takeUntilDestroyed())
      .subscribe(() => void router.navigateByUrl(`/${LOGIN_PATH}`));
  }
}
