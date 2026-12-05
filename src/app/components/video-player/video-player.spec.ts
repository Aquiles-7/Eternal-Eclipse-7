import { TestBed } from '@angular/core/testing';
import { VideoPlayer, extractDriveId } from './video-player';

describe('extractDriveId', () => {
  it.each([
    ['https://drive.google.com/file/d/1AbC-d_9/view', '1AbC-d_9'],
    ['https://drive.google.com/file/d/1AbC-d_9/view?usp=sharing', '1AbC-d_9'],
    ['https://drive.google.com/file/d/1AbC-d_9/preview', '1AbC-d_9'],
    ['https://drive.google.com/file/d/1AbC-d_9?usp=sharing', '1AbC-d_9'],
    ['https://drive.google.com/file/d/1AbC-d_9', '1AbC-d_9'],
    ['  https://drive.google.com/file/d/1AbC-d_9/view  ', '1AbC-d_9'],
  ])('extracts the ID from %s', (link, id) => {
    expect(extractDriveId(link)).toBe(id);
  });

  it.each([
    '',
    null,
    undefined,
    'not a link',
    'http://drive.google.com/file/d/abc/view',
    'https://evil.com/file/d/abc/view',
    'https://drive.google.com.evil.com/file/d/abc/view',
    'https://drive.google.com/open?id=abc',
    'https://drive.google.com/file/d/',
    'https://drive.google.com/file/d/abc"onload="x/view',
    'https://drive.google.com/file/d/abc%2F..%2F/view',
  ])('returns null for %j', (link) => {
    expect(extractDriveId(link)).toBeNull();
  });
});

describe('VideoPlayer', () => {
  function render(driveLink: string): HTMLElement {
    const fixture = TestBed.createComponent(VideoPlayer);
    fixture.componentRef.setInput('driveLink', driveLink);
    fixture.componentRef.setInput('title', 'Serie - S01E01');
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('embeds the Drive preview of a valid link', () => {
    const iframe = render('https://drive.google.com/file/d/abc123/view?usp=sharing').querySelector(
      'iframe',
    );
    expect(iframe?.getAttribute('src')).toBe('https://drive.google.com/file/d/abc123/preview');
    expect(iframe?.getAttribute('allow')).toBe('autoplay; fullscreen');
    expect(iframe?.hasAttribute('allowfullscreen')).toBe(true);
    expect(iframe?.title).toContain('Serie - S01E01');
  });

  it.each(['', 'https://example.com/video.mp4'])(
    'shows "Episodio no disponible" for %j',
    (link) => {
      const element = render(link);
      expect(element.querySelector('iframe')).toBeNull();
      expect(element.textContent).toContain('Episodio no disponible');
    },
  );
});
