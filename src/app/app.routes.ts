import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, ResolveFn, Routes } from '@angular/router';
import { LOGIN_PATH, authGuard, guestGuard } from './auth.guards';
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

const seriesTitle = withContent(
  (series, route) => series.getSeries(route.paramMap.get('seriesId'))?.title ?? notFound(series),
);

const seasonTitle = withContent((series, route) => {
  const show = series.getSeries(route.paramMap.get('seriesId'));
  const season = series.seasonFromParams(show?.id, route.paramMap.get('seasonNumber'));
  return show && season ? `${season.title} · ${show.title}` : notFound(series);
});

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
        path: 'series/:seriesId',
        title: seriesTitle,
        runGuardsAndResolvers: 'always',
        loadComponent: () => import('./pages/series/series').then((m) => m.SeriesPage),
      },
      {
        path: 'series/:seriesId/seasons/:seasonNumber',
        title: seasonTitle,
        runGuardsAndResolvers: 'always',
        loadComponent: () => import('./pages/season/season').then((m) => m.SeasonPage),
      },
      {
        path: 'series/:seriesId/seasons/:seasonNumber/episodes/:episodeNumber',
        title: episodeTitle,
        runGuardsAndResolvers: 'always',
        loadComponent: () => import('./pages/episode/episode').then((m) => m.EpisodePage),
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
