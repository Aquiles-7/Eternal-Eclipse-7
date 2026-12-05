import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { safeRedirect } from './auth.guards';
import { LOAD_ERROR_TITLE, routes } from './app.routes';
import { SeriesData } from './models/series.model';
import { AuthService } from './services/auth.service';
import { ContentError } from './services/content-error';
import { SERIES_SOURCE, SeriesService } from './services/series.service';
import { FakeAuthBackend, provideFakeSession } from './testing/fakes';
import { makeSeriesData } from './testing/series-data';

const data = makeSeriesData(
  [
    {
      number: 1,
      episodes: [
        2,
        { number: 1, driveLink: 'https://drive.google.com/file/d/abc123/view', title: 'Piloto' },
      ],
    },
    { number: 2, title: 'El regreso', episodes: [1] },
  ],
  { title: 'Mi Serie', subtitle: 'Web serie animada' },
);

let harness: RouterTestingHarness;

function configure(
  content: SeriesData | (() => Promise<unknown>) = data,
  backend = new FakeAuthBackend(),
): FakeAuthBackend {
  TestBed.configureTestingModule({
    providers: [
      provideRouter(routes, withComponentInputBinding()),
      provideFakeSession(content, backend),
    ],
  });
  return backend;
}

async function navigate(url: string): Promise<HTMLElement> {
  harness ??= await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  harness.detectChanges();
  return harness.routeNativeElement as HTMLElement;
}

/** The whole rendered tree, shell included (`routeNativeElement` is only the leaf page). */
function screen(): HTMLElement {
  harness.detectChanges();
  return harness.fixture.nativeElement as HTMLElement;
}

function currentUrl(): string {
  return TestBed.inject(Router).url;
}

function hrefs(page: HTMLElement, selector: string): (string | null)[] {
  return [...page.querySelectorAll(selector)].map((a) => a.getAttribute('href'));
}

function backLink(page: HTMLElement): HTMLAnchorElement | undefined {
  return [...page.querySelectorAll('a')].find((a) => a.textContent?.trim() === 'Volver');
}

