import {
  cacheGet, cachePut, clearOfflineData, deviceOffline, enqueue, flushOutbox, getOfflineState,
  isQueueable, markOffline, markOnline, type OutboxItem,
} from './offline';

/** Delivery vehicles (owner, 12 Dec: "Our van" added). Same list as the API's DELIVERY_VEHICLES. */
export const DELIVERY_VEHICLES = ['small', 'big', 'van'] as const;
export type DeliveryVehicle = typeof DELIVERY_VEHICLES[number];
export function vehicleLabel(v: string | null | undefined): string {
  return v === 'van' ? '🚐 Our van' : v === 'big' ? '🚛 Big truck' : v === 'small' ? '🚚 Small truck' : `${v ?? ''} truck`.trim();
}

/**
 * Dashboard API client. Every call carries the staff token; the API
 * rejects the whole /api/admin surface without it.
 */
/**
 * Render blueprints can only inject another service's HOST, not a full
 * URL, so accept either and add the scheme when it is missing.
 */
function apiBase(): string {
  const raw = String(
    import.meta.env.VITE_API_URL ?? import.meta.env.VITE_API_HOST ?? '',
  ).trim().replace(/\/+$/, '');
  if (!raw) return 'http://localhost:4000';
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

const BASE = apiBase();

/** The deployed build id (git SHA) from the API health check — used to detect a
 *  new deployment and auto-reload a long-open dashboard session. */
export async function fetchBuildCommit(): Promise<string | null> {
  try {
    const r = await fetch(`${BASE}/health`, { cache: 'no-store' });
    const j = await r.json();
    return j?.commit ?? null;
  } catch {
    return null;
  }
}

/**
 * Shrink a photo before upload so modern phone shots (often 10–15 MB) never hit
 * Cloudinary's 10 MB cap. Downscales to a max edge and re-encodes as JPEG. Only
 * touches raster images above a small threshold; anything it can't decode (or a
 * result that isn't smaller) falls through to the original file unchanged, so a
 * failure never blocks the upload — it just uploads the original as before.
 */
async function compressImage(file: File, maxEdge = 2400, quality = 0.85): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= 1_800_000) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
    if (!blob || blob.size >= file.size) return file; // no real gain — keep original
    const name = file.name.replace(/\.(png|webp|heic|heif|gif|bmp|tiff?|jpe?g)$/i, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() });
  } catch {
    return file;
  }
}

/**
 * Staff access token. Entered by the staff member on this device (so it is
 * never baked into a distributed app binary), with a build-time fallback for
 * the web deployment. A stepping stone to real staff SSO.
 */
const STAFF_TOKEN_KEY = 'eventana.staffToken';

