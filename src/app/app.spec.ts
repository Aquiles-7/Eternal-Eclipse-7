import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from './app';
import { AUTH_BACKEND, AuthBackend, AuthService } from './services/auth.service';
import { SeriesService } from './services/series.service';
import { FakeAuthBackend, provideFakeSession } from './testing/fakes';
import { makeSeriesData } from './testing/series-data';

describe('App', () => {
  function setup(backend: AuthBackend = new FakeAuthBackend()) {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        provideFakeSession(makeSeriesData([{ number: 1, episodes: [1] }])),
        { provide: AUTH_BACKEND, useValue: backend },
      ],
    });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    return { fixture, host: fixture.nativeElement as HTMLElement };
  }

  it('renders the router outlet', () => {
    const { host } = setup();
    expect(host.querySelector('router-outlet')).not.toBeNull();
    expect(host.querySelector('[role="status"]')).toBeNull();
  });

  it('shows "Cargando…" until the session is known', () => {
    let report!: (user: null) => void;
    const { fixture, host } = setup({
      onChange: (callback) => (report = callback),
      signIn: vi.fn(),
      signOut: vi.fn(),
    });
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Cargando…');
    report(null);
    fixture.detectChanges();
    expect(host.querySelector('[role="status"]')).toBeNull();
  });

  it('shows "Cargando…" while the content loads', async () => {
    const { fixture, host } = setup();
    const loading = TestBed.inject(SeriesService).load();
    fixture.detectChanges();
    expect(host.querySelector('[role="status"]')).not.toBeNull();
    await loading;
    fixture.detectChanges();
    expect(host.querySelector('[role="status"]')).toBeNull();
  });

  it('goes to the login page and forgets the content on sign-out', async () => {
    setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const series = TestBed.inject(SeriesService);
    await series.load();
    await TestBed.inject(AuthService).logout();
    expect(navigate).toHaveBeenCalledWith('/login');
    expect(series.seriesList()).toEqual([]);
  });

  it('goes to the login page when the session is lost', () => {
    const backend = new FakeAuthBackend();
    setup(backend);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    backend.emit(null);
    expect(navigate).toHaveBeenCalledWith('/login');
  });
});
