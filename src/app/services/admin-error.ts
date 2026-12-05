/** Why a change in the admin panel could not be saved. */
export type AdminErrorReason =
  | 'conflict'
  | 'series-exists'
  | 'season-exists'
  | 'not-empty'
  | 'too-large'
  | 'invalid'
  | 'denied'
  | 'unavailable';

/** Failure of an admin write (or of the checks before it). */
export class AdminError extends Error {
  constructor(
    readonly reason: AdminErrorReason,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'AdminError';
  }
}

const MESSAGES: Record<AdminErrorReason, string> = {
  conflict:
    'Alguien cambió estos datos desde que abriste la página. Se recargaron: revisá y volvé a guardar.',
  'series-exists': 'Ya existe una serie con ese id.',
  'season-exists': 'Ya existe una temporada con ese número.',
  'not-empty': 'Ya hay series en el catálogo: solo se puede importar con la colección vacía.',
  'too-large': 'Son demasiados documentos para importarlos de una vez (máximo 500).',
  invalid: 'Hay datos inválidos. Revisá los campos marcados.',
  denied: 'Tu cuenta no tiene permiso para hacer cambios.',
  unavailable: 'No se pudo guardar. Revisá tu conexión e intentá de nuevo.',
};

/** Message shown in the panel for any failed write. */
export function adminErrorMessage(error: unknown): string {
  return MESSAGES[error instanceof AdminError ? error.reason : 'unavailable'];
}
