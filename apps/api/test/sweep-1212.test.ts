/** Nightly sweep 12 Dec 2026: the code causes behind the confirmed findings. */
import { describe, it, expect } from 'vitest';
import { BARE_ANSWER_RE, themePriceLine, themesNamedIn, tidyReplyStart, BUSINESS_EXTRA_RE } from '../src/domain/sheikhaCustomer.js';
import { addressEmirate, emirateClash } from '../src/domain/finance.js';
import { looksLikeSupplierAnswer } from '../src/domain/staffRelay.js';
import { JOBS } from '../src/domain/aiRuns.js';

describe('sweep 12 Dec: Sheikha customer rules', () => {
  it('a bare number answers our question, it is never a packages enquiry (…2915 «400»)', () => {
    for (const t of ['400', ' 15 ', '4,000', '12/12', '25 kids', '٤٠٠']) expect(BARE_ANSWER_RE.test(t)).toBe(true);
    for (const t of ['how much are the packages', 'بكم الباقات', '400 how much']) expect(BARE_ANSWER_RE.test(t)).toBe(false);
  });
  it('a hospital / Christmas food-station chat is an event chat', () => {
    const re = new RegExp(BUSINESS_EXTRA_RE, 'i');
    expect(re.test('live food stations for a Christmas Tree Lighting at American Hospital')).toBe(true);
  });
  it('«polo bear» is not the Polo theme (…6688)', () => {
    expect(themesNamedIn('ابا ثيم polo bear')).not.toContain('Polo');
    expect(themesNamedIn('ثيم بولو بير')).not.toContain('Polo');
    expect(themesNamedIn('ابي ثيم بولو')).toContain('Polo');
    expect(themesNamedIn('polo theme please')).toContain('Polo');
  });
  it('a price question about one theme gets a price in words (947 / 952)', () => {
    expect(themePriceLine('bow', false)).toMatch(/AED 1,650/);
    expect(themePriceLine('bow', true)).toMatch(/1,650 درهم/);
    expect(themePriceLine('Polo', false)).toMatch(/1,200 extra.*2,200/);
  });
  it('a reply never starts with an orphan «»» (1096)', () => {
    expect(tidyReplyStart('» 💕\n\n🎀 وللمدخل نقدر نضيف لج ستاند ترحيبي')).toBe('🎀 وللمدخل نقدر نضيف لج ستاند ترحيبي');
    expect(tidyReplyStart('نكتب «Boy or Girl?» على الخلفية 💕')).toBe('نكتب «Boy or Girl?» على الخلفية 💕');
  });
});

describe('sweep 12 Dec: emirate consistency', () => {
  it('reads the emirate an address ends with', () => {
    expect(addressEmirate('Musabeh farm, Ajban street, Sweihan, Abu Dhabi · Map: https://maps.app.goo.gl/x')).toBe('Abu Dhabi');
    expect(addressEmirate('Villa 28, Polo Homes, Arabian Ranches, Dubai · https://share.google/abc')).toBe('Dubai');
    expect(addressEmirate('Farm number 3, Masfut, Hatta')).toBeNull();
    expect(addressEmirate(null)).toBeNull();
  });
  it('flags a booked emirate that contradicts the address (EV-2026-0324)', () => {
    expect(emirateClash('Dubai', 'Musabeh farm, Ajban street, Sweihan, Abu Dhabi')).toBe('Abu Dhabi');
    expect(emirateClash('Alain', 'Villa 10, Al Yariyah, Al Ain')).toBeNull();
    expect(emirateClash('Dubai', 'Street 4, Villa 169, somewhere')).toBeNull();
  });
});

describe('sweep 12 Dec: staff relay', () => {
  it('chat with Marsha is never read as the answer to a supplier question (…6479)', () => {
    const o = { repliedToQuestion: false, staffTalking: false };
    expect(looksLikeSupplierAnswer('Of*', o)).toBe(false);
    expect(looksLikeSupplierAnswer('Thanks mash', o)).toBe(false);
    expect(looksLikeSupplierAnswer('Hi mash like if possible can u order table clothes', o)).toBe(false);
    expect(looksLikeSupplierAnswer('Yes take the 2, we can fix it', o)).toBe(true);
    expect(looksLikeSupplierAnswer('Yes take the 2, we can fix it', { ...o, staffTalking: true })).toBe(false);
    expect(looksLikeSupplierAnswer('ok', { ...o, repliedToQuestion: true })).toBe(true);
  });
});

describe('sweep 12 Dec: sheikha_hourly schedule', () => {
  it('lists its 3 real run times, so no «missed» rows between them', () => {
    const j = JOBS.find((x) => x.key === 'sheikha_hourly')!;
    expect(j.schedule).toEqual({ type: 'daily', times: ['10:13', '14:13', '18:13'] });
  });
});
