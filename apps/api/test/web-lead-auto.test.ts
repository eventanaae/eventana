import { describe, expect, it } from 'vitest';
import { firstName, langFor, leadLine, WEB_REPLY_BODIES } from '../src/domain/webLeadAuto.js';

describe('website lead first message (owner, 7 Dec)', () => {
  it('picks Arabic for Arabic names and English otherwise', () => {
    expect(langFor('دلال علي')).toBe('ar');
    expect(langFor('Lisa')).toBe('en');
    expect(langFor('Shouq', 'أبي حفلة')).toBe('ar');
  });
  it('uses the first name only, without direction marks', () => {
    expect(firstName('‏Maryam Alnaqbi')).toBe('Maryam');
  });
  it('carries theme, date and price when they picked items', () => {
    const ar = leadLine('cart', 'ar', { theme: 'Disney Princess', date: '2026-12-27', price: 3979 });
    expect(ar).toContain('Disney Princess');
    expect(ar).toContain('3,979');
    const en = leadLine('cart', 'en', { theme: 'Frozen', date: '2026-12-27', price: 6579 });
    expect(en).toContain('27 December');
    expect(en).toContain('AED 6,579');
  });
  it('asks only the occasion and the date when nothing was picked (owner, 7 Dec: may not be a kids party)', () => {
    expect(leadLine('account', 'ar')).toBe('شو المناسبة ومتى التاريخ؟');
    expect(leadLine('form', 'en')).toContain("What's the occasion and the date?");
    expect(leadLine('form', 'en')).not.toContain('kids');
  });
  it('never puts line breaks in a template parameter, and the bodies have two variables', () => {
    for (const k of ['form', 'account'] as const) for (const l of ['ar', 'en'] as const) expect(leadLine(k, l)).not.toMatch(/[\r\n\t]/);
    for (const l of ['ar', 'en'] as const) expect(WEB_REPLY_BODIES[l].text.match(/\{\{\d\}\}/g)).toEqual(['{{1}}', '{{2}}']);
  });
});
