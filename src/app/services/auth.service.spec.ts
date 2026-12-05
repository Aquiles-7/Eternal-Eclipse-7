import { TestBed } from '@angular/core/testing';
import { FakeAuthBackend, TEST_USER } from '../testing/fakes';
import { AUTH_BACKEND, AuthBackend, AuthService, signInErrorMessage } from './auth.service';

describe('AuthService', () => {
  function setup(backend: AuthBackend = new FakeAuthBackend(null)) {
    TestBed.configureTestingModule({ providers: [{ provide: AUTH_BACKEND, useValue: backend }] });
    const auth = TestBed.inject(AuthService);
    const signedOut = vi.fn();
    auth.signedOut.subscribe(signedOut);
    return { auth, signedOut };
  }

  it('is unknown until the provider reports the session', async () => {
    let report!: (user: null) => void;
    const { auth } = setup({
      onChange: (callback) => (report = callback),
      signIn: vi.fn(),
      signOut: vi.fn(),
    });
    expect(auth.user()).toBeUndefined();
    const ready = auth.whenReady();
    report(null);
    expect(await ready).toBeNull();
    expect(auth.user()).toBeNull();
  });

  it('restores an existing session', async () => {
    const { auth } = setup(new FakeAuthBackend(TEST_USER));
    expect(await auth.whenReady()).toEqual(TEST_USER);
  });

  it('signs in with a trimmed email', async () => {
    const backend = new FakeAuthBackend(null);
    const { auth } = setup(backend);
    await auth.login('  ana@example.com ', 'secret');
    expect(backend.signIn).toHaveBeenCalledWith('ana@example.com', 'secret');
    expect(auth.user()).toEqual(TEST_USER);
  });

  it('rejects wrong credentials', async () => {
    const { auth } = setup();
    await expect(auth.login('ana@example.com', 'wrong')).rejects.toMatchObject({
      code: 'auth/invalid-credential',
    });
    expect(auth.user()).toBeNull();
  });

  it('signs out and notifies', async () => {
    const backend = new FakeAuthBackend(TEST_USER);
    const { auth, signedOut } = setup(backend);
    await auth.logout();
    expect(backend.signOut).toHaveBeenCalled();
    expect(auth.user()).toBeNull();
    expect(signedOut).toHaveBeenCalledTimes(1);
  });

  it('drops the session even if the provider fails to sign out', async () => {
    const backend = new FakeAuthBackend(TEST_USER);
    backend.signOut.mockRejectedValueOnce(new Error('offline'));
    const { auth, signedOut } = setup(backend);
    await expect(auth.logout()).rejects.toThrow('offline');
    expect(auth.user()).toBeNull();
    expect(signedOut).toHaveBeenCalledTimes(1);
  });

  it('notifies when the session is lost or changes user', () => {
    const backend = new FakeAuthBackend(TEST_USER);
    const { signedOut } = setup(backend);
    backend.emit({ uid: 'user-2', email: null });
    backend.emit(null);
    backend.emit(null);
    expect(signedOut).toHaveBeenCalledTimes(2);
  });

  it('does not notify when nobody was signed in', async () => {
    const { auth, signedOut } = setup();
    await auth.logout();
    expect(signedOut).not.toHaveBeenCalled();
  });
});

describe('signInErrorMessage', () => {
  it.each([
    ['auth/invalid-credential', 'Correo o contraseña incorrectos.'],
    ['auth/invalid-email', 'Correo o contraseña incorrectos.'],
    ['auth/too-many-requests', 'Demasiados intentos. Esperá un momento y probá de nuevo.'],
    ['auth/network-request-failed', 'No hay conexión. Revisá tu red e intentá de nuevo.'],
    ['auth/other', 'No se pudo iniciar sesión. Intentá de nuevo.'],
  ])('explains %s', (code, message) => {
    expect(signInErrorMessage({ code })).toBe(message);
  });

  it.each([null, undefined, new Error('x')])('has a generic message for %j', (error) => {
    expect(signInErrorMessage(error)).toBe('No se pudo iniciar sesión. Intentá de nuevo.');
  });
});
