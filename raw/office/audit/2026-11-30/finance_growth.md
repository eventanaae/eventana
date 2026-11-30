# Finance, profitability and growth audit (directive §12 and §13)
**Owner:** «خليفة» (finance), with «راشد» (GM) for the growth targets. **Prepared:** 30 Nov 2026, master audit group 3.
**Mode:** read-only. Nothing was cancelled, changed, approved or sent. Every saving and every target change below is a **proposal for the owner's approval**.

**Sources**
- **[BS]** `GET /api/team/business-summary?months=12`, generated 2026-11-29T21:48Z, window Dec 2025 → Nov 2026 (copy: session scratchpad `bs12.json`).
- **[DB]** read-only SQL through `/api/team/query` on 30 Nov: `bank_transactions`, `finance_invoices`, `finance_receipts`, `expenses`, `staff_payments`, `orders`, `site_visits`, `whatsapp_leads`, `email_campaigns`, `ai_usage`.
- **[FR]** `raw/office/executive/finance_review.md` (28 Nov). **[K1]** `raw/office/khalifa/2026-11-29_تكلفة_الحفلة_والباقة.md`. **[K2]** `raw/office/khalifa/2026-11-29_خطة_التوفير_ومراجعة_الرواتب.md`.
- **[LOG]** Render logs for srv-d9uesf0n74is73dkdef0 (MCP, read-only).

Personal names in bank merchants and invoices are not copied here. Amounts are in AED.

---

## للمالكة (مختصر)
- 💰 نوفمبر: الدخل الصافي ١٢١ ألف، و٢٦ حجز، ومتوسط الحجز ٤٬٦٣٨.
- ⚠️ مصاريف نوفمبر المسجلة (٢٢ ألف) ناقصة. في ١٩٢ مصروف من البنك ما انعتمدت من ١٤ نوفمبر، مجموعها ٣٧ ألف، والرواتب بعد مب مسجلة.
- 📄 فواتير الشركات ٩٣ ألف ما انقبضت. منها ١١٬٩٨٠ متأخرة، و٥٩ ألف بدون تاريخ استحقاق.
- 📈 هدف ٢٠٪ بالشهر: ديسمبر يبا ١٤٥ ألف. نقترح نخليه هدف أعلى، ونعتمد معاه هدف ثابت حسب المواسم (رمضان يبدا تقريباً ٨ فبراير). القرار لج.
- ✅ توصيتنا: شيخة تخلّص مصاريف البنك مع مارشا هالأسبوع، عشان نعرف الربح الحقيقي.

---

## 1. Verified financial position

### 1.1 Twelve months, recorded basis [BS]
| Line | AED | Note |
|---|---|---|
| Gross revenue (receipts) | 954,262.19 | `totals.revenue.grossAed` |
| Refunds | 19,389.00 | 4 refunds; the ledger starts 1 Oct 2026 |
| **Net revenue** | **934,873.19** | |
| Direct costs | 309,541.50 | Supplies, Shipping, Part Timers, Printing, Balloons, Fabric, Cake, Flowers |
| **Gross profit** | **625,331.69 (66.9%)** | recorded basis |
| Operating costs | 237,920.89 | Salaries 141,601 (Dec–Aug only), Advertising, Bank fees, Admin, Subscriptions, Community, Meals, Forex, Repairs, Rent |
| **Operating profit** | **387,410.80 (41.4%)** | overstated (see 1.3) |
| Capex and financing | 82,223.10 | Assets (van loan 3,889/month) 46,668; Equipment 35,555 |
| **Net, recorded** | **305,187.70** | not cash; not complete |

B2B invoices are **not** in revenue ([BS] `dataQuality[12]`). Invoices issued: Jul 40,000 (QuickBooks era), Aug 1,610, Oct 36,180, Nov 25,695 [DB `finance_invoices`].

### 1.2 Live-Ops months (Sep–Nov) [BS]
| Month | Net revenue | Bookings | ABV | Expenses recorded | Direct-cost ratio | Recorded gross margin |
|---|---|---|---|---|---|---|
| Sep | 72,126 | 21 | 3,434.57 | 55,445.63 | 54.0% | 46.0% |
| Oct | 107,925.50 | 29 | 3,669.86 | 36,192.48 | 22.8% | 77.2% |
| Nov | 121,078.70 | 26 | 4,637.68 | 22,783.18 | 14.4% | 85.6% |

