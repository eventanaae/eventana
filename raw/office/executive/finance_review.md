# Eventana Executive Management Review: Finance (خليفة)

**Prepared by:** «خليفة», finance analyst · **Date:** 28 Nov 2026 (Dubai) · **Status:** read-only analysis; nothing was changed, sent or committed.
**Owner-language note (RULES.md, "MAIN RULE"):** this English file is for the review. The owner gets a short Gulf-Arabic version before she reads anything from it.

## 0. Sources, conventions and limits

| Ref | Source | What it gives |
|---|---|---|
| **[J]** | `raw/office/executive/business_summary_2026-11-29.json` (generatedAt `2026-11-28T20:07Z`, window `2025-12-01` → `2026-12-01`, AED) | All verified numbers below. Field paths are written as `monthly[YYYY-MM].…` or `totals.…` |
| **[A]** | `raw/office/audit/2026-11-28_مراجعة_الأنظمة_والواتساب.md`, appendix *finance_ops_growth* §1 | How the ledgers are built (code-level) |
| **[R]** | `raw/office/recovery/2026-11-29_recovery_plan.md` §7 | AI-office model cost (US$1,781 cumulative since 22 Oct; ~US$1,200–1,500/month now; target ~US$60–100/month) |
| **[W]** | Windsor read of Meta Ads, 28 Nov (supplied by the main chat) | November live Meta spend: **AED 1,824** |
| **[FX]** | AED/USD peg 3.6725 | US$ → AED conversion |

- **QuickBooks:** I tried the QuickBooks connector read-only (`company_info`). It was refused with "needs you to sign in again", so **no QuickBooks figures are in this review**. The owner has to re-authorise the Intuit QuickBooks connector in claude.ai connector settings before a reconciliation can run.
- **November is partial:** month-to-date up to the generation time (about 28 of 30 days).
- **Two systems are mixed in the 12 months:** Dec 2025 – Aug 2026 revenue is mostly **migrated QuickBooks history** (`monthly[*].revenue.byChannel.quickbooks`), and Sep – Nov is **live Ops** (dashboard/app/manual). Expenses come from the QuickBooks sync until **28 Sep 2026** (`dataQuality[8]`) and from Ops (manual + bank inbox) after that. Trends that cross Aug/Sep compare two different capture methods.
- Every estimate is marked **ESTIMATE**, with its formula.

---

## 1. Verified financial assessment

### 1.1 Monthly revenue, expenses and simple margin
"Recorded surplus" = `revenue.netAed − expenses.totalAed`. This is a cash-style surplus. It is **not** profit (see 1.6).

| Month | Gross rev | Refunds | Net rev | Expenses (recorded) | Recorded surplus | Margin | Bookings | Avg booking value |
|---|---|---|---|---|---|---|---|---|
| 2025-12 | 62,022 | 0 | 62,022 | 59,613.90 | 2,408.10 | 3.9% | 13 | 4,770.92 |
| 2026-01 | 103,454 | 0 | 103,454 | 43,894.89 | 59,559.11 | 57.6% | 23 | 4,498.00 |
| 2026-02 | 69,276 | 0 | 69,276 | 66,709.61 | 2,566.39 | 3.7% | 15 | 4,618.40 |
| 2026-03 | 28,857 | 0 | 28,857 | 33,669.73 | **−4,812.73** | −16.7% | 9 | 3,206.33 |
| 2026-04 | 100,543 | 0 | 100,543 | 55,465.50 | 45,077.50 | 44.8% | 23 | 4,371.43 |
| 2026-05 | 56,306 | 0 | 56,306 | 90,439.14 | **−34,133.14** | −60.6% | 14 | 4,021.86 |
| 2026-06 | 56,854 | 0 | 56,854 | 52,191.78 | 4,662.22 | 8.2% | 15 | 3,790.27 |
| 2026-07 | 101,297 | 0 | 101,297 | 73,598.18 | 27,698.82 | 27.3% | 34 | 2,979.32 |
| 2026-08 | 55,133.99 | 0 | 55,133.99 | 39,681.47 | 15,452.52 | 28.0% | 14 | 3,851.71 |
| 2026-09 | 72,126 | 0 | 72,126 | 55,445.63 | 16,680.37 | 23.1% | 21 | 3,434.57 |
| 2026-10 | 110,525 | 2,599.50 | 107,925.50 | 36,192.48 ⚠ | 71,733.02 ⚠ | 66.5% ⚠ | 29 | 3,669.86 |
| 2026-11 (MTD) | 132,689.20 | 16,789.50 | 115,899.70 | 22,783.18 ⚠ | 93,116.52 ⚠ | 80.3% ⚠ | 25 | 4,616.03 |
| **12 months** | **949,083.19** | **19,389** | **929,694.19** | **629,685.49** | **300,008.70** | **32.3%** | **235** | **3,942.49** |

