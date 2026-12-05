import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routerFeatures } from './app.config';
import { safeRedirect } from './auth.guards';
import { LOAD_ERROR_TITLE, routes } from './app.routes';
import { SeriesData } from './models/series.model';
import { AuthService } from './services/auth.service';
import { ContentError } from './services/content-error';
import { SERIES_SOURCE, SeriesService } from './services/series.service';
import {
  FakeAuthBackend,
  FakeContent,
  fakeFirestoreSource,
  provideFakeSession,
  toFirestore,
} from './testing/fakes';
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
            { number: 2, driveLink: 'https://drive.google.com/file/d/def456/view' },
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

function configure(content: FakeContent = data, backend = new FakeAuthBackend()): FakeAuthBackend {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, ...routerFeatures), provideFakeSession(content, backend)],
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

/** "Anterior" or "Siguiente" on the episode page. */
function nav(page: HTMLElement, which: 'previous' | 'next'): HTMLAnchorElement {
  return page.querySelector<HTMLAnchorElement>(`a[data-nav="${which}"]`)!;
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

  // The same pages must work whether the content comes from the old `content/series` document
  // or from the new `series` collection.
  describe.each([
    ['content/series', (): FakeContent => data],
    ['the series collection', (): FakeContent => fakeFirestoreSource(toFirestore(data))],
  ])('signed in, reading %s', (_source, content) => {
    beforeEach(() => configure(content()));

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
      const source = TestBed.inject(SERIES_SOURCE);
      expect(source.loadCatalog).toHaveBeenCalledTimes(1);
      expect(vi.mocked(source.loadLegacy).mock.calls.length).toBeLessThanOrEqual(1);
      expect(vi.mocked(source.loadSeasons).mock.calls.length).toBeLessThanOrEqual(1);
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
      const arrows = (page: HTMLElement) => [
        ...page.querySelectorAll<HTMLButtonElement>(
          'button[aria-label^="Serie anterior"], button[aria-label^="Serie siguiente"]',
        ),
      ];
      const featuredTitle = (page: HTMLElement) =>
        hero(page)?.querySelector('h2')?.textContent?.trim();

      /** Presses a key on the "Ver ahora" button, inside the hero. */
      function press(page: HTMLElement, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
        const event = new KeyboardEvent('keydown', {
          key,
          bubbles: true,
          cancelable: true,
          ...init,
        });
        link(page, 'Ver ahora')?.dispatchEvent(event);
        harness.detectChanges();
        return event;
      }

      /** jsdom has no PointerEvent: a plain event with the fields the hero reads. */
      function pointer(
        page: HTMLElement,
        type: string,
        x: number,
        y: number,
        pointerType = 'touch',
      ) {
        const event = Object.assign(new Event(type, { bubbles: true }), {
          clientX: x,
          clientY: y,
          pointerType,
        });
        hero(page)?.querySelector('h2')?.dispatchEvent(event);
      }

      function swipe(page: HTMLElement, dx: number, dy: number, pointerType = 'touch'): void {
        pointer(page, 'pointerdown', 200, 300, pointerType);
        pointer(page, 'pointerup', 200 + dx, 300 + dy, pointerType);
        harness.detectChanges();
      }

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
        // With the series collection, its seasons load in the background.
        await vi.waitFor(() =>
          expect(link(screen(), 'Ver ahora')?.getAttribute('href')).toBe(
            '/series/otra/seasons/1/episodes/1',
          ),
        );
        expect(dots(page).map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
      });

      it('has no dots, arrows or carousel with a single series', async () => {
        TestBed.resetTestingModule();
        configure(makeContent([{ seasons: [{ number: 1, episodes: [1] }] }]));
        const page = await navigate('/');
        expect(dots(page)).toHaveLength(0);
        expect(arrows(page)).toHaveLength(0);
        expect(hero(page)?.hasAttribute('aria-roledescription')).toBe(false);
        // Keys and swipes do nothing either.
        press(page, 'ArrowRight');
        swipe(page, -120, 0);
        expect(featuredTitle(page)).toBe('Serie');
        expect(link(page, 'Ver ahora')).toBeDefined();
      });

      describe('hero arrows, keys and swipe', () => {
        const pressed = (page: HTMLElement) =>
          dots(page).map((b) => b.getAttribute('aria-pressed'));

        beforeEach(() => {
          TestBed.resetTestingModule();
          configure(
            makeContent([
              { id: 'a', title: 'Serie A', seasons: [{ number: 1, episodes: [1] }] },
              { id: 'b', title: 'Serie B', seasons: [{ number: 1, episodes: [1] }] },
              { id: 'c', title: 'Serie C', seasons: [{ number: 1, episodes: [1] }] },
            ]),
          );
        });

        it('has previous and next buttons named after their target series', async () => {
          const page = await navigate('/');
          expect(hero(page)?.getAttribute('aria-roledescription')).toBe('carrusel');
          expect(arrows(page).map((b) => b.getAttribute('aria-label'))).toEqual([
            'Serie anterior: Serie C',
            'Serie siguiente: Serie B',
          ]);
          expect(arrows(page).every((b) => b.type === 'button')).toBe(true);
        });

        it('wraps around in both directions and keeps the dots in sync', async () => {
          const page = await navigate('/');
          const [previous, next] = arrows(page);
          previous.click();
          harness.detectChanges();
          expect(featuredTitle(page)).toBe('Serie C');
          expect(pressed(page)).toEqual(['false', 'false', 'true']);
          expect(link(page, 'Ver ahora')?.getAttribute('href')).toBe(
            '/series/c/seasons/1/episodes/1',
          );

          next.click();
          harness.detectChanges();
          expect(featuredTitle(page)).toBe('Serie A');
          next.click();
          next.click();
          harness.detectChanges();
          expect(featuredTitle(page)).toBe('Serie C');
          expect(arrows(page)[1].getAttribute('aria-label')).toBe('Serie siguiente: Serie A');
        });

        it('responds to the left and right arrow keys', async () => {
          const page = await navigate('/');
          expect(press(page, 'ArrowRight').defaultPrevented).toBe(true);
          expect(featuredTitle(page)).toBe('Serie B');
          press(page, 'ArrowLeft');
          press(page, 'ArrowLeft');
          expect(featuredTitle(page)).toBe('Serie C');
          // Other keys and modified arrows are left to the browser.
          expect(press(page, 'Enter').defaultPrevented).toBe(false);
          expect(press(page, 'ArrowRight', { altKey: true }).defaultPrevented).toBe(false);
          expect(featuredTitle(page)).toBe('Serie C');
        });

        it('changes series with a horizontal touch swipe', async () => {
          const page = await navigate('/');
          swipe(page, -120, 10);
          expect(featuredTitle(page)).toBe('Serie B');
          swipe(page, 120, -10);
          swipe(page, 120, 0);
          expect(featuredTitle(page)).toBe('Serie C');
        });

        it.each([
          ['too short', -30, 0, 'touch'],
          ['mostly vertical', -80, 120, 'touch'],
          ['made with a mouse', -200, 0, 'mouse'],
        ])('ignores a swipe %s', async (_, dx, dy, pointerType) => {
          const page = await navigate('/');
          swipe(page, dx, dy, pointerType);
          expect(featuredTitle(page)).toBe('Serie A');
        });

        it('ignores a gesture the browser cancelled (e.g. a scroll)', async () => {
          const page = await navigate('/');
          pointer(page, 'pointerdown', 200, 300);
          pointer(page, 'pointercancel', 200, 300);
          pointer(page, 'pointerup', 50, 300);
          harness.detectChanges();
          expect(featuredTitle(page)).toBe('Serie A');
        });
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

      it('lists the seasons in ascending order, with season 1 selected', async () => {
        const page = await navigate(SERIES);
        expect(seasonLinks(page).map((a) => a.getAttribute('href'))).toEqual([
          `${SERIES}/seasons/1`,
          `${SERIES}/seasons/2`,
        ]);
        expect(currentSeason(page)).toBe('Temporada 1');
        expect(hrefs(page, 'app-episode-thumb a')).toEqual([
          `${SERIES}/seasons/1/episodes/1`,
          `${SERIES}/seasons/1/episodes/2`,
        ]);
        expect(tabTitle()).toBe('Mi Serie');
      });

      it('sorts seasons numerically and selects the lowest one', async () => {
        TestBed.resetTestingModule();
        configure(
          makeContent([
            {
              seasons: [
                { number: 10, episodes: [1] },
                { number: 2, episodes: [1] },
                { number: 1 },
                { number: 3, episodes: [1] },
              ],
            },
          ]),
        );
        const page = await navigate('/series/serie');
        // Season 1 has no episodes, so season 2 is the lowest one shown.
        expect(seasonLinks(page).map((a) => a.textContent?.trim())).toEqual([
          'Temporada 2',
          'Temporada 3',
          'Temporada 10',
        ]);
        expect(currentSeason(page)).toBe('Temporada 2');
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
        const other = seasonLinks(page)[1];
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

      describe('previous and next', () => {
        const target = (page: HTMLElement, which: 'previous' | 'next') =>
          nav(page, which).getAttribute('aria-disabled') === 'true'
            ? null
            : nav(page, which).getAttribute('href');

        it.each([
          [1, 1, null, `${SERIES}/seasons/1/episodes/2`],
          // The last episode of a season leads to the first of the next one, and back.
          [1, 2, `${SERIES}/seasons/1/episodes/1`, `${SERIES}/seasons/2/episodes/1`],
          [2, 1, `${SERIES}/seasons/1/episodes/2`, null],
        ])('links S%iE%i to its neighbours in the series', async (season, number, prev, next) => {
          const page = await navigate(`${SERIES}/seasons/${season}/episodes/${number}`);
          expect(target(page, 'previous')).toBe(prev);
          expect(target(page, 'next')).toBe(next);
        });

        it('names the target episode and disables the button at the ends', async () => {
          const page = await navigate(`${SERIES}/seasons/1/episodes/1`);
          expect(nav(page, 'next').textContent?.trim()).toBe('Siguiente');
          expect(nav(page, 'next').getAttribute('aria-label')).toBe('Siguiente: Mi Serie - S01E02');
          const previous = nav(page, 'previous');
          expect(previous.textContent?.trim()).toBe('Anterior');
          expect(previous.hasAttribute('href')).toBe(false);
          expect(previous.getAttribute('aria-disabled')).toBe('true');
          expect(previous.getAttribute('role')).toBe('link');
          // Still focusable, so the focus is not lost when reaching an end.
          expect(previous.getAttribute('tabindex')).toBe('0');
          previous.click();
          await harness.fixture.whenStable();
          expect(currentUrl()).toBe(`${SERIES}/seasons/1/episodes/1`);
        });

        it('never leaves the series', async () => {
          const page = await navigate('/series/otra/seasons/1/episodes/1');
          expect(target(page, 'previous')).toBeNull();
          expect(target(page, 'next')).toBeNull();
        });

        it('moves on the same page, reloading the player', async () => {
          const page = await navigate(`${SERIES}/seasons/1/episodes/1`);
          const before = harness.routeDebugElement?.componentInstance;
          const firstPlayer = page.querySelector('iframe');
          const next = nav(page, 'next');
          next.focus();

          next.click();
          await vi.waitFor(() => expect(currentUrl()).toBe(`${SERIES}/seasons/1/episodes/2`));
          harness.detectChanges();
          expect(harness.routeDebugElement?.componentInstance).toBe(before);
          expect(page.querySelector('h1')?.textContent).toContain('Mi Serie - S01E02');
          expect(tabTitle()).toBe('Mi Serie - S01E02');
          // A new iframe (not a new src on the old one, which would add a history entry).
          const secondPlayer = page.querySelector('iframe');
          expect(secondPlayer).not.toBe(firstPlayer);
          expect(secondPlayer?.getAttribute('src')).toBe(
            'https://drive.google.com/file/d/def456/preview',
          );
          expect(document.activeElement).toBe(next);

          // Across the season boundary; "Volver" follows the episode's season.
          next.click();
          await vi.waitFor(() => expect(currentUrl()).toBe(`${SERIES}/seasons/2/episodes/1`));
          harness.detectChanges();
          expect(backLink(page)?.getAttribute('href')).toBe(`${SERIES}/seasons/2`);
          expect(page.textContent).toContain('Episodio no disponible');
          // The last episode keeps the focus on its (now disabled) button.
          expect(next.getAttribute('aria-disabled')).toBe('true');
          expect(document.activeElement).toBe(next);
        });
      });

      describe('episode list', () => {
        const pills = (page: HTMLElement) => [
          ...page.querySelectorAll<HTMLButtonElement>(
            '[role="group"][aria-label="Temporadas"] button',
          ),
        ];
        const pressed = (page: HTMLElement) =>
          pills(page).map((b) => b.getAttribute('aria-pressed'));
        const list = (page: HTMLElement) => page.querySelector('section[aria-labelledby]');
        const cards = (page: HTMLElement) => [
          ...page.querySelectorAll<HTMLAnchorElement>('section app-episode-thumb a'),
        ];
        const more = (page: HTMLElement) => button(page, 'Más episodios');

        it('lists the episodes of the current season, highlighting the one playing', async () => {
          const page = await navigate(`${SERIES}/seasons/1/episodes/2`);
          expect(list(page)?.querySelector('h2')?.textContent).toMatch(/Episodios\s+2 episodios/);
          // Seasons in ascending order, the current one selected.
          expect(pills(page).map((b) => b.textContent?.trim())).toEqual([
            'Temporada 1',
            'El regreso',
          ]);
          expect(pressed(page)).toEqual(['true', 'false']);
          expect(cards(page).map((a) => a.getAttribute('href'))).toEqual([
            `${SERIES}/seasons/1/episodes/1`,
            `${SERIES}/seasons/1/episodes/2`,
          ]);
          expect(cards(page).map((a) => a.getAttribute('aria-current'))).toEqual([null, 'page']);
          expect(page.querySelectorAll('[data-current]')).toHaveLength(1);
          expect(cards(page)[1].textContent).toContain('Viendo ahora');
          expect(cards(page)[0].textContent).toMatch(/EP 1.*Piloto/s);
        });

        it('switches seasons in the list without navigating', async () => {
          const page = await navigate(`${SERIES}/seasons/1/episodes/2`);
          pills(page)[1].click();
          harness.detectChanges();
          expect(currentUrl()).toBe(`${SERIES}/seasons/1/episodes/2`);
          expect(pressed(page)).toEqual(['false', 'true']);
          expect(cards(page).map((a) => a.getAttribute('href'))).toEqual([
            `${SERIES}/seasons/2/episodes/1`,
          ]);
          expect(page.querySelector('[data-current]')).toBeNull();

          // Opening an episode selects its season again.
          cards(page)[0].click();
          await vi.waitFor(() => expect(currentUrl()).toBe(`${SERIES}/seasons/2/episodes/1`));
          harness.detectChanges();
          expect(pressed(page)).toEqual(['false', 'true']);
          expect(cards(page)[0].getAttribute('aria-current')).toBe('page');
          nav(page, 'previous').click();
          await vi.waitFor(() => expect(currentUrl()).toBe(`${SERIES}/seasons/1/episodes/2`));
          harness.detectChanges();
          expect(pressed(page)).toEqual(['true', 'false']);
        });

        it('scrolls to the list and focuses it with "Más episodios"', async () => {
          const page = await navigate(`${SERIES}/seasons/1/episodes/1`);
          const section = list(page) as HTMLElement;
          const scrollIntoView = vi.fn();
          section.scrollIntoView = scrollIntoView;
          more(page)?.click();
          expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
          expect(document.activeElement).toBe(section.querySelector('h2'));
        });

        it('does not animate the scroll with prefers-reduced-motion', async () => {
          vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
          try {
            const page = await navigate(`${SERIES}/seasons/1/episodes/1`);
            const section = list(page) as HTMLElement;
            section.scrollIntoView = vi.fn();
            more(page)?.click();
            expect(section.scrollIntoView).toHaveBeenCalledWith({
              behavior: 'auto',
              block: 'start',
            });
          } finally {
            vi.unstubAllGlobals();
          }
        });

        it('has no list, hint or season selector for a single episode', async () => {
          const page = await navigate('/series/otra/seasons/1/episodes/1');
          expect(list(page)).toBeNull();
          expect(more(page)).toBeUndefined();
          expect(pills(page)).toHaveLength(0);
        });

        it('has no season selector with a single season', async () => {
          TestBed.resetTestingModule();
          configure(makeContent([{ seasons: [{ number: 1, episodes: [1, 2] }] }]));
          const page = await navigate('/series/serie/seasons/1/episodes/2');
          expect(pills(page)).toHaveLength(0);
          expect(cards(page)).toHaveLength(2);
        });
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
      const source = TestBed.inject(SERIES_SOURCE);
      expect(source.loadCatalog).not.toHaveBeenCalled();
      expect(source.loadSeasons).not.toHaveBeenCalled();
      expect(source.loadLegacy).not.toHaveBeenCalled();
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

  describe('reading the series collection', () => {
    const seasonCalls = () =>
      vi.mocked(TestBed.inject(SERIES_SOURCE).loadSeasons).mock.calls.map(([id]) => id);

    it('reads only the seasons of the series being shown', async () => {
      configure(fakeFirestoreSource(toFirestore(data)));
      const page = await navigate('/');
      // The featured series, for "Ver ahora".
      await vi.waitFor(() =>
        expect(link(screen(), 'Ver ahora')?.getAttribute('href')).toBe(
          `${SERIES}/seasons/1/episodes/1`,
        ),
      );
      expect(seasonCalls()).toEqual(['mi-serie']);
      expect(page.querySelectorAll('app-series-card')).toHaveLength(2);

      await navigate('/series/otra');
      expect(tabTitle()).toBe('Otra Serie');
      expect(seasonCalls()).toEqual(['mi-serie', 'otra']);
      expect(TestBed.inject(SERIES_SOURCE).loadLegacy).not.toHaveBeenCalled();
    });

    it('opens the series page from "Ver ahora" until the seasons are loaded', async () => {
      const source = fakeFirestoreSource(toFirestore(data));
      source.loadSeasons = vi.fn(() => new Promise<never>(() => undefined));
      configure(source);
      await navigate('/');
      const watch = link(screen(), 'Ver ahora');
      expect(watch?.getAttribute('href')).toBe(SERIES);
      expect(watch?.getAttribute('aria-label')).toBe('Ver ahora: Mi Serie');
    });

    it('shows the counts of the series documents on the cards', async () => {
      configure(fakeFirestoreSource(toFirestore(data)));
      const page = await navigate('/');
      expect(page.querySelector('app-series-card a')?.getAttribute('aria-label')).toBe(
        'Mi Serie, 2 temporadas · 3 episodios',
      );
    });

    it('hides series whose document says they have no episodes', async () => {
      const fixture = toFirestore(data);
      const [first, second] = fixture.series;
      fixture.series = [
        first,
        { ...second, data: { ...(second.data as object), seasonCount: 0, episodeCount: 0 } },
      ];
      configure(fakeFirestoreSource(fixture));
      const page = await navigate('/');
      expect(page.querySelectorAll('app-series-card')).toHaveLength(1);
      await navigate('/series/otra');
      expect(screen().querySelector('app-not-found')).not.toBeNull();
    });

    it('shows the error with a retry button when the seasons fail, and recovers', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const fixture = toFirestore(data);
      const source = fakeFirestoreSource(fixture);
      let attempts = 0;
      source.loadSeasons = vi.fn(async (id: string) => {
        if (++attempts === 1) {
          throw new ContentError('unavailable', 'offline');
        }
        return fixture.seasons[id] ?? [];
      });
      configure(source);
      await navigate(`${SERIES}/seasons/2`);
      const root = screen();
      expect(root.querySelector('[role="alert"]')?.textContent).toContain(
        'No se pudo cargar el contenido',
      );
      expect(tabTitle()).toBe(LOAD_ERROR_TITLE);

      button(root, 'Reintentar')?.click();
      await vi.waitFor(() => expect(tabTitle()).toBe('El regreso · Mi Serie'));
      expect(screen().querySelector('[role="alert"]')).toBeNull();
    });

    it('reads content/series while the collection cannot be read yet', async () => {
      const source = fakeFirestoreSource(toFirestore(data), data);
      source.loadCatalog = vi.fn(() => Promise.reject(new ContentError('denied', 'old rules')));
      configure(source);
      await navigate(`${SERIES}/seasons/2`);
      expect(tabTitle()).toBe('El regreso · Mi Serie');
      expect(source.loadSeasons).not.toHaveBeenCalled();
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
