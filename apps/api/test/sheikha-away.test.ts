import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import { marshaAway, offerLinkFor, AWAY_SALES_RULES } from '../src/domain/sheikhaCustomer.js';

// Owner, 7 Dec: Sheikha sells to customers when Marsha is away (day off, night, or a customer waiting 30+ min).
describe('Sheikha covering for Marsha', () => {
  beforeAll(async () => {
    await pool.query(`INSERT INTO team_members (id, name, role) VALUES ('tm-marsha-away', 'Marsha', 'ops') ON CONFLICT (id) DO NOTHING`);
    await pool.query(`UPDATE team_members SET weekly_day_off = 2 WHERE id = 'tm-marsha-away'`);
  });
  afterAll(async () => { await pool.query(`DELETE FROM team_members WHERE id = 'tm-marsha-away'`); });

  it('is away on her day off and at night, not on a working afternoon', async () => {
    expect(await marshaAway(new Date('2026-12-08T10:00:00Z'))).toBe('day_off'); // Tue 14:00 Dubai
    expect(await marshaAway(new Date('2026-12-07T19:30:00Z'))).toBe('night'); // Mon 23:30 Dubai
    expect(await marshaAway(new Date('2026-12-07T03:00:00Z'))).toBe('night'); // Mon 07:00 Dubai
    expect(await marshaAway(new Date('2026-12-07T05:30:00Z'))).toBe('night'); // Mon 09:30 Dubai (owner: 10 to 10)
    expect(await marshaAway(new Date('2026-12-07T06:05:00Z'))).toBe('always'); // Mon 10:05 Dubai
    expect(await marshaAway(new Date('2026-12-07T10:00:00Z'))).toBe('always'); // Mon 14:00 Dubai
  });

  it('never makes a link for an unknown package or theme, and never with a discount', async () => {
    expect((await offerLinkFor({ celebrationType: 'kids', packageId: 'no-such-package' })).error).toMatch(/no package/);
    expect((await offerLinkFor({ celebrationType: 'kids' })).error).toMatch(/pick a package/);
    expect(AWAY_SALES_RULES).toMatch(/Never any other discount/);
    expect(AWAY_SALES_RULES).toMatch(/Eventana Exclusive/);
  });
});

describe("the owner's selling script (7 Dec)", () => {
  it('has the owner theme list in Arabic and English, with the AED 800 new-theme fee', async () => {
    const m = await import('../src/domain/sheikhaCustomer.js');
    expect(m.THEME_LIST_AR).toContain('Power Puff Girls');
    expect(m.THEME_LIST_AR).toContain('800 درهم');
    expect(m.THEME_LIST_EN).toContain('AED 800');
    expect(m.THEME_LIST_EN).not.toMatch(/[؀-ۿ]/);
    expect(m.NEW_THEME_FILS).toBe(80_000);
    expect(m.PACKAGE_PHOTOS).toHaveLength(3);
  });
  it('offers no delivery discount until the owner sets the amount', async () => {
    const m = await import('../src/domain/sheikhaCustomer.js');
    await pool.query(`DELETE FROM settings WHERE key = 'away_delivery_discount_pct'`);
    expect(await m.deliveryDiscountPct()).toBe(null);
    expect((await m.offerLinkFor({ celebrationType: 'kids', packageId: 'bronze', deliveryDiscount: true, emirate: 'Dubai' })).error).toMatch(/not set/);
  });
});

describe('Sheikha learns from how Marsha answered (owner, 7 Dec)', () => {
  it('recognises the kind of question', async () => {
    const m = await import('../src/domain/sheikhaCustomer.js');
    expect(m.intentsOf('راعيني في سعر')).toContain('discount');
    expect(m.intentsOf('شو الباكجات اللي عندكم')).toContain('packages');
    expect(m.intentsOf('May I know the price of delivery to Al ain?')).toEqual(['delivery', 'price']);
    expect(m.intentsOf('تمام')).toEqual([]);
  });
});

describe('theme photos (owner, 7 Dec)', () => {
  it('finds real photos for a theme by name', async () => {
    const m = await import('../src/domain/sheikhaCustomer.js');
    expect(m.themePhotoUrls('Hello Kitty')).toHaveLength(4);
    expect(m.themePhotoUrls('hello kitty')[0]).toMatch(/library\/themes\/hello-kitty\/01\.jpg$/);
    expect(m.themePhotoUrls('Spider-Man')).toHaveLength(1);
    expect(m.themePhotoUrls('Bluey')).toEqual([]);
  });
});

describe('12-hour times (owner, 7 Dec)', () => {
  it('writes times 12-hour and leaves the rest alone', async () => {
    const { to12h } = await import('../src/domain/staffDays.js');
    expect(to12h('everything ready by 18:00 at the latest')).toBe('everything ready by 6:00 PM at the latest');
    expect(to12h('18:00 to 22:00')).toBe('6:00 PM to 10:00 PM');
    expect(to12h('reminder at 09:30 and 12:00')).toBe('reminder at 9:30 AM and 12:00 PM');
    expect(to12h('00:15')).toBe('12:15 AM');
    expect(to12h('at 10:00 AM')).toBe('at 10:00 AM');
    expect(to12h('EV-2026-0279, receipt 1753, +971 50 113 5815')).toBe('EV-2026-0279, receipt 1753, +971 50 113 5815');
    expect(to12h('https://maps.google.com/?q=24.08,55.73')).toBe('https://maps.google.com/?q=24.08,55.73');
    expect(to12h('التيم بيوصل الساعة ٤ وكل شي جاهز ٥:٣٠ المسا، الساعة بـ ٦٠٠ درهم')).toBe('التيم بيوصل الساعة 4 وكل شي جاهز 5:30 المسا، الساعة بـ 600 درهم');
    expect(to12h('من ١٨:٠٠ لين ٢٢:٠٠')).toBe('من 6:00 PM لين 10:00 PM');
  });
});