A jump in gross margin from 46% to 86% in two months, with no price change, comes from costs that were never recorded, not from efficiency.

### 1.3 What is missing from Oct–Nov costs (new evidence, 30 Nov)
| Gap | Evidence [DB] | AED |
|---|---|---|
| **Bank inbox not processed** | `bank_transactions` status `pending`: Oct 12 rows / 8,401.18; Nov 180 rows / 28,956.25. Last decision `2026-11-14T09:59Z`; 0 decisions in 14 days. Oldest pending row created 16 Oct | **37,357.43** |
| Of which Meta ad charges | merchant `FACEBK*` pending, Nov | 2,309.60 |
| Of which software | Anthropic 777.20; Artlist 646.24; vidIQ 70.30 | 1,493.74 |
| Of which fuel, transport, parking | ENOC, Zed mobility etc. | 2,547.48 |
| Of which meals | Talabat, restaurants | 2,709.53 |
| Of which transfers to people/companies | 9 rows, 18–25 Nov | 6,951.70 |
| **Salaries** | category Salaries: Sep 0, Oct 1.05, Nov 0 (Dec–Aug: 12,400–17,500 a month) | ≈ 15,733 a month ESTIMATE |
| **"Ignored" bank transfers** | status `ignored`, merchant "To …": Oct 22 rows / 48,097.17; Nov 11 rows / 21,540 | unknown. They may include salaries or owner transfers; needs classification, not a guess |
| Staff payouts | `staff_payments`: Sep 5,575; Oct 14,800; Nov 350 (only one driver row) | Nov payouts look unrecorded |
| BNPL fees | Tabby receipts: Sep 6,049; Oct 23,196; **Nov 36,934 (6 bookings, 27% of Nov)**; Tamara Nov 4,429.10. Payments/Bank fees: Oct 94.38, Nov 144.57 | fee rate not documented anywhere |

**Normalised Nov (ESTIMATE):** 22,783 recorded + 28,956 pending + 15,733 salary average = **≈ 67,470**, before the ignored transfers and BNPL fees. Surplus ≈ 121,079 − 67,470 = **≈ 53,600 (≈ 44%)**. Oct, same way: 36,192 + 8,401 + 15,733 = 60,326 → surplus ≈ 47,600 (≈ 44%). The 80% and 66% margins reported on 28 Nov ([FR] §1.1) are not real.
*Risk:* some pending bank rows may already be in expenses as manual entries. `possible_dup_of` is empty for every pending row, so this has to be checked row by row on approval.

### 1.4 Ad spend: root cause corrected
[FR] §4.3 said Nov ad spend was "56% unrecorded" (795 recorded vs 1,824 Meta) and proposed a Meta API feed. The card charges are in the bank: Nov `FACEBK*` approved 795.14 + **pending 2,309.60** = 3,104.74 (Meta bills by threshold, so it includes some late-October spend). The gap is the unprocessed bank inbox, not a missing integration.

### 1.5 Cash
- **Cash on hand: not available.** Neither the team API nor the read-only query exposes a bank balance; bank rows only appear for card purchases and transfers out (`direction` is `debit` for every row except 4 credits in Sep). Recovery: the monthly bank statement balance goes into Ops (one number a month, entered by Marsha), or `/api/admin/finance` "Cash on hand" is read by an owner/manager login.
- **Cash in, Sep–Nov, by method** [DB `finance_receipts`, non-QuickBooks]: Debit 243,161.10 (60 receipts), Tabby 66,179 (12), Card online 6,750 (4), Tamara 4,429.10 (1).
- Invoice collections: Oct 1,610, Nov 9,250 (`finance_invoices.paid_at`).

