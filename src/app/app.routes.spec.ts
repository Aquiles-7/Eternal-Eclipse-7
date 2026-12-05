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
import { makeContent, makeSeriesData } from './testing/series-data';

const data = makeContent(
  [
    {
      id: 'mi-serie',
      title: 'Mi Serie',
      subtitle: 'Web serie animada',
      synopsis: 'Una serie de prueba.',
      backdrop: 'images/series/fondo.webp',
      seasons: [
        {
          number: 1,
          episodes: [
            2,
            {
              number: 1,
              driveLink: 'https://drive.google.com/file/d/abc123/view',
              title: 'Piloto',
            },
          ],
        },
        { number: 2, title: 'El regreso', episodes: [1] },
      ],
    },
    {
      id: 'otra',
      title: 'Otra Serie',
      image: 'images/series/otra.webp',
      seasons: [{ number: 1, episodes: [1] }],
    },
  ],
  'Mi Sitio',
);

const SERIES = '/series/mi-serie';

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

function link(page: HTMLElement, text: string): HTMLAnchorElement | undefined {
  return [...page.querySelectorAll('a')].find((a) => a.textContent?.trim() === text);
}

function backLink(page: HTMLElement): HTMLAnchorElement | undefined {
  return link(page, 'Volver');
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

    const pages = [
      '/',
      SERIES,
      `${SERIES}/seasons/1`,
      `${SERIES}/seasons/1/episodes/1`,
      '/unknown',
    ];

    it.each(pages)('never opens links in a new tab on %s', async (url) => {
      const page = await navigate(url);
      expect(page.querySelectorAll('a').length).toBeGreaterThan(0);
      expect(page.querySelectorAll('a[target]')).toHaveLength(0);
    });

    it.each(pages)('shows the logo and the sign-out button on %s', async (url) => {
      await navigate(url);
      const logo = screen().querySelector('header a');
      expect(logo?.textContent?.trim()).toBe('Mi Sitio');
      expect(logo?.getAttribute('href')).toBe('/');
      expect(button(screen(), 'Cerrar sesión')).toBeDefined();
    });

    it('loads the content once across pages', async () => {
      await navigate('/');
      await navigate(SERIES);
      await navigate(`${SERIES}/seasons/1`);
      await navigate(`${SERIES}/seasons/1/episodes/1`);
      expect(TestBed.inject(SERIES_SOURCE).load).toHaveBeenCalledTimes(1);
    });

    it('sends the login page to home', async () => {
      await navigate('/login');
      expect(currentUrl()).toBe('/');
    });

    describe('home', () => {
      const hero = (page: HTMLElement) => page.querySelector('section[aria-label="Destacado"]');
      const dots = (page: HTMLElement) => [
        ...page.querySelectorAll<HTMLButtonElement>('[aria-label="Series destacadas"] button'),
      ];

      it('uses the site title for the tab and the page heading', async () => {
        const page = await navigate('/');
        expect(tabTitle()).toBe('Mi Sitio');
        expect(page.querySelector('h1')?.textContent?.trim()).toBe('Mi Sitio');
      });

      it('features the first series with "Ver ahora" to its first episode', async () => {
        const page = await navigate('/');
        expect(hero(page)?.querySelector('h2')?.textContent).toContain('Mi Serie');
        expect(hero(page)?.textContent).toContain('Una serie de prueba.');
        expect(hero(page)?.querySelector('img')?.getAttribute('src')).toBe(
          'images/series/fondo.webp',
        );
        const watch = link(page, 'Ver ahora');
        expect(watch?.getAttribute('href')).toBe(`${SERIES}/seasons/1/episodes/1`);
        expect(watch?.getAttribute('aria-label')).toBe('Ver ahora: Mi Serie - S01E01');
      });

      it('switches the featured series with the dots', async () => {
        const page = await navigate('/');
        expect(dots(page).map((b) => b.getAttribute('aria-label'))).toEqual([
          'Mostrar Mi Serie',
          'Mostrar Otra Serie',
        ]);
        expect(dots(page).map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false']);

        dots(page)[1].click();
        harness.detectChanges();
        expect(hero(page)?.querySelector('h2')?.textContent).toContain('Otra Serie');
        // Without a backdrop, the hero uses the series image.
        expect(hero(page)?.querySelector('img')?.getAttribute('src')).toBe(
          'images/series/otra.webp',
        );
        expect(link(page, 'Ver ahora')?.getAttribute('href')).toBe(
          '/series/otra/seasons/1/episodes/1',
        );
        expect(dots(page).map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
      });

      it('has no dots with a single series', async () => {
        TestBed.resetTestingModule();
        configure(makeContent([{ seasons: [{ number: 1, episodes: [1] }] }]));
        const page = await navigate('/');
        expect(dots(page)).toHaveLength(0);
        expect(link(page, 'Ver ahora')).toBeDefined();
      });

      it('lists every series in the "Series" row', async () => {
        const page = await navigate('/');
        expect(page.querySelector('app-scroll-row ul')?.getAttribute('aria-label')).toBe('Series');
        expect(hrefs(page, 'app-series-card a')).toEqual(['/series/mi-serie', '/series/otra']);
        const card = page.querySelector('app-series-card a');
        expect(card?.getAttribute('aria-label')).toBe('Mi Serie, 2 temporadas · 3 episodios');
        // Without an image, the card uses the backdrop.
        expect(card?.querySelector('img')?.getAttribute('src')).toBe('images/series/fondo.webp');
      });

      it('falls back to the first series title without a root title', async () => {
        TestBed.resetTestingModule();
        configure({ series: data.series });
        await navigate('/');
        expect(tabTitle()).toBe('Mi Serie');
        expect(screen().querySelector('header a')?.textContent?.trim()).toBe('Mi Serie');
      });

      it('marks "Inicio" as the current page only on home', async () => {
        await navigate('/');
        const inicio = () => screen().querySelector('nav[aria-label="Principal"] a');
        expect(inicio()?.textContent?.trim()).toBe('Inicio');
        expect(inicio()?.getAttribute('aria-current')).toBe('page');
        await navigate(SERIES);
        expect(inicio()?.getAttribute('aria-current')).toBeNull();
      });
    });

    describe('series', () => {
      const seasonLinks = (page: HTMLElement) => [
        ...page.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Temporadas"] a'),
      ];
      const currentSeason = (page: HTMLElement) =>
        page
          .querySelector('nav[aria-label="Temporadas"] a[aria-current="true"]')
          ?.textContent?.trim();

      it('shows the series over its backdrop', async () => {
        const page = await navigate(SERIES);
        expect(page.querySelector('h1')?.textContent).toContain('Mi Serie');
        expect(page.textContent).toContain('Una serie de prueba.');
        expect(page.querySelector('img')?.getAttribute('src')).toBe('images/series/fondo.webp');
        expect(tabTitle()).toBe('Mi Serie');
      });

      it('has a "Ver primer episodio" button to the first episode of the series', async () => {
        const page = await navigate(SERIES);
        const first = link(page, 'Ver primer episodio');
        expect(first?.getAttribute('href')).toBe(`${SERIES}/seasons/1/episodes/1`);
        expect(first?.getAttribute('aria-label')).toBe('Ver primer episodio: Mi Serie - S01E01');
        expect(page.textContent).not.toContain('Último episodio');
      });

      it('lists the seasons newest first, with the newest selected', async () => {
        const page = await navigate(SERIES);
        expect(seasonLinks(page).map((a) => a.getAttribute('href'))).toEqual([
          `${SERIES}/seasons/2`,
          `${SERIES}/seasons/1`,
        ]);
        expect(currentSeason(page)).toBe('El regreso');
        expect(hrefs(page, 'app-episode-thumb a')).toEqual([`${SERIES}/seasons/2/episodes/1`]);
      });

      it('shows the episodes of the season in the URL, sorted and labelled "EP n"', async () => {
        const page = await navigate(`${SERIES}/seasons/1`);
        expect(currentSeason(page)).toBe('Temporada 1');
        expect(page.querySelector('#episodes-title')?.textContent).toContain('2 episodios');
        const thumbs = [...page.querySelectorAll('app-episode-thumb a')];
        expect(thumbs.map((a) => a.getAttribute('href'))).toEqual([
          `${SERIES}/seasons/1/episodes/1`,
          `${SERIES}/seasons/1/episodes/2`,
        ]);
        expect(thumbs.map((a) => a.getAttribute('aria-label'))).toEqual([
          'Mi Serie - S01E01: Piloto',
          'Mi Serie - S01E02',
        ]);
        // The text also holds the fallback's (hidden) big number.
        expect(thumbs.map((a) => a.textContent?.replace(/\s+/g, ' '))).toEqual([
          expect.stringMatching(/EP 1.*Piloto/),
          expect.stringMatching(/EP 2 ?$/),
        ]);
        expect(page.querySelectorAll('app-episode-thumb [data-play]')).toHaveLength(2);
        expect(page.querySelectorAll('app-episode-thumb [data-fallback]')).toHaveLength(2);
        expect(tabTitle()).toBe('Temporada 1 · Mi Serie');
      });

      it('switches seasons on the same page, keeping the scroll position', async () => {
        await navigate(SERIES);
        const before = harness.routeDebugElement?.componentInstance;
        const page = await navigate(`${SERIES}/seasons/1`);
        expect(harness.routeDebugElement?.componentInstance).toBe(before);
        const other = seasonLinks(page)[0];
        expect(other.getAttribute('scroll')).toBe('manual');
        other.click();
        await vi.waitFor(() => expect(currentUrl()).toBe(`${SERIES}/seasons/2`));
        expect(tabTitle()).toBe('El regreso · Mi Serie');
      });

      it.each([
        '/series/nada',
        '/series/MI-SERIE',
        '/series',
        `${SERIES}/seasons/9`,
        `${SERIES}/seasons/x`,
        `${SERIES}/seasons/-1`,
        `${SERIES}/temporadas/1`,
        '/series/otra/seasons/2',
        '/series/nada/seasons/1',
        '/seasons/1',
      ])('shows the not-found page for %s', async (url) => {
        const page = await navigate(url);
        expect(page.textContent).toContain('Página no encontrada');
        expect(tabTitle()).toBe('Página no encontrada · Mi Sitio');
      });
    });

    describe('episode', () => {
      it('shows the episode name and a link back to its season', async () => {
        const page = await navigate(`${SERIES}/seasons/2/episodes/1`);
        expect(page.querySelector('h1')?.textContent).toContain('Mi Serie - S02E01');
        expect(backLink(page)?.getAttribute('href')).toBe(`${SERIES}/seasons/2`);
        expect(page.textContent).toContain('Episodio no disponible');
        expect(tabTitle()).toBe('Mi Serie - S02E01');
      });

      it('shows the episode title and plays its video', async () => {
        const page = await navigate(`${SERIES}/seasons/1/episodes/1`);
        expect(page.textContent).toContain('Piloto');
        expect(page.querySelector('iframe')?.getAttribute('src')).toBe(
          'https://drive.google.com/file/d/abc123/preview',
        );
      });

      it('names the episode after its own series', async () => {
        await navigate('/series/otra/seasons/1/episodes/1');
        expect(tabTitle()).toBe('Otra Serie - S01E01');
      });

      it.each([
        `${SERIES}/seasons/3/episodes/1`,
        `${SERIES}/seasons/1/episodes/9`,
        `${SERIES}/seasons/x/episodes/1`,
        '/series/otra/seasons/1/episodes/2',
      ])('shows the not-found page for %s', async (url) => {
        const page = await navigate(url);
        expect(page.textContent).toContain('Página no encontrada');
        expect(backLink(page)?.getAttribute('href')).toBe('/');
        expect(tabTitle()).toBe('Página no encontrada · Mi Sitio');
      });
    });

    it('shows the not-found page for unknown routes', async () => {
      const page = await navigate('/unknown/path');
      expect(page.textContent).toContain('Página no encontrada');
      expect(tabTitle()).toBe('Página no encontrada · Mi Sitio');
    });

    it('signs out, clears the content and goes to the login page', async () => {
      await navigate(`${SERIES}/seasons/1`);
      button(screen(), 'Cerrar sesión')?.click();
      await vi.waitFor(() => expect(TestBed.inject(AuthService).user()).toBeNull());
      expect(TestBed.inject(SeriesService).seriesList()).toEqual([]);
      // The root App redirects on sign-out (see app.spec.ts); the guard blocks the shell too.
      await navigate(`${SERIES}/seasons/1/episodes/1`);
      expect(currentUrl()).toBe(
        '/login?redirect=%2Fseries%2Fmi-serie%2Fseasons%2F1%2Fepisodes%2F1',
      );
    });
  });

  it('says when there are no episodes yet', async () => {
    configure(makeSeriesData([], { title: 'Mi Serie' }));
    const page = await navigate('/');
    expect(page.querySelector('h1')?.textContent).toContain('Mi Serie');
    expect(page.textContent).toContain('Todavía no hay episodios.');
    expect(page.querySelector('app-series-card')).toBeNull();
  });

  describe('signed out', () => {
    beforeEach(() => configure(data, new FakeAuthBackend(null)));

    it.each([
      ['/', '/login'],
      [SERIES, '/login?redirect=%2Fseries%2Fmi-serie'],
      [`${SERIES}/seasons/1`, '/login?redirect=%2Fseries%2Fmi-serie%2Fseasons%2F1'],
      ['/unknown', '/login?redirect=%2Funknown'],
    ])('sends %s to the login page', async (url, login) => {
      await navigate(url);
      expect(currentUrl()).toBe(login);
      expect(tabTitle()).toBe('Iniciar sesión');
    });

    it('never reads the content', async () => {
      const page = await navigate(`${SERIES}/seasons/1`);
      expect(TestBed.inject(SERIES_SOURCE).load).not.toHaveBeenCalled();
      expect(page.textContent).not.toContain('Mi Serie');
      expect(screen().textContent).not.toContain('Mi Sitio');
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
      await navigate(`${SERIES}/seasons/2`);
      const root = screen();
      expect(root.querySelector('[role="alert"]')?.textContent).toContain(
        'No se pudo cargar el contenido',
      );
      expect(root.querySelector('app-series')).toBeNull();
      // No logo without content.
      expect(root.querySelector('header')?.textContent).not.toContain('Mi Sitio');
      expect(tabTitle()).toBe(LOAD_ERROR_TITLE);
      expect(button(root, 'Cerrar sesión')).toBeDefined();

      button(root, 'Reintentar')?.click();
      await vi.waitFor(() => expect(tabTitle()).toBe('El regreso · Mi Serie'));
      expect(screen().querySelector('app-series [aria-current="true"]')?.textContent).toContain(
        'El regreso',
      );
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
  it.each(['/', '/series/mi-serie', '/series/mi-serie/seasons/1/episodes/2?x=1'])(
    'keeps %s',
    (url) => {
      expect(safeRedirect(url)).toBe(url);
    },
  );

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
