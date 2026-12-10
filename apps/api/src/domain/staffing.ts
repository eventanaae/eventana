import { pool, withTransaction } from '../db/pool.js';
import { loadConfig } from './settings.js';
import { titleCaseName } from './maintenance.js';

/**
 * Smart Automatic Staff Assignment — Phase 1: the requirements engine.
 *
 * Turns an order (package + services) into a list of ROLE requirements, per the
 * owner's mandatory staffing rules. Internal-staff matching, conflicts, leader
 * and part-time flow are later phases; this file computes WHAT is needed.
 * The rules live in the eventana-staff-assignment memory.
 */

export type Skill =
  | 'balloon_artist' | 'clown' | 'face_painting' | 'helper'
  | 'balloon_twisting' | 'acrobat_clown' | 'design' | 'staff' | 'driver'
  // Glam Dolls — external dancers who hype the party; one per doll booked,
  // always a typed part-timer (never auto-assigned internally).
  | 'performer'
  // A part-time (external) driver other than Shan — always filled by a typed
  // name, never auto-assigned internally.
  | 'pt_driver'
  // A costumed character mascot. Manual-only (not derived from any package);
  // the owner adds it to an event and picks an employee or types a part-timer.
  | 'mascot'
  // A bride's corner attendant (bridal-corner setup/host). Manual-only, same as
  // mascot — the owner adds it and picks an employee or types a part-timer.
  | 'brides_corner';

export interface RoleReq {
  role: Skill;
  count: number;
  reason: string;
  source: string;               // service/package that created it
  partTimeOnly?: boolean;        // e.g. acrobat clown
  noPartTime?: boolean;          // e.g. customized hat prep
  needsDesign?: boolean;         // routed to Marsha first
  optional?: boolean;            // e.g. an extra backdrop helper
}

// Internal staff → their skills (see the staffing memo). Marsha is design +
// remote leader only, never an on-site performer/helper.
export const STAFF_SKILLS: Record<string, Skill[]> = {
  Jane: ['balloon_artist', 'clown', 'face_painting', 'helper', 'balloon_twisting'],
  Dindo: ['balloon_artist'],
  Gloria: ['clown', 'helper'],
  // Owner, 1 Dec 2026: Diana runs the shop now. She keeps her login and access, but is never put on a party crew.
  Diana: [],
  Marsha: ['design'],
  // Shan (the salaried own-van driver) left Eventana — last day 2 Oct 2026, and
  // the owner deactivated his account. Driving is now freelance, assigned
  // per-event (a typed part-timer in the drivers roster), so there's no salaried
  // driver to seed. Removed so the boot seed never re-creates/re-activates him.
};
// Who can lead an event on-site (Marsha leads remotely as a fallback).
export const ONSITE_LEADERS = ['Jane', 'Dindo'];
// Event-leader priority (owner's order): the leader is the highest person in
// this list who is actually assigned to the event. Marsha leads remotely;
// everyone above her is on-site. (Shan, the driver, was #1 but left 2 Oct 2026,
// so Jane is now the top on-site leader.)
// Audit 11 Dec: Diana is shop only (owner, 1 Dec), so she is never picked as leader.
export const LEADER_PRIORITY = ['Jane', 'Dindo', 'Gloria', 'Marsha'];
const firstNameLc = (n: string | null | undefined) => (n ?? '').trim().split(/\s+/)[0].toLowerCase();

/**
 * Staffing mode (owner-controlled, settings key 'staffing_mode'):
 *   • 'manual'  — the planner works out WHAT each event needs (the role slots) but
 *     leaves every slot OPEN for the owner/Marsha to fill by hand, choosing an
 *     employee or a part-timer per slot. This is the owner's default (2026-10-05):
 *     "شيل سالفة السستم يختار موظفين — انا او مارشا نختار".
 *   • 'auto'    — the original smart engine auto-picks internal staff by skill,
 *     fairness and conflicts; the owner can still override any slot.
 * Falls back to 'manual' if the setting is missing or the DB is unreachable.
 */
export async function getStaffingMode(): Promise<'auto' | 'manual'> {
  try {
    const r = await pool.query<{ value: any }>(`SELECT value FROM settings WHERE key = 'staffing_mode'`);
    const raw = String(r.rows[0]?.value ?? '').replace(/"/g, '').toLowerCase();
    return raw === 'auto' ? 'auto' : 'manual';
  } catch {
    return 'manual';
  }
}

export async function setStaffingMode(mode: 'auto' | 'manual', updatedBy: string): Promise<'auto' | 'manual'> {
  const value = mode === 'auto' ? 'auto' : 'manual';
  await pool.query(
    `INSERT INTO settings (key, value, updated_by) VALUES ('staffing_mode', $1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [JSON.stringify(value), updatedBy],
  );
  return value;
}

/**
 * Seed the internal crew's skills. Idempotent; safe to run on every boot.
 *
 * Never creates (or re-activates) a team member: a member the owner deleted or
 * disabled in the dashboard must stay gone. Skills are only written for members
 * that already exist and are active.
 */
export async function seedStaffSkills(): Promise<void> {
  for (const [name, skills] of Object.entries(STAFF_SKILLS)) {
    const found = await pool.query<{ id: string }>(
      `SELECT id FROM team_members WHERE lower(name) = lower($1) AND active LIMIT 1`,
      [name],
    );
    const id = found.rows[0]?.id;
    if (!id) continue;
    for (const skill of skills) {
      await pool.query(
        `INSERT INTO staff_skills (member_id, skill) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
        [id, skill],
      );
    }
    // Prune any skill that's no longer in the definition (e.g. Dindo is not a
    // clown), so a corrected roster takes effect on the next boot.
    await pool.query(`DELETE FROM staff_skills WHERE member_id = $1 AND skill <> ALL($2::text[])`, [id, skills]);
  }
}

// Package → its performer crew (roles, not necessarily distinct people).
const PACKAGE_CREW: Record<string, Array<{ role: Skill; count: number }>> = {
  gold: [{ role: 'balloon_artist', count: 1 }, { role: 'clown', count: 3 }, { role: 'face_painting', count: 1 }],
  silver: [{ role: 'balloon_artist', count: 1 }, { role: 'clown', count: 2 }, { role: 'face_painting', count: 1 }],
  bronze: [{ role: 'balloon_artist', count: 1 }, { role: 'clown', count: 2 }],
  summer: [{ role: 'balloon_artist', count: 1 }, { role: 'clown', count: 2 }],
};
function packageKey(name?: string | null): keyof typeof PACKAGE_CREW | null {
  const n = (name ?? '').toLowerCase();
  if (/gold/.test(n)) return 'gold';
  if (/silver/.test(n)) return 'silver';
  if (/bronze/.test(n)) return 'bronze';
  if (/summer/.test(n)) return 'summer';
  return null;
}

export interface ServiceInput {
  serviceId: string;
  name: string;
  categoryId?: string | null;
  isInflatable?: boolean;
  isFoodStation?: boolean;
  quantity?: number;
  fromPackage?: boolean;   // true for a package's own expanded item
}