function button(root: HTMLElement, text: string): HTMLButtonElement | undefined {
  return [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
}

function tabTitle(): string {
  return TestBed.inject(Title).getTitle();
}

describe('routes', () => {
  beforeEach(() => {
    harness = undefined as unknown as RouterTestingHarness;
  });

  describe('signed in', () => {
    beforeEach(() => configure());

    it.each(['/', '/seasons/1', '/seasons/1/episodes/1', '/unknown'])(
      'never opens links in a new tab on %s',
      async (url) => {
        const page = await navigate(url);
        expect(page.querySelectorAll('a').length).toBeGreaterThan(0);
        expect(page.querySelectorAll('a[target]')).toHaveLength(0);
      },
    );

    it.each(['/', '/seasons/1', '/seasons/1/episodes/1', '/unknown'])(
      'shows the sign-out button on %s',
      async (url) => {
        await navigate(url);
        expect(button(screen(), 'Cerrar sesión')).toBeDefined();
      },
    );

    it('loads the content once across pages', async () => {
      await navigate('/');
      await navigate('/seasons/1');
      await navigate('/seasons/1/episodes/1');
      expect(TestBed.inject(SERIES_SOURCE).load).toHaveBeenCalledTimes(1);
    });

    it('sends the login page to home', async () => {
      await navigate('/login');
      expect(currentUrl()).toBe('/');
    });

    describe('home', () => {
      it('shows the series title from series.title', async () => {
        const page = await navigate('/');
        expect(page.querySelector('h1')?.textContent).toContain('Mi Serie');
        expect(tabTitle()).toBe('Mi Serie');
      });

      it('features the latest episode with a "Ver" button', async () => {
        const page = await navigate('/');
        const watch = [...page.querySelectorAll('a')].find((a) => a.textContent?.trim() === 'Ver');
        expect(watch?.getAttribute('href')).toBe('/seasons/2/episodes/1');
        expect(watch?.getAttribute('aria-label')).toBe('Ver Mi Serie - S02E01');
        expect(page.textContent).toContain('Web serie animada');
        expect(page.textContent).toContain('S02E01');
      });

      it('shows every season in the carousel', async () => {
        const page = await navigate('/');
        expect(hrefs(page, '[aria-roledescription="carrusel"] li a')).toEqual([
          '/seasons/1',
          '/seasons/2',
        ]);
      });
    });

    describe('season', () => {
      it('shows the season name and its episodes, sorted', async () => {
        const page = await navigate('/seasons/1');
        expect(page.querySelector('h1')?.textContent).toContain('Temporada 1');
        expect(hrefs(page, 'a[href^="/seasons/1/episodes/"]')).toEqual([
          '/seasons/1/episodes/1',
          '/seasons/1/episodes/2',
        ]);
        expect(tabTitle()).toBe('Temporada 1 · Mi Serie');
      });

      it('shows the number and title, or code, on each episode card', async () => {
        const page = await navigate('/seasons/1');
        const cards = [...page.querySelectorAll('a[href^="/seasons/1/episodes/"]')].map((a) =>
          a.textContent?.replace(/\s+/g, ' ').trim(),
        );
        expect(cards).toEqual([
          expect.stringMatching(/Episodio 1.*Piloto/),
          expect.stringMatching(/Episodio 2.*S01E02/),
        ]);
        expect(page.querySelectorAll('app-episode-card [data-fallback]')).toHaveLength(2);
      });

      it('uses the season title when it has one', async () => {
        const page = await navigate('/seasons/2');
        expect(page.querySelector('h1')?.textContent).toContain('El regreso');
        expect(tabTitle()).toBe('El regreso · Mi Serie');
      });

      it('links back to home', async () => {
        const page = await navigate('/seasons/2');
        expect(backLink(page)?.getAttribute('href')).toBe('/');
      });

      it.each(['/seasons/9', '/seasons/x', '/seasons/-1'])(
        'shows the not-found page for %s',
        async (url) => {
          const page = await navigate(url);
          expect(page.textContent).toContain('Página no encontrada');
          expect(tabTitle()).toBe('Página no encontrada · Mi Serie');
        },
      );
    });

    describe('episode', () => {
      it('shows the episode name and a link back to its season', async () => {
        const page = await navigate('/seasons/2/episodes/1');
        expect(page.querySelector('h1')?.textContent).toContain('Mi Serie - S02E01');
        expect(backLink(page)?.getAttribute('href')).toBe('/seasons/2');
        expect(page.textContent).toContain('Episodio no disponible');
        expect(tabTitle()).toBe('Mi Serie - S02E01');
      });

      it('shows the episode title and plays its video', async () => {
        const page = await navigate('/seasons/1/episodes/1');
        expect(page.textContent).toContain('Piloto');
        expect(page.querySelector('iframe')?.getAttribute('src')).toBe(
          'https://drive.google.com/file/d/abc123/preview',
        );
      });

      it.each(['/seasons/3/episodes/1', '/seasons/1/episodes/9', '/seasons/x/episodes/1'])(
        'shows the not-found page for %s',
        async (url) => {
          const page = await navigate(url);
          expect(page.textContent).toContain('Página no encontrada');
          expect(backLink(page)?.getAttribute('href')).toBe('/');
          expect(tabTitle()).toBe('Página no encontrada · Mi Serie');
        },
      );
    });

    it('shows the not-found page for unknown routes', async () => {
      const page = await navigate('/unknown/path');
      expect(page.textContent).toContain('Página no encontrada');
      expect(tabTitle()).toBe('Página no encontrada · Mi Serie');
    });

    it('signs out, clears the content and goes to the login page', async () => {
      await navigate('/seasons/1');
      button(screen(), 'Cerrar sesión')?.click();
      await vi.waitFor(() => expect(TestBed.inject(AuthService).user()).toBeNull());
      expect(TestBed.inject(SeriesService).seasons()).toEqual([]);
      // The root App redirects on sign-out (see app.spec.ts); the guard blocks the shell too.
      await navigate('/seasons/1/episodes/1');
      expect(currentUrl()).toBe('/login?redirect=%2Fseasons%2F1%2Fepisodes%2F1');
    });
  });

  it('says when there are no episodes yet', async () => {
    configure(makeSeriesData([], { title: 'Mi Serie' }));
    const page = await navigate('/');
    expect(page.querySelector('h1')?.textContent).toContain('Mi Serie');
    expect(page.textContent).toContain('Todavía no hay episodios.');
    expect(page.querySelector('[aria-roledescription="carrusel"]')).toBeNull();
  });

  describe('signed out', () => {
    beforeEach(() => configure(data, new FakeAuthBackend(null)));

    it.each([
      ['/', '/login'],
      ['/seasons/1', '/login?redirect=%2Fseasons%2F1'],
      ['/seasons/1/episodes/1', '/login?redirect=%2Fseasons%2F1%2Fepisodes%2F1'],
      ['/unknown', '/login?redirect=%2Funknown'],
    ])('sends %s to the login page', async (url, login) => {
      await navigate(url);
      expect(currentUrl()).toBe(login);
      expect(tabTitle()).toBe('Iniciar sesión');
    });

    it('never reads the content', async () => {
      const page = await navigate('/seasons/1');
      expect(TestBed.inject(SERIES_SOURCE).load).not.toHaveBeenCalled();
      expect(page.textContent).not.toContain('Mi Serie');
    });

    it('shows a login form without sign-up', async () => {
      const page = await navigate('/login');
      expect(page.querySelector('input[type="email"]')).not.toBeNull();
      expect(page.querySelector('input[type="password"]')).not.toBeNull();
      expect(button(page, 'Ingresar')?.type).toBe('submit');
      expect(page.textContent).not.toMatch(/registr|crear cuenta/i);
    });
  });

  describe('when the content fails to load', () => {
    it('shows the error with a retry button and recovers', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      let attempts = 0;
      configure(async () =>
        ++attempts === 1 ? Promise.reject(new Error('offline')) : JSON.stringify(data),
      );
      await navigate('/seasons/2');
      const root = screen();
      expect(root.querySelector('[role="alert"]')?.textContent).toContain(
        'No se pudo cargar el contenido',
      );
      expect(root.querySelector('app-season')).toBeNull();
      expect(tabTitle()).toBe(LOAD_ERROR_TITLE);
      expect(button(root, 'Cerrar sesión')).toBeDefined();

      button(root, 'Reintentar')?.click();
      await vi.waitFor(() => expect(tabTitle()).toBe('El regreso · Mi Serie'));
      expect(screen().querySelector('app-season h1')?.textContent).toContain('El regreso');
      expect(screen().querySelector('[role="alert"]')).toBeNull();
    });

    it('explains when the account has no access', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      configure(() => Promise.reject(new ContentError('denied', 'x')));
      await navigate('/');
      expect(screen().textContent).toContain('Tu cuenta no tiene acceso al contenido.');
    });
  });
});

describe('safeRedirect', () => {
  it.each(['/', '/seasons/1', '/seasons/1/episodes/2?x=1'])('keeps %s', (url) => {
    expect(safeRedirect(url)).toBe(url);
  });

  it.each([
    undefined,
    null,
    '',
    'seasons/1',
    '//evil.com',
    '/\\evil.com',
    'https://evil.com',
    '/login',
  ])('falls back to home for %j', (url) => {
    expect(safeRedirect(url)).toBe('/');
  });
});