Sources: `monthly[m].revenue.{grossAed,refundsAed,netAed}`, `monthly[m].expenses.totalAed`, `monthly[m].bookings.{confirmed,avgBookingValueAed}`, `totals.*`.

**⚠ October and November expenses are incomplete, so the 66–80% margins are not real.** Evidence from [J]:
- `Salaries` appears every month Dec–Aug (AED 12,400–17,500). Sep has none, Oct has AED 1.05 and Nov has none (`monthly[2026-09..11].expenses.byCategory`).
- `Payments/Bank fees` were AED 1,665–3,224 a month Dec–Sep. They fall to **AED 94.38 (Oct)** and **AED 144.57 (Nov)**.
- `Stationery and Printing` is AED 0 in Oct and AED 24.60 in Nov, against AED 2,245–6,297 in the other months.
- Part-timer and driver payouts of **AED 14,800 in Oct** (`monthly[2026-10].staffPay.payoutsAed`) sit against only AED 1,701.05 in staff expense categories. Per `dataQuality[10]`, payouts are not posted to expenses automatically.
- Recorded November ad spend is AED 795.14 (`monthly[2026-11].marketing.adSpendAed`), but Meta live spend is AED 1,824 [W].

**More reliable baseline, Dec–Sep (10 months, QuickBooks-sync era):** net revenue AED 705,868.99, expenses AED 570,709.83, so the surplus is **AED 135,159.16, a 19.1% simple margin**. That is an average of **AED 70,587 revenue and AED 57,071 expenses a month**.

**Normalised October (ESTIMATE):** recorded 36,192 + salaries 15,733 (Dec–Aug average, 141,600 ÷ 9) + bank fees 2,221 (Dec–Sep average 2,315 − 94) = **≈ AED 54,146 (low)**. Adding the unposted payouts (14,800 − 1,701 = 13,099) and printing (≈ 3,867, the Dec–Sep average) gives **≈ AED 71,112 (high)**. The Oct margin is then **≈ 34–50%** (ESTIMATE). That is still the strongest month, but not 66%.

### 1.2 Best and worst months; seasonality
- **Best by net revenue:** Nov 115,899.70 (MTD; ESTIMATE full month ≈ 115,899.70 × 30/28 ≈ 124,178), Oct 107,925.50, Jan 103,454, Jul 101,297 and Apr 100,543.
- **Worst:** Mar 28,857 (the only month below expenses apart from May), then Aug 55,134, May 56,306 and Jun 56,854.
- **Worst recorded surplus:** May (−34,133). Expenses that month were AED 90,439, including Equipment 12,262 and Supplies 24,762 (`monthly[2026-05].expenses.byCategory`). That was a buying month, not a sales collapse.
- **Seasonality (hypothesis, one year of data only):** there is a dip in March, which may line up with Ramadan 2026 (approx. 18 Feb – 19 Mar), and a soft summer (May, Jun and Aug at about 55–57k), with a July spike (34 bookings). Strength runs Oct → Jan. A single year cannot confirm a seasonal pattern; this has to be re-tested after Dec 2026.
- **Momentum:** Oct + Nov net revenue (223,825) is **58.6% above** Dec 2025 + Jan 2026 (165,476). Part of this may come from the change of capture system (see §0).

### 1.3 Average booking value (ABV) trend
`bookings.avgBookingValueAed` per month: 4,771 → 4,498 → 4,618 → **3,206 (Mar)** → 4,371 → 4,022 → 3,790 → **2,979 (Jul, lowest)** → 3,852 → 3,435 → 3,670 → **4,616 (Nov)**. The 12-month figure is **3,942.49** (`totals.bookings.avgBookingValueAed`).
- July's low ABV coincides with 30 "Build Your Own / à la carte" bookings (`monthly[2026-07].bookings.byPackage`): more, smaller orders.
- November's recovery coincides with 7 Golden packages worth 42,354.10.
- ABV is biased down because **12 receipts at AED 0 or less still count as bookings** (`dataQuality[2]`).

