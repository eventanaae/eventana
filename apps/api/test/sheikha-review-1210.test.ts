import { describe, it, expect } from 'vitest';
import { isDeclineBurst, themesNamedIn, asksForPhotos, ACTIVITIES_Q, CATALOG_TEXT, AWAY_SALES_RULES } from '../src/domain/sheikhaCustomer.js';

describe('Sheikha review fixes (10 Dec)', () => {
  it('a correction is not a decline; a bare «لا / no» declines only in 1–3 words', () => {
    expect(isDeclineBurst(['لا أقصد السبت'])).toBe(false);
    expect(isDeclineBurst(['no I mean the silver one'])).toBe(false);
    expect(isDeclineBurst(['لا يعني الحفلة الصبح'])).toBe(false);
    expect(isDeclineBurst(['لا الحفلة بتكون في البيت'])).toBe(false);
    expect(isDeclineBurst(['لا شكرا'])).toBe(true);
    expect(isDeclineBurst(['no'])).toBe(true);
    expect(isDeclineBurst(['ما نبي شكرا حبيبتي الغالية'])).toBe(true);
  });
  it('skips a theme right after a negation', () => {
    expect(themesNamedIn('بدون فروزن')).toEqual([]);
    expect(themesNamedIn('مو باربي، ابي يونيكورن')).toEqual(['unicorn']);
    expect(themesNamedIn('without the frozen theme')).toEqual([]);
    expect(themesNamedIn('frozen please')).toEqual(['frozen']);
  });
  it('a photo booth / photographer is not a photo request', () => {
    expect(asksForPhotos('do you have a photo booth?')).toBe(false);
    expect(asksForPhotos('عندكم مصور؟')).toBe(false);
    expect(asksForPhotos('عندكم فوتو بوث')).toBe(false);
    expect(asksForPhotos('send me photos please')).toBe(true);
    expect(asksForPhotos('عندج صور؟')).toBe(true);
  });
  it('spots an activities burst', () => {
    expect(ACTIVITIES_Q.test('عندكم ورشة اساور؟')).toBe(true);
    expect(ACTIVITIES_Q.test('slime workshop price')).toBe(true);
    expect(ACTIVITIES_Q.test('شو الباقات')).toBe(false);
  });
  it('never says Tabby is on the booking link (rule 6x)', () => {
    const all = [CATALOG_TEXT, AWAY_SALES_RULES].join('\n'); // audit 11 Dec: AWAY_SALES_RULES is a string — no spread
    const TABBY_ON_LINK = /split (it )?with Tabby|على تابي أو تمارا|تابي أو تمارا»/;
    expect(all).not.toMatch(TABBY_ON_LINK);
    // the check really reads the rules: a planted line is caught
    expect([CATALOG_TEXT, `${AWAY_SALES_RULES}\nsplit it with Tabby on the link`].join('\n')).toMatch(TABBY_ON_LINK);
    expect(CATALOG_TEXT).toMatch(/Tamara on the link; for Tabby, Marsha sends a Tabby link/);
  });
});
