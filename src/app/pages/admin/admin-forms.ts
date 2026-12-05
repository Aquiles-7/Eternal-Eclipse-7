/* Validators, messages and helpers shared by the admin forms. */
import { AbstractControl, FormArray, ValidationErrors, ValidatorFn } from '@angular/forms';
import { extractDriveId } from '../../components/video-player/video-player';
import { DOC_IMAGE_PATTERN, DOC_LIMITS, SERIES_ID_PATTERN } from '../../services/series-content';

/** Required, ignoring spaces. */
export const notBlank: ValidatorFn = (control) =>
  String(control.value ?? '').trim() ? null : { required: true };

/** Path of the "new series" page, so it cannot be a series id. */
export const NEW_SERIES_PATH = 'new';

/** Series id: same format as the URL, at most 64 characters, not `new`. */
export const seriesIdValidator: ValidatorFn = (control) => {
  const value = String(control.value ?? '');
  if (value === NEW_SERIES_PATH) {
    return { reserved: true };
  }
  return value === '' || (SERIES_ID_PATTERN.test(value) && value.length <= DOC_LIMITS.seriesId)
    ? null
    : { seriesId: true };
};

/** Empty, `images/...` or `https://...`. */
export const imageValidator: ValidatorFn = (control) =>
  DOC_IMAGE_PATTERN.test(String(control.value ?? '')) ? null : { image: true };

/** Empty or a full Drive file link. */
export const driveLinkValidator: ValidatorFn = (control) =>
  !control.value || extractDriveId(String(control.value)) !== null ? null : { driveLink: true };

/** Whole number from 1 to `DOC_LIMITS.number`. */
export const numberValidator: ValidatorFn = (control) => {
  const value = control.value;
  return Number.isInteger(value) && value >= 1 && value <= DOC_LIMITS.number
    ? null
    : { number: true };
};

/** On a `FormArray` of groups with `number`: marks every repeated number. */
export const uniqueNumbers: ValidatorFn = (array) => {
  const groups = (array as FormArray).controls;
  const counts = new Map<unknown, number>();
  for (const group of groups) {
    const number = group.get('number')?.value;
    counts.set(number, (counts.get(number) ?? 0) + 1);
  }
  let repeated = false;
  for (const group of groups) {
    const control = group.get('number');
    if (!control) {
      continue;
    }
    const { duplicate: _duplicate, ...rest } = control.errors ?? {};
    const isRepeated = (counts.get(control.value) ?? 0) > 1;
    repeated ||= isRepeated;
    const errors: ValidationErrors = isRepeated ? { ...rest, duplicate: true } : rest;
    control.setErrors(Object.keys(errors).length > 0 ? errors : null, { emitEvent: false });
  }
  return repeated ? { duplicate: true } : null;
};

/** A season number not already used by another season of the series. */
export function notTaken(taken: () => readonly number[]): ValidatorFn {
  return (control) => (taken().includes(control.value) ? { taken: true } : null);
}

/** Message in Spanish for the first error of a control. */
export function errorMessage(errors: ValidationErrors | null): string {
  if (!errors) {
    return '';
  }
  if (errors['required']) return 'Completá este campo.';
  if (errors['maxlength']) return `Máximo ${errors['maxlength'].requiredLength} caracteres.`;
  if (errors['seriesId'])
    return 'Solo minúsculas sin acentos, números y guiones simples, hasta 64 caracteres (mi-serie).';
  if (errors['reserved']) return 'Ese id está reservado: elegí otro.';
  if (errors['image']) return 'Dejala vacía o usá una ruta images/... o una URL https://...';
  if (errors['driveLink'])
    return 'Pegá el enlace completo de Drive: https://drive.google.com/file/d/<ID>/view';
  if (errors['number']) return `Un número entero de 1 a ${DOC_LIMITS.number}.`;
  if (errors['duplicate']) return 'Ese número está repetido.';
  if (errors['taken']) return 'Ya existe una temporada con ese número.';
  return 'Valor inválido.';
}

/** Message to show under a field: only once it was touched (or the form was submitted). */
export function fieldError(control: AbstractControl): string {
  return control.touched && control.invalid ? errorMessage(control.errors) : '';
}

/** Save state shown next to a "Guardar" button. */
export type SaveState = 'idle' | 'saving' | 'saved' | 'error';
