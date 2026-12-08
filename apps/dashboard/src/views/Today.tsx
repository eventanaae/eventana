import { useEffect, useState } from 'react';
import { celebrationLabel, to12h, timeRange12h } from '@eventana/shared';
import type { View } from '../App';
import { api } from '../api';
import { ACCENTS, Button, C, fredoka, Panel, QuickAction, SectionHeader, Spinner } from '../ui';
import { dubaiToday } from '../locale';
import { MarshaKpis } from './MarshaKpis';

/**
 * The operational home — a warm, lively landing that answers, at a glance:
 * how's the day, what needs me now, what's next, and where do I jump. Greeting
 * hero → quick actions → vibrant stats → next event → attention → today &
 * upcoming. Mobile-first and vertical.
 */
export function Today({ onOpenEvent, onOpenShop, onGoto, staffName, role }: { onOpenEvent: (id: string) => void; onOpenShop?: (id: string) => void; onGoto: (v: View) => void; staffName?: string; role?: string }) {
  const [data, setData] = useState<any>(null);
  const [brief, setBrief] = useState<any>(null);

  // A failed refresh keeps what is on screen — it used to wipe the list and
  // claim "No parties today" whenever one 30s refresh failed.
  const load = () => api.today().then(setData).catch(() => setData((d: any) => d ?? { events: [], shopOrders: [], loadFailed: true }));
  useEffect(() => {
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, 30_000);
    return () => clearInterval(timer);
  }, []);
  // Morning brief (owner/manager only) — birthdays, who's off, what needs attention.
  const canBrief = role === 'owner' || role === 'manager';
  useEffect(() => { if (canBrief) api.morningBrief().then(setBrief).catch(() => setBrief(null)); }, [canBrief]);

  // Dubai date, not UTC — toISOString() would show "yesterday" between Dubai
  // midnight and 4 AM, hiding today's real parties (and a device set to another
  // timezone would drift too).
  const todayStr = dubaiToday();

  if (!data) return <Spinner />;

  const events: any[] = [...(data.events ?? [])].sort((a, b) =>
    `${String(a.event_date).slice(0, 10)} ${a.start_time}`.localeCompare(`${String(b.event_date).slice(0, 10)} ${b.start_time}`),
  );
  const isToday = (e: any) => String(e.event_date).slice(0, 10) === todayStr;
  const todays = events.filter(isToday);
  const upcoming = events.filter((e) => !isToday(e)).slice(0, 6);
  const next = events[0];
  // Every event that falls on the same day as the next one — so a day with two
  // parties shows both in the Next-event card, not just the first.
  const nextDay = next ? String(next.event_date).slice(0, 10) : null;
  const nextDayEvents = nextDay ? events.filter((e) => String(e.event_date).slice(0, 10) === nextDay) : [];

  const when = (e: any) =>
    isToday(e)
      ? `Today · ${to12h(e.start_time)}`
      : `${new Date(e.event_date).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })} · ${to12h(e.start_time)}`;

  const hour = new Date().getHours();
  const partOfDay = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const first = (staffName || '').trim().split(/\s+/)[0] || 'there';
  const dateLine = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const line = data.loadFailed
    ? 'Couldn’t load the events right now — check the connection, it retries on its own.'
    : todays.length > 0
    ? `${todays.length} ${todays.length === 1 ? 'celebration' : 'celebrations'} on today — let's make them magical ✨`
    : next
      ? "No parties today — a good day to get ahead 💐"
      : "Let's fill the calendar with celebrations 🎈";

  // 🍂🎄🎆 Light seasonal dress-up for the team's home, each cleared automatically
  // when its window passes. The brand stays pink; we just warm the hero, swap the
  // floating emoji and prefix the greeting. Windows (Dubai local date):
  //   • New Year  : 30 Dec – 2 Jan  → gold/sky sparkle + "Happy New Year"
  //   • Christmas : 24 – 26 Dec      → red/green + "Merry Christmas"
  //   • Halloween : 29 – 31 Oct      → pumpkin/bats + "Happy Halloween"
  //   • October   : all of October   → warm autumn + "Happy October" (no Halloween word)
  // (New Year is checked before Christmas so 30–31 Dec reads as New Year.)
  const nowD = new Date();
  const mo = nowD.getMonth(); // 0=Jan … 11=Dec
  const dy = nowD.getDate();
  type Season = { bg: string; bar: string; emoji: string; eyebrow: string; body: string; greet: string; accent?: string; waveEmoji?: string };
  let season: Season | null = null;
  if ((mo === 11 && dy >= 30) || (mo === 0 && dy <= 2)) {
    season = { // New Year
      bg: 'linear-gradient(130deg,#FFF3D6 0%,#E9D9F2 55%,#CFE0F7 100%)',
      bar: 'linear-gradient(90deg,#F7C948,#9B6AD1,#6FC7EA,#F7C948)',
      emoji: '🎆', waveEmoji: '🥂', eyebrow: '#9A7B1E', body: '#6b5f8a',
      greet: 'Happy New Year, team! 🎉 ', accent: '✨ 🎇 ✨',
    };
  } else if (mo === 11 && dy >= 24 && dy <= 26) {
    season = { // Christmas
      bg: 'linear-gradient(130deg,#FCE3E0 0%,#E8C7A0 50%,#CFE6CF 100%)',
      bar: 'linear-gradient(90deg,#D8463C,#2E9E5B,#D8463C)',
      emoji: '🎄', waveEmoji: '🎅', eyebrow: '#B23A2E', body: '#6a7a5a',
      greet: 'Merry Christmas, team! 🎄 ', accent: '🎄 ✨ ❄️',
    };
  } else if (mo === 9 && dy >= 29) {
    season = { // Halloween
      bg: 'linear-gradient(130deg,#FFE4CE 0%,#F5B98A 44%,#D9C2EC 100%)',
      bar: 'linear-gradient(90deg,#F7A94A,#F0813C,#9B6AD1,#F0813C,#F7A94A)',
      emoji: '🎃', waveEmoji: '🎃', eyebrow: '#C56A1E', body: '#8a5a2e',
      greet: 'Happy Halloween, team! 🧡 ', accent: '🦇 🕸️ 👻',
    };
  } else if (mo === 9) {
    season = { // October (general)
      bg: 'linear-gradient(130deg,#FFF0DC 0%,#FBD9AE 55%,#F7C7A0 100%)',
      bar: 'linear-gradient(90deg,#F7C948,#F0A64A,#E88B3C,#F0A64A,#F7C948)',
      emoji: '🍂', eyebrow: '#B9772A', body: '#956a38', greet: 'Happy October! 🍂 ',
    };
  }
  const heroBg = season?.bg ?? C.gradHero;
  const heroBar = season?.bar ?? C.rainbow;
  const heroEmoji = season?.emoji ?? '🎉';
  const eyebrowColor = season?.eyebrow ?? C.pinkDeep;
  const bodyColor = season?.body ?? '#96637c';
  const greetPrefix = season?.greet ?? '';
  const waveEmoji = season?.waveEmoji ?? '👋';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Greeting hero */}
      <div className="pop-in" style={{ position: 'relative', overflow: 'hidden', borderRadius: 24, background: heroBg, boxShadow: C.shadowLg }}>
        <div style={{ height: 6, background: heroBar }} />
        {season?.accent && (
          <div aria-hidden style={{ position: 'absolute', left: 16, top: 14, fontSize: 15, letterSpacing: 6, opacity: 0.8 }}>{season.accent}</div>
        )}
        <div style={{ position: 'absolute', right: 14, top: 20, fontSize: 62, animation: 'floaty 4s ease-in-out infinite', filter: 'drop-shadow(0 8px 14px rgba(120,90,160,.22))' }}>{heroEmoji}</div>
        <div style={{ padding: season?.accent ? '26px 20px 20px' : '18px 20px 20px' }}>
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase', color: eyebrowColor }}>{dateLine}</div>
          <div style={{ ...fredoka(26), marginTop: 6, maxWidth: '78%' }}>{partOfDay}, {first} <span style={{ display: 'inline-block', animation: 'floaty 3s ease-in-out infinite' }}>{waveEmoji}</span></div>
          <div style={{ fontSize: 13, fontWeight: 600, color: bodyColor, marginTop: 6, maxWidth: '86%', lineHeight: 1.5 }}>{greetPrefix}{line}</div>
        </div>
      </div>

      {/* ☀️ Your morning brief — the CEO pulse: occasions, leads, money, ads */}
      {canBrief && brief?.pulse && (() => {
        const p = brief.pulse;
        // Income (booked / awaiting AED) is OWNER-only. Managers run the day but
        // must never see company income — they get the counts instead.
        const isOwner = role === 'owner';
        const Tile = ({ icon, value, label, sub, fg, bg }: { icon: string; value: string; label: string; sub?: string; fg: string; bg: string }) => (
          <div style={{ background: bg, borderRadius: 14, padding: '11px 13px', display: 'flex', flexDirection: 'column', gap: 1 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: fg, opacity: 0.85 }}>{icon} {label}</div>
            <div style={{ ...fredoka(21), color: fg, lineHeight: 1.15 }}>{value}</div>
            {sub && <div style={{ fontSize: 10.5, fontWeight: 700, color: fg, opacity: 0.7 }}>{sub}</div>}
          </div>
        );
        return (
          <div style={{ background: '#fff', border: `1px solid ${C.line}`, borderRadius: 20, boxShadow: C.shadow, overflow: 'hidden' }}>
            <div style={{ height: 5, background: `linear-gradient(90deg,${C.pinkDeep},${C.pink})` }} />
            <div style={{ padding: '14px 16px' }}>
              <div style={{ ...fredoka(15), marginBottom: 11 }}>☀️ Your morning brief</div>

              {/* Occasions — today's day + countdown to the next celebration */}
              {(p.occasionToday || p.nextOccasion) && (
                <div style={{ background: 'linear-gradient(120deg,#FFF3D6,#F0E9FB)', borderRadius: 13, padding: '10px 13px', marginBottom: 9, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  {p.occasionToday && (
                    <div style={{ fontSize: 13, fontWeight: 800, color: '#9A6A1E' }}>🌍 Today is {p.occasionToday.name}{p.occasionToday.nameAr ? ` · ${p.occasionToday.nameAr}` : ''}</div>
                  )}
                  {p.nextOccasion && (
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: '#7C5BB8' }}>
                      🎉 {p.nextOccasion.days === 0 ? 'Today' : `${p.nextOccasion.days} day${p.nextOccasion.days > 1 ? 's' : ''}`} to {p.nextOccasion.name} — a good time to plan a campaign
                    </div>
                  )}
                </div>
              )}

              {/* Birthday (rare, warm) */}
              {brief.birthdays?.length > 0 && (
                <div style={{ background: C.pinkSoft, color: C.pinkDeep, borderRadius: 12, padding: '9px 12px', fontSize: 12.5, fontWeight: 700, marginBottom: 9 }}>
                  🎂 Birthday today: {brief.birthdays.join(', ')} — wish them a happy birthday!
                </div>
              )}

              {/* Business pulse tiles */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <Tile icon="💬" label="Leads today" value={String(p.leadsToday)} sub={`${p.leadsWeek} this week`} fg="#2E90BE" bg={C.skySoft} />
                {isOwner && p.bookingsTodayAed != null
                  ? <Tile icon="💰" label="Booked today" value={p.bookingsTodayAed} sub={`${p.bookingsToday} booking${p.bookingsToday === 1 ? '' : 's'}`} fg={C.mintDeep} bg={C.mintSoft} />
                  : <Tile icon="💰" label="Booked today" value={String(p.bookingsToday ?? 0)} sub={`booking${p.bookingsToday === 1 ? '' : 's'}`} fg={C.mintDeep} bg={C.mintSoft} />}
                <Tile icon="📣" label={p.adsTodayAed ? 'Ads today' : 'Ads this month'} value={p.adsTodayAed ?? p.adsMonthAed} sub={p.adsTodayAed ? `${p.adsMonthAed} this month` : 'recorded spend'} fg="#E4703F" bg={C.peachSoft} />
                {p.awaitingCount > 0 && (
                  isOwner && p.awaitingAed != null
                    ? <Tile icon="⏳" label="Awaiting payment" value={p.awaitingAed} sub={`${p.awaitingCount} pay-link${p.awaitingCount === 1 ? '' : 's'}`} fg={C.red} bg={C.redSoft} />
                    : <Tile icon="⏳" label="Awaiting payment" value={String(p.awaitingCount)} sub={`pay-link${p.awaitingCount === 1 ? '' : 's'}`} fg={C.red} bg={C.redSoft} />
                )}
              </div>

              {/* All bookings come from Instagram ads — so this ratio is real. */}
              {p.adsTodayAed && p.bookingsToday > 0 && (
                <div style={{ fontSize: 10.5, fontWeight: 700, color: C.muted, marginTop: 8, textAlign: 'center' }}>
                  Every booking comes from Instagram ads — watch today's spend against today's bookings.
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* 📊 Marsha's KPIs — her home + the owner's (owner, 1 Dec 2026) */}
      {(role === 'owner' || first.toLowerCase() === 'marsha') && <MarshaKpis />}

      {/* Quick actions — only the ones this role can actually open */}
      {(() => {
        const isMgr = role === 'owner' || role === 'manager';
        const acts = [
          isMgr && { icon: '🎀', label: 'New order', accent: ACCENTS[0], to: 'neworder' as View },
          { icon: '🗓️', label: 'Events', accent: ACCENTS[1], to: 'schedule' as View },
          role !== 'driver' && { icon: '✅', label: 'Tasks', accent: ACCENTS[3], to: 'mytasks' as View },
          isMgr && { icon: '💰', label: 'Finance', accent: ACCENTS[5], to: 'finance' as View },
        ].filter(Boolean) as Array<{ icon: string; label: string; accent: any; to: View }>;
        if (acts.length === 0) return null;
        return (
          <div>
            <SectionHeader>Quick actions</SectionHeader>
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${acts.length}, 1fr)`, gap: 10 }}>
              {acts.map((a) => (
                <QuickAction key={a.label} icon={a.icon} label={a.label} accent={a.accent} onClick={() => onGoto(a.to)} />
              ))}
            </div>
          </div>
        );
      })()}

      {/* Today's celebrations — surfaced right under quick actions so the crew
          sees today's job first thing, before stats or the competition board. */}
      {todays.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {todays.map((e, i) => (
            <HeroEventCard
              key={e.id}
              e={e}
              eyebrow={i === 0 ? (todays.length === 1 ? 'YOUR EVENT · TODAY' : 'FIRST TODAY') : 'ALSO TODAY'}
              dateText={`Today · ${timeRange12h(e.start_time, e.base_end_time)}`}
              onOpen={() => onOpenEvent(e.id)}
            />
          ))}
        </div>
      )}

      {/* Staff (employee/driver) get their own "latest updates" inline — prep at
          risk, low stock and the ratings on their events. Owner/manager Home stays
          clean (the KPI tiles were removed on request). */}
      {(role === 'employee' || role === 'driver') && (
        <StaffUpdates onOpenEvent={onOpenEvent} />
      )}

      {/* Next event — shown only when nothing is on today (today is up top).
          Every event that day gets its own pink card (a day can have two). */}
      {next && !isToday(next) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {nextDayEvents.map((e, i) => (
            <HeroEventCard
              key={e.id}
              e={e}
              eyebrow={i === 0 ? 'NEXT EVENT' : 'SAME DAY'}
              dateText={`${new Date(e.event_date).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })} · ${timeRange12h(e.start_time, e.base_end_time)}`}
              onOpen={() => onOpenEvent(e.id)}
            />
          ))}
        </div>
      )}

      {/* Manager/owner: staffing that needs action + day-off requests, right on Home. */}
      {(role === 'owner' || role === 'manager') && <ManagerHomeAlerts onOpenEvent={onOpenEvent} />}

      {/* Upcoming — events + shop orders interleaved, sorted by date. */}
      {(() => {
        const totalUpcoming = events.filter((e) => !isToday(e)).length;
        const evItems = upcoming.map((e) => ({ shop: false, id: e.id, sortDate: String(e.event_date).slice(0, 10), e }));
        const shopItems = (data.shopOrders ?? []).map((o: any) => ({ shop: true, id: o.id, sortDate: String(o.readyBy ?? ''), o }));
        const combined = [...evItems, ...shopItems].sort((a, b) => a.sortDate.localeCompare(b.sortDate)).slice(0, 5);
        if (combined.length === 0) return null;
        return (
          <Panel className="rise-in" style={{ ['--i' as any]: 5 } as any} title={`Upcoming · ${totalUpcoming} event${totalUpcoming === 1 ? '' : 's'}`}
            action={<span onClick={() => onGoto('schedule')} className="tap" style={{ fontSize: 12, fontWeight: 800, color: C.pinkDeep, cursor: 'pointer' }}>See all ›</span>}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {combined.map((it, idx) => it.shop
                ? <ShopRow key={`s-${it.id}`} o={(it as any).o} onOpen={() => onOpenShop?.(it.id)} />
                : <EventRow key={it.id} e={(it as any).e} label={when((it as any).e)} accentIdx={idx} onOpen={() => onOpenEvent(it.id)} />)}
            </div>
          </Panel>
        );
      })()}

      {/* Achievements / points competition — always the last thing on Home. */}
      <CompetitionBoard />

      {/* What customers say about our events — the latest feedback wall. */}
      <CustomerVoices onGoto={onGoto} onOpenEvent={onOpenEvent} role={role} />

      {/* The ratings customers left on YOUR events — kept at the very end of Home. */}
      {role === 'employee' && <RatingsOnYourEvents onOpenEvent={onOpenEvent} />}
    </div>
  );
}

/**
 * A staff member's own event ratings, at the end of Home — same rich shape as
 * the owner's feedback wall: the customer's name, what the event was, and the
 * date, plus the stars, theme and any words they left.
 */
function RatingsOnYourEvents({ onOpenEvent }: { onOpenEvent: (id: string) => void }) {
  const [ratings, setRatings] = useState<any[] | null>(null);
  useEffect(() => {
    const load = () => api.alerts().then((d) => setRatings(d.recentRatings ?? [])).catch(() => setRatings([]));
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 60_000);
    return () => clearInterval(t);
  }, []);
  if (!ratings || ratings.length === 0) return null;
  return (
    <Panel title="⭐ Ratings on your events">
      {ratings.map((r: any) => {
        const evType = r.event_for ? `${r.event_for}'s ${celebrationName(r.celebration_type)}` : (r.celebration_type ? celebrationName(r.celebration_type) : (r.reference || r.event_id));
        return (
          <div key={r.id} style={{ padding: '11px 0', borderTop: `1px solid ${C.lineSoft}`, cursor: 'pointer' }} onClick={() => onOpenEvent(r.event_id)}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ color: C.pinkDeep, fontSize: 13, letterSpacing: 1 }}>{'★'.repeat(Math.max(0, Math.min(5, r.stars || 0)))}<span style={{ color: C.line }}>{'★'.repeat(Math.max(0, 5 - (r.stars || 0)))}</span></span>
              <span style={{ flex: 1 }} />
              <span style={{ fontSize: 10.5, fontWeight: 700, color: C.muted, whiteSpace: 'nowrap' }}>{fmtDate(r.event_date) || ago2(r.created_at)}</span>
            </div>
            <div style={{ fontSize: 13, fontWeight: 800, color: C.ink, marginTop: 4 }}>{evType}</div>
            {r.customer && <div style={{ fontSize: 11.5, fontWeight: 600, color: C.muted }}>by {r.customer}</div>}
            {r.theme_name && <div style={{ fontSize: 11.5, fontWeight: 700, color: C.pinkDeep, marginTop: 3 }}>🎨 {r.theme_name}</div>}
            {r.feedback && <div dir="auto" style={{ fontSize: 12, fontWeight: 600, color: C.ink, lineHeight: 1.4, marginTop: 3 }}>“{r.feedback}”</div>}
          </div>
        );
      })}
    </Panel>
  );
}

