import { describe, it, expect } from 'vitest';
import { formatPackageEn } from '../src/domain/sheikhaCustomer.js';

describe('English package text (owner, 9 Dec: the cards are Arabic only)', () => {
  it('formats a package from the catalogue', () => {
    const t = formatPackageEn({ id: 'bronze', price_fils: 359900, items: ['2 Clowns', 'Main Balloon Backdrop'] });
    expect(t).toBe('🥉 Bronze package: AED 3,599 (4 hours)\n✨ 2 Clowns\n✨ Main Balloon Backdrop');
    expect(formatPackageEn({ id: 'golden', price_fils: 599900, items: [] }).startsWith('🥇 Golden package: AED 5,999')).toBe(true);
  });
});

import { DIRECT_Q_RE, priceDependsAnswer } from '../src/domain/sheikhaCustomer.js';
describe('a direct question gets a direct answer (owner, 9 Dec)', () => {
  it('spots direct questions', () => {
    for (const t of ['How much it will cost me and what is included in the package?', 'كم السعر', 'شو تشمل الباقة', 'what is included']) expect(DIRECT_Q_RE.test(t)).toBe(true);
    for (const t of ['The first one please', 'With the balloon', 'Am in love 🥰', 'عندكم حلوين']) expect(DIRECT_Q_RE.test(t)).toBe(false);
  });
  it('answers with the price depending on the package', () => {
    expect(priceDependsAnswer(true)).toContain('3 باقات');
    expect(priceDependsAnswer(false)).toContain('The price depends on the package');
  });
});

import { PROPOSAL_RE } from '../src/domain/sheikhaCustomer.js';
describe('custom events go to Marsha for a proposal (owner, 9 Dec)', () => {
  it('spots a custom event request', () => {
    expect(PROPOSAL_RE.test('الغالية نحن عدنا يوم رياضي للبنات … تقريبا 200 بنت في اليوم الواحد')).toBe(true);
    expect(PROPOSAL_RE.test('We need a fun day for our school')).toBe(true);
    expect(PROPOSAL_RE.test('How much is the Bow Theme party')).toBe(false);
    expect(PROPOSAL_RE.test('عندكم الباقة الفضية يوم 12؟')).toBe(false);
  });
});

import { HUMAN_RE } from '../src/domain/sheikhaCustomer.js';
describe('a customer afraid of AI (owner, 9 Dec)', () => {
  it('is spotted in Arabic too', () => {
    for (const t of ['انتي مب AI?', 'لان هذا موضوع ال AI يخوفني']) expect(HUMAN_RE.test(t)).toBe(true);
    for (const t of ['Bow theme please', 'عندكم باب الهاوس؟', 'said it to Aisha']) expect(HUMAN_RE.test(t)).toBe(false);
  });
});
