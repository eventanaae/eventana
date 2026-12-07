/**
 * Tabby webhook auth (static X-Eventana-Signature echo), the registration
 * check/repair behind POST /api/team/tabby/webhook-check, the one-line
 * rejection log, and the public promo-snippet config.
 *
 * Nothing here may ever print or return the secret itself.
 */
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { closePool } from '../src/db/pool.js';
import { config, type ProviderConfig } from '../src/config.js';
import {
  TabbyProvider,
  findTabbySignatureHeader,
  secretFingerprint,
  tabbyHeaderMatches,
} from '../src/payments/tabby.js';
import {
  buildReport,
  checkTabbyWebhooks,
  redactTabbyWebhook,
  type TabbyWebhookApi,
} from '../src/payments/tabbyWebhookCheck.js';
import { receiveWebhook, rejectionLogLine } from '../src/domain/webhooks.js';

afterAll(async () => {
  await closePool();
});

const SECRET = 'whsec_test_current_secret_0123456789';
const STALE = 'whsec_test_old_secret_9876543210';
const OUR_URL = 'http://localhost:4000/api/webhooks/tabby';

function tabby(secret: string | null = SECRET): TabbyProvider {
  const cfg: ProviderConfig = {
    name: 'tabby',
    mode: 'sandbox',
    publicKey: 'pk_test_x',
    secretKey: 'sk_test_x',
    merchantCode: 'EEUAE',
    webhookSecret: secret,
    baseUrl: 'https://api.tabby.ai/api',
    missing: [],
  } as unknown as ProviderConfig;
  return new TabbyProvider(cfg);
}

describe('TabbyProvider.verifyWebhook', () => {
  it('accepts the exact registered value', () => {
    expect(tabby().verifyWebhook({ 'x-eventana-signature': SECRET })).toBe(true);
  });
  it('matches the header name case-insensitively', () => {
    expect(tabby().verifyWebhook({ 'X-Eventana-Signature': SECRET })).toBe(true);
    expect(tabby().verifyWebhook({ 'X-EVENTANA-SIGNATURE': SECRET })).toBe(true);
  });
  it('trims the value (and the stored secret)', () => {
    expect(tabby().verifyWebhook({ 'x-eventana-signature': `  ${SECRET}\n` })).toBe(true);
    expect(tabby(`${SECRET} `).verifyWebhook({ 'x-eventana-signature': SECRET })).toBe(true);
  });
  it('takes the first value of a repeated header', () => {
    expect(tabby().verifyWebhook({ 'x-eventana-signature': [SECRET, 'other'] })).toBe(true);
  });
  it('rejects a wrong, prefix, missing or empty value', () => {
    const p = tabby();
    expect(p.verifyWebhook({ 'x-eventana-signature': STALE })).toBe(false);
    expect(p.verifyWebhook({ 'x-eventana-signature': SECRET.slice(0, -1) })).toBe(false);
    expect(p.verifyWebhook({ 'x-eventana-signature': `${SECRET}x` })).toBe(false);
    expect(p.verifyWebhook({})).toBe(false);
    expect(p.verifyWebhook({ 'x-eventana-signature': '   ' })).toBe(false);
  });
  it('rejects everything when no secret is configured', () => {
    expect(tabby(null).verifyWebhook({ 'x-eventana-signature': '' })).toBe(false);
    expect(tabby('').verifyWebhook({ 'x-eventana-signature': 'anything' })).toBe(false);
  });
  it('helpers', () => {
    expect(findTabbySignatureHeader({ 'X-Eventana-Signature': ' a ' })).toBe('a');
    expect(findTabbySignatureHeader({ other: 'a' })).toBeUndefined();
    expect(tabbyHeaderMatches('', '')).toBe(false);
    expect(secretFingerprint(SECRET)).toBe(createHash('sha256').update(SECRET).digest('hex').slice(0, 8));
    expect(secretFingerprint('')).toBeNull();
  });
});

