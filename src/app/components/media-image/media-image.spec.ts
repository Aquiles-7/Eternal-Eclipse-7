import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MediaImage } from './media-image';

describe('MediaImage', () => {
  function render(src: string, number = 7): ComponentFixture<MediaImage> {
    const fixture = TestBed.createComponent(MediaImage);
    fixture.componentRef.setInput('src', src);
    fixture.componentRef.setInput('number', number);
    fixture.detectChanges();
    return fixture;
  }

  function element(fixture: ComponentFixture<MediaImage>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the image when there is a path', () => {
    const img = element(render('images/seasons/s02.webp')).querySelector('img');
    expect(img?.getAttribute('src')).toBe('images/seasons/s02.webp');
    expect(img?.getAttribute('loading')).toBe('lazy');
    expect(img?.getAttribute('alt')).toBe('');
  });

  it.each(['', '   '])('shows the gradient with the number for %j', (src) => {
    const host = element(render(src, 12));
    expect(host.querySelector('img')).toBeNull();
    expect(host.querySelector('[data-fallback]')?.textContent?.trim()).toBe('12');
  });

  it('shows the gradient alone when there is no number', () => {
    const fixture = TestBed.createComponent(MediaImage);
    fixture.componentRef.setInput('src', '');
    fixture.detectChanges();
    const fallback = element(fixture).querySelector('[data-fallback]');
    expect(fallback).not.toBeNull();
    expect(fallback?.textContent?.trim()).toBe('');
  });

  it('falls back to the gradient when the image fails to load', () => {
    const fixture = render('images/missing.webp', 3);
    element(fixture).querySelector('img')?.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(element(fixture).querySelector('img')).toBeNull();
    expect(element(fixture).querySelector('[data-fallback]')?.textContent?.trim()).toBe('3');
  });

  it('tries again when the path changes', () => {
    const fixture = render('images/missing.webp');
    element(fixture).querySelector('img')?.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    fixture.componentRef.setInput('src', 'images/other.webp');
    fixture.detectChanges();
    expect(element(fixture).querySelector('img')?.getAttribute('src')).toBe('images/other.webp');
  });

  it('loads eagerly when asked', () => {
    const fixture = TestBed.createComponent(MediaImage);
    fixture.componentRef.setInput('src', 'images/a.webp');
    fixture.componentRef.setInput('number', 1);
    fixture.componentRef.setInput('eager', true);
    fixture.detectChanges();
    expect(element(fixture).querySelector('img')?.getAttribute('loading')).toBe('eager');
  });
});