/** Operational + entertainment staff a single booked service needs. */
function serviceReqs(s: ServiceInput): RoleReq[] {
  const qty = Math.max(1, Number(s.quantity) || 1);
  const id = s.serviceId;
  const cat = s.categoryId;
  const out: RoleReq[] = [];
  const push = (role: Skill, count: number, reason: string, extra: Partial<RoleReq> = {}) =>
    out.push({ role, count, reason, source: s.name, ...extra });

  // Entertainment — by specific service.
  if (id === 'facepaint' || /face\s*paint/i.test(s.name)) push('face_painting', 1, 'Face Painting service');
  else if (id === 'clown' || /acrobat/i.test(s.name)) push('acrobat_clown', 1, 'Acrobat Clown (part-time only)', { partTimeOnly: true });
  else if (id === 'twisting' || /twist/i.test(s.name)) push('balloon_twisting', 1, 'Balloon Twisting service');
  else if (id === 'mascot' || /mascot/i.test(s.name)) push('helper', 1, 'Mascot character needs a helper');
  else if (id === 'glamdolls' || /glam/i.test(s.name)) push('performer', qty, `${qty} Glam Doll(s) — 1 performer each`, { partTimeOnly: true });
  // Host / MC service — one entertainer (clown) runs the party.
  else if (id === 'host' || /\bhost\b|master of ceremon|\bmc\b/i.test(s.name)) push('clown', 1, 'Host service — entertainer');
  // Gender-reveal Boy & Girl characters — two performers for the 2-hour reveal.
  else if (id === 'boygirl-characters' || /boy\s*&?\s*girl|gender\s*(?:reveal\s*)?characters?|reveal\s*characters?/i.test(s.name)) push('performer', 2, 'Boy & Girl reveal performers (2)', { partTimeOnly: true });
  // Food stations — one helper each, running concurrently.
  else if (s.isFoodStation || cat === 'food') push('helper', qty, `${qty} food station(s) — 1 helper each`);
  // Inflatables — two staff each.
  else if (s.isInflatable || cat === 'inflatables') push('staff', 2 * qty, `${qty} inflatable(s) — 2 staff each`);
  // Machines — 1 staff, Foam = 2.
  else if (cat === 'machines') {
    const isFoam = id === 'foam' || /foam/i.test(s.name);
    push('staff', (isFoam ? 2 : 1) * qty, isFoam ? 'Foam Machine — 2 staff' : 'Machine — 1 staff');
  }
  // Games — 1 staff each.
  else if (cat === 'games') push('staff', qty, `${qty} game(s) — 1 staff each`);
  // Backdrop / main stand — a balloon artist (+ one optional helper). Matched by
  // category OR name, so converted/imported bookings ("Medium Main Backdrop")
  // that carry no category are still staffed.
  else if (cat === 'backdrop' || /back\s*drop|main\s*stand/i.test(s.name)) {
    push('balloon_artist', 1, 'Main backdrop & decoration');
    push('helper', 1, 'Backdrop helper (optional)', { optional: true });
  }
  // Activity sessions — 1 helper each.
  else if (cat === 'activities') push('helper', qty, `${qty} activity session(s) — 1 helper each`);
  // Giveaways / extras — design goes to Marsha; the Customized Hat also needs
  // internal prep (never part-time).
  else if (cat === 'giveaways' || cat === 'extras') {
    push('design', 1, 'Design & print (Marsha)', { needsDesign: true });
    if (id === 'hat' || /hat/i.test(s.name)) push('helper', 1, 'Customized hat preparation (no part-time)', { noPartTime: true });
  }
  return out;
}

/** Compute the full role requirement list for an order. */
export function computeRequirements(input: { packageName?: string | null; services: ServiceInput[]; customTheme?: boolean }): RoleReq[] {
  const reqs: RoleReq[] = [];
  const pk = packageKey(input.packageName);
  // NOTE: a custom theme is pure back-office DESIGN — it's handled by the prep
  // system (the Cricut / New-Backdrop design tasks assigned to Marsha), NOT by a
  // day-of crew slot. We deliberately do NOT add a 'design' crew requirement for
  // it, so the remote designer never shows up in "Team for this event" just for a
  // custom theme (owner's rule). The designer is only added to the crew when the
  // order has SHOP items to buy/print — that comes from the giveaways/extras
  // 'design' requirement in requirementsFromService.
  if (pk) {
    for (const c of PACKAGE_CREW[pk]) {
      reqs.push({ role: c.role, count: c.count, reason: `${input.packageName} package crew`, source: input.packageName ?? 'Package' });
    }
  }
  for (const s of input.services) {
    // A package's own entertainment items are already covered by the package
    // crew above — don't double-count them. Operational items still need staff.
    if (s.fromPackage && (s.categoryId === 'entertainment')) continue;
    reqs.push(...serviceReqs(s));
  }
  // Delivery & collection — any event with physical equipment/setup (a package,
  // backdrop, inflatable, machine, food station, games or giveaways) needs a
  // driver to transport and collect the gear. Shan handles this.
  const EQUIP_CATS = new Set(['backdrop', 'inflatables', 'machines', 'food', 'games', 'giveaways', 'extras', 'activities']);
  // Equipment detectable by NAME too, so a converted/imported booking with no
  // category (e.g. "Medium Main Backdrop") still triggers a delivery driver.
  const isEquipByName = (nm: string) => /back\s*drop|main\s*stand|inflatable|bounce|castle|slide|machine|foam|food\s*station|game|tent|stage|d[eé]cor/i.test(nm);
  const needsDriver = !!pk || input.services.some(
    (s) => s.isInflatable || s.isFoodStation || (s.categoryId ? EQUIP_CATS.has(s.categoryId) : false) || isEquipByName(s.name),
  );
  if (needsDriver) {
    reqs.push({ role: 'driver', count: 1, reason: 'Equipment delivery & collection', source: 'Logistics' });
  }
  return reqs;
}

// ── Phase 2: the assignment engine ──────────────────────────────────────────

interface StaffRow { id: string; name: string; skills: Set<Skill>; workload: number; }

export interface AssignedSlot {
  role: Skill; slot: number; reason: string; source: string;
  status: 'assigned' | 'part_time_required' | 'to_confirm';
  assignee?: { id: string; name: string } | null;
  partTimeName?: string | null;
  noPartTime?: boolean; needsDesign?: boolean;
}

export interface StaffingPlan {
  eventId: string;
  assigned: AssignedSlot[];
  leader: { id: string; name: string; remote: boolean } | null;
  shortages: number;
  staffingIncomplete: boolean;
}

/**
 * Assign internal staff to an event per the mandatory rules, and flag any slot
 * that needs a part-timer. Internal-first, conflict-checked (no double booking
 * across events on the same date), multi-role aware (Jane may be
 * balloon-artist + clown, never face-painter + clown), fairness by workload.
 * Rebuilds the event's plan each run. Idempotent.
 */