/** A fake Tabby /v1/webhooks store. */
function fakeTabby(initial: any[]) {
  let store = initial.map((w) => ({ ...w }));
  let next = 100;
  const calls = { deleted: [] as string[], registered: [] as Array<{ url: string; isTest: boolean }> };
  const api = (secretForRegister: string): TabbyWebhookApi => ({
    listWebhooks: async () => store.map((w) => ({ ...w })),
    deleteWebhook: async (id: string) => {
      calls.deleted.push(id);
      store = store.filter((w) => w.id !== id);
      return {};
    },
    registerWebhook: async (url: string, isTest: boolean) => {
      calls.registered.push({ url, isTest });
      const w = { id: `wh_${next++}`, url, is_test: isTest, header: { title: 'X-Eventana-Signature', value: secretForRegister } };
      store.push(w);
      return w;
    },
  });
  return { api, calls, get store() { return store; } };
}

describe('Tabby webhook check', () => {
  it('reports sandbox and live registrations without exposing values', async () => {
    const t = fakeTabby([
      { id: 'wh_1', url: OUR_URL, is_test: true, header: { title: 'X-Eventana-Signature', value: STALE } },
      { id: 'wh_2', url: OUR_URL, is_test: false, header: { title: 'X-Eventana-Signature', value: SECRET } },
    ]);
    const res = await checkTabbyWebhooks(t.api(SECRET), { mode: 'sandbox', ourUrl: OUR_URL, secret: SECRET });
    expect(res.before.sandbox).toHaveLength(1);
    expect(res.before.sandbox[0].valueMatches).toBe(false);
    expect(res.before.sandbox[0].valueSha256Prefix).toBe(secretFingerprint(STALE));
    expect(res.before.live[0].valueMatches).toBe(true);
    expect(res.before.secretSha256Prefix).toBe(secretFingerprint(SECRET));
    // sandbox mode needs a GOOD sandbox registration: the live one does not count.
    expect(res.before.ok).toBe(false);
    expect(res.fix).toBeUndefined();
    expect(t.calls.deleted).toEqual([]);
    const json = JSON.stringify(res);
    expect(json).not.toContain(SECRET);
    expect(json).not.toContain(STALE);
  });

  it('fix: deletes the stale registration and re-registers with the current secret (is_test by mode)', async () => {
    const t = fakeTabby([
      { id: 'wh_1', url: OUR_URL, is_test: true, header: { title: 'X-Eventana-Signature', value: STALE } },
      { id: 'wh_9', url: 'https://elsewhere.example/hook', is_test: true, header: { title: 'X', value: 'v' } },
    ]);
    const res = await checkTabbyWebhooks(t.api(SECRET), { mode: 'sandbox', ourUrl: OUR_URL, secret: SECRET, fix: true });
    expect(t.calls.deleted).toEqual(['wh_1']); // never someone else's URL
    expect(t.calls.registered).toEqual([{ url: OUR_URL, isTest: true }]);
    expect(res.fix?.registered?.ok).toBe(true);
    expect(res.after?.ok).toBe(true);
    expect(res.after?.sandbox.filter((v) => v.ours)).toHaveLength(1);
    expect(JSON.stringify(res)).not.toContain(SECRET);
  });

  it('fix in live mode registers is_test=false and removes duplicates', async () => {
    const t = fakeTabby([
      { id: 'a', url: OUR_URL, is_test: false, header: { title: 'X-Eventana-Signature', value: SECRET } },
      { id: 'b', url: OUR_URL, is_test: false, header: { title: 'X-Eventana-Signature', value: SECRET } },
    ]);
    const res = await checkTabbyWebhooks(t.api(SECRET), { mode: 'live', ourUrl: OUR_URL, secret: SECRET, fix: true });
    expect(t.calls.deleted).toEqual(['b']);
    expect(t.calls.registered).toEqual([]); // the good one is kept
    expect(res.after?.ok).toBe(true);
  });

  it('fix does nothing when the list call fails', async () => {
    const api: TabbyWebhookApi = {
      listWebhooks: async () => { throw new Error('tabby GET failed with 401'); },
      deleteWebhook: vi.fn(),
      registerWebhook: vi.fn(),
    };
    const res = await checkTabbyWebhooks(api, { mode: 'sandbox', ourUrl: OUR_URL, secret: SECRET, fix: true });
    expect(res.before.listError).toContain('401');
    expect(api.deleteWebhook).not.toHaveBeenCalled();
    expect(api.registerWebhook).not.toHaveBeenCalled();
  });

  it('accepts the {webhooks: [...]} response shape and a case-variant header title', () => {
    const r = buildReport(
      { webhooks: [{ id: 'x', url: `${OUR_URL}/`, is_test: true, header: { title: 'x-eventana-signature', value: ` ${SECRET} ` } }] },
      { mode: 'sandbox', ourUrl: OUR_URL, secret: SECRET },
    );
    expect(r.ok).toBe(true);
  });

  it('redacts header values for logging', () => {
    const out = JSON.stringify(redactTabbyWebhook([{ id: 'x', header: { title: 'X-Eventana-Signature', value: SECRET } }]));
    expect(out).not.toContain(SECRET);
    expect(out).toContain(secretFingerprint(SECRET)!);
  });
});

