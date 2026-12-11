import { claimOneShot, pool } from './pool.js';

/**
 * One-off, idempotent data corrections the owner approved. Safe to run on every
 * boot: data rewrites are one-time (app_kv markers), so they never revert a
 * later manual edit.
 */
export async function runOneTimeFixes(): Promise<void> {
  // dedupeAutoReceipts() removed (owner, 2026-11-10): it silently deleted the
  // duplicates the sale backfill kept re-posting, which hid the real bug. The
  // backfill no longer re-posts imported bookings and every imported booking is
  // now linked to its receipt, so there is nothing for it to clean.
  await fixSeededEventTimes();
  await alignGoodStars();
  await reclassifyQuickBooksInvoices();
  await alignFinanceSequences();
  await syncEventCelebrationFromReceipt();
  await backfillAddonMoneyDays();
  await marshaDayOffThursday();
  await dianaLeftTeam();
  await dianaAccessBack();
  await completePastEventTasks();
  await fixCandyNote();
  await fixCandyNote2();
  await fixCandyNote3();
  await fixCandyNote4();
  await fixCandyNote5();
  await designChecklist();
  await pinsBackfill();
  await notCustomers2Dec();
  await adsAndBankCharges();
  await zohoRule();
  await financeReview4Dec();
  await bouncySupplier();
  // Not awaited: it downloads and re-uploads files, boot must not wait for it.
  void rehostOldPdfs().catch((e) => console.error('[fix] pdf rehost failed:', (e as Error).message));
}

/**
 * Review 12 Dec: receipts uploaded as PDFs into the IMAGE store answer 401 (PDF delivery is off on the account), so
 * Marsha / Sheikha could not open them. Each one is fetched with the signed API download and re-uploaded as a raw
 * file; every row that used the old address gets the new one. Rows already moved no longer match, so this is safe
 * on every boot (one that keeps failing is logged and tried again next boot).
 */
export async function rehostOldPdfs(limit = 120): Promise<{ moved: number; failed: number }> {
  const { rehostPdf, uploadsEnabled } = await import('../integrations/cloudinary.js');
  if (!uploadsEnabled()) return { moved: 0, failed: 0 };
  const RE = '^https://res\\.cloudinary\\.com/[^/]+/image/upload/.*\\.pdf$';
  const r = await pool.query<{ url: string }>(`SELECT url FROM (
      SELECT receipt_url AS url FROM expenses WHERE receipt_url ~ $1
      UNION SELECT receipt_url FROM bank_transactions WHERE receipt_url ~ $1
      UNION SELECT url FROM wa_media WHERE url ~ $1) x LIMIT $2`, [RE, limit]);
  let moved = 0, failed = 0;
  for (const { url } of r.rows) {
    const name = (url.split('/').pop() ?? 'receipt.pdf').replace(/\.pdf$/i, '');
    const fresh = await rehostPdf(url, `${name}.pdf`).catch(() => null);
    if (!fresh) { failed++; continue; }
    await pool.query(`UPDATE expenses SET receipt_url = $2 WHERE receipt_url = $1`, [url, fresh]);
    await pool.query(`UPDATE bank_transactions SET receipt_url = $2 WHERE receipt_url = $1`, [url, fresh]);
    await pool.query(`UPDATE wa_media SET url = $2 WHERE url = $1`, [url, fresh]);
    await pool.query(`UPDATE sheikha_expense_drafts SET data = jsonb_set(data, '{photoUrl}', to_jsonb($2::text)) WHERE data->>'photoUrl' = $1`, [url, fresh]).catch(() => {});
    moved++;
  }
  if (r.rows.length) console.log(`[fix] old PDFs re-hosted as raw: moved=${moved} failed=${failed}`);
  return { moved, failed };
}

/** Owner, 1 Dec 2026: open design tasks get the 3 steps (designed, printed, handed to the team). Once. */
/**
 * Owner, 2 Dec: pins customers already sent were not saved (EV-2026-0296 sent one on 1 Dec), and
 * pins saved as short links had no coordinates. Re-save them; EV-2026-0280 gave her address in
 * October (Villa 1, Street 133, Al Jurf 1, Ajman) but no pin, so the address goes on the party.
 */
