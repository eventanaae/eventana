# Systems audit: Eventana Ops, the CEO dashboard and the Virtual Office (directive §17)

Audit run 30 Nov 2026. Read-only.
- Code: `origin/main` c98cafea. The Ops dashboard is `apps/dashboard`, not `apps/ops`.
- Virtual Office: the artifact 7973b208-e228-40f9-b50c-007464a6231c (files, DB rules, DB contents) and `raw/office/index*.html`.
- Numbers were recomputed with read-only SQL and one read-only Windsor pull.

## 1. Inventory

**Ops dashboard (`apps/dashboard/src`, 45 .tsx files, ~16,300 lines):**
- 29 views are routed in `App.tsx:278–313`. 26 appear in the NAV (`App.tsx:64–91`) or the mobile Menu (`views/Menu.tsx:9–`).
- The views:
  - Home
  - My Tasks/Tasks
  - Events
  - Driver Schedule
  - Inventory
  - Updates (Alerts)
  - Finance hub
  - Customers
  - Products
  - Vendors
  - New Order (WhatsApp order + payment link)
  - Marketing
  - AI Studio
  - Story Studio
  - Leads (+ ad performance)
  - Discount Codes
  - Team
  - Leave
  - The Week
  - Part-timers & Drivers
  - CEO Dashboard
  - Reports & Audit
  - Settings
  - Profile
  - Feedback (which holds Google Reviews)
  - Theme Backfill

**CEO dashboard:** `views/Ceo.tsx` (504 lines). It reads `GET /api/admin/ceo` (`routes/admin.ts:4221`) and `webFunnel`.

