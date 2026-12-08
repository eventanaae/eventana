import { test, expect } from 'vitest';
import { themePhotoUrls, themesNamedIn, isDesignPhoto } from '../src/domain/sheikhaCustomer.js';

test('Moana sends the owner-approved design (8 Dec)', () => {
  expect(themesNamedIn('ابا اشوف موانا')).toEqual(['moana']);
  expect(themePhotoUrls('moana')).toEqual(['https://eventanauae.com/themes/moana.jpg']);
  expect(themePhotoUrls('Moana')).toEqual(['https://eventanauae.com/themes/moana.jpg']);
  expect(isDesignPhoto('https://eventanauae.com/themes/moana.jpg')).toBe(true);
  expect(isDesignPhoto(themePhotoUrls('mermaid')[0]!)).toBe(false);
});
