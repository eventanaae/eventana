import { describe, it, expect } from 'vitest';
import { cardFor } from '../src/domain/sheikhaCustomer.js';

describe('English package cards (owner, 9 Dec)', () => {
  it('swaps a package card for its English version', () => {
    expect(cardFor('https://eventanauae.com/packages/bronze.jpg', true)).toBe('https://eventanauae.com/packages/bronze-en.jpg');
    expect(cardFor('https://eventanauae.com/packages/bronze.jpg', false)).toBe('https://eventanauae.com/packages/bronze.jpg');
    expect(cardFor('https://eventanauae.com/packages/spa.jpg', true)).toBe('https://eventanauae.com/packages/spa.jpg');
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

import { OFFER_RE } from '../src/domain/sheikhaCustomer.js';
describe('a yes to our offer is answered (owner, 9 Dec)', () => {
  it('spots an offer', () => {
    expect(OFFER_RE.test("Dear, I can send you all the package details in English if that's easier 💕")).toBe(true);
    expect(OFFER_RE.test('Thank you dear 💕')).toBe(false);
  });
});

import { themeDisplayName, catalogOrderTexts } from '../src/domain/sheikhaCustomer.js';
import { parseInbound, CATALOG_ORDER } from '../src/integrations/whatsapp.js';
describe('a catalogue order gets the approved reply (owner, 9 Dec)', () => {
  it('reads a catalogue order', () => {
    const body = { entry: [{ changes: [{ value: { contacts: [], messages: [{ from: '971566433000', id: 'w1', type: 'order', order: { catalog_id: 'c', product_items: [{ product_retailer_id: 'kpop-demon-hunter', quantity: 1 }] } }] } }] }] };
    expect(parseInbound(body)[0].text).toBe(`${CATALOG_ORDER} kpop-demon-hunter`);
  });
  it('names the theme and offers the stand alone', () => {
    expect(themeDisplayName('kpop demon hunter').ar).toBe('ثيم كيبوب');
    const t = catalogOrderTexts(themeDisplayName('kpop demon hunter'), true);
    expect(t.intro).toContain('نقدر نسوي لكم ثيم كيبوب على الباقة اللي تختارينها');
    expect(t.line).toContain('1,650');
  });
});

import { closeKind } from '../src/domain/sheikhaCustomer.js';
describe('«الغالية» is not «expensive» (owner, 9 Dec)', () => {
  it('reads a thank-you as no goodbye', () => {
    expect(closeKind(['مشكورة الغالية', 'ما تقصرين'])).toBe(null);
    expect(closeKind(['بس لا الأسعار وااايد غاليه'])).toBe('goodbye');
  });
});

import { REFUND_RE } from '../src/domain/sheikhaCustomer.js';
describe('refund messages go to the team (owner, 9 Dec)', () => {
  it('spots refund messages', () => {
    for (const t of ['I need the refund receipt', 'Regarding the face painting you will refund the amount ?', 'متى الريفاند؟', 'بغيت استرجاع المبلغ']) expect(REFUND_RE.test(t)).toBe(true);
    for (const t of ['How much is the Bow theme', 'عندكم الباقة الفضية؟']) expect(REFUND_RE.test(t)).toBe(false);
  });
});
