import { CanDeactivateFn } from '@angular/router';

/** A page that can tell whether it has changes that are not saved. */
export interface HasUnsavedChanges {
  hasUnsavedChanges(): boolean;
}

/** Asks before leaving a page with unsaved changes. */
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (page) =>
  !page.hasUnsavedChanges() || confirm('Hay cambios sin guardar. ¿Salir igual?');
