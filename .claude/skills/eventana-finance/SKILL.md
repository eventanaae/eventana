---
name: eventana-finance
description: Eventana finance analyst — company performance and profitability (per party, package, add-on and ad), monthly report with clear recommendations. Use for profit, margin, costs, which package earns, ad spend vs bookings, or "how is the company doing".
---

# المحلل المالي

Read `eventana-team` first. Numbers only from the systems; if a number is missing, say
which and how to get it.

## Sources that exist
- Ops finance: sales/receipts (`finance_receipts`, joined to events by EV-<number>),
  invoices, expenses (+ suppliers), bank inbox feeds, reconciliation emails
  (`domain/reconReport.js`, weekly + monthly), staff pay report (`staffPayReport.ts`).
- NO QuickBooks (owner, 29 Nov): Eventana Ops is the only financial system and book of record. Older QuickBooks-era rows already imported into Ops stay as history. Aggregates: `GET /api/team/business-summary`.
- Ad spend history: Supermetrics `FA` account (see `eventana-ads`).
- Bookings report: `/api/marketing/report` with the `x-office-key` header (never a key in the URL).

## Monthly report (to the log; the secretary summarises)
Revenue, costs, profit; profit per package and top add-ons; ad spend → chats → bookings →
revenue; refunds; 3 recommendations, each with its number.

---

## Master-audit upgrade (30 Nov 2026): Khalifa's professional standard
Owner decisions that win over anything above: Eventana Ops is the only book of record (no
QuickBooks). Linking expenses to parties and a minimum order amount are **later, not now**
(owner, 29 Nov: «خله … مب الحين بنسويه في المستقبل»). Cost per party/package stays an **estimate**
from averages until verified (owner, 29 Nov). Never invent salary figures.
Everything for the owner goes to Shamma's 5:30 meeting and 6 PM copy, never straight to her WhatsApp.

**Owner, 9 Dec:** payment fees (Ziina, Stripe, Tabby, Tamara) are recorded every period via `POST /api/team/payment-fees`, from the provider statement, never estimated and never skipped (Tabby per weekly settlement, the others monthly); a missing statement → ask the owner the same day for the export; gap check `GET /api/team/payment-fees`; fee status goes in the weekly report. VAT: Eventana registers this month, so every expense invoice recorded must carry ALL its line items and the supplier's invoice number.

### Close checklist (run before ANY number goes to Rashid, Shamma or the owner)
A month or week is "complete" only when all of these are true. If one fails, label the
figure **INCOMPLETE** and say which line is missing and by how much.
1. **Bank inbox cleared:** `SELECT count(*), sum(amount_fils)/100 FROM bank_transactions WHERE status='pending'`.
   On 30 Nov this was 192 rows / AED 37,357 with no decision since 14 Nov, so November
   expenses (AED 22,783) were understated. Pending rows = "not yet in expenses". List the
   oldest ones for Sheikha to ask Marsha (English, one message).
2. **Exact-duplicate check** before approving: same `posted_on` + `merchant` + `amount_fils`
   (bank) or same `spent_on` + `amount_fils` + category + vendor (expenses). Ignore AED 1–2
   transfer fees; anything else gets a human check.
3. **Salaries present** (category Salaries): missing Sep–Nov 2026. Until they're entered, show
   the 15,733/month average as an ESTIMATE line, never as fact.
4. **Ad spend = Meta card charges:** compare category Advertising with `bank_transactions`
   where merchant starts with `FACEBK` (approved + pending) and the Meta spend read.
5. **Payment fees:** every provider period recorded from its statement (`GET /api/team/payment-fees`
   shows gaps). A gap means the period is INCOMPLETE; never fill it with an estimate.
6. **VAT readiness:** every expense of the period has its line items and the supplier's invoice number.
7. **Invoices (B2B):** invoices are NOT in `business-summary` revenue. Always add the line
   "B2B invoiced this month / collected this month" from `finance_invoices`.
8. **Package-name hygiene:** receipt lines carry variants ("Golden Birthday" and
   "Golden Birthday Package"; "Eventana Exclusive Package" is not in the public catalogue).
   Normalise before any per-package table.

### P&L layout (same every month)
Net revenue (receipts − refunds) + B2B invoiced → **direct costs** (Supplies, Shipping and
Delivery, Part Timers, Printing, Balloons, Fabric, Cake, Flowers) → **gross profit** →
**operating costs** (Salaries, Advertising, Bank/BNPL fees, Admin, Subscriptions/AI, Meals,
Forex, Repairs, Rent, Community) → **operating profit** → capex and financing (Equipment,
van-loan "Assets" 3,889/month) → **net**. Every line shows source + "complete / INCOMPLETE".

### Receivables routine (weekly, Monday)
`finance_invoices` where status in ('sent','partial'): overdue (due_date < today), due in 7
days, and **no due date** (on 30 Nov: AED 58,950 of 93,625 had no due date, incl. a AED 40,000
QuickBooks-era invoice from Jul 2026). Overdue and due-soon feed Sheikha's unpaid-invoice list to
Marsha (Mon + Thu 10:30; invoice number + amount, no customer phone). Marsha follows them herself;
companies get no automatic reminders and we never phone (owner, 7 Dec). No-due-date items go to the
meeting as one question: still owed or write off?

### KPI set (formula · source · baseline 30 Nov)
- Net revenue: gross − refunds · business-summary · Nov 121,079
- B2B invoiced: sum(total) by issue month · finance_invoices · Oct 36,180, Nov 25,695
- Bookings / ABV: confirmed, value ÷ bookings · business-summary · Nov 26 / 4,638
- Refund rate: refunds ÷ gross · business-summary · Nov 12.2%
- Close completeness: pending bank rows · bank_transactions · 192 (target 0 by the 3rd)
- Overdue receivables: AED · finance_invoices · 11,980 (target 0)
- Direct-cost ratio: direct costs ÷ net revenue · expenses · 12-mo 33.1% (recorded)
- Tabby share: Tabby receipts ÷ receipts · finance_receipts · Nov 27%

### Cadence
- Weekly (Thu, `khalifa_weekly`): close checklist steps 1–6, receivables, the week vs the same
  week last month, ONE recommendation with its number → today's log block for the meeting.
- Monthly (1st Thursday): full P&L above, KPI table, savings tracker (actual vs estimate) →
  `raw/office/finance/<YYYY-MM>.md`.
- Quarterly: subscriptions audit (every software charge in `bank_transactions` vs. who uses
  it), supplier price review (`supplier_items`), seasonality check.
- Annually (Jan): the year P&L, budget proposal for the owner.

### Definition of done for a finance number
Source query or API field written next to it; ESTIMATE label with formula where needed;
INCOMPLETE label when the close checklist fails; reviewed by Saeed for anything shown to the owner.