### 1.4 Bookings by package and channel
**Package (12 months, `totals.bookings.byPackage`):**

| Package | Bookings | Value AED | Value per booking |
|---|---|---|---|
| (no event linked, mostly QuickBooks history) | 115 | 485,280 | 4,220 |
| Build Your Own / à la carte | 80 | 222,059.49 | 2,776 |
| Golden Birthday | 14 | 91,662.10 | 6,547 |
| Bronze Birthday | 15 | 64,075.10 | 4,272 |
| Silver Birthday | 6 | 37,104 | 6,184 |
| Summer Birthday | 4 | 18,906 | 4,727 |
| Spa Birthday | 1 | 7,399 | 7,399 |

- **Linked era, Sep–Nov** (sum of `monthly[2026-09..11].bookings.byPackage`): Build Your Own 36 bookings / 86,734.50; **Golden 13 / 83,863.10**; Bronze 14 / 59,946.10; Silver 6 / 37,104; Summer 4 / 18,906; Spa 1 / 7,399.
- Golden earns almost as much as Build Your Own with about a third of the bookings.
- Caveat (`dataQuality[1]`): 82 receipts land in "Build Your Own" because the package of a manual booking is matched only by an exact line name. Some of these are really named packages.
- **Package profit cannot be computed:** there is no cost per package (§1.6).

**Channel (12 months, `totals.bookings.byChannel`):** quickbooks 156 / 617,034.99 (historic); **dashboard 69 / 280,934.50**; app 7 / 18,307.10; manual pay-link 3 / 10,209.10; shop 1 / 150.
In the live era (Sep–Nov booking value 293,952.70), dashboard (staff-entered WhatsApp/cash/transfer sales) is **92.0%**, app 4.8% and manual pay-link 3.2%. Revenue through the app grew from 0 (Sep) to 6,750 (Oct) to **24,716.60 (Nov)** (`monthly[m].revenue.byChannel.app`).

**Emirate (count only, linked bookings, `totals.bookings.byEmirate`):** Dubai 42, Abu Dhabi 21, Sharjah 17, Al Ain 11, Ajman 10, Fujairah 10, Ras Al Khaimah 9. Dubai is over-counted, because manual bookings default to Dubai (`dataQuality[3]`).

### 1.5 Receivables, refunds and customers
- **Accounts receivable:** **9 unpaid invoices, AED 93,625**, of which **2 are overdue, AED 11,980** (`outstanding.invoicesUnpaid`). That is about 0.81 × November's net revenue.
  - Pending pay-links: 0. Refunds owed: 0 (`outstanding.manualPayLinksPending10d`, `outstanding.refundsOwed`).
  - Invoice collections are **not** counted in revenue, but they do count in cash (`dataQuality[12]`).
- **Refunds:** 4 refunds, AED 19,389 (`totals.revenue.refunds*`). All of them are in Oct (2, AED 2,599.50) and Nov (2, AED 16,789.50).
  - The refunds ledger only starts on 1 Oct 2026 (`dataQuality[6]`), so the zeros before October mean "not recorded", not "no refunds".
  - Oct–Nov refund rate = 19,389 ÷ 243,214.20 gross = **8.0%**. November alone = 16,789.50 ÷ 132,689.20 = **12.7%**.
- **Repeat customers (all-time):** 1.3% on the events basis (1 of 78) and 4.6% on the receipts basis (26 of 570; 24 receipts have no customer link) (`repeatCustomers`).
- **WhatsApp leads:** 117 new (115 in Nov), with **0 linked to a booking or an ad** (`totals.whatsappLeads`). This is an attribution gap, not a 0% conversion rate.

