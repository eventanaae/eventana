/**
 * Owner, 28 Nov: «يوصلهم الأغراض الناقصة اللي رفعوها في السستم … وإذا اشتروا الأغراض
 * أو لا، وتسألهم أسكره في السستم؟» — then: «لا مب يوم الثلاث يوم الاثنين».
 *
 * Every MONDAY at 12:00 Dubai, Sheikha WhatsApps each team member the open missing
 * items they reported or were assigned, numbered, and asks which ones they bought.
 * Their reply closes those items (status 'received'). No reply = nothing changes;
 * next Monday's message asks again with whatever is still open.
 *
 * Skips: members on their weekly day off or approved leave (deliverStaffWhatsApp
 * also skips leave), members with no phone, members with nothing open.
 */
import { pool } from '../db/pool.js';
import { staffWhatsApp } from '../integrations/push.js';
import { sendWhatsAppText, type InboundMessage } from '../integrations/whatsapp.js';
import { recordOutboundMessage } from './whatsappLeads.js';

let ready = false;
async function ensureTable(): Promise<void> {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_missing_checks (
    id          BIGSERIAL PRIMARY KEY,
    member_id   TEXT NOT NULL,
    phone9      TEXT NOT NULL,
    item_ids    BIGINT[] NOT NULL,
    day         DATE NOT NULL,
    sent_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    answered_at TIMESTAMPTZ,
    answer      TEXT,
    closed_ids  BIGINT[],
    UNIQUE (member_id, day)
  )`);
  ready = true;
}

const last9 = (p: string | null | undefined) => String(p ?? '').replace(/\D/g, '').slice(-9);

/** Parse a reply against a list of n items. Returns the 1-based numbers bought, [] for none, null if unclear. */
export function parseBought(text: string, n: number): number[] | null {
  const t = String(text ?? '').trim().toLowerCase()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if (!t) return null;
  if (/^(none|no|nope|not yet|nothing|لا|لا شي|لاشي|ما شي|مب بعد|not)\b/.test(t)) return [];
  if (/\b(all|yes|yeah|yep|done|everything|bought all|got all)\b|^(كل|الكل|نعم|اي|ايه|إيه|تم)/.test(t)) {
    // "all except 2" is unclear — ask again rather than guess.
    if (/except|but|الا|إلا|ماعدا|عدا/.test(t)) return null;
    return Array.from({ length: n }, (_, i) => i + 1);
  }
  const nums = [...t.matchAll(/\d+/g)].map((m) => Number(m[0]));
  if (!nums.length) return null;
  if (nums.some((x) => x < 1 || x > n)) return null;
  return [...new Set(nums)].sort((a, b) => a - b);
}

type Item = { id: string; item: string; quantity: number };

async function openItemsFor(memberId: string, name: string): Promise<Item[]> {
  const first = String(name ?? '').trim().split(/\s+/)[0] ?? '';
  const r = await pool.query<Item>(
    `SELECT id::text, item, quantity FROM missing_items
      WHERE status IN ('requested','ordered')
        AND (assigned_to = $1 OR ($2 <> '' AND lower(split_part(COALESCE(reported_by,''),' ',1)) = lower($2)))
      ORDER BY created_at, id LIMIT 25`, [memberId, first]);
  return r.rows;
}

/** Monday 12:00–12:59 Dubai, once per member per day. */
export async function sweepMissingItemsCheck(): Promise<number> {
  const { rows: nowRows } = await pool.query<{ hr: number; dow: number; day: string }>(
    `SELECT extract(hour from now() AT TIME ZONE 'Asia/Dubai')::int AS hr,
            extract(dow from now() AT TIME ZONE 'Asia/Dubai')::int AS dow,
            to_char((now() AT TIME ZONE 'Asia/Dubai')::date,'YYYY-MM-DD') AS day`);
  const { hr, dow, day } = nowRows[0] ?? { hr: -1, dow: -1, day: '' };
  if (dow !== 1 || hr !== 12) return 0; // Monday noon (owner, 28 Nov)
  await ensureTable();
  const members = await pool.query<{ id: string; name: string; phone: string }>(
    `SELECT id, name, phone FROM team_members
      WHERE active AND phone IS NOT NULL AND phone <> ''
        AND COALESCE(weekly_day_off, -1) <> $1
        AND COALESCE(access_level,'') NOT IN ('owner')
        AND right(regexp_replace(phone,'\\D','','g'),9) <> '564500777'
        AND NOT EXISTS (SELECT 1 FROM ai_missing_checks c WHERE c.member_id = team_members.id AND c.day = $2::date)`,
    [dow, day]);
  let sent = 0;
  for (const m of members.rows) {
    const items = await openItemsFor(m.id, m.name);
    if (!items.length) continue;
    const first = String(m.name ?? '').trim().split(/\s+/)[0] || 'there';
    const list = items.map((it, i) => `${i + 1}. ${it.item}${it.quantity > 1 ? ` ×${it.quantity}` : ''}`).join('\n');
    const body = `Hi ${first}, these missing items are still open in the system:\n${list}\n\nDid you buy any of them? Reply with the numbers you bought (e.g. 1, 3), "all", or "none", and I'll close them in the system for you. — Sheikha`;
    // Claim the slot first so a crash mid-send never double-messages.
    const claim = await pool.query(
      `INSERT INTO ai_missing_checks (member_id, phone9, item_ids, day) VALUES ($1,$2,$3::bigint[],$4::date)
       ON CONFLICT (member_id, day) DO NOTHING`, [m.id, last9(m.phone), items.map((i) => i.id), day]);
    if (!claim.rowCount) continue;
    await staffWhatsApp('🛒 Missing items check', body, m.id, { force: true });
    sent++;
  }
  if (sent) console.log(`[missing-check] asked ${sent} member(s)`);
  return sent;
}

