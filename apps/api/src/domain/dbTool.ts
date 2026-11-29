/**
 * Owner, 29 Nov: «شمّا لازم يكون عندها أكسس على كل شيء… أكسس كامل على كل البيانات».
 * A READ-ONLY SQL tool over the whole Ops database for Shamma (owner's line only).
 * Safety: one SELECT/WITH statement, run inside a READ ONLY transaction with an 8 s
 * timeout and a 200-row cap. Secret columns (passwords, tokens, keys) are refused so
 * they can never end up in a WhatsApp message.
 */
import { pool } from '../db/pool.js';

const SECRET = /(password|passwd|token|secret|api_?key|refresh|private_key|hash|otp|session)/i;

let schemaCache: { at: number; text: string } | null = null;

/** Tables and their columns (secret columns hidden), cached 1 hour. */
export async function dbSchema(): Promise<string> {
  if (schemaCache && Date.now() - schemaCache.at < 3600_000) return schemaCache.text;
  const r = await pool.query<{ t: string; cols: string }>(
    `SELECT table_name AS t, string_agg(column_name || ':' || data_type, ', ' ORDER BY ordinal_position) AS cols
       FROM information_schema.columns WHERE table_schema = 'public' GROUP BY table_name ORDER BY table_name`);
  const text = r.rows.map((x) => {
    const cols = x.cols.split(', ').filter((c) => !SECRET.test(c.split(':')[0])).join(', ');
    return `${x.t}(${cols})`;
  }).join('\n');
  schemaCache = { at: Date.now(), text };
  return text;
}

export async function runReadOnlySql(sql: string): Promise<string> {
  const s = String(sql ?? '').trim().replace(/;\s*$/, '');
  if (!/^(select|with)\b/i.test(s)) return 'ERROR: only one SELECT (or WITH … SELECT) query is allowed';
  if (s.includes(';')) return 'ERROR: one statement only';
  if (SECRET.test(s)) return 'ERROR: secret columns (passwords, tokens, keys) are not available';
  const c = await pool.connect();
  try {
    await c.query('BEGIN TRANSACTION READ ONLY');
    await c.query(`SET LOCAL statement_timeout = '8s'`);
    const r = await c.query(`SELECT * FROM (${s}) q LIMIT 200`);
    await c.query('ROLLBACK');
    const rows = r.rows.map((row) => Object.fromEntries(Object.entries(row).filter(([k]) => !SECRET.test(k))));
    return JSON.stringify({ rows: rows.length, data: rows });
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    return `ERROR: ${(e as Error).message.slice(0, 300)}`;
  } finally {
    c.release();
  }
}
