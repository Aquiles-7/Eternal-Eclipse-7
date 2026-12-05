import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from './auth.service';
import { ContentCache } from './content-cache';

/** Reads the user's own `allowedUsers/{uid}` fields (`undefined` when it does not exist). */
export interface AccessSource {
  loadAccess(uid: string): Promise<unknown>;
}

/** Source of the access document. Overridable in tests. */
export const ACCESS_SOURCE = new InjectionToken<AccessSource>('ACCESS_SOURCE', {
  providedIn: 'root',
  factory: () => ({
    loadAccess: (uid) => import('../firebase/firebase-backend').then((m) => m.loadAccess(uid)),
  }),
});

/** Admin only when `admin` is the boolean `true` (a missing field or the text "true" is not). */
export function isAdminDoc(data: unknown): boolean {
  return typeof data === 'object' && data !== null && (data as { admin?: unknown }).admin === true;
}

/**
 * Whether the signed-in user is an administrator. Only decides what the app shows: the real
 * protection is `firestore.rules`, which checks the same field on every write. Kept only in
 * memory for the session (never in storage), read again after a reload.
 */
@Injectable({ providedIn: 'root' })
export class AccessService {
  private readonly auth = inject(AuthService);
  private readonly source = inject(ACCESS_SOURCE);
  private readonly cache = inject(ContentCache);

  /** `undefined` until known for the current user. */
  private readonly admin = signal<boolean | undefined>(undefined);
  readonly isAdmin = this.admin.asReadonly();

  private pending: Promise<boolean> | null = null;
  private generation = 0;

  constructor() {
    this.auth.signedOut.pipe(takeUntilDestroyed()).subscribe(() => this.clear());
  }

  /** Resolves whether the user is an admin; `false` without a session or on a failed read. */
  load(): Promise<boolean> {
    const known = this.admin();
    if (known !== undefined) {
      return Promise.resolve(known);
    }
    this.pending ??= this.fetch(this.generation);
    return this.pending;
  }

  clear(): void {
    this.generation++;
    this.pending = null;
    this.admin.set(undefined);
  }

  private async fetch(generation: number): Promise<boolean> {
    const user = await this.auth.whenReady();
    let admin: boolean | undefined;
    if (user) {
      try {
        const data = await this.source.loadAccess(user.uid);
        if (data === undefined) {
          // Access was revoked: drop the cached content, so a reload reads Firestore (denied).
          this.cache.clear();
        }
        admin = isAdminDoc(data);
      } catch (error) {
        // Never cached: the next check tries again. Without permission, the cached content of
        // the public pages goes too.
        this.cache.clearIfDenied(error);
        console.error(error);
      }
    }
    if (generation !== this.generation) {
      return false;
    }
    this.pending = null;
    if (admin !== undefined) {
      this.admin.set(admin);
    }
    return admin ?? false;
  }
}