**Virtual Office:**
- The live `index.html` (100,550 bytes) matches `raw/office/index.html` (100,004 bytes). A line diff shows only the publish skeleton added.
- DB rules: `meetings`, `team` and `staff` are readable by viewers and writable by the owner; `inbox` is owner-only. Capabilities: db, dictation, sample, tts.
- The page reads `meetings/today`, `staff/status` and `team/today` live, and writes to `inbox` (the owner's replies).

## 2. Findings (each verified)

| # | Area | Finding | Evidence | Severity | Fix / owner |
|---|---|---|---|---|---|
| S1 | CEO vs ledger vs Meta | **November ad spend has four different values.** | Ledger (`expenses`, Advertising, bank): **AED 795.14** (2 rows). Meta via Windsor, 1–29 Nov: **AED 1,902.80** ("traffic test" campaign 1,107.48 plus the WhatsApp campaign 795.32). Office floor Hamdan status (28 Nov): "1,796 of 2,000". Executive review (28 Nov): 1,824. The Meta "traffic test" campaign spend (1,107.48) is not in the ledger. `/api/admin/ad-performance` and `business-summary` both use the ledger, so cost per booking and ROAS are understated about 2.4×. | High (money decisions) | Khalifa: book the Meta invoices monthly. Hamdan: show the Meta figure with its source label. Code: show both, labelled. Also: Meta spend was **1,902.80 by 29 Nov against the owner's AED 2,000 cap**. |
| S2 | CEO tables | "Manual bookings AED 0" is mostly fixed (comment `admin.ts`, task 12). One gap remains. | SQL, Sep–Dec: 79 live events and **7 with 0 revenue**. All 7 have a paid order of AED 0 and receipts of AED 0, except event …0261: its order is AED 0 but its receipt is **AED 600**. CEO shows 0; Finance shows 600. | Low | Khalifa / Dhiab: align the order total with the receipt. |
| S3 | CEO vs Finance | CEO revenue and receipts use different bases, with no label. | Nov: CEO, by event month from orders: **106,671.60**. Receipts, by receipt date: gross **126,610.10**, net of refunds **109,820.60**. | Medium | Label the basis on each card ("by party date" vs "by money-in date"). |
| S4 | Run health | `escalate=false` on all 23 jobs, so a missed run alerts no one. | `ai_jobs` query; health JSON | High | Approval: `POST /api/team/jobs/:key` |
| S5 | Run health | `POST /api/team/runs` dropped `source`, so the runner's and the old chat's runs looked the same. | ids 399 and 443 carry runner deliverables but `source=chat-task` | Medium | **Fixed, PR #196** |
| S6 | Run health | No cost per run. | `cost_usd` NULL on all 27 rows | Medium | Prompts must send `costUsd`. Record the session cost. |
| S7 | Sweeps | One failing Sheikha brief skipped the customer queue and both offers. | `reconcile.ts` old line 402 | High | **Fixed, PR #196** |
| S8 | Virtual Office | **Staff status is stale.** | `staff/status.updatedAt` = 2026-11-28T16:06Z (about 38 h old at audit time). Several prompts tell staff to update it, but none did on 29 Nov. | Medium | The 17:12 Shamma task writes it, or the API serves it from `ai_runs`. |
| S9 | Virtual Office | **The GM «راشد» is not on the floor at all.** | No "rashid"/«راشد» in `index.html`; not a key in `staff/status` (14 people). | Medium | Add a desk and status, keeping the design (Sultan). |
| S10 | Virtual Office | Hessa is still shown working ("7 enquiries…"). | `staff/status.people.hessa`. Owner paused her on 29 Nov. | Low | Show her as paused. Don't restore her role. |
| S11 | Virtual Office | The meeting doc is overwritten after the meeting. | `meetings/today` written by the 17:25 old-chat run (id 406), then by the runner at 17:53 (id 443, `db_op set`). | Medium | Keep one writer (the runner). Disable the duplicate or switch to `update`. |
| S12 | Virtual Office | `team/today` syncs once a day only. | `syncedAt` 2026-11-29T13:13:36Z | Low | Sync from the runner as well. |
| S13 | Virtual Office | 5 old page versions sit beside the live one. | `index_2d`, `index_css3d`, `index_v13`, `index_v17`, `index_all_businesses` (28 Nov) | Low | Keep them as an archive and mark the live one in a README. Nothing deleted. |
| S14 | Ops | Two routed views can't be reached. | `kpis` (Performance) and `shop`: no `go('kpis')`/`go('shop')` anywhere; not in NAV or Menu | Low | Link Performance from Profile, or remove the route. |
| S15 | Ops | The same page has different names. | NAV says "Vendors" (`App.tsx:73`); Menu says "Suppliers" (`Menu.tsx:18`) | Low | Use one name. |
| S16 | Ops / Reviews | Google review replies have stopped. | OAuth `invalid_grant` (`ai_runs` id 3; floor dhiab status) | Medium | Owner or Marsha re-signs in from Settings (manual). |
| S17 | Ops | Finance has no salaries for Sep–Nov, and no expense is linked to a party. | Owner-update dry run (Khalifa's salaries item); exec review: 0 of 1,274 linked | High | Khalifa (owner task 69). The owner chose to keep costs shared for now; no change proposed. |

## 3. Numbers recomputed

| Number | Where shown | Recomputed | Result |
|---|---|---|---|
| Confirmed bookings 1–6 Dec | Sheikha dry test | SQL on events, orders and receipts | 8 bookings, AED 41,414 (orders = receipts) ✅ |
| Bronze quote, Dubai, 20 kids | `/api/quote` | Catalogue: 3,599 + delivery 280 | AED 3,879 ✅ |
| Nov ad spend | business-summary | SQL on expenses | 795.14 ✅ (matches the API), but ≠ Meta 1,902.80 ❌ |
| Offer blast audience | the 10:05 task text says "everyone" | eligibility SQL | 621 eligible; 60 classified; 33 will be sent ❌ |
| Waiting customers | `/api/team/waiting-customers` | n/a | 5 |

## 4. Not accessible or not checked

- The CEO screen rendered in a browser. It needs an owner login, so the code and SQL were checked instead.
- Render environment values, e.g. `RECONCILE_INTERVAL_MS` and the instance plan.
- QuickBooks and Zoho.
