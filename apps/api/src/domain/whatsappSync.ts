/**
 * Main-number sync for WhatsApp "coexistence" (the company phone +971 56 450 0777
 * keeps the WhatsApp Business app AND is linked to the API).
 *
 * Owner (27 Nov): keep every chat; the assistant only LISTENS and LEARNS on the
 * main number at first. So this file only records:
 *   - smb_message_echoes: messages Marsha sends from the phone app (sent_by 'staff')
 *   - history: the past chats Meta shares at onboarding (up to ~6 months)
 * Nothing here ever sends a message. Payload shapes follow Meta's coexistence
 * webhooks; unknown shapes are skipped (and logged once), never thrown.
 */
import { pool } from '../db/pool.js';

const d = (s: unknown) => String(s ?? '').replace(/\D+/g, '');
const textOf = (m: any): string =>
  String(m?.text?.body ?? m?.button?.text ?? m?.interactive?.button_reply?.title
    ?? (m?.location ? `📍 Location pin: https://maps.google.com/?q=${m.location.latitude},${m.location.longitude}` : null)
    ?? (m?.image ? `[photo]${m.image.caption ? ' ' + m.image.caption : ''}` : null)
    ?? (m?.video ? `[video]${m.video.caption ? ' ' + m.video.caption : ''}` : null)
    ?? (m?.audio ? '[voice note: open it on the phone]' : null)
    ?? (m?.document ? `[file: ${m.document.filename ?? 'document'}]` : null)
    ?? (m?.sticker ? '[sticker]' : null)
    ?? (m?.reaction ? `[reaction ${m.reaction.emoji ?? ''}]`.replace(' ]', ']') : null)
    ?? (m?.contacts ? '[contact card]' : null) ?? '');

/** Owner, 10 Dec: a message our team deleted on the phone. Returns the id of the deleted message when the echo names it. */
export function revokedId(m: any): string | null {
  if (m?.type !== 'revoke' && !m?.revoke && !m?.message_revoke) return null;
  const r = m?.revoke ?? m?.message_revoke ?? {};
  return String(r?.original_message_id ?? r?.message_id ?? r?.id ?? m?.context?.id ?? '') || null;
}

let lineCol = false;
async function save(phone: string, id: string, direction: 'in' | 'out', body: string, at: Date | null): Promise<void> {
  if (!phone || !id) return;
  if (!lineCol) { await pool.query(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS line TEXT`).catch(() => {}); lineCol = true; }
  await pool.query(
    `INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, created_at, line)
     VALUES ($1,$2,$3,$4,$5, COALESCE($6, now()), '0777')
     ON CONFLICT (wa_message_id) DO NOTHING`,
    [phone, id, direction, body, direction === 'out' ? 'staff' : null, at],
  ).catch((e) => console.error('[wa-sync] save failed:', (e as Error).message));
}

let warned = false;

/** Record echoes and history from a webhook body. Returns how many messages were stored. */
export async function syncCoexistence(body: unknown): Promise<number> {
  let n = 0;
  try {
    for (const entry of ((body as any)?.entry ?? []) as any[]) {
      for (const change of (entry?.changes ?? []) as any[]) {
        const v = change?.value ?? {};
        const biz = d(v?.metadata?.display_phone_number);
        // Messages sent from the phone app by our team.
        for (const m of (Array.isArray(v.message_echoes) ? v.message_echoes : []) as any[]) {
          const to = d(m?.to);
          if (!to || !m?.id) continue;
          const gone = revokedId(m);
          if (gone || m?.type === 'revoke') {
            // Owner, 10 Dec: a deleted message is gone for Sheikha (she never mentions it).
            await pool.query(`ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`).catch(() => {});
            if (gone) await pool.query(`UPDATE whatsapp_messages SET deleted_at = now() WHERE wa_message_id = $1`, [gone]).catch(() => {});
            await save(to, String(m.id), 'out', '[deleted by the team]', m.timestamp ? new Date(Number(m.timestamp) * 1000) : null);
            n++;
            continue;
          }
          const text = textOf(m);
          // Learn the shapes we can't read yet (the deletion echo among them): log them, without any text.
          if (!text) console.log('[wa-sync] empty echo shape:', JSON.stringify({ type: m?.type, keys: Object.keys(m ?? {}), sub: m?.type ? Object.keys(m?.[m.type] ?? {}) : [] }));
          await save(to, String(m.id), 'out', text, m.timestamp ? new Date(Number(m.timestamp) * 1000) : null);
          n++;
        }
        // Past chats shared by Meta at onboarding.
        for (const h of (Array.isArray(v.history) ? v.history : []) as any[]) {
          for (const t of (Array.isArray(h?.threads) ? h.threads : []) as any[]) {
            const customer = d(t?.id);
            for (const m of (Array.isArray(t?.messages) ? t.messages : []) as any[]) {
              const from = d(m?.from);
              const out = !!biz ? from === biz || (from !== '' && from !== customer) : from !== customer;
              await save(customer || d(out ? m?.to : from), String(m?.id ?? ''), out ? 'out' : 'in', textOf(m),
                m?.timestamp ? new Date(Number(m.timestamp) * 1000) : null);
              n++;
            }
          }
        }
      }
    }
  } catch (e) {
    if (!warned) { warned = true; console.error('[wa-sync] unexpected payload:', (e as Error).message); }
  }
  if (n) console.log(`[wa-sync] stored ${n} coexistence message(s)`);
  return n;
}
