import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { FakeAuthBackend, provideFakeSession } from '../../testing/fakes';
import { makeSeriesData } from '../../testing/series-data';
import { LoginPage } from './login';

describe('LoginPage', () => {
  let fixture: ComponentFixture<LoginPage>;
  let backend: FakeAuthBackend;
  let navigate: ReturnType<typeof vi.fn>;

  function render(redirect?: string): HTMLElement {
    backend = new FakeAuthBackend(null);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideFakeSession(makeSeriesData([]), backend)],
    });
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture = TestBed.createComponent(LoginPage);
    if (redirect !== undefined) {
      fixture.componentRef.setInput('redirect', redirect);
    }
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function type(host: HTMLElement, selector: string, value: string): void {
    const input = host.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  async function submit(host: HTMLElement, email: string, password: string): Promise<void> {
    type(host, 'input[type="email"]', email);
    type(host, 'input[type="password"]', password);
    host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    // The fake provider settles in microtasks: one macrotask later the submit is done.
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  const alert = (host: HTMLElement) => host.querySelector('[role="alert"]')?.textContent?.trim();

  it('signs in and opens home', async () => {
    const host = render();
    await submit(host, 'ana@example.com', 'secret');
    expect(backend.signIn).toHaveBeenCalledWith('ana@example.com', 'secret');
    expect(navigate).toHaveBeenCalledWith('/');
    expect(host.querySelector<HTMLInputElement>('input[type="password"]')?.value).toBe('');
  });

  it('opens the requested page after signing in', async () => {
    const host = render('/seasons/2');
    await submit(host, 'ana@example.com', 'secret');
    expect(navigate).toHaveBeenCalledWith('/seasons/2');
  });

  it('ignores redirects to other sites', async () => {
    const host = render('//evil.com');
    await submit(host, 'ana@example.com', 'secret');
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('shows an error for wrong credentials', async () => {
    const host = render();
    await submit(host, 'ana@example.com', 'wrong');
    expect(alert(host)).toBe('Correo o contraseña incorrectos.');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('asks for both fields before calling the provider', async () => {
    const host = render();
    await submit(host, '  ', 'secret');
    expect(alert(host)).toBe('Completá el correo y la contraseña.');
    expect(backend.signIn).not.toHaveBeenCalled();
  });

  it('disables the form while signing in', () => {
    const host = render();
    backend.signIn.mockReturnValueOnce(new Promise(() => undefined));
    type(host, 'input[type="email"]', 'ana@example.com');
    type(host, 'input[type="password"]', 'secret');
    host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();
    expect(host.querySelector('button')?.disabled).toBe(true);
    expect(host.querySelector('button')?.textContent?.trim()).toBe('Ingresando…');
  });
});
