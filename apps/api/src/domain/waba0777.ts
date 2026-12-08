/**
 * The WhatsApp Business Account (WABA) id of the main number +971 56 450 0777.
 *
 * The click-to-WhatsApp ads send people to 0777, which runs on 360dialog. A Purchase
 * reported to Meta as a business-messaging event must name that WABA. WHATSAPP_WABA_ID
 * on Render is the OTHER number's account, so it cannot be reused.
 *
 * 360dialog forwards Meta's webhook payload as is, and every entry carries the WABA id
 * (`entry[].id`, with `object: 'whatsapp_business_account'`). So the id is learnt from the
 * first 0777 webhook and kept in `settings`, with no env var to set. META_WABA_ID, when
 * set, still wins (an explicit override).
 */
import { pool } from '../db/pool.js';

export const WABA_SETTING_KEY = 'whatsapp_0777_waba_id';
/** Right nine digits of +971 56 450 0777. */
const NUMBER_TAIL = '564500777';

let cached: string | null = null;

/**
 * The WABA id in a 360dialog (Meta-format) webhook body, or null. When the payload says
 * which number it is for (`metadata.display_phone_number`), it must be 0777.
 */
export function wabaIdFromWebhook(body: unknown): string | null {
  const b = body as { object?: unknown; entry?: unknown[] } | null;
  if (!b || !Array.isArray(b.entry)) return null;
  if (b.object !== undefined && b.object !== 'whatsapp_business_account') return null;
  for (const entry of b.entry as Array<Record<string, any>>) {
    const id = String(entry?.id ?? '').trim();
    if (!/^\d{6,25}$/.test(id)) continue;
    const numbers = (Array.isArray(entry?.changes) ? entry.changes : [])
      .map((c: any) => String(c?.value?.metadata?.display_phone_number ?? '').replace(/\D/g, ''))
      .filter(Boolean);
    if (numbers.length && !numbers.some((n: string) => n.endsWith(NUMBER_TAIL))) continue;
    return id;
  }
  return null;
}

/** Stores the 0777 WABA id seen on a webhook. Writes only when it is new or changed. */
export async function rememberWabaIdFromWebhook(body: unknown): Promise<string | null> {
  const id = wabaIdFromWebhook(body);
  if (!id || id === cached) return id;
  await pool.query(
    `INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, '360dialog-webhook')
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by
      WHERE settings.value->>'id' IS DISTINCT FROM EXCLUDED.value->>'id'`,
    [WABA_SETTING_KEY, JSON.stringify({ id, seenAt: new Date().toISOString() })],
  );
  cached = id;
  return id;
}

/** The 0777 WABA id: META_WABA_ID if set, else the one learnt from 0777's webhook. */
export async function wabaId0777(): Promise<string | null> {
  const env = (process.env.META_WABA_ID ?? '').trim();
  if (env) return env;
  if (cached) return cached;
  const r = await pool.query<{ id: string | null }>(
    `SELECT value->>'id' AS id FROM settings WHERE key = $1`, [WABA_SETTING_KEY],
  ).catch(() => ({ rows: [] as { id: string | null }[] }));
  cached = r.rows[0]?.id ?? null;
  return cached;
}

/** Tests only. */
export function resetWabaCache(): void { cached = null; }