export async function assignStaffForEvent(eventId: string): Promise<StaffingPlan | null> {
  const evRes = await pool.query(
    `SELECT e.id, to_char(e.event_date,'YYYY-MM-DD') AS date, e.start_time, e.base_end_time,
            e.custom_theme, o.cart, p.name AS package_name
       FROM events e JOIN orders o ON o.id = e.order_id
       LEFT JOIN packages p ON p.id = e.package_id
      WHERE e.id = $1`,
    [eventId],
  );
  const ev = evRes.rows[0];
  if (!ev) return null;

  // Owner's choice: in 'manual' mode we still compute the role requirements (so
  // the event shows exactly which slots it needs), but we DON'T auto-pick any
  // internal staff — every fillable slot is left open for the owner/Marsha to
  // assign an employee OR a part-timer by hand. See getStaffingMode.
  const staffingMode = await getStaffingMode();

  const cfg = await loadConfig();
  const isPkgLabel = (s: string) => /\b(gold|golden|silver|bronze|summer)\b/i.test(s) && /package|birthday|splash|silver|bronze|gold/i.test(s);
  // Prefer the structured cart; fall back to the booked line items (event_services)
  // so converted/imported bookings are staffed from what was actually sold.
  const cart = (ev.cart ?? {}) as { services?: Array<{ serviceId: string; quantity: number }> };
  let packageName: string | null = ev.package_name ?? null;
  const services: ServiceInput[] = [];
  if (Array.isArray(cart.services) && cart.services.length) {
    for (const s of cart.services) {
      const svc = cfg.services.get(s.serviceId);
      services.push({ serviceId: s.serviceId, name: svc?.name ?? s.serviceId, categoryId: (svc as any)?.categoryId, isInflatable: (svc as any)?.isInflatable, isFoodStation: (svc as any)?.isFoodStation, quantity: s.quantity, fromPackage: false });
    }
  } else {
    const es = await pool.query(`SELECT label, service_id, quantity FROM event_services WHERE event_id = $1`, [eventId]);
    for (const row of es.rows) {
      const label = String(row.label ?? '');
      if (!packageName && isPkgLabel(label)) { packageName = label; continue; }
      const svc = row.service_id ? cfg.services.get(row.service_id) : null;
      services.push({ serviceId: row.service_id ?? '', name: svc?.name ?? label, categoryId: (svc as any)?.categoryId, isInflatable: (svc as any)?.isInflatable, isFoodStation: (svc as any)?.isFoodStation, quantity: Number(row.quantity) || 1, fromPackage: false });
    }
  }
  // In MANUAL mode the owner adds every role herself (owner: "شيل بيك كرو — انا
  // بروحي بضيف واحد واحد"), so we DON'T auto-derive role requirements from the
  // package/services — the event starts with no crew slots and only the roles she
  // adds manually appear. Auto mode still derives them.
  let reqs = staffingMode === 'manual' ? [] : computeRequirements({ packageName, services, customTheme: !!ev.custom_theme });
  // Manual requirements the owner/manager added for this event (e.g. a custom
  // offer the engine can't read) are layered on top of whatever we derived.
  const manual = await pool.query<{ role: string; count: number }>(
    `SELECT role, count FROM event_manual_staff WHERE event_id = $1`,
    [eventId],
  );
  for (const m of manual.rows) {
    const role = m.role as Skill;
    // A part-time driver (and the acrobat clown) is never staffed internally —
    // it's emitted as a part-time slot for the team to fill with a typed name.
    const partTimeOnly = role === 'pt_driver' || role === 'acrobat_clown' || role === 'performer';
    reqs.push({
      role,
      count: Number(m.count) || 1,
      reason: partTimeOnly ? 'Part-time driver (external)' : 'Added by the team',
      source: 'Manual',
      ...(partTimeOnly ? { partTimeOnly: true } : {}),
    });
  }

  // Roles the owner chose to suppress for this event (e.g. an optional Helper the
  // engine added but this party doesn't need). Applied AFTER the manual layer so
  // it reduces auto + manual alike. Each removed {role, n} knocks `n` off the
  // matching req entries (there can be several for one role), dropping any that
  // hit zero. Restorable — clearing the row brings the slot straight back.
  const removed = await pool.query<{ role: string; n: number }>(
    `SELECT role, n FROM event_removed_staff WHERE event_id = $1`,
    [eventId],
  );
  for (const rm of removed.rows) {
    let n = Number(rm.n) || 0;
    // Subtract OPTIONAL slots before required ones: order this role's matching
    // reqs so those whose reason reads "…(optional)…" come first, so a one-tap
    // remove drops the optional backdrop helper rather than a required slot.
    const matching = reqs
      .filter((r) => r.role === rm.role)
      .sort((a, b) => (/optional/i.test(a.reason) ? 0 : 1) - (/optional/i.test(b.reason) ? 0 : 1));
    for (const r of matching) {
      if (n <= 0) break;
      const take = Math.min(r.count, n);
      r.count -= take;
      n -= take;
    }
  }
  reqs = reqs.filter((r) => r.count > 0);

  // Internal staff + skills + current workload.
  const staffRows = await pool.query(
    `SELECT tm.id, tm.name, array_agg(ss.skill) AS skills
       FROM team_members tm JOIN staff_skills ss ON ss.member_id = tm.id
      WHERE tm.active GROUP BY tm.id, tm.name`,
  );
  // Fairness workload = how many OTHER live events each person crews. Exclude the
  // duplicate leader row (a leader is stored as a 2nd event_staff row, else every
  // led party counts twice) and cancelled events (they tie up no one).
  const wl = await pool.query(
    `SELECT es.assignee_id, count(*)::int c
       FROM event_staff es JOIN events e ON e.id = es.event_id
      WHERE es.assignee_id IS NOT NULL AND es.event_id <> $1
        AND es.is_leader IS NOT TRUE AND e.phase <> 'Cancelled'
      GROUP BY es.assignee_id`,
    [eventId],
  );
  const wlMap = new Map<string, number>(wl.rows.map((r: any) => [r.assignee_id, r.c]));
  // Staff already booked on another event whose time window OVERLAPS this one on
  // the same date → unavailable (a person can't be in two places at once). Two
  // same-day events at NON-overlapping times are fine, so the same person can
  // work both. Times are "HH:MM" text, comparable lexicographically same-day.
  const conf = await pool.query(
    `SELECT DISTINCT es.assignee_id FROM event_staff es JOIN events e2 ON e2.id = es.event_id
      WHERE es.assignee_id IS NOT NULL AND es.event_id <> $1
        AND to_char(e2.event_date,'YYYY-MM-DD') = $2
        AND e2.phase <> 'Cancelled' AND NOT COALESCE(e2.date_tbd, false)
        AND $3 < COALESCE(e2.base_end_time,'23:59') AND COALESCE($4::text,'23:59') > e2.start_time`,
    [eventId, ev.date, ev.start_time, ev.base_end_time],
  );
  // Two DIFFERENT kinds of unavailability, kept apart on purpose:
  //  • timeBusy = booked on ANOTHER event at an overlapping time. A driver runs
  //    several deliveries a day, so this alone must NOT block a driver.
  //  • unavailable = approved leave OR weekly day off — a hard no for EVERYONE,
  //    drivers included (you can't drive on your day off / while on leave).
  const timeBusy = new Set<string>(conf.rows.map((r: any) => r.assignee_id));
  const unavailable = new Set<string>();
  // Staff on an approved day off / annual leave covering the event date
  // (approved leave drops a staff_days_off row — see leave.ts).
  const offRows = await pool.query(
    `SELECT DISTINCT member_id FROM staff_days_off
      WHERE status = 'approved' AND start_date <= $1 AND end_date >= $1`,
    [ev.date],
  );
  for (const r of offRows.rows as any[]) unavailable.add(r.member_id);
  // Members whose recurring WEEKLY day off falls on the event's weekday are off.
  // A date-TBD booking has no date — skip this (a NaN weekday would be sent to
  // Postgres as "NaN" and error on the integer column).
  const evWeekday = /^\d{4}-\d{2}-\d{2}$/.test(String(ev.date ?? ''))
    ? new Date(`${ev.date}T00:00:00Z`).getUTCDay() // 0=Sun … 6=Sat
    : null;
  if (evWeekday !== null) {
    const weeklyOff = await pool.query(
      `SELECT id FROM team_members WHERE active AND weekly_day_off = $1`,
      [evWeekday],
    );
    for (const r of weeklyOff.rows as any[]) unavailable.add(r.id);
  }

  const staff: StaffRow[] = staffRows.rows.map((r: any) => ({ id: r.id, name: r.name, skills: new Set(r.skills), workload: wlMap.get(r.id) ?? 0 }));
  const rolesByStaff = new Map<string, Set<Skill>>();

  const canTake = (st: StaffRow, role: Skill): boolean => {
    if (role === 'acrobat_clown' || role === 'performer') return false;      // part-time only
    if (role === 'design') return st.skills.has('design');
    if (st.name === 'Marsha') return false;          // remote only, no on-site work
    const held = rolesByStaff.get(st.id);
    const heldSize = held?.size ?? 0;
    // Generic on-site body — anyone with a real on-site skill (not the driver,
    // whose job is transport), and no concurrent doubling.
    if (role === 'staff') return heldSize === 0 && [...st.skills].some((s) => s !== 'driver');
    if (role === 'driver') return st.skills.has('driver');
    if (!st.skills.has(role)) return false;
    // One person = one role per event: a single person can't cover two on-site
    // roles at the same party (e.g. Balloon Artist AND Clown) — they'd need to be
    // in two places at once. A party needing 1 Balloon + 2 Clowns is 3 people.
    // (Working two DIFFERENT events on the same day at non-overlapping times is
    // still fine — that's handled by the time-overlap `busy` check above.)
    if (heldSize > 0) return false;
    return true;
  };

  // Expand requirements into individual slots and fill the SCARCEST skills
  // first. Face painting (only Jane) and balloon twisting (only Jane) must be
  // assigned before balloon artist (Jane OR Dindo) — otherwise Jane gets taken
  // for balloons and the only face painter falls to part-time. Supply = how
  // many internal on-site staff hold the skill; fewer → filled earlier.
  const slots: Array<RoleReq & { slot: number }> = [];
  for (const req of reqs) for (let i = 0; i < req.count; i++) slots.push({ ...req, slot: i + 1 });
  const onsite = staff.filter((st) => st.name !== 'Marsha');
  const supplyOf = (role: Skill): number => {
    if (role === 'acrobat_clown' || role === 'performer') return 0; // part-time only
    if (role === 'design') return staff.filter((st) => st.skills.has('design')).length;
    if (role === 'staff') return onsite.filter((st) => [...st.skills].some((s) => s !== 'driver')).length;
    return onsite.filter((st) => st.skills.has(role)).length;
  };
  const tie: Skill[] = ['face_painting', 'balloon_twisting', 'balloon_artist', 'clown', 'helper', 'staff', 'driver', 'acrobat_clown', 'performer', 'design'];
  slots.sort((a, b) => (supplyOf(a.role) - supplyOf(b.role)) || (tie.indexOf(a.role) - tie.indexOf(b.role)));

  const assigned: AssignedSlot[] = [];
  for (const s of slots) {
    if (s.partTimeOnly) { assigned.push({ role: s.role, slot: s.slot, reason: s.reason, source: s.source, status: 'part_time_required' }); continue; }
    // MANUAL mode: leave the slot open (no auto-assignee) so the owner/Marsha
    // picks an employee or a part-timer themselves. 'to_confirm' = "needs you to
    // choose"; the dashboard shows both the employee picker and the type-a-
    // part-timer box for this status.
    if (staffingMode === 'manual') {
      assigned.push({ role: s.role, slot: s.slot, reason: s.reason, source: s.source, status: 'to_confirm', needsDesign: s.needsDesign });
      continue;
    }
    const cands = staff
      // The driver runs multiple deliveries a day, so same-date booking doesn't
      // make him unavailable; every other role is exclusive per date. A skilled
      // person MAY cover two roles on one event (e.g. Jane as balloon artist AND
      // clown) — that's allowed; fairness just prefers spreading the work, so
      // someone already holding a role sinks down the list but isn't excluded.
      .filter((st) => (s.role === 'driver' || !timeBusy.has(st.id)) && !unavailable.has(st.id) && canTake(st, s.role))
      .sort((a, b) => (a.workload + (rolesByStaff.get(a.id)?.size ?? 0)) - (b.workload + (rolesByStaff.get(b.id)?.size ?? 0)));
    const pick = cands[0];
    if (pick) {
      const held = rolesByStaff.get(pick.id) ?? new Set<Skill>();
      held.add(s.role); rolesByStaff.set(pick.id, held);
      assigned.push({ role: s.role, slot: s.slot, reason: s.reason, source: s.source, status: 'assigned', assignee: { id: pick.id, name: pick.name }, needsDesign: s.needsDesign });
    } else {
      assigned.push({ role: s.role, slot: s.slot, reason: s.reason, source: s.source, status: s.noPartTime ? 'to_confirm' : 'part_time_required', noPartTime: s.noPartTime, needsDesign: s.needsDesign });
    }
  }

  // Event leader — prefer a designated leader (Jane/Dindo) who's actually
  // working the event; otherwise the first assigned internal crew member on site
  // (a real person present leads, never a remote coordinator when there IS crew).
  // Marsha leads remotely ONLY when the whole event is external part-timers.
  // Event leader — strict priority among the people actually assigned:
  // Shan › Jane › Dindo › Diana › Gloria › Marsha. Marsha leads remotely; the
  // rest are on-site. If none of them are on the crew (all external part-timers),
  // Marsha coordinates remotely.
  let leader: StaffingPlan['leader'] = null;
  for (const name of LEADER_PRIORITY) {
    const a = assigned.find((x) => x.status === 'assigned' && x.assignee && firstNameLc(x.assignee.name) === name.toLowerCase());
    if (a?.assignee) { leader = { id: a.assignee.id, name: a.assignee.name, remote: name === 'Marsha' }; break; }
  }
  if (!leader) {
    // Only invent a REMOTE coordinator (Marsha) when the event genuinely HAS crew
    // but none of them is an on-site leader — the "all external part-timers" case
    // the comment above describes. An EMPTY roster must get NO leader: in manual
    // mode a brand-new booking has no assigned slots (reqs=[]), and auto-inserting
    // Marsha here would mirror her into event_team as phantom crew on every new
    // party — shown to the customer, paid the whole-team tip, credited in the
    // points KPI, and defeating the REAL_ROSTER guard (she'd be a non-null
    // assignee on every event). Unfilled 'to_confirm' slots aren't real crew yet,
    // so they don't count — the owner/Marsha assign by hand and the leader then
    // emerges from a real assignee.
    const hasRealCrew = assigned.some((a) => a.status === 'assigned' || a.status === 'part_time_required');
    if (hasRealCrew) {
      const marsha = staff.find((x) => x.name === 'Marsha');
      if (marsha) leader = { id: marsha.id, name: 'Marsha', remote: true };
    }
  }

  // Persist the plan ATOMICALLY. An advisory lock keyed by the event serialises
  // concurrent rebuilds (this runs fire-and-forget from the webhook AND from an
  // admin "reassign" — without the lock two interleaved DELETE/INSERT runs could
  // duplicate the whole crew, as event_staff has no uniqueness guard). We also
  // PRESERVE manager-confirmed part-timers across the rebuild: the planner re-emits
  // an empty 'part_time_required' slot, so a re-run on an add-on would otherwise
  // wipe a confirmed "Ahmed" and re-raise the resolved staffing alert.
  // In MANUAL mode the planner emits every slot as an empty 'to_confirm', so a
  // rebuild (e.g. the owner tapping "Add a role" to add a Mascot) would WIPE the
  // employees the owner already picked for the other slots and force re-selecting
  // them. Preserve those manager-assigned EMPLOYEES too (not just confirmed
  // part-timers) and re-apply them onto their matching (role, slot). Only in
  // manual mode: in auto mode the engine deliberately (re)assigns internal crew,
  // so pinning the old picks would fight the re-balance.
  const preserveEmployees = staffingMode === 'manual';
  let preserved: Array<{ role: string; slot: number; part_time_name: string }> = [];
  let preservedEmp: Array<{ role: string; slot: number; assignee_id: string }> = [];
  await withTransaction(async (db) => {
    await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [eventId]);
    preserved = (await db.query<{ role: string; slot: number; part_time_name: string }>(
      `SELECT role, slot, part_time_name FROM event_staff
        WHERE event_id = $1 AND status = 'confirmed' AND part_time_name IS NOT NULL AND is_leader = false`,
      [eventId],
    )).rows;
    if (preserveEmployees) {
      preservedEmp = (await db.query<{ role: string; slot: number; assignee_id: string }>(
        `SELECT role, slot, assignee_id FROM event_staff
          WHERE event_id = $1 AND status = 'assigned' AND assignee_id IS NOT NULL AND is_leader = false`,
        [eventId],
      )).rows;
    }
    await db.query(`DELETE FROM event_staff WHERE event_id = $1`, [eventId]);
    for (const a of assigned) {
      await db.query(
        `INSERT INTO event_staff (event_id, role, slot, assignee_id, is_leader, status, reason, source, needs_design)
         VALUES ($1,$2,$3,$4,false,$5,$6,$7,$8)`,
        [eventId, a.role, a.slot, a.assignee?.id ?? null, a.status, a.reason, a.source, !!a.needsDesign],
      );
    }
    if (leader) {
      await db.query(
        `INSERT INTO event_staff (event_id, role, slot, assignee_id, is_leader, status, reason, source)
         VALUES ($1,'leader',1,$2,true,'assigned',$3,'Leader')`,
        [eventId, leader.id, leader.remote ? 'Remote event leader' : 'Event leader'],
      );
    }
    // Re-apply each manager-confirmed part-timer onto its matching (role, slot).
    for (const p of preserved) {
      await db.query(
        `UPDATE event_staff SET status = 'confirmed', part_time_name = $3, assignee_id = NULL
          WHERE event_id = $1 AND role = $2 AND slot = $4 AND is_leader = false`,
        [eventId, p.role, p.part_time_name, p.slot],
      );
    }
    // Re-apply each manager-assigned EMPLOYEE onto its matching (role, slot). A
    // slot that no longer exists (the owner removed that role) matches nothing, so
    // the pick is correctly dropped; a still-present slot keeps its person.
    for (const e of preservedEmp) {
      // Don't re-pin someone who is now off (leave / weekly day off) or booked on
      // another overlapping event (drivers may run overlapping deliveries).
      if (unavailable.has(e.assignee_id)) continue;
      if (e.role !== 'driver' && timeBusy.has(e.assignee_id)) continue;
      await db.query(
        `UPDATE event_staff SET status = 'assigned', assignee_id = $3, part_time_name = NULL
          WHERE event_id = $1 AND role = $2 AND slot = $4 AND is_leader = false
            AND status = 'to_confirm'`,
        [eventId, e.role, e.assignee_id, e.slot],
      );
    }
  });

  // Keep event_team (what employees read for "My jobs", and what feedback rewards
  // / alerts use) in sync with the REAL assigned crew from event_staff. Without
  // this, employees saw the stale "first 3 members" placeholder from checkout.
  await pool.query(
    `DELETE FROM event_team WHERE event_id = $1
       AND member_id NOT IN (SELECT assignee_id FROM event_staff WHERE event_id = $1 AND assignee_id IS NOT NULL)`,
    [eventId],
  ).catch(() => {});
  await pool.query(
    `INSERT INTO event_team (event_id, member_id)
     SELECT DISTINCT $1, assignee_id FROM event_staff WHERE event_id = $1 AND assignee_id IS NOT NULL
     ON CONFLICT DO NOTHING`,
    [eventId],
  ).catch(() => {});

  // When we restored crew (manual mode), the in-transaction leader was derived
  // from an EMPTY plan (every slot 'to_confirm'), so recompute it now from the
  // real, final roster so the "Leader" badge points at a present person instead
  // of nobody. Covers BOTH restored employees AND restored confirmed part-timers:
  // an all-part-timer event (Marsha remote-leads) would otherwise lose its leader
  // on a date/reschedule rebuild, since the part-timers are re-applied after the
  // in-txn leader decision. (DB is the source of truth the UI reads.)
  if (preserveEmployees && (preservedEmp.length > 0 || preserved.length > 0)) {
    await recomputeEventLeader(eventId).catch(() => {});
  }

  // ── Delivery-conflict guard ────────────────────────────────────────────────
  // The driver runs several deliveries a day, but two whose time windows OVERLAP
  // can't both be served — alert management (dashboard ops-alert + push) so they
  // can move a slot. Idempotent per event.
  // Read the driver from the FINAL roster (event_staff) — in manual mode the
  // planner leaves every slot empty and the owner's pick is re-applied after it,
  // and a driver may also be a named part-timer.
  const { rows: drvRows } = await pool.query<{ k: string; name: string }>(
    `SELECT COALESCE(es.assignee_id::text, lower(es.part_time_name)) AS k,
            COALESCE(tm.name, es.part_time_name) AS name
       FROM event_staff es LEFT JOIN team_members tm ON tm.id = es.assignee_id
      WHERE es.event_id = $1 AND es.role = 'driver' AND es.is_leader = false
        AND (es.assignee_id IS NOT NULL OR es.part_time_name IS NOT NULL)
      ORDER BY es.slot LIMIT 1`,
    [eventId],
  ).catch(() => ({ rows: [] as Array<{ k: string; name: string }> }));
  const driverAssign = drvRows[0] ? { assignee: { key: drvRows[0].k, name: drvRows[0].name } } : null;
  if (driverAssign?.assignee) {
    const { rows: clash } = await pool.query<{ id: string; d: string; start_time: string; base_end_time: string }>(
      `SELECT e2.id, to_char(e2.event_date,'YYYY-MM-DD') AS d, e2.start_time, e2.base_end_time
         FROM events e1
         JOIN events e2 ON e2.event_date = e1.event_date AND e2.id <> e1.id
         JOIN event_staff es2 ON es2.event_id = e2.id AND es2.role = 'driver'
                             AND COALESCE(es2.assignee_id::text, lower(es2.part_time_name)) = $2
        WHERE e1.id = $1 AND e2.phase <> 'Cancelled' AND NOT COALESCE(e2.date_tbd, false)
          AND e1.start_time < e2.base_end_time AND e1.base_end_time > e2.start_time`,
      [eventId, driverAssign.assignee.key],
    );
    if (clash.length) {
      const driverName = driverAssign.assignee.name;
      // Only fire ONCE per event: the ops-alert row is deduped, and the phone
      // push must fire ONLY when a new alert row was actually inserted — otherwise
      // every re-staffing (each edit / re-assign / save) re-pushed the same
      // conflict and buried the owner's phone in duplicate alerts.
      const ins = await pool.query(
        `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
         SELECT $1,'ops_alert','driver_conflict', now(), $2
          WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE template = 'driver_conflict' AND event_id = $1 AND cancelled_at IS NULL)
         RETURNING id`,
        [eventId, JSON.stringify({ eventId, driver: driverName, conflicts: clash.map((c) => ({ eventId: c.id, date: c.d, start: c.start_time, end: c.base_end_time })) })],
      ).catch(() => ({ rowCount: 0 }));
      if (ins.rowCount) {
        try {
          const { pushToStaff } = await import('../integrations/push.js');
          if (false as boolean) void pushToStaff('⚠️ Delivery conflict', // owner, 29 Nov: cancelled
 `${driverName} has overlapping deliveries on ${clash[0].d}`, { eventId });
        } catch { /* push optional */ }
      }
    } else {
      // No overlap now — clear any stale conflict alert for this event.
      await pool.query(`DELETE FROM notifications WHERE template = 'driver_conflict' AND event_id = $1`, [eventId]).catch(() => {});
    }
  }

  // A slot the planner left open but a manager already CONFIRMED a part-timer for
  // (preserved above) is NOT a shortage — exclude it, so re-staffing doesn't
  // re-raise a resolved "staffing needed" alert.
  const preservedKeys = new Set(preserved.map((p) => `${p.role}:${p.slot}`));
  const openShortages = assigned.filter((a) => a.status !== 'assigned' && !preservedKeys.has(`${a.role}:${a.slot}`));
  const shortages = openShortages.length;
  // In MANUAL mode every slot is deliberately left open for the owner/Marsha to
  // fill, so the "we couldn't auto-staff this" alert + WhatsApp would fire for
  // EVERY event — pure noise. Skip it: the open slots are visible on the event
  // itself and they work through them on purpose. (A stale auto-mode alert is
  // still cleared below.)
  if (shortages > 0 && staffingMode !== 'manual') {
    const ins = await pool.query(
      `INSERT INTO notifications (event_id, channel, template, scheduled_for, payload)
       SELECT $1,'ops_alert','staffing_required', now(), $2
        WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE template = 'staffing_required' AND event_id = $1)`,
      [eventId, JSON.stringify({ eventId, shortages, roles: openShortages.map((a) => ({ role: a.role, reason: a.reason, source: a.source, noPartTime: a.noPartTime })) })],
    ).catch(() => ({ rowCount: 0 }));
    // A part-timer is needed — WhatsApp Marsha so she can confirm one. Only on
    // the first alert for this event (the INSERT above is deduped).
    if (ins?.rowCount) {
      void (async () => {
        try {
          const m = await pool.query<{ id: string }>(`SELECT id FROM team_members WHERE lower(name) = 'marsha' AND active LIMIT 1`);
          if (!m.rows[0]) return;
          const { pushToOwner } = await import('../integrations/push.js');
          await pushToOwner('staff', m.rows[0].id, '🧩 A part-timer is needed', `${eventId} needs ${shortages} more crew — please arrange & confirm a part-timer.`);
        } catch { /* non-fatal */ }
      })();
    }
  } else {
    // Fully staffed now, OR manual mode (where open slots aren't an "alert") —
    // clear any stale staffing alert left from auto mode.
    await pool.query(`DELETE FROM notifications WHERE template = 'staffing_required' AND event_id = $1`, [eventId]).catch(() => {});
  }
  return { eventId, assigned, leader, shortages, staffingIncomplete: shortages > 0 };
}

