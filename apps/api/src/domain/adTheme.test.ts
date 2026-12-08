import { describe, it, expect } from 'vitest';
import { adThemeName } from './sheikhaCustomer.js';
import { parseInbound, UNREADABLE_MSG, AD_ENQUIRY } from '../integrations/whatsapp.js';

const wrap = (m: object) => ({ entry: [{ changes: [{ value: { messages: [{ id: 'w1', from: '971500000000', ...m }], contacts: [] } }] }] });

describe('ad theme replies (owner, 8 Dec)', () => {
  it('reads the theme from the ad headline', () => {
    expect(adThemeName('الباقة الذهبية بثيم الفيونكة 🎀')).toEqual({ ar: 'ثيم الفيونكة 🎀', en: 'Bow theme' });
    expect(adThemeName('ثيم الحورية 🧜‍♀️')?.ar).toBe('ثيم الحورية');
    expect(adThemeName('قولي إنج تبين إيفنتانا 💗')).toBeNull();
  });
  it('marks messages WhatsApp could not show us', () => {
    expect(parseInbound(wrap({ type: 'unsupported', errors: [{ code: 131051 }] }))[0].text).toBe(UNREADABLE_MSG);
    expect(parseInbound(wrap({ type: 'text', referral: { headline: 'x' } }))[0].text).toBe(AD_ENQUIRY);
    expect(parseInbound(wrap({ type: 'reaction', reaction: { emoji: '❤️' } }))[0].text).toBe('');
    expect(parseInbound(wrap({ type: 'text', text: { body: 'hi' } }))[0].text).toBe('hi');
  });
});
