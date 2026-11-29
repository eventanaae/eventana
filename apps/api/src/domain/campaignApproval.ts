/**
 * Owner, 29 Nov: «كل ما يجهز حملة يطرش لي واتساب أشوف وأوافق». Every campaign that becomes
 * ready (AI-prepared or submitted by the team) is sent to Sheem on WhatsApp with a short
 * preview; she answers Shamma «موافقة» (or what to change) and Shamma approves it for her.
 */
import { pool } from '../db/pool.js';
import { config } from '../config.js';

const strip = (h: string) => String(h ?? '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

export async function notifyOwnerCampaign(id: number | string): Promise<void> {
  const r = await pool.query<{ id: string; subject: string; body_html: string; audience: string; scheduled_for: string | null }>(
    `SELECT id::text, subject, body_html, audience, scheduled_for FROM email_campaigns WHERE id = $1`, [id]);
  const c = r.rows[0];
  if (!c) return;
  const when = c.scheduled_for ? new Date(c.scheduled_for).toLocaleDateString('ar-AE', { timeZone: 'Asia/Dubai', weekday: 'long', day: 'numeric', month: 'long' }) : 'أول ما توافقين';
  const body = [
    `📣 حملة جاهزة تنتظر موافقتج (رقم ${c.id})`,
    '',
    `*${c.subject}*`,
    `👥 لمين: ${c.audience}`,
    `📅 تطلع: ${when}`,
    '',
    `📝 ${strip(c.body_html).slice(0, 500)}…`,
    '',
    `👀 تشوفينها كاملة في أوبس (التسويق): ${config.publicDashboardUrl}`,
    '',
    `ردي «موافقة على الحملة ${c.id}»، أو قولي شو تبين يتغير.`,
  ].join('\n');
  const { OWNER_PHONE } = await import('./owner.js');
  const { sendWhatsAppText, sendWhatsAppTemplate } = await import('../integrations/whatsapp.js');
  const t = await sendWhatsAppText({ to: OWNER_PHONE, body, fromStaff: true }).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }));
  if (t.ok) {
    const { recordOutboundMessage } = await import('./whatsappLeads.js');
    await recordOutboundMessage({ phone: OWNER_PHONE, body, messageId: (t as any).messageId ?? null, sentBy: 'agent' }).catch(() => {});
  } else {
    await sendWhatsAppTemplate({ to: OWNER_PHONE, name: 'staff_notify', language: 'en', params: ['Sheem', 'Campaign ready 📣', `"${c.subject}" is waiting for your approval. Reply to Shamma to see it.`], fromStaff: true }).catch(() => null);
  }
}

/** Campaigns waiting for her yes (for Shamma's prompt). */
export async function pendingCampaignsText(): Promise<string> {
  const r = await pool.query<{ id: string; subject: string; at: string | null }>(
    `SELECT id::text, subject, to_char(scheduled_for AT TIME ZONE 'Asia/Dubai','DD Mon') AS at FROM email_campaigns WHERE status = 'pending_approval' ORDER BY id DESC LIMIT 10`).catch(() => ({ rows: [] as any[] }));
  return r.rows.length ? r.rows.map((c) => `${c.id}: «${c.subject}»${c.at ? ` (يطلع ${c.at})` : ''}`).join('\n') : 'ولا حملة تنتظر.';
}

/** Sheem said yes on WhatsApp: approve (schedule, or send now if its date passed). */
export async function approveCampaignByOwner(id: number): Promise<{ ok: boolean; status?: string; error?: string }> {
  const r = await pool.query<{ status: string; scheduled_for: string | null }>(`SELECT status, scheduled_for FROM email_campaigns WHERE id = $1`, [id]);
  const c = r.rows[0];
  if (!c) return { ok: false, error: 'ما لقيت الحملة' };
  if (c.status !== 'pending_approval' && c.status !== 'draft') return { ok: false, error: 'الحملة مب بانتظار موافقة' };
  const future = c.scheduled_for && new Date(c.scheduled_for).getTime() > Date.now();
  await pool.query(`UPDATE email_campaigns SET status = $2, approved_by = 'Sheem (WhatsApp)', approved_at = now(), rejection_reason = NULL WHERE id = $1`, [id, future ? 'scheduled' : 'approved']);
  if (future) return { ok: true, status: 'scheduled' };
  const { sendCampaign } = await import('./marketing.js');
  const res = await sendCampaign(id).catch((e) => ({ status: 'failed', error: (e as Error).message } as any));
  return { ok: res.status !== 'failed', status: res.status ?? 'sent' };
}

export async function rejectCampaignByOwner(id: number, reason: string): Promise<boolean> {
  const r = await pool.query<{ subject: string }>(`UPDATE email_campaigns SET status = 'rejected', rejection_reason = $2 WHERE id = $1 AND status IN ('pending_approval','draft') RETURNING subject`, [id, reason.slice(0, 500)]);
  if (r.rows[0]) {
    const { pushToNamed } = await import('../integrations/push.js');
    await pushToNamed('Marsha', '📣 Campaign needs changes', `Sheem wants changes on "${r.rows[0].subject}": ${reason.slice(0, 300) || 'see Marketing'}`).catch(() => {});
  }
  return (r.rowCount ?? 0) > 0;
}
