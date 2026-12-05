import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AdminError, adminErrorMessage } from '../../services/admin-error';
import { AdminCatalog, AdminService, ImportSummary } from '../../services/admin.service';
import { countLabel } from '../../services/display';
import { DOC_LIMITS } from '../../services/series-content';
import { SaveState, fieldError } from './admin-forms';
import { downloadText } from './download';

/**
 * `/admin`: catalog name, list of series (invalid documents are flagged), "Nueva serie",
 * export and, while the `series` collection is empty, import from `content/series`.
 */
@Component({
  selector: 'app-admin-home',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './admin-home.html',
})
export class AdminHome {
  private readonly admin = inject(AdminService);

  protected readonly catalog = signal<AdminCatalog | null>(null);
  protected readonly loadError = signal('');

  protected readonly title = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(DOC_LIMITS.title)],
  });
  /** Wraps `title` so the form submits with Enter and the button. */
  protected readonly catalogForm = new FormGroup({ title: this.title });
  protected readonly titleState = signal<SaveState>('idle');
  protected readonly titleMessage = signal('');

  protected readonly exporting = signal(false);
  protected readonly notice = signal('');

  protected readonly importSummary = signal<ImportSummary | null>(null);
  protected readonly importState = signal<'idle' | 'checking' | 'importing' | 'done' | 'error'>(
    'idle',
  );
  protected readonly importMessage = signal('');

  constructor() {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set('');
    try {
      const catalog = await this.admin.loadCatalog();
      this.catalog.set(catalog);
      this.title.reset(catalog.title);
    } catch (error) {
      console.error(error);
      this.loadError.set('No se pudo cargar el catálogo. Revisá tu conexión e intentá de nuevo.');
    }
  }

  protected async saveTitle(): Promise<void> {
    const catalog = this.catalog();
    this.title.markAsTouched();
    if (!catalog || this.title.invalid) {
      return;
    }
    this.titleState.set('saving');
    this.titleMessage.set('');
    try {
      await this.admin.saveCatalog(this.title.value.trim(), catalog.updatedAt);
      this.titleState.set('saved');
      await this.load();
    } catch (error) {
      console.error(error);
      this.titleState.set('error');
      this.titleMessage.set(adminErrorMessage(error));
      if (error instanceof AdminError && error.reason === 'conflict') {
        await this.load();
      }
    }
  }

  protected async exportCatalog(): Promise<void> {
    this.exporting.set(true);
    this.notice.set('');
    try {
      const { filename, json } = await this.admin.exportCatalog();
      downloadText(filename, json);
      this.notice.set(`Se descargó ${filename}.`);
    } catch (error) {
      console.error(error);
      this.notice.set('No se pudo exportar. Revisá tu conexión e intentá de nuevo.');
    } finally {
      this.exporting.set(false);
    }
  }

  protected async checkImport(): Promise<void> {
    this.importState.set('checking');
    this.importMessage.set('');
    try {
      this.importSummary.set(await this.admin.prepareImport());
      this.importState.set('idle');
    } catch (error) {
      console.error(error);
      this.importState.set('error');
      this.importMessage.set('No se pudo leer content/series. Intentá de nuevo.');
    }
  }

  protected cancelImport(): void {
    this.importSummary.set(null);
    this.importMessage.set('');
  }

  protected async confirmImport(): Promise<void> {
    const plan = this.importSummary()?.plan;
    if (!plan) {
      return;
    }
    this.importState.set('importing');
    try {
      await this.admin.runImport(plan);
      this.importSummary.set(null);
      this.importState.set('done');
      this.notice.set('Listo: el catálogo se copió al modelo nuevo.');
      await this.load();
    } catch (error) {
      console.error(error);
      this.importState.set('error');
      this.importMessage.set(adminErrorMessage(error));
    }
  }

  /** Used by the unsaved-changes guard. */
  hasUnsavedChanges(): boolean {
    return this.title.dirty;
  }

  protected readonly countLabel = countLabel;
  protected readonly fieldError = fieldError;
}