async function pinsBackfill(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('pins_backfill_2dec') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    const { autoPin } = await import('../domain/autoPin.js');
    const { setEventLocation } = await import('../domain/sheikha.js');
    // 1) upcoming parties with a short link saved but no coordinates
    const short = await pool.query<{ id: string; l: string }>(`SELECT id, substring(location_note from 'https?://\\S+') l FROM events
        WHERE event_date >= (now() AT TIME ZONE 'Asia/Dubai')::date AND COALESCE(map_lat,0) = 0 AND location_note ~ 'https?://'`);
    for (const r of short.rows) if (r.l) await setEventLocation(r.id, r.l);
    // 2) pins customers sent in the last 14 days that never reached their party
    const pins = await pool.query<{ phone: string; body: string }>(`SELECT phone, body FROM whatsapp_messages WHERE direction = 'in'
        AND created_at > now() - interval '14 days' AND body ~* '(maps\\.app\\.goo\\.gl|maps\\.google|google\\.[a-z.]+/maps)' ORDER BY created_at DESC`);
    let n = 0;
    for (const p of pins.rows) if (await autoPin(p.phone, p.body, false)) n++;
    const aj = await pool.query(`UPDATE events SET location_note = 'Villa 1, Street 133, Al Jurf 1, Ajman'
        WHERE id = 'EV-2026-0280' AND COALESCE(map_lat,0) = 0 AND COALESCE(location_note,'') = ''`);
    console.log(`[fix] pins: ${short.rowCount} short links, ${n} sent pins, ${aj.rowCount} address`);
  } catch (err) {
    console.error('[fix] pinsBackfill failed:', err);
  }
}