/**
 * A warm wall of the latest things customers said about our events — the last 5,
 * with a "Show more" that opens the full feedback page. Motivating for the whole
 * team; visible to everyone, no money.
 */
function CustomerVoices({ onGoto, onOpenEvent, role }: { onGoto: (v: View) => void; onOpenEvent: (id: string) => void; role?: string }) {
  const [rows, setRows] = useState<any[] | null>(null);
  // Customer names + written feedback are owner/manager only on the server
  // (/api/admin/customer-feedback 403s everyone else), so don't ask for the team.
  const canOpenReport = role === 'owner' || role === 'manager';
  useEffect(() => { if (canOpenReport) api.customerFeedback(5).then((r) => setRows(r.rows)).catch(() => setRows([])); }, [canOpenReport]);
  if (!canOpenReport || !rows || rows.length === 0) return null;
  return (
    <Panel title="💬 What customers say about our events">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {rows.map((r) => <FeedbackCard key={r.id} r={r} onOpen={() => onOpenEvent(r.event_id)} />)}
      </div>
      {canOpenReport && (
        <button
          onClick={() => onGoto('feedback')}
          style={{ marginTop: 12, width: '100%', cursor: 'pointer', border: `1px solid ${C.line}`, background: '#fff', borderRadius: 12, padding: '10px', fontSize: 12.5, fontWeight: 800, color: C.pinkDeep }}
        >
          Show more feedback →
        </button>
      )}
    </Panel>
  );
}

