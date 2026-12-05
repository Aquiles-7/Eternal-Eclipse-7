import { Component, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { safeRedirect } from '../../auth.guards';
import { AuthService, signInErrorMessage } from '../../services/auth.service';

/** Email and password sign-in. There is no sign-up: accounts are created in Firebase. */
@Component({
  selector: 'app-login',
  templateUrl: './login.html',
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Query param with the page to open after signing in, bound by the router. */
  readonly redirect = input<string>();

  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly submitting = signal(false);
  protected readonly error = signal('');

  protected update(field: 'email' | 'password', event: Event): void {
    this[field].set((event.target as HTMLInputElement).value);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.submitting()) {
      return;
    }
    if (!this.email().trim() || !this.password()) {
      this.error.set('Completá el correo y la contraseña.');
      return;
    }
    this.submitting.set(true);
    this.error.set('');
    try {
      await this.auth.login(this.email(), this.password());
      this.password.set('');
      await this.router.navigateByUrl(safeRedirect(this.redirect()));
    } catch (error) {
      this.error.set(signInErrorMessage(error));
    } finally {
      this.submitting.set(false);
    }
  }
}