### 1.6 What cannot be computed, and why
| Metric | Why not | Evidence |
|---|---|---|
| Gross profit vs net profit | There is no COGS/opex split: categories are free-text QuickBooks names and no per-event cost exists | `dataQuality[9]`, `[7]` |
| Fixed vs variable cost | The schema has no flag | `totals.expenses.fixedVsVariable = null`, `dataQuality[11]` |
| Cost per event / per package / per add-on | **0 of 1,274 expenses (0%) are linked to an event** | `totals.expenses.linkedToEvent`, `dataQuality[7]` |
| True Oct/Nov profit | Salaries, fees, printing and payouts are missing after the QuickBooks sync stopped | §1.1 |
| Return on ad spend / cost per booking | Ad spend is incomplete (795 recorded vs 1,824 live), and 0 leads are linked to ads | `marketing`, `whatsappLeads.fromAds` |
| Cash on hand / DSO | Not in the JSON. No invoice ageing buckets | [A] §1.3 (`accountingSummary`) |
| Pre-October refunds | The ledger starts on 1 Oct 2026 | `dataQuality[6]` |

---

## 2. Expense analysis (12 months, `totals.expenses.byCategory`, largest first)
The share of revenue is the category ÷ net revenue of 929,694.19. The share of cost is the category ÷ 629,685.49.

| # | Category | AED | Rows | % of revenue | % of cost | Notes |
|---|---|---|---|---|---|---|
| 1 | Salaries | 141,601.05 | 51 | 15.2% | 22.5% | Fixed. **Missing Sep–Nov** (§1.1) |
| 2 | Supplies/Purchase | 125,235.65 | 333 | 13.5% | 19.9% | Catch-all; overlaps with #11, #16–#20 |
| 3 | Shipping and Delivery | 78,661.70 | 477 | 8.5% | 12.5% | 477 small rows (avg 165); possible overlap with driver payouts |
| 4 | Assets | 46,668 | 12 | 5.0% | 7.4% | AED 3,889 a month, auto-posted: van loan, 36 instalments ([A] §1.2) |
| 5 | Part Timers | 43,113.50 | 31 | 4.6% | 6.8% | Possible overlap with staff_payments |
| 6 | Stationery and Printing | 38,690.85 | 34 | 4.2% | 6.1% | Missing Oct–Nov |
| 7 | Equipment | 35,555.10 | 22 | 3.8% | 5.6% | Capital purchases, expensed in full |
| 8 | Advertising | 28,058.12 | 19 | 3.0% | 4.5% | Under-recorded (§4.3) |
| 9 | Payments/Bank fees | 23,388.45 | 96 | 2.5% | 3.7% | 3.3% of gross Dec–Sep; missing Oct–Nov |
| 10 | Administration Expense | 14,632.84 | 30 | 1.6% | 2.3% | |
| 11 | Balloons | 13,784.40 | 17 | 1.5% | 2.2% | |
| 12 | Dues and Subscriptions | 7,813.96 | 55 | 0.8% | 1.2% | Software. Rising: 314 (Dec) → ~1,107/month (Aug–Oct) |
| 13 | Community Service | 7,000 | 8 | 0.8% | 1.1% | Donations, the owner's choice. Not a saving target |
| 14 | Meals and Entertainment | 5,461.19 | 29 | 0.6% | 0.9% | Oct spike 2,879.50 |
| 15 | Forex | 5,230.45 | 11 | 0.6% | 0.8% | FX on foreign-currency spend |
| 16 | Fabric | 4,583.25 | 21 | 0.5% | 0.7% | |
| 17 | Cake Supply | 4,130 | 2 | 0.4% | 0.7% | |
| 18 | Repairs and Maintenance | 3,264.83 | 18 | 0.4% | 0.5% | Safety-related; do not cut |
| 19 | Furniture Rent | 1,470 | 2 | 0.2% | 0.2% | |
| 20 | Flowers | 1,342.15 | 6 | 0.1% | 0.2% | |
| | **Total** | **629,685.49** | **1,274** | **67.7%** | 100% | |

By source (`totals.expenses.bySource`): quickbooks 452,438.76 (818 rows), manual 81,744.56 (185), bank 48,834.17 (259), auto 46,668 (12).