/** One customer feedback bubble: stars, the words, and who/which event. */
export function FeedbackCard({ r, onOpen }: { r: any; onOpen?: () => void }) {
  return (
    <div onClick={onOpen} style={{ cursor: onOpen ? 'pointer' : 'default', background: 'linear-gradient(135deg,#FFF6FB,#FFF0F7)', border: `1px solid ${C.lineSoft}`, borderRadius: 14, padding: '12px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 5 }}>
        <span style={{ color: C.pinkDeep, fontSize: 13, letterSpacing: 1 }}>{'★'.repeat(r.stars)}<span style={{ color: C.line }}>{'★'.repeat(Math.max(0, 5 - r.stars))}</span></span>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 10.5, fontWeight: 700, color: C.muted }}>{r.date}</span>
      </div>
      <div dir="auto" style={{ fontSize: 13, fontWeight: 600, color: C.ink, lineHeight: 1.5 }}>“{r.feedback}”</div>
      <div style={{ fontSize: 11, fontWeight: 700, color: C.pinkDeep, marginTop: 6 }}>
        — {r.event_for ? `${r.event_for}'s party` : r.customer}{r.customer && r.event_for ? ` · ${r.customer}` : ''}
      </div>
    </div>
  );
}

/** A shop order row in the Upcoming list — light purple, clickable. */
function ShopRow({ o, onOpen }: { o: any; onOpen: () => void }) {
  return (
    <div onClick={onOpen} className="tap" style={{ display: 'flex', alignItems: 'center', gap: 11, cursor: 'pointer', padding: '13px 15px', borderRadius: 14, background: '#fff', border: `1px solid ${C.line}`, boxShadow: C.shadow }}>
      <span style={{ width: 34, height: 34, borderRadius: 11, background: 'linear-gradient(135deg,#E7D6F7,#D6C2F0)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, flex: 'none' }}>🛍️</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#6B4E9E', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.customer}</div>
        <div style={{ fontSize: 11.5, fontWeight: 600, color: '#9578bd' }}>
          {o.itemsLabel}{o.readyBy ? ` · 📦 ${new Date(o.readyBy).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}` : ''}
        </div>
      </div>
      <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.4px', color: '#8a6cc0', background: '#F1E8FB', padding: '3px 8px', borderRadius: 20 }}>SHOP</span>
      <span style={{ color: C.muted, fontWeight: 800 }}>›</span>
    </div>
  );
}

/** The theme label for an event row — the real name, custom or catalogue. */
function themeOf(e: any): string | null {
  if (e.theme_name) return String(e.theme_name);
  if (e.custom_theme) return 'Custom theme';
  return null;
}

/** Prettify a celebration type id ("baby") into its label ("Baby Shower"). Uses
 *  the shared CELEBRATION_TYPES so the real ids (baby, gender, bride, customc, …)
 *  render correctly instead of garbled ("Sara's Customc"); a legacy/unknown id
 *  falls back to title-casing. */
export function celebrationName(type?: string): string {
  if (!type) return 'Celebration';
  const label = celebrationLabel(type);
  if (label && label !== type) return label;
  return String(type).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The headline for an event card: "Dana's Birthday" — guest of honour + type. */
export function eventTitle(e: any): string {
  const t = celebrationName(e.celebration_type);
  return e.eventFor ? `${e.eventFor}'s ${t}` : (e.customer || t);
}

/** The featured pink event card. Used for EVERY same-day event (not just the
 *  first) so two events on one day look identical, never pink-then-white. */
function HeroEventCard({ e, eyebrow, dateText, onOpen }: { e: any; eyebrow: string; dateText: string; onOpen: () => void }) {
  const theme = themeOf(e);
  const booked = e.package_name ? `📦 ${e.package_name}` : (e.ordered_services ? `🛍️ ${e.ordered_services}` : '');
  return (
    <div className="rise-in lift" style={{ background: '#fff', border: `1px solid ${C.line}`, borderRadius: 22, padding: 4, boxShadow: C.shadow, cursor: 'pointer' }} onClick={onOpen}>
      <div style={{ borderRadius: 18, background: 'linear-gradient(135deg,#FFF0F7,#FDE7F0)', padding: '16px 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: C.pink, animation: 'pulse 1.8s infinite', boxShadow: '0 0 0 4px rgba(240,108,168,.18)' }} />
          <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '.8px', color: C.pinkDeep }}>{eyebrow}</div>
        </div>
        <div style={{ ...fredoka(21), marginTop: 8 }}>{eventTitle(e)}</div>
        {e.eventFor && <div style={{ fontSize: 12, fontWeight: 600, color: '#a07d8f' }}>by {e.customer}</div>}
        <div style={{ fontSize: 12.5, fontWeight: 700, color: '#8b6c7a', marginTop: 3 }}>{dateText}{e.emirate ? ` · ${e.emirate}` : ''}</div>
        {theme && <div style={{ fontSize: 12, fontWeight: 800, color: C.pinkDeep, marginTop: 4 }}>🎨 {theme}</div>}
        {booked && <div style={{ marginTop: 6 }}><span style={{ display: 'inline-block', fontSize: 11, fontWeight: 800, color: C.pinkDeep, background: '#fff', border: `1px solid ${C.line}`, borderRadius: 20, padding: '4px 10px' }}>{booked}</span></div>}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 13 }}>
          <div style={{ flex: 1 }} />
          <Button onClick={onOpen}>Open job →</Button>
        </div>
      </div>
    </div>
  );
}

