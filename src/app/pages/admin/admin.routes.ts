import { Routes } from '@angular/router';
import { NEW_SERIES_PATH } from './admin-forms';
import { unsavedChangesGuard } from './unsaved-changes.guard';

export const ADMIN_TITLE = 'Administrar';

/** Children of `/admin` (already behind `authGuard` and `adminGuard`). */
export const adminRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: ADMIN_TITLE,
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./admin-home').then((m) => m.AdminHome),
  },
  {
    path: `series/${NEW_SERIES_PATH}`,
    title: `Nueva serie · ${ADMIN_TITLE}`,
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./admin-series').then((m) => m.AdminSeriesPage),
  },
  {
    // `:id`, not `:seriesId`: the public seasons guard only reacts to `seriesId`.
    path: 'series/:id',
    title: `Editar serie · ${ADMIN_TITLE}`,
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./admin-series').then((m) => m.AdminSeriesPage),
  },
];
