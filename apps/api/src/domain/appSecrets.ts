/**
 * Secrets the API needs that are put in by a person through a one-time setup page,
 * so no key is ever typed into chat or shown on screen (owner rule: no codes).
 * Column name `secret_value` is filtered out of every query_db / team query result.
 */
import { createHash, randomBytes } from 'node:crypto';
import { pool } from '../db/pool.js';

let ready = false;
async function ensure(): Promise<void> {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS app_secrets (name TEXT PRIMARY KEY, secret_value TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS app_setup_tokens (token_sha TEXT PRIMARY KEY, name TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ)`);
  ready = true;
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

let cache: Record<string, string> = {};
export async function getSecret(name: string): Promise<string | null> {
  if (cache[name]) return cache[name];
  await ensure();
  const r = await pool.query<{ secret_value: string }>(`SELECT secret_value FROM app_secrets WHERE name = $1`, [name]).catch(() => ({ rows: [] as { secret_value: string }[] }));
  const v = r.rows[0]?.secret_value ?? null;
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
  await pool.query(`INSERT INTO app_secrets (name, secret_value) VALUES ($1,$2) ON CONFLICT (name) DO UPDATE SET secret_value = EXCLUDED.secret_value, updated_at = now()`, [name, value.trim()]);
  delete cache[name];
  return name;
}