/** Date badge parts for an event row: "Sat / 03 / Oct 26". Handles to-be-set. */
function dateBadge(e: any): { wd: string; day: string; mo: string } {
  const ymd = e.event_date ? String(e.event_date).slice(0, 10) : '';
  const d = ymd ? new Date(`${ymd}T00:00:00`) : null;
  if (!d || isNaN(d.getTime())) return { wd: e.date_tbd ? 'Date' : '', day: e.date_tbd ? 'TBD' : '—', mo: '' };
  return {
    wd: d.toLocaleDateString('en-GB', { weekday: 'short' }),
    day: d.toLocaleDateString('en-GB', { day: '2-digit' }),
    mo: d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }),
  };
}

/** Upcoming booking card: the DATE (side badge) and WHAT they booked (package as
 *  the headline) read at a glance; the rest is secondary. */
function EventRow({ e, label, onOpen, accentIdx = 0 }: { e: any; label: string; onOpen: () => void; accentIdx?: number }) {
  void label; void accentIdx;
  const db = dateBadge(e);
  const theme = themeOf(e);
  // Headline = guest of honour + celebration type (e.g. "Youssef's Kids Birthday").
  const headline = eventTitle(e);
  const timeOnly = e.start_time ? to12h(e.start_time) : '';
  return (
    <div onClick={onOpen} className="tap" style={{ display: 'flex', alignItems: 'flex-start', gap: 12, cursor: 'pointer', padding: '13px 15px', borderRadius: 14, background: '#fff', border: `1px solid ${C.line}`, boxShadow: C.shadow }}>
      <div style={{ width: 54, flex: 'none', textAlign: 'center', background: C.pinkSoft, borderRadius: 11, padding: '6px 0', color: C.pinkDeep }}>
        <div style={{ fontSize: 11, fontWeight: 700 }}>{db.wd}</div>
        <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.05 }}>{db.day}</div>
        {db.mo && <div style={{ fontSize: 10.5, fontWeight: 700 }}>{db.mo}</div>}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 800, color: C.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{headline}</div>
          {/* Emirate in the pill on the right (same as the Events page). */}
          {e.emirate && (
            <span style={{ flex: 'none', whiteSpace: 'nowrap', fontSize: 11, fontWeight: 800, color: C.pinkDeep, background: C.pinkSoft, borderRadius: 20, padding: '4px 10px' }}>📍 {e.emirate}</span>
          )}
        </div>
        {theme && <div style={{ fontSize: 12, fontWeight: 700, color: C.pinkDeep, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 2 }}>🎨 {theme}</div>}
        {timeOnly && <div style={{ fontSize: 11, fontWeight: 600, color: C.muted, marginTop: 1 }}>{timeOnly}</div>}
        {/* The order (package or services) below, in a bubble — same as Events. */}
        {(e.package_name || e.ordered_services) && (
          <div style={{ marginTop: 5 }}>
            <span style={{ display: 'inline-block', maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', verticalAlign: 'top', fontSize: 11, fontWeight: 800, color: C.mintDeep, background: C.mintSoft, borderRadius: 20, padding: '4px 10px' }}>
              {e.package_name ? `📦 ${e.package_name}` : `🛍️ ${e.ordered_services}`}
            </span>
          </div>
        )}
      </div>
      <span style={{ color: C.muted, fontWeight: 800, marginTop: 2 }}>›</span>
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 12.5, fontWeight: 600, color: C.muted, padding: '10px 0' }}>{children}</div>
  );
}

