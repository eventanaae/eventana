import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { api, hasStaffToken, setStaffToken, clearStaffToken, setApiErrorHandler, isPreviewing, exitPreview, fetchBuildCommit } from './api';
import { C, fredoka } from './ui';
import { BookingNotifier } from './BookingNotifier';
import { NotificationBell } from './NotificationBell';
import { OfflineBar, useOfflineState } from './OfflineBar';
import { Today } from './views/Today';
import { Schedule } from './views/Schedule';
import { MyTasks } from './views/MyTasks';
import { InstallPrompt } from './views/InstallPrompt';
import { NotificationsPrompt } from './views/NotificationsPrompt';
import { StoryStudio } from './views/StoryStudio';
import { EventDrawer } from './views/Events';
import { ShopOrderDrawer } from './views/ShopOrderDrawer';
import { Inventory } from './views/Inventory';
import { Tasks } from './views/Tasks';
import { Team } from './views/Team';
import { Performance } from './views/Performance';
import { Alerts } from './views/Alerts';
import { FinanceHub } from './views/FinanceHub';
import { Ceo } from './views/Ceo';
import { NewOrder } from './views/NewOrder';
import { Marketing } from './views/Marketing';
import { Settings } from './views/Settings';
import { Leads } from './views/Leads';
import { Customers } from './views/Customers';
import { Profile } from './views/Profile';
import { Feedback } from './views/Feedback';
import { Products } from './views/Products';
import { Suppliers } from './views/Suppliers';
import { StaffPay } from './views/StaffPay';
import { Menu } from './views/Menu';
import { Leave } from './views/Leave';
import { GoogleReviews } from './views/GoogleReviews';
import { DriverEvents } from './views/DriverEvents';
import { DriverSchedule } from './views/DriverSchedule';
import { Discounts } from './views/Discounts';
import { TheWeek } from './views/TheWeek';
import { Reports } from './views/Reports';
import { ThemeBackfill } from './views/ThemeBackfill';
import { AiStudio } from './views/AiStudio';

export type View =
  | 'today' | 'schedule' | 'tasks' | 'inventory'
  | 'alerts' | 'team' | 'kpis' | 'ceo' | 'finance' | 'reports' | 'marketing' | 'settings' | 'shop' | 'leads' | 'neworder' | 'customers' | 'profile' | 'feedback' | 'products' | 'suppliers' | 'menu' | 'leave' | 'reviews' | 'driverschedule' | 'staffpay' | 'discounts' | 'themes' | 'theweek' | 'mytasks' | 'stories' | 'ai';

type Section = 'ops' | 'sales' | 'marketing' | 'staff' | 'business' | 'admin';

// Sidebar sections, in priority order. Every view lives in exactly one section
// so the whole app is visible and one click away on desktop, and grouped with
// clear labels on mobile — no "lost in More". Mirrors the manager menu.
const SECTIONS: Array<{ id: Section; label: string }> = [
  { id: 'ops', label: 'Operations' },
  { id: 'sales', label: 'Sales & Customers' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'staff', label: 'Staff' },
  { id: 'business', label: 'Business' },
  { id: 'admin', label: 'Setup' },
];

