/**
 * Secrets the API needs that are put in by a person through a one-time setup page,
 * so no key is ever typed into chat or shown on screen (owner rule: no codes).
 * Stored in the existing app_secrets (k, v) table; any query naming that table is refused by the read-only query guard.
 */
import { createHash, randomBytes } from 'node:crypto';
import { pool } from '../db/pool.js';

let ready = false;
async function ensure(): Promise<void> {
  if (ready) return;
  // app_secrets already exists (k, v, updated_at), shared with the Zoho token; reuse it.
  await pool.query(`CREATE TABLE IF NOT EXISTS app_setup_tokens (token_sha TEXT PRIMARY KEY, name TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ)`);
  ready = true;
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

let cache: Record<string, string> = {};
export async function getSecret(name: string): Promise<string | null> {
  if (cache[name]) return cache[name];
  await ensure();
  const r = await pool.query<{ v: string }>(`SELECT v FROM app_secrets WHERE k = $1`, [name]).catch(() => ({ rows: [] as { v: string }[] }));
  const v = r.rows[0]?.v ?? null;
  if (v) cache[name] = v;
  return v;
}

/** A single-use link token, valid 30 minutes. Returns the raw token (shown once to the team). */
export async function newSetupToken(name: string): Promise<string> {
  await ensure();
  const t = randomBytes(18).toString('base64url');
  await pool.query(`INSERT INTO app_setup_tokens (token_sha, name, expires_at) VALUES ($1,$2, now() + interval '30 minutes')`, [sha(t), name]);
  return t;
}

export async function useSetupToken(token: string, value: string): Promise<string | null> {
  await ensure();
  const r = await pool.query<{ name: string }>(`UPDATE app_setup_tokens SET used_at = now() WHERE token_sha = $1 AND used_at IS NULL AND expires_at > now() RETURNING name`, [sha(token)]);
  const name = r.rows[0]?.name;
  if (!name) return null;
  await pool.query(`INSERT INTO app_secrets (k, v, updated_at) VALUES ($1,$2, now()) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v, updated_at = now()`, [name, value.trim()]);
  delete cache[name];
  return name;
}

/** Saves a value the server itself obtained (e.g. the Instagram token after an OAuth exchange). Never logged. */
export async function setSecret(name: string, value: string): Promise<void> {
  await ensure();
  await pool.query(`INSERT INTO app_secrets (k, v, updated_at) VALUES ($1,$2, now()) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v, updated_at = now()`, [name, value]);
  cache[name] = value;
}

/** Reads a value fresh from the table (no cache), for values that change (expiry, last refresh). */
export async function getSecretFresh(name: string): Promise<string | null> {
  await ensure();
  const r = await pool.query<{ v: string }>(`SELECT v FROM app_secrets WHERE k = $1`, [name]).catch(() => ({ rows: [] as { v: string }[] }));
  const v = r.rows[0]?.v ?? null;
  if (v) cache[name] = v; else delete cache[name];
  return v;
}
