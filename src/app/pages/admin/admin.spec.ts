import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routerFeatures } from '../../app.config';
import { routes } from '../../app.routes';
import { SeriesData } from '../../models/series.model';
import { FakeStore } from '../../testing/fake-store';
import { FakeAuthBackend, FakeContent, provideFakeSession } from '../../testing/fakes';
import { makeContent } from '../../testing/series-data';
import { isAdminUrl } from '../shell/shell';

const data: SeriesData = makeContent(
  [
    {
      id: 'mi-serie',
      title: 'Mi Serie',
      subtitle: 'Web serie animada',
      seasons: [
        { number: 1, episodes: [1, 2] },
        { number: 2, title: 'Segunda', episodes: [1] },
      ],
    },
    { id: 'otra', title: 'Otra Serie', seasons: [{ number: 1, episodes: [1] }] },
  ],
  'Mi Sitio',
);

let harness: RouterTestingHarness;

function configure(
  content: FakeContent = FakeStore.from(data),
  access: unknown = { admin: true },
  backend = new FakeAuthBackend(),
): void {
  TestBed.configureTestingModule({
    providers: [
      provideRouter(routes, ...routerFeatures),
      provideFakeSession(content, backend, { access }),
    ],
  });
}

async function navigate(url: string): Promise<void> {
  harness ??= await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  await settle();
}

