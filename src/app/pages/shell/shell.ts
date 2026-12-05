import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  IsActiveMatchOptions,
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { filter, map } from 'rxjs';
import { ADMIN_PATH } from '../../auth.guards';
import { AccessService } from '../../services/access.service';
import { AuthService } from '../../services/auth.service';
import { SeriesService } from '../../services/series.service';

/** `/admin` or anything below it. */
export function isAdminUrl(url: string): boolean {
  return new RegExp(`^/${ADMIN_PATH}(?:[/?#]|$)`).test(url);
}

/** Layout of every signed-in screen: sidebar (top bar on mobile), then the content or its error. */
@Component({
  selector: 'app-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './shell.html',
})
export class Shell {
  private readonly auth = inject(AuthService);
  private readonly access = inject(AccessService);
  private readonly series = inject(SeriesService);
  private readonly router = inject(Router);

  protected readonly status = this.series.status;
  protected readonly error = this.series.error;
  /** "Inicio" is active only on the home page, whatever its query string. */
  protected readonly homeActiveOptions: IsActiveMatchOptions = {
    paths: 'exact',
    queryParams: 'ignored',
    matrixParams: 'ignored',
    fragment: 'ignored',
  };

  /** Logo text; empty (no logo) while there is no content. */
  protected readonly siteTitle = this.series.siteTitle;
  protected readonly signingOut = signal(false);

  /** "Administrar" only for administrators (`admin` is the boolean `true`). */
  protected readonly isAdmin = computed(() => this.access.isAdmin() === true);

  protected readonly onAdminPage = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => isAdminUrl(this.router.url)),
    ),
    { initialValue: isAdminUrl(this.router.url) },
  );

  constructor() {
    void this.access.load();
  }

  protected async retry(): Promise<void> {
    if (await this.series.load()) {
      // Re-resolve the tab title now that the content is there.
      await this.router.navigateByUrl(this.router.url, { onSameUrlNavigation: 'reload' });
    }
  }

  protected async logout(): Promise<void> {
    this.signingOut.set(true);
    try {
      // Signing out clears the content and sends the app to the login page.
      await this.auth.logout();
    } catch (error) {
      console.error(error);
    } finally {
      this.signingOut.set(false);
    }
  }
}