### 2.1 Flags: possible duplicates and misclassification
1. **Staff payouts vs staff expense categories.** `staffPay.payoutsAed` = 20,725 (part-timers 7,900, drivers 12,825) against `staffExpenseCategoriesAed` = 184,714.55.
   - `dataQuality[10]` says the same transfer can sit in both places.
   - **Sep:** a Part Timers expense of 14,900 sits next to a part-timer payout of 3,300.
   - **Oct:** payouts are 14,800 but staff categories only 1,701 (likely *missing*, not duplicated).
   - Needs a transfer-level match (§6, F3).
2. **September "Part Timers" AED 14,900 is probably salaries.** It equals the Apr/May/Jun Salaries figure exactly (14,900 each), and Sep has no Salaries line. If so, Sep is correct in total but misclassified (ESTIMATE, to be verified).
3. **Driver pay vs Shipping and Delivery.** Driver payouts (12,825) may also be in Shipping and Delivery, which has 477 small rows. Verify by vendor.
4. **Assets, April:** AED 7,778 = 2 × 3,889, and March has none, so this is probably the March instalment posted in April (the net is correct). The recurring de-dupe should be checked ([A] §1.2).
5. **Loan instalments booked as expense.** Assets 46,668 includes principal repayment, which is a financing outflow, not an operating cost. Equipment 35,555.10 is capex expensed at once, and it caused the May loss. Both distort monthly margin.
6. **Taxonomy, not spelling.** The 20 categories in [J] have no spelling variants after `btrim`.
   - But "Supplies/Purchase" overlaps with Balloons, Fabric, Flowers, Cake Supply and Equipment.
   - The Ops re-categoriser uses different names (Transportation, Part-Timers, Fabrication, Printing; [A] §1.2) from the QuickBooks names (Shipping and Delivery, Part Timers, Stationery and Printing).
   - New entries will therefore split the same cost across two spellings unless the taxonomy is fixed (`dataQuality[9]`).
7. **Software, subscriptions and AI.**
   - Dues and Subscriptions totals 7,813.96 and Forex 5,230.45 (likely USD SaaS).
   - **The AI office (≈ US$1,200–1,500 a month ≈ AED 4,407–5,509 [R][FX]) is not visible in any category.** November's Dues and Subscriptions is only AED 80.
   - So the largest software cost is unrecorded. At the current pace it would rank about #5 (above Part Timers on a monthly basis).
   - The QuickBooks subscription rows from 2024-06 onward were deleted ([A] §1.6), so that subscription is not visible either.

---

## 3. Cost-saving opportunities
Baselines are the 12-month monthly average (category ÷ 12) unless stated otherwise. Every saving is an **ESTIMATE**. Nothing here touches safety, quality, salaries, staff rates or obligations, or Repairs and Maintenance.

| # | Opportunity | Formula (monthly) | Monthly AED | Annual AED (× 12) | Evidence | Risk | Owner |
|---|---|---|---|---|---|---|---|
| S1 | **AI-office cost: move scheduled jobs from the long chat to the Runner** (code where no judgement is needed; Sonnet/Haiku for routine runs) | (US$1,200 − 100) × 3.6725 to (US$1,500 − 60) × 3.6725 | **4,040 – 5,288** | **48,477 – 63,461** | [R] §7: US$1,781 since 22 Oct; US$0.70–1.60 per turn; ~40 turns a day | Job reliability during migration. Mitigate by moving job by job and keeping the old job until the new one passes QA (Saeed) | سلطان (build), خليفة (verify with `ai_costs`) |
| S2 | Payment fees: route large WhatsApp balances to bank transfer, review the card/BNPL rate per method | 2,315 (Dec–Sep avg) × 15% | 347 | 4,167 | `monthly[*].expenses.byCategory['Payments/Bank fees']`; 3.3% of gross | Customer friction; BNPL may lift conversion, so keep it as an option | خليفة + مطر (Tabby/Tamara) |
| S3 | Delivery: batch trips (one run for prints, supplies and party-day loads) | 6,555 × 10% | 656 | 7,866 | 477 rows, avg AED 165 | **Do not cut driver rates**; only reduce the number of trips | شيخة / Marsha |
| S4 | Supplies: buy repeat items in bulk from the cheapest known supplier (`supplier_items` min/avg price) | 10,436 × 5% | 522 | 6,262 | 333 rows; [A] §1.2 supplier memory | Quality: same item spec only | شيخة |
| S5 | Printing: shift eligible items to the in-house printer | 3,224 × 10% | 322 | 3,869 | Category #6; RULES (Marsha ops) | Print quality on hero items stays outsourced | Marsha |
| S6 | Subscriptions audit: cancel unused or duplicate tools | 1,107 (Aug–Oct avg) × 20% | 221 | 2,657 | Dues and Subscriptions rising 314 → ~1,100 a month | Removing a tool something still depends on. Check each one first | خليفة + سلطان |
| S7 | Forex: pay USD subscriptions from a multi-currency account | 436 × 50% | 218 | 2,615 | Forex 5,230.45 / 12 | Low | خليفة |
| | **Total excl. S1** | | **2,286** | **27,436** | | | |
| | **Total incl. S1** | | **6,326 – 7,574** | **75,913 – 90,897** | | | |

