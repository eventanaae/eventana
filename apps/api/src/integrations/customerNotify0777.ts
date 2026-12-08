/**
 * Owner, 8 Dec («انقل النوتيفيكيشن… بدل لا يكون في رقمين»): customer notifications (booking confirmed,
 * updated, reminders, party day, team on the way, feedback, refunds) go from 0777, so the customer
 * answers on the number Sheikha and the team read. Each template is created on 0777 (360dialog) once;
 * until WhatsApp approves it, that message still goes from the old number so nothing is lost.
 * Driver and team messages stay on the old number.
 */
import { pool } from '../db/pool.js';
import { TEMPLATES, TEMPLATES_AR } from '../db/seedWhatsAppTemplates.js';
import { sendWhatsAppTemplate } from './whatsapp.js';

export const CUSTOMER_TEMPLATES = ['booking_confirmation', 'three_day_reminder', 'booking_updated', 'event_day', 'team_on_the_way',
  'team_arrived', 'setup_ready', 'feedback_request', 'cancellation_refund', 'refund_processed', 'refund_apology'] as const;

/** Owner, 8 Dec: the confirmation also says every detail is in their email. */
export const EMAIL_LINE = { ar: '📧 وكل تفاصيل الحجز مع الفاتورة وصلتكم بعد على الإيميل.', en: '📧 All your booking details and the full invoice are in your email too.' };

export function bodyFor(name: string, lang: 'ar' | 'en'): { body: string; example: string[] } | null {
  const t = (lang === 'ar' ? TEMPLATES_AR : TEMPLATES).find((x) => x.name === name);
  if (!t) return null;
  let body = t.body;
  if (name === 'booking_confirmation') {
    body = lang === 'ar'
      ? body.replace(/📧[^\n]*/, EMAIL_LINE.ar)
      : body.replace(/📧[^\n]*/, EMAIL_LINE.en);
  }
  return { body, example: t.example };
}

export function render(name: string, lang: 'ar' | 'en', params: string[]): string {
  const b = bodyFor(name, lang)?.body ?? '';
  return b.replace(/\{\{(\d+)\}\}/g, (_, i) => params[Number(i) - 1] ?? '');
}

let cache: { at: number; list: Array<{ name: string; language: string; status: string }> } | null = null;
async function templates(): Promise<Array<{ name: string; language: string; status: string }>> {
  if (cache && Date.now() - cache.at < 10 * 60 * 1000) return cache.list;
  const { listTemplates360 } = await import('./d360.js');
  const list = await listTemplates360().catch(() => []);
  if (list.length) cache = { at: Date.now(), list };
  return list;
}
export async function approvedOn0777(name: string, lang: 'ar' | 'en'): Promise<boolean> {
  return (await templates()).some((t) => t.name === name && t.language.startsWith(lang) && t.status.toLowerCase() === 'approved');
}

let created = false;
/** Submit the customer templates that 0777 doesn't have yet (once per run). */
export async function ensureCustomerTemplates0777(): Promise<Array<{ name: string; lang: string; ok: boolean; body: string }>> {
  if (created) return [];
  const { d360Key } = await import('./d360.js');
  const k = await d360Key();
  if (!k) return [];
  const existing = await templates();
  if (!existing.length) return []; // couldn't list: try again on the next run
  created = true;
  const out: Array<{ name: string; lang: string; ok: boolean; body: string }> = [];
  for (const name of CUSTOMER_TEMPLATES) {
    for (const lang of ['ar', 'en'] as const) {
      if (existing.some((e) => e.name === name && e.language.startsWith(lang))) continue;
      const b = bodyFor(name, lang);
      if (!b) continue;
      const comp: Record<string, unknown> = { type: 'BODY', text: b.body };
      if (b.example.length) comp.example = { body_text: [b.example] };
      const res = await fetch('https://waba-v2.360dialog.io/v1/configs/templates', {
        method: 'POST', signal: AbortSignal.timeout(20000),
        headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
        body: JSON.stringify({ name, category: 'UTILITY', language: lang, allow_category_change: true, components: [comp] }),
      }).catch((e) => ({ ok: false, status: 0, text: async () => (e as Error).message }) as unknown as Response);
      const txt = (await res.text()).slice(0, 300);
      out.push({ name, lang, ok: res.ok, body: txt });
      console.log(`[notify-0777] ${name} (${lang}): ${res.ok ? 'submitted' : `${res.status} ${txt}`}`);
    }
  }
  cache = null;
  return out;
}

/**
 * Send one customer notification: from 0777 when its template is approved there, else from the old
 * number (same template name and params). Returns ok/error like sendWhatsAppTemplate.
 */
export async function sendCustomerTemplate(a: { to: string; name: string; language: 'ar' | 'en'; params: string[] }): Promise<{ ok: boolean; messageId?: string; error?: string; line?: '0777' | 'meta' }> {
  ensureCustomerTemplates0777().catch(() => {});
  if ((CUSTOMER_TEMPLATES as readonly string[]).includes(a.name) && await approvedOn0777(a.name, a.language).catch(() => false)) {
    const { d360Key } = await import('./d360.js');
    const k = await d360Key();
    if (k) {
      try {
        const res = await fetch('https://waba-v2.360dialog.io/messages', {
          method: 'POST', signal: AbortSignal.timeout(15000),
          headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
          body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(a.to).replace(/\D/g, ''), type: 'template',
            template: { name: a.name, language: { code: a.language }, components: a.params.length ? [{ type: 'body', parameters: a.params.map((t) => ({ type: 'text', text: t })) }] : [] } }),
        });
        if (res.ok) {
          const j = (await res.json()) as { messages?: Array<{ id?: string }> };
          const id = j.messages?.[0]?.id;
          await pool.query(`INSERT INTO whatsapp_messages (phone, wa_message_id, direction, body, sent_by, line) VALUES ($1,$2,'out',$3,'agent','0777') ON CONFLICT (wa_message_id) DO NOTHING`,
            [String(a.to).replace(/\D/g, ''), id ?? `notify-${a.name}-${Date.now()}`, render(a.name, a.language, a.params)]).catch(() => {});
          return { ok: true, messageId: id, line: '0777' };
        }
        const err = `${res.status}: ${(await res.text()).slice(0, 300)}`;
        // A template problem on 0777 → the old number still delivers it; anything else is retried next sweep.
        if (!/13200\d|template/i.test(err)) return { ok: false, error: err };
      } catch (e) { return { ok: false, error: (e as Error).message.slice(0, 300) }; }
    }
  }
  const r = await sendWhatsAppTemplate({ to: a.to, name: a.name, language: a.language, params: a.params, fromStaff: true });
  return { ...r, line: 'meta' };
}
