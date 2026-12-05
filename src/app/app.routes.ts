import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, ResolveFn, Routes, UrlMatcher, UrlSegment } from '@angular/router';
import {
  ADMIN_PATH,
  LOGIN_PATH,
  adminGuard,
  authGuard,
  guestGuard,
  seasonsGuard,
} from './auth.guards';
import { SeriesService } from './services/series.service';

export const NOT_FOUND_TITLE = 'Página no encontrada';
export const LOGIN_TITLE = 'Iniciar sesión';
export const LOAD_ERROR_TITLE = 'No se pudo cargar el contenido';

/** Tab titles, always built from the content; a fixed text while there is no content. */
function withContent(build: (series: SeriesService, route: ActivatedRouteSnapshot) => string) {
  return ((route: ActivatedRouteSnapshot) => {
    const series = inject(SeriesService);
    return series.status() === 'ready' ? build(series, route) : LOAD_ERROR_TITLE;
  }) satisfies ResolveFn<string>;
}

function notFound(series: SeriesService): string {
  return `${NOT_FOUND_TITLE} · ${series.siteTitle()}`;
}

const homeTitle = withContent((series) => series.siteTitle());

/** Series page: `<series>`; with a season in the URL, `<season> · <series>`. */
const seriesTitle = withContent((series, route) => {
  const show = series.getSeries(route.paramMap.get('seriesId'));
  const seasonParam = route.paramMap.get('seasonNumber');
  if (!show || seasonParam === null) {
    return show?.title ?? notFound(series);
  }
  const season = series.seasonFromParams(show.id, seasonParam);
  return season ? `${season.title} · ${show.title}` : notFound(series);
});

/**
 * Matches `series/:seriesId` and `series/:seriesId/seasons/:seasonNumber` with a single route,
 * so switching seasons reuses the page (and its backdrop) instead of creating it again.
 */
export const seriesPageMatcher: UrlMatcher = (segments) => {
  const [series, seriesId, seasons, seasonNumber] = segments;
  if (series?.path !== 'series' || !seriesId) {
    return null;
  }
  if (segments.length === 2) {
    return { consumed: segments, posParams: { seriesId } };
  }
  if (segments.length === 4 && seasons.path === 'seasons') {
    const posParams: Record<string, UrlSegment> = { seriesId, seasonNumber };
    return { consumed: segments, posParams };
  }
  return null;
};

const episodeTitle = withContent(
  (series, route) =>
    series.episodeFromParams(
      route.paramMap.get('seriesId'),
      route.paramMap.get('seasonNumber'),
      route.paramMap.get('episodeNumber'),
    )?.name ?? notFound(series),
);

const notFoundTitle = withContent(notFound);

export const routes: Routes = [
  {
    path: LOGIN_PATH,
    title: LOGIN_TITLE,
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/login/login').then((m) => m.LoginPage),
  },
  {
    path: '',
    canActivate: [authGuard],
    // Seasons of the series in the URL, before its page (and tab title) is built.
    canActivateChild: [seasonsGuard],
    // Check the session on every navigation, not only when entering the shell.
    runGuardsAndResolvers: 'always',
    loadComponent: () => import('./pages/shell/shell').then((m) => m.Shell),
    // Children re-resolve their titles when the shell reloads the route after a retry.
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: homeTitle,
        runGuardsAndResolvers: 'always',
        loadComponent: () => import('./pages/home/home').then((m) => m.Home),
      },
      {
        // `series/:seriesId` (lowest season) and `series/:seriesId/seasons/:seasonNumber`.
        matcher: seriesPageMatcher,
        title: seriesTitle,
        runGuardsAndResolvers: 'always',
        loadComponent: () => import('./pages/series/series').then((m) => m.SeriesPage),
      },
      {
        path: 'series/:seriesId/seasons/:seasonNumber/episodes/:episodeNumber',
        title: episodeTitle,
        runGuardsAndResolvers: 'always',
        loadComponent: () => import('./pages/episode/episode').then((m) => m.EpisodePage),
      },
      {
        // Admin panel: authGuard (parent) and adminGuard, loaded only when opened.
        path: ADMIN_PATH,
        canActivate: [adminGuard],
        runGuardsAndResolvers: 'always',
        loadChildren: () => import('./pages/admin/admin.routes').then((m) => m.adminRoutes),
      },
      {
        path: '**',
        title: notFoundTitle,
        runGuardsAndResolvers: 'always',
        loadComponent: () => import('./pages/not-found/not-found').then((m) => m.NotFound),
      },
    ],
  },
];