/**
 * Backfill: make event_team mirror the REAL roster (event_staff assignees) for
 * every event that has been staffed. Fixes historical events whose event_team
 * still holds the crude "first 3 members" placeholder from checkout, so every
 * consumer that reads event_team (incentive KPIs, alerts, notifications, feedback
 * rewards, the customer crew card) is correct. Idempotent — safe to run on boot.
 */
export async function syncAllEventTeams(): Promise<{ synced: number }> {
  // Remove phantom LEADER rows (historically the auto-inserted Marsha remote
  // leader) from UPCOMING, not-completed events that have NO real crew. A lone
  // remote leader on an otherwise-unstaffed event is exactly the phantom crew the
  // manual-staffing switch is meant to eliminate — and because that leader row
  // carries a non-null assignee_id, the event_team prune below can't drop her
  // (she "is" an assignee) and the points REAL_ROSTER guard would count the event
  // as rostered. Delete the leader row first (scoped to upcoming + not-completed
  // so completed events that drive the points KPI are never touched), leaving it
  // in place when the event genuinely has crew (a real all-part-timer event still
  // gets its remote leader). This runs before the event_team sync so the prune
  // then correctly removes her.
  // Leader rows carry no "auto vs owner-picked" marker (every one is written with
  // source='Leader'), so this destructive cleanup must not run on every boot — it
  // would strip a leader the owner deliberately kept. Run it ONCE (app_kv marker);
  // a failed marker read is treated as "already ran".
  const leaderCleanupDone = await pool
    .query(`SELECT 1 FROM app_kv WHERE k = 'phantom_leader_cleanup_v1'`)
    .then((r) => !!r.rowCount)
    .catch(() => true);
  if (!leaderCleanupDone) {
    await pool.query(
      `DELETE FROM event_staff lead USING events e
        WHERE lead.event_id = e.id AND lead.is_leader = true
          AND e.event_date >= (now() AT TIME ZONE 'Asia/Dubai')::date
          AND e.phase NOT IN ('Event Completed','Cancelled')
          AND NOT EXISTS (
            SELECT 1 FROM event_staff es
             WHERE es.event_id = lead.event_id AND es.is_leader = false
               AND (es.assignee_id IS NOT NULL OR es.part_time_name IS NOT NULL OR es.status = 'part_time_required')
          )`,
    ).catch(() => {});
    await pool.query(`INSERT INTO app_kv (k, v) VALUES ('phantom_leader_cleanup_v1', now()) ON CONFLICT (k) DO NOTHING`).catch(() => {});
  }
  // Drop stale members that aren't on the real roster (only for staffed events).
  await pool.query(
    `DELETE FROM event_team et
      WHERE EXISTS (SELECT 1 FROM event_staff es WHERE es.event_id = et.event_id AND es.assignee_id IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM event_staff es WHERE es.event_id = et.event_id AND es.assignee_id = et.member_id)`,
  ).catch(() => {});
  // Also clear leftover "first 3 members" placeholder crew from UPCOMING,
  // un-completed events that were NEVER rostered (no event_staff assignee at all)
  // — manual mode starts a booking with an empty crew, and event_team should only
  // ever hold real event_staff assignees. Scoped to upcoming + not-completed so
  // historical COMPLETED events (which drive the points KPI) are never touched.
  await pool.query(
    `DELETE FROM event_team et USING events e
      WHERE e.id = et.event_id
        AND e.event_date >= (now() AT TIME ZONE 'Asia/Dubai')::date
        AND e.phase NOT IN ('Event Completed','Cancelled')
        AND NOT EXISTS (SELECT 1 FROM event_staff es WHERE es.event_id = et.event_id AND es.assignee_id = et.member_id)`,
  ).catch(() => {});
  const r = await pool.query(
    `INSERT INTO event_team (event_id, member_id)
     SELECT DISTINCT event_id, assignee_id FROM event_staff WHERE assignee_id IS NOT NULL
     ON CONFLICT DO NOTHING`,
  ).catch(() => ({ rowCount: 0 }));
  return { synced: r?.rowCount ?? 0 };
}