/** "2026-09-14" → "14 Sep 2026". Falls back gracefully. */
const fmtDate = (d?: string | null) => {
  if (!d) return '';
  const dt = new Date(`${d}T00:00:00`);
  if (isNaN(dt.getTime())) return String(d);
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

const ago2 = (ts: string) => {
  const s = Math.max(1, Math.floor((Date.now() - new Date(ts).getTime()) / 1000));
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

/**
 * A staff member's own "latest updates", inline on Home: their preparation at
 * risk, low stock to flag, and the ratings customers left on their events.
 * Replaces the KPI tiles for employees/drivers so Home is their one screen.
 */
function StaffUpdates({ onOpenEvent }: { onOpenEvent: (id: string) => void }) {
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    const load = () => api.alerts().then(setData).catch(() => setData({ prepAtRisk: [], lowStock: [], recentRatings: [] }));
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 30_000);
    return () => clearInterval(t);
  }, []);
  if (!data) return <Spinner />;
  const prep = data.prepAtRisk ?? [];
  const low = data.lowStock ?? [];
  const rowS: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: `1px solid ${C.lineSoft}` };

  // Ratings on your events now live at the very end of Home (see RatingsOnYourEvents).
  const nothing = prep.length === 0 && low.length === 0;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <OffTodayPanel list={data.offToday ?? []} />
      {prep.length > 0 && (
      <Panel title="🧰 Your preparation at risk">
        {prep.map((e: any) => (
          <div key={e.event_id} style={{ ...rowS, cursor: 'pointer' }} onClick={() => onOpenEvent(e.event_id)}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: C.red, flex: 'none' }} />
            <span style={{ fontWeight: 700, fontSize: 12.5, minWidth: 96 }}>{new Date(e.event_date).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })}</span>
            <span style={{ fontSize: 12, fontWeight: 600, color: C.muted, flex: 1 }}>{e.customer} · {e.completed}/{e.total} done</span>
            <span style={{ fontSize: 11.5, fontWeight: 800, color: C.red }}>{e.progressPct}%</span>
          </div>
        ))}
      </Panel>
      )}

      {low.length > 0 && (
      <Panel title="🧴 Low stock — reorder soon">
        {low.map((c: any) => (
          <div key={c.id} style={rowS}>
            <span style={{ fontWeight: 700, fontSize: 12.5, flex: 1 }}>{c.name}</span>
            <span style={{ fontSize: 12, fontWeight: 700, color: c.on_hand === 0 ? C.red : '#c98a2b' }}>{c.on_hand} {c.unit} left</span>
          </div>
        ))}
      </Panel>
      )}

      {nothing && (
        <div style={{ background: C.greenSoft, color: C.green, borderRadius: 16, padding: '14px 18px', fontSize: 13, fontWeight: 700 }}>
          ☀️ Nothing needs your attention right now — you're all set! 🎉
        </div>
      )}
    </div>
  );
}

