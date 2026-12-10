/** Audit 11 Dec (security): secret columns, Cloudinary signer, TV code tries, log redaction. */
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, pool } from '../src/db/pool.js';
import { runReadOnlySql } from '../src/domain/dbTool.js';
import { secretGuard } from '../src/domain/sqlSecretGuard.js';
import { readOnlyGate } from '../src/routes/opsReadOnly.js';
import { redactUrl } from '../src/util/redactUrl.js';
import { tvResetForTests, tvTryAllowed, tvTryFailed } from '../src/domain/officeBoard.js';

afterAll(async () => {
  await closePool();
});

async function guard(sql: string, values: unknown[] = []) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN READ ONLY');
    return await secretGuard(c, sql, values);
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    c.release();
  }
}

describe('secret columns never leave the read-only SQL windows', () => {
  it('refuses whole-row and indirect reads of secret tables', async () => {
    for (const sql of [
      'SELECT row_to_json(t) AS j FROM customers t',
      'SELECT to_jsonb(c) - $1 AS j FROM customers c',
      'SELECT t FROM team_members t',
      'SELECT array_agg(c)::text FROM customers c',
      'SELECT x FROM (SELECT * FROM customers) x',
      'SELECT id FROM customers WHERE password_hash LIKE $1',
      'SELECT U&"refresh\\005Ftoken" FROM quickbooks_connection',
      'SELECT * FROM google_oauth_connection',
      'SELECT k, v FROM app_secrets',
      'SELECT k FROM app_kv',
      `SELECT query_to_xml('select * from customers', true, false, '')`,
      `SELECT histogram_bounds::text FROM pg_stats WHERE tablename = 'customers'`,
    ]) {
      const values = sql.includes('$1') ? ['x'] : [];
      expect(await guard(sql, values), sql).not.toBeNull();
    }
  });
  it('still lets ordinary reads through', async () => {
    for (const sql of [
      'SELECT id, name, phone FROM customers LIMIT 1',
      'SELECT count(*) FROM events',
      'SELECT input_tokens, output_tokens FROM ai_runs LIMIT 1',
      'SELECT id, must_set_password FROM team_members LIMIT 1',
    ]) expect(await guard(sql), sql).toBeNull();
  });
  it("Shamma's query_db refuses row_to_json on customers", async () => {
    const out = await runReadOnlySql('SELECT row_to_json(t) AS j FROM customers t');
    expect(out.startsWith('ERROR')).toBe(true);
    expect(JSON.parse(await runReadOnlySql('SELECT count(*)::int AS n FROM customers')).rows).toBe(1);
  });
  it('ro-query refuses EXPLAIN ANALYZE (it runs the query)', () => {
    expect(readOnlyGate('EXPLAIN ANALYZE SELECT id FROM customers').ok).toBe(false);
    expect(readOnlyGate('explain (analyse) select 1').ok).toBe(false);
    expect(readOnlyGate('EXPLAIN SELECT id FROM customers').ok).toBe(true);
  });
});

describe('Cloudinary customer signer', () => {
  it('signs allowed_formats for customer uploads only', async () => {
    const { config } = await import('../src/config.js');
    const c = config.cloudinary as { cloudName: string; apiKey: string; apiSecret: string };
    const saved = { ...c };
    Object.assign(c, { cloudName: 'demo', apiKey: 'k', apiSecret: 's3cret' });
    try {
      const { signUpload, CUSTOMER_IMAGE_FORMATS } = await import('../src/integrations/cloudinary.js');
      const { createHash } = await import('node:crypto');
      const s = signUpload('eventana/themes', { imagesOnly: true })!;
      expect(s.allowedFormats).toBe(CUSTOMER_IMAGE_FORMATS);
      const want = createHash('sha1')
        .update(`allowed_formats=${CUSTOMER_IMAGE_FORMATS}&folder=eventana/themes&timestamp=${s.timestamp}s3cret`)
        .digest('hex');
      expect(s.signature).toBe(want);
      const staff = signUpload('eventana/receipts')!;
      expect(staff.allowedFormats).toBeUndefined();
    } finally {
      Object.assign(c, saved);
    }
  });
});

describe('office TV code', () => {
  it('stops an IP after 10 wrong codes', () => {
    tvResetForTests();
    const now = 1_000_000;
    for (let i = 0; i < 10; i++) { expect(tvTryAllowed('1.1.1.1', now)).toBe(true); tvTryFailed('1.1.1.1', now); }
    expect(tvTryAllowed('1.1.1.1', now)).toBe(false);
    expect(tvTryAllowed('2.2.2.2', now)).toBe(true);
    expect(tvTryAllowed('1.1.1.1', now + 11 * 60_000)).toBe(true);
    tvResetForTests();
  });
});

describe('request-log redaction', () => {
  it('hides ?k=, ?t=, board and TV links', () => {
    expect(redactUrl('/api/voice-rec/x?k=abc&lang=ar')).toBe('/api/voice-rec/x?k=[redacted]&lang=ar');
    expect(redactUrl('/setup/secret?t=zzz')).toBe('/setup/secret?t=[redacted]');
    expect(redactUrl('/api/orders/1?t=tok')).toBe('/api/orders/1?t=[redacted]');
    expect(redactUrl('/board/abcdefghijklmnopqrstuv/data')).toBe('/board/[redacted]/data');
    expect(redactUrl('/tv/1234')).toBe('/tv/[redacted]');
    expect(redactUrl('/api/webhooks/360dialog/secret?x=1')).toBe('/api/webhooks/360dialog/[redacted]?x=1');
    expect(redactUrl('/api/events?date=2026-12-11')).toBe('/api/events?date=2026-12-11');
  });
});
