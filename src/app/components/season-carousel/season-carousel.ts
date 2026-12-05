import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Season } from '../../models/series.model';
import { countLabel, seasonLink } from '../../services/display';
import { MediaImage } from '../media-image/media-image';

/** Cards visible on each side of the active one. */
const VISIBLE_SIDE_CARDS = 2;
/** Horizontal shift of a card, in % of the card width, by its distance from the centre. */
const SHIFTS = [0, 62, 108, 140];
/** Pointer travel, in px, after which a press is a drag and no longer a click. */
const DRAG_START = 6;
/** Shortest drag, in px, that always moves at least one card. */
const SWIPE_THRESHOLD = 40;
/** How far, in cards, a drag can pull past the first or last card. */
const OVERSCROLL = 0.35;
/** Card width used for drags when the layout has no size (tests). */
const FALLBACK_CARD_WIDTH = 200;

/**
 * Coverflow carousel of seasons. Clicking a side card centres it; clicking the centred card
 * opens its season. Also moves with the arrows, the keyboard and by dragging.
 */
@Component({
  selector: 'app-season-carousel',
  imports: [RouterLink, MediaImage],
  templateUrl: './season-carousel.html',
  host: { class: 'block' },
})
export class SeasonCarousel {
  private readonly injector = inject(Injector);

  readonly seasons = input.required<readonly Season[]>();

  /** Index of the centred season; reset when the list changes. */
  protected readonly active = linkedSignal({
    source: this.seasons,
    computation: () => 0,
  });

  protected readonly canGoBack = computed(() => this.active() > 0);
  protected readonly canGoForward = computed(() => this.active() < this.seasons().length - 1);

  /** True while the cards follow the pointer. */
  protected readonly dragging = signal(false);
  /** Current drag distance, in cards (positive: towards the right). */
  private readonly dragCards = signal(0);

  /** Fractional index shown in the centre: the active card, moved by an ongoing drag. */
  private readonly position = computed(() => {
    const last = this.seasons().length - 1;
    const position = this.active() - this.dragCards();
    return Math.max(-OVERSCROLL, Math.min(position, last + OVERSCROLL));
  });

  private readonly links = viewChildren<ElementRef<HTMLAnchorElement>>('cardLink');
  private readonly cardList = viewChild.required<ElementRef<HTMLElement>>('cardList');

  private press: { pointerId: number; startX: number; cardStep: number } | null = null;
  /** Set when a drag ends so the click that follows it neither opens nor centres a card. */
  private dragged = false;

  constructor() {
    // Capture phase runs before RouterLink's own click handler on the card.
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const onCardClick = (event: MouseEvent) => this.onCardClick(event);
    host.addEventListener('click', onCardClick, { capture: true });
    inject(DestroyRef).onDestroy(() =>
      host.removeEventListener('click', onCardClick, { capture: true }),
    );
  }

  /** Distance of a card from the active one (negative: to the left). */
  protected offset(index: number): number {
    return index - this.active();
  }

  /** Hidden for assistive technology: beyond the visible side cards once settled. */
  protected isHidden(index: number): boolean {
    return Math.abs(this.offset(index)) > VISIBLE_SIDE_CARDS;
  }

  /** Distance from the centre as drawn right now, including an ongoing drag. */
  private visualOffset(index: number): number {
    return index - this.position();
  }

  /**
   * 2D placement projected with the list's perspective: side cards are smaller and turned
   * towards the centre. The list does not use `preserve-3d`, so each card is flattened on its
   * own and `zIndex` alone decides which one is in front.
   */
  protected transform(index: number): string {
    const offset = this.visualOffset(index);
    const distance = Math.min(Math.abs(offset), VISIBLE_SIDE_CARDS + 1);
    const side = Math.sign(offset);
    const step = Math.min(Math.floor(distance), SHIFTS.length - 2);
    const shift = SHIFTS[step] + (SHIFTS[step + 1] - SHIFTS[step]) * (distance - step);
    const scale = 1 - 0.16 * distance;
    const rotation = -side * Math.min(distance, 1) * 28;
    return `translateX(${shift * side}%) scale(${scale}) rotateY(${rotation}deg)`;
  }