Not counted as savings, but worth money:
- **Ads (Hamdan):** no cut is proposed. Spend cannot be judged until the Meta spend is stored and leads are linked to bookings (§6).
- **Receivables:** collecting the 2 overdue invoices brings in **AED 11,980** in cash once, and the full book is AED 93,625.
- **Refund leakage:** AED 16,789.50 in November. Review the cancellation policy wording and the deposit timing with the owner. This is a customer-policy decision, not a cost cut.

---

## 4. Break-even and cash flow

### 4.1 Monthly break-even (ESTIMATE)
**Assumptions:**
- There is no fixed/variable flag, so I classified the categories myself from the Dec–Sep data (the complete months).
- **Variable** (scale with parties): Supplies, Shipping, Part Timers, Printing, Advertising, Payment fees, Balloons, Fabric, Cake, Flowers, Forex, Meals.
  - Total: 324,094.99 ÷ 705,868.99 net revenue = **45.9% of revenue**, so the contribution margin is **54.1%**.
- **Fixed per month:**
  - Salaries 15,733 (141,600 ÷ 9 months recorded)
  - Van loan 3,889
  - Subscriptions 1,107
  - Admin 1,324 (13,237 ÷ 10)
  - Repairs 271
  - Furniture rent 147
  - Subtotal: **22,471**
- **Plus the AI office**: now AED 4,407–5,509; after S1, AED 220–367.
- Equipment capex (≈ 3,556 a month) and Community Service (≈ 650 a month) are shown separately.

| Scenario | Fixed / month | Break-even revenue = Fixed ÷ 0.541 | Bookings at ABV 3,942 |
|---|---|---|---|
| Today (incl. AI office) | 26,878 – 27,980 | **≈ 49,700 – 51,700** | ≈ 12.6 – 13.1 |
| Today + capex + donations | 31,084 – 32,186 | ≈ 57,500 – 59,500 | ≈ 14.6 – 15.1 |
| After S1 (AI at US$60–100) | 22,691 – 22,838 | **≈ 41,950 – 42,200** | ≈ 10.6 – 10.7 |

Against this, months below or near break-even were Mar (28,857), May (56,306), Jun (56,854) and Aug (55,134). Oct and Nov are about 2× break-even.

### 4.2 Cash-flow view (from what exists)
- **Cash in (12 months):** net receipts of 929,694.19. Invoice collections are *extra* and are not in the JSON.
- **Cash out (recorded):** 629,685.49, which is understated in Oct–Nov (§1.1).
- **Recorded surplus:** 300,008.70. Corrected for the Oct/Nov gaps (ESTIMATE: −17,954 to −34,920 for Oct and a similar −18,000 to −35,000 for Nov), it becomes **≈ 230,000 – 264,000**.
  - QuickBooks-era receipts are "baked into the opening balance" ([A] §1.6), so this is not a cash balance.
- **Expected in:** AED 93,625 receivables, of which 11,980 is overdue (`outstanding.expectedInAed`).
- **Known fixed outflows:** van loan 3,889 a month until the 36 instalments end, salaries ≈ 15,733 a month, AI office (§3).
- **Not available:** cash on hand, bank balances, VAT payable and AP ageing. These need QuickBooks (sign-in) or the Ops `accountingSummary`.

### 4.3 Ad spend reality check
- November: recorded AED 795.14 [J] vs Meta live **AED 1,824** [W], a gap of **AED 1,028.86 (56% unrecorded)**.
- The recorded 12-month ad spend (28,058.12) is therefore a floor.
- Only AED 5,104.01 of it is non-QuickBooks (`totals.marketing.adSpendExcludingQuickbooksAed`), so the ad-performance screen sees just 18% of the 12-month spend.

