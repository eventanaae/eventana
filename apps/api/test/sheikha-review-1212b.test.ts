/**
 * Owner-requested full review of Sheikha (12 Dec), part 2: same-day parties and the fixed replies.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool.js';
import {
  dateLoad, isSameDayPartyAsk, sameDayLine, themesNamedIn, themeDisplayName, askedThemeName, isBarePhotoAsk,
  MAIN_STAND_Q, OTHER_STAND_RE, LANG_ASK_RE, AWAY_SALES_RULES, burstQuestion,
} from '../src/domain/sheikhaCustomer.js';

const P = '971500098802';
afterAll(async () => { await pool.query(`DELETE FROM whatsapp_messages WHERE wa_message_id LIKE 'rev1212b-%'`).catch(() => {}); });

describe('no same-day parties (owner, 12 Dec: «مايستوي حفله نفس اليوم مانقدر»)', () => {
  it('check_date says today can never be booked', async () => {
    const now = new Date('2026-12-12T09:00:00Z'); // 1 PM Dubai
    const r = await dateLoad('2026-12-12', now);
    expect(r.full).toBe(true);
    expect(r.sameDay).toBe(true);
    expect(r.bookable).toBe(false);
    expect(r.error).toMatch(/same day/i);
    expect((await dateLoad('2026-12-11', now)).bookable).toBe(false);
    expect((await dateLoad('2026-12-13', now)).sameDay).toBeUndefined();
  });
  it('a «let me check» about a party today is replaced by the kind no, never escalated', () => {
    expect(isSameDayPartyAsk('Possibly berthday for today', 'Happy birthday to your little one. Let me check if we can do a party today and get back to you.', '')).toBe(true);
    expect(isSameDayPartyAsk('ممكن حفلة اليوم؟', 'لحظة حبيبتي', 'تبي حفلة اليوم')).toBe(true);
    expect(isSameDayPartyAsk('Can I send the address today?', 'Sure dear 💕', '')).toBe(false);
    expect(isSameDayPartyAsk('Possibly berthday for today', 'Unfortunately we can\'t do a party on the same day dear', '')).toBe(false);
    expect(sameDayLine(false, true)).toMatch(/^Happy birthday.*same day.*another date\?$/);
    expect(sameDayLine(true, false)).toContain('ما نقدر نسوي حفلة في نفس اليوم');
  });
  it('the rule is in the customer prompt', () => {
    expect(AWAY_SALES_RULES).toContain('NO SAME-DAY PARTIES');
  });
});

describe('theme names are whole words (findings 5, 14, 41)', () => {
  it('clock times, places and everyday words are not themes', () => {
    for (const t of ['وبغيت كل شي يكون جاهز الساعه 4', 'كم السعر لو الحفلة الساعة 4؟', 'جميرا بيتش', 'المناسبات', 'enough space', 'polo bear', 'بدون حوريه البحر', 'ما ابي حوريه'])
      expect(themesNamedIn(t)).toEqual([]);
    expect(askedThemeName('كم السعر لو الحفلة الساعة 4؟')).toBeNull();
  });
  it('real theme names still match', () => {
    expect(themesNamedIn('ابي ثيم السا')).toEqual(['frozen']);
    expect(themesNamedIn('الفروزن')).toEqual(['frozen']);
    expect(themesNamedIn('باو باترول')).toEqual(['paw patrol']);
    expect(themesNamedIn('ثيم الفضاء')).toEqual(['space']);
    expect(themesNamedIn('الولو')).toEqual(['Pearl']);
    expect(themesNamedIn('ابي ليلو')).toEqual(['stitch and lilo']);
    expect(themeDisplayName('Polo').ar).toBe('ثيم بولو');
    expect(askedThemeName('بكم ثيم الفيونكة')?.ar).toBe('ثيم الفيونكة 🎀');
  });
});

describe('fixed replies only for what they fit (findings 6, 25, 27)', () => {
  it('photos alone only for a bare photo request', () => {
    expect(isBarePhotoAsk('عندج صور؟')).toBe(true);
    expect(isBarePhotoAsk('Do you have pictures?')).toBe(true);
    expect(isBarePhotoAsk('looking to hire a full-size Woody or Buzz Lightyear mascot from Toy Story. Could you share pictures and your prices?')).toBe(false);
    expect(isBarePhotoAsk('كم سعره؟ وابي صور')).toBe(false);
  });
  it('a cake / kiosk stand or an arch is not the main stand', () => {
    const main = (t: string) => MAIN_STAND_Q.test(t) && !OTHER_STAND_RE.test(t);
    expect(main('عندكم ستاند كيك؟')).toBe(false);
    expect(main('How much is the burger stand?')).toBe(false);
    expect(main('كم سعر قوس البالونات')).toBe(false);
    expect(main('كم سعر الستاند؟')).toBe(true);
    expect(main('how much is the backdrop')).toBe(true);
  });
  it('asking for English keeps the full answer', () => {
    expect(LANG_ASK_RE.test('I cant understand ur package its in arabic')).toBe(true);
    expect(LANG_ASK_RE.test('In English')).toBe(true);
  });
  it('the upsell rule never ends with a question', () => {
    const r13 = AWAY_SALES_RULES.split('\n').find((r) => r.startsWith('13. '))!;
    expect(r13).not.toContain('تبين نضيف لج واحد منهم؟');
    expect(r13).toContain('NEVER PUSH');
  });
});

describe('a «.» after her question is answered with the whole burst (finding 15)', () => {
  it('joins her messages since our last reply', async () => {
    await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, line, created_at) VALUES
      ($1,'rev1212b-0','out','Hi dear 💕','0777', now() - interval '5 minutes'),
      ($1,'rev1212b-1','in','[photo]','0777', now() - interval '60 seconds'),
      ($1,'rev1212b-2','in','I want to know the price of this party please','0777', now() - interval '50 seconds'),
      ($1,'rev1212b-3','in','.','0777', now() - interval '40 seconds')`, [P]);
    const q = await burstQuestion({ phone: P, text: '.', messageId: 'rev1212b-3' } as any);
    expect(q).toContain('I want to know the price of this party please');
    expect(await burstQuestion({ phone: P, text: 'Hello', messageId: 'x' } as any)).toBe('Hello');
  });
});
