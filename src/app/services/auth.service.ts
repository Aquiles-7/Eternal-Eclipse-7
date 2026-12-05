import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import { Observable, Subject } from 'rxjs';

export interface AuthUser {
  uid: string;
  email: string | null;
}

/** Authentication provider. Overridable in tests. */
export interface AuthBackend {
  /** Calls back with the current user, now and on every change. */
  onChange(callback: (user: AuthUser | null) => void): void;
  signIn(email: string, password: string): Promise<AuthUser>;
  signOut(): Promise<void>;
}

const firebaseBackend = () => import('../firebase/firebase-backend');

export const AUTH_BACKEND = new InjectionToken<AuthBackend>('AUTH_BACKEND', {
  providedIn: 'root',
  factory: () => ({
    onChange: (callback) => {
      firebaseBackend()
        .then((m) => m.onAuthChange(callback))
        .catch((error: unknown) => {
          console.error(error);
          callback(null);
        });
    },
    signIn: (email, password) => firebaseBackend().then((m) => m.signIn(email, password)),
    signOut: () => firebaseBackend().then((m) => m.signOut()),
  }),
});

/** Message shown on the login page for a failed sign-in. */
export function signInErrorMessage(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/invalid-email':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/user-disabled':
      return 'Correo o contraseña incorrectos.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos. Esperá un momento y probá de nuevo.';
    case 'auth/network-request-failed':
      return 'No hay conexión. Revisá tu red e intentá de nuevo.';
    default:
      return 'No se pudo iniciar sesión. Intentá de nuevo.';
  }
}

/** Current session: email and password sign-in only (no sign-up). */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly backend = inject(AUTH_BACKEND);

  /** `undefined` until the session is known, then the user or `null`. */
  private readonly currentUser = signal<AuthUser | null | undefined>(undefined);
  readonly user = this.currentUser.asReadonly();

  private readonly signedOutSubject = new Subject<void>();
  /** Emits when a signed-in user is no longer signed in (logout or session lost). */
  readonly signedOut: Observable<void> = this.signedOutSubject.asObservable();

  private readonly ready = new Promise<void>((resolve) => {
    this.backend.onChange((user) => {
      this.setUser(user);
      resolve();
    });
  });

  /** Waits until the session is known and returns its user, if any. */
  async whenReady(): Promise<AuthUser | null> {
    await this.ready;
    return this.currentUser() ?? null;
  }

  async login(email: string, password: string): Promise<void> {
    this.setUser(await this.backend.signIn(email.trim(), password));
  }

  async logout(): Promise<void> {
    try {
      await this.backend.signOut();
    } finally {
      // Drop the session (and with it the content) even if the provider call fails.
      this.setUser(null);
    }
  }

  private setUser(user: AuthUser | null): void {
    const previous = this.currentUser();
    this.currentUser.set(user);
    if (previous && previous.uid !== user?.uid) {
      this.signedOutSubject.next();
    }
  }
}
