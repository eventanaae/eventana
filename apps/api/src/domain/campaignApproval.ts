/**
 * Owner, 29 Nov: «كل ما يجهز حملة يطرش لي واتساب أشوف وأوافق». Every campaign that becomes
 * ready (AI-prepared or submitted by the team) is sent to Sheem on WhatsApp with a short
 * preview; she answers Shamma «موافقة» (or what to change) and Shamma approves it for her.
 */
import { pool } from '../db/pool.js';
import { config } from '../config.js';

const strip = (h: string) => String(h ?? '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/** 2–4 short ideas in Gulf Arabic: what the campaign is missing (offer, deadline, package, photo, link…). */
async function campaignTips(subject: string, text: string): Promise<string> {
  const pk = await pool.query<{ name: string; price: number }>(`SELECT name, price_fils / 100 AS price FROM packages WHERE active ORDER BY price_fils`).catch(() => ({ rows: [] as any[] }));
  const { generateText } = await import('../integrations/anthropic.js');
  const out = await generateText({ model: (await import('../config.js')).config.anthropic.assistantModel,
    priority: 'low',
    system: 'You are the marketing lead of Eventana, a kids-party company in the UAE. Review a draft email campaign for the owner and say what is missing or could sell more: a clear offer or deadline, the right package, a photo, a booking link, urgency, the occasion date, Arabic/English, etc. Answer in short Gulf Arabic bullets starting with "• ", 2 to 4 bullets, no intro. Only real gaps, nothing generic.',
    prompt: `Packages we sell: ${pk.rows.map((p) => `${p.name} AED ${p.price}`).join(', ')}\n\nCampaign subject: ${subject}\n\nCampaign text: ${text.slice(0, 2500)}`,
    maxTokens: 400, timeoutMs: 40000,
  });
  return String(out ?? '').trim().split('\n').filter((l) => l.trim().startsWith('•')).slice(0, 4).join('\n');
}

export async function notifyOwnerCampaign(id: number | string): Promise<void> {
  const r = await pool.query<{ id: string; subject: string; body_html: string; audience: string; scheduled_for: string | null }>(
    `SELECT id::text, subject, body_html, audience, scheduled_for FROM email_campaigns WHERE id = $1`, [id]);
  const c = r.rows[0];
  if (!c) return;
  // Owner, 29 Nov: «لازم يعطيني ريكومنديشن إذا في شي نحن ناسين نحطه».
  const tips = await campaignTips(c.subject, strip(c.body_html)).catch(() => '');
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
    ...(tips ? ['💡 *اقتراحاتنا (شي ممكن ناسينه):*', tips, ''] : []),
    `👀 تشوفينها كاملة في أوبس (التسويق): ${config.publicDashboardUrl}`,
    '',
    `ردي «موافقة على الحملة ${c.id}»، أو قولي شو تبين يتغير.`,
  ].join('\n');
  const { OWNER_PHONE } = await import('./owner.js');
  const { sendWhatsAppText, sendWhatsAppTemplate } = await import('../integrations/whatsapp.js');
  // Review 3 Dec: a campaign reached the owner at 4 AM. Outside 09:00–21:00 it waits for the 5:30 meeting.
  const hr = new Date(Date.now() + 4 * 3600 * 1000).getUTCHours();
  if (hr < 9 || hr >= 21) {
    const { queueOwnerDigest } = await import('./ownerTasks.js');
    await queueOwnerDigest(`📣 حملة تنتظر موافقتج (رقم ${c.id})`, body).catch(() => {});
    return;
  }
  // Night sweep 8 Dec: a text outside the 4077 24-hour window is accepted then dropped (131047): use the template.
  const { mainLineWindowOpen } = await import('./ownerWindow.js');
  const t = (await mainLineWindowOpen(OWNER_PHONE))
    ? await sendWhatsAppText({ to: OWNER_PHONE, body, fromStaff: true }).catch(() => ({ ok: false } as { ok: boolean; messageId?: string }))
    : ({ ok: false } as { ok: boolean; messageId?: string });
  if (t.ok) {
    const { recordOutboundMessage } = await import('./whatsappLeads.js');
    await recordOutboundMessage({ phone: OWNER_PHONE, body, messageId: (t as any).messageId ?? null, sentBy: 'agent' }).catch(() => {});
  } else {
    await sendWhatsAppTemplate({ to: OWNER_PHONE, name: 'staff_notify', language: 'en', params: ['شيم', '📣 حملة تنتظر موافقتج', `«${c.subject}» تنتظر موافقتج، ردي على شمّا`] /* audit 11 Dec: Arabic only */, fromStaff: true }).catch(() => null);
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