/**
 * Manager/Owner confirms a part-timer for an open slot: records the name and
 * flips the slot to "confirmed". If every slot on the event is now filled, the
 * staffing alert is cleared. Returns the event id so the plan can be reloaded.
 */
/**
 * Re-mirror event_team (member-only — used by "My jobs", incentives, feedback
 * rewards and the notification feed) to the CURRENT internal assignees after a
 * manual override or a part-timer swap, so a replaced member stops seeing the
 * job. Part-timers have no member row, so they simply aren't in event_team;
 * "Team for this event" reads event_staff directly to show them.
 */
async function syncEventTeam(eventId: string): Promise<void> {
  await pool.query(
    `DELETE FROM event_team WHERE event_id = $1
       AND member_id NOT IN (SELECT assignee_id FROM event_staff WHERE event_id = $1 AND assignee_id IS NOT NULL)`,
    [eventId],
  ).catch(() => {});
  await pool.query(
    `INSERT INTO event_team (event_id, member_id)
       SELECT DISTINCT $1, assignee_id FROM event_staff WHERE event_id = $1 AND assignee_id IS NOT NULL
       ON CONFLICT DO NOTHING`,
    [eventId],
  ).catch(() => {});
}

/**
 * Re-pick the Event Leader from the event's CURRENT roster, following the same
 * mandatory rule as auto-assignment: a designated on-site leader (Jane/Dindo)
 * who is actually on the crew always leads; otherwise the first assigned on-site
 * crew member (never the driver/designer when there IS floor crew); and only a
 * fully external part-time event falls back to Marsha leading remotely.
 *
 * This MUST run after any MANUAL roster change (override / part-timer confirm),
 * because those edits change who is on the floor without re-running the planner —
 * so without this the `is_leader` marker (and the customer's "Leader" badge)
 * would keep pointing at whoever led before the owner edited the team.
 */
