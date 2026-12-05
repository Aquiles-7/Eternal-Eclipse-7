import { Component, computed, effect, input, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MediaImage } from '../../components/media-image/media-image';
import { EpisodeEntry, SeasonEntry } from '../../models/series.model';
import { AdminError, adminErrorMessage } from '../../services/admin-error';
import { AdminSeason } from '../../services/admin.service';
import { countLabel } from '../../services/display';
import { DOC_LIMITS } from '../../services/series-content';
import { seasonTitle } from '../../services/series.service';
import {
  SaveState,
  driveLinkValidator,
  fieldError,
  imageValidator,
  notTaken,
  numberValidator,
  uniqueNumbers,
} from './admin-forms';

type EpisodeForm = FormGroup<{
  number: FormControl<number | null>;
  title: FormControl<string>;
  driveLink: FormControl<string>;
  image: FormControl<string>;
}>;

function episodeForm(episode: Partial<EpisodeEntry> = {}): EpisodeForm {
  return new FormGroup({
    number: new FormControl<number | null>(episode.number ?? null, [numberValidator]),
    title: new FormControl(episode.title ?? '', {
      nonNullable: true,
      validators: [Validators.maxLength(DOC_LIMITS.title)],
    }),
    driveLink: new FormControl(episode.driveLink ?? '', {
      nonNullable: true,
      validators: [Validators.maxLength(DOC_LIMITS.url), driveLinkValidator],
    }),
    image: new FormControl(episode.image ?? '', {
      nonNullable: true,
      validators: [Validators.maxLength(DOC_LIMITS.url), imageValidator],
    }),
  });
}

/** Saves or deletes a season; rejects with an `AdminError` (the page reloads on a conflict). */
export type SeasonSave = (entry: SeasonEntry, isNew: boolean) => Promise<void>;
export type SeasonDelete = () => Promise<void>;

/**
 * Form of one season with its episodes. A new season (no `season`) also asks for its number;
 * an existing one keeps it (to change it, create another season). Asks before removing an
 * episode or deleting the season.
 */
@Component({
  selector: 'app-season-editor',
  imports: [ReactiveFormsModule, MediaImage],
  templateUrl: './season-editor.html',
  host: { class: 'block' },
})
export class SeasonEditor {
  /** The stored season; `null` for a new one. */
  readonly season = input<AdminSeason | null>(null);
  /** Numbers already used by other seasons of the series. */
  readonly takenNumbers = input<readonly number[]>([]);
  /** Number proposed for a new season. */
  readonly suggestedNumber = input(1);
  readonly saveSeason = input.required<SeasonSave>();
  readonly deleteSeason = input<SeasonDelete>();

  protected readonly isNew = computed(() => this.season() === null);

  protected readonly form = new FormGroup({
    number: new FormControl<number | null>(1, [
      numberValidator,
      notTaken(() => (this.isNew() ? this.takenNumbers() : [])),
    ]),
    title: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(DOC_LIMITS.title)],
    }),
    image: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(DOC_LIMITS.url), imageValidator],
    }),
    episodes: new FormArray<EpisodeForm>([], [uniqueNumbers]),
  });

  /** Form values as a signal, for the previews and labels. */
  protected readonly value = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });

  protected readonly state = signal<SaveState>('idle');
  protected readonly message = signal('');

  /** The stored data as text: the form is reset only when it really changes. */
  private readonly stored = computed(() => JSON.stringify(this.season()?.entry ?? null));

  constructor() {
    effect(() => {
      this.stored();
      untracked(() => this.reset());
    });
  }

  /** Back to the stored data (or a blank new season). */
  private reset(): void {
    const season = this.season();
    const entry = season?.entry;
    // Reset first: `reset()` also clears the controls of the episodes it is not given.
    this.form.controls.episodes.clear({ emitEvent: false });
    this.form.reset({
      number: entry?.number ?? this.suggestedNumber(),
      title: entry?.title ?? '',
      image: entry?.image ?? '',
    });
    for (const episode of entry?.episodes ?? []) {
      this.form.controls.episodes.push(episodeForm(episode), { emitEvent: false });
    }
    if (season) {
      this.form.controls.number.disable({ emitEvent: false });
    } else {
      this.form.controls.number.enable({ emitEvent: false });
    }
    this.form.controls.episodes.updateValueAndValidity();
    this.form.markAsPristine();
  }

  protected readonly heading = computed(() => {
    const number = this.isNew() ? this.value().number : this.season()?.entry.number;
    return this.isNew() && !number
      ? 'Nueva temporada'
      : seasonTitle(number ?? 0, this.value().title);
  });

  /** Whether the form has changes that are not saved. */
  isDirty(): boolean {
    return this.isNew() || this.form.dirty;
  }

  protected addEpisode(): void {
    const numbers = this.form.controls.episodes.controls.map((group) => group.value.number ?? 0);
    this.form.controls.episodes.push(episodeForm({ number: Math.max(0, ...numbers) + 1 }));
    this.form.markAsDirty();
  }

  protected removeEpisode(index: number): void {
    const number = this.form.controls.episodes.at(index).value.number;
    if (!confirm(`¿Quitar el episodio ${number ?? ''}? Se borra al guardar la temporada.`)) {
      return;
    }
    this.form.controls.episodes.removeAt(index);
    this.form.markAsDirty();
  }

  protected async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.state.set('error');
      this.message.set('Hay datos inválidos. Revisá los campos marcados.');
      return;
    }
    const value = this.form.getRawValue();
    const entry: SeasonEntry = {
      number: value.number as number,
      title: value.title.trim(),
      image: value.image.trim(),
      episodes: value.episodes
        .map((episode) => ({
          number: episode.number as number,
          title: episode.title.trim(),
          driveLink: episode.driveLink.trim(),
          image: episode.image.trim(),
        }))
        .sort((a, b) => a.number - b.number),
    };
    this.state.set('saving');
    this.message.set('');
    try {
      await this.saveSeason()(entry, this.isNew());
      this.form.markAsPristine();
      this.state.set('saved');
    } catch (error) {
      this.state.set('error');
      this.message.set(adminErrorMessage(error));
      if (!(error instanceof AdminError)) {
        console.error(error);
      }
    }
  }

  protected async remove(): Promise<void> {
    const remove = this.deleteSeason();
    if (!remove || !confirm(`¿Borrar "${this.heading()}" con todos sus episodios?`)) {
      return;
    }
    this.state.set('saving');
    try {
      await remove();
    } catch (error) {
      this.state.set('error');
      this.message.set(adminErrorMessage(error));
    }
  }

  protected readonly fieldError = fieldError;
  protected readonly countLabel = countLabel;
}
