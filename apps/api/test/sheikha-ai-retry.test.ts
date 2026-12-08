import { test, expect } from 'vitest';
import { pool } from '../src/db/pool.js';
import { failedAnswerToRetry, AI_RETRY_MAX } from '../src/domain/sheikhaCustomer.js';

// Night review 9 Dec: 18 customer messages on 8 Dec ended as 'ai_failed' and nobody answered them.
test('an answer the AI failed is tried again after 10 minutes, at most 3 times', async () => {
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_customer_replies (id BIGSERIAL PRIMARY KEY, phone TEXT NOT NULL, inbound_id TEXT UNIQUE, inbound TEXT,
    mode TEXT NOT NULL, reply TEXT, escalation TEXT, status TEXT NOT NULL, error TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS app_kv (k TEXT PRIMARY KEY)`);
  await pool.query(`DELETE FROM ai_customer_replies WHERE inbound_id LIKE 'retry-test-%'`);
  await pool.query(`DELETE FROM app_kv WHERE k LIKE 'sheikha_ai_retry:retry-test-%'`);
  await pool.query(`INSERT INTO ai_customer_replies (phone, inbound_id, inbound, mode, status, created_at) VALUES
    ('971500000001','retry-test-fresh','hi','away','ai_failed', now() - interval '2 minutes'),
    ('971500000002','retry-test-old','hi','away','ai_failed', now() - interval '12 minutes'),
    ('971500000003','retry-test-sent','hi','away','sent', now() - interval '30 minutes')`);
  expect(await failedAnswerToRetry('retry-test-fresh')).toBe(false); // too soon
  expect(await failedAnswerToRetry('retry-test-sent')).toBe(false);  // answered
  for (let i = 0; i < AI_RETRY_MAX; i++) expect(await failedAnswerToRetry('retry-test-old')).toBe(true);
  expect(await failedAnswerToRetry('retry-test-old')).toBe(false);   // gave up after 3 tries
  await pool.query(`DELETE FROM ai_customer_replies WHERE inbound_id LIKE 'retry-test-%'`);
  await pool.query(`DELETE FROM app_kv WHERE k LIKE 'sheikha_ai_retry:retry-test-%'`);
});
