import { describe, it, expect } from 'vitest';
import { themesNamedIn, themePhotoUrls } from '../src/domain/sheikhaCustomer.js';

describe('theme names as customers write them (owner, 8 Dec)', () => {
  it('maps Arabic and English names to the library', () => {
    expect(themesNamedIn('ستيتش')).toEqual(['stitch and lilo']);
    expect(themesNamedIn('الحورية و فروزن')).toEqual(['frozen', 'mermaid']);
    expect(themesNamedIn('hello kitty please')).toEqual(['hello kitty']);
    expect(themesNamedIn('سبايدر مان')).toEqual(['spider man']);
    expect(themesNamedIn('تخيلي الحفلة')).toEqual([]);
    expect(themesNamedIn('إذا في صور للقيم افضل')).toEqual([]);
    for (const k of themesNamedIn('باربي')) expect(themePhotoUrls(k).length).toBeGreaterThan(0);
  });
});

import { asksForPhotos } from '../src/domain/sheikhaCustomer.js';
describe('a photo they send is not a photo request (owner, 8 Dec)', () => {
  it('ignores the [photo] placeholder', () => {
    expect(asksForPhotos('[photo]')).toBe(false);
    expect(asksForPhotos('[photo] We have this machine')).toBe(false);
    expect(asksForPhotos('can you send photos?')).toBe(true);
    expect(asksForPhotos('طرشيلي صور')).toBe(true);
  });
});
