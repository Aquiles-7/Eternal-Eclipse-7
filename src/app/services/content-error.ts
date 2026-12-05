/** Why the content could not be loaded. */
export type ContentErrorReason = 'denied' | 'missing' | 'invalid' | 'unavailable';

/** Failure while loading or validating the series content. */
export class ContentError extends Error {
  constructor(
    readonly reason: ContentErrorReason,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'ContentError';
  }
}

const MESSAGES: Record<ContentErrorReason, string> = {
  denied: 'Tu cuenta no tiene acceso al contenido.',
  missing: 'No se encontró el contenido.',
  invalid: 'El contenido tiene un formato inválido.',
  unavailable: 'No se pudo cargar el contenido. Revisá tu conexión e intentá de nuevo.',
};

/** Message shown to the user for any loading error. */
export function contentErrorMessage(error: unknown): string {
  return MESSAGES[error instanceof ContentError ? error.reason : 'unavailable'];
}
