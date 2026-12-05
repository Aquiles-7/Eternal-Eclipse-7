import { Component, computed, effect, inject, linkedSignal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MediaImage } from '../../components/media-image/media-image';
import { ScrollRow } from '../../components/scroll-row/scroll-row';
import { SeriesCard } from '../../components/series-card/series-card';
import { episodeLink, seriesBackdrop, seriesLink } from '../../services/display';
import { SeriesService } from '../../services/series.service';

/** Shortest horizontal swipe, in pixels, that changes the featured series. */
export const SWIPE_DISTANCE = 50;

/**
 * Hero with one series at a time and the row of series. The arrows, the dots, the arrow keys and
 * a horizontal swipe change the featured series (wrapping around); it never changes by itself.
 */
@Component({
  selector: 'app-home',
  imports: [RouterLink, MediaImage, ScrollRow, SeriesCard],
  templateUrl: './home.html',
})
export class Home {
  private readonly content = inject(SeriesService);

  protected readonly siteTitle = this.content.siteTitle;
  protected readonly seriesList = this.content.seriesList;

  /** Index of the series shown in the hero; back to the first one when the list changes. */
  protected readonly active = linkedSignal({ source: this.seriesList, computation: () => 0 });

  protected readonly featured = computed(() => this.seriesList()[this.active()]);

  /** Arrows, dots, keys and swipe only with more than one series. */
  protected readonly canSwitch = computed(() => this.seriesList().length > 1);

  /** Titles of the series the arrows lead to. */
  protected readonly neighbours = computed(() => {
    const list = this.seriesList();
    return {
      previous: list[this.wrap(this.active() - 1)]?.title ?? '',
      next: list[this.wrap(this.active() + 1)]?.title ?? '',
    };
  });

  protected readonly backdrop = computed(() => {
    const series = this.featured();
    return series ? seriesBackdrop(series) : '';
  });

  /**
   * "Ver ahora": the first episode of the featured series once its seasons are loaded (they are
   * loaded in the background); until then, the series page.
   */
  protected readonly watchNow = computed(() => {
    const series = this.featured();
    if (!series) {
      return { link: [] as (string | number)[], label: '' };
    }
    const first = this.content.getSeries(series.id)?.firstEpisode;
    return first
      ? { link: episodeLink(first), label: `Ver ahora: ${first.name}` }
      : { link: seriesLink(series.id), label: `Ver ahora: ${series.title}` };
  });

  constructor() {
    // Only when the featured series changes (not when the loaded seasons do).
    effect(() => {
      const series = this.featured();
      if (series) {
        untracked(() => void this.content.loadSeasons(series.id));
      }
    });
  }

  /** Where a touch or pen swipe started; `null` when none is in progress. */
  private swipeStart: { x: number; y: number } | null = null;

  /** Moves the hero by `delta` series, wrapping around at both ends. */
  protected step(delta: number): void {
    if (this.canSwitch()) {
      this.active.update((index) => this.wrap(index + delta));
    }
  }

  /** An index into the list, wrapped around at both ends. */
  private wrap(index: number): number {
    const count = this.seriesList().length;
    return count === 0 ? 0 : ((index % count) + count) % count;
  }

  /** Left and right arrow keys, while the focus is inside the hero. */
  protected onKeydown(event: KeyboardEvent): void {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    const delta = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (delta !== 0 && this.canSwitch()) {
      event.preventDefault();
      this.step(delta);
    }
  }

  protected onPointerDown(event: PointerEvent): void {
    // Swipes are for touch and pen; a mouse drag selects text as usual.
    this.swipeStart = event.pointerType === 'mouse' ? null : { x: event.clientX, y: event.clientY };
  }

  /** A mostly horizontal swipe: to the left shows the next series, to the right the previous. */
  protected onPointerUp(event: PointerEvent): void {
    const start = this.swipeStart;
    this.swipeStart = null;
    if (!start) {
      return;
    }
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) >= SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy)) {
      this.step(dx < 0 ? 1 : -1);
    }
  }

  /** The browser took over the gesture (e.g. a vertical scroll). */
  protected onPointerCancel(): void {
    this.swipeStart = null;
  }
}