describe('three parties a day (owner, 7 Dec)', () => {
  it('reports a bad date and caps at 3', async () => {
    const m = await import('../src/domain/sheikhaCustomer.js');
    expect(m.MAX_PARTIES_PER_DAY).toBe(3);
    expect((await m.dateLoad('12/12')).error).toMatch(/YYYY-MM-DD/);
    const r = await m.dateLoad('2031-01-01');
    expect(r.parties).toBe(0);
    expect(r.full).toBe(false);
  });
});

describe('photos never go without words (owner, 7 Dec)', () => {
  it('adds a line in the customer language', async () => {
    const { picturesLine } = await import('../src/domain/sheikhaCustomer.js');
    expect(picturesLine('كم الباقات؟')).toContain('أمري شو حابة');
    expect(picturesLine('how much are the packages?')).toContain('Which one do you like');
    expect(picturesLine('قبل سويتو ثيم ستيتش؟', true)).toBe('هذي من حفلاتنا 💕 أمري شو حابة؟');
  });
});

describe('Polo theme fee (owner, 7 Dec)', () => {
  it('is AED 1,200', async () => {
    const { THEME_SURCHARGE_FILS } = await import('../src/domain/sheikhaCustomer.js');
    expect(THEME_SURCHARGE_FILS.t3).toBe(120_000);
  });
});

describe('link words (owner, 7 Dec)', () => {
  it('says booking confirmation link, never payment link', async () => {
    const { linkWords } = await import('../src/domain/sheikhaCustomer.js');
    expect(linkWords('لينك الدفع: https://x')).toBe('لينك تأكيد الحجز: https://x');
    expect(linkWords('هذا لنك الدفع')).toBe('هذا لينك تأكيد الحجز');
    expect(linkWords('Here is the payment link')).toBe('Here is the booking confirmation link');
  });
});

describe('audit 8 Dec fixes', () => {
  it('keeps 12-hour times as they are and converts only clear 24-hour ones', async () => {
    const { to12h } = await import('../src/domain/staffDays.js');
    expect(to12h('كل شي جاهز 5:30')).toBe('كل شي جاهز 5:30');
    expect(to12h('الساعة 6:00 م')).toBe('الساعة 6:00 م');
    expect(to12h('من 18:00 لين 22:00')).toBe('من 6:00 PM لين 10:00 PM');
  });
  it('lets the customer-facing database tool read catalogue tables only', async () => {
    const { customerSafeSql } = await import('../src/domain/sheikhaCustomer.js');
    const run = async () => 'OK';
    expect(await customerSafeSql('SELECT id, price_fils FROM services', run)).toBe('OK');
    expect(await customerSafeSql('SELECT * FROM customers', run)).toMatch(/only the catalogue/);
    expect(await customerSafeSql('SELECT s.id FROM services s JOIN events e ON true', run)).toMatch(/not: events/);
  });
  it('never says a wrong date is free', async () => {
    const { dateLoad } = await import('../src/domain/sheikhaCustomer.js');
    expect((await dateLoad('2026-02-30')).error).toMatch(/real date/);
  });
});

describe('package question fast reply (owner, 8 Dec)', () => {
  it('recognises a general package or price question', async () => {
    const { PACKAGES_Q } = await import('../src/domain/sheikhaCustomer.js');
    for (const t of ['على كم الباقه؟', 'كم اسعار الباقات؟', 'Hello! Can I get more info on this?', 'packages?', 'how much are the packages', 'الباقات', 'و شو البكجات المتوفرة', 'what packages do you have', 'الباقات المتوفرة عندكم؟']) expect(PACKAGES_Q.test(t)).toBe(true);
    for (const t of ['متى بيوصل التيم؟', 'ابي ثيم ستيتش', 'شكرا', 'شو الثيمات المتوفرة للأولاد']) expect(PACKAGES_Q.test(t)).toBe(false);
  });
});

describe('theme only (owner, 8 Dec)', () => {
  it('spots the question and the answer is in parts', async () => {
    const { THEME_ONLY_Q, THEME_ONLY_AR, AWAY_SALES_RULES } = await import('../src/domain/sheikhaCustomer.js');
    for (const t of ['تسسون بس ثيم بدون باقات؟', 'تسوون ثيم بدون باقة؟', 'بس الثيم', 'theme only please', 'do you do just theme?']) expect(THEME_ONLY_Q.test(t)).toBe(true);
    for (const t of ['كم اسعار الباقات؟', 'ابي ثيم ستيتش', 'شو الثيمات المتوفرة']) expect(THEME_ONLY_Q.test(t)).toBe(false);
    expect(THEME_ONLY_AR.split('\n\n').length).toBeGreaterThanOrEqual(5);
    expect(String(AWAY_SALES_RULES)).toContain('1,650');
  });
});