  /** The card closest to the centre is always drawn on top. */
  protected zIndex(index: number): number {
    return 100 - Math.round(Math.abs(this.visualOffset(index)) * 10);
  }

  protected opacity(index: number): number {
    const fade = VISIBLE_SIDE_CARDS + 1 - Math.abs(this.visualOffset(index));
    return Math.max(0, Math.min(fade, 1));
  }

  /** Opacity of the dark layer over side cards. */
  protected shade(index: number): number {
    return Math.min(Math.abs(this.visualOffset(index)), 1) * 0.45;
  }

  protected episodesLabel(season: Season): string {
    return countLabel(season.episodes.length, 'episodio', 'episodios');
  }

  protected readonly seasonLink = seasonLink;

  go(index: number, focus = false): void {
    const last = this.seasons().length - 1;
    this.active.set(Math.max(0, Math.min(index, last)));
    if (focus) {
      afterNextRender(() => this.links()[this.active()]?.nativeElement.focus(), {
        injector: this.injector,
      });
    }
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      // Enter always opens the centred season, even if another card kept the focus.
      const link = this.links()[this.active()]?.nativeElement;
      if (link && event.target !== link) {
        event.preventDefault();
        link.click();
      }
      return;
    }
    const targets: Record<string, number> = {
      ArrowLeft: this.active() - 1,
      ArrowRight: this.active() + 1,
      Home: 0,
      End: this.seasons().length - 1,
    };
    const target = targets[event.key];
    if (target !== undefined) {
      event.preventDefault();
      this.go(target, true);
    }
  }

  /** A side card is centred; only the centred card opens its season. */
  private onCardClick(event: MouseEvent): void {
    const card = (event.target as Element | null)?.closest<HTMLElement>('li[data-index]');
    if (!card) {
      return;
    }
    // `detail` is 0 for keyboard activation, which never comes from a drag.
    const endsDrag = this.dragged && event.detail > 0;
    this.dragged = false;
    const index = Number(card.dataset['index']);
    if (endsDrag || index !== this.active()) {
      event.preventDefault();
      event.stopPropagation();
      if (!endsDrag) {
        this.go(index);
      }
    }
  }

  protected onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    const width = this.cardList().nativeElement.offsetWidth || FALLBACK_CARD_WIDTH;
    this.press = {
      pointerId: event.pointerId,
      startX: event.clientX,
      cardStep: (width * SHIFTS[1]) / 100,
    };
    this.dragged = false;
  }

  protected onPointerMove(event: PointerEvent): void {
    const press = this.press;
    if (!press || event.pointerId !== press.pointerId) {
      return;
    }
    const distance = event.clientX - press.startX;
    if (!this.dragging()) {
      if (Math.abs(distance) < DRAG_START) {
        return;
      }
      this.dragging.set(true);
      // Keep receiving moves when the pointer leaves the carousel mid-drag.
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    }
    this.dragCards.set(distance / press.cardStep);
  }

  protected onPointerUp(event: PointerEvent): void {
    const press = this.press;
    if (!press || event.pointerId !== press.pointerId) {
      return;
    }
    this.press = null;
    const distance = event.clientX - press.startX;
    const wasDrag = this.dragging() || Math.abs(distance) >= DRAG_START;
    this.stopDragging();
    if (!wasDrag) {
      return;
    }
    this.dragged = true;
    let target = Math.round(this.active() - distance / press.cardStep);
    if (target === this.active() && Math.abs(distance) >= SWIPE_THRESHOLD) {
      target += distance < 0 ? 1 : -1;
    }
    this.go(target);
  }

  /** Leaving before a drag starts drops the press; a started drag holds the pointer capture. */
  protected onPointerLeave(): void {
    if (!this.dragging()) {
      this.press = null;
    }
  }

  protected onPointerCancel(): void {
    this.press = null;
    this.stopDragging();
  }

  private stopDragging(): void {
    this.dragging.set(false);
    this.dragCards.set(0);
  }
}
