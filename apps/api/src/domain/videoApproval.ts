/**
 * Owner, 8 Dec: «كل ما يجهز فيديو يوصل لي على الواتساب وأنا أقول موافقة ولا مو موافقة».
 * Kafu / Hamdan upload a finished video (Cloudinary, signed direct upload), then POST it here.
 * The video goes to Sheem on WhatsApp (09:00–21:00 Dubai; later ones wait for the morning).
 * She answers Shamma «موافقة على الفيديو N» or what to change; the team reads the status.
 */
import { pool } from '../db/pool.js';

const DDL = `CREATE TABLE IF NOT EXISTS ai_video_approvals (
  id SERIAL PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL, caption TEXT NOT NULL DEFAULT '',
  by_agent TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', notes TEXT NOT NULL DEFAULT '',
  sent_at TIMESTAMPTZ, decided_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
const ensure = () => pool.query(DDL);

export interface VideoRow { id: number; title: string; url: string; caption: string; by_agent: string; status: string; notes: string; sent_at: string | null; decided_at: string | null; created_at: string }

/** WhatsApp takes videos up to 16 MB, H.264/AAC: ask Cloudinary for a light MP4 of the same file. */
export function whatsappVideoUrl(url: string): string {
  const m = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/video\/upload\/)(.+?)(\.[a-z0-9]+)?$/i.exec(url);
  if (!m) return url;
  const rest = m[2].replace(/^v\d+\//, '');
  return `${m[1]}q_auto:eco,w_720,vc_h264,ac_aac/${rest}.mp4`;
}

const dubaiHour = () => new Date(Date.now() + 4 * 3600 * 1000).getUTCHours();

export async function submitVideo(a: { title: string; url: string; caption?: string; by?: string }): Promise<{ id: number; sent: boolean }> {
  await ensure();
  const dup = await pool.query<{ id: number }>(`SELECT id FROM ai_video_approvals WHERE url = $1 ORDER BY id DESC LIMIT 1`, [a.url]);
  if (dup.rows[0]) return { id: dup.rows[0].id, sent: false };
  const r = await pool.query<{ id: number }>(
    `INSERT INTO ai_video_approvals (title, url, caption, by_agent) VALUES ($1, $2, $3, $4) RETURNING id`,
    [a.title.slice(0, 160), a.url.slice(0, 600), String(a.caption ?? '').slice(0, 700), String(a.by ?? '').slice(0, 40)]);
  const sent = await sendPendingVideos();
  return { id: r.rows[0].id, sent: sent > 0 };
}

/** Sends every unsent pending video to Sheem (only 09:00–21:00 Dubai). Returns how many went. */
export async function sendPendingVideos(): Promise<number> {
  await ensure();
  const hr = dubaiHour();
  if (hr < 9 || hr >= 21) return 0;
  const r = await pool.query<VideoRow>(`SELECT * FROM ai_video_approvals WHERE status = 'pending' AND sent_at IS NULL ORDER BY id LIMIT 5`);
  if (!r.rows.length) return 0;
  const { OWNER_PHONE } = await import('./owner.js');
  const { sendWhatsAppVideo, sendWhatsAppText, sendWhatsAppTemplate } = await import('../integrations/whatsapp.js');
  const { mainLineWindowOpen } = await import('./ownerWindow.js');
  let n = 0;
  for (const v of r.rows) {
    const caption = [
      `🎬 فيديو جاهز ينتظر موافقتج (رقم ${v.id})`,
      `*${v.title}*`,
      v.by_agent ? `✍️ من: ${v.by_agent}` : '',
      v.caption ? `📝 ${v.caption}` : '',
      '',
      `ردي «موافقة على الفيديو ${v.id}» أو قولي شو يتغير.`,
    ].filter((l, i, arr) => l !== '' || arr[i - 1] !== '').join('\n');
    // Night sweep 8 Dec: outside the 4077 24-hour window a video/text is ACCEPTED then dropped (131047),
    // so `ok` was true and the template never went. With the window closed go straight to the template.
    const open = await mainLineWindowOpen(OWNER_PHONE);
    let ok = open && (await sendWhatsAppVideo({ to: OWNER_PHONE, link: whatsappVideoUrl(v.url), caption, fromStaff: true }).catch(() => ({ ok: false }))).ok;
    // Video refused (file too big…): the link as text, then the staff template.
    if (!ok && open) ok = (await sendWhatsAppText({ to: OWNER_PHONE, body: `${caption}\n\n▶️ ${v.url}`, fromStaff: true }).catch(() => ({ ok: false }))).ok;
    if (!ok) ok = !!(await sendWhatsAppTemplate({ to: OWNER_PHONE, name: 'staff_notify', language: 'en', fromStaff: true,
      params: ['Sheem', `Video ${v.id} ready 🎬`, `"${v.title.replace(/\s+/g, ' ')}" is waiting for your approval: ${v.url}`] }).catch(() => null))?.ok;
    if (ok) { await pool.query(`UPDATE ai_video_approvals SET sent_at = now() WHERE id = $1`, [v.id]); n++; }
  }
  return n;
}

/** Videos waiting for her yes (for Shamma's prompt). */
export async function pendingVideosText(): Promise<string> {
  await ensure().catch(() => {});
  const r = await pool.query<{ id: number; title: string; by_agent: string }>(
    `SELECT id, title, by_agent FROM ai_video_approvals WHERE status = 'pending' ORDER BY id DESC LIMIT 10`).catch(() => ({ rows: [] as any[] }));
  return r.rows.length ? r.rows.map((v) => `${v.id}: «${v.title}»${v.by_agent ? ` (${v.by_agent})` : ''}`).join('\n') : 'ولا فيديو ينتظر.';
}

export async function decideVideo(id: number, approve: boolean, notes = ''): Promise<VideoRow | null> {
  await ensure();
  const r = await pool.query<VideoRow>(
    `UPDATE ai_video_approvals SET status = $2, notes = $3, decided_at = now() WHERE id = $1 AND status = 'pending' RETURNING *`,
    [id, approve ? 'approved' : 'changes', notes.slice(0, 800)]);
  return r.rows[0] ?? null;
}

export async function listVideos(status?: string, limit = 30): Promise<VideoRow[]> {
  await ensure();
  const r = status
    ? await pool.query<VideoRow>(`SELECT * FROM ai_video_approvals WHERE status = $1 ORDER BY id DESC LIMIT $2`, [status, limit])
    : await pool.query<VideoRow>(`SELECT * FROM ai_video_approvals ORDER BY id DESC LIMIT $1`, [limit]);
  return r.rows;
}
