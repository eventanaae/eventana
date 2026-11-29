/**
 * Sending FROM the main number 0777 through 360dialog (coexistence). Needs
 * D360_API_KEY in the API environment. Without it, sending is unavailable and
 * Sheikha stays in shadow mode (drafts only).
 */
let dbKey: string | null = null;
async function key(): Promise<string | null> {
  if (process.env.D360_API_KEY) return process.env.D360_API_KEY;
  if (!dbKey) { const { getSecret } = await import('../domain/appSecrets.js'); dbKey = await getSecret('d360_api_key'); }
  return dbKey;
}
export async function d360Ready(): Promise<boolean> { return Boolean(await key()); }
/** The 360dialog key, for media downloads. Never log it. */
export async function d360Key(): Promise<string | null> { return key(); }
/** Sync check kept for old callers: true only when the env var is set. Prefer d360Ready(). */
export function d360Enabled(): boolean { return Boolean(process.env.D360_API_KEY) || Boolean(dbKey); }

export async function sendFrom0777(to: string, body: string): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const k = await key();
  if (!k) return { ok: false, error: 'd360_key_missing' };
  // Owner, 29 Nov: 2 of 3 offer messages failed with 429 "Too many requests for one number"
  // when sent back to back. Space sends and retry a 429 with backoff.
  for (let attempt = 0; ; attempt++) {
    const r = await sendOnce(k, to, body);
    if (r.ok || !r.error?.startsWith('429') || attempt >= 4) return r;
    await new Promise((ok) => setTimeout(ok, [3000, 8000, 15000, 30000][attempt]));
  }
}

async function sendOnce(k: string, to: string, body: string): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  try {
    const res = await fetch('https://waba-v2.360dialog.io/messages', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { 'D360-API-KEY': k, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to).replace(/\D/g, ''), type: 'text', text: { body: body.slice(0, 4000) } }),
    });
    if (!res.ok) return { ok: false, error: `${res.status}: ${(await res.text()).slice(0, 300)}` };
    const j = (await res.json()) as { messages?: Array<{ id?: string }> };
    return { ok: true, messageId: j.messages?.[0]?.id };
  } catch (e) { return { ok: false, error: (e as Error).message.slice(0, 300) }; }
}
