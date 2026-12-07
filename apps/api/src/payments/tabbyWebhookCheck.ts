/**
 * Tabby webhook registration check (and optional repair).
 *
 * Tabby authenticates every webhook by echoing back, in X-Eventana-Signature,
 * the static value we gave it when the webhook was registered. If that stored
 * value drifts from our TABBY_WEBHOOK_SECRET, every delivery is answered 401.
 *
 * This lists what Tabby has stored (sandbox = is_test true, live = is_test
 * false), and says for each registration whether its header value equals our
 * current secret. Only true/false and an 8-char sha256 prefix ever leave this
 * module: never the secret, never the stored value.
 *
 * With fix=true it deletes our stale registration(s) for /api/webhooks/tabby
 * (header value not equal to our secret, or a duplicate) and, if no good one
 * remains for the current mode, registers a fresh one with the current secret,
 * then lists again.
 */
import { TABBY_SIGNATURE_HEADER, secretFingerprint, tabbyHeaderMatches } from './tabby.js';

export interface TabbyWebhookApi {
  listWebhooks(): Promise<unknown>;
  deleteWebhook(id: string): Promise<unknown>;
  registerWebhook(url: string, isTest: boolean): Promise<unknown>;
}

export interface WebhookRegistrationView {
  id: string;
  url: string;
  ours: boolean;
  isTest: boolean | null;
  headerTitle: string | null;
  headerTitleOk: boolean;
  /** Stored header value === our current TABBY_WEBHOOK_SECRET (trimmed). */
  valueMatches: boolean;
  /** First 8 hex of sha256(stored value); null when Tabby returns no value. */
  valueSha256Prefix: string | null;
}

export interface TabbyWebhookReport {
  mode: string;
  ourUrl: string;
  secretConfigured: boolean;
  secretSha256Prefix: string | null;
  sandbox: WebhookRegistrationView[];
  live: WebhookRegistrationView[];
  /** Registrations whose is_test flag Tabby did not return. */
  unknown: WebhookRegistrationView[];
  /** A registration for our URL in the CURRENT mode whose value matches. */
  ok: boolean;
  listError?: string;
}

export interface TabbyWebhookCheckResult {
  before: TabbyWebhookReport;
  fix?: {
    deleted: Array<{ id: string; ok: boolean; error?: string }>;
    registered: { isTest: boolean; ok: boolean; id?: string; error?: string } | null;
  };
  after?: TabbyWebhookReport;
}

function toList(raw: unknown): any[] {
  if (Array.isArray(raw)) return raw;
  const r = raw as any;
  if (Array.isArray(r?.webhooks)) return r.webhooks;
  if (Array.isArray(r?.data)) return r.data;
  if (Array.isArray(r?.items)) return r.items;
  if (r && typeof r === 'object' && (r.id || r.url)) return [r];
  return [];
}

function isTestOf(w: any): boolean | null {
  const v = w?.is_test ?? w?.isTest;
  if (typeof v === 'boolean') return v;
  if (v === 'true') return true;
  if (v === 'false') return false;
  return null;
}

/** True when a registration URL points at our Tabby webhook route. */
export function isOurTabbyUrl(url: unknown, ourUrl: string): boolean {
  const u = String(url ?? '').trim().replace(/\/+$/, '');
  if (!u) return false;
  return u === ourUrl.replace(/\/+$/, '') || /\/api\/webhooks\/tabby$/i.test(u);
}

export function viewRegistration(w: any, ourUrl: string, secret: string | null): WebhookRegistrationView {
  const header = w?.header ?? w?.headers ?? null;
  const title: string | null = header && typeof header.title === 'string' ? header.title : null;
  const value: string | undefined = header && typeof header.value === 'string' ? header.value : undefined;
  return {
    id: String(w?.id ?? ''),
    url: String(w?.url ?? ''),
    ours: isOurTabbyUrl(w?.url, ourUrl),
    isTest: isTestOf(w),
    headerTitle: title,
    headerTitleOk: !!title && title.trim().toLowerCase() === TABBY_SIGNATURE_HEADER.toLowerCase(),
    valueMatches: tabbyHeaderMatches(value, secret),
    valueSha256Prefix: secretFingerprint(value),
  };
}