// `mobile: true` marks the handful of top tabs shown in the phone bottom bar.
const NAV: Array<{ id: View; label: string; icon: string; title: string; sub: string; section: Section; mobile?: boolean }> = [
  { id: 'today', label: 'Home', icon: '◉', title: 'Home', sub: 'Your day at a glance', section: 'ops', mobile: true },
  { id: 'mytasks', label: 'My Tasks', icon: '📋', title: 'My Tasks', sub: 'Your private working list — priorities & backlog', section: 'ops' },
  { id: 'schedule', label: 'Events', icon: '▦', title: 'Events', sub: 'Events, jobs, bookings & tasks', section: 'ops', mobile: true },
  { id: 'driverschedule', label: 'Schedule', icon: '🚐', title: 'My Schedule', sub: 'Your weekly delivery schedule', section: 'ops', mobile: true },
  { id: 'inventory', label: 'Inventory', icon: '▣', title: 'Inventory', sub: 'Assets, stock & issue reports', section: 'ops' },
  { id: 'alerts', label: 'Updates', icon: '📣', title: 'Latest updates', sub: "What's new — prep, stock, tips and ratings", section: 'ops', mobile: true },
  { id: 'finance', label: 'Finance', icon: '💸', title: 'Finance', sub: 'Sales, expenses & accounts — all your money in one place', section: 'sales' },
  { id: 'customers', label: 'Customers', icon: '👥', title: 'Customers', sub: 'Your customer book — spend, history & contacts', section: 'sales' },
  { id: 'products', label: 'Products', icon: '🎁', title: 'Products & services', sub: 'Custom products, prices & descriptions', section: 'sales' },
  { id: 'suppliers', label: 'Vendors', icon: '🚚', title: 'Vendors', sub: 'Who we buy from & what they supply', section: 'sales' },
  { id: 'neworder', label: 'New Order', icon: '➕', title: 'New Order', sub: 'Create a WhatsApp order & payment link', section: 'sales' },
  // Marketing
  { id: 'marketing', label: 'Marketing', icon: '📣', title: 'Marketing', sub: 'Email campaigns & approvals', section: 'marketing' },
  { id: 'ai', label: 'AI Studio', icon: '✨', title: 'AI Studio', sub: 'AI sales follow-ups, party designer & marketing ideas — drafts you approve', section: 'marketing' },
  { id: 'stories', label: 'Story Studio', icon: '🎬', title: 'Story Studio', sub: 'Daily Instagram & WhatsApp stories', section: 'marketing' },
  { id: 'leads', label: 'Leads', icon: '💬', title: 'WhatsApp Leads', sub: 'Enquiries and their party dates', section: 'marketing' },
  { id: 'discounts', label: 'Discount Codes', icon: '🏷️', title: 'Discount Codes', sub: 'Create & manage promo codes customers use at checkout', section: 'marketing' },
  // Staff
  { id: 'team', label: 'Team', icon: '☺', title: 'Team', sub: 'Staff, roles and days off', section: 'staff' },
  { id: 'leave', label: 'Leave', icon: '🌴', title: 'Annual Leave', sub: 'Leave requests, balances & approvals', section: 'staff' },
  { id: 'theweek', label: 'The Week', icon: '🗓️', title: 'The Eventana Week', sub: 'Our weekly rhythm — pickups, office hours, days off & shopping day', section: 'staff' },
  { id: 'staffpay', label: 'Part-timers & Drivers', icon: '🤡', title: 'Part-timers & Drivers', sub: 'This month’s clown/face-paint engagements & deliveries', section: 'staff' },
  // Business (owner)
  { id: 'ceo', label: 'CEO Dashboard', icon: '◆', title: 'CEO Dashboard', sub: 'Revenue, growth, insights & risks', section: 'business' },
  { id: 'reports', label: 'Reports', icon: '📑', title: 'Reports & Audit', sub: 'Reconciliation, refund reasons, audit log & clean-up tools', section: 'business' },
  // Setup
  { id: 'settings', label: 'Settings', icon: '⚙', title: 'Settings', sub: 'Pricing, zones and integrations', section: 'admin' },
  { id: 'profile', label: 'Profile', icon: '👤', title: 'My Profile', sub: 'Your details, achievements & feedback', section: 'admin' },
];

// Which views each access level sees. The API enforces the same rules, so
// hiding a tab is convenience, not the guard.
const ROLE_VIEWS: Record<string, View[] | 'all'> = {
  owner: 'all',
  // Manager: everything EXCEPT the CEO dashboard and the P&L history (Owner's
  // money views). Gets the money-free Overview instead.
  manager: ['today', 'mytasks', 'schedule', 'inventory', 'customers', 'neworder', 'leads', 'finance', 'marketing', 'ai', 'stories', 'discounts', 'team', 'leave', 'theweek', 'staffpay', 'settings', 'profile', 'feedback', 'products', 'suppliers', 'menu'],
  // Employee/driver: their bottom-bar tabs, plus 'mytasks' (the Home "Tasks"
  // quick action) and 'feedback' — reachable from the "Show more" on Home but
  // never shown as a tab (achievements live in Profile).
  employee: ['today', 'mytasks', 'schedule', 'inventory', 'theweek', 'profile'],
  // Driver: a focused two-tab app — Events (his jobs + shopping) and his weekly
  // Schedule. No Home / Profile / By-event (owner's request).
  driver: ['schedule', 'driverschedule', 'theweek'],
};

// Views reachable without a nav entry (Home links, the phone Menu, deep links).
const EXTRA_TITLES: Partial<Record<View, string>> = {
  menu: 'Menu', feedback: 'What customers say', themes: 'Theme Backfill',
  kpis: 'Achievements', reviews: 'Google Reviews', tasks: 'Tasks',
};
// Every view the app can render — an unknown ?view= falls back to Home instead
// of an empty page.
const KNOWN_VIEWS = new Set<View>([...NAV.map((n) => n.id), ...(Object.keys(EXTRA_TITLES) as View[])]);

