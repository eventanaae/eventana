/**
 * Instagram API with Instagram Login (app «Eventana Messaging-IG»): the login code is exchanged for a long-lived
 * token (60 days), saved in app_secrets and refreshed daily from the reconcile sweep. Never logged.
 */
import { pool } from '../db/pool.js';
import { getSecret, getSecretFresh, setSecret } from './appSecrets.js';

/** The Instagram app id (not secret). Override: app_secrets 'instagram_app_id', then env INSTAGRAM_APP_ID. */
export const IG_APP_ID_DEFAULT = '2321322108648886';
export async function igAppId(): Promise<string> {
  return (await getSecret('instagram_app_id')) || process.env.INSTAGRAM_APP_ID || IG_APP_ID_DEFAULT;
}
export const IG_REDIRECT_URI = 'https://eventana-api.onrender.com/api/instagram/callback';
const GRAPH = 'https://graph.instagram.com';
const API_VERSION = 'v21.0';

type Fetch = typeof fetch;

/** Exchanges a login code for a long-lived token, saves it, and subscribes the account to message webhooks. */
export async function exchangeInstagramCode(code: string, f: Fetch = fetch): Promise<{ ok: boolean; error?: string; userId?: string; username?: string; expiresInDays?: number; subscribed?: boolean }> {
  const secret = await getSecret('instagram_app_secret');
  if (!secret) return { ok: false, error: 'instagram_app_secret is missing (save it through a setup link)' };
  const clean = String(code ?? '').replace(/#_$/, '').trim();
  if (!clean) return { ok: false, error: 'no code' };
  const form = new URLSearchParams({ client_id: await igAppId(), client_secret: secret, grant_type: 'authorization_code', redirect_uri: IG_REDIRECT_URI, code: clean });
  const s = await f('https://api.instagram.com/oauth/access_token', { method: 'POST', body: form, signal: AbortSignal.timeout(20_000) });
  const sj = await s.json().catch(() => ({})) as { access_token?: string; user_id?: number | string; error_message?: string; error?: { message?: string } };
  await setSecret('instagram_code_used', clean.slice(-24));
  if (!s.ok || !sj.access_token) return { ok: false, error: `code exchange failed: ${String(sj.error_message ?? sj.error?.message ?? s.status).slice(0, 200)}` };
  const l = await f(`${GRAPH}/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(secret)}&access_token=${encodeURIComponent(sj.access_token)}`, { signal: AbortSignal.timeout(20_000) });
  const lj = await l.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error?: { message?: string } };
  if (!l.ok || !lj.access_token) return { ok: false, error: `long-lived exchange failed: ${String(lj.error?.message ?? l.status).slice(0, 200)}` };
  await saveToken(lj.access_token, lj.expires_in);
  if (sj.user_id !== undefined) await setSecret('instagram_app_user_id', String(sj.user_id));
  const me = await igMe(lj.access_token, f);
  if (me.userId) await setSecret('instagram_user_id', me.userId);
  const subscribed = await subscribeInstagram(lj.access_token, f);
  return { ok: true, userId: me.userId, username: me.username, expiresInDays: Math.round(Number(lj.expires_in ?? 0) / 86400), subscribed };
}

async function saveToken(token: string, expiresIn: number | undefined): Promise<void> {
  await setSecret('instagram_access_token', token);
  await setSecret('instagram_token_expires_at', new Date(Date.now() + Number(expiresIn ?? 60 * 86400) * 1000).toISOString());
  await setSecret('instagram_token_refreshed_at', new Date().toISOString());
}

/** The professional account id used in webhooks (me.user_id) and the username. */
async function igMe(token: string, f: Fetch): Promise<{ userId?: string; username?: string }> {
  try {
    const r = await f(`${GRAPH}/${API_VERSION}/me?fields=user_id,username&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(20_000) });
    const j = await r.json().catch(() => ({})) as { user_id?: string | number; id?: string; username?: string };
    return { userId: j.user_id !== undefined ? String(j.user_id) : j.id, username: j.username };
  } catch { return {}; }
}

export async function subscribeInstagram(token: string, f: Fetch = fetch): Promise<boolean> {
  try {
    const r = await f(`${GRAPH}/${API_VERSION}/me/subscribed_apps?subscribed_fields=messages,messaging_postbacks&access_token=${encodeURIComponent(token)}`, { method: 'POST', signal: AbortSignal.timeout(20_000) });
    const j = await r.json().catch(() => ({})) as { success?: boolean };
    return r.ok && j.success === true;
  } catch { return false; }
}

/** The newest stored login code not exchanged yet. */
export async function latestUnusedCode(maxAgeMinutes?: number, includeUsed = false): Promise<string | null> {
  const r = await pool.query<{ code: string }>(`SELECT payload->>'code' AS code FROM social_inbound WHERE provider = 'instagram' AND kind = 'auth_code'
      AND COALESCE(payload->>'code','') <> '' ${maxAgeMinutes ? `AND received_at > now() - interval '${Math.floor(maxAgeMinutes)} minutes'` : ''}
      ORDER BY id DESC LIMIT 1`).catch(() => ({ rows: [] as { code: string }[] }));
  const code = String(r.rows[0]?.code ?? '').replace(/#_$/, '');
  if (!code) return null;
  const used = await getSecretFresh('instagram_code_used');
  return !includeUsed && used && code.endsWith(used) ? null : code;
}

export async function refreshInstagramToken(f: Fetch = fetch): Promise<{ ok: boolean; error?: string }> {
  const token = await getSecretFresh('instagram_access_token');
  if (!token) return { ok: false, error: 'no token' };
  const r = await f(`${GRAPH}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(20_000) });
  const j = await r.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error?: { message?: string } };
  if (!r.ok || !j.access_token) return { ok: false, error: String(j.error?.message ?? r.status).slice(0, 200) };
  await saveToken(j.access_token, j.expires_in);
  return { ok: true };
}

/**
 * From the reconcile sweep: once a day refresh the token; with no token yet, exchange a fresh stored code as soon
 * as the app secret is saved (a code lives about an hour).
 */
export async function sweepInstagram(now = new Date()): Promise<string> {
  const token = await getSecretFresh('instagram_access_token');
  if (!token) {
    if (!(await getSecret('instagram_app_secret'))) return 'waiting_for_secret';
    const code = await latestUnusedCode(60);
    if (!code) return 'waiting_for_login';
    const r = await exchangeInstagramCode(code);
    console.log(`[instagram] code exchange: ${r.ok ? 'ok' : r.error}`);
    return r.ok ? 'exchanged' : 'exchange_failed';
  }
  const last = Date.parse((await getSecretFresh('instagram_token_refreshed_at')) ?? '') || 0;
  if (now.getTime() - last < 24 * 3600_000) return 'fresh';
  const r = await refreshInstagramToken();
  if (!r.ok) console.error(`[instagram] token refresh failed: ${r.error}`);
  return r.ok ? 'refreshed' : 'refresh_failed';
}

export async function instagramStatus(): Promise<Record<string, unknown>> {
    return {
    appId: await igAppId(),
    appSecret: Boolean(await getSecret('instagram_app_secret')),
    token: Boolean(await getSecretFresh('instagram_access_token')),
    tokenExpiresAt: await getSecretFresh('instagram_token_expires_at'),
    userId: await getSecretFresh('instagram_user_id'),
    unusedCode: Boolean(await latestUnusedCode()),
  };
}