/** Lets pending reads and writes finish and renders. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve));
    harness.detectChanges();
  }
}

function screen(): HTMLElement {
  harness.detectChanges();
  return harness.fixture.nativeElement as HTMLElement;
}

function url(): string {
  return TestBed.inject(Router).url;
}

function link(text: string): HTMLAnchorElement | undefined {
  return [...screen().querySelectorAll('a')].find((a) => a.textContent?.trim() === text);
}

function button(text: string, root: HTMLElement = screen()): HTMLButtonElement | undefined {
  return [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
}

function field(label: string, root: HTMLElement = screen()): HTMLInputElement {
  const labels = [...root.querySelectorAll('label')].filter(
    (item) => item.textContent?.trim() === label,
  );
  const input =
    labels[0] && root.querySelector<HTMLInputElement>(`#${CSS.escape(labels[0].htmlFor)}`);
  if (!input) {
    throw new Error(`No field "${label}"`);
  }
  return input;
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new Event('blur'));
  harness.detectChanges();
}

function seasonForm(title: string): HTMLElement {
  const form = [...screen().querySelectorAll('app-season-editor form')].find(
    (item) => item.querySelector('h3')?.textContent?.trim() === title,
  );
  if (!form) {
    throw new Error(`No season "${title}"`);
  }
  return form as HTMLElement;
}

async function click(element: HTMLElement | undefined): Promise<void> {
  if (!element) {
    throw new Error('Nothing to click');
  }
  element.click();
  await settle();
}

describe('admin panel', () => {
  beforeEach(() => {
    harness = undefined as unknown as RouterTestingHarness;
  });

  describe('access', () => {
    it('shows "Administrar" to administrators and opens the panel', async () => {
      configure();
      await navigate('/');
      expect(link('Administrar')?.getAttribute('href')).toBe('/admin');
      await navigate('/admin');
      expect(url()).toBe('/admin');
      expect(TestBed.inject(Title).getTitle()).toBe('Administrar');
      expect(link('Administrar')?.getAttribute('aria-current')).toBe('page');
      expect(screen().querySelector('h1')?.textContent).toContain('Administrar');
    });

    it.each([
      ['without admin', {}],
      ['with admin as text', { admin: 'true' }],
      ['with admin false', { admin: false }],
    ])('hides it and keeps a user %s out of /admin', async (_case, access) => {
      configure(FakeStore.from(data), access);
      await navigate('/admin/series/mi-serie');
      expect(url()).toBe('/');
      expect(link('Administrar')).toBeUndefined();
    });

    it('sends a signed-out user to the login page', async () => {
      configure(FakeStore.from(data), { admin: true }, new FakeAuthBackend(null));
      await navigate('/admin');
      expect(url()).toBe('/login?redirect=%2Fadmin');
    });

    it('opens the panel even when the public content is invalid', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const store = FakeStore.from(data);
      store.series.set('rota', { title: 'Rota' });
      configure(store);
      await navigate('/');
      expect(screen().textContent).toContain('El contenido tiene un formato inválido.');
      await navigate('/admin');
      expect(screen().textContent).toContain('Inválida');
    });

    it.each([
      ['/admin', true],
      ['/admin/series/x', true],
      ['/admin?x=1', true],
      ['/administrar', false],
      ['/', false],
    ])('isAdminUrl(%s) is %s', (value, expected) => {
      expect(isAdminUrl(value)).toBe(expected);
    });
  });

  describe('home', () => {
    it('lists the series and saves the site name', async () => {
      const store = FakeStore.from(data);
      configure(store);
      await navigate('/admin');
      expect(link('Nueva serie')?.getAttribute('href')).toBe('/admin/series/new');
      expect(screen().textContent).toContain('2 temporadas · 3 episodios');

      type(field('Nombre del sitio'), 'Otro Sitio');
      await click(button('Guardar'));
      expect(store.settings?.['title']).toBe('Otro Sitio');
      expect(screen().textContent).toContain('Guardado.');

      // The public pages read it again.
      await navigate('/');
      expect(screen().querySelector('header a')?.textContent?.trim()).toBe('Otro Sitio');
    });

    it('warns and reloads when the site name changed in the meantime', async () => {
      const store = FakeStore.from(data);
      configure(store);
      await navigate('/admin');
      store.touchCatalog({ title: 'Cambiado' });
      type(field('Nombre del sitio'), 'Mío');
      await click(button('Guardar'));
      expect(store.settings?.['title']).toBe('Cambiado');
      expect(screen().textContent).toContain('Alguien cambió estos datos');
      expect(field('Nombre del sitio').value).toBe('Cambiado');
    });

    it('exports the catalog as a file', async () => {
      configure();
      const createObjectURL = vi.fn(() => 'blob:catalogo');
      const revokeObjectURL = vi.fn();
      Object.assign(URL, { createObjectURL, revokeObjectURL });
      const clicked = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => undefined);
      await navigate('/admin');
      await click(button('Exportar'));
      expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
      expect(clicked).toHaveBeenCalled();
      expect(screen().textContent).toMatch(/Se descargó catalogo-\d{4}-\d{2}-\d{2}\.json\./);
    });

    it('imports content/series after showing a summary', async () => {
      const store = FakeStore.from(null, data);
      configure(store);
      await navigate('/admin');
      expect(screen().textContent).toContain('Todavía no hay series en el modelo nuevo');
      await click(button('Revisar importación'));
      expect(screen().textContent).toContain('2 series, 3 temporadas y 4 episodios.');
      expect(store.importCatalog).not.toHaveBeenCalled();

      await click(button('Confirmar importación'));
      expect(store.series.size).toBe(2);
      expect(screen().textContent).toContain('Listo: el catálogo se copió al modelo nuevo.');
      expect(button('Revisar importación')).toBeUndefined();
    });

    it('explains why it cannot import', async () => {
      const legacy = makeContent([{ id: 'a', title: 'A', image: 'img/a.webp' }]);
      configure(FakeStore.from(null, legacy));
      await navigate('/admin');
      await click(button('Revisar importación'));
      expect(screen().querySelector('[role="alert"]')?.textContent).toContain(
        'series/a: invalid "image"',
      );
      expect(button('Confirmar importación')).toBeUndefined();
    });

    it('offers no import once there are series', async () => {
      configure();
      await navigate('/admin');
      expect(button('Revisar importación')).toBeUndefined();
    });
  });

  describe('new series', () => {
    it('validates the fields and creates the series', async () => {
      const store = FakeStore.from(data);
      configure(store);
      await navigate('/admin/series/new');
      expect(TestBed.inject(Title).getTitle()).toBe('Nueva serie · Administrar');

      await click(button('Crear serie'));
      expect(screen().textContent).toContain('Completá este campo.');
      type(field('Id (va en la URL)'), 'Mi Serie Nueva');
      expect(screen().textContent).toContain('Solo minúsculas sin acentos');
      type(field('Id (va en la URL)'), 'new');
      expect(screen().textContent).toContain('Ese id está reservado');
      type(field('Imagen de la tarjeta (16:9)'), 'img/a.webp');
      expect(screen().textContent).toContain('Dejala vacía o usá una ruta images/');
      expect(store.createSeries).not.toHaveBeenCalled();

      type(field('Id (va en la URL)'), 'serie-nueva');
      type(field('Título'), 'Serie Nueva');
      type(field('Subtítulo'), 'Corto');
      type(field('Imagen de la tarjeta (16:9)'), 'images/series/nueva.webp');
      expect(screen().querySelector('app-media-image img')?.getAttribute('src')).toBe(
        'images/series/nueva.webp',
      );
      await click(button('Crear serie'));
      expect(store.series.get('serie-nueva')).toMatchObject({
        title: 'Serie Nueva',
        subtitle: 'Corto',
        episodeCount: 0,
      });
      expect(url()).toBe('/admin/series/serie-nueva');
      expect(field('Id (va en la URL)').disabled).toBe(true);
    });

    it('says when the id is taken', async () => {
      configure();
      await navigate('/admin/series/new');
      type(field('Id (va en la URL)'), 'otra');
      type(field('Título'), 'Repetida');
      await click(button('Crear serie'));
      expect(screen().textContent).toContain('Ya existe una serie con ese id.');
      expect(url()).toBe('/admin/series/new');
    });
  });

  describe('editing a series', () => {
    it('saves the subtitle and the other fields', async () => {
      const store = FakeStore.from(data);
      configure(store);
      await navigate('/admin/series/mi-serie');
      expect(field('Subtítulo').value).toBe('Web serie animada');
      type(field('Subtítulo'), 'Otro subtítulo');
      await click(button('Guardar serie'));
      expect(store.series.get('mi-serie')?.['subtitle']).toBe('Otro subtítulo');
      expect(screen().textContent).toContain('Guardado.');
    });

    it('does not overwrite changes made by someone else', async () => {
      const store = FakeStore.from(data);
      configure(store);
      await navigate('/admin/series/mi-serie');
      store.touchSeries('mi-serie', { title: 'Cambiada' });
      type(field('Subtítulo'), 'Mío');
      await click(button('Guardar serie'));
      expect(store.series.get('mi-serie')?.['subtitle']).toBe('Web serie animada');
      expect(screen().querySelector('[role="alert"]')?.textContent).toContain(
        'Alguien cambió estos datos',
      );
      expect(field('Título').value).toBe('Cambiada');
      expect(field('Subtítulo').value).toBe('Web serie animada');
    });

    it('adds an episode to a season and updates the counts', async () => {
      const store = FakeStore.from(data);
      configure(store);
      await navigate('/admin/series/mi-serie');
      const season = seasonForm('Segunda');
      await click(button('Agregar episodio', season));
      const links = season.querySelectorAll<HTMLInputElement>('input[type="url"]');
      type(links[1], 'https://example.com/video');
      expect(season.textContent).toContain('Pegá el enlace completo de Drive');
      type(links[1], 'https://drive.google.com/file/d/abc123/view');
      await click(button('Guardar temporada', season));
      expect(store.seasons.get('mi-serie')?.get('2')?.['episodes']).toEqual([
        { number: 1, title: '', driveLink: '', image: '' },
        {
          number: 2,
          title: '',
          driveLink: 'https://drive.google.com/file/d/abc123/view',
          image: '',
        },
      ]);
      expect(store.series.get('mi-serie')).toMatchObject({ seasonCount: 2, episodeCount: 4 });
    });

    it('rejects repeated episode numbers', async () => {
      const store = FakeStore.from(data);
      configure(store);
      await navigate('/admin/series/mi-serie');
      const season = seasonForm('Temporada 1');
      const numbers = season.querySelectorAll<HTMLInputElement>(
        '[role="group"] input[type="number"]',
      );
      type(numbers[1], '1');
      await click(button('Guardar temporada', season));
      expect(season.textContent).toContain('Ese número está repetido.');
      expect(store.saveSeason).not.toHaveBeenCalled();
    });

    it('creates a season, asking for a free number', async () => {
      const store = FakeStore.from(data);
      configure(store);
      await navigate('/admin/series/mi-serie');
      await click(button('Nueva temporada'));
      const season = seasonForm('Temporada 3');
      type(field('Número', season), '2');
      expect(season.textContent).toContain('Ya existe una temporada con ese número.');
      type(field('Número', season), '3');
      type(field('Título', season), 'Tercera');
      await click(button('Crear temporada', seasonForm('Tercera')));
      expect(store.seasons.get('mi-serie')?.get('3')).toMatchObject({
        number: 3,
        title: 'Tercera',
      });
      expect(seasonForm('Tercera').querySelector('input[type="number"]')).toHaveProperty(
        'disabled',
        true,
      );
    });

    it('deletes a season after confirming', async () => {
      const store = FakeStore.from(data);
      configure(store);
      await navigate('/admin/series/mi-serie');
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      await click(button('Borrar temporada', seasonForm('Segunda')));
      expect(store.deleteSeason).not.toHaveBeenCalled();
      confirm.mockReturnValue(true);
      await click(button('Borrar temporada', seasonForm('Segunda')));
      expect(store.seasons.get('mi-serie')?.has('2')).toBe(false);
      expect(store.series.get('mi-serie')).toMatchObject({ seasonCount: 1, episodeCount: 2 });
    });

    it('asks before removing an episode', async () => {
      configure();
      await navigate('/admin/series/mi-serie');
      const season = seasonForm('Temporada 1');
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      await click(button('Quitar', season));
      expect(season.querySelectorAll('[role="group"]')).toHaveLength(2);
    });

    it('deletes the series only after typing its id', async () => {
      const store = FakeStore.from(data);
      configure(store);
      await navigate('/admin/series/otra');
      const remove = button('Borrar serie');
      expect(remove?.disabled).toBe(true);
      type(field('Escribí otra para confirmar'), 'otr');
      expect(button('Borrar serie')?.disabled).toBe(true);
      type(field('Escribí otra para confirmar'), 'otra');
      await click(button('Borrar serie'));
      expect(store.series.has('otra')).toBe(false);
      expect(store.seasons.get('otra')?.size).toBe(0);
      expect(url()).toBe('/admin');
    });

    it('says when the series does not exist', async () => {
      configure();
      await navigate('/admin/series/nada');
      expect(screen().textContent).toContain('No existe la serie "nada".');
    });

    it('asks before leaving with unsaved changes', async () => {
      configure();
      await navigate('/admin/series/mi-serie');
      type(field('Subtítulo'), 'Sin guardar');
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      await navigate('/admin');
      expect(confirm).toHaveBeenCalledWith('Hay cambios sin guardar. ¿Salir igual?');
      expect(url()).toBe('/admin/series/mi-serie');
      confirm.mockReturnValue(true);
      await navigate('/admin');
      expect(url()).toBe('/admin');
    });

    it('shows the change on the public pages', async () => {
      const store = FakeStore.from(data);
      configure(store);
      await navigate('/series/mi-serie');
      expect(TestBed.inject(Title).getTitle()).toBe('Mi Serie');
      await navigate('/admin/series/mi-serie');
      type(field('Título'), 'Nombre Nuevo');
      await click(button('Guardar serie'));
      await navigate('/series/mi-serie');
      expect(TestBed.inject(Title).getTitle()).toBe('Nombre Nuevo');
    });
  });
});
