import { inject } from '@angular/core';
import { CanActivateChildFn, CanActivateFn, Router } from '@angular/router';
import { AccessService } from './services/access.service';
import { AuthService } from './services/auth.service';
import { SeriesService } from './services/series.service';

export const LOGIN_PATH = 'login';
/** First segment of the admin panel routes. */
export const ADMIN_PATH = 'admin';

/** Only an internal path (`/...`, not `//...`) other than the login page itself. */
export function safeRedirect(value: string | null | undefined): string {
  return value && /^\/(?![/\\])/.test(value) && !value.startsWith(`/${LOGIN_PATH}`) ? value : '/';
}

/** Lets signed-in users through after loading the content; sends anyone else to the login page. */
export const authGuard: CanActivateFn = async (_route, state) => {
  const router = inject(Router);
  const series = inject(SeriesService);
  if (!(await inject(AuthService).whenReady())) {
    const redirect = state.url === '/' ? {} : { redirect: state.url };
    return router.createUrlTree([`/${LOGIN_PATH}`], { queryParams: redirect });
  }
  // A failed load still lets the user in: the shell shows the error and a retry button.
  await series.load();
  return true;
};

/**
 * Before a page with a `seriesId` opens, loads the seasons of that series, so its titles and
 * episodes are ready. A failed load still lets the user in: the shell shows the error.
 */
export const seasonsGuard: CanActivateChildFn = async (route) => {
  await inject(SeriesService).ensureSeasons(route.paramMap.get('seriesId'));
  return true;
};

/** Keeps signed-in users away from the login page. */
export const guestGuard: CanActivateFn = async () => {
  const router = inject(Router);
  return (await inject(AuthService).whenReady()) ? router.createUrlTree(['/']) : true;
};

/**
 * Only administrators (`allowedUsers/{uid}.admin` is the boolean `true`); anyone else goes
 * home. Hiding the menu and this guard are not the protection: `firestore.rules` is.
 */
export const adminGuard: CanActivateFn = async () => {
  const router = inject(Router);
  return (await inject(AccessService).load()) ? true : router.createUrlTree(['/']);
};
