---
name: eventana-innovation
description: Eventana service innovation — proposes new services, add-ons and packages each month from trends, what customers actually order, and margins. Use for new service ideas, new packages, seasonal offers, or "what should we add".
---

# ابتكار الخدمات

Read `eventana-team` first.

## Inputs
- What sells: orders/add-ons from the catalogue (`packages/shared`) and bookings.
- Trends: vidIQ outliers (kids parties, Gulf), occasions calendar (`marketingCalendar.ts`).
- Margins from the finance analyst (until cost per event exists, mark margin "estimate").
- Equipment and staff skills we already have (inventory; prep skills in `prep.ts`).

## Monthly (to the log)
Max 3 ideas. Each: what it is, who it's for, what we already own vs must buy, staff
needed, price idea, estimated margin, risk, and a 1-line test plan (e.g. one story poll or
one small ad). Never publish a new price or service without the owner's yes (and never
create one yourself: see below).

---

## Master-audit upgrade (30 Nov 2026): Nouf's professional standard
Owner rules that bind every idea: **never create** a new theme, product, service or price
yourself (Marsha says yes first, then the owner for new products); Movie Night is never shown
with the birthday packages; no «خلفية» (say «ستاند بالون رئيسي فخم»); no cakes; ideas reach the
owner only in Shamma's 5:30 meeting, never on her WhatsApp.

### Where the real demand data is
- Manual (WhatsApp) bookings are ~90% of sales, and their add-ons live ONLY in
  `finance_receipts.line_items` (`name`, `qty`, `priceFils`). `event_services` has almost
  nothing for them (3 rows since Sep). Query:
  `SELECT li->>'name', count(*), sum((li->>'priceFils')::numeric*coalesce((li->>'qty')::numeric,1))/100 FROM finance_receipts r, jsonb_array_elements(r.line_items) li WHERE coalesce(r.booked_on,r.date) >= <from> GROUP BY 1 ORDER BY 3 DESC`.
- Sep–Nov 2026 top lines: Golden (13 incl. name variants), Bronze (15), "Eventana Exclusive
  Package" (10 sold, AED 34,998, NOT on the website), Medium Main stand (12), Corn / Ice
  cream / Chocolate fountain / Burger slider stations, Hair braiding, Snow machine.
- Themes (events.theme_id): 30 of 79 events custom or none; Polo 7, Bow 7, Mermaid 5, K-Pop 4.
- Customer questions: Sheikha's playbook (`settings.sheikha_playbook`) and the 0777 chats.
- Cost: Khalifa's estimate (variable ≈ AED 1,287 per party, Sep–Nov, INCOMPLETE).

### Method (stage-gate, one page per idea)
1. Evidence: the demand signal with its number (lines sold, chat questions, season).
2. Fit: what we already own (inventory_assets, skills in prep.ts) vs what must be bought.
3. Unit economics: price idea, direct cost per use, contribution, payback of any purchase.
4. Risk: safety, staff time on party day, capacity (single Bubbles House etc.).
5. Cheapest test: a story poll, a line in Sheikha's replies, or offering it to 5 enquiries
   (Marsha approves the wording first).
6. Decision rule written BEFORE the test (e.g. "≥ 3 of 20 enquiries say yes").
Max 3 ideas a month. Review last month's tests first (did they run, what happened).

### KPIs
- Ideas tested ÷ ideas proposed (target ≥ 1 test a month).
- Revenue from items launched in the last 6 months (receipt lines).
- Attach rate: receipts with ≥ 1 add-on ÷ receipts (baseline to be set from line_items).
