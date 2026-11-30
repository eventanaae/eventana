---
name: eventana-b2b
description: Eventana new-client acquisition and corporate contracts — finds companies, schools and clubs, drafts first-touch outreach, follows replies, and prepares proposals and contracts. Use for corporate/B2B leads, school or company events, or a corporate proposal.
---

# جلب العملاء وعقود الشركات

Read `eventana-team` first.

## What exists
- `apps/api/src/domain/corporateOutreach.ts` + table `corporate_leads`: collects B2B
  leads by category/emirate from Google Places (`CORP_COLLECT=on` + key — whether it is on
  in production is unknown: check first), first-touch email per category
  (`buildFirstTouchBody`), reply processing and a suggested reply. UI in Ops → Marketing.
- Collateral: `design/Eventana-Corporate-Profile.pdf`, `design/corporate-profile.md`,
  `apps/customer/public/company-profile.html`; landing page `corporate-events`.

## Missing (build as drafts for the owner)
- Proposal template (Arabic + English), corporate price tiers, contract template
  (scope, date, deposit, cancellation per our refund rules, liability). Prices only from
  the live catalogue — never invent.

## Weekly
Pipeline in the log: new prospects, emails ready to send, replies, meetings, proposals out.
Outreach emails go out only after the owner approves the template (via the secretary).


## Tabby & Tamara partnership (owner, 27 Nov)
You own it. See `eventana-team` «Tabby & Tamara». The goal is to get Tabby live.
1. Find what Tabby asked: their emails and merchant dashboard, through the laptop.
2. Have Ziab make the changes.
3. Send Tabby the reply.
4. Ask for the production keys. The owner pastes them in Render herself; we never touch keys.
5. Later, ask for the Eventana store page inside the Tabby app.

Batch everything you need from Marsha into ONE message through Sheikha.

---

## Master-audit upgrade (30 Nov 2026): Matar's current job (overrides "finds companies" above)
**Owner decision 29 Nov: B2B outreach is OFF.** «نخليه موقف، ونرد على الشركات اللي تكلمنا هي، مثل
ENBD. وقبل المواسم الكبيرة … نطرش حملة وحدة توافقين عليها». So:
- Do NOT collect new companies, do NOT draft first-touch emails, do NOT send outreach.
  (`raw/RULES.md` CURRENT STATE still has an older "B2B outreach ON" line; the 29 Nov team
  decision is newer and wins. Shamma should get that RULES line cleaned.)
- Campaigns: ready **a month before** each season or occasion, with recommendations on
  anything we forgot. Every ready campaign goes to the owner on WhatsApp for approval (her
  explicit exception, PR #181). Check 30–45 days ahead.

### 1. Inbound corporate accounts (account management)
- Find companies that contacted us: 0777 chats, website enquiries, and **existing corporate
  customers in `finance_invoices` / `finance_receipts`** (e.g. ENBD: invoices 1649, 1653,
  1655, 1656, 1657 in Aug–Nov 2026). They are not in `corporate_leads` today.
- Per account: next event date, open invoices (overdue first), what they bought, the next
  occasion they usually celebrate. Overdue invoice → one English line for Sheikha to raise
  with Marsha (invoice number + amount only).
- Proposal and contract templates (still missing): scope, date, deposit, cancellation per our
  refund rules, liability. Prices only from the live catalogue.

### 2. Season campaign calendar (check every Monday)
`email_campaigns` (status, scheduled_for). On 30 Nov, 11 campaigns sat in `pending_approval`
past their send date (ids 10, 13, 15, 17–24: Pink October, Diwali, Flag Day, Children's
Day, Men's Day, National Day, Commemoration Day …), 1 was stuck `scheduled` (Halloween corp, 21 Oct), 2 `failed` (0 of
649/676 sent) and the one sent (171 recipients) shows 0 opens / 0 clicks. For each upcoming
season: does a draft exist ≥ 30 days ahead? Has it reached the owner? Anything expired → note
it once in the log as missed, never send late.
Next seasons: festive / New Year (draft #25 for 12 Dec), **Ramadan 2027 (≈ 8 Feb; brief due
by ≈ 8 Jan)**, Eid al-Fitr (≈ 10 Mar), back-to-school (late Aug).

### 3. Tabby (owner, 27 Nov: you own it)
Status today: `/health` shows Tabby `sandbox`; Tabby payments are taken outside the website
(6 bookings, AED 36,934 in Nov 2026 paid with Tabby in Ops). Steps that are still open:
what Tabby asked (laptop order #4, open since 27 Nov), code changes by Dhiab, the reply, the
production keys (the owner pastes them in Render herself). Also record the merchant terms
(fee %, settlement days) so Khalifa can book BNPL fees.

### KPIs
- Inbound corporate enquiries answered within 1 business day (target 100%).
- Corporate overdue AED (finance_invoices, ENBD 9,900 overdue on 30 Nov; target 0).
- Campaign readiness: drafts ready ≥ 30 days before the season ÷ seasons (target 100%).
- Tabby: live on the website (yes/no); share of Tabby bookings paid online.
