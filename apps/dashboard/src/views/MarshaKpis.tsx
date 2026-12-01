import { useEffect, useState } from 'react';
import { api } from '../api';
import { C, fredoka, Panel } from '../ui';

/**
 * Marsha's KPIs (owner, 1 Dec 2026) — on her home and the owner's. Kept simple (owner: "simple for
 * our understanding"): each KPI shows THIS MONTH and LAST MONTH side by side, the target, and older
 * months as small chips. The score only shows once the month has enough data (no fake 100).
 */
type Row = Record<string, number | string | null>;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mName = (m: Row) => MON[Number(String(m.month).slice(5, 7)) - 1];
const fmtMin = (v: any) => (v == null ? '—' : Number(v) >= 60 ? `${Math.round(Number(v) / 6) / 10} h` : `${v} min`);
const fmtPct = (v: any) => (v == null ? '—' : `${v}%`);
const fmtNum = (v: any) => (v == null ? '—' : Number(v).toLocaleString('en-US'));

export function MarshaKpis() {
  const [d, setD] = useState<any>(null);
  const [help, setHelp] = useState(false);
  useEffect(() => { api.marshaKpis().then(setD).catch(() => setD(null)); }, []);
  if (!d?.months?.length) return null;
  const months: Row[] = d.months;
  const t = d.targets ?? {};
  const cur = months[months.length - 1];
  const prev = months[months.length - 2];
  const older = months.slice(0, -2);
  const good = (k: string, v: any, m?: Row) => {
    if (v == null) return null;
    if (k === 'reply2minPct') return Number(v) >= Number(m?.reply2minTarget ?? t.reply2minPct);
    if (k === 'unansweredPct') return Number(v) <= t.unansweredPct;
    if (k === 'replyAvgMin') return Number(v) <= t.replyAvgMin;
    if (k in t) return Number(v) >= t[k];
    return null;
  };
  // Owner, 1 Dec: plain titles + one line that says exactly what is measured.
  const rows: Array<{ k: string; label: string; desc: string; fmt: (v: any) => string; target?: string; scored?: boolean }> = [
    { k: 'reply2minPct', label: '⚡ Fast replies', desc: 'Customers you answered within 2 minutes', fmt: fmtPct, target: `${cur.reply2minTarget ?? 80}%`, scored: true },
    { k: 'unansweredPct', label: '🔕 Customers left waiting', desc: 'Customers with no reply for a full working day', fmt: fmtPct, target: `under ${t.unansweredPct}%`, scored: true },
    { k: 'bookingCompletePct', label: '📋 Party details ready', desc: 'Location, theme, order and full crew saved 2 days before the party', fmt: fmtPct, target: '100%', scored: true },
    { k: 'designsOnTimePct', label: '✏️ Designs on time', desc: 'Designed, printed and given to the team before the due date', fmt: fmtPct, target: `${t.designsOnTimePct}%`, scored: true },
    { k: 'replyAvgMin', label: '💬 Average waiting time', desc: 'How long a customer waits for your reply (working hours only)', fmt: fmtMin, target: `${t.replyAvgMin} min` },
    { k: 'crewEarlyPct', label: '👥 Crew ready', desc: 'Every crew place filled 2 days before the party', fmt: fmtPct, target: '100%' },
    { k: 'bookingRatePct', label: '🎯 Chats that became bookings', desc: 'New customers who booked within 30 days of their first message', fmt: fmtPct },
    { k: 'daysToBook', label: '⏱️ Days to book', desc: 'Working days from the first message to the booking', fmt: (v) => (v == null ? '—' : String(v)) },
    { k: 'partiesInMonth', label: '🎈 Parties this month', desc: 'Parties on the calendar for this month', fmt: fmtNum },
    { k: 'bookings', label: '🎉 New bookings', desc: 'Bookings made this month (any party date)', fmt: fmtNum },
    { k: 'avgBookingAed', label: '💰 Average booking', desc: 'Average amount per booking, in AED', fmt: fmtNum },
  ];
  // A month's score needs real data: at least 20 chats (reply KPIs) — otherwise "not enough yet".
  const scoreOf = (m: Row) => (Number(m.conversations ?? 0) >= 20 && m.score != null ? Number(m.score) : null);
  const sc = scoreOf(cur), scPrev = scoreOf(prev);
  const scColor = (s: number | null) => (s == null ? [C.lineSoft, C.muted2] : s >= 80 ? [C.greenSoft, C.green] : s >= 60 ? [C.yellowSoft, C.yellowInk] : [C.redSoft, C.red]);
  const pill = (k: string, v: any, m: Row, f: (v: any) => string, big: boolean) => {
    const g = good(k, v, m);
    return <span style={{ ...(big ? fredoka(18) : { fontSize: 13, fontWeight: 800 }), color: g == null ? C.ink : g ? C.green : C.red,
      background: g == null ? C.lineSoft : g ? C.greenSoft : C.redSoft, borderRadius: 10, padding: big ? '3px 10px' : '2px 8px', whiteSpace: 'nowrap' }}>{f(v)}</span>;
  };
  const card = (r: typeof rows[number]) => (
    <div key={r.k} style={{ border: `1px solid ${C.line}`, borderRadius: 14, padding: '10px 12px' }}>
      <div style={{ fontSize: 14, fontWeight: 800 }}>{r.label}</div>
      <div style={{ fontSize: 11.5, fontWeight: 600, color: C.inkSoft, marginTop: 2 }}>{r.desc}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 7, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 11, color: C.muted2, fontWeight: 800 }}>{mName(cur)} so far</span>{cur[r.k] == null ? <span style={{ fontSize: 12, fontWeight: 800, color: C.muted2, background: C.lineSoft, borderRadius: 10, padding: '3px 10px' }}>{['reply2minPct', 'unansweredPct', 'replyAvgMin', 'bookingRatePct', 'daysToBook'].includes(r.k) ? 'no chats yet' : r.k === 'avgBookingAed' ? 'no bookings yet' : 'not yet'}</span> : pill(r.k, cur[r.k], cur, r.fmt, true)}
        <span style={{ fontSize: 11, color: C.muted2, fontWeight: 800, marginLeft: 6 }}>{mName(prev)}</span>{pill(r.k, prev[r.k], prev, r.fmt, false)}
        {r.target && <span style={{ fontSize: 11, color: C.muted2, fontWeight: 800, marginLeft: 'auto' }}>🎯 {r.target}</span>}
      </div>
      {older.some((m) => m[r.k] != null) && (
        <div style={{ display: 'flex', gap: 4, marginTop: 7, flexWrap: 'wrap' }}>
          {older.map((m) => { const g = good(r.k, m[r.k], m);
            return <span key={String(m.month)} style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 6px', borderRadius: 7,
              background: g == null ? C.lineSoft : g ? C.greenSoft : C.redSoft, color: g == null ? C.muted2 : g ? C.green : C.red }}>{mName(m)} {r.fmt(m[r.k])}</span>; })}
        </div>
      )}
    </div>
  );
  return (
    <Panel title="📊 Marsha's KPIs">
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        {[[cur, sc], [prev, scPrev]].map(([m, s]: any, i) => {
          const [bg, fg] = scColor(s);
          return <div key={i} style={{ background: bg, color: fg, borderRadius: 14, padding: '8px 14px' }}>
            <div style={{ fontSize: 11, fontWeight: 800, opacity: 0.85 }}>{i === 0 ? `${mName(m)} score (so far)` : `${mName(m)} score`}</div>
            <div style={fredoka(i === 0 ? 22 : 18)}>{s == null ? 'Not enough data yet' : `${s} / 100`}</div>
          </div>;
        })}
      </div>
      {d.updatedAt && <div style={{ fontSize: 11, color: C.muted2, fontWeight: 700, margin: '0 2px 8px' }}>🔄 Updated {new Date(d.updatedAt).toLocaleString('en-US', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · refreshes every 15 min</div>}
      <div style={{ fontSize: 12, fontWeight: 800, color: C.muted2, margin: '4px 2px 6px' }}>⭐ These 4 make your score (out of 100)</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{rows.filter((r) => r.scored).map(card)}</div>
      <div style={{ fontSize: 12, fontWeight: 800, color: C.muted2, margin: '14px 2px 6px' }}>📈 Good to know (not in the score)</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{rows.filter((r) => !r.scored).map(card)}</div>
      <button onClick={() => setHelp(!help)} style={{ marginTop: 10, border: 0, background: 'transparent', color: C.pinkDeep, fontWeight: 800, fontSize: 12, cursor: 'pointer', padding: 0 }}>
        {help ? 'Hide' : 'ℹ️ How is it counted?'}
      </button>
      {help && (
        <div style={{ fontSize: 12, color: C.inkSoft, fontWeight: 600, lineHeight: 1.6, marginTop: 6 }}>
          • Only her working time: 11 AM – 11 PM, not her day off.<br />
          • Only her own replies (not Sheikha). "Thanks" / emoji messages are not counted.<br />
          • Score: replies in 2 min 40% · no reply 20% · booking complete 20% · designs 20%.<br />
          • A design counts when designed, printed and handed to the team, all ticked in Ops before the due date.
        </div>
      )}
    </Panel>
  );
}
