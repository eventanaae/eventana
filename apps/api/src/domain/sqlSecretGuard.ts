/**
 * Audit 11 Dec: the read-only SQL windows (Shamma's query_db / POST /api/team/query and
 * POST /api/ops/ro-query) must never hand out passwords, OAuth tokens or keys.
 *
 * Matching the SQL text or the output column names is not enough:
 * `SELECT row_to_json(t) FROM customers t` names no secret column, yet carries every
 * one. So we ask Postgres for the query's VERBOSE plan (EXPLAIN does not run the
 * query) and refuse it when the plan touches a secret column anywhere (output,
 * filter, join, sort), takes a whole row (`t.*`) of a table that has one, reads a
 * secrets table, or calls a function that runs SQL from a string or reads stats
 * samples (query_to_xml, table_to_xml, ts_stat, pg_stats).
 */
import type { PoolClient } from 'pg';

export const SECRET_COLUMN = /(password|passwd|token|secret|api_?key|refresh|private_key|hash|otp|session)/i;

/** Matches the regex but hold no secret (counts, flags, dates). */
const NOT_SECRET = new Set([
  'ai_runs.input_tokens',
  'ai_runs.output_tokens',
  'team_members.must_set_password',
  'quickbooks_connection.refresh_expires_at',
]);

/** Whole tables that hold secrets under harmless column names (k/v), or the board token as a key. */
export const BLOCKED_TABLES = new Set(['app_secrets', 'app_setup_tokens', 'app_kv']);

/** Functions/relations that run SQL from a string or expose sampled column values. */
const BLOCKED_FN = /(?<![\w$])(\w*_to_xml\w*|ts_stat|pg_statistic\w*|pg_stats\w*|lo_\w+|dblink\w*|pg_read_\w+|pg_ls_\w+)(?![\w$])/i;

export interface SecretMap {
  /** Secret column names (any table). */
  columns: Set<string>;
  /** Tables that have at least one secret column. */
  tables: Set<string>;
}

let cache: { at: number; map: SecretMap } | null = null;

export async function loadSecretMap(client: Pick<PoolClient, 'query'>): Promise<SecretMap> {
  if (cache && Date.now() - cache.at < 3600_000) return cache.map;
  const r = await client.query<{ t: string; c: string }>(
    `SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public'`);
  const map: SecretMap = { columns: new Set(), tables: new Set() };
  for (const { t, c } of r.rows) {
    if (!SECRET_COLUMN.test(c) || NOT_SECRET.has(`${t}.${c}`)) continue;
    map.columns.add(c.toLowerCase());
    map.tables.add(t);
  }
  cache = { at: Date.now(), map };
  return map;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Pure check of an `EXPLAIN (VERBOSE, FORMAT JSON)` result. Returns a reason, or null when safe. */
export function planViolation(plan: unknown, secrets: SecretMap): string | null {
  const strings: string[] = [];
  const aliases = new Set<string>();
  let blocked: string | null = null;
  const walk = (n: unknown) => {
    if (typeof n === 'string') { strings.push(n.replace(/"/g, '')); return; }
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (!n || typeof n !== 'object') return;
    const o = n as Record<string, unknown>;
    const rel = typeof o['Relation Name'] === 'string' ? (o['Relation Name'] as string) : null;
    const schema = typeof o['Schema'] === 'string' ? (o['Schema'] as string) : 'public';
    if (rel && schema === 'public') {
      if (BLOCKED_TABLES.has(rel)) blocked = rel;
      if (secrets.tables.has(rel)) aliases.add(typeof o['Alias'] === 'string' ? (o['Alias'] as string) : rel);
    }
    for (const v of Object.values(o)) walk(v);
  };
  walk(plan);
  if (blocked) return `table ${blocked} is not available`;
  const text = strings.join('\n');
  const fn = text.match(BLOCKED_FN);
  if (fn) return `${fn[1]} is not allowed`;
  if (secrets.columns.size) {
    const col = text.match(new RegExp(`(?<![\\w$])(${[...secrets.columns].map(esc).join('|')})(?![\\w$])`, 'i'));
    if (col) return `secret column ${col[1]} is not available; list only the columns you need`;
  }
  for (const a of aliases) {
    if (new RegExp(`(?<![\\w$])${esc(a)}\\.\\*`, 'i').test(text)) {
      return `a whole row of a table with secret columns is not available; list only the columns you need`;
    }
  }
  return null;
}

/**
 * Explains `sql` (with the same params) on this client and checks the plan.
 * Call inside the READ ONLY transaction, before running the query.
 */
export async function secretGuard(client: Pick<PoolClient, 'query'>, sql: string, values: unknown[] = []): Promise<string | null> {
  const secrets = await loadSecretMap(client);
  const r = await client.query({ text: `EXPLAIN (VERBOSE, FORMAT JSON) ${sql}`, values } as never);
  const rows = (r as unknown as { rows: Array<Record<string, unknown>> }).rows;
  const plan = rows[0]?.['QUERY PLAN'];
  if (plan == null) return 'could not check the query';
  return planViolation(typeof plan === 'string' ? JSON.parse(plan) : plan, secrets);
}
