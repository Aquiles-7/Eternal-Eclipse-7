import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

/** Full Drive file link, capturing the file ID. */
export const DRIVE_LINK_PATTERN = /^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)(?:[/?]|$)/;

/** Returns the Drive file ID of a link, or `null` when the link is empty or invalid. */
export function extractDriveId(link: string | null | undefined): string | null {
  return DRIVE_LINK_PATTERN.exec(link?.trim() ?? '')?.[1] ?? null;
}

/**
 * Embedded video player. The only place that knows about the video provider (Google Drive)
 * and the only one allowed to trust a resource URL.
 */
@Component({
  selector: 'app-video-player',
  templateUrl: './video-player.html',
  host: { class: 'block' },
})
export class VideoPlayer {
  private readonly sanitizer = inject(DomSanitizer);

  readonly driveLink = input.required<string>();
  readonly title = input.required<string>();

  protected readonly embedUrl = computed<SafeResourceUrl | null>(() => {
    const id = extractDriveId(this.driveLink());
    // Safe: `id` only contains [A-Za-z0-9_-], so the URL cannot point anywhere else.
    return id
      ? this.sanitizer.bypassSecurityTrustResourceUrl(`https://drive.google.com/file/d/${id}/preview`)
      : null;
  });
}