---

## 5. Finance KPIs
"20% MoM" is used only where the baseline is small or zero and the outcome is under our control, such as data coverage or a young channel. Revenue and bookings targets follow capacity and seasonality, not a fixed growth rate.

| KPI | Formula | Source | Baseline | Monthly target | Why this target |
|---|---|---|---|---|---|
| Net revenue | gross − refunds | `revenue.netAed` | Oct 107,926; Nov 115,900 (MTD) | Dec ≥ 110,000 | ≈ the Oct–Nov average. Dec 2025 was 62,022; holding the run-rate in a festive month is ambitious but grounded. Not 20%: crew capacity is the limit |
| Bookings | count | `bookings.confirmed` | Nov 25; 12-month avg 19.6 | ≥ 25 | Hold the Nov level; capacity-bound |
| Avg booking value | value ÷ bookings | `avgBookingValueAed` | 3,942 (12 months); Nov 4,616 | ≥ 4,300 | Upsell to Golden/Silver (ABV ≈ 6,200–6,500) |
| Refund rate | refunds ÷ gross | `revenue.refundsAed / grossAed` | Oct–Nov 8.0%; Nov 12.7% | ≤ 5% | Two-month base only; a policy review is needed |
| Normalised margin | (net − complete expenses) ÷ net | [J] + fixes | Dec–Sep 19.1% | ≥ 25% | Midway to the Oct normalised estimate (34–50%) |
| Payment fees % gross | fees ÷ gross | `Payments/Bank fees` | 3.3% (Dec–Sep) | ≤ 2.8% | S2 (−15%) |
| Ad spend capture | recorded ÷ Meta live | [J] ÷ [W] | 44% (795 ÷ 1,824) | 100% | It is a data fix, not a growth target |
| % expenses linked to an event | linked ÷ total | `expenses.linkedToEvent` | **0%** | 30% → 50% → ≥ 80% of event-type costs | The recovery plan asks for 80% ([R] Khalifa row). Starting from 0 needs absolute steps, not 20% MoM |
| Leads linked to a booking | leads with order ÷ new leads | `whatsappLeads.withOrderLinked` | 0 of 115 (Nov) | ≥ 20% of new leads | Needed for return on ad spend; absolute step from zero |
| App revenue | `revenue.byChannel.app` | [J] | Nov 24,716.60 | **+20% MoM** (≈ 29,660 in Dec) | Small, young, controllable channel; it grew 6,750 → 24,717 in a month |
| Overdue receivables | overdue AED | `outstanding.invoicesUnpaid.overdueAed` | 11,980 (2 invoices) | 0 overdue by 15 Dec | Two named invoices; fully controllable |
| AI-office cost | US$ / month | `ai_costs` (to build) [R] | ≈ US$1,200–1,500 | ≤ US$100 (step: −50% per week until there) | Recovery plan target |
| Repeat rate (receipts) | >1 receipt ÷ customers | `repeatCustomers.receiptsCustomerBook` | 4.6% | +0.5 pt / month | Win-back exists in Ops ([A] §2.1 step 12); slow-moving metric |

---

## 6. Data and integration fixes

