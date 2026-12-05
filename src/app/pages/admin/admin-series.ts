import {
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChildren,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MediaImage } from '../../components/media-image/media-image';
import { SeasonEntry, SeriesFields } from '../../models/series.model';
import { AdminError, adminErrorMessage } from '../../services/admin-error';
import { AdminSeries, AdminService } from '../../services/admin.service';
import { countLabel } from '../../services/display';
import { DOC_LIMITS } from '../../services/series-content';
import { SaveState, fieldError, imageValidator, notBlank, seriesIdValidator } from './admin-forms';
import { SeasonDelete, SeasonEditor, SeasonSave } from './season-editor';

/** Text field with a length limit. */
function text(max: number, ...validators: ValidatorFn[]): FormControl<string> {
  return new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(max), ...validators],
  });
}

/**
 * `/admin/series/new` (no `id`) creates a series; `/admin/series/:id` edits its fields and its
 * seasons, and deletes it. Every write checks the series `updatedAt`: if someone changed it in
 * the meantime nothing is overwritten, the page says so and reloads.
 */
@Component({
  selector: 'app-admin-series',
  imports: [ReactiveFormsModule, RouterLink, MediaImage, SeasonEditor],
  templateUrl: './admin-series.html',
  host: { '(window:beforeunload)': 'onBeforeUnload($event)' },
})
export class AdminSeriesPage {
  private readonly admin = inject(AdminService);
  private readonly router = inject(Router);

  /** Route param; missing on the "new series" page. */
  readonly id = input<string>();

  protected readonly isNew = computed(() => this.id() === undefined);
  protected readonly series = signal<AdminSeries | null>(null);
  protected readonly loadState = signal<'loading' | 'ready' | 'missing' | 'error'>('loading');
  /** Page-level notice, e.g. after a conflict. */
  protected readonly notice = signal('');

  protected readonly form = new FormGroup({
    id: new FormControl('', { nonNullable: true, validators: [notBlank, seriesIdValidator] }),
    title: text(DOC_LIMITS.title, notBlank),
    subtitle: text(DOC_LIMITS.subtitle),
    synopsis: text(DOC_LIMITS.synopsis),
    image: text(DOC_LIMITS.url, imageValidator),
    backdrop: text(DOC_LIMITS.url, imageValidator),
  });
  protected readonly value = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });
  protected readonly state = signal<SaveState>('idle');
  protected readonly message = signal('');

  protected readonly addingSeason = signal(false);
  protected readonly deleteConfirm = new FormControl('', { nonNullable: true });
  protected readonly deleteForm = new FormGroup({ confirm: this.deleteConfirm });
  protected readonly deleteText = toSignal(this.deleteConfirm.valueChanges, { initialValue: '' });
  protected readonly deleting = signal(false);
  protected readonly deleteMessage = signal('');

  private readonly editors = viewChildren(SeasonEditor);

  protected readonly takenNumbers = computed(
    () => this.series()?.seasons.map((season) => season.entry.number) ?? [],
  );
  protected readonly nextNumber = computed(() => Math.max(0, ...this.takenNumbers()) + 1);

  protected readonly saveSeason: SeasonSave = async (entry: SeasonEntry, isNew: boolean) => {
    const series = this.series();
    if (!series) {
      return;
    }
    await this.guard(this.admin.saveSeason(series, entry, isNew));
    if (isNew) {
      this.addingSeason.set(false);
    }
    await this.reload();
  };

  /** Delete action of each season, by id (stable functions for the inputs). */
  protected readonly seasonDeletes = computed(() => {
    const series = this.series();
    const deletes = new Map<string, SeasonDelete>();
    for (const season of series?.seasons ?? []) {
      deletes.set(season.id, async () => {
        const current = this.series();
        if (current) {
          await this.guard(this.admin.deleteSeason(current, season.id));
          await this.reload();
        }
      });
    }
    return deletes;
  });

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => void this.load(id));
    });
  }

  private async load(id: string | undefined): Promise<void> {
    this.notice.set('');
    if (id === undefined) {
      this.series.set(null);
      this.form.reset();
      this.form.controls.id.enable();
      this.loadState.set('ready');
      return;
    }
    this.loadState.set('loading');
    await this.fetch(id);
  }

  private reload(): Promise<void> {
    const id = this.id();
    return id === undefined ? Promise.resolve() : this.fetch(id);
  }

  private async fetch(id: string): Promise<void> {
    try {
      const series = await this.admin.loadSeries(id);
      this.series.set(series);
      if (!series) {
        this.loadState.set('missing');
        return;
      }
      this.form.reset({ id, ...series.fields });
      this.form.controls.id.disable();
      this.loadState.set('ready');
    } catch (error) {
      console.error(error);
      this.loadState.set('error');
    }
  }

  /** On a conflict, warns and reloads; the error goes on to the caller. */
  private async guard(write: Promise<void>): Promise<void> {
    try {
      await write;
    } catch (error) {
      if (error instanceof AdminError && error.reason === 'conflict') {
        this.notice.set(adminErrorMessage(error));
        await this.reload();
      } else {
        console.error(error);
      }
      throw error;
    }
  }

  protected retry(): void {
    void this.load(this.id());
  }

  protected async saveSeries(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.state.set('error');
      this.message.set('Hay datos inválidos. Revisá los campos marcados.');
      return;
    }
    const value = this.form.getRawValue();
    const fields: SeriesFields = {
      title: value.title.trim(),
      subtitle: value.subtitle.trim(),
      synopsis: value.synopsis.trim(),
      image: value.image.trim(),
      backdrop: value.backdrop.trim(),
    };
    this.state.set('saving');
    this.message.set('');
    this.notice.set('');
    try {
      const series = this.series();
      if (series) {
        await this.guard(this.admin.updateSeries(series, fields));
        this.state.set('saved');
        await this.reload();
      } else {
        await this.guard(this.admin.createSeries(value.id, fields));
        this.form.markAsPristine();
        this.state.set('saved');
        await this.router.navigate(['/admin/series', value.id], { replaceUrl: true });
      }
    } catch (error) {
      this.state.set('error');
      this.message.set(adminErrorMessage(error));
    }
  }

  protected async deleteSeries(): Promise<void> {
    const series = this.series();
    if (!series || this.deleteConfirm.value !== series.id) {
      return;
    }
    this.deleting.set(true);
    this.deleteMessage.set('');
    try {
      await this.guard(this.admin.deleteSeries(series));
      this.form.markAsPristine();
      this.series.set(null);
      await this.router.navigateByUrl('/admin');
    } catch (error) {
      this.deleteMessage.set(adminErrorMessage(error));
    } finally {
      this.deleting.set(false);
    }
  }

  /** Used by the unsaved-changes guard and before closing the tab. */
  hasUnsavedChanges(): boolean {
    return this.form.dirty || this.editors().some((editor) => editor.isDirty());
  }

  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) {
      event.preventDefault();
    }
  }

  protected readonly fieldError = fieldError;
  protected readonly countLabel = countLabel;
}