export async function recomputeEventLeader(eventId: string): Promise<void> {
  const { rows } = await pool.query<{ assignee_id: string; name: string; role: string }>(
    `SELECT es.assignee_id, tm.name, es.role
       FROM event_staff es JOIN team_members tm ON tm.id = es.assignee_id
      WHERE es.event_id = $1 AND es.is_leader = false AND es.assignee_id IS NOT NULL
        AND es.status IN ('assigned','confirmed')`,
    [eventId],
  );
  let leaderId: string | null = null;
  let remote = false;
  // Strict priority among assigned crew: Shan › Jane › Dindo › Diana › Gloria ›
  // Marsha (owner's order). Marsha leads remotely.
  for (const name of LEADER_PRIORITY) {
    const hit = rows.find((r) => firstNameLc(r.name) === name.toLowerCase());
    if (hit) { leaderId = hit.assignee_id; remote = name === 'Marsha'; break; }
  }
  // Whole event is external part-timers → Marsha leads remotely. BUT a truly
  // EMPTY event (manual mode, nothing staffed yet) must get NO leader — otherwise
  // we re-invent the phantom Marsha this manual-mode change was meant to kill.
  // `rows` above holds only INTERNAL assignees, so an empty `rows` is ambiguous
  // ("no crew" vs "all part-timers"); disambiguate by checking for ANY real crew
  // slot (an assignee, a named part-timer, or a part-time-required slot — NOT an
  // unfilled 'to_confirm' slot the owner hasn't chosen anyone for yet).
  if (!leaderId) {
    const anySlot = await pool
      .query<{ n: string }>(
        `SELECT COUNT(*) n FROM event_staff
          WHERE event_id = $1 AND is_leader = false
            AND (assignee_id IS NOT NULL OR part_time_name IS NOT NULL OR status = 'part_time_required')`,
        [eventId],
      )
      .catch(() => ({ rows: [{ n: '0' }] }));
    if (Number(anySlot.rows[0].n) > 0) {
      const marsha = await pool.query<{ id: string }>(`SELECT id FROM team_members WHERE name = 'Marsha' LIMIT 1`);
      if (marsha.rows[0]) { leaderId = marsha.rows[0].id; remote = true; }
    }
  }
  await pool.query(`DELETE FROM event_staff WHERE event_id = $1 AND is_leader = true`, [eventId]).catch(() => {});
  if (leaderId) {
    await pool.query(
      `INSERT INTO event_staff (event_id, role, slot, assignee_id, is_leader, status, reason, source)
       VALUES ($1,'leader',1,$2,true,'assigned',$3,'Leader')`,
      [eventId, leaderId, remote ? 'Remote event leader' : 'Event leader'],
    ).catch(() => {});
  }
}

