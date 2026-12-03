/**
 * Owner, 2 Dec: «الكستمر طرشت اللوكيشن وشيخة ما حدثت». A customer who sends a map pin or a
 * Google Maps link on 0777 gets it saved on her upcoming party straight away (when she has exactly
 * one upcoming party without a pin), and Marsha is told. No AI, no waiting for a watch.
 */
import { pool } from '../db/pool.js';

const MAP_RE = /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google\.[a-z.]+|(?:www\.)?google\.[a-z.]+\/maps)\S*/i;

export function mapLinkIn(text: string | null | undefined): string | null {
  const m = String(text ?? '').match(MAP_RE);
  return m ? m[0].replace(/[)\]>.,]+$/, '') : null;
}

/** Save a pin from a customer message. Returns the event id it was saved on, or null. */
export async function autoPin(phone: string, text: string | null | undefined, notify = true): Promise<string | null> {
  try {
    const link = mapLinkIn(text);
    if (!link) return null;
    const p9 = String(phone ?? '').replace(/\D/g, '').slice(-9);
    if (p9.length !== 9) return null;
    const ev = await pool.query<{ id: string; d: string }>(
      `SELECT e.id, to_char(e.event_date,'Dy DD Mon') d FROM events e JOIN customers c ON c.id = e.customer_id
        WHERE right(regexp_replace(COALESCE(c.phone,''),'\\D','','g'),9) = $1
          AND e.event_date >= (now() AT TIME ZONE 'Asia/Dubai')::date
          AND COALESCE(e.map_lat,0) = 0
        ORDER BY e.event_date LIMIT 2`, [p9]);
    if (ev.rows.length > 1 && notify) {
      // Review 3 Dec: two upcoming parties without a pin — ask Marsha which one instead of dropping it.
      const { sendBrief } = await import('./sheikha.js');
      await sendBrief(`📍 The customer +971 ${p9.slice(0, 2)} ${p9.slice(2, 5)} ${p9.slice(5)} sent a location, and she has 2 parties without a pin (${ev.rows.map((x) => `${x.id} ${x.d}`).join(' and ')}). Which one is it for?`, 'Location received').catch(() => {});
    }
    if (ev.rows.length !== 1) return null;
    const { setEventLocation } = await import('./sheikha.js');
    const e = ev.rows[0]!;
    if (!(await setEventLocation(e.id, link))) return null;
    const saved = await pool.query<{ lat: number }>(`SELECT map_lat lat FROM events WHERE id = $1`, [e.id]);
    if (notify) {
      const { sendBrief } = await import('./sheikha.js');
      const ok = Number(saved.rows[0]?.lat) !== 0;
      await sendBrief(`📍 The customer +971 ${p9.slice(0, 2)} ${p9.slice(2, 5)} ${p9.slice(5)} sent her location. I saved it on her party ${e.id} (${e.d})${ok ? '' : ', but I could not read the exact point from the link, please check it'}.`, 'Location saved').catch(() => {});
    }
    return e.id;
  } catch (err) {
    console.error('[auto-pin] failed:', (err as Error).message);
    return null;
  }
}