/**
 * Manager/owner Home panels: events that still need staffing, and pending
 * day-off requests they can approve or deny — surfaced right on Home so the
 * "Updates" screen isn't needed. Each panel hides itself when it's empty.
 */
/** Who's off today — shown on everyone's Home so the whole team knows. */
export function OffTodayPanel({ list }: { list: any[] }) {
  if (!list || list.length === 0) return null;
  return (
    <Panel title="🌴 Off today">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {list.map((d) => (
          <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#faf6f9', border: `1px solid ${C.line}`, borderRadius: 20, padding: '6px 12px' }}>
            <div style={{ width: 24, height: 24, borderRadius: '50%', background: d.color || C.pink, color: '#fff', fontWeight: 700, fontSize: 11, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{String(d.member_name || '?')[0]}</div>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: C.ink }}>{d.member_name}</span>
            {d.reason && <span style={{ fontSize: 10.5, fontWeight: 600, color: C.muted }}>· {d.reason}</span>}
          </div>
        ))}
      </div>
    </Panel>
  );
}

function ManagerHomeAlerts({ onOpenEvent }: { onOpenEvent: (id: string) => void }) {
  const [data, setData] = useState<any>(null);
  const [staffing, setStaffing] = useState<any[]>([]);
  // The day-off request being approved/denied — blocks a double tap.
  const [leaveBusy, setLeaveBusy] = useState<number | null>(null);
  const decide = async (id: number, status: 'approved' | 'denied') => {
    if (leaveBusy != null) return;
    setLeaveBusy(id);
    try { await api.setDayOffStatus(id, status); load(); }
    catch { /* the API error handler already shows a toast */ }
    finally { setLeaveBusy(null); }
  };
  const load = () => {
    api.alerts().then(setData).catch(() => setData(null));
    // Staffing is MANUAL by default, so an untouched event has no crew at all —
    // this endpoint lists EVERY upcoming event with nobody assigned yet (not just
    // ones with open slots), so the owner sees the full to-staff list. (#12)
    api.needsStaffing().then(setStaffing).catch(() => setStaffing([]));
  };
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 30_000); return () => clearInterval(t); }, []);
  if (!data || data.scoped) return null;
  const leave = data.pendingLeave ?? [];
  const rowS: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: `1px solid ${C.lineSoft}` };
  return (
    <>
      <OffTodayPanel list={data.offToday ?? []} />
      {staffing.length > 0 && (
        <Panel title={`🎭 Needs staffing · ${staffing.length}`}>
          {staffing.map((s: any) => {
            const noCrew = s.open === 0;
            const meta = [s.emirate, s.startTime ? to12h(s.startTime) : null].filter(Boolean).join(' · ');
            return (
              <div key={s.eventId} style={{ ...rowS, alignItems: 'flex-start', cursor: 'pointer' }} onClick={() => onOpenEvent(s.eventId)}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: noCrew ? '#c98a2b' : C.red, flex: 'none', marginTop: 4 }} />
                <span style={{ fontWeight: 700, fontSize: 12.5, minWidth: 88, flex: 'none' }}>{new Date(s.date).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: C.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.customer || celebrationName(s.celebrationType)}</div>
                  {meta && <div style={{ fontSize: 11, fontWeight: 600, color: C.muted }}>{meta}</div>}
                </div>
                <span style={{ fontSize: 11, fontWeight: 800, color: noCrew ? '#c98a2b' : C.red, flex: 'none', whiteSpace: 'nowrap' }}>
                  {noCrew ? 'No crew yet' : `${s.open} to confirm`}
                </span>
              </div>
            );
          })}
        </Panel>
      )}
      {leave.length > 0 && (
        <Panel title="🌴 Day-off requests">
          {leave.map((d: any) => (
            <div key={d.id} style={rowS}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: d.color || C.pink, flex: 'none' }} />
              <span style={{ fontWeight: 700, fontSize: 12.5, minWidth: 96 }}>{d.member_name}</span>
              <span style={{ fontSize: 12, fontWeight: 600, color: C.muted, flex: 1 }}>
                {new Date(d.start_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
                {String(d.end_date).slice(0, 10) !== String(d.start_date).slice(0, 10) && ` → ${new Date(d.end_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}`}
                {d.reason ? ` · ${d.reason}` : ''}
              </span>
              <button disabled={leaveBusy != null} onClick={() => decide(d.id, 'approved')} style={{ border: `1px solid ${C.line}`, background: '#fff', borderRadius: 8, padding: '5px 9px', fontSize: 11, fontWeight: 700, cursor: 'pointer', color: C.green, flex: 'none' }}>Approve</button>
              <button disabled={leaveBusy != null} onClick={() => decide(d.id, 'denied')} style={{ border: `1px solid ${C.line}`, background: '#fff', borderRadius: 8, padding: '5px 9px', fontSize: 11, fontWeight: 700, cursor: 'pointer', color: C.red, flex: 'none' }}>Deny</button>
            </div>
          ))}
        </Panel>
      )}
    </>
  );
}