describe('rejected delivery log', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is one line with provider, header present yes/no and match=false, no values', () => {
    expect(rejectionLogLine('tabby', { 'X-Eventana-Signature': STALE })).toBe(
      '[webhook] rejected provider=tabby header_present=yes match=false',
    );
    expect(rejectionLogLine('tabby', {})).toBe('[webhook] rejected provider=tabby header_present=no match=false');
    expect(rejectionLogLine('tabby', { 'x-eventana-signature': STALE })).not.toContain(STALE);
  });

  it('a rejected delivery logs that line once, records the audit row, and answers 401', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await receiveWebhook({
      providerName: 'tabby',
      headers: { 'x-eventana-signature': 'definitely-wrong' },
      rawBody: JSON.stringify({ id: 'p_x', status: 'AUTHORIZED' }),
      async: false,
    });
    expect(res).toEqual({ httpStatus: 401, outcome: 'unsigned' });
    const lines = warn.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('[webhook] rejected'));
    expect(lines).toEqual(['[webhook] rejected provider=tabby header_present=yes match=false']);
    expect(warn.mock.calls.flat().join(' ')).not.toContain('definitely-wrong');
  });
});

describe('public Tabby promo config', () => {
  const tabbyCfg = config.providers.tabby as any;
  const saved = { ...tabbyCfg };
  afterEach(() => { Object.assign(tabbyCfg, saved); });

  it('is null while Tabby is simulated (the test default)', async () => {
    const { tabbyPromoConfig } = await import('../src/routes/public.js');
    expect(tabbyPromoConfig(true)).toBeNull();
  });

  it('live: PUBLIC key + merchant code only, never the secret', async () => {
    const { tabbyPromoConfig } = await import('../src/routes/public.js');
    Object.assign(tabbyCfg, { mode: 'live', publicKey: 'pk_live_abc', secretKey: 'sk_live_SECRET', merchantCode: 'EEUAE', webhookSecret: SECRET });
    const out = tabbyPromoConfig(false);
    expect(out).toEqual({ publicKey: 'pk_live_abc', merchantCode: 'EEUAE', live: true });
    expect(JSON.stringify(out)).not.toContain('sk_live');
    expect(JSON.stringify(out)).not.toContain(SECRET);
  });

  it('sandbox: only with the QA token, and never a non-pk key', async () => {
    const { tabbyPromoConfig } = await import('../src/routes/public.js');
    Object.assign(tabbyCfg, { mode: 'sandbox', publicKey: 'pk_test_abc', merchantCode: 'EEUAE' });
    expect(tabbyPromoConfig(false)).toBeNull();
    expect(tabbyPromoConfig(true)).toEqual({ publicKey: 'pk_test_abc', merchantCode: 'EEUAE', live: false });
    Object.assign(tabbyCfg, { publicKey: 'sk_test_oops' });
    expect(tabbyPromoConfig(true)).toBeNull();
  });
});

describe('POST /api/team/tabby/webhook-check', () => {
  async function app() {
    const { teamStatusRoutes } = await import('../src/routes/teamStatus.js');
    const Fastify = (await import('fastify')).default;
    const a = Fastify();
    await a.register(teamStatusRoutes);
    return a;
  }

  it('needs the office key', async () => {
    const res = await (await app()).inject({ method: 'POST', url: '/api/team/tabby/webhook-check', payload: {} });
    expect(res.statusCode).toBe(401);
  });

  it('answers 409 (no secret) when Tabby is not connected with real keys', async () => {
    const key = 'test-report-key-0123456789abcdef';
    process.env.MARKETING_REPORT_KEY = key;
    try {
      const res = await (await app()).inject({
        method: 'POST',
        url: '/api/team/tabby/webhook-check',
        headers: { 'x-report-key': key },
        payload: { fix: true },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toBe('tabby_not_connected');
    } finally {
      delete process.env.MARKETING_REPORT_KEY;
    }
  });
});
