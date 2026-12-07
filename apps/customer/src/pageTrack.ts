/**
 * Anonymous page analytics: which pages visitors see, how long they stay, the
 * page they leave on, and how far they get in the booking flow.
 *
 * - The visitor is the same random browser id `trackVisit` uses (hashed on the
 *   server); the session is a random id per tab (sessionStorage).
 * - Each screen / checkout step is one page view. Time on page counts only
 *   while the tab is visible and is sent with `navigator.sendBeacon` when the
 *   page changes, the tab is hidden, or the page is closed.
 * - Fire-and-forget: every call is wrapped so analytics can never break the
 *   page. No personal data, no cookies, no query strings.
 */
import { API_BASE, visitorId } from './api';

type PageEvent =
  | { type: 'view'; pvid: string; path: string; step?: string; ref?: string }
  | { type: 'leave'; pvid: string; seconds: number };

const URL_TRACK = `${API_BASE}/api/track`;

function rid(): string {
  try {
    const c = globalThis.crypto;
    if (c?.randomUUID) return c.randomUUID().replace(/-/g, '').slice(0, 24);
  } catch { /* fall through */ }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

function sessionId(): string {
  try {
    let s = sessionStorage.getItem('ev_sid');
    if (!s) { s = rid(); sessionStorage.setItem('ev_sid', s); }
    return s;
  } catch {
    return memSid ??= rid();
  }
}
let memSid: string | undefined;

function send(events: PageEvent[]): void {
  try {
    const vid = visitorId();
    if (!vid || !events.length) return;
    // text/plain keeps this a "simple" request (no CORS preflight), which is
    // also the only body type sendBeacon can send cross-origin.
    const body = JSON.stringify({ vid, sid: sessionId(), events });
    if (typeof navigator !== 'undefined' && navigator.sendBeacon?.(URL_TRACK, body)) return;
    void fetch(URL_TRACK, { method: 'POST', headers: { 'content-type': 'text/plain' }, body, keepalive: true }).catch(() => {});
  } catch { /* never break the page */ }
}

/** The booking-flow step for a screen (names match the API's BOOKING_STEPS). */
const SCREEN_STEP: Record<string, string> = {
  explore: 'packages',
  package: 'package',
  theme: 'theme',
  buildIntake: 'build_intake',
  build: 'build',
  confirming: 'payment_return',
};
const CHECKOUT_STEP = ['checkout_1_honoree', 'checkout_2_location', 'checkout_3_date', 'checkout_4_contact', 'checkout_5_addons', 'checkout_6_review_pay'];

export function stepFor(screen: string, checkoutStep?: number): string | undefined {
  if (screen === 'checkout' && checkoutStep) return CHECKOUT_STEP[checkoutStep - 1];
  return SCREEN_STEP[screen];
}

let current: { key: string; pvid: string; visibleMs: number; since: number | null } | null = null;
let firstView = true;
let listening = false;

function secondsOnPage(): number {
  if (!current) return 0;
  const ms = current.visibleMs + (current.since != null ? Date.now() - current.since : 0);
  return Math.max(0, Math.min(3600, Math.round(ms / 1000)));
}

function leaveEvent(): PageEvent | null {
  return current ? { type: 'leave', pvid: current.pvid, seconds: secondsOnPage() } : null;
}

function listen(): void {
  if (listening || typeof document === 'undefined') return;
  listening = true;
  const onHide = () => {
    try {
      if (!current) return;
      if (current.since != null) { current.visibleMs += Date.now() - current.since; current.since = null; }
      const e = leaveEvent();
      if (e) send([e]);
    } catch { /* ignore */ }
  };
  document.addEventListener('visibilitychange', () => {
    try {
      if (document.visibilityState === 'hidden') onHide();
      else if (current && current.since == null) current.since = Date.now();
    } catch { /* ignore */ }
  });
  window.addEventListener('pagehide', onHide);
}

/**
 * Record a page view. `path` is the real pathname for landing pages, or
 * `/app/<screen>` for in-app screens (the address bar does not change there).
 * Calling again with the same path + step is a no-op.
 */
export function trackPage(path: string, step?: string): void {
  try {
    const key = `${path}|${step ?? ''}`;
    if (current?.key === key) return;
    listen();
    const events: PageEvent[] = [];
    const prev = leaveEvent();
    if (prev) events.push(prev);
    const pvid = rid();
    const view: PageEvent = { type: 'view', pvid, path: path.slice(0, 200), ...(step ? { step } : {}) };
    if (firstView) {
      firstView = false;
      try {
        const ref = document.referrer ? new URL(document.referrer).hostname : '';
        if (ref && ref !== location.hostname) (view as { ref?: string }).ref = ref;
      } catch { /* ignore */ }
    }
    events.push(view);
    const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
    current = { key, pvid, visibleMs: 0, since: visible ? Date.now() : null };
    send(events);
  } catch { /* never break the page */ }
}