/**
 * The month's points competition — every teammate ranked by points, with a
 * legend explaining how points are earned. Self-fetching so it can sit at the
 * bottom of Home for everyone (owner, manager, employee, driver).
 */
function CompetitionBoard() {
  const [board, setBoard] = useState<any[] | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  useEffect(() => {
    const now = new Date();
    const mth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    api.kpis(mth).then((k: any) => setBoard(k?.board ?? [])).catch(() => setBoard([]));
  }, []);
  if (!board || board.length === 0) return null;
  const ranked = [...board].sort((a: any, b: any) => b.points - a.points);
  return (
    <Panel title="🏆 Team competition">
      {/* Rankings — always shown, no collapse. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {ranked.map((s: any, i: number) => (
          <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '7px 2px' }}>
            <span style={{ fontSize: 15, width: 22, textAlign: 'center', flex: 'none', fontWeight: 800, color: C.muted }}>{i === 0 ? '🥇' : i + 1}</span>
            <div style={{ width: 30, height: 30, borderRadius: '50%', background: s.color, color: '#fff', fontWeight: 700, fontSize: 12.5, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>{s.name[0]}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>{s.name}</div>
              <div style={{ fontSize: 10.5, fontWeight: 600, color: C.muted }}>{s.eventsDone} completed{s.fiveStars > 0 ? ` · ${s.fiveStars}×5★` : ''}{s.avgRating > 0 ? ` · ${s.avgRating}★` : ''}</div>
            </div>
            <span style={{ ...fredoka(15), color: C.pinkDeep }}>{s.points}</span>
          </div>
        ))}
      </div>

      {/* How points & rewards work — a tappable breakdown, kept at the bottom. */}
      <button
        onClick={() => setShowHelp((s) => !s)}
        style={{ width: '100%', textAlign: 'left', cursor: 'pointer', border: `1px solid ${C.line}`, background: showHelp ? '#fff' : '#faf6f9', borderRadius: 10, padding: '9px 11px', marginTop: 12, display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 800, color: C.pinkDeep }}
      >
        <span>ℹ️ How points &amp; rewards work</span>
        <span style={{ flex: 1 }} />
        <span style={{ transform: showHelp ? 'rotate(180deg)' : 'none', transition: 'transform .2s', color: C.muted }}>⌄</span>
      </button>
      {showHelp && <div style={{ marginTop: 8 }}><PointsHelp /></div>}
    </Panel>
  );
}

