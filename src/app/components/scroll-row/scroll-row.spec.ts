import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ScrollRow } from './scroll-row';

@Component({
  imports: [ScrollRow],
  template: `
    <app-scroll-row label="Episodios" previousLabel="Anteriores" nextLabel="Siguientes">
      @for (item of items(); track item) {
        <li>{{ item }}</li>
      }
    </app-scroll-row>
  `,
})
class Host {
  readonly items = signal([1, 2, 3]);
}

describe('ScrollRow', () => {
  let fixture: ComponentFixture<Host>;
  let track: HTMLElement;

  function render(): HTMLElement {
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    track = (fixture.nativeElement as HTMLElement).querySelector('ul')!;
    return fixture.nativeElement as HTMLElement;
  }

  /** jsdom has no layout: fake the track size and scroll position. */
  function layout(scrollWidth: number, clientWidth: number, scrollLeft = 0): void {
    Object.defineProperty(track, 'scrollWidth', { configurable: true, value: scrollWidth });
    Object.defineProperty(track, 'clientWidth', { configurable: true, value: clientWidth });
    track.scrollLeft = scrollLeft;
    track.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
  }

  const button = (host: HTMLElement, label: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

  it('renders the projected items in a labelled list', () => {
    const host = render();
    expect(track.getAttribute('aria-label')).toBe('Episodios');
    expect([...track.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['1', '2', '3']);
  });

  it('shows no arrows when everything fits', () => {
    const host = render();
    layout(500, 500);
    expect(host.querySelectorAll('button')).toHaveLength(0);
  });

  it('shows the arrows when the row overflows, disabled at each end', () => {
    const host = render();
    layout(1000, 400);
    expect(button(host, 'Anteriores')?.disabled).toBe(true);
    expect(button(host, 'Siguientes')?.disabled).toBe(false);

    layout(1000, 400, 300);
    expect(button(host, 'Anteriores')?.disabled).toBe(false);
    expect(button(host, 'Siguientes')?.disabled).toBe(false);

    layout(1000, 400, 600);
    expect(button(host, 'Siguientes')?.disabled).toBe(true);
  });

  it('scrolls by most of the visible width', () => {
    const host = render();
    const scrollBy = vi.fn();
    track.scrollBy = scrollBy as unknown as typeof track.scrollBy;
    layout(1000, 400, 300);
    button(host, 'Siguientes')?.click();
    button(host, 'Anteriores')?.click();
    expect(scrollBy.mock.calls.map(([options]) => options.left)).toEqual([340, -340]);
  });
});
