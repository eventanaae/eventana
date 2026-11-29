/**
 * Sending FROM the main number 0777 through 360dialog (coexistence). Needs
 * D360_API_KEY in the API environment. Without it, sending is unavailable and
 * Sheikha stays in shadow mode (drafts only).
 */
export function d360Enabled(): boolean { return Boolean(process.env.D360_API_KEY); }

export async function sendFrom0777(to: string, body: string): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const key = process.env.D360_API_KEY;
  if (!key) return { ok: false, error: 'd360_key_missing' };
  try {
    const res = await fetch('https://waba-v2.360dialog.io/messages', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { 'D360-API-KEY': key, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to).replace(/\D/g, ''), type: 'text', text: { body: body.slice(0, 4000) } }),
    });
    if (!res.ok) return { ok: false, error: `${res.status}: ${(await res.text()).slice(0, 300)}` };
    const j = (await res.json()) as { messages?: Array<{ id?: string }> };
    return { ok: true, messageId: j.messages?.[0]?.id };
  } catch (e) { return { ok: false, error: (e as Error).message.slice(0, 300) }; }
}