/** A plain-language breakdown of how competition points and real rewards work. */
function PointsHelp() {
  const line: React.CSSProperties = { display: 'flex', gap: 9, alignItems: 'flex-start', fontSize: 12, fontWeight: 600, color: C.ink, lineHeight: 1.45, padding: '4px 0' };
  const emo: React.CSSProperties = { fontSize: 14, width: 18, flex: 'none', textAlign: 'center' };
  const head: React.CSSProperties = { fontSize: 11, fontWeight: 800, letterSpacing: '.4px', textTransform: 'uppercase', color: C.pinkDeep, margin: '4px 0 2px' };
  const b = (t: string) => <b style={{ color: C.pinkDeep }}>{t}</b>;
  return (
    <div style={{ background: '#faf6f9', border: `1px solid ${C.line}`, borderRadius: 12, padding: '12px 14px', marginBottom: 12 }}>
      <div style={head}>🏆 How you earn points</div>
      <div style={line}><span style={emo}>🎈</span><span>{b('20 points')} for every event you complete.</span></div>
      <div style={line}><span style={emo}>⭐</span><span>{b('+40 points')} each time a customer rates your event 5★.</span></div>
      <div style={line}><span style={emo}>💅</span><span>{b('+40 points')} for every Glam Doll you perform.</span></div>
      <div style={line}><span style={emo}>🎟️</span><span>Bring in an event with your code and earn on its value — {b('every AED 1 = 1 point')} (so an AED 4,000 event ≈ 4,000 points).</span></div>

      <div style={{ ...head, marginTop: 10 }}>🎯 Your target &amp; reward</div>
      <div style={line}><span style={emo}>🎯</span><span>Your monthly target is {b('600 points')} — reach this first.</span></div>
      <div style={line}><span style={emo}>💰</span><span>{b('After')} you hit 600, every {b('100 points')} = {b('AED 10')} — see the amount in your {b('Profile')}.</span></div>
      <div style={line}><span style={emo}>🚀</span><span>{b('Why it matters:')} the target is set from how the company needs to perform — when you reach it, Eventana is hitting its goals too.</span></div>
      <div style={line}><span style={emo}>🙌</span><span>{b('Tips are 100% yours')} — always on top.</span></div>
      <div style={line}><span style={emo}>⚠️</span><span>A {b('warning')} clears that month’s points.</span></div>
      <div style={{ fontSize: 10.5, fontWeight: 600, color: C.muted, marginTop: 8, lineHeight: 1.5 }}>
        All of this is tied to your performance, attendance and productivity.
      </div>
    </div>
  );
}