/** Owner, 2 Dec: these 0777 chats are not customers (part-timers, workers, a driver, an ad), so Marsha's reply numbers leave them out. */
async function notCustomers2Dec(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('not_customers_2dec') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    await pool.query(`CREATE TABLE IF NOT EXISTS ai_contact_kind (phone9 TEXT PRIMARY KEY, kind TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const rows: [string, string][] = [['547422737', 'part_timer'], ['508567744', 'part_timer'], ['545434696', 'other'],
      ['524218416', 'part_timer'], ['543195338', 'part_timer'], ['748178865', 'staff']];
    for (const [p, k] of rows) await pool.query(`INSERT INTO ai_contact_kind (phone9, kind) VALUES ($1,$2) ON CONFLICT (phone9) DO UPDATE SET kind = EXCLUDED.kind, updated_at = now()`, [p, k]);
    console.log('[fix] not customers: 6');
  } catch (err) {
    console.error('[fix] notCustomers2Dec failed:', err);
  }
}

/** Owner, 2 Dec: +971 58 219 6471 is the bouncy-castle supplier, not a customer. */
async function bouncySupplier(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('bouncy_supplier_6471') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    await pool.query(`INSERT INTO ai_contact_kind (phone9, kind) VALUES ('582196471','supplier') ON CONFLICT (phone9) DO UPDATE SET kind = EXCLUDED.kind, updated_at = now()`);
  } catch (err) {
    console.error('[fix] bouncySupplier failed:', err);
  }
}

/**
 * Owner, 4 Dec: «الاكسبنس من فيس بوك كلهم خزنهم تحت ادفرتايسمنت، واي بانك جارج تحت بانك جارج».
 * Re-file existing expenses and post the pending bank rows of those two kinds.
 */
async function adsAndBankCharges(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('ads_bank_charges_4dec') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    const ads = await pool.query(`UPDATE expenses SET category = 'Advertising'
        WHERE category <> 'Advertising' AND (vendor ~* '(facebk|facebook)' OR description ~* '(facebk|facebook)')`);
    const fees = await pool.query(`UPDATE expenses SET category = 'Payments/Bank fees'
        WHERE category <> 'Payments/Bank fees' AND (vendor ~* '^(local transfer fee|international payment fee|foreign exchange transaction f)'
          OR description ~* '^(local transfer fee|international payment fee|foreign exchange transaction f)')`);
    const { approveBankTransaction } = await import('../domain/bankInbox.js');
    const pend = await pool.query<{ id: string; merchant: string }>(`SELECT id::text, merchant FROM bank_transactions WHERE status = 'pending' AND direction <> 'credit'
        AND (merchant ~* '(facebk|facebook)' OR merchant ~* '^(local transfer fee|international payment fee|foreign exchange transaction f)')`);
    let posted = 0;
    for (const r of pend.rows) {
      const category = /facebk|facebook/i.test(r.merchant) ? 'Advertising' : 'Payments/Bank fees';
      const res = await approveBankTransaction(r.id, { category, vendor: /facebk|facebook/i.test(r.merchant) ? 'Meta (Facebook ads)' : r.merchant }, 'owner (4 Dec rule)').catch(() => ({ ok: false }));
      if (res.ok) posted++;
    }
    console.log(`[fix] ads/bank charges: ${ads.rowCount} re-filed as Advertising, ${fees.rowCount} as bank fees, ${posted}/${pend.rowCount} pending posted`);
  } catch (err) {
    console.error('[fix] adsAndBankCharges failed:', err);
  }
}

/** Owner, 4 Dec: everything from Zoho → vendor "Zoho", category Dues and Subscriptions (old ones too). */
async function zohoRule(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('zoho_rule_4dec') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    const bi = await import('../domain/bankInbox.js');
    const r = await bi.addVendorRule('zoho', 'Zoho', 'Dues and Subscriptions');
    const pend = await pool.query<{ id: string }>(`SELECT id::text FROM bank_transactions WHERE status = 'pending' AND direction <> 'credit' AND merchant ~* 'zoho'`);
    let posted = 0;
    for (const p of pend.rows) if ((await bi.approveBankTransaction(p.id, {}, 'owner (4 Dec rule)').catch(() => ({ ok: false }))).ok) posted++;
    console.log(`[fix] zoho: ${r.updated} re-filed, ${posted} pending posted`);
  } catch (err) {
    console.error('[fix] zohoRule failed:', err);
  }
}

/**
 * Owner, 4 Dec («سو مراجعة كاملة لصفحة الاكاونتنت والاكسبنس»): data fixes found in the review.
 * Every change is listed in the log; nothing with a receipt-only doubt is deleted.
 */
async function financeReview4Dec(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('finance_review_4dec') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    const out: string[] = [];
    // 1) Same vendor written in different letter case → one name (the most used spelling).
    const variants = await pool.query(`WITH v AS (SELECT lower(btrim(vendor)) k, btrim(vendor) name, count(*) n FROM expenses WHERE COALESCE(btrim(vendor),'') <> '' GROUP BY 1,2),
        best AS (SELECT DISTINCT ON (k) k, name FROM v ORDER BY k, n DESC, name)
      UPDATE expenses e SET vendor = best.name FROM best WHERE lower(btrim(e.vendor)) = best.k AND btrim(e.vendor) <> best.name`);
    out.push(`case variants merged: ${variants.rowCount}`);
    // 2) Exact duplicates typed twice by hand (same vendor, amount, date and description, no bank link).
    const dupAnth = await pool.query(`DELETE FROM expenses WHERE id IN (27068, 27073) AND vendor = 'Anthropic' AND source = 'manual'
        AND NOT EXISTS (SELECT 1 FROM bank_transactions b WHERE b.expense_id = expenses.id)`);
    out.push(`duplicate Anthropic entries removed: ${dupAnth.rowCount}`);
    // 3) Taxi rides imported from QuickBooks and typed again by hand a week later (same penny amounts).
    const dupTaxi = await pool.query(`DELETE FROM expenses WHERE id IN (26975, 26977, 26978) AND source = 'manual' AND vendor = 'Taxi/ Uber'
        AND NOT EXISTS (SELECT 1 FROM bank_transactions b WHERE b.expense_id = expenses.id)`);
    out.push(`duplicate taxi entries removed: ${dupTaxi.rowCount}`);
    // 4) A zero-amount salary line (counts as a payment of nothing).
    const zero = await pool.query(`DELETE FROM expenses WHERE id = 939 AND amount_fils = 0`);
    out.push(`zero-amount line removed: ${zero.rowCount}`);
    // 5) Claude: one vendor, always a subscription (two November charges sat under bank fees).
    const anth = await pool.query(`UPDATE expenses SET vendor = 'Anthropic', category = 'Dues and Subscriptions' WHERE vendor ~* '^anthropic' AND (vendor <> 'Anthropic' OR category <> 'Dues and Subscriptions')`);
    out.push(`Anthropic re-filed: ${anth.rowCount}`);
    // 6) Stripe charges are payment fees, not subscriptions.
    const stripe = await pool.query(`UPDATE expenses SET category = 'Payments/Bank fees' WHERE lower(btrim(vendor)) = 'stripe' AND category <> 'Payments/Bank fees'`);
    out.push(`Stripe re-filed: ${stripe.rowCount}`);
    // 7) Careem rides are delivery/transport.
    const careem = await pool.query(`UPDATE expenses SET category = 'Shipping and Delivery' WHERE lower(btrim(vendor)) = 'careem' AND category <> 'Shipping and Delivery'`);
    out.push(`Careem re-filed: ${careem.rowCount}`);
    // 8) The donation with no vendor.
    const don = await pool.query(`UPDATE expenses SET vendor = 'Donation' WHERE id = 27425 AND COALESCE(btrim(vendor),'') = ''`);
    out.push(`donation vendor set: ${don.rowCount}`);
    // Keep the rules in step so new bank rows land the same way.
    const { addVendorRule } = await import('../domain/bankInbox.js');
    await addVendorRule('^anthropic', 'Anthropic', 'Dues and Subscriptions').catch(() => {});
    await addVendorRule('^stripe$', 'Stripe', 'Payments/Bank fees').catch(() => {});
    await addVendorRule('^careem', 'Careem', 'Shipping and Delivery').catch(() => {});
    console.log(`[fix] finance review 4 Dec: ${out.join('; ')}`);
  } catch (err) {
    console.error('[fix] financeReview4Dec failed:', err);
  }
}

async function designChecklist(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('design_checklist_v1') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    const r = await pool.query(`UPDATE prep_tasks SET checklist = '[{"label":"Designed","done":false},{"label":"Printed","done":false},{"label":"Handed to the team","done":false}]'::jsonb
       WHERE category = 'design' AND status <> 'completed' AND (checklist IS NULL OR checklist = '[]'::jsonb)`);
    console.log(`[fix] design checklist added to ${r.rowCount} open design tasks`);
  } catch (err) {
    console.error('[fix] designChecklist failed:', err);
  }
}

/** Owner, 1 Dec 2026 (5th): ice cream = green wooden cart (not "or"). */
async function fixCandyNote5(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('candy_note_0293_v5') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    const r = await pool.query(`UPDATE events SET team_note = $2 WHERE id = $1 AND team_note ILIKE 'Food stations:%'`,
      ['EV-2026-0293', 'Food stations:\nPopcorn (yellow)\nCotton candy (purple)\nCorn (pink)\nIce cream (green wooden cart)']);
    console.log(`[fix] Candy note v5: ${r.rowCount}`);
  } catch (err) {
    console.error('[fix] fixCandyNote5 failed:', err);
  }
}

/** Owner, 1 Dec 2026 (4th): corn is pink, cotton candy is purple. */
async function fixCandyNote4(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('candy_note_0293_v4') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    const r = await pool.query(`UPDATE events SET team_note = $2 WHERE id = $1 AND team_note ILIKE 'Food stations:%'`,
      ['EV-2026-0293', 'Food stations:\nPopcorn (yellow)\nCotton candy (purple)\nCorn (pink)\nIce cream (wooden cart, or green)']);
    console.log(`[fix] Candy note v4: ${r.rowCount}`);
  } catch (err) {
    console.error('[fix] fixCandyNote4 failed:', err);
  }
}

/** Owner, 1 Dec 2026 (3rd): drop the "each cart a different colour" line. */
async function fixCandyNote3(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('candy_note_0293_v3') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    const r = await pool.query(`UPDATE events SET team_note = $2 WHERE id = $1 AND team_note ILIKE 'Food stations:%'`,
      ['EV-2026-0293', 'Food stations:\nPopcorn (yellow)\nCotton candy (pink)\nCorn (purple)\nIce cream (wooden cart, or green)']);
    console.log(`[fix] Candy note v3: ${r.rowCount}`);
  } catch (err) {
    console.error('[fix] fixCandyNote3 failed:', err);
  }
}

/** Owner, 1 Dec 2026 (2nd): colours in brackets so they don't mix up; ice cream on the wooden cart or green. */
async function fixCandyNote2(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('candy_note_0293_v2') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    const r = await pool.query(`UPDATE events SET team_note = $2 WHERE id = $1 AND team_note ILIKE 'Food stations:%'`,
      ['EV-2026-0293', 'Food stations:\nPopcorn (yellow)\nCotton candy (pink)\nCorn (purple)\nIce cream (wooden cart, or green)\nEach cart a different colour.']);
    console.log(`[fix] Candy note v2: ${r.rowCount}`);
  } catch (err) {
    console.error('[fix] fixCandyNote2 failed:', err);
  }
}

/** Owner, 1 Dec 2026: the Candy party (EV-2026-0293) note missed the ice cream. Once, only if unchanged. */
async function fixCandyNote(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('candy_note_0293_v1') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    const r = await pool.query(
      `UPDATE events SET team_note = $2 WHERE id = $1 AND team_note ILIKE 'Popcorn - yellow%' AND team_note NOT ILIKE '%ice cream%'`,
      ['EV-2026-0293', 'Food stations:\nPopcorn - yellow\nCotton candy - pink\nCorn - purple\nIce cream\nCarts different color each.']);
    console.log(`[fix] Candy note updated: ${r.rowCount}`);
  } catch (err) {
    console.error('[fix] fixCandyNote failed:', err);
  }
}

/** Owner, 1 Dec 2026: every prep / event task of a party that already happened (before today, Dubai) is
 *  completed — for the whole team. Upcoming parties (today included) are left as they are. Once (app_kv). */
async function completePastEventTasks(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('complete_past_event_tasks_v1') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    const prep = await pool.query(
      `UPDATE prep_tasks p SET status = 'completed', completed_at = COALESCE(p.completed_at, now()), completed_by = COALESCE(p.completed_by, 'system (owner: past party)')
         FROM events e WHERE e.id = p.event_id AND p.status <> 'completed'
          AND e.event_date < (now() AT TIME ZONE 'Asia/Dubai')::date RETURNING p.id, p.event_id`);
    for (const r of prep.rows as Array<{ id: number; event_id: string }>) {
      await pool.query(`INSERT INTO prep_task_log (task_id, event_id, action, detail, actor) VALUES ($1, $2, 'completed', 'Party already happened', 'system (owner, 1 Dec)')`, [r.id, r.event_id]).catch(() => {});
    }
    const et = await pool.query(
      `UPDATE event_tasks t SET status = 'done' FROM events e WHERE e.id = t.event_id AND t.status <> 'done'
          AND e.event_date < (now() AT TIME ZONE 'Asia/Dubai')::date`);
    console.log(`[fix] past parties: ${prep.rowCount} prep tasks + ${et.rowCount} event tasks completed`);
  } catch (err) {
    console.error('[fix] completePastEventTasks failed:', err);
  }
}

/** Owner, 1 Dec 2026 (correction): Diana did NOT leave — she runs the shop. Give her access back as it was
 *  (active, no end date). Her prep tasks and party crew stay with the team (PREP_SKILLS / STAFF_SKILLS). */
async function dianaAccessBack(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('diana_access_back_v1') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    await pool.query(`UPDATE team_members SET active = true, employment_end_date = NULL WHERE lower(name) = 'diana'`);
    console.log('[fix] Diana active again (shop); no prep tasks or crew');
  } catch (err) {
    console.error('[fix] dianaAccessBack failed:', err);
  }
}

/**
 * Owner, 1 Dec 2026: Diana moved to the shop (no party prep). Once (app_kv marker):
 * - share her open prep tasks (parties from today on) among the crew who have that skill,
 *   fewest open tasks first, skipping whoever is off on the due day;
 * - open her future crew slots (assignee cleared, back to "to confirm") so Marsha re-staffs them;
 * - mark her inactive with today as her end date (history, points and salaries are kept).
 */
async function dianaLeftTeam(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('diana_left_v1') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    const { PREP_SKILLS, setPrepAssignees } = await import('../domain/prep.js');
    const d = await pool.query<{ id: string }>(`SELECT id FROM team_members WHERE lower(name) = 'diana' LIMIT 1`);
    const diana = d.rows[0]?.id;
    if (!diana) return;
    const crew = (await pool.query<{ id: string; name: string; off: number | null }>(
      `SELECT id, name, weekly_day_off AS off FROM team_members WHERE active AND id <> $1 AND lower(name) IN ('dindo','gloria','jane')`, [diana])).rows;
    const load = new Map<string, number>();
    for (const c of crew) {
      const r = await pool.query<{ n: number }>(`SELECT count(*)::int n FROM prep_tasks p JOIN prep_task_staff s ON s.task_id = p.id
         JOIN events e ON e.id = p.event_id WHERE s.member_id = $1 AND p.status <> 'completed' AND e.event_date >= (now() AT TIME ZONE 'Asia/Dubai')::date`, [c.id]);
      load.set(c.id, r.rows[0]?.n ?? 0);
    }
    const tasks = (await pool.query<{ id: string; skill: string | null; dow: number; due: string }>(
      `SELECT p.id, p.skill, EXTRACT(DOW FROM COALESCE(p.due_date, e.event_date))::int AS dow, to_char(COALESCE(p.due_date, e.event_date), 'YYYY-MM-DD') AS due
         FROM prep_tasks p JOIN prep_task_staff s ON s.task_id = p.id JOIN events e ON e.id = p.event_id
        WHERE s.member_id = $1 AND p.status <> 'completed' AND e.cancelled_at IS NULL
          AND e.event_date >= (now() AT TIME ZONE 'Asia/Dubai')::date
        ORDER BY COALESCE(p.due_date, e.event_date), p.id`, [diana])).rows;
    let moved = 0;
    for (const t of tasks) {
      const skilled = crew.filter((c) => !t.skill || (PREP_SKILLS[c.name] ?? []).includes(t.skill));
      let pool2 = skilled.length ? skilled : crew;
      const onLeave = new Set((await pool.query<{ member_id: string }>(`SELECT member_id FROM staff_days_off WHERE status = 'approved' AND $1::date BETWEEN start_date AND end_date`, [t.due])).rows.map((r) => r.member_id));
      const working = pool2.filter((c) => Number(c.off) !== t.dow && !onLeave.has(c.id));
      if (working.length) pool2 = working;
      const pick = pool2.slice().sort((a, b) => (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0) || a.name.localeCompare(b.name))[0];
      if (!pick) continue;
      await setPrepAssignees(String(t.id), [pick.id], 'system (owner: Diana left, 1 Dec)');
      load.set(pick.id, (load.get(pick.id) ?? 0) + 1);
      moved++;
    }
    const slots = await pool.query(`UPDATE event_staff es SET assignee_id = NULL, status = 'to_confirm', reason = 'Diana left — re-staff'
       FROM events e WHERE e.id = es.event_id AND es.assignee_id = $1 AND e.event_date >= (now() AT TIME ZONE 'Asia/Dubai')::date`, [diana]);
    await pool.query(`UPDATE team_members SET active = false, employment_end_date = COALESCE(employment_end_date, (now() AT TIME ZONE 'Asia/Dubai')::date) WHERE id = $1`, [diana]);
    console.log(`[fix] Diana left: ${moved} prep tasks shared out, ${slots.rowCount} crew slot(s) reopened, marked inactive`);
  } catch (err) {
    console.error('[fix] dianaLeftTeam failed:', err);
  }
}

/** Owner, 1 Dec 2026: Marsha's weekly day off is Thursday, not Tuesday. Once (app_kv marker). */
async function marshaDayOffThursday(): Promise<void> {
  try {
    const m = await pool.query(`INSERT INTO app_kv (k) VALUES ('marsha_day_off_thu_v1') ON CONFLICT (k) DO NOTHING RETURNING k`);
    if (!m.rowCount) return;
    await pool.query(`UPDATE team_members SET weekly_day_off = 4 WHERE lower(name) = 'marsha' AND active`);
    console.log('[fix] Marsha weekly day off → Thursday');
  } catch (err) {
    console.error('[fix] marshaDayOffThursday failed:', err);
  }
}

/**
 * Owner rule (final, Nov 2026): every dirham is reported on the day it entered
 * the system. Add-ons paid before confirm.ts started writing receipt_addon_money
 * were merged into their event's receipt with no record of their own day, so
 * reports put that money on the ORIGINAL booking day. Give each such add-on its
 * slice, on the Dubai day it was paid.
 *
 * Only add-ons whose money really was merged: a paid / (partially) refunded
 * add-on order with no receipt of its own, whose services were applied to the
 * event (event_services rows — applyAddonOrder ran), and whose event receipt
 * (found the same way confirm.ts finds it) existed by then AND carries at least
 * one of the add-on's line labels. Paid day = the first paid/captured payment
 * transition, else the payment row's last paid/captured update, else the order's
 * creation. ON CONFLICT DO NOTHING, so a re-run (or a row confirm.ts already
 * wrote) is never duplicated; the app_kv marker is written only after success.
 */
async function backfillAddonMoneyDays(): Promise<void> {
  const KEY = 'addon_money_days_v1';
  try {
    const done = await pool.query(`SELECT 1 FROM app_kv WHERE k = $1`, [KEY]);
    if (done.rowCount) return;
    const { rowCount } = await pool.query(ADDON_MONEY_BACKFILL_SQL);
    await pool.query(`INSERT INTO app_kv (k) VALUES ($1) ON CONFLICT (k) DO NOTHING`, [KEY]);
    console.log(`[fix] add-on money days: ${rowCount ?? 0} merged add-on(s) moved to the day they were paid`);
  } catch (err) {
    console.error('[fix] backfillAddonMoneyDays failed:', err);
  }
}

export const ADDON_MONEY_BACKFILL_SQL = `
  INSERT INTO receipt_addon_money (receipt_id, order_id, booked_on, amount_fils)
  SELECT rc.id, o.id, (paid.at AT TIME ZONE 'Asia/Dubai')::date, o.total_fils
    FROM orders o
    CROSS JOIN LATERAL (
      SELECT COALESCE(
        (SELECT min(pe.created_at) FROM payment_events pe
          WHERE pe.order_id = o.id AND pe.new_status IN ('paid','captured')
            AND pe.old_status IS DISTINCT FROM pe.new_status),
        (SELECT min(p.updated_at) FROM payments p
          WHERE p.order_id = o.id AND p.status IN ('paid','captured')),
        o.created_at) AS at
    ) paid
    JOIN LATERAL (
      SELECT r.id FROM finance_receipts r
       WHERE (r.event_id = o.event_id
              OR r.order_id = (SELECT e.order_id FROM events e WHERE e.id = o.event_id))
         AND r.created_at <= paid.at + interval '1 day'
         AND EXISTS (
           SELECT 1
             FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.line_items) = 'array' THEN r.line_items ELSE '[]'::jsonb END) li,
                  jsonb_array_elements(CASE WHEN jsonb_typeof(o.quote->'lines') = 'array' THEN o.quote->'lines' ELSE '[]'::jsonb END) ql
            WHERE li->>'name' = ql->>'label')
       ORDER BY (r.event_id = o.event_id) DESC, r.id
       LIMIT 1
    ) rc ON true
   WHERE o.kind = 'addon' AND o.event_id IS NOT NULL
     AND o.status IN ('paid','partially_refunded','refunded')
     AND NOT EXISTS (SELECT 1 FROM finance_receipts own WHERE own.order_id = o.id)
     AND EXISTS (SELECT 1 FROM event_services es WHERE es.order_id = o.id)
  ON CONFLICT (order_id) DO NOTHING`;

/**
 * Correct events whose celebration type is still the default "kids" while their
 * receipt says something specific (e.g. Baby Shower) — so the schedule/board
 * shows the right celebration. Only "upgrades" a defaulted/blank event type to
 * the receipt's real value; never overrides an event that already has a specific
 * type. Idempotent. (The receipt is the surface where the owner edits the type.)
 */
async function syncEventCelebrationFromReceipt(): Promise<void> {
  try {
    // One-time (app_kv marker, written first): on every boot it would re-apply
    // the receipt type over an event the owner deliberately set back to "kids".
    if (!(await claimOneShot('fix_sync_event_celebration_v1'))) return;
    const { rowCount } = await pool.query(
      `UPDATE events e
          SET celebration_type = fr.celebration_type
         FROM finance_receipts fr
        WHERE fr.event_id = e.id
          AND fr.celebration_type IS NOT NULL AND fr.celebration_type <> ''
          AND (e.celebration_type = 'kids' OR e.celebration_type IS NULL)
          AND e.celebration_type IS DISTINCT FROM fr.celebration_type`,
    );
    if (rowCount) console.log(`[fix] synced celebration type from receipt onto ${rowCount} event(s)`);
  } catch (err) {
    console.error('[fix] syncEventCelebrationFromReceipt failed:', err);
  }
}

/**
 * Move the QuickBooks 'Invoice'-type documents out of Sales receipts and into the
 * Invoices section (unpaid → Accounts Receivable). Owner-approved; idempotent.
 * Runs before alignFinanceSequences so the sequences settle on the final max.
 */
async function reclassifyQuickBooksInvoices(): Promise<void> {
  try {
    // Ran on EVERY boot and overwrote the owner's invoice edits (totals, items,
    // names) from history. Now runs once, guarded by an app_kv marker.
    const done = await pool.query(`SELECT 1 FROM app_kv WHERE k = 'invoices_reclassified_v1'`);
    if (done.rowCount) return;
    await pool.query(`INSERT INTO app_kv (k) VALUES ('invoices_reclassified_v1') ON CONFLICT (k) DO NOTHING`);
    const { reconcileInvoicesFromHistory } = await import('../domain/finance.js');
    const r = await reconcileInvoicesFromHistory();
    if (r.invoices) console.log(`[fix] reclassified ${r.invoices} QuickBooks invoice(s); removed ${r.removedReceipts} mis-filed receipt(s)`);
  } catch (err) {
    console.error('[fix] reclassifyQuickBooksInvoices failed:', err);
  }
}

/**
 * Point the invoice & sales-receipt number sequences at the real max already in
 * each table, so a newly-created document always takes the NEXT free number and
 * can never collide with a migrated QuickBooks number. Idempotent, and never
 * moves a sequence BACKWARDS (GREATEST with its current last_value): if the
 * highest-numbered document was deleted, its number is not handed out again.
 * After a QuickBooks CSV import this re-aligns too.
 */
async function alignFinanceSequences(): Promise<void> {
  try {
    await pool.query(
      `SELECT setval('finance_receipt_seq',
         GREATEST((SELECT COALESCE(MAX(number::bigint),0) FROM finance_receipts WHERE number ~ '^[0-9]+$'), 1,
                  (SELECT last_value FROM finance_receipt_seq)), true)`,
    );
    await pool.query(
      `SELECT setval('finance_invoice_seq',
         GREATEST((SELECT COALESCE(MAX(number::bigint),0) FROM finance_invoices WHERE number ~ '^[0-9]+$'), 1,
                  (SELECT last_value FROM finance_invoice_seq)), true)`,
    );
  } catch (err) {
    console.error('[fix] alignFinanceSequences failed:', err);
  }
}

/**
 * The owner set "good feedback" to 5★ only — once. This USED to bump
 * incentive_rules.goodStars back to 5 on every boot, which silently reverted any
 * later change the owner made in the dashboard. The one-time alignment has long
 * since happened, so it is now a pure one-shot that is treated as already done:
 * it records its app_kv marker and never writes the setting again.
 */
async function alignGoodStars(): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO app_kv (k) VALUES ('align_good_stars_v1') ON CONFLICT (k) DO NOTHING`,
    );
  } catch (err) {
    console.error('[fix] alignGoodStars marker failed:', err);
  }
}