export async function confirmPartTimeSlot(
  slotId: string,
  name: string,
  loc?: { eventId?: string; role?: string; slot?: number },
): Promise<{ eventId: string } | null> {
  // Try the exact slot id first. assignStaffForEvent rebuilds the plan with fresh
  // BIGSERIAL ids, so a plan the browser loaded before a rebuild carries a stale
  // id — fall back to the STABLE (event, role, slot) key so the confirm still
  // lands instead of failing with not_found.
  let rows = (await pool.query<{ event_id: string }>(
    `UPDATE event_staff
        SET part_time_name = $2, status = 'confirmed', assignee_id = NULL
      WHERE id = $1::bigint AND is_leader = false
      RETURNING event_id`,
    [slotId, titleCaseName(name)],
  ).catch(() => ({ rows: [] as { event_id: string }[] }))).rows;
  if (!rows[0] && loc?.eventId && loc.role) {
    rows = (await pool.query<{ event_id: string }>(
      `UPDATE event_staff
          SET part_time_name = $4, status = 'confirmed', assignee_id = NULL
        WHERE event_id = $1 AND role = $2 AND slot = $3 AND is_leader = false
        RETURNING event_id`,
      [loc.eventId, loc.role, loc.slot ?? 1, titleCaseName(name)],
    )).rows;
  }
  const eventId = rows[0]?.event_id;
  if (!eventId) return null;
  await syncEventTeam(eventId); // the replaced internal member drops off the crew
  await recomputeEventLeader(eventId); // leadership follows the new roster
  const open = await pool.query(
    `SELECT count(*)::int c FROM event_staff WHERE event_id = $1 AND status IN ('part_time_required','to_confirm')`,
    [eventId],
  );
  if ((open.rows[0]?.c ?? 0) === 0) {
    await pool.query(`DELETE FROM notifications WHERE template = 'staffing_required' AND event_id = $1`, [eventId]).catch(() => {});
  }
  return { eventId };
}

