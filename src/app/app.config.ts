import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import {
  RouterFeatures,
  provideRouter,
  withComponentInputBinding,
  withInMemoryScrolling,
} from '@angular/router';
import { routes } from './app.routes';

/** Router features of the app, shared with the route tests. */
export const routerFeatures: RouterFeatures[] = [
  withComponentInputBinding(),
  // New screens (including the next or previous episode) start at the top; going back restores
  // the previous position.
  withInMemoryScrolling({ scrollPositionRestoration: 'enabled' }),
];

export const appConfig: ApplicationConfig = {
  providers: [provideBrowserGlobalErrorListeners(), provideRouter(routes, ...routerFeatures)],
};
