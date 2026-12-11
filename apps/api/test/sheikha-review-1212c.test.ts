/**
 * Owner-requested full review of Sheikha (12 Dec), part 3: links, payments, follow-ups, reminders, Instagram.
 */
import { describe, expect, it } from 'vitest';
import { offerLinkFor, recentPaymentFor, CATALOG_TEXT, AWAY_SALES_RULES } from '../src/domain/sheikhaCustomer.js';
import { isListReminder, staffHoursSlot } from '../src/domain/sheikha.js';
import { messageText } from '../src/domain/instagram.js';

describe('adult tables are never billed as kids tables (findings 1, 45)', () => {
  it('a non-kids link with tables-chairs is refused', async () => {
    const r = await offerLinkFor({ celebrationType: 'gender', services: [{ serviceId: 'tables-chairs', quantity: 2 }] }, '971500098803');
    expect(r.error).toMatch(/adult tables/);
    expect(r.link).toBeUndefined();
  });
  it('the adult tables price reads as totals per guest count (prices unchanged)', () => {
    expect(CATALOG_TEXT).toContain('up to 20 guests AED 2,200');
    expect(CATALOG_TEXT).toContain('21-30 guests 3,000');
    expect(CATALOG_TEXT).not.toContain('AED 100 a guest');
    expect(AWAY_SALES_RULES).toContain('ADULT tables & chairs have no item on the link yet');
  });
});

describe('payments (findings 38, 53)', () => {
  it('no payment found for an unknown number', async () => {
    expect(await recentPaymentFor('971500098899')).toBeNull();
  });
});

describe('reminders (findings 36, 37)', () => {
  it('a to-do list is recognised', () => {
    expect(isListReminder('To-do for today:\n- balloons\n- cake')).toBe(true);
    expect(isListReminder('Buy strawberries 🍓')).toBe(false);
  });
  it('a team reminder moves into Marsha\'s hours', async () => {
    expect((await staffHoursSlot('2026-12-17 09:00')).slice(-5)).toBe('10:00');
    expect((await staffHoursSlot('2026-12-17 23:30')).slice(-5)).toBe('10:00');
    expect((await staffHoursSlot('2026-12-17 23:30')).slice(0, 10) >= '2026-12-18').toBe(true);
  });
});

describe('Instagram keeps files and story mentions (finding 52)', () => {
  it('maps them to words', () => {
    expect(messageText({ attachments: [{ type: 'file', payload: {} }] })).toBe('[file]');
    expect(messageText({ attachments: [{ type: 'story_mention', payload: { url: 'https://lookaside.fbsbx.com/x' } }] })).toContain('mentioned us');
  });
});