/** Manually assign an internal staff member to a slot (owner/manager override). */
export async function overrideSlotAssignee(
  slotId: string,
  assigneeId: string,
  loc?: { eventId?: string; role?: string; slot?: number },
): Promise<{ eventId: string } | null> {
  // Exact id first; fall back to the stable (event, role, slot) key when the plan
  // was rebuilt (new ids) after the browser loaded it — see confirmPartTimeSlot.
  let rows = (await pool.query<{ event_id: string }>(
    `UPDATE event_staff
        SET assignee_id = $2, part_time_name = NULL, status = 'assigned'
      WHERE id = $1::bigint RETURNING event_id`,
    [slotId, assigneeId],
  ).catch(() => ({ rows: [] as { event_id: string }[] }))).rows;
  if (!rows[0] && loc?.eventId && loc.role) {
    rows = (await pool.query<{ event_id: string }>(
      `UPDATE event_staff
          SET assignee_id = $4, part_time_name = NULL, status = 'assigned'
        WHERE event_id = $1 AND role = $2 AND slot = $3 AND is_leader = false RETURNING event_id`,
      [loc.eventId, loc.role, loc.slot ?? 1, assigneeId],
    )).rows;
  }
  if (!rows[0]) return null;
  await syncEventTeam(rows[0].event_id); // keep the crew mirror in step
  await recomputeEventLeader(rows[0].event_id); // Jane/Dindo lead once they're on the floor
  return { eventId: rows[0].event_id };
}

/** Add/replace a manual staffing requirement for an event, then re-run the plan. */
export async function setManualRequirement(eventId: string, role: string, count: number) {
  if (count <= 0) {
    await pool.query(`DELETE FROM event_manual_staff WHERE event_id = $1 AND role = $2`, [eventId, role]);
  } else {
    await pool.query(
      `INSERT INTO event_manual_staff (event_id, role, count) VALUES ($1,$2,$3)
       ON CONFLICT (event_id, role) DO UPDATE SET count = EXCLUDED.count`,
      [eventId, role, count],
    );
  }
  return assignStaffForEvent(eventId);
}

/** The manual requirements currently set for an event. */
export async function getManualRequirements(eventId: string) {
  const { rows } = await pool.query(`SELECT role, count FROM event_manual_staff WHERE event_id = $1 ORDER BY role`, [eventId]);
  return rows;
}

/** Suppress `n` of a role from an event's plan (0 clears it), then re-run the plan. */
export async function setRemovedStaff(eventId: string, role: string, n: number) {
  if (n <= 0) {
    await pool.query(`DELETE FROM event_removed_staff WHERE event_id = $1 AND role = $2`, [eventId, role]);
  } else {
    await pool.query(
      `INSERT INTO event_removed_staff (event_id, role, n) VALUES ($1,$2,$3)
       ON CONFLICT (event_id, role) DO UPDATE SET n = EXCLUDED.n`,
      [eventId, role, n],
    );
  }
  return assignStaffForEvent(eventId);
}

/** The suppressed roles currently set for an event. */
export async function getRemovedStaff(eventId: string) {
  const { rows } = await pool.query(`SELECT role, n FROM event_removed_staff WHERE event_id = $1 ORDER BY role`, [eventId]);
  return rows;
}

/**
 * The internal crew for the manual-override picker. When an `eventId` is given,
 * each member is flagged `busy` (with a reason) if they are unavailable for THAT
 * event — booked on a time-overlapping event the same day (drivers exempt, they
 * run several deliveries), on approved leave, or on their weekly day off — so
 * the UI can hide them and a manager can't double-book someone by hand. Computed
 * live, so it always reflects the current times and assignments.
 */
export async function listInternalStaff(eventId?: string) {
  const { rows } = await pool.query(
    `SELECT tm.id, tm.name, tm.role, array_agg(ss.skill) FILTER (WHERE ss.skill IS NOT NULL) AS skills
       FROM team_members tm LEFT JOIN staff_skills ss ON ss.member_id = tm.id
      WHERE tm.active GROUP BY tm.id, tm.name, tm.role ORDER BY tm.name`,
  );
  const plain = rows.map((r: any) => ({ ...r, skills: r.skills ?? [], busy: false, busyReason: null as string | null }));
  if (!eventId) return plain;

  const evRes = await pool.query(
    `SELECT to_char(event_date,'YYYY-MM-DD') AS date, start_time, base_end_time FROM events WHERE id = $1`,
    [eventId],
  );
  const ev = evRes.rows[0];
  if (!ev) return plain;

  const reason = new Map<string, string>();
  const conf = await pool.query(
    `SELECT DISTINCT es.assignee_id FROM event_staff es JOIN events e2 ON e2.id = es.event_id
      WHERE es.assignee_id IS NOT NULL AND es.event_id <> $1
        AND to_char(e2.event_date,'YYYY-MM-DD') = $2 AND e2.phase <> 'Cancelled'
        AND NOT COALESCE(e2.date_tbd, false)
        AND $3 < COALESCE(e2.base_end_time,'23:59') AND COALESCE($4::text,'23:59') > e2.start_time`,
    [eventId, ev.date, ev.start_time, ev.base_end_time],
  );
  for (const r of conf.rows as any[]) reason.set(r.assignee_id, 'On another event at this time');
  const offRows = await pool.query(
    `SELECT DISTINCT member_id FROM staff_days_off WHERE status = 'approved' AND start_date <= $1 AND end_date >= $1`,
    [ev.date],
  );
  for (const r of offRows.rows as any[]) reason.set(r.member_id, 'On leave');
  // Date-TBD booking → no weekday; skip (avoids a NaN weekday hitting Postgres).
  const evWeekday = /^\d{4}-\d{2}-\d{2}$/.test(String(ev.date ?? ''))
    ? new Date(`${ev.date}T00:00:00Z`).getUTCDay()
    : null;
  if (evWeekday !== null) {
    const weeklyOff = await pool.query(`SELECT id FROM team_members WHERE active AND weekly_day_off = $1`, [evWeekday]);
    for (const r of weeklyOff.rows as any[]) reason.set(r.id, 'Weekly day off');
  }

  return plain.map((m) => {
    const isDriver = (m.skills as string[]).includes('driver');
    const why = reason.get(m.id) ?? null;
    // A driver is never "busy" merely for an overlapping delivery — but leave and
    // day off still apply to them.
    const busy = !!why && !(isDriver && why === 'On another event at this time');
    return { ...m, busy, busyReason: busy ? why : null };
  });
}

/** Read the saved staffing plan for an event (with staff names). */
export async function getStaffingPlan(eventId: string) {
  const { rows } = await pool.query(
    `SELECT es.*, tm.name AS assignee_name FROM event_staff es
        LEFT JOIN team_members tm ON tm.id = es.assignee_id
       WHERE es.event_id = $1 ORDER BY es.is_leader DESC, es.role, es.slot`,
    [eventId],
  );
  return rows;
}
