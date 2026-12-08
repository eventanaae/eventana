import { pool } from '../db/pool.js';

/**
 * Owner, 8 Dec: when a customer we sent the booking confirmation link to pays, Sheikha thanks her
 * on 0777: a warm line, the receipt comes by email, a WhatsApp confirmation comes too, and «if you
 * need anything, tell me». Once per order, only inside the 24-hour WhatsApp window.
 */
export function paidThanksText(arabic: boolean, addon: boolean): string {
  if (arabic) {
    return `شكراً حبيبتي على ثقتج فينا 💕 ${addon ? 'تم تأكيد الإضافة على حجزج' : 'تم تأكيد حجزج'}، وإن شاء الله نسوي لكم أحلى حفلة.\n\nالإيصال بيوصلج على الإيميل، وبتوصلج بعد رسالة تأكيد على الواتساب.\n\nإذا تبين أي شي قولي لي، أنا موجودة 🤍`;
  }
  return `Thank you so much for trusting us dear 💕 ${addon ? 'The add-on to your booking is confirmed' : 'Your booking is confirmed'}, and inshallah we will make it a beautiful party.\n\nThe receipt will reach you by email, and you will also get a confirmation message on WhatsApp.\n\nIf you need anything at all, just tell me 🤍`;
}

export async function sendPaidThanks(orderId: string, addon = false): Promise<void> {
  try {
    const c = await pool.query<{ phone: string | null }>(`SELECT c.phone FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = $1`, [orderId]);
    const phone = String(c.rows[0]?.phone ?? '').replace(/\D/g, '');
    if (phone.length < 9) return;
    const p9 = phone.slice(-9);
    const r = await pool.query<{ link: boolean; open: boolean; done: boolean; ar: boolean }>(`SELECT
        EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'out'
                  AND x.created_at > now() - interval '7 days' AND x.body ~* 'eventanauae\\.com/\\S*(offer|pay|checkout|order|o/)') link,
        EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'in'
                  AND x.created_at > now() - interval '23 hours') open,
        EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'out'
                  AND x.created_at > now() - interval '1 hour' AND (x.body LIKE 'شكراً حبيبتي على ثقتج فينا%' OR x.body LIKE 'Thank you so much for trusting us%')) done,
        EXISTS (SELECT 1 FROM whatsapp_messages x WHERE right(regexp_replace(x.phone,'\\D','','g'),9) = $1 AND x.direction = 'in'
                  AND x.created_at > now() - interval '7 days' AND x.body ~ '[\\u0621-\\u064A]') ar`, [p9]);
    const k = r.rows[0];
    // Only someone we sent the link to on WhatsApp, still inside the 24-hour window, not thanked already.
    if (!k?.link || !k.open || k.done) return;
    const text = paidThanksText(k.ar, addon);
    const { sendFrom0777 } = await import('../integrations/d360.js');
    const s = await sendFrom0777(phone, text);
    if (s.ok) await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
      [phone, s.messageId ?? `paid-thanks-${orderId}`, text]).catch(() => {});
  } catch (err) {
    console.error('[paid-thanks] failed:', (err as Error).message);
  }
}
