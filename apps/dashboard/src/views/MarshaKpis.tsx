import { Fragment, useEffect, useState } from 'react';
import { api } from '../api';
import { C, fredoka, Panel } from '../ui';

/**
 * Marsha's KPIs (owner, 1 Dec 2026) — on her home and the owner's. Last 6 months + this month,
 * all on her working time (11 AM – 11 PM, day off excluded). Crew-early and designs-on-time start
 * 1 Dec 2026: not ticked in Ops on time = late, and it lowers her score.
 */
type Row = Record<string, number | string | null>;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtMin = (v: any) => (v == null ? '—' : Number(v) >= 60 ? `${Math.round(Number(v) / 6) / 10} h` : `${v} min`);
const fmtPct = (v: any) => (v == null ? '—' : `${v}%`);
const fmtNum = (v: any) => (v == null ? '—' : Number(v).toLocaleString('en-US'));

export function MarshaKpis() {
  const [d, setD] = useState<any>(null);
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);
  useEffect(() => { api.marshaKpis().then(setD).catch(() => setD(null)); }, []);
  useEffect(() => { const f = () => setNarrow(window.innerWidth < 640); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  if (!d?.months?.length) return null;
  const months: Row[] = d.months;
  const t = d.targets ?? {};
  const cur = months[months.length - 1];
  const good = (k: string, v: any, m?: Row) => {
    if (v == null) return null;
    if (k === 'reply2minPct' && m?.reply2minTarget != null) return Number(v) >= Number(m.reply2minTarget);
    if (k === 'unansweredPct') return Number(v) <= t.unansweredPct;
    if (k === 'replyAvgMin') return Number(v) <= t.replyAvgMin;
    if (k in t) return Number(v) >= t[k];
    return null;
  };
  const rows: Array<{ k: string; label: string; fmt: (v: any) => string; target?: string }> = [
    { k: 'replyAvgMin', label: '💬 Average reply time', fmt: fmtMin, target: `≤ ${t.replyAvgMin} min` },
    { k: 'reply2minPct', label: '⚡ Replied within 2 min', fmt: fmtPct, target: `≥ ${cur.reply2minTarget ?? t.reply2minPct}% now → 80% Feb` },
    { k: 'unansweredPct', label: '🔕 No reply in 1 working day', fmt: fmtPct, target: `≤ ${t.unansweredPct}%` },
    { k: 'bookingRatePct', label: '🎯 New chats that booked (30 days)', fmt: fmtPct },
    { k: 'daysToBook', label: '⏱️ Working days to book', fmt: (v) => (v == null ? '—' : String(v)) },
    { k: 'bookings', label: '🎉 Bookings', fmt: fmtNum },
    { k: 'avgBookingAed', label: '💰 Average booking (AED)', fmt: fmtNum },
    { k: 'addonPct', label: '➕ Bookings with add-ons', fmt: fmtPct },
    { k: 'bookingCompletePct', label: '📋 Booking complete 2 days before', fmt: fmtPct, target: '100%' },
    { k: 'crewEarlyPct', label: '👥 Crew set 2 days before', fmt: fmtPct, target: `${t.crewEarlyPct}%` },
    { k: 'designsOnTimePct', label: '✏️ Designs ticked on time', fmt: fmtPct, target: `≥ ${t.designsOnTimePct}%` },
  ];
  const cell = (k: string, v: any, f: (v: any) => string, m?: Row) => {
    const g = good(k, v, m);
    return <td style={{ padding: '7px 8px', textAlign: 'center', fontWeight: 800, fontSize: 12.5, whiteSpace: 'nowrap',
      color: g == null ? C.ink : g ? C.green : C.red, background: g == null ? 'transparent' : g ? C.greenSoft : C.redSoft, borderRadius: 8 }}>{f(v)}</td>;
  };
  const score = cur.score as number | null;
  return (
    <Panel title="📊 Marsha's KPIs">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10, flexWrap: 'wrap' }}>
        {score != null && (
          <div style={{ background: score >= 80 ? C.greenSoft : score >= 60 ? C.yellowSoft : C.redSoft, color: score >= 80 ? C.green : score >= 60 ? C.yellowInk : C.red,
            borderRadius: 14, padding: '8px 14px', ...fredoka(20) }}>{score}<span style={{ fontSize: 12 }}> / 100 this month</span></div>
        )}
        <div style={{ fontSize: 11.5, color: C.muted2, fontWeight: 700, lineHeight: 1.45, flex: 1, minWidth: 200 }}>
          Score: reply within 2 min 40% · no-reply 20% · booking complete 2 days before (location, theme, order, crew) 20% · designs on time 20%. Working time only: 11 AM – 11 PM, day off excluded. Her own replies only (not Sheikha), “thanks”/emoji messages ignored. Not ticked in Ops = late.
        </div>
      </div>
      {narrow ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {rows.map((r) => {
            // This month, or the latest month that has a value.
            const latest = [...months].reverse().find((m) => m[r.k] != null) ?? cur;
            const g = good(r.k, latest[r.k], latest);
            const past = months.filter((m) => m !== latest).slice(-6);
            return (
              <div key={r.k} style={{ border: `1px solid ${C.line}`, borderRadius: 14, padding: '10px 12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ fontSize: 13, fontWeight: 800, flex: 1 }}>{r.label}</div>
                  <div style={{ ...fredoka(18), color: g == null ? C.ink : g ? C.green : C.red, background: g == null ? 'transparent' : g ? C.greenSoft : C.redSoft,
                    borderRadius: 10, padding: '2px 10px' }}>{r.fmt(latest[r.k])}</div>
                </div>
                <div style={{ fontSize: 11, color: C.muted2, fontWeight: 700, marginTop: 3 }}>
                  {MON[Number(String(latest.month).slice(5, 7)) - 1]}{r.target ? ` · target ${r.target}` : ''}
                </div>
                <div style={{ display: 'flex', gap: 4, marginTop: 7, flexWrap: 'wrap' }}>
                  {past.map((m) => {
                    const pg = good(r.k, m[r.k], m);
                    return <span key={String(m.month)} style={{ fontSize: 10.5, fontWeight: 800, padding: '3px 6px', borderRadius: 7,
                      background: pg == null ? C.lineSoft : pg ? C.greenSoft : C.redSoft, color: pg == null ? C.muted2 : pg ? C.green : C.red }}>
                      {MON[Number(String(m.month).slice(5, 7)) - 1]} {r.fmt(m[r.k])}</span>;
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'separate', borderSpacing: '3px 4px', width: '100%', minWidth: 640 }}>
          <thead><tr>
            <th style={{ textAlign: 'left', fontSize: 11, color: C.muted2, padding: '4px 6px' }}>KPI</th>
            {months.map((m) => <th key={String(m.month)} style={{ fontSize: 11, color: C.muted2, padding: '4px 6px' }}>{MON[Number(String(m.month).slice(5, 7)) - 1]}</th>)}
            <th style={{ fontSize: 11, color: C.muted2, padding: '4px 6px' }}>Target</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.k}>
                <td style={{ fontSize: 12.5, fontWeight: 700, padding: '6px', whiteSpace: 'nowrap' }}>{r.label}</td>
                {months.map((m) => <Fragment key={String(m.month)}>{cell(r.k, m[r.k], r.fmt, m)}</Fragment>)}
                <td style={{ fontSize: 11.5, color: C.muted2, fontWeight: 800, textAlign: 'center', whiteSpace: 'nowrap' }}>{r.target ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
    </Panel>
  );
}
