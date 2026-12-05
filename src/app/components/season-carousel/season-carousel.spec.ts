import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Season } from '../../models/series.model';
import { SeasonCarousel } from './season-carousel';

function makeSeasons(count: number): Season[] {
  return Array.from({ length: count }, (_, i) => ({
    seriesId: 'demo',
    number: i + 1,
    title: `Temporada ${i + 1}`,
    image: '',
    episodes: [],
  }));
}

describe('SeasonCarousel', () => {
  let fixture: ComponentFixture<SeasonCarousel>;

  function render(count: number): HTMLElement {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(SeasonCarousel);
    fixture.componentRef.setInput('seasons', makeSeasons(count));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function update(): void {
    fixture.detectChanges();
  }

  const links = (host: HTMLElement) => [...host.querySelectorAll<HTMLAnchorElement>('li a')];
  const items = (host: HTMLElement) => [...host.querySelectorAll<HTMLLIElement>('li')];
  const activeHref = (host: HTMLElement) =>
    host.querySelector('li[aria-current="true"] a')?.getAttribute('href');
  const button = (host: HTMLElement, label: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const track = (host: HTMLElement) => host.querySelector('section > div') as HTMLElement;

  function swipe(host: HTMLElement, fromX: number, toX: number, target: Element = track(host)) {
    target.dispatchEvent(
      new MouseEvent('pointerdown', { clientX: fromX, button: 0, bubbles: true }),
    );
    target.dispatchEvent(new MouseEvent('pointerup', { clientX: toX, bubbles: true }));
    update();
  }

  it('links each card to its season', () => {
    const host = render(3);
    expect(links(host).map((a) => a.getAttribute('href'))).toEqual([
      '/series/demo/seasons/1',
      '/series/demo/seasons/2',
      '/series/demo/seasons/3',
    ]);
    expect(links(host)[0].getAttribute('aria-label')).toBe('Temporada 1, 0 episodios');
  });

  it('shows the season name on each card', () => {
    const host = render(2);
    expect(links(host)[1].textContent).toContain('Temporada 2');
  });

  describe('with one season', () => {
    it('shows a single centred card without arrows', () => {
      const host = render(1);
      expect(items(host)).toHaveLength(1);
      expect(activeHref(host)).toBe('/series/demo/seasons/1');
      expect(host.querySelectorAll('button')).toHaveLength(0);
    });
  });

  describe('with two seasons', () => {
    it('disables the arrows at the ends', () => {
      const host = render(2);
      expect(button(host, 'Temporada anterior')?.disabled).toBe(true);
      expect(button(host, 'Temporada siguiente')?.disabled).toBe(false);

      button(host, 'Temporada siguiente')?.click();
      update();
      expect(activeHref(host)).toBe('/series/demo/seasons/2');
      expect(button(host, 'Temporada anterior')?.disabled).toBe(false);
      expect(button(host, 'Temporada siguiente')?.disabled).toBe(true);
    });
  });

  describe('with many seasons', () => {
    it('hides cards beyond two on each side', () => {
      const host = render(8);
      const hidden = items(host).map((li) => li.getAttribute('aria-hidden') === 'true');
      expect(hidden).toEqual([false, false, false, true, true, true, true, true]);
    });

    it('only lets the active card be tabbed to', () => {
      const host = render(5);
      expect(links(host).map((a) => a.getAttribute('tabindex'))).toEqual([
        null,
        '-1',
        '-1',
        '-1',
        '-1',
      ]);
    });

    it('moves with the keyboard', () => {
      const host = render(5);
      const press = (key: string) => {
        links(host)[0].dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        update();
      };
      press('ArrowRight');
      expect(activeHref(host)).toBe('/series/demo/seasons/2');
      press('End');
      expect(activeHref(host)).toBe('/series/demo/seasons/5');
      press('ArrowRight');
      expect(activeHref(host)).toBe('/series/demo/seasons/5');
      press('ArrowLeft');
      expect(activeHref(host)).toBe('/series/demo/seasons/4');
      press('Home');
      expect(activeHref(host)).toBe('/series/demo/seasons/1');
    });

    it('moves with a swipe', () => {
      const host = render(5);
      swipe(host, 300, 200);
      expect(activeHref(host)).toBe('/series/demo/seasons/2');
      swipe(host, 200, 300);
      expect(activeHref(host)).toBe('/series/demo/seasons/1');
    });

    it('ignores short drags', () => {
      const host = render(5);
      swipe(host, 300, 280);
      expect(activeHref(host)).toBe('/series/demo/seasons/1');
    });

    function clickCard(card: HTMLAnchorElement): void {
      card.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    }

    it('does not open a season after a swipe', () => {
      const host = render(5);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      const card = links(host)[1];
      swipe(host, 300, 200, card);
      clickCard(card);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('centres a side card on click without opening it', () => {
      const host = render(5);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      const side = links(host)[2];
      clickCard(side);
      update();
      expect(navigate).not.toHaveBeenCalled();
      expect(activeHref(host)).toBe('/series/demo/seasons/3');

      clickCard(links(host)[2]);
      expect(String(navigate.mock.calls[0]?.[0])).toBe('/series/demo/seasons/3');
    });

    it('lets the arrow buttons work after a touch drag that fired no click', () => {
      const host = render(5);
      swipe(host, 300, 200);
      button(host, 'Temporada siguiente')?.click();
      update();
      expect(activeHref(host)).toBe('/series/demo/seasons/3');
    });

    function pointer(target: Element, type: string, clientX: number): void {
      target.dispatchEvent(new MouseEvent(type, { clientX, button: 0, buttons: 1, bubbles: true }));
      update();
    }

    it('makes the cards follow a drag and settles on the nearest one', () => {
      const host = render(5);
      const card = links(host)[0];
      pointer(card, 'pointerdown', 400);
      pointer(card, 'pointermove', 380);
      // While dragging, the cards move without transition but nothing changes yet.
      expect(items(host)[0].style.transition).toBe('none');
      expect(items(host)[0].style.transform).not.toBe('translateX(0%) scale(1) rotateY(0deg)');
      expect(activeHref(host)).toBe('/series/demo/seasons/1');
      // Two card steps (fallback width 200px, step 62% = 124px) to the left.
      pointer(card, 'pointermove', 400 - 248);
      pointer(card, 'pointerup', 400 - 248);
      expect(activeHref(host)).toBe('/series/demo/seasons/3');
      expect(items(host)[0].style.transition).toBe('');
    });

    it('does not open or move after a drag that comes back to its start', () => {
      const host = render(5);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      const card = links(host)[0];
      pointer(card, 'pointerdown', 300);
      pointer(card, 'pointermove', 250);
      pointer(card, 'pointermove', 300);
      pointer(card, 'pointerup', 300);
      clickCard(card);
      expect(activeHref(host)).toBe('/series/demo/seasons/1');
      expect(navigate).not.toHaveBeenCalled();
    });

    it('keeps the centred card on top, also mid-drag', () => {
      const host = render(5);
      button(host, 'Temporada siguiente')?.click();
      update();
      const zIndexes = () => items(host).map((li) => Number(li.style.zIndex));
      const top = (values: number[]) => values.indexOf(Math.max(...values));
      expect(top(zIndexes())).toBe(1);
      expect(new Set(zIndexes()).size).toBe(4); // equal pairs only for mirrored side cards

      // 40% of a card towards the next one: the centred card is still in front.
      const card = links(host)[1];
      pointer(card, 'pointerdown', 300);
      pointer(card, 'pointermove', 300 - 124 * 0.4);
      expect(top(zIndexes())).toBe(1);
      // Past half a card, the next one comes to the front.
      pointer(card, 'pointermove', 300 - 124 * 0.6);
      expect(top(zIndexes())).toBe(2);
      pointer(card, 'pointerup', 300 - 124 * 0.6);
    });

    it('stacks cards by z-index, not in a shared 3D context', () => {
      const host = render(3);
      // preserve-3d would sort cards by depth and ignore z-index, letting a side card
      // cut through the centred one.
      expect(host.querySelector('ul')?.className).not.toContain('preserve-3d');
    });

    it('opens the centred season with Enter wherever the focus is in the carousel', () => {
      const host = render(5);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      button(host, 'Temporada siguiente')?.click();
      update();
      links(host)[0].dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      expect(String(navigate.mock.calls[0]?.[0])).toBe('/series/demo/seasons/2');
    });

    it('opens a season on a plain click or with Enter after a swipe', () => {
      const host = render(5);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      const card = links(host)[0];
      swipe(host, 10, 12, card);
      clickCard(card);
      expect(String(navigate.mock.calls[0]?.[0])).toBe('/series/demo/seasons/1');

      swipe(host, 300, 200);
      // Keyboard activation fires a click with detail 0.
      links(host)[1].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      expect(String(navigate.mock.calls[1]?.[0])).toBe('/series/demo/seasons/2');
    });
  });
});
