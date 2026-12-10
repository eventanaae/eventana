import { describe, expect, it } from 'vitest';
import { ACK_RE, PROMISE_RE, SHEET_OR_LINK_RE, promiseDue } from '../src/domain/promiseFollowup.js';

// 10 Dec, 6:53 PM Dubai
const at = new Date('2026-12-10T14:53:00Z');
const hours = (d: Date) => (d.getTime() - at.getTime()) / 3600000;

describe('promise follow-up timing (owner, 10 Dec)', () => {
  it('next week → a week later', () => {
    const t = 'حبيبتي عادي ارد  عليج الاسبوع الياي وحتى لو راح العرض مو مشكله';
    expect(PROMISE_RE.test(t)).toBe(true);
    expect(hours(promiseDue(t, at))).toBe(168);
  });
  it('after a few days → 3 days; after 2 days → 2 days', () => {
    expect(hours(promiseDue('برد عليج بعد كم يوم', at))).toBe(72);
    expect(hours(promiseDue('بخبرج بعد يومين', at))).toBe(48);
  });
  it('tomorrow stays tomorrow', () => {
    expect(promiseDue('بأكد لك باجر', at).toISOString()).toBe('2026-12-11T07:00:00.000Z');
  });
  it('«حاضر» after the info sheet counts, 2 hours later', () => {
    expect(ACK_RE.test('حاضر')).toBe(true);
    expect(ACK_RE.test('تمام قلبي')).toBe(true);
    expect(ACK_RE.test('حاضر بس كم السعر؟')).toBe(false);
    expect(SHEET_OR_LINK_RE.test('تمام حبيبتي 🤍 عشان نثبت لج الحجز:\nالاسم الثنائي:')).toBe(true);
    expect(hours(promiseDue('بعد ساعتين', at))).toBeCloseTo(130 / 60);
  });
});

describe('promise words are whole words (audit 11 Dec)', () => {
  it('parts of other words and one-line questions are not promises', async () => {
    const { isPromise } = await import('../src/domain/promiseFollowup.js');
    expect(isPromise('الطاولة، مال الطعام، والتجهيزات الطاولة بتكون من ضمن الباكدج أو لا.')).toBe(false);
    expect(isPromise('بشوفكم بالحفلة')).toBe(false);
    expect(isPromise('بفكرة الثيم حلوة')).toBe(false);
    expect(isPromise('بحجز التاريخ؟')).toBe(false);
    expect(isPromise('اليوم بكمل الدفع وباكد لك')).toBe(true);
    expect(isPromise('تمام بأكد عليج ان شاء الله')).toBe(true);
    expect(isPromise('بطرشلج الموقع بعدين')).toBe(true);
    expect(isPromise("ok I'll pay tonight")).toBe(true);
  });
  it('a price in our message is not an info sheet or link', () => {
    expect(SHEET_OR_LINK_RE.test('حبيبتي المجموع لازم يكون 3,399 درهم بدون أي رسوم 💕 خليني أشوف وبرد عليج')).toBe(false);
    expect(SHEET_OR_LINK_RE.test('https://pay.ziina.com/x')).toBe(true);
  });
});