### 1.6 Receivables [DB `finance_invoices`]
| Group | Invoices | AED |
|---|---|---|
| Overdue | 1652 (due 23 Oct), 1655 (due 3 Nov, a bank client) | **11,980** |
| Due 1 Dec | 1656, 1659, 1660 | 21,195 |
| Due 17 Dec | 1657 | 1,500 |
| **No due date** | 1642 (Jul 2026, QuickBooks import, 40,000), 1654 (Oct, 17,950), 1362 (Mar 2025, QuickBooks, 1,000 balance) | **58,950** |
| **Total open** | 9 | **93,625** |

63% of the receivables can't be chased automatically because they have no due date, and AED 41,000 of them are QuickBooks-era balances that nobody has confirmed are still owed. The single corporate client behind invoices 1649, 1653, 1655, 1656 and 1657 has billed AED 30,455 since Aug; 9,900 of it is overdue.

### 1.7 Commitments (known, monthly)
| Commitment | AED / month | Evidence |
|---|---|---|
| Van loan instalment (Assets) | 3,889 | auto expense every month [BS] |
| Salaries | ≈ 15,733 ESTIMATE | Dec–Aug average; Sep–Nov not entered |
| Meta ads cap | ≤ 2,000 | owner rule 17 Nov; Hamdan raises only on evidence (RULES, 29 Nov) |
| 360dialog (0777 WhatsApp) | ≈ 200 (EUR 49) | owner decision 28 Nov (`updates/2026-11-28.md`) |
| Anthropic subscriptions | 384 + 393 (two charges on 16 Nov) | bank |
| Artlist | 572 + 74 (16 Nov) | bank |
| vidIQ | 70 | bank |
| Render | 144 (29 Oct) | bank |
| Open B2B work | 93,625 to collect | §1.6 |

---

## 2. Cost per event, package and service

### 2.1 Per event (Sep–Nov, ESTIMATE)
- [K1]: 63 parties; variable costs 81,051, so **1,287 per party (34%)**, plus fixed 344.
- **Correction:** [K1] used the recorded expenses only. Adding the pending bank rows that are party-related (purchases, fuel, transport; not meals, software or transfers) gives an upper bound of ≈ (81,051 + 25,500) ÷ 63 ≈ **1,690 per party**. The true figure is somewhere in 1,287–1,690 until the inbox is cleared.
- Salaries are excluded from both figures.

### 2.2 Per package (contribution = price − variable cost per party, ESTIMATE)
| Package (catalogue price) | Price | Contribution at 1,287 | at 1,690 |
|---|---|---|---|
| Golden | 5,999 | 4,712 | 4,309 |
| Spa | 5,999 | 4,712 | 4,309 |
| Summer | 4,999 | 3,712 | 3,309 |
| Silver | 4,799 | 3,512 | 3,109 |
| Teddy | 3,899 | 2,612 | 2,209 |
| Bronze | 3,599 | 2,312 | 1,909 |
| Movie Night | 2,199 | 912 | 509 |

A flat average cost per party flatters the small packages and penalises the big ones: Golden carries 3 clowns, 2 inflatables and 40-kid stations. Real per-package cost needs either expense-to-party links (the owner said "later") or a **bill of materials per package** priced from `supplier_items` and crew pay rates (§5, FI-06). The second option doesn't depend on linking.

### 2.3 Data errors that distort the package view
- Receipt line names are not normalised: "Golden Birthday Package" (10) + "Golden Birthday" (3); "Bronze Birthday Package" (13) + "Bronze Birthday" (2); "Silver Birthday Package" (5) + "Silver Birthday" (2) [DB line items, Sep–Nov].
- "Eventana Exclusive Package" (10 sold, 34,998) is not a catalogue package, so [BS] and [K1] put it under "Build Your Own / no package". [K1]'s conclusion that "special orders are the least profitable (avg 2,330)" mixes in a real package that sells for about 3,500.

### 2.4 Per service (revenue only; no cost data)
Top add-ons Sep–Nov by value [DB line items]: Medium Main stand 20,050 (12), Giant stand 6,400 (3), Chocolate fountain 4,520 (3), Adults tables 4,500 (2), Ice-cream station 3,750 (4), Burger sliders 3,700 (2), Corn 3,600 (4), Hair braiding 3,000 (2), Small Main stand 3,000 (2). No cost is recorded per service, so margin per service can't be computed.