| # | Fix | Owner | Acceptance criteria |
|---|---|---|---|
| F1 | **Expense → event linking:** add the event picker to the Ops "Add expense" form and the bank-inbox approval (the API already accepts `eventId`, [A] §1.2) | ذياب (UI) / سلطان (API) | ≥ 80% of event-type costs from the previous month (supplies, prints, balloons, part-timers, delivery) carry `event_id`; `linkedToEvent.amountAed` > 0 in the next summary |
| F2 | **Fixed/variable flag:** a category-level `cost_behaviour` (fixed / variable / capex / financing / discretionary) | سلطان + خليفة | `fixedVsVariable` no longer null; every row is classified; break-even in §4 recomputes from data |
| F3 | **Staff pay de-duplication:** match each `staff_payments` transfer to its expense or bank row (one ledger; the other is a reference) | سلطان + Marsha | A monthly report shows matched / unmatched payouts; payroll is not counted twice and not missing; Oct's AED 14,800 is reconciled |
| F4 | **Restore post-QuickBooks cost capture:** salaries entry (owner-only), Stripe/BNPL fee sync (`syncStripeFees.ts`), printing via the bank inbox | سلطان / Marsha / the owner (salaries) | Oct–Nov Salaries, Bank fees and Printing are within ±20% of the Dec–Sep monthly averages, or a written reason is given |
| F5 | **Category taxonomy:** one chart of accounts; map QuickBooks names ↔ Ops re-categoriser names; split "Supplies/Purchase" into consumables, decor and capex | خليفة (design), سلطان (migration) | A single list is in the finance skill; 0 new rows outside the list for 30 days |
| F6 | **Ad spend from the Meta API:** store daily spend per campaign/ad (`integrations/metaAds.ts` exists but runs only as a test) | سلطان + حمدان | Monthly stored spend = Meta (±2%); November shows 1,824, not 795 |
| F7 | **Lead → booking → ad link** for manual and dashboard receipts (not only app orders) | سلطان / حصة | `withOrderLinked` and `fromAds` > 0; ≥ 20% of new leads are linked |
| F8 | **QuickBooks reconciliation:** the owner decides whether QuickBooks remains the book of record; if yes, a read-only monthly Ops ↔ QuickBooks P&L comparison | The owner (decision), خليفة (run), after the connector is re-authorised | A monthly variance table per category; differences > AED 500 are explained |
| F9 | **AI cost ledger** (`ai_costs`: tokens and USD per run) and post the monthly AI bill as an expense | سلطان + خليفة | Daily cost visible; AI spend appears in Dues and Subscriptions (or a new "Software/AI" category) |
| F10 | **ABV hygiene:** exclude AED 0 receipts from bookings (or flag them); fix the exact-name package matching | ذياب | 12 zero-value bookings are excluded; "Build Your Own" share falls once packages are matched |
| F11 | **Capex vs opex:** treat van-loan principal and Equipment as capex/financing in the P&L view | خليفة | Monthly P&L shows operating profit separately from capex and financing |

---

## 7. Khalifa's scorecard and recurring finance cycle

### 7.1 Khalifa's own scorecard (monthly)
| Measure | Target |
|---|---|
| Monthly finance report delivered (to the log; the Arabic summary via Shamma) | By the 3rd of each month, 100% on time |
| Every number traced to a source field or marked ESTIMATE | 100% |
| Expense-to-event link coverage (F1) | Tracked weekly; ≥ 80% by end of Feb 2027 |
| Recorded vs Meta ad-spend variance | ≤ 2% once F6 is live |
| Overdue receivables chased (list to Marsha/Sheikha) | Weekly; overdue AED trending down |
| Savings S1–S7: actual vs estimate | Reported monthly; S1 confirmed with `ai_costs` within the first week of the Runner |
| Open finance tasks (`/api/team/tasks?assignee=خليفة`) | 0 older than 7 days without a reason |

### 7.2 Recurring cycle
- **Daily (10:30 Dubai, ~5 min, code-first, cheap model):**
  - yesterday's receipts, refunds and new expenses;
  - bank-inbox items waiting for approval;
  - any receipt at AED 0;
  - AI cost of the day vs ceiling.
  - Silent unless something breaks a threshold.
- **Weekly (Monday, after the recon email):**
  - week revenue vs the same week of last month;
  - overdue invoices (count, AED);
  - unlinked expenses and leads (F1/F7 coverage);
  - recorded ad spend vs Meta;
  - payouts vs expenses match (F3).
  - Output: three lines for Shamma plus the log.
- **Monthly (by the 3rd):**
  - full table of §1.1 for the closed month;
  - normalised margin;
  - expense ranking with % of revenue;
  - package and channel mix;
  - refunds; receivables;
  - break-even refresh;
  - KPI table (§5) actual vs target;
  - savings tracker (§3);
  - three recommendations, each with its number;
  - QuickBooks comparison once F8 is approved.
- **Quarterly:** subscription audit (S6), supplier price review (S4), review of the seasonality assumption.

---
*Every figure above comes from [J] unless another source is named. Figures marked ESTIMATE are my calculations from those sources, with the formula shown, and must be re-checked once fixes F1–F9 land.*