// The session token is persisted in BOTH localStorage and a first-party cookie.
// Some contexts the team actually uses — the in-app browsers inside WhatsApp /
// Instagram, and Safari private mode — drop or partition localStorage between
// loads, which logged people out on every refresh. A 30-day cookie survives
// those better, so we write to both and read from whichever still has it.
const TOKEN_COOKIE = 'ev_staff';
function readCookie(name: string): string {
  try {
    const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  } catch { return ''; }
}
function writeCookie(name: string, value: string, days: number): void {
  try {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${days * 86400}; Path=/; SameSite=Lax${secure}`;
  } catch { /* ignore */ }
}
function deleteCookie(name: string): void {
  try { document.cookie = `${name}=; Max-Age=0; Path=/`; } catch { /* ignore */ }
}

export function getStaffToken(): string {
  // Security cutover (2026-08-27): the dashboard NO LONGER carries a baked
  // owner token. Access requires a real login — a session token stored by
  // email/password sign-in (or, as an emergency backdoor, a token pasted under
  // "Advanced"). No credential ships in the public bundle any more.
  let ls = '';
  try { ls = localStorage.getItem(STAFF_TOKEN_KEY) || ''; } catch { ls = ''; }
  if (ls) return ls;
  // localStorage was empty/blocked — fall back to the cookie and, if found,
  // mirror it back into localStorage so the rest of the app behaves normally.
  const ck = readCookie(TOKEN_COOKIE);
  if (ck) { try { localStorage.setItem(STAFF_TOKEN_KEY, ck); } catch { /* ignore */ } }
  return ck;
}
export function setStaffToken(t: string): void {
  const v = t.trim();
  try { localStorage.setItem(STAFF_TOKEN_KEY, v); } catch { /* storage blocked — cookie still holds it */ }
  writeCookie(TOKEN_COOKIE, v, 30);
}
export function clearStaffToken(): void {
  try { localStorage.removeItem(STAFF_TOKEN_KEY); } catch { /* ignore */ }
  // Signing out also wipes the copies saved on this phone for offline use.
  clearOfflineData();
  deleteCookie(TOKEN_COOKIE);
}
export function hasStaffToken(): boolean {
  return getStaffToken().length > 0;
}

// ── Owner "view as" (preview) ────────────────────────────────────────────────
// The owner can preview a team member's dashboard. We stash the owner's own
// session, swap in the member's, and restore it on exit — all client-side.
const OWNER_BACKUP_KEY = 'eventana.ownerBackupToken';
const PREVIEW_META_KEY = 'eventana.previewAs';

// NOTE: these live in localStorage (not sessionStorage) on purpose. Mobile
// Safari drops sessionStorage on reload/tab-switch, which used to strand the
// owner inside a previewed account with no "Exit preview" bar. localStorage
// survives reloads, so the bar always comes back and exit always restores.
export function isPreviewing(): { name: string; role: string } | null {
  try {
    const raw = localStorage.getItem(PREVIEW_META_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
export function startPreview(token: string, name: string, role: string): void {
  try {
    localStorage.setItem(OWNER_BACKUP_KEY, getStaffToken());
    localStorage.setItem(PREVIEW_META_KEY, JSON.stringify({ name, role }));
    setStaffToken(token);
    window.location.reload();
  } catch { /* ignore */ }
}
export function exitPreview(): void {
  try {
    const owner = localStorage.getItem(OWNER_BACKUP_KEY);
    localStorage.removeItem(OWNER_BACKUP_KEY);
    localStorage.removeItem(PREVIEW_META_KEY);
    if (owner) setStaffToken(owner); else clearStaffToken();
    window.location.reload();
  } catch { /* ignore */ }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// The free-tier API sleeps after ~15 min idle and cold-starts on the next
// request (~50s), during which it may refuse the connection or return a 502.
// Retry through that window so the dashboard reconnects on its own instead of
// showing "Can't reach the Eventana engine". A thrown fetch means nothing
// reached the server (safe to retry anything); a gateway 5xx is only retried
// for idempotent GETs.
const COLD_START_BACKOFF_MS = [2000, 4000, 6000, 8000, 10000, 12000];

// A single place the UI can hook to surface any failed request, so a broken
// load or a failed action is never silent (spinner-forever / no-op button).
let onApiError: ((message: string) => void) | null = null;
export function setApiErrorHandler(fn: ((message: string) => void) | null): void {
  onApiError = fn;
}

/** Returned (instead of the server's reply) when an action was saved offline. */
export interface QueuedOffline { queued: true }
export const isQueued = (r: unknown): r is QueuedOffline => !!r && typeof r === 'object' && (r as any).queued === true;

// Login / password calls are never cached or served from the device.
const isAuthPath = (path: string) =>
  path.startsWith('/api/staff/login') || path.startsWith('/api/staff/forgot') || path.startsWith('/api/staff/set-password');

const OFFLINE_NO_CACHE = 'No internet — this screen hasn’t been opened on this phone yet. Connect once and it will work offline after that.';
const OFFLINE_NOT_QUEUEABLE = 'No internet — this action needs a connection. Please try again when you’re back online.';

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const idempotent = method === 'GET';
  const token = getStaffToken();
  const cacheable = idempotent && !!token && !isAuthPath(path);
  const queueable = !idempotent && !!token && isQueueable(method, path);
  // Stamp a queueable JSON action with a one-off id so the server can drop a
  // replay of a send that did reach it (answer lost on a bad connection).
  if (queueable && typeof init.body === 'string') {
    try {
      const parsed = JSON.parse(init.body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && !parsed._cid) {
        const cid = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
        init = { ...init, body: JSON.stringify({ ...parsed, _cid: cid }) };
      }
    } catch { /* not JSON — leave as is */ }
  }

  // Offline fallbacks: a GET serves this phone's saved copy; a queueable action
  // is saved to the outbox and sent later. Anything else fails with a clear reason.
  const fallback = async (): Promise<T> => {
    if (cacheable) {
      const hit = await cacheGet(path, token);
      if (hit) { markOffline(hit.at); return hit.body as T; }
      markOffline(null);
      throw new Error(OFFLINE_NO_CACHE);
    }
    markOffline(null);
    if (queueable) {
      await enqueue({ kind: 'json', token, at: Date.now(), method, path, body: typeof init.body === 'string' ? init.body : null });
      return { queued: true } as T;
    }
    onApiError?.(OFFLINE_NOT_QUEUEABLE);
    throw new Error(OFFLINE_NOT_QUEUEABLE);
  };
  // No network at all: answer straight away instead of retrying for ~40s.
  if (deviceOffline() && (cacheable || !idempotent)) return fallback();

  const opts: RequestInit = {
    ...init,
    // Never serve a stale cached response: the dashboard must always reflect the
    // live state (e.g. a team pick must show up immediately, not a cached team).
    cache: 'no-store',
    headers: {
      'content-type': 'application/json',
      'x-staff-token': getStaffToken(),
      ...(init.headers ?? {}),
    },
  };
  let res: Response;
  let attempt = 0;
  for (;;) {
    try {
      res = await fetch(`${BASE}${path}`, opts);
      const gateway = res.status === 502 || res.status === 503 || res.status === 504;
      if (gateway && idempotent && attempt < COLD_START_BACKOFF_MS.length) {
        await sleep(COLD_START_BACKOFF_MS[attempt++]);
        continue;
      }
      break;
    } catch (err) {
      // Connected to Wi-Fi/data but nothing gets through: with a saved copy (or a
      // queueable action) don't sit through the cold-start retries — use it now.
      if (cacheable || queueable) {
        if (!cacheable || (await cacheGet(path, token))) return fallback();
      }
      // Only retry idempotent (GET) requests — re-sending a POST could double-apply.
      if (idempotent && attempt < COLD_START_BACKOFF_MS.length) { await sleep(COLD_START_BACKOFF_MS[attempt++]); continue; }
      onApiError?.('Network error — please check your connection and try again.');
      throw err;
    }
  }
  // The server is still waking up (gateway error after every retry): a saved copy beats an error screen.
  if (cacheable && (res.status === 502 || res.status === 503 || res.status === 504) && (await cacheGet(path, token))) return fallback();
  markOnline();
  const text = await res.text();
  let body: any = null;
  if (text) { try { body = JSON.parse(text); } catch { body = null; } }
  if (!res.ok) {
    const message = body?.message ?? body?.error ?? `Request failed (${res.status})`;
    // A dead SESSION (401) — an expired token, or the account was deactivated —
    // must NOT leave the app stuck on a misleading "offline / can't reach the
    // engine" screen. Clear the dead token and bounce to the login screen so the
    // user simply signs in again. Only when we HELD a token (we thought we were
    // logged in): a 401 from the login/forgot/set-password calls themselves means
    // "wrong credentials / bad link", which the caller shows — don't loop on those.
    const authPath = path.startsWith('/api/staff/login') || path.startsWith('/api/staff/forgot') || path.startsWith('/api/staff/set-password');
    if (res.status === 401 && getStaffToken() && !authPath) {
      clearStaffToken();
      onApiError?.('Your session ended — please sign in again.');
      try { window.location.reload(); } catch { /* ignore */ }
      throw new Error('session_expired');
    }
    // A 403 means this role simply can't see this data — the UI already hides the
    // relevant controls, so surfacing "Managers only" as a red toast just confuses
    // staff. Swallow the toast for permission errors (the caller still gets the throw).
    if (res.status !== 403) onApiError?.(message);
    throw new Error(message);
  }
  if (cacheable) cachePut(path, token, body);
  return body as T;
}

/* ── offline outbox replay ─────────────────────────────────────────────────── */

/** Upload a photo to Cloudinary under a given session (used live and on replay). */
async function uploadWith(token: string, file: Blob, fileName: string, folder: string): Promise<string> {
  const signRes = await fetch(`${BASE}/api/admin/uploads/sign`, {
    method: 'POST', cache: 'no-store',
    headers: { 'content-type': 'application/json', 'x-staff-token': token },
    body: JSON.stringify({ folder }),
  });
  const s = await signRes.json().catch(() => null);
  if (!signRes.ok || !s) throw Object.assign(new Error(s?.message ?? s?.error ?? `Upload failed (${signRes.status})`), { status: signRes.status });
  const asFile = file instanceof File ? file : new File([file], fileName, { type: file.type || 'image/jpeg' });
  const uploadFile = await compressImage(asFile);
  const form = new FormData();
  form.append('file', uploadFile);
  form.append('api_key', s.apiKey);
  form.append('timestamp', String(s.timestamp));
  form.append('signature', s.signature);
  form.append('folder', s.folder);
  const res = await fetch(s.uploadUrl, { method: 'POST', body: form });
  const j = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(j?.error?.message ?? 'Upload failed'), { status: res.status });
  return j.secure_url as string;
}

/**
 * Send one queued action with the token of the person who made it. A refusal
 * (4xx — task deleted, no longer assigned, session ended) is dropped and
 * reported; no connection or a server hiccup (5xx) leaves it queued.
 */
async function replay(item: OutboxItem): Promise<{ result: 'ok' | 'drop' | 'retry'; message?: string }> {
  const label = describeQueued(item);
  try {
    const path = item.path;
    let bodyText: string | null;
    if (item.kind === 'photo') {
      const url = await uploadWith(item.token, item.file, item.fileName, item.folder);
      bodyText = JSON.stringify({ ...item.extra, [item.field]: url });
    } else {
      bodyText = item.body;
    }
    const res = await fetch(`${BASE}${path}`, {
      method: item.kind === 'photo' ? 'POST' : item.method,
      cache: 'no-store',
      // Only headers the API's CORS allow-list accepts (content-type, x-staff-token).
      headers: { 'content-type': 'application/json', 'x-staff-token': item.token },
      ...(bodyText != null ? { body: bodyText } : {}),
    });
    if (res.ok) return { result: 'ok' };
    if (res.status >= 500 || res.status === 429) return { result: 'retry' };
    const j = await res.json().catch(() => null);
    return { result: 'drop', message: `${label}: ${j?.message ?? j?.error ?? `refused (${res.status})`}` };
  } catch (err: any) {
    const status = Number(err?.status ?? 0);
    if (status >= 400 && status < 500) return { result: 'drop', message: `${label}: ${err?.message ?? 'upload refused'}` };
    return { result: 'retry' };
  }
}

function describeQueued(item: OutboxItem): string {
  if (item.kind === 'photo') return item.path.includes('/prep/') ? 'Task photo' : 'Event photo';
  if (/\/complete$/.test(item.path)) return 'Task done';
  if (/\/status$/.test(item.path)) return 'Task status';
  if (/\/checklist$/.test(item.path)) return 'Checklist tick';
  if (/\/report$/.test(item.path)) return 'Damage report';
  if (/missing-items$/.test(item.path)) return 'Missing item';
  return 'Change';
}

/** Send everything waiting on this phone. Safe to call any time (no-op when empty). */
export async function syncOutbox(): Promise<{ sent: number; failed: string[] }> {
  if (deviceOffline() || !getOfflineState().pending) return { sent: 0, failed: [] };
  const r = await flushOutbox(replay);
  if (r.sent > 0) markOnline();
  return r;
}

/**
 * Upload a photo and POST its URL — or, with no connection, keep the photo on
 * the phone and do both later. Returns whether it went now or was queued.
 */
async function photoAction(path: string, folder: 'setup-photos' | 'event-photos', field: string, extra: Record<string, unknown>, file: File): Promise<'sent' | 'queued'> {
  const token = getStaffToken();
  const queue = async () => {
    markOffline(null);
    await enqueue({ kind: 'photo', token, at: Date.now(), path, folder, field, extra, file, fileName: file.name || 'photo.jpg' });
    return 'queued' as const;
  };
  if (deviceOffline()) return queue();
  let url: string;
  try {
    url = await uploadWith(token, file, file.name, folder);
  } catch (err: any) {
    if (!err?.status) return queue(); // never reached the server — keep it for later
    throw err;
  }
  await request<any>(path, { method: 'POST', body: JSON.stringify({ ...extra, [field]: url }) });
  return 'sent';
}

export interface PromoCode {
  code: string;
  kind: 'percent' | 'fixed';
  value: number;          // percent (1–100) or fils for a fixed amount
  minSpendFils: number;
  maxUses: number | null;
  uses: number;
  active: boolean;
  campaign: string | null;
  expiresOn: string | null;   // YYYY-MM-DD or null
  createdOn: string;
}

export interface BudgetSuggestion {
  category: string;
  basis: 'deliveries' | 'bookings' | 'history' | 'ratecard';
  monthsUsed: number;
  expectedEvents: number;
  perEventFils: number;
  perEventDisplay: string;
  histFils: number;
  thisMonthFils: number;
  thisMonthDisplay: string;
  suggestedFils: number;
  suggestedDisplay: string;
  status: 'under' | 'near' | 'over';
}

export interface FocusTask {
  id: number;
  title: string;
  done: boolean;
  sortOrder?: number;
  doneOn?: string | null;
}

let todayShared: { at: number; p: Promise<any> } | null = null;

export const api = {
  // ── Staff email/password auth (public endpoints) ──
  staffLogin: (email: string, password: string) => request<{ token: string; name: string; role: string }>('/api/staff/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  staffForgot: (email: string) => request<{ ok: boolean }>('/api/staff/forgot', { method: 'POST', body: JSON.stringify({ email }) }),
  staffSetPassword: (token: string, password: string) => request<{ ok: boolean; email: string | null; name: string }>('/api/staff/set-password', { method: 'POST', body: JSON.stringify({ token, password }) }),
  teamProfile: (id: string, body: { name?: string; birthday?: string | null; phone?: string | null; color?: string }) => request<any>(`/api/admin/team/${id}/profile`, { method: 'PATCH', body: JSON.stringify(body) }),
  myProfile: () => request<any>('/api/admin/my-profile'),
  updateMyProfile: (body: { birthday?: string | null; passportName?: string; passportNumber?: string; emiratesId?: string }) => request<any>('/api/admin/my-profile', { method: 'PATCH', body: JSON.stringify(body) }),
  setPerformance: (id: string, body: { jobTitle?: string; feedback?: string; feedbackType?: string; eventId?: string }) => request<any>(`/api/admin/team/${id}/performance`, { method: 'PATCH', body: JSON.stringify(body) }),
  myFeedback: () => request<any[]>('/api/admin/my-feedback'),
  memberFeedback: (id: string) => request<any[]>(`/api/admin/team/${id}/feedback`),
  // Owner: manage staff logins
  teamInvite: (name: string, email: string, accessLevel: string) => request<any>('/api/admin/team/invite', { method: 'POST', body: JSON.stringify({ name, email, accessLevel }) }),
  teamSetupLink: (id: string) => request<any>(`/api/admin/team/${id}/setup-link`, { method: 'POST' }),
  teamSetActive: (id: string, active: boolean) => request<any>(`/api/admin/team/${id}/active`, { method: 'PATCH', body: JSON.stringify({ active }) }),
  impersonate: (id: string) => request<{ token: string; name: string; role: string }>(`/api/admin/team/${id}/impersonate`, { method: 'POST' }),

  // The App shell (tab badge) and the Home screen both refresh /today every 30s;
  // share one request between callers that ask within a few seconds of each other.
  today: (): Promise<any> => {
    const now = Date.now();
    if (todayShared && now - todayShared.at < 5_000) return todayShared.p;
    const p = request<any>('/api/admin/today');
    todayShared = { at: now, p };
    p.catch(() => { if (todayShared?.p === p) todayShared = null; });
    return p;
  },
  assignStaff: (eventId: string) => request<any>(`/api/admin/staffing/assign/${eventId}`, { method: 'POST' }),
  staffingPlan: (eventId: string) => request<any[]>(`/api/admin/staffing/${eventId}`),
  assignAllStaff: () => request<any>('/api/admin/staffing/assign-all', { method: 'POST' }),
  staffingMode: () => request<{ mode: 'auto' | 'manual' }>('/api/admin/staffing-mode'),
  setStaffingMode: (mode: 'auto' | 'manual') => request<{ mode: 'auto' | 'manual'; replanned: number }>('/api/admin/staffing-mode', { method: 'POST', body: JSON.stringify({ mode }) }),
  staffingCrew: (eventId?: string) => request<any[]>(`/api/admin/staffing-crew${eventId ? `?eventId=${eventId}` : ''}`),
  drivers: () => request<any[]>('/api/admin/drivers'),
  // Pre-event preparation (internal only)
  prepPlan: (eventId: string) => request<any>(`/api/admin/prep/${eventId}`),
  prepGenerate: (eventId: string) => request<any>(`/api/admin/prep/${eventId}/generate`, { method: 'POST' }),
  prepGenerateAll: () => request<any>('/api/admin/prep/generate-all', { method: 'POST' }),
  prepBoard: () => request<any[]>('/api/admin/prep-board'),
  prepEvents: () => request<any[]>('/api/admin/prep-events'),
  prepMine: () => request<any[]>('/api/admin/prep-mine'),
  // completedAt = when the employee tapped Done, so a task done offline keeps its real time.
  prepComplete: (taskId: string, photoUrl?: string) =>
    request<any>(`/api/admin/prep/task/${taskId}/complete`, { method: 'POST', body: JSON.stringify({ photoUrl, completedAt: new Date().toISOString() }) }),
  prepSetStatus: (taskId: string, status: string, note?: string) =>
    request<any>(`/api/admin/prep/task/${taskId}/status`, { method: 'POST', body: JSON.stringify({ status, note }) }),
  prepToggleChecklist: (taskId: string, index: number, done: boolean) =>
    request<any>(`/api/admin/prep/task/${taskId}/checklist`, { method: 'POST', body: JSON.stringify({ index, done }) }),
  prepSetAssignees: (taskId: string, memberIds: string[]) =>
    request<any>(`/api/admin/prep/task/${taskId}/assignees`, { method: 'POST', body: JSON.stringify({ memberIds }) }),
  prepCreateManual: (body: { title: string; memberIds: string[]; dueDate?: string; note?: string }) =>
    request<{ ok: boolean; id: string }>(`/api/admin/prep/task/manual`, { method: 'POST', body: JSON.stringify(body) }),
  staffingRequirements: (eventId: string) => request<any[]>(`/api/admin/staffing/${eventId}/requirements`),
  setStaffingRequirement: (eventId: string, role: string, count: number) =>
    request<any[]>(`/api/admin/staffing/${eventId}/requirements`, { method: 'POST', body: JSON.stringify({ role, count }) }),
  staffingRemoved: (eventId: string) => request<any[]>(`/api/admin/staffing/${eventId}/removed`),
  removeStaffRole: (eventId: string, role: string) =>
    request<any[]>(`/api/admin/staffing/${eventId}/remove`, { method: 'POST', body: JSON.stringify({ role }) }),
  restoreStaffRole: (eventId: string, role: string) =>
    request<any[]>(`/api/admin/staffing/${eventId}/restore`, { method: 'POST', body: JSON.stringify({ role }) }),
  confirmPartTime: (slotId: string, name: string, loc?: { eventId?: string; role?: string; slot?: number }) =>
    request<any[]>(`/api/admin/staffing/slot/${slotId}/confirm`, { method: 'POST', body: JSON.stringify({ name, ...loc }) }),
  overrideSlot: (slotId: string, assigneeId: string, loc?: { eventId?: string; role?: string; slot?: number }) =>
    request<any[]>(`/api/admin/staffing/slot/${slotId}/assign`, { method: 'POST', body: JSON.stringify({ assigneeId, ...loc }) }),
  shopOrder: (id: string) => request<any>(`/api/admin/shop-orders/${id}`),
  shopUploadDesign: (id: string, imageUrl: string) => request<any>(`/api/admin/shop-orders/${id}/design`, { method: 'POST', body: JSON.stringify({ imageUrl }) }),
  shopSendDesign: (id: string) => request<any>(`/api/admin/shop-orders/${id}/send`, { method: 'POST' }),
  whatsappLeads: (status?: string) =>
    request<any>(`/api/admin/whatsapp/leads${status && status !== 'all' ? `?status=${status}` : ''}`),
  whatsappFunnel: () => request<any>('/api/admin/whatsapp/funnel'),
  adPerformance: (month?: string) => request<any>(`/api/admin/ad-performance${month ? `?month=${month}` : ''}`),
  whatsappMessages: (phone: string) =>
    request<any>(`/api/admin/whatsapp/leads/${encodeURIComponent(phone)}/messages`),
  whatsappReply: (phone: string, body: string) =>
    request<any>(`/api/admin/whatsapp/leads/${encodeURIComponent(phone)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),
  // AI Studio — drafts only, a person always presses Send.
  aiSalesDraft: (phone: string, mode: 'reply' | 'followup' = 'reply') =>
    request<any>('/api/admin/ai/sales/draft', { method: 'POST', body: JSON.stringify({ phone, mode }) }),
  aiFollowups: () => request<any>('/api/admin/ai/sales/followups'),
  aiDesign: (input: unknown) => request<any>('/api/admin/ai/design', { method: 'POST', body: JSON.stringify(input) }),
  aiOccasions: () => request<any>('/api/admin/ai/occasions'),
  aiMarketingIdeas: (input: unknown) => request<any>('/api/admin/ai/marketing/ideas', { method: 'POST', body: JSON.stringify(input) }),
  aiAdResults: (days = 90) => request<any>(`/api/admin/ai/marketing/ad-results?days=${days}`),
  aiAdVerdict: (days = 90, lang: 'en' | 'ar' = 'ar') =>
    request<any>('/api/admin/ai/marketing/verdict', { method: 'POST', body: JSON.stringify({ days, lang }) }),
  importWhatsappLeads: (leads: unknown[]) =>
    request<{ received: number; imported: number; skipped: number }>('/api/admin/whatsapp/leads/import', {
      method: 'POST',
      body: JSON.stringify({ leads }),
    }),
  setWhatsappAgentMode: (mode: 'off' | 'greet' | 'full') =>
    request<{ ok: boolean; agentMode: string }>('/api/admin/whatsapp/agent-mode', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    }),
  previewWhatsappReply: (text: string) =>
    request<{ escalated: boolean; source: 'handoff' | 'ai' | 'rules'; reply: string }>(
      '/api/admin/whatsapp/preview',
      { method: 'POST', body: JSON.stringify({ text }) },
    ),
  getWhatsappKnowledge: () => request<{ knowledge: string }>('/api/admin/whatsapp/knowledge'),
  saveWhatsappKnowledge: (knowledge: string) =>
    request<{ ok: boolean }>('/api/admin/whatsapp/knowledge', {
      method: 'POST',
      body: JSON.stringify({ knowledge }),
    }),
  tabbyWebhookStatus: () =>
    request<{ mode: string; secretConfigured: boolean; secretLength: number; webhookUrl: string; canRegister: boolean }>(
      '/api/admin/payments/tabby/webhook-status',
    ),
  tabbyRegisterWebhook: () =>
    request<{ ok: boolean; url: string; isTest: boolean }>('/api/admin/payments/tabby/register-webhook', {
      method: 'POST',
    }),
  events: (status?: string) =>
    request<any[]>(`/api/admin/events${status ? `?status=${status}` : ''}`),
  event: (id: string) => request<any>(`/api/admin/events/${id}`),
  // Unpaid manual orders with the booking details kept inside cart, for back-filling
  // theme / celebration type / guest-of-honour we already know from WhatsApp.
  pendingOrderDetails: () => request<any>('/api/admin/orders/pending-details'),
  patchOrderDetails: (
    id: string,
    body: { celebrationType?: string; themeId?: string | null; eventFor?: string },
  ) => request<any>(`/api/admin/orders/${id}/details`, { method: 'PATCH', body: JSON.stringify(body) }),
  uploadDesign: (id: string, imageUrl: string) =>
    request<any>(`/api/admin/events/${id}/design`, { method: 'POST', body: JSON.stringify({ imageUrl }) }),

  setPhase: (id: string, phase: string, eta?: string) =>
    request<any>(`/api/admin/events/${id}/phase`, {
      method: 'POST',
      body: JSON.stringify({ phase, eta }),
    }),
  reply: (id: string, body: string) =>
    request<any>(`/api/admin/events/${id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),
  deleteMessage: (eventId: string, messageId: string) =>
    request<any>(`/api/admin/events/${eventId}/messages/${messageId}`, { method: 'DELETE' }),
  cancelEvent: (id: string, reason: string, reasonCategory: 'customer_cancellation' | 'quality_issue' | 'other' = 'customer_cancellation') =>
    request<any>(`/api/admin/events/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason, reasonCategory }),
    }),
  reinstateEvent: (id: string) =>
    request<any>(`/api/admin/events/${id}/reinstate`, { method: 'POST' }),
  addEventExtra: (id: string, label: string, quantity?: number, note?: string) =>
    request<{ ok: boolean; assigned: boolean; assignedTo: string | null }>(`/api/admin/events/${id}/extra`, {
      method: 'POST',
      body: JSON.stringify({ label, quantity, note }),
    }),
  setChat: (id: string, open: boolean) =>
    request<any>(`/api/admin/events/${id}/chat`, { method: 'POST', body: JSON.stringify({ open }) }),

  marshaKpis: () => request<any>('/api/admin/marsha-kpis'),
  morningBrief: () => request<{ birthdays: string[]; offToday: string[]; alerts: Array<{ level: string; icon: string; text: string }> }>('/api/admin/morning-brief'),
  needsStaffing: () => request<Array<{ eventId: string; date: string; startTime: string | null; emirate: string | null; celebrationType: string | null; customer: string; package: string | null; assigned: number; open: number; openRoles: string[] }>>('/api/admin/needs-staffing'),

  webFunnel: () => request<{
    visitors: number; visitorsLast30: number; totalVisits: number;
    registered: number; booked: number;
    registeredPct: number; bookedPct: number; overallPct: number;
    trend: Array<{ day: string; visitors: number }>; tracking: boolean;
    realVisitorsSince?: string | null; uncountedOpens?: number;
  }>('/api/admin/web-funnel'),

  tasks: () => request<any[]>('/api/admin/tasks'),
  setTask: (id: number, status: string, blockedReason?: string) =>
    request<any>(`/api/admin/tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, blockedReason }),
    }),

  inventory: () => request<any[]>('/api/admin/inventory'),
  setAsset: (code: string, patch: Record<string, unknown>) =>
    request<any>(`/api/admin/inventory/${code}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  reportAsset: (code: string, kind: 'broken' | 'damaged' | 'maintenance' | 'other', note?: string) =>
    request<{ ok: boolean; id: number }>(`/api/admin/inventory/${code}/report`, { method: 'POST', body: JSON.stringify({ kind, note }) }),
  assetIssues: (status?: string) => request<any[]>(`/api/admin/asset-issues${status ? `?status=${status}` : ''}`),
  resolveAssetIssue: (id: number, status: 'open' | 'in_progress' | 'resolved') =>
    request<any>(`/api/admin/asset-issues/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),

  consumables: () => request<any[]>('/api/admin/consumables'),
  saveConsumable: (body: Record<string, unknown>) =>
    request<any>('/api/admin/consumables', { method: 'POST', body: JSON.stringify(body) }),
  adjustConsumable: (id: string, delta: number, reason?: string) =>
    request<any>(`/api/admin/consumables/${id}/adjust`, {
      method: 'POST',
      body: JSON.stringify({ delta, reason }),
    }),

  missingItems: () => request<any[]>('/api/admin/missing-items'),
  supplierNames: () => request<{ names: string[] }>('/api/admin/supplier-names'),
  staffPayReport: (month?: string) => request<any>(`/api/admin/staff-pay-report${month ? `?month=${month}` : ''}`),
  staffPayOutstanding: (before?: string) => request<any[]>(`/api/admin/staff-pay-outstanding${before ? `?before=${before}` : ''}`),
  staffUpcoming: () => request<any>('/api/admin/staff-upcoming'),
  partTimerNames: () => request<{ names: string[] }>('/api/admin/part-timer-names'),
  setEventDelivery: (eventId: string, patch: { truck?: DeliveryVehicle; priceFils?: number | null }) =>
    request<any>(`/api/admin/deliveries/event/${eventId}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  addManualDelivery: (body: { date: string; driverName?: string; driverType?: string; emirate?: string; truck?: DeliveryVehicle; priceFils?: number; note?: string }) =>
    request<any>('/api/admin/deliveries', { method: 'POST', body: JSON.stringify(body) }),
  updateDelivery: (id: string, patch: { truck?: DeliveryVehicle; priceFils?: number | null }) =>
    request<any>(`/api/admin/deliveries/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteDelivery: (id: string) => request<any>(`/api/admin/deliveries/${id}`, { method: 'DELETE' }),
  markStaffPaid: (body: { kind: 'part_timer' | 'driver'; name: string; amountFils: number; receiptUrl?: string; month?: string }) =>
    request<{ ok: boolean; summary: string; whatsappSent: boolean }>('/api/admin/staff-pay/mark', { method: 'POST', body: JSON.stringify(body) }),
  addEventPhoto: (eventId: string, url: string) =>
    request<any>(`/api/admin/events/${eventId}/photos`, { method: 'POST', body: JSON.stringify({ url }) }),
  deleteEventPhoto: (eventId: string, photoId: string | number) =>
    request<any>(`/api/admin/events/${eventId}/photos/${photoId}`, { method: 'DELETE' }),
  reportMissing: (body: Record<string, unknown>) =>
    request<any>('/api/admin/missing-items', { method: 'POST', body: JSON.stringify(body) }),
  setMissingStatus: (id: number, status: string, note?: string) =>
    request<any>(`/api/admin/missing-items/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(note !== undefined ? { status, note } : { status }),
    }),
  // Assign a missing item to a team member (memberId null = unassign).
  assignMissing: (id: number, memberId: string | null) =>
    request<any>(`/api/admin/missing-items/${id}/assign`, {
      method: 'PATCH',
      body: JSON.stringify({ memberId }),
    }),
  // Contact the supplier for a missing item (emails them + returns a wa.me link).
  contactSupplier: (id: number) =>
    request<{ ok: boolean; reason?: string; emailSent?: boolean; waLink?: string | null; supplierName?: string | null }>(
      `/api/admin/missing-items/${id}/contact-supplier`,
      { method: 'POST' },
    ),
  // Attach / clear an optional photo on a missing item (url null = remove).
  setMissingPhoto: (id: number, photoUrl: string | null) =>
    request<any>(`/api/admin/missing-items/${id}/photo`, {
      method: 'PATCH',
      body: JSON.stringify({ photoUrl }),
    }),

  me: () => request<{ id?: string; name: string; role: string }>('/api/admin/me'),
  latestBooking: () => request<any>('/api/admin/bookings/latest'),

  team: () => request<any[]>('/api/admin/team'),
  teamDayOffs: () => request<Array<{ name: string; weekly_day_off: number }>>('/api/admin/team-dayoffs'),
  // Web Push (browser/PWA notifications)
  pushVapidKey: () => request<{ key: string | null; enabled: boolean }>('/api/admin/push/vapid-key'),
  pushSubscribe: (subscription: any) => request<{ ok: boolean }>('/api/admin/push/web-subscribe', { method: 'POST', body: JSON.stringify({ subscription }) }),
  pushTest: () => request<{ ok: boolean }>('/api/admin/push/test', { method: 'POST' }),
  // Story Studio
  stories: () => request<any[]>('/api/admin/stories'),
  storyToday: () => request<{ story: any | null }>('/api/admin/stories/today'),
  addStory: (body: { imageUrl: string; captionEn?: string; captionAr?: string; linkUrl?: string; scheduledDate?: string }) =>
    request<{ id: number }>('/api/admin/stories', { method: 'POST', body: JSON.stringify(body) }),
  updateStory: (id: number, body: { captionEn?: string | null; captionAr?: string | null; linkUrl?: string | null; scheduledDate?: string | null; markPosted?: 'instagram' | 'whatsapp' | 'both' }) =>
    request<{ ok: boolean }>(`/api/admin/stories/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteStory: (id: number) => request<{ ok: boolean }>(`/api/admin/stories/${id}`, { method: 'DELETE' }),
  setTeamAccess: (id: string, accessLevel: string, rotateToken = false) =>
    request<any>(`/api/admin/team/${id}/access`, {
      method: 'PATCH',
      body: JSON.stringify({ accessLevel, rotateToken }),
    }),
  myEvents: () => request<any[]>('/api/admin/my-events'),
  setTeamProfile: (id: string, patch: Record<string, unknown>) =>
    request<any>(`/api/admin/team/${id}/profile`, { method: 'PATCH', body: JSON.stringify(patch) }),
  issueWarning: (id: string, body: { ym?: string; reason?: string; affectsPoints?: boolean; wtype?: string; issuedDate?: string; validUntil?: string | null; salaryDeductionPct?: number }) =>
    request<any>(`/api/admin/team/${id}/warning`, { method: 'POST', body: JSON.stringify(body) }),
  clearWarning: (id: string, ym?: string) =>
    request<any>(`/api/admin/team/${id}/warning${ym ? `?ym=${ym}` : ''}`, { method: 'DELETE' }),
  memberWarnings: (id: string) => request<any[]>(`/api/admin/team/${id}/warnings`),
  myWarnings: () => request<any[]>('/api/admin/my-warnings'),

  teamSchedule: (month?: string) =>
    request<any>(`/api/admin/team-schedule${month ? `?month=${month}` : ''}`),
  addDayOff: (body: Record<string, unknown>) =>
    request<any>('/api/admin/days-off', { method: 'POST', body: JSON.stringify(body) }),
  setDayOffStatus: (id: number, status: string) =>
    request<any>(`/api/admin/days-off/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  deleteDayOff: (id: number) => request<any>(`/api/admin/days-off/${id}`, { method: 'DELETE' }),

  // Annual leave
  myLeave: () => request<any>('/api/admin/leave/me'),
  requestLeave: (body: { startDate: string; endDate: string; reason?: string }) =>
    request<any>('/api/admin/leave/request', { method: 'POST', body: JSON.stringify(body) }),
  cancelLeave: (id: number) => request<any>(`/api/admin/leave/${id}/cancel`, { method: 'POST' }),
  leaveRequests: () => request<{ requests: any[] }>('/api/admin/leave/requests'),
  decideLeave: (id: number, decision: 'approved' | 'rejected', note?: string) =>
    request<any>(`/api/admin/leave/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision, note }) }),
  leaveSettings: () => request<any>('/api/admin/leave/settings'),
  saveLeaveSettings: (patch: { annualEntitlementDays?: number; accrualPerMonth?: number }) =>
    request<any>('/api/admin/leave/settings', { method: 'PATCH', body: JSON.stringify(patch) }),

  // Weekly day-off change requests (self-service → owner/Marsha approval)
  requestDayOffChange: (requestedDay: number, reason?: string) =>
    request<any>('/api/admin/dayoff-change/request', { method: 'POST', body: JSON.stringify({ requestedDay, reason }) }),
  cancelDayOffChange: (id: number) => request<any>(`/api/admin/dayoff-change/${id}/cancel`, { method: 'POST' }),
  dayOffChangeRequests: () => request<{ requests: any[] }>('/api/admin/dayoff-change/requests'),
  decideDayOffChange: (id: number, decision: 'approved' | 'rejected', note?: string) =>
    request<any>(`/api/admin/dayoff-change/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision, note }) }),

  settings: () => request<any>('/api/admin/settings'),
  saveRules: (patch: Record<string, unknown>) =>
    request<any>('/api/admin/settings/rules', { method: 'PATCH', body: JSON.stringify(patch) }),
  saveZone: (emirate: string, patch: Record<string, unknown>) =>
    request<any>(`/api/admin/delivery-zones/${encodeURIComponent(emirate)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  needsReview: () => request<any[]>('/api/admin/needs-review'),
  audit: (orderId: string) => request<any[]>(`/api/admin/orders/${orderId}/audit`),
  refund: (orderId: string, amountFils: number, opts: { reasonCategory: 'customer_cancellation' | 'quality_issue' | 'missing_item' | 'other'; reason?: string; cancelEvent?: boolean; itemLabel?: string; cancellationChargeFils?: number }) =>
    request<any>(`/api/admin/orders/${orderId}/refund`, {
      method: 'POST',
      body: JSON.stringify({ amountFils, reasonCategory: opts.reasonCategory, reason: opts.reason, cancelEvent: !!opts.cancelEvent, itemLabel: opts.itemLabel, cancellationChargeFils: opts.cancellationChargeFils }),
    }),
  refundsReport: () => request<any>('/api/admin/refunds'),
  customers: (q?: string) => request<any[]>(`/api/admin/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  customer: (id: number) => request<any>(`/api/admin/customers/${id}`),
  updateCustomer: (id: number, body: { fullName?: string; email?: string; phone?: string; backupPhone?: string; emirate?: string }) =>
    request<any>(`/api/admin/customers/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  reconcile: () => request<any>('/api/admin/reconcile', { method: 'POST' }),
  notifications: () => request<any[]>('/api/admin/notifications'),
  notificationFeed: () => request<{ items: any[] }>('/api/admin/notification-feed'),
  achievements: () => request<{ rows: any[]; totalDisplay: string; totalFils: number }>('/api/admin/achievements'),
  alerts: () => request<any>('/api/admin/alerts'),
  customerFeedback: (limit?: number) => request<{ rows: any[]; count: number }>(`/api/admin/customer-feedback${limit ? `?limit=${limit}` : ''}`),
  ratingsReport: () => request<{ stats: any; google: { reviews: number; connected: boolean }; rows: any[] }>('/api/admin/ratings-report'),

  /** Sign + upload an image straight to Cloudinary; returns its secure URL. */
  uploadImage: async (file: File, folder: 'receipts' | 'themes' | 'designs' | 'setup-photos' | 'reference' | 'event-photos'): Promise<string> => {
    const s = await request<any>('/api/admin/uploads/sign', { method: 'POST', body: JSON.stringify({ folder }) });
    const uploadFile = await compressImage(file); // shrink big phone photos under Cloudinary's 10 MB cap
    const form = new FormData();
    form.append('file', uploadFile);
    form.append('api_key', s.apiKey);
    form.append('timestamp', String(s.timestamp));
    form.append('signature', s.signature);
    form.append('folder', s.folder);
    // Review 12 Dec: a PDF stored as an image can't be opened (401: PDF delivery is off), so a PDF goes up as a raw
    // file. Only the staff receipts folder signs to /auto/upload, so this never widens what a customer can upload.
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    const url = isPdf ? String(s.uploadUrl).replace(/\/auto\/upload$/, '/raw/upload') : s.uploadUrl;
    const res = await fetch(url, { method: 'POST', body: form });
    const j = await res.json();
    if (!res.ok) throw new Error(j?.error?.message ?? 'Upload failed');
    return j.secure_url as string;
  },
  /** Mark a prep task done with a photo — works offline (photo kept on the phone and sent later). */
  prepCompleteWithPhoto: (taskId: string, file: File) =>
    photoAction(`/api/admin/prep/task/${encodeURIComponent(taskId)}/complete`, 'setup-photos', 'photoUrl', { completedAt: new Date().toISOString() }, file),
  /** Add a photo to an event's gallery — works offline (sent when back online). */
  addEventPhotoFile: (eventId: string, file: File) =>
    photoAction(`/api/admin/events/${encodeURIComponent(eventId)}/photos`, 'event-photos', 'url', {}, file),

  marketing: () => request<any>('/api/admin/marketing'),
  createCampaign: (body: Record<string, unknown>) =>
    request<any>('/api/admin/marketing/campaigns', { method: 'POST', body: JSON.stringify(body) }),
  sendCampaign: (id: number) =>
    request<any>(`/api/admin/marketing/campaigns/${id}/send`, { method: 'POST' }),
  submitCampaign: (id: number) =>
    request<any>(`/api/admin/marketing/campaigns/${id}/submit`, { method: 'POST' }),
  approveCampaign: (id: number, scheduledFor?: string) =>
    request<any>(`/api/admin/marketing/campaigns/${id}/approve`, { method: 'POST', body: JSON.stringify(scheduledFor ? { scheduledFor } : {}) }),
  retryCampaign: (id: number) =>
    request<any>(`/api/admin/marketing/campaigns/${id}/retry`, { method: 'POST' }),
  rejectCampaign: (id: number, reason: string) =>
    request<any>(`/api/admin/marketing/campaigns/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  deleteCampaign: (id: number) =>
    request<any>(`/api/admin/marketing/campaigns/${id}`, { method: 'DELETE' }),
  testCampaign: (body: Record<string, unknown>) =>
    request<any>('/api/admin/marketing/test', { method: 'POST', body: JSON.stringify(body) }),
  updateCampaign: (id: number, body: Record<string, unknown>) =>
    request<any>(`/api/admin/marketing/campaigns/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  marketingCalendar: () => request<any>('/api/admin/marketing/calendar'),
  prepareOccasion: (slug: string, corporate = false, category?: string) =>
    request<any>(`/api/admin/marketing/calendar/${slug}/prepare`, { method: 'POST', body: JSON.stringify({ corporate, category }) }),
  saveOccasionSettings: (slug: string, body: { services?: string; intro?: string; offer?: string }) =>
    request<any>(`/api/admin/marketing/calendar/${slug}/settings`, { method: 'PUT', body: JSON.stringify(body) }),
  regenerateCampaign: (id: number) =>
    request<any>(`/api/admin/marketing/campaigns/${id}/regenerate`, { method: 'POST' }),
  // Fetch the rendered email HTML (with auth) so the UI can open a live preview.
  campaignPreviewHtml: async (id: number): Promise<string> => {
    const res = await fetch(`${BASE}/api/admin/marketing/campaigns/${id}/preview`, {
      cache: 'no-store',
      headers: { 'x-staff-token': getStaffToken() },
    });
    if (!res.ok) throw new Error('preview_failed');
    return res.text();
  },
  // ── Corporate / B2B leads ──
  corporateLeads: (q?: { category?: string; status?: string; search?: string }) => {
    const p = new URLSearchParams();
    if (q?.category) p.set('category', q.category);
    if (q?.status) p.set('status', q.status);
    if (q?.search) p.set('search', q.search);
    const qs = p.toString();
    return request<any>(`/api/admin/corporate/leads${qs ? `?${qs}` : ''}`);
  },
  addCorporateLead: (body: Record<string, unknown>) =>
    request<any>('/api/admin/corporate/leads', { method: 'POST', body: JSON.stringify(body) }),
  updateCorporateLead: (id: number, body: Record<string, unknown>) =>
    request<any>(`/api/admin/corporate/leads/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteCorporateLead: (id: number) =>
    request<any>(`/api/admin/corporate/leads/${id}`, { method: 'DELETE' }),
  importCorporate: (text: string) =>
    request<any>('/api/admin/corporate/import', { method: 'POST', body: JSON.stringify({ text }) }),
  collectCorporate: () =>
    request<any>('/api/admin/corporate/collect', { method: 'POST' }),
  resetCorporate: () =>
    request<any>('/api/admin/corporate/reset', { method: 'POST' }),
  recipientsPreview: (audience: string) =>
    request<any>(`/api/admin/marketing/recipients?audience=${encodeURIComponent(audience)}`),

  promoCodes: () => request<{ codes: PromoCode[] }>('/api/admin/promo-codes'),
  createPromoCode: (body: {
    code: string;
    kind: 'percent' | 'fixed';
    value: number;
    minSpendAed?: number;
    maxUses?: number | null;
    expiresOn?: string | null;
  }) => request<{ ok: boolean; code: string }>('/api/admin/promo-codes', { method: 'POST', body: JSON.stringify(body) }),
  setPromoCodeActive: (code: string, active: boolean) =>
    request<{ ok: boolean }>(`/api/admin/promo-codes/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: JSON.stringify({ active }),
    }),

  themeBackfill: (year?: number) =>
    request<{ year: number; total: number; filled: number; rows: any[] }>(`/api/admin/theme-backfill${year ? `?year=${year}` : ''}`),
  saveThemeBackfill: (saleKey: string, theme: string) =>
    request<{ ok: boolean; theme: string }>('/api/admin/theme-backfill', { method: 'POST', body: JSON.stringify({ saleKey, theme }) }),

  budgetSuggestions: () =>
    request<{ currentMonth: string; monthsUsed: number; expectedEvents: number; bookedNext: number; categories: BudgetSuggestion[] }>(
      '/api/admin/finance/budget-suggestions',
    ),

  focus: () => request<{ tasks: FocusTask[]; doneToday: number }>('/api/admin/focus'),
  addFocus: (title: string) =>
    request<FocusTask>('/api/admin/focus', { method: 'POST', body: JSON.stringify({ title }) }),
  updateFocus: (id: number, patch: { done?: boolean; title?: string }) =>
    request<FocusTask>(`/api/admin/focus/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteFocus: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/focus/${id}`, { method: 'DELETE' }),
  reorderFocus: (ids: number[]) =>
    request<{ ok: boolean }>('/api/admin/focus/reorder', { method: 'POST', body: JSON.stringify({ ids }) }),

  kpis: (month?: string) => request<any>(`/api/admin/kpis${month ? `?month=${month}` : ''}`),

  catalogue: () => request<any>('/api/catalogue'),
  inactiveServices: () => request<any>('/api/admin/inactive-services'),
  quotePreview: (cart: Record<string, unknown>) =>
    request<any>('/api/quote', { method: 'POST', body: JSON.stringify(cart) }),
  manualOrder: (body: { customer: Record<string, unknown>; cart: Record<string, unknown> }) =>
    request<{ orderId: string; payUrl: string; totalFils: number; totalDisplay: string }>(
      '/api/admin/orders/manual',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  /** Product-only manual-order link: the customer completes their own checkout. */
  createOffer: (body: {
    celebrationType: string;
    packageId?: string | null;
    services: Array<{ serviceId: string; quantity: number }>;
    themeId?: string | null;
    customItems?: Array<{ name: string; priceFils: number; qty: number }>;
    discountFils?: number;
    deliveryFils?: number | null;
    customThemeFils?: number;
    refImages?: string[];
  }) =>
    request<{
      token: string; link: string;
      items: Array<{ label: string; quantity: number; amountDisplay: string }>;
      productsDisplay: string; discountDisplay: string; deliveryDisplay: string; deliveryAuto: boolean;
      totalFils: number; totalDisplay: string;
    }>('/api/admin/orders/offer', { method: 'POST', body: JSON.stringify(body) }),
  /** Add-on pay link for an existing booking — attaches to the same event on payment. */
  addonLink: (body: {
    eventId: string;
    celebrationType?: string;
    packageId?: string | null;
    services: Array<{ serviceId: string; quantity: number }>;
    customItems?: Array<{ name: string; priceFils: number; qty: number }>;
    discountFils?: number;
    deliveryFils?: number | null;
    customThemeFils?: number;
    refImages?: string[];
  }) =>
    request<{ orderId: string; payUrl: string; totalFils: number; totalDisplay: string }>(
      '/api/admin/orders/addon-link',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  ceo: (params: { from?: string; to?: string; emirate?: string; eventType?: string; packageId?: string } = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) qs.set(k, String(v));
    const s = qs.toString();
    return request<any>(`/api/admin/ceo${s ? `?${s}` : ''}`);
  },
  finance: (month?: string) => request<any>(`/api/admin/finance${month ? `?month=${month}` : ''}`),
  emailFinanceReport: (month?: string) =>
    request<any>(`/api/admin/finance/report${month ? `?month=${month}` : ''}`, { method: 'POST' }),
  expenses: (month?: string, search?: string) =>
    request<any>(`/api/admin/expenses${search ? `?search=${encodeURIComponent(search)}` : month ? `?month=${month}` : ''}`),
  addExpense: (body: Record<string, unknown>) =>
    request<any>('/api/admin/expenses', { method: 'POST', body: JSON.stringify(body) }),
  updateExpense: (id: number, body: Record<string, unknown>) =>
    request<any>(`/api/admin/expenses/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteExpense: (id: number) =>
    request<any>(`/api/admin/expenses/${id}`, { method: 'DELETE' }),
  // Bank Inbox (#16)
  bankTransactions: (status: 'pending' | 'approved' | 'ignored' | 'all' = 'pending') =>
    request<any[]>(`/api/admin/bank-transactions?status=${status}`),
  bankTxReceipt: (id: string, receiptUrl: string | null) =>
    request<any>(`/api/admin/bank-transactions/${id}/receipt`, { method: 'POST', body: JSON.stringify({ receiptUrl }) }),
  bankTxApprove: (id: string, body: Record<string, unknown>) =>
    request<any>(`/api/admin/bank-transactions/${id}/approve`, { method: 'POST', body: JSON.stringify(body) }),
  bankTxIgnore: (id: string) =>
    request<any>(`/api/admin/bank-transactions/${id}/ignore`, { method: 'POST' }),
  bankTxManual: (body: { amountFils: number; merchant?: string; source?: string; spentOn?: string; note?: string }) =>
    request<any>(`/api/admin/bank-transactions/manual`, { method: 'POST', body: JSON.stringify(body) }),
  expenseAccounts: (year?: string) =>
    request<{ years?: string[]; hiddenAccounts?: string[]; accounts: Array<{ account: string; count: number; totalFils: number; totalDisplay: string; suppliers: Array<{ vendor: string; count: number; totalFils: number; totalDisplay: string }> }> }>(
      `/api/admin/expense-accounts${year && year !== 'all' ? `?year=${encodeURIComponent(year)}` : ''}`,
    ),
  vendorAccounts: () => request<{ map: Record<string, string> }>('/api/admin/vendor-accounts'),
  vendorEdit: (oldVendor: string, newVendor?: string, newAccount?: string) =>
    request<{ ok: boolean; updated: number }>('/api/admin/vendor-edit', { method: 'POST', body: JSON.stringify({ oldVendor, newVendor, newAccount }) }),
  expenseTxns: (account: string, vendor: string, year?: string) =>
    request<{ rows: Array<{ id: number; spentOn: string; amountFils: number; amountDisplay: string; description: string; receiptUrl: string | null; paymentMethod: string; source: string }> }>(
      `/api/admin/expense-txns?account=${encodeURIComponent(account)}&vendor=${encodeURIComponent(vendor)}${year && year !== 'all' ? `&year=${encodeURIComponent(year)}` : ''}`,
    ),

  // ── Finance module ──
  finCustomers: (q?: string) => request<any[]>(`/api/admin/finance/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  finAddCustomer: (body: Record<string, unknown>) => request<any>('/api/admin/finance/customers', { method: 'POST', body: JSON.stringify(body) }),
  // Edit an event's operational details (manager/owner). Time change safely
  // shifts the reserved inventory holds.
  eventUpdateDetails: (eventId: string, patch: { startTime?: string; endTime?: string; emirate?: string; eventFor?: string | null; themeId?: string | null; customThemeName?: string; locationNote?: string | null; mapLat?: number | null; mapLng?: number | null; phone?: string | null; backupPhone?: string | null; email?: string | null; referenceImages?: string[]; teamNote?: string | null }) =>
    request(`/api/admin/events/${eventId}/details`, { method: 'PATCH', body: JSON.stringify(patch) }),
  themesList: () => request<{ rows: Array<{ id: string; name: string; celebration_type: string }> }>('/api/admin/themes-list'),
  // Google Business Profile — review auto-reply (owner/manager).
  googleStatus: () => request<{ configured: boolean; connected: boolean; locationSet?: boolean; polling?: boolean; pendingDrafts?: number; autoRepliedTotal?: number }>('/api/admin/google/reviews/status'),
  googleConnect: () => request<{ url: string }>('/api/admin/google/connect'),
  googleDisconnect: () => request('/api/admin/google/disconnect', { method: 'POST' }),
  googleReviews: () => request<{ configured: boolean; reviews: Array<{ review_id: string; reviewer_name: string | null; rating: number | null; comment: string | null; lang: string | null; reply_text: string | null; status: string; review_created_at: string | null; reply_posted_at: string | null }> }>('/api/admin/google/reviews'),
  googleReviewEdit: (id: string, text: string) => request('/api/admin/google/reviews', { method: 'PATCH', body: JSON.stringify({ id, text }) }),
  googleReviewPost: (id: string) => request<{ ok: boolean; error?: string }>('/api/admin/google/reviews/post', { method: 'POST', body: JSON.stringify({ id }) }),
  googleReviewSkip: (id: string) => request('/api/admin/google/reviews/skip', { method: 'POST', body: JSON.stringify({ id }) }),
  // The real customer catalogue — packages & services with live prices.
  catalog: () => request<{ packages: any[]; services: any[] }>('/api/admin/catalog'),
  packageUpdate: (id: string, patch: { priceFils?: number; name?: string; active?: boolean }) => request(`/api/admin/packages/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  serviceUpdate: (id: string, patch: { priceFils?: number; active?: boolean }) => request(`/api/admin/services/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  serviceCreate: (body: { name: string; priceFils: number; categoryId: string; celebrationTypes?: string[]; pricingKind?: 'flat' | 'per_piece' | 'per_child'; active?: boolean }) => request(`/api/admin/services`, { method: 'POST', body: JSON.stringify(body) }),
  // Products (custom finance items) — manage price + description.
  products: () => request<{ rows: Array<{ id: number; name: string; priceFils: number; priceDisplay: string; description: string | null }> }>('/api/admin/products'),
  productUpdate: (id: number, patch: { name?: string; priceFils?: number; description?: string | null }) => request(`/api/admin/products/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  productDelete: (id: number) => request(`/api/admin/products/${id}`, { method: 'DELETE' }),
  // Suppliers directory.
  suppliers: () => request<{ rows: any[] }>('/api/admin/suppliers'),
  supplierCreate: (body: { name: string; contact?: string; phone?: string; email?: string; supplies?: string; location?: string; note?: string }) => request('/api/admin/suppliers', { method: 'POST', body: JSON.stringify(body) }),
  supplierUpdate: (id: number, patch: any) => request(`/api/admin/suppliers/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  supplierDelete: (id: number) => request(`/api/admin/suppliers/${id}`, { method: 'DELETE' }),
  finItems: () => request<Array<{ name: string; priceFils: number; kind: string; description?: string | null }>>('/api/admin/finance/items'),
  finCreateItem: (name: string, priceFils: number, description?: string) => request<{ id: number; name: string; priceFils: number; description?: string | null }>('/api/admin/finance/items', { method: 'POST', body: JSON.stringify({ name, priceFils, description }) }),
  finInvoices: () => request<any>('/api/admin/finance/invoices'),
  finCreateInvoice: (body: Record<string, unknown> & { addressNote?: string | null }) => request<any>('/api/admin/finance/invoices', { method: 'POST', body: JSON.stringify(body) }),
  finSetInvoiceStatus: (id: number, status: string) => request<any>(`/api/admin/finance/invoices/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  finInvoicePayment: (id: number, paidFils: number) => request<any>(`/api/admin/finance/invoices/${id}/payment`, { method: 'PATCH', body: JSON.stringify({ paidFils }) }),
  finInvoiceReminder: (id: number, on: boolean) => request<any>(`/api/admin/finance/invoices/${id}/reminder`, { method: 'PATCH', body: JSON.stringify({ on }) }),
  finUpdateInvoice: (id: number, body: Record<string, unknown> & { addressNote?: string | null }) => request<any>(`/api/admin/finance/invoices/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  finDeleteInvoice: (id: number) => request<any>(`/api/admin/finance/invoices/${id}`, { method: 'DELETE' }),
  finDocHtml: (kind: 'receipt' | 'invoice', id: number) => request<{ html: string; subject: string }>(`/api/admin/finance/${kind === 'receipt' ? 'receipts' : 'invoices'}/${id}/html`),
  finEmailInvoice: (id: number) => request<{ sent: boolean; to?: string; reason?: string }>(`/api/admin/finance/invoices/${id}/email`, { method: 'POST' }),
  finUpdateReceipt: (id: number, body: Record<string, unknown> & { addressNote?: string | null; celebrationType?: string | null }) => request<any>(`/api/admin/finance/receipts/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  finEmailReceipt: (id: number) => request<{ sent: boolean; to?: string; reason?: string }>(`/api/admin/finance/receipts/${id}/email`, { method: 'POST' }),
  finReceipts: () => request<any>('/api/admin/finance/receipts'),
  finCreateReceipt: (body: Record<string, unknown> & { addressNote?: string | null; celebrationType?: string | null }) => request<any>('/api/admin/finance/receipts', { method: 'POST', body: JSON.stringify(body) }),
  finReceiptAttach: (id: number, url: string, remove = false) => request<{ attachments: string[] }>(`/api/admin/finance/receipts/${id}/attachments`, { method: 'POST', body: JSON.stringify({ url, remove }) }),
  finDeleteReceipt: (id: number) => request<any>(`/api/admin/finance/receipts/${id}`, { method: 'DELETE' }),
  finAccounting: () => request<any>('/api/admin/finance/accounting'),
  finConvertUpcoming: () =>
    request<{ created: string[]; considered: number }>('/api/admin/finance/convert-upcoming', { method: 'POST' }),
  finImportHistory: () => request<{ receipts: number; groups: number }>('/api/admin/finance/import-history', { method: 'POST' }),
  finNormalizeEmirates: () => request<{ tables: Record<string, number>; canonical: string[] }>('/api/admin/finance/normalize-emirates', { method: 'POST' }),
  finBackfillSales: () => request<{ posted: number }>('/api/admin/finance/backfill-sales', { method: 'POST' }),
  finAttribute: (map: Record<string, string>) => request<{ updated: number }>('/api/admin/finance/attribute', { method: 'POST', body: JSON.stringify({ map }) }),

  importProducts: () =>
    request<Array<{ product: string; lines: number; total_fils: number; totalDisplay: string }>>('/api/admin/import/products'),
  mergeProducts: (map: Record<string, string>) =>
    request<{ updated: number }>('/api/admin/import/products/merge', { method: 'POST', body: JSON.stringify({ map }) }),
  importTicket: () => request<{ ticket: string; expiresInMs: number }>('/api/admin/import/ticket', { method: 'POST' }),
  importStatus: () =>
    request<{ customers: { n: number; with_email: number; emirates: number }; orders: { n: number; with_date: number; total_fils: number } }>(
      '/api/admin/import/status',
    ),
  // Owner-only reconciliation report (fixed read-only diagnostics).
  auditReport: (section: string) => request<any>(`/api/admin/reports/audit?section=${encodeURIComponent(section)}`),
  auditLog: (action?: string) => request<{ rows: any[] }>(`/api/admin/audit-log${action ? `?action=${encodeURIComponent(action)}` : ''}`),
  normalizePhones: () => request<any>('/api/admin/reports/normalize-phones', { method: 'POST' }),
  markUnknownPayment: () => request<any>('/api/admin/reports/mark-unknown-payment', { method: 'POST' }),
  backfillRefundEmails: (dry?: boolean) => request<any>(`/api/admin/reports/backfill-refund-emails${dry ? '?dry=1' : ''}`, { method: 'POST' }),
};

/** The API origin, so a migration collector can POST straight to /api/import. */
export function apiOrigin(): string {
  return BASE;
}

// Expose the authenticated client for one-off ops tasks from the browser console
// (e.g. back-filling booking details). The staff token stays inside request();
// nothing here reads or returns it.
(window as unknown as { eventanaApi?: typeof api }).eventanaApi = api;
