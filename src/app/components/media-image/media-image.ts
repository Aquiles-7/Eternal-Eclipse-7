import { Component, computed, input, linkedSignal } from '@angular/core';

/**
 * Optional image that fills its host. When the path is empty or the image fails to load,
 * shows a gradient instead, with a large number when there is one.
 */
@Component({
  selector: 'app-media-image',
  templateUrl: './media-image.html',
  host: { class: 'block overflow-hidden @container' },
})
export class MediaImage {
  /** Path relative to `public/`, or empty. */
  readonly src = input<string>('');
  /** Number shown on the fallback (season or episode number); none for a series. */
  readonly number = input<number>();
  /** Empty by default: the surrounding text usually names the content already. */
  readonly alt = input<string>('');
  /** Load eagerly (above the fold) instead of lazily. */
  readonly eager = input<boolean>(false);

  /** Resets whenever `src` changes. */
  protected readonly failed = linkedSignal({ source: this.src, computation: () => false });

  protected readonly showImage = computed(() => this.src().trim() !== '' && !this.failed());

  /** Slightly different hue per number: navy, violet and a touch of red. */
  protected readonly hue = computed(() => 220 + (((this.number() ?? 0) * 37) % 140));
}