export default function App() {
  const [authed, setAuthed] = useState(hasStaffToken());
  // Open straight to a view when linked with ?view= (e.g. the Google-review
  // approval email, or the OAuth callback redirect). Snapped back by the
  // role-visibility effect below if the role can't see it.
  const [view, setView] = useState<View>(() => {
    try {
      const v = new URLSearchParams(window.location.search).get('view');
      if (v) return v as View;
    } catch { /* ignore */ }
    return 'today';
  });
  // Start at the LEAST-privileged role until /api/me resolves, so owner-only
  // tabs (CEO dashboard, Reports, cash) never flash to a manager/employee who
  // opens the app or a ?view= deep link. It snaps to the real role a beat later.
  const [role, setRole] = useState<string>('employee');
  // True once /api/me has answered (or failed). Until then `role` is only the
  // placeholder above, so access decisions (snapping a ?view= deep link away)
  // must wait — otherwise an owner opening ?view=finance is bounced to Home
  // before their real role arrives.
  const [roleLoaded, setRoleLoaded] = useState(false);
  const [staffName, setStaffName] = useState<string>('');
  const [counts, setCounts] = useState<{ tasks: number; review: number }>({ tasks: 0, review: 0 });
  const [integrations, setIntegrations] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [openEventId, setOpenEventId] = useState<string | null>(null);
  const [openShopId, setOpenShopId] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // Bumped after offline changes are sent / the phone reconnects, to reload the
  // current screen with fresh data (skipped while someone is typing in a form).
  const [syncTick, setSyncTick] = useState(0);
  const offline = useOfflineState().offline;
  const refreshAfterSync = () => {
    const el = document.activeElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
    setSyncTick((n) => n + 1);
  };

  // Surface any failed API request (broken load / failed action) as a toast so
  // nothing fails silently.
  useEffect(() => {
    setApiErrorHandler((msg) => setToast(msg));
    return () => setApiErrorHandler(null);
  }, []);

  // Auto-update: remember the build this session loaded, and whenever a NEW
  // deployment is live (the API health commit changed), reload once so a
  // long-open dashboard never keeps running stale code.
  useEffect(() => {
    let loadedCommit: string | null = null;
    let done = false;
    const check = async () => {
      const c = await fetchBuildCommit();
      if (!c || done) return;
      if (loadedCommit === null) { loadedCommit = c; return; }
      if (c !== loadedCommit) { done = true; try { window.location.reload(); } catch { /* ignore */ } }
    };
    check();
    const id = setInterval(check, 60_000);
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(id);
  }, [toast]);

  // Feedback after a Google connect/callback (?google=connected|denied|error).
  useEffect(() => {
    try {
      const g = new URLSearchParams(window.location.search).get('google');
      if (g === 'connected') setToast('✅ Google connected — the bot will now reply to new reviews.');
      else if (g === 'denied') setToast('Google connection was cancelled.');
      else if (g === 'error') setToast('Google connection failed — please try again.');
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!authed) return;
    api
      .me()
      .then((m) => { setRole(m.role); setStaffName(m.name); })
      .catch(() => setRole('employee'))
      .finally(() => setRoleLoaded(true));
    const load = () => {
      if (typeof document !== 'undefined' && document.hidden) return; // background tab/phone: save battery & data
      return api
        .today()
        .then((d) => {
          setCounts({ tasks: d.kpis?.myOpenTasks ?? 0, review: d.kpis?.needsReview ?? 0 });
          setIntegrations(d.integrations ?? []);
          setError(null);
        })
        .catch((e) => setError(e.message));
    };
    load();
    const timer = setInterval(load, 30_000);
    // Back online / back in the foreground: refresh right away instead of
    // waiting for the next tick.
    const onVisible = () => { if (!document.hidden) load(); };
    window.addEventListener('online', load);
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); window.removeEventListener('online', load); document.removeEventListener('visibilitychange', onVisible); };
  }, [authed]);

  // An unknown/new access level gets the least-privileged menu, never 'all'.
  const allowed = ROLE_VIEWS[role] ?? ROLE_VIEWS.employee;
  // Views the OWNER doesn't need in their own menu (Profile is a staff page for
  // achievements; the owner has no incentives to show).
  const OWNER_HIDDEN: View[] = ['profile'];
  // Marsha co-runs the office (her access level is 'employee'): she can approve
  // leave, so she sees the Leave tab even though the employee list omits it.
  const isVisible = (id: View) =>
    KNOWN_VIEWS.has(id) &&
    ((allowed === 'all' ? !OWNER_HIDDEN.includes(id) : allowed.includes(id)) || (id === 'leave' && staffName === 'Marsha'));
  const visibleNav = NAV.filter((n) => isVisible(n.id));
  // Phone bottom bar: exactly four primary tabs. The Owner keeps the CEO
  // Dashboard as their 4th; everyone else gets Latest updates. Whatever else
  // their role can see spills into "More".
  const primaryIds: View[] = role === 'owner'
    ? ['today', 'schedule', 'ceo']
    : role === 'manager'
      ? ['today', 'schedule', 'inventory', 'profile'] // Updates removed; business tools live in More
      : role === 'driver'
        ? ['schedule', 'driverschedule', 'theweek'] // driver: Events + Schedule + The Week
        : ['today', 'schedule', 'inventory', 'theweek', 'profile']; // employee — The Week direct (no More)
  const primaryNav = primaryIds.filter((id) => isVisible(id)).map((id) => NAV.find((n) => n.id === id)!);
  const primarySet = new Set<View>(primaryIds);
  const moreNav = visibleNav.filter((n) => !primarySet.has(n.id));
  const canSeeAll = role !== 'driver';

  // If the current tab isn't allowed for this role, snap to the first that is.
  // Depend on `view` too, so a forbidden deep link (?view=finance as an employee)
  // is corrected even when the resolved role equals the default and never changes.
  useEffect(() => {
    if (!roleLoaded) return; // wait for the real role before deciding access
    if (!isVisible(view)) setView(primaryNav[0]?.id ?? 'today');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, view, roleLoaded]);

  // Hooks must run on every render, before any early return — otherwise
  // logging in (authed false→true) changes the hook count and React crashes.
  const mobile = useIsMobile();

  // A set-password link (?setup=TOKEN) always shows the login/set-password screen,
  // even if a token would otherwise auto-authenticate this device.
  const hasSetup = (() => { try { return new URLSearchParams(window.location.search).has('setup'); } catch { return false; } })();
  if (!authed || hasSetup) {
    return <StaffLogin onDone={() => setAuthed(true)} />;
  }

  const current = NAV.find((n) => n.id === view) ?? { ...NAV[0], id: view, title: EXTRA_TITLES[view] ?? NAV[0].title, sub: '' };
  // Only warn when a provider is genuinely in test/sandbox mode. A 'disabled'
  // provider (e.g. Tabby/Tamara/Ziina awaiting production creds) is not a
  // sandbox — Stripe being live means real payments work.
  const sandbox = (integrations ?? []).some((i) => i.mode === 'sandbox' || i.mode === 'test');
  const openEvent = (id: string) => setOpenEventId(id);

  const go = (id: View) => { setView(id); setMoreOpen(false); };

  // Render nothing role-specific until /api/me has answered, and never a view
  // this role can't see. The snap-back effect runs AFTER a render, so without
  // this a forbidden deep link (?view=ceo for an employee) mounted for one frame
  // and fired its owner/manager API calls; a driver briefly got employee views.
  const body = !roleLoaded || !isVisible(view) ? (
    <div style={{ padding: 40, textAlign: 'center', fontSize: 13, fontWeight: 600, color: C.muted }}>Loading…</div>
  ) : error ? (
    <div style={{ padding: 40, textAlign: 'center' }}>
      <div style={{ ...fredoka(18), marginBottom: 8 }}>{offline ? 'No internet' : 'Can’t reach the Eventana engine'}</div>
      <div style={{ fontSize: 13, fontWeight: 600, color: C.muted, lineHeight: 1.6 }}>{error}</div>
    </div>
  ) : (
    <div key={syncTick}>
      {view === 'today' && <Today onOpenEvent={openEvent} onOpenShop={setOpenShopId} onGoto={go} staffName={staffName} role={role} />}
      {/* The private focus list (/api/admin/focus) is Manager+Owner on the
          server — employees got a silent 403 and an empty, un-addable page.
          Their "My Tasks" is their assigned prep work. */}
      {/* Owner, 29 Nov: Marsha (manager) lost her design/prep tasks: My Tasks showed the owner's private list. Only the owner gets that list. */}
      {view === 'mytasks' && (role === 'owner' ? <MyTasks /> : <Tasks role={role} />)}
      {view === 'stories' && <StoryStudio />}
      {view === 'schedule' && (role === 'driver'
        ? <DriverEvents onOpenEvent={openEvent} />
        : <Schedule onOpenEvent={openEvent} canSeeAll={canSeeAll} role={role} />)}
      {view === 'driverschedule' && <DriverSchedule />}
      {view === 'tasks' && <Tasks role={role} />}
      {view === 'inventory' && <Inventory role={role} />}
      {view === 'alerts' && <Alerts onOpenEvent={openEvent} />}
      {view === 'team' && <Team role={role} staffName={staffName} />}
      {view === 'leave' && <Leave role={role} staffName={staffName} />}
      {view === 'theweek' && <TheWeek />}
      {view === 'reports' && <Reports />}
      {view === 'kpis' && <Performance role={role} onOpenEvent={openEvent} />}
      {view === 'ceo' && <Ceo />}
      {view === 'finance' && <FinanceHub role={role} />}
      {view === 'marketing' && <Marketing />}
      {view === 'ai' && <AiStudio />}
      {view === 'discounts' && <Discounts />}
      {view === 'themes' && <ThemeBackfill />}
      {view === 'neworder' && <NewOrder />}
      {view === 'leads' && <Leads role={role} />}
      {view === 'reviews' && <GoogleReviews />}
      {view === 'customers' && <Customers />}
      {view === 'profile' && <Profile onSignedOut={() => setAuthed(false)} />}
      {view === 'feedback' && <Feedback onBack={() => setView('today')} onOpenEvent={openEvent} />}
      {view === 'products' && <Products />}
      {view === 'suppliers' && <Suppliers />}
      {view === 'staffpay' && <StaffPay />}
      {view === 'menu' && <Menu onGoto={go} isVisible={isVisible} staffName={staffName} onSignedOut={() => setAuthed(false)} />}
      {view === 'settings' && <Settings role={role} />}
    </div>
  );
  const offlineBar = <OfflineBar onSynced={refreshAfterSync} onMessage={setToast} />;

  const eventDrawer = openEventId && (
    <EventDrawer eventId={openEventId} onClose={() => setOpenEventId(null)} role={role} />
  );
  const shopDrawer = openShopId && (
    <ShopOrderDrawer orderId={openShopId} role={role} onClose={() => setOpenShopId(null)} />
  );

  const preview = isPreviewing();
  const previewBar = preview ? (
    <div style={{ position: 'sticky', top: 0, zIndex: 30, background: C.yellowInk, color: '#fff', padding: '8px 14px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, fontSize: 12.5, fontWeight: 700, flexWrap: 'wrap' }}>
      👁 Previewing as {preview.name} ({preview.role})
      <button onClick={exitPreview} style={{ background: '#fff', color: C.yellowInk, border: 'none', borderRadius: 8, padding: '5px 12px', fontWeight: 800, cursor: 'pointer', fontSize: 12 }}>Exit preview</button>
    </div>
  ) : null;

  const toastEl = toast ? (
    <div
      onClick={() => setToast(null)}
      style={{
        position: 'fixed', left: 12, right: 12, bottom: 90, zIndex: 40, cursor: 'pointer',
        background: C.pinkDeep, color: '#fff', borderRadius: 14, padding: '13px 16px',
        fontSize: 12.5, fontWeight: 600, lineHeight: 1.5, boxShadow: '0 10px 30px rgba(214,49,127,.28)',
        maxWidth: 520, margin: '0 auto',
      }}
    >
      {toast.startsWith('✓') ? '' : '⚠️ '}{toast}
    </div>
  ) : null;

  // ---------------- phone: compact bar of primary tabs + a More sheet -------
  if (mobile) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', background: C.bg }}>
        {previewBar}
        {toastEl}
        <BookingNotifier enabled={authed} />
        <div style={{ position: 'sticky', top: 0, zIndex: 5, background: '#fff', borderBottom: `1px solid ${C.line}`, padding: '8px 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ ...fredoka(16), flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{current.title}</div>
          <span style={{ background: error || offline ? C.redSoft : C.greenSoft, color: error || offline ? C.red : C.green, fontSize: 10, fontWeight: 700, padding: '4px 8px', borderRadius: 10, flex: 'none' }}>
            {error || offline ? '● offline' : '● live'}
          </span>
          <NotificationBell onOpenEvent={openEvent} />
          {(role === 'manager' || role === 'owner') && (
            <button onClick={() => go(view === 'menu' ? 'today' : 'menu')} aria-label="Menu" style={{ border: `1px solid ${view === 'menu' ? C.pink : C.line}`, background: view === 'menu' ? C.pinkSoft : '#fff', color: view === 'menu' ? C.pinkDeep : C.ink, borderRadius: 10, width: 34, height: 34, fontSize: 16, fontWeight: 800, cursor: 'pointer', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>☰</button>
          )}
        </div>

        {offlineBar}
        <div style={{ flex: 1, padding: 14, paddingBottom: 84, minWidth: 0 }}><InstallPrompt /><NotificationsPrompt />{body}</div>

        <nav aria-label="Main" style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 10, background: '#fff', borderTop: `1px solid ${C.line}`, display: 'flex', padding: '6px 4px calc(6px + env(safe-area-inset-bottom))' }}>
          {primaryNav.map((n) => (
            <BarItem
              key={n.id}
              id={n.id}
              label={n.label}
              active={view === n.id}
              badge={n.id === 'schedule' ? counts.tasks : 0}
              badgeColor={C.pink}
              onClick={() => go(n.id)}
            />
          ))}
          {moreNav.length > 0 && role !== 'manager' && role !== 'owner' && (
            <BarItem id="more" label="More" active={moreOpen || moreNav.some((n) => n.id === view)} onClick={() => setMoreOpen(true)} />
          )}
        </nav>

        {moreOpen && (
          <div onClick={() => setMoreOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(59,54,65,.4)', zIndex: 15, display: 'flex', alignItems: 'flex-end' }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', background: '#fff', borderRadius: '20px 20px 0 0', padding: '10px 14px calc(18px + env(safe-area-inset-bottom))' }}>
              <div style={{ width: 40, height: 4, borderRadius: 3, background: C.line, margin: '4px auto 12px' }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {SECTIONS.map((sec) => {
                  const items = moreNav.filter((n) => n.section === sec.id);
                  if (items.length === 0) return null;
                  return (
                    <div key={sec.id}>
                      <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 0.8, textTransform: 'uppercase', color: C.muted, margin: '0 2px 6px' }}>
                        {sec.label}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        {items.map((n) => (
                          <button
                            key={n.id}
                            onClick={() => go(n.id)}
                            style={{
                              display: 'flex', alignItems: 'center', gap: 11, textAlign: 'left', cursor: 'pointer',
                              border: `1px solid ${view === n.id ? C.pink : C.line}`, background: view === n.id ? C.pinkSoft : '#fff',
                              borderRadius: 14, padding: '13px 14px',
                            }}
                          >
                            <span style={{ fontSize: 17 }}>{n.icon}</span>
                            <span style={{ fontSize: 13, fontWeight: 700, color: view === n.id ? C.pinkDeep : C.ink }}>{n.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14, paddingTop: 14, borderTop: `1px solid ${C.line}` }}>
                <div style={{ width: 34, height: 34, borderRadius: '50%', background: C.pink, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 14, flex: 'none' }}>
                  {staffName[0]?.toUpperCase() ?? 'E'}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>{staffName}</div>
                  <div style={{ fontSize: 11, fontWeight: 600, color: C.muted, textTransform: 'capitalize' }}>{role}</div>
                </div>
                <button
                  onClick={() => { clearStaffToken(); setAuthed(false); }}
                  style={{ border: `1px solid ${C.line}`, background: '#fff', color: C.ink, fontWeight: 700, fontSize: 12.5, padding: '9px 16px', borderRadius: 12, cursor: 'pointer' }}
                >
                  Sign out
                </button>
              </div>
            </div>
          </div>
        )}

        {eventDrawer}
        {shopDrawer}
      </div>
    );
  }

  // ---------------- desktop: sidebar ---------------------------------------
  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', background: C.bg }}>
      {previewBar}
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
      {toastEl}
      <BookingNotifier enabled={authed} />
      <div
        style={{
          width: 212, flex: 'none', background: '#fff', color: C.ink,
          borderRight: `1px solid ${C.line}`,
          display: 'flex', flexDirection: 'column', padding: '20px 0',
          position: 'sticky', top: 0, height: '100vh',
        }}
      >
        <div style={{ padding: '0 20px 20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <span style={{ width: 30, height: 30, borderRadius: 10, background: C.gradPink, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, boxShadow: '0 6px 14px rgba(233,79,156,.3)' }}>🎈</span>
            <div style={{ ...fredoka(19), color: C.pinkDeep }}>Eventana</div>
          </div>
          <div style={{ height: 3, borderRadius: 2, background: C.rainbow, margin: '10px 0 0', opacity: .85 }} />
          <div style={{ fontSize: 9.5, fontWeight: 800, color: C.muted, letterSpacing: 1.4, marginTop: 8 }}>
            OPERATIONS
          </div>
        </div>

        {/* Night review 9 Dec: real buttons (Tab / Enter / screen readers), grouped and labelled. */}
        <nav aria-label="Sections" style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '0 10px', overflowY: 'auto' }}>
          {SECTIONS.map((sec) => {
            const items = visibleNav.filter((n) => n.section === sec.id);
            if (items.length === 0) return null;
            const headId = `nav-sec-${sec.id}`;
            return (
              <div key={sec.id} role="group" aria-labelledby={headId} style={{ marginBottom: 6 }}>
                <div id={headId} style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase', color: C.muted, padding: '10px 12px 4px' }}>
                  {sec.label}
                </div>
                {items.map((n) => {
                  const active = view === n.id;
                  const badge = n.id === 'schedule' ? counts.tasks : 0;
                  return (
                    <button
                      type="button"
                      key={n.id}
                      onClick={() => setView(n.id)}
                      className="navi navbtn"
                      aria-current={active ? 'page' : undefined}
                      aria-label={badge > 0 ? `${n.label}, ${badge} open` : n.label}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', width: '100%',
                        borderRadius: 13, cursor: 'pointer', marginBottom: 1, border: 'none', textAlign: 'left', font: 'inherit',
                        background: active ? C.gradPink : 'transparent',
                        boxShadow: active ? '0 6px 15px rgba(233,79,156,.28)' : 'none',
                      }}
                      onMouseEnter={(ev) => { if (!active) (ev.currentTarget as HTMLElement).style.background = C.pinkSoft; }}
                      onMouseLeave={(ev) => { if (!active) (ev.currentTarget as HTMLElement).style.background = 'transparent'; }}
                    >
                      <span aria-hidden="true" style={{ fontSize: 14, width: 18, textAlign: 'center' }}>{n.icon}</span>
                      <span style={{ flex: 1, fontSize: 13, fontWeight: active ? 700 : 600, color: active ? '#fff' : C.muted2 }}>
                        {n.label}
                      </span>
                      {badge > 0 && (
                        <span aria-hidden="true" style={{ background: active ? 'rgba(255,255,255,.9)' : (n.id === 'schedule' ? C.red : C.pink), color: active ? C.pinkDeep : '#fff', fontSize: 10, fontWeight: 800, padding: '2px 7px', borderRadius: 9 }}>
                          {badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div style={{ flex: 1 }} />
        <div style={{ padding: '16px 20px 0', borderTop: `1px solid ${C.line}`, margin: '0 10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 32, height: 32, borderRadius: '50%', background: C.pink, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 13, flex: 'none' }}>
              {staffName[0]?.toUpperCase() ?? 'E'}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{staffName}</div>
              <div style={{ fontSize: 10, fontWeight: 600, color: C.muted, textTransform: 'capitalize' }}>{role}</div>
            </div>
            <button
              onClick={() => { clearStaffToken(); setAuthed(false); }}
              title="Sign out"
              style={{ border: 'none', background: 'transparent', color: C.muted, fontSize: 15, cursor: 'pointer', flex: 'none' }}
            >
              ⏻
            </button>
          </div>
        </div>
      </div>

      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <div
          style={{
            flex: 'none', background: '#fff', borderBottom: `1px solid ${C.line}`,
            padding: '16px 26px', display: 'flex', alignItems: 'center', gap: 18,
            position: 'sticky', top: 0, zIndex: 5,
          }}
        >
          <div style={{ flex: 1 }}>
            <div style={fredoka(20)}>{current.title}</div>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted, marginTop: 1 }}>{current.sub}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            {sandbox && (
              <span style={{ background: C.yellowSoft, color: C.yellowInk, fontSize: 11, fontWeight: 700, padding: '7px 12px', borderRadius: 12 }}>
                ⚙ Sandbox mode — no live payment keys
              </span>
            )}
            <span style={{ background: error || offline ? C.redSoft : C.greenSoft, color: error || offline ? C.red : C.green, fontSize: 11, fontWeight: 700, padding: '7px 12px', borderRadius: 12 }}>
              {offline ? '● Offline' : error ? '● Engine unreachable' : '● Live sync'}
            </span>
            <NotificationBell onOpenEvent={openEvent} />
          </div>
        </div>

        {offlineBar}
        <div style={{ flex: 1, padding: 24, minWidth: 0 }}>{body}</div>
      </div>

      {eventDrawer}
      {shopDrawer}
      </div>
    </div>
  );
}

/** Short labels for the phone bottom bar (the full name stays the screen-reader label and tooltip). */
const BAR_LABEL: Partial<Record<View | 'more', string>> = {
  today: 'Home', schedule: 'Events', driverschedule: 'Schedule', inventory: 'Stock', theweek: 'Week',
  profile: 'Profile', ceo: 'CEO', alerts: 'Updates', more: 'More',
};

/**
 * Clean, uniform line icons for the phone tab bar — one visual language and one
 * size for every tab (like Instagram's bar), instead of mixed emoji that render
 * at different sizes. `active` fills/strengthens the current tab.
 */
function NavIcon({ id, active }: { id: View | 'more'; active: boolean }) {
  const s = { width: 25, height: 25, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    strokeWidth: active ? 2.1 : 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (id) {
    case 'today':
      return (<svg {...s}><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" /></svg>);
    case 'schedule': // Events — a grid
      return (<svg {...s}><rect x="3.5" y="3.5" width="7" height="7" rx="1.6" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.6" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.6" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.6" /></svg>);
    case 'inventory': // a box
      return (<svg {...s}><path d="M12 3 3 7.5v9L12 21l9-4.5v-9L12 3Z" /><path d="M3 7.5 12 12l9-4.5" /><path d="M12 12v9" /></svg>);
    case 'theweek': // a calendar (the weekly rhythm)
      return (<svg {...s}><rect x="3.5" y="4.5" width="17" height="16" rx="2.5" /><path d="M3.5 9.5h17" /><path d="M8 3v3M16 3v3" /></svg>);
    case 'profile': // a person
      return (<svg {...s}><circle cx="12" cy="8" r="3.6" /><path d="M5 20c0-3.6 3.1-6.3 7-6.3s7 2.7 7 6.3" /></svg>);
    case 'driverschedule': // a delivery van
      return (<svg {...s}><path d="M3 6.5h11v9H3z" /><path d="M14 9.5h3.6L21 13v2.5h-7z" /><circle cx="7" cy="17.5" r="1.7" /><circle cx="17.3" cy="17.5" r="1.7" /></svg>);
    case 'ceo': // a chart
      return (<svg {...s}><path d="M4 20V11M10 20V4M16 20v-6M22 20H2" /></svg>);
    case 'more':
      return (<svg {...s}><circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" /></svg>);
    default:
      return (<svg {...s}><circle cx="12" cy="12" r="8" /></svg>);
  }
}

/** A single bottom-bar tab. */
function BarItem({
  id, label, active, badge = 0, badgeColor = C.pink, onClick,
}: {
  id: View | 'more'; label: string; active: boolean; badge?: number; badgeColor?: string; onClick: () => void;
}) {
  // Night review 9 Dec: a real button (keyboard + screen reader) with a short visible label under the icon.
  const short = BAR_LABEL[id] ?? label;
  return (
    <button
      type="button"
      onClick={onClick}
      className="tap navbtn"
      aria-label={badge > 0 ? `${label}, ${badge} open` : label}
      aria-current={active ? 'page' : undefined}
      title={label}
      style={{
        flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
        cursor: 'pointer', color: active ? C.pinkDeep : C.muted2, position: 'relative', height: 44,
        border: 'none', background: 'transparent', padding: 0, font: 'inherit', borderRadius: 10,
      }}
    >
      <NavIcon id={id} active={active} />
      <span aria-hidden="true" style={{ fontSize: 10, fontWeight: active ? 800 : 600, lineHeight: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{short}</span>
      {badge > 0 && (
        <span aria-hidden="true" style={{ position: 'absolute', top: 0, left: '50%', marginLeft: 4, background: badgeColor, color: '#fff', fontSize: 8, fontWeight: 700, padding: '1px 5px', borderRadius: 8 }}>
          {badge}
        </span>
      )}
    </button>
  );
}

/** True on phone-width viewports. */
function useIsMobile(): boolean {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.innerWidth < 820);
  useEffect(() => {
    const on = () => setM(window.innerWidth < 820);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return m;
}

/**
 * Staff login — email + password only, with a forgot-password flow and a
 * set-password screen reached from the emailed invite/reset link (?setup=TOKEN).
 * The old shared master token and "paste your access token" method were retired
 * (owner's security decision 2026-09-23).
 */
function StaffLogin({ onDone }: { onDone: () => void }) {
  const setupToken = (() => { try { return new URLSearchParams(window.location.search).get('setup'); } catch { return null; } })();
  const [mode, setMode] = useState<'login' | 'forgot' | 'setup'>(setupToken ? 'setup' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const inputStyle: CSSProperties = { width: '100%', boxSizing: 'border-box', border: `1px solid ${C.line}`, borderRadius: 12, padding: '12px 14px', fontWeight: 600, fontSize: 14, outline: 'none', marginBottom: 10 };
  const clearUrl = () => { try { window.history.replaceState({}, '', window.location.pathname); } catch { /* ignore */ } };

  const doLogin = async () => {
    setBusy(true); setErr(null);
    try { const r = await api.staffLogin(email.trim(), password); setStaffToken(r.token); onDone(); }
    catch (e: any) { setErr(e?.message || 'Wrong email or password.'); }
    finally { setBusy(false); }
  };
  const doForgot = async () => {
    setBusy(true); setErr(null); setNote(null);
    try { await api.staffForgot(email.trim()); setNote('If that email is on our team, a reset link is on its way. 📩'); }
    catch { setNote('If that email is on our team, a reset link is on its way. 📩'); }
    finally { setBusy(false); }
  };
  const doSetPassword = async () => {
    if (password !== password2) { setErr('The two passwords don’t match.'); return; }
    setBusy(true); setErr(null);
    try {
      const r = await api.staffSetPassword(setupToken!, password);
      // Password saved — send them to sign in with it (confirms it works).
      clearUrl();
      setPassword(''); setPassword2('');
      if (r.email) setEmail(r.email);
      setMode('login');
      setNote('Password saved ✓ Now sign in with your email and new password.');
    }
    catch (e: any) { setErr(e?.message || 'This link is invalid or expired.'); }
    finally { setBusy(false); }
  };
  const btn = (label: string, onClick: () => void, disabled = false) => (
    <button onClick={onClick} disabled={busy || disabled}
      style={{ width: '100%', background: busy || disabled ? '#d8d2cf' : C.pink, color: '#fff', border: 'none', fontWeight: 700, fontSize: 14, padding: '13px 0', borderRadius: 12, cursor: busy || disabled ? 'not-allowed' : 'pointer', marginTop: 4 }}>
      {busy ? 'Please wait…' : label}
    </button>
  );
  const link = (label: string, onClick: () => void) => (
    <button onClick={onClick} style={{ border: 'none', background: 'none', color: C.pinkDeep, fontWeight: 700, fontSize: 12.5, cursor: 'pointer', padding: 0 }}>{label}</button>
  );

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: C.bg, padding: 20 }}>
      <div style={{ width: '100%', maxWidth: 380, background: '#fff', borderRadius: 20, padding: '30px 26px', boxShadow: '0 4px 20px rgba(0,0,0,.06)' }}>
        <div style={{ ...fredoka(22), textAlign: 'center' }}>🎈 Eventana</div>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: C.muted, textAlign: 'center', margin: '4px 0 22px', letterSpacing: 1 }}>OPERATIONS</div>

        {err && <div style={{ color: C.red, fontSize: 12.5, fontWeight: 700, marginBottom: 10, background: C.redSoft, borderRadius: 10, padding: '9px 11px' }}>{err}</div>}
        {note && <div style={{ color: C.green, fontSize: 12.5, fontWeight: 700, marginBottom: 10, background: C.greenSoft, borderRadius: 10, padding: '9px 11px' }}>{note}</div>}

        {mode === 'login' && (<>
          <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} style={inputStyle} />
          <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void doLogin(); }} style={inputStyle} />
          {btn('Sign in', doLogin, !email.trim() || !password)}
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: 14 }}>
            {link('Forgot password?', () => { setErr(null); setNote(null); setMode('forgot'); })}
          </div>
        </>)}

        {mode === 'forgot' && (<>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: C.muted, marginBottom: 12, lineHeight: 1.5 }}>Enter your email and we’ll send you a link to set a new password.</div>
          <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void doForgot(); }} style={inputStyle} />
          {btn('Send reset link', doForgot, !email.trim())}
          <div style={{ marginTop: 14, textAlign: 'center' }}>{link('← Back to sign in', () => { setErr(null); setNote(null); setMode('login'); })}</div>
        </>)}

        {mode === 'setup' && (<>
          <div style={{ fontSize: 13, fontWeight: 700, color: C.ink, marginBottom: 4 }}>Set your password</div>
          <div style={{ fontSize: 12, fontWeight: 600, color: C.muted, marginBottom: 12, lineHeight: 1.5 }}>At least 8 characters, with a letter and a number.</div>
          <input type="password" placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} style={inputStyle} />
          <input type="password" placeholder="Confirm password" value={password2} onChange={(e) => setPassword2(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void doSetPassword(); }} style={inputStyle} />
          {btn('Save & sign in', doSetPassword, !password || !password2)}
          <div style={{ marginTop: 14, textAlign: 'center' }}>{link('← Back to sign in', () => { clearUrl(); setErr(null); setMode('login'); })}</div>
        </>)}

      </div>
    </div>
  );
}