---

## 3. Waste and duplicates (builds on [FR] §3 and [K2])
| # | Finding | Evidence | AED at stake | Proposal (needs approval) |
|---|---|---|---|---|
| W1 | **Two Anthropic subscription charges on the same day** | bank 16 Nov: 393.00 and 384.00 (pending); 15 Oct: 384 (approved) | ≈ 384–393 a month if one is a duplicate seat or plan | Sultan lists what each plan is used by; cancel only if unused (owner OK) |
| W2 | Artlist charged twice on 16 Nov (572 + 74) while reels must use real footage ("NO new AI spend without her OK", Kafu prompt) | bank; trigger trig_01Mrk9Tj | 646 a month | Check usage; keep only if Kafu/Mahra used it in Nov |
| W3 | **Pending exact duplicates in the bank inbox** | same date, merchant and amount: 29 Oct 980 × 2, 2 Nov 200 × 2, 22 Nov 110 × 2, 17 Nov 10 × 2 | 1,300 of possible double posting | Approve one of each only after Marsha confirms |
| W4 | Exact-duplicate expense candidates (same date, amount, category, vendor), Jan–Sep, excluding AED 1–2 fees | e.g. 15 May 350 × 2, 12 Aug 173 × 2 (subscriptions), 15 Sep 77 × 2 (subscriptions), 29 Sep Part Timers 200 × 2, 14 Aug 100 × 3 | ≈ 1,686 | Review the list once; adjust only confirmed duplicates |
| W5 | **Expired email campaigns** | 11 campaigns in `pending_approval` past their send date (ids 10, 13, 15, 17–24: Pink October, Diwali ×2, Flag Day, Children's Day, Men's Day ×2, National Day, Commemoration Day …); 2 `failed` (0 of 649/676 sent); 1 sent to 171 with 0 opens / 0 clicks | effort and opportunity, not cash | Matar keeps the season calendar (skill, PR #197) |
| W6 | Corporate collection: 715 companies contacted, 0 replies recorded; 36 new rows collected up to 9 Nov although outreach is OFF | `corporate_leads` | Google Places cost unknown | Sultan confirms CORP_COLLECT is off |
| W7 | Meals growing outside policy | Talabat/restaurants pending 2,709.53 Oct–Nov + 1,072.90 ignored; Oct category spike 2,879.50 | ≈ 1,300 a month | A written meal policy (owner decision); not a cut |
| W8 | Unrecorded BNPL fees | Tabby 36,934 in Nov; fees not booked | unknown; get the rate | Matar gets the Tabby merchant terms |
| W9 | [FR] S1–S7 savings (AI office 4,040–5,288 a month etc.) | [FR] §3, [K2] | 6,326–7,574 a month ESTIMATE | Still awaiting her ✅ ([K2] «نحتاج منج» 1) |

On S1 (the AI office): the "US$1,781" in [K2] was presented to the owner as spend. The bank shows Anthropic charges of AED 384 (Oct) + 777.20 (Nov) ≈ US$316, and `ai_usage` holds US$0.97 (29–30 Nov) for the in-API assistants. The 1,781 has not been reconciled to any bank line. [K2] also says "Sheikha and Shamma moved to a cheaper model"; `ai_usage` for 30 Nov shows `claude-opus-5` calls (3 calls, US$0.15) after `claude-sonnet-5-5` on 29 Nov. That claim is **unverified**.

---

## 4. KPI tree for the 20% month-over-month ambition (§13)

### 4.1 The owner's target, stated plainly (not lowered)
20% MoM compounding from Nov net revenue 121,078.70: **Dec 145,294 · Jan 174,353 · Feb 209,224 · Mar 251,069 · Apr 301,283 · May 361,539.**

### 4.2 Why it collides with seasonality and capacity (evidence)
- Last year's shape [BS]: Dec 62,022, Jan 103,454, **Feb 69,276, Mar 28,857** (Ramadan 2026 ≈ 18 Feb–19 Mar), Apr 100,543. **Ramadan 2027 starts ≈ 8 Feb** (Eid al-Fitr ≈ 10 Mar), so Feb–Mar 2027 will dip again.
- Capacity: the most bookings in any month was 34 (Jul 2026, mostly small orders). Mar 251k at ABV 4,700 needs ≈ 53 parties in a Ramadan month. Equipment is single-unit in places (one Bubbles House, catalogue text).
- Dec 2026 starts with 16 parties already scheduled [DB events], but those were sold in Oct/Nov: revenue is counted on the booking date.

### 4.3 Proposal for approval: two lines, both reported every month
- **Ambition (owner):** the 20% MoM line above. Unchanged.
- **Commit (team proposal):** a seasonally adjusted line. Growth is judged year-on-year for the same month, and 20% MoM applies to the levers we control (4.4).

| Month | Ambition | Commit (proposal) | Same month last year | Commit vs last year | Why |
|---|---|---|---|---|---|
| Dec 2026 | 145,294 | 133,000 | 62,022 | +114% | Nov run-rate + festive/winter break; 16 parties already scheduled |
| Jan 2027 | 174,353 | 146,000 | 103,454 | +41% | strongest month last year; school term restarts |
| Feb 2027 | 209,224 | 110,000 | 69,276 | +59% | Ramadan from ≈ 8 Feb |
| Mar 2027 | 251,069 | 70,000 | 28,857 | +143% | Ramadan + Eid ≈ 10 Mar; Eid-campaign upside |
| Apr 2027 | 301,283 | 160,000 | 100,543 | +59% | post-Eid rebound |

The gap between the two lines is shown, not hidden, and the owner decides. If she keeps only the ambition line, the levers in 4.4 must each grow faster, and the ad budget has to rise above the 2,000 cap on Hamdan's evidence (RULES, 29 Nov).

### 4.4 The tree (formula · source · baseline · owner · target)
**Net revenue + B2B invoiced** = B2C bookings × ABV − refunds + B2B invoiced

| KPI | Formula | Source | Baseline (Nov 2026) | Owner | Target (Dec) | Seasonality note |
|---|---|---|---|---|---|---|
| Net revenue | gross − refunds | [BS] `revenue.netAed` | 121,078.70 | راشد | commit 133,000 / ambition 145,294 | 4.3 |
| B2B invoiced | sum(total) by issue month | `finance_invoices` | 25,695 (Oct 36,180) | مطر | 30,000 | corporate year-end events in Dec |
| Bookings | confirmed receipts | [BS] `bookings.confirmed` | 26 | شيخة + Marsha | 29 | Dec 2025 had 13 |
| ABV | value ÷ bookings | [BS] | 4,637.68 | خليفة (monitor), شيخة (upsell) | ≥ 4,600 | Golden share drives it |
| Refund rate | refunds ÷ gross | [BS] | 12.2% (16,789.50 ÷ 137,868.20) | Marsha / خليفة | ≤ 5% | 2 refunds made most of Nov |
| New WhatsApp leads | new `whatsapp_leads` | [DB] | 145 | حمدان | 174 (+20%) | lever: +20% MoM allowed here |
| Lead → booking (linked) | booked leads ÷ new leads | [DB] | 15 ÷ 145 = 10.3% (floor: linking started 28–29 Nov) | شيخة | 12% | |
| Cost per ad chat | Meta spend ÷ chats | Hamdan's log / Windsor | 15.6 (28 Nov 7-day) | حمدان | ≤ 15.6 | |
| Ad spend | Meta charges | bank `FACEBK*` + Windsor | 1,824 (1–28 Nov) | حمدان | ≤ 2,000 unless raised on evidence | |
| Website visitor-days | count | `site_visits` | 2,628 (Oct 862) | ذياب | 3,150 (+20%) | |
| Website conversion | paid web bookings ÷ visitor-days | `orders` + `site_visits` | 3 ÷ 2,628 = 0.11% | ذياب | 0.15% | small n: judge on the 3-month trend |
| Tabby online share | Tabby bookings paid on the site ÷ Tabby bookings | `/health` + receipts | 0 of 6 (sandbox) | مطر + ذياب | live by 31 Dec | |
| Repeat rate | > 1 receipt ÷ customers | [BS] `repeatCustomers` | 4.6% | شيخة | +0.5 pt | slow-moving |
| Add-on attach rate | receipts with ≥ 1 add-on ÷ receipts | receipt line items | baseline to set (Nouf) | نوف | +2 pt | |
| Close completeness | pending bank rows | `bank_transactions` | 192 | خليفة + شيخة | 0 by 3 Dec | not growth; data truth |
| Overdue receivables | AED | `finance_invoices` | 11,980 | خليفة / مطر | 0 | |

**Correction loop:** every Thursday (Khalifa's weekly) the levers are compared with their targets. A lever more than 10% behind gets ONE corrective owner-task (Rashid assigns it). Targets change only with the owner's word in the 5:30 meeting.

---

## 5. Financial improvement register (proposals; nothing executed without approval where marked)
| # | Improvement | Evidence | Owner | Approval? | Deadline | Done when |
|---|---|---|---|---|---|---|
| FI-01 | Clear the bank inbox (192 rows, 37,357) with Marsha: approve, ignore or mark duplicate; one English list via Sheikha | §1.3 | شيخة + خليفة | no (Marsha has finance authority, RULES "Authority") | 3 Dec | pending = 0; Nov P&L re-run |
| FI-02 | Weekly alert when a bank row is pending for more than 7 days | §1.3 | سلطان | no | 7 Dec | alert line in Shamma's meeting digest |
| FI-03 | Enter salaries Sep–Nov (owner or Marsha), then the full salaries review (task 69) | [K2]; §1.3 | owner / Marsha → خليفة | owner | for the 4 Dec monthly review | category Salaries > 0 for Sep–Nov |
| FI-04 | Classify the "ignored" transfers (Oct 48,097; Nov 21,540): salary, owner, supplier or refund | §1.3 | Marsha via شيخة | no | 7 Dec | every ignored transfer > 1,000 has a reason |
| FI-05 | Add "B2B invoiced / collected" to the monthly view and the meeting | §1.1 | خليفة | no | 4 Dec | line present in the monthly file |
| FI-06 | Bill of materials per package (items + crew + transport) priced from `supplier_items`, giving a standard cost without linking expenses | §2.2 | خليفة + نوف | owner sees the result | 31 Dec | 7 packages with an ESTIMATE cost sheet |
| FI-07 | Normalise package names on receipts (a mapping table; "Exclusive" as its own package) | §2.3 | ذياب | no | 14 Dec | business-summary no longer puts Exclusive under BYO |
| FI-08 | Due date and owner on every open invoice; decide on the 41,000 QuickBooks-era balances | §1.6 | خليفة → owner | owner (write-off) | 4 Dec meeting | 0 open invoices without a due date |
| FI-09 | Chase the 2 overdue invoices (11,980) through Marsha | §1.6 | مطر + شيخة | no | 3 Dec | paid or a promised date |
| FI-10 | Record BNPL fees: get the Tabby/Tamara merchant terms and post fees monthly | §1.3 | مطر + خليفة | no | 15 Dec | Payments/Bank fees includes BNPL |
| FI-11 | Reconcile the AI-office cost to bank lines and `ai_usage`, and fix the [K2] numbers shown to the owner | §3 | خليفة + سلطان | no | 4 Dec | one table: plan, USD, bank line |
| FI-12 | Subscriptions review: the two Anthropic charges, Artlist, vidIQ, 360dialog | W1, W2 | سلطان + خليفة | owner before any cancel | 7 Dec | each tool has a user and a monthly cost |
| FI-13 | Refund review: reason per refund (`refunds.reason_category`), and the cancellation wording already asked in [K2] | KPI 12.2% | خليفة → owner | owner (policy) | 4 Dec meeting | decision recorded |
| FI-14 | Monthly cash line: bank statement closing balance into Ops | §1.5 | Marsha | no | 3 Dec | cash on hand known each month |
| FI-15 | Approve or reject the S1–S7 savings plan ([FR] §3) and track actual vs estimate monthly | W9 | خليفة | owner | 4 Dec | tracker in the monthly file |

**Nothing above cancels a subscription, changes a commitment or raises a budget.** Those steps wait for the owner in the 5:30 meeting.
