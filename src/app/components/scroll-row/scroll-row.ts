import { Component, ElementRef, afterEveryRender, input, signal, viewChild } from '@angular/core';

/** Share of the visible width moved by one arrow click. */
const PAGE = 0.85;

/**
 * Horizontal row of cards (projected `<li>` items) that scrolls by touch, trackpad or with
 * round previous/next arrows. The arrows only show when the row overflows.
 */
@Component({
  selector: 'app-scroll-row',
  templateUrl: './scroll-row.html',
  host: { class: 'block' },
})
export class ScrollRow {
  /** Accessible name of the list. */
  readonly label = input.required<string>();
  readonly previousLabel = input('Anterior');
  readonly nextLabel = input('Siguiente');

  private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');

  protected readonly overflows = signal(false);
  protected readonly atStart = signal(true);
  protected readonly atEnd = signal(true);

  constructor() {
    // Content and size may change on any render (new items, resized window).
    afterEveryRender({ read: () => this.measure() });
  }

  protected measure(): void {
    const { scrollLeft, scrollWidth, clientWidth } = this.track().nativeElement;
    this.overflows.set(scrollWidth > clientWidth + 1);
    this.atStart.set(scrollLeft <= 1);
    this.atEnd.set(scrollLeft + clientWidth >= scrollWidth - 1);
  }

  protected scroll(direction: -1 | 1): void {
    const track = this.track().nativeElement;
    const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    track.scrollBy?.({
      left: direction * track.clientWidth * PAGE,
      behavior: reduce ? 'auto' : 'smooth',
    });
  }
}