async function reply(phone: string, body: string): Promise<void> {
  const r = await sendWhatsAppText({ to: phone, body, fromStaff: true });
  if (r.ok) await recordOutboundMessage({ phone, body, messageId: r.messageId ?? null, sentBy: 'agent' }).catch(() => {});
}

/**
 * A team member replying to the Monday check (within 30 hours). Returns true when the
 * message was handled here, so it never reaches the customer bot.
 */
export async function missingCheckInbound(msg: InboundMessage): Promise<boolean> {
  await ensureTable().catch(() => {});
  const p9 = last9(msg.phone);
  if (p9.length !== 9) return false;
  const c = await pool.query<{ id: string; item_ids: string[] }>(
    `SELECT id::text, item_ids::text[] AS item_ids FROM ai_missing_checks
      WHERE phone9 = $1 AND answered_at IS NULL AND sent_at > now() - interval '30 hours'
      ORDER BY sent_at DESC LIMIT 1`, [p9]).catch(() => ({ rows: [] as { id: string; item_ids: string[] }[] }));
  const check = c.rows[0];
  if (!check) return false;
  const ids = check.item_ids;
  const names = await pool.query<{ id: string; item: string; status: string }>(
    `SELECT id::text, item, status FROM missing_items WHERE id = ANY($1::bigint[])`, [ids]);
  const byId = new Map(names.rows.map((r) => [r.id, r]));
  const picked = parseBought(msg.text, ids.length);
  if (picked === null) {
    await reply(msg.phone, `Sorry, I didn't get that 🙏 Please reply with the item numbers you bought (e.g. 1, 3), "all", or "none".`);
    return true;
  }
  const closeIds = picked.map((n) => ids[n - 1]).filter((id) => byId.get(id) && ['requested', 'ordered'].includes(byId.get(id)!.status));
  if (closeIds.length) {
    await pool.query(
      `UPDATE missing_items SET status = 'received', actioned_at = now(),
              note = trim(both ' ' from COALESCE(note,'') || ' [closed by Sheikha on staff reply ' || to_char(now() AT TIME ZONE 'Asia/Dubai','DD Mon HH24:MI') || ']')
        WHERE id = ANY($1::bigint[]) AND status IN ('requested','ordered')`, [closeIds]);
  }
  await pool.query(`UPDATE ai_missing_checks SET answered_at = now(), answer = $2, closed_ids = $3::bigint[] WHERE id = $1`,
    [check.id, String(msg.text ?? '').slice(0, 500), closeIds]);
  const closedNames = closeIds.map((id) => byId.get(id)!.item);
  const stillOpen = ids.length - closeIds.length;
  const body = closedNames.length
    ? `Done ✅ Closed in the system:\n${closedNames.map((n) => `• ${n}`).join('\n')}${stillOpen ? `\n\n${stillOpen} item(s) still open, I'll check with you again next Monday.` : ''}`
    : `Noted 👍 Nothing closed. I'll check with you again next Monday.`;
  await reply(msg.phone, body);
  console.log(`[missing-check] reply from member check ${check.id}: closed ${closeIds.length}`);
  return true;
}
