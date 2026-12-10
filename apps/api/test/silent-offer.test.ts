/** Owner, 7 Dec: the 3,499 offer 20 hours after a customer went quiet. */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, pool } from '../src/db/pool.js';
import { silentOfferCandidates, silentOfferText } from '../src/domain/silentOffer.js';

afterAll(async () => { await closePool(); });

async function chat(phone: string, msgs: Array<[string, string, number]>) {
  for (const [dir, body, hoursAgo] of msgs) {
    await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line, created_at)
      VALUES ($1, $2, $3, $4, $5, '0777', now() - ($6 || ' hours')::interval)`,
      [phone, `t-${phone}-${Math.random()}`, dir, body, dir === 'out' ? 'staff' : null, String(hoursAgo)]);
  }
}

describe('silent offer', () => {
  it('picks a kids enquiry that went quiet 20+ hours ago, by name, and skips the rest', async () => {
    const quiet = `9715${Math.floor(10000000 + Math.random() * 8e7)}`;
    const thanks = `9715${Math.floor(10000000 + Math.random() * 8e7)}`;
    const unanswered = `9715${Math.floor(10000000 + Math.random() * 8e7)}`;
    const baby = `9715${Math.floor(10000000 + Math.random() * 8e7)}`;
    const company = `9715${Math.floor(10000000 + Math.random() * 8e7)}`;
    const tooSoon = `9715${Math.floor(10000000 + Math.random() * 8e7)}`;
    const promised = `9715${Math.floor(10000000 + Math.random() * 8e7)}`;
    const dateFull = `9715${Math.floor(10000000 + Math.random() * 8e7)}`;
    const yesToQuestion = `9715${Math.floor(10000000 + Math.random() * 8e7)}`;
    const alAin = `9715${Math.floor(10000000 + Math.random() * 8e7)}`;
    const herPromise = `9715${Math.floor(10000000 + Math.random() * 8e7)}`;
    await chat(quiet, [['in', 'كم سعر الباقات؟', 21], ['out', 'هذي الباقات يا قلبي', 20.9]]);
    await chat(thanks, [['in', 'كم الباقة الذهبية', 22], ['out', '5,999 درهم', 21.9], ['in', 'شكرا', 21]]);
    await chat(unanswered, [['in', 'متوفر يوم 12؟', 21]]);
    await chat(baby, [['in', 'ابي استقبال مولود', 21], ['out', 'بشيك لج', 20.9]]);
    await chat(company, [['in', 'need a quote', 21], ['out', 'sure', 20.9]]);
    await chat(tooSoon, [['in', 'كم السعر', 5], ['out', 'تفضلي', 4.9]]);
    await chat(promised, [['in', 'تقدرون تسوون عربة سندريلا؟', 21], ['out', 'بشيك لج مع التيم وبرد عليج', 20.9]]);
    await chat(dateFull, [['in', 'متوفر يوم 12؟', 21], ['out', 'للأسف التاريخ فل حبيبتي، بس خليني أرجع أتأكد لج', 20.9]]);
    await chat(yesToQuestion, [['in', 'كم الذهبية', 22], ['out', '5,999 درهم، أطرش لج لينك تأكيد الحجز؟', 21.9], ['in', 'تمام', 21]]);
    // Audit 11 Dec: outside the free-delivery emirates, and her own open promise.
    await chat(alAin, [['in', 'وين موقعكم نحن العين', 21], ['out', 'Al Ain- 530', 20.9]]);
    await chat(herPromise, [['in', 'كم السعر', 22], ['out', '3,499 درهم', 21.9], ['in', 'شكرا', 21]]);
    await (await import('../src/domain/promiseFollowup.js')).ensurePromiseTable();
    await pool.query(`INSERT INTO ai_promise_followups (msg_id, phone, promise, said_at, due_at) VALUES ($1, $2, 'بأكد عليج', now() - interval '21 hours', now() + interval '1 day')`, [`t-pr-${herPromise}`, herPromise]);
    await pool.query(`INSERT INTO whatsapp_leads (phone, name, status) VALUES ($1, 'Fatima Ali', 'new'), ($2, 'ABC Trading LLC', 'new')`, [quiet, company]).catch(() => {});
    const list = await silentOfferCandidates();
    const ids = list.map((c) => c.phone);
    expect(ids).toContain(quiet);
    expect(ids).toContain(thanks);
    expect(ids).not.toContain(unanswered);
    expect(ids).not.toContain(baby);
    expect(ids).not.toContain(company);
    expect(ids).not.toContain(tooSoon);
    expect(ids).not.toContain(promised);
    expect(ids).not.toContain(dateFull);
    expect(ids).not.toContain(yesToQuestion);
    expect(ids).not.toContain(alAin);
    expect(ids).not.toContain(herPromise);
    expect(list.find((c) => c.phone === quiet)?.name).toBe('Fatima');
    expect(silentOfferText('ar', '')).toContain('هلا يا قلبي');
    expect(silentOfferText('ar', 'فاطمة')).toContain('3,499');
  });
});

describe('package offer (owner, 7 Dec)', () => {
  it('finds the package she asked about and prices it', async () => {
    const { askedPackage, packageOfferText } = await import('../src/domain/silentOffer.js');
    expect(askedPackage(['كم السعر', 'الباقة الذهبية شو فيها؟'])).toBe('golden');
    expect(askedPackage(['bronze?', 'and silver?'])).toBe('silver');
    expect(askedPackage(['ابي باقة السبا'])).toBe('spa');
    expect(askedPackage(['ثيم سبايدرمان'])).toBe(null);
    expect(askedPackage(['حفلة سباحة في البيت'])).toBe(null);
    expect(askedPackage(['انا فضيت الحين'])).toBe(null);
    expect(askedPackage(['الباقة الفضية كم؟'])).toBe('silver');
    expect(askedPackage(['movie night price?'])).toBe('movie');
    expect(packageOfferText('ar', '', 'spa')).toContain('5,499');
    expect(packageOfferText('ar', '', 'movie')).toContain('والتوصيل علينا، مجاني لكل الإمارات');
    expect(packageOfferText('ar', '', 'summer')).not.toContain('بدل');
    expect(askedPackage(['كم الباقات'])).toBe(null);
    const t = packageOfferText('ar', 'مريم', 'bronze');
    expect(t).toContain('هلا مريم');
    expect(t).toContain('3,399');
    expect(t).toContain('بدل 3,599');
    expect(t).toContain('التوصيل مجاني لكل الإمارات');
  });
});