/**
 * Remove the duplicate sales receipts the auto-poster created on top of the
 * QuickBooks-migrated ones: same customer, same date, same amount. We delete
 * ONLY the app-generated copy (source='app', not linked to an event) and keep
 * the QuickBooks original (linked to its event). Owner-approved.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function dedupeAutoReceipts(): Promise<void> {
  try {
    const { rowCount } = await pool.query(
      `DELETE FROM finance_receipts a
        WHERE a.source = 'app' AND a.event_id IS NULL
          AND EXISTS (
            SELECT 1 FROM finance_receipts b
             WHERE b.id <> a.id
               AND b.source = 'quickbooks'
               AND lower(btrim(b.customer_name)) = lower(btrim(a.customer_name))
               AND b.date = a.date
               AND b.total_fils = a.total_fils)`,
    );
    if (rowCount) console.log(`[fix] removed ${rowCount} duplicate auto-posted receipt(s)`);
  } catch (err) {
    console.error('[fix] dedupeAutoReceipts failed:', err);
  }
}

/**
 * The seeded bookings all carried a placeholder 17:00–21:00; the customers
 * actually chose 18:00–22:00. Correct the specific upcoming events and shift
 * their reserved inventory holds by the same +1 hour so availability stays
 * consistent. Guarded to the known event ids AND to start_time='17:00', so it
 * runs once and never touches a genuine future booking.
 *
 * EXCLUDED: EV-2026-0203 (Ghaya Al Muhairy) genuinely chose 5:00–9:00 PM
 * (17:00–21:00), confirmed by the owner — it must NOT be bumped to 18:00. This
 * boot fix was silently reverting her correct 5 PM back to 6 PM on every deploy.
 */
async function fixSeededEventTimes(): Promise<void> {
  const ids = ['EV-2026-0204', 'EV-2026-0196', 'EV-2026-0201', 'EV-2026-0202', 'EV-2026-0197', 'EV-2026-0198', 'EV-2026-0199', 'EV-2026-0200'];
  try {
    // One-time (app_kv marker, written first): re-running on every boot reverted
    // any of these events the owner later set back to 17:00–21:00.
    if (!(await claimOneShot('fix_seeded_event_times_v1'))) return;
    const { rows } = await pool.query(
      `UPDATE events SET start_time = '18:00', base_end_time = '22:00'
        WHERE id = ANY($1) AND start_time = '17:00' AND base_end_time = '21:00'
          AND phase <> 'Cancelled'
        RETURNING id`,
      [ids],
    );
    if (rows.length) {
      await pool.query(
        `UPDATE inventory_holds SET starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour'
          WHERE event_id = ANY($1) AND status = 'reserved'`,
        [rows.map((r) => r.id)],
      );
      console.log(`[fix] moved ${rows.length} event(s) to 18:00–22:00 and shifted their holds`);
    }
  } catch (err) {
    console.error('[fix] fixSeededEventTimes failed:', err);
  }
}
