import { Provider } from '@angular/core';
import { vi } from 'vitest';
import { SeriesData } from '../models/series.model';
import { AUTH_BACKEND, AuthBackend, AuthUser } from '../services/auth.service';
import { SERIES_SOURCE, SeriesSource } from '../services/series.service';

export const TEST_USER: AuthUser = { uid: 'user-1', email: 'ana@example.com' };

/** In-memory authentication: starts with `initialUser` and accepts one email and password. */
export class FakeAuthBackend implements AuthBackend {
  private callback: ((user: AuthUser | null) => void) | null = null;
  readonly signIn = vi.fn(async (email: string, password: string): Promise<AuthUser> => {
    if (email === TEST_USER.email && password === 'secret') {
      return TEST_USER;
    }
    throw Object.assign(new Error('bad credentials'), { code: 'auth/invalid-credential' });
  });
  readonly signOut = vi.fn(async () => undefined);

  constructor(private readonly initialUser: AuthUser | null = TEST_USER) {}

  onChange(callback: (user: AuthUser | null) => void): void {
    this.callback = callback;
    callback(this.initialUser);
  }

  /** Simulates a session change coming from the provider (e.g. sign-out in another tab). */
  emit(user: AuthUser | null): void {
    this.callback?.(user);
  }
}

/** Content source returning `data` as the JSON string stored in Firestore. */
export function fakeSource(data: SeriesData | (() => Promise<unknown>)): SeriesSource {
  return {
    load: vi.fn(typeof data === 'function' ? data : async () => JSON.stringify(data)),
  };
}

/** Providers for a signed-in (or signed-out) session with the given content. */
export function provideFakeSession(
  data: SeriesData | (() => Promise<unknown>),
  backend: FakeAuthBackend = new FakeAuthBackend(),
): Provider[] {
  return [
    { provide: AUTH_BACKEND, useValue: backend },
    { provide: SERIES_SOURCE, useValue: fakeSource(data) },
  ];
}