export function buildReport(
  raw: unknown,
  opts: { mode: string; ourUrl: string; secret: string | null; listError?: string },
): TabbyWebhookReport {
  const views = toList(raw).map((w) => viewRegistration(w, opts.ourUrl, opts.secret));
  const wantTest = opts.mode !== 'live';
  const good = (v: WebhookRegistrationView) => v.ours && v.valueMatches && v.headerTitleOk;
  const ok = views.some((v) => good(v) && (v.isTest === null || v.isTest === wantTest));
  return {
    mode: opts.mode,
    ourUrl: opts.ourUrl,
    secretConfigured: Boolean(opts.secret),
    secretSha256Prefix: secretFingerprint(opts.secret),
    sandbox: views.filter((v) => v.isTest === true),
    live: views.filter((v) => v.isTest === false),
    unknown: views.filter((v) => v.isTest === null),
    ok,
    ...(opts.listError ? { listError: opts.listError } : {}),
  };
}

async function report(api: TabbyWebhookApi, opts: { mode: string; ourUrl: string; secret: string | null }) {
  try {
    return buildReport(await api.listWebhooks(), opts);
  } catch (e) {
    return buildReport([], { ...opts, listError: (e as Error).message });
  }
}

export async function checkTabbyWebhooks(
  api: TabbyWebhookApi,
  opts: { mode: string; ourUrl: string; secret: string | null; fix?: boolean },
): Promise<TabbyWebhookCheckResult> {
  const base = { mode: opts.mode, ourUrl: opts.ourUrl, secret: opts.secret };
  const before = await report(api, base);
  if (!opts.fix) return { before };
  if (!opts.secret) {
    return { before, fix: { deleted: [], registered: { isTest: opts.mode !== 'live', ok: false, error: 'TABBY_WEBHOOK_SECRET not set' } } };
  }
  if (before.listError) {
    return { before, fix: { deleted: [], registered: { isTest: opts.mode !== 'live', ok: false, error: 'could not list webhooks; nothing changed' } } };
  }

  const wantTest = opts.mode !== 'live';
  const all = [...before.sandbox, ...before.live, ...before.unknown].filter((v) => v.ours && v.id);
  // Keep at most ONE good registration per environment; every other one of
  // ours (stale value, wrong header title, or a duplicate) is deleted.
  const keptFor = new Set<string>();
  const toDelete: WebhookRegistrationView[] = [];
  for (const v of all) {
    const env = v.isTest === null ? 'unknown' : v.isTest ? 'sandbox' : 'live';
    if (v.valueMatches && v.headerTitleOk && !keptFor.has(env)) keptFor.add(env);
    else toDelete.push(v);
  }

  const deleted: Array<{ id: string; ok: boolean; error?: string }> = [];
  for (const v of toDelete) {
    try {
      await api.deleteWebhook(v.id);
      deleted.push({ id: v.id, ok: true });
    } catch (e) {
      deleted.push({ id: v.id, ok: false, error: (e as Error).message });
    }
  }

  const haveGoodForMode = keptFor.has(wantTest ? 'sandbox' : 'live') || keptFor.has('unknown');
  let registered: NonNullable<TabbyWebhookCheckResult['fix']>['registered'] = null;
  if (!haveGoodForMode) {
    try {
      const res: any = await api.registerWebhook(opts.ourUrl, wantTest);
      registered = { isTest: wantTest, ok: true, ...(res?.id ? { id: String(res.id) } : {}) };
    } catch (e) {
      registered = { isTest: wantTest, ok: false, error: (e as Error).message };
    }
  }

  const after = await report(api, base);
  return { before, fix: { deleted, registered }, after };
}

/** Copy of a Tabby webhook object with the header value removed (safe to log/return). */
export function redactTabbyWebhook(w: unknown): unknown {
  if (Array.isArray(w)) return w.map(redactTabbyWebhook);
  if (!w || typeof w !== 'object') return w;
  const o: any = { ...(w as any) };
  for (const key of ['webhooks', 'data', 'items']) if (Array.isArray(o[key])) o[key] = o[key].map(redactTabbyWebhook);
  for (const key of ['header', 'headers']) {
    if (o[key] && typeof o[key] === 'object') {
      const h = { ...o[key] };
      if ('value' in h) h.value = h.value ? `[redacted sha256:${secretFingerprint(String(h.value))}]` : h.value;
      o[key] = h;
    }
  }
  return o;
}
