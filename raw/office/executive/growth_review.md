# Eventana Executive Management Review: Growth

**Date:** 28 Nov 2026 (Dubai). **Period covered:** Dec 2025 – Nov 2026 (Nov partial, to 28 Nov).
**Prepared by the growth team:** «حمدان» ads · «ميثا» content · «كفو» reels · «مهرة» stories · «حصة» follow-up and sales · «مطر» B2B · «نوف» innovation.
**Mode:** read-only. Nothing was posted, no ad was changed, nothing was committed. Windsor `get_data` was used read-only; `execute_action` was never called.
**Language note:** RULES.md (main rule, 28 Nov 23:20) says everything the owner reads is in simple Gulf Arabic. This English file is for the executive review. The owner gets an Arabic summary first, through «شمّا».

**Sources and labels.**
- **[V] Verified** means the number is read from data:
  - `executive/business_summary_2026-11-29.json` (receipts ledger, Dubai months);
  - Windsor Meta account 638060898452533 for 1–28 Nov;
  - Windsor Instagram 17841403036617481;
  - the marketing appendix of `audit/2026-11-28_مراجعة_الأنظمة_والواتساب.md`;
  - the baseline in `skills/eventana-ads/SKILL.md`.
- **[E] Estimate** means a stated assumption. Each one comes with the way we will measure it.
- **Rules applied:** 2,000 AED/month cap on all Meta spend, and any raise needs the owner's yes. Ads go only to 0777. Instagram placements only. B2B outreach is ON. Real themes and real prices. No «خلفية», no cakes, the clown never talks, never "all Emirates".

---

## 0. Executive summary

1. **Money [V].**
   - Net revenue over the 12 months was **929,694 AED** from **235 bookings**.
   - November is the best month of the year: **115,900 AED net** (132,689 gross minus 16,790 refunds), from 25 bookings at an average of **4,616 AED**.
   - Oct–Nov are the two strongest months even though recorded ad spend was the lowest of the year.
2. **Ads [V].** November live spend was 1,825 AED.
   - That bought 14,399 impressions, 5,596 people reached, 1,372 clicks and **190 WhatsApp chats**.
   - The blended cost was **9.6 AED/chat**. The current campaign alone costs **11.6 AED/chat**, and the last 7 days cost **14.4**. The cost is getting worse.
   - The cheapest ad was the old Mermaid video at **5.7 AED/chat**, and it is switched off.
3. **The biggest blind spot is from chat to booking.**
   - We cannot yet see which chats book. WhatsApp leads are tracked only from late Oct (115 in Nov) and show `nowBooked = 0`, because manual bookings never link to the lead (audit fact 7).
   - The pixel reports 0 purchases.
   - Our chat→booking figure (~10%) is the ads skill's estimate. It is not a measurement.
4. **Growth comes from efficiency and conversion before budget.**
   - Keeping 2,000 AED but fixing creatives, follow-up and upsell is projected at **+35% revenue over 3 months** compared with doing nothing (387k vs 287k AED).
   - A budget raise to 3,000 AED/month adds roughly another 84k. Operations cap it in January, at about 38 parties a month [E].
   - The raise is an **owner decision**, and we only recommend it once cost per booking is measured.
5. **Retention is almost unused [V].** Repeat rate is 4.6% of customers by receipts and 1.3% by events. B2B was switched off from 16 Oct until 28 Nov. Both are cheap growth that does not need ad money.

---

## 1. Growth model (inputs → outputs → money)

### 1.1 Formula chain

```
PAID (Meta, Instagram only, all to 0777)
  Impressions        I   = Spend S / CPM × 1,000
  Chats              C   = I × chat-rate          (= S / cost-per-chat)
  Qualified          Q   = C × q                  (date set, emirate we serve, budget fits, real party)
  Quotes             Qt  = Q × qt                 (package + price + delivery sent on 0777)
  Paid bookings      Bp  = Qt × close × seasonal index
NON-PAID
  Organic (reels/stories/profile) Bo, Website/app Bw, Repeat Br, Referral Bf, B2B Bb
TOTAL bookings       B   = min( Bp + Bo + Bw + Br + Bf + Bb , Capacity K )
Revenue              R   = (B − Bb) × AOV + Bb × AOV_b2b
Net revenue          Rn  = R − refunds
Contribution         CM  = Rn × (1 − v) − S       (v = variable-cost share: supplies, delivery, part-timers, print, balloons, fees)
Paid CAC = S / Bp ;  Blended CAC = S / B ;  Payback per booking = AOV × (1 − v) − CAC
```

### 1.2 Each node with its baseline

| Node | Baseline | Label | How we measure it (owner) |
|---|---|---|---|
| Spend S | 1,825 AED (1–28 Nov); cap 2,000; ≈64.5 AED/day | V (Windsor) | Daily month-to-date spend in the 11:17 log (حمدان) |
| CPM | 126.8 AED | V | Windsor `cpm` |
| Impressions I | 14,399; reach 5,596; frequency 2.57 | V | Windsor |
| CTR (all) / link | 9.5% / 2.1% | V | Windsor |
| Chat-rate (chats ÷ impressions) | 1.32% | V | Windsor `messaging_conversation_started_7d` |
| Cost per chat | 9.6 blended Nov · 11.6 current campaign · 14.4 last 7 days · best 5.7 (old Mermaid) | V | Windsor per ad, weekly (H3) |
| Chats C | 190 (Nov) | V | Windsor; cross-check against `whatsapp_leads.fromAds` from 28 Nov |
| Qualified share q | 60% | E | `whatsapp_leads.status` and party date filled. حصة tags each new lead q/not-q (reason: no date, Al Gharbia, budget, just browsing) |
| Quote share qt | 70% of qualified | E | Leads with status `quoted`, from حصة's daily log |
| Close rate (quote→booking) | 24% (gives ~10% chat→booking, the skill's Oct–Nov figure) | E | Needs H2 (link manual receipts to the lead by phone). Until then: bookings ÷ chats per month as an upper bound (Nov: 25/190 = 13%, which includes non-paid bookings) |
| Paid bookings Bp | ~19 of 25 in Nov (190 × 10%) | E | `whatsappLeads.byAd[].booked` after H2 |
| Non-paid bookings (organic, website, repeat, referral) | ~6/month; app checkout was 2 in Nov and 4 in Oct | E (app count V) | Organic vs paid keywords (M3), the «ستوري» keyword (S4), `finance_receipts.source='app'`, repeat flag |
| Repeat rate | 4.6% (26 of 570 customers by receipts); 1.3% by events | V | `repeatCustomers` monthly |
| B2B bookings Bb | 0 (B2B off 16 Oct–28 Nov) | V | `corporate_leads` stage + `receipt_id` (M3 in the finance appendix) |
| AOV | 4,616 Nov · 3,919 Sep–Nov · 3,942 over 12 months | V | `avgBookingValueAed`. 12 receipts at ≤0 AED pull it down (data-quality note) |
| Package mix (Nov) | Golden 7 (avg 6,051) · Silver 3 (6,152) · Summer 2 (5,214) · Bronze 5 (4,471) · Build-your-own 8 (2,726) | V (BYO includes mis-tagged manual packages) | byPackage, after F1 fixes the manual-package tagging |
| Refunds | 16,790 AED in Nov (12.7% of gross); 19,389 over 12 months | V | Refunds ledger (since 1 Oct) |
| Variable-cost share v | ~41% of net revenue (Dec–Sep: supplies, delivery, part-timers, print, balloons, fees, fabric, flowers, furniture). We use 42% → CM before ads ≈ 58% | E (from V totals, before cost per event exists) | F2 cost per event. Oct–Nov are excluded because the QuickBooks sync stopped on 28 Sep, so those expenses are incomplete |
| Fixed costs (not in CM) | Salaries ≈ 11.8k/month (12-month avg), van loan 3,889/month | V/E | Finance (خليفة) |
| Capacity K | ~38 parties/month effective: about 3 parties/day on weekend days and 2/day on weekdays, with demand concentrated on weekends (~70%) | **E: no verified data** | Count events per party date and weekday for the last 90 days, with the crew count (شيخة + خليفة). Highest month on record is 34 bookings (Jul) |
| Organic reach | 23,837 followers; profile reach 419/day (1–16 Nov, few reels) → 726/day (17–28 Nov, daily reels) | V | Windsor IG daily |

**Reading the chain [V].** The Nov ad funnel ran 1,000 impressions → 95 clicks → 13 chats, at 127 AED per 1,000 impressions. There are three levers:
1. **Chat-rate.** Driven by creative and the first frame. This is the cheapest lever.
2. **Close rate.** Driven by follow-up speed and quote quality.
3. **AOV.** Driven by the package mix and add-ons.

Budget is the fourth lever. It is capped by the rule and by operations.

### 1.3 Three-month projection (Dec 2026 – Feb 2027)

**Seasonal index on paid conversion [E]:**
- Dec 1.05: National Day 2–3 Dec plus the start of the winter break.
- Jan 1.10: Jan 2026 was the second-best month at 103k.
- Feb 0.85: Ramadan is expected to start around 8 Feb 2027 (astronomical estimate; confirm when announced). Mar 2026, the Ramadan month, was the weakest month at 28.9k.

**Sensitivity [V].** Dec 2025 was only 62k with 13 bookings. That was QuickBooks-era data, booked by money-in day. If Dec 2026 only matches a 0.8 index, scenario (a) December falls to about 81k.

| Assumption | (a) Current | (b) 2,000 cap, better efficiency | (c) Raise to 3,000/month (**owner decision**) |
|---|---|---|---|
| Spend/month | 2,000 | 2,000 | 3,000 |
| Cost/chat Dec / Jan / Feb | 12.0 flat (between 11.6 and 14.4) | 11.0 / 10.0 / 9.5 (H1 old winners, H7 hook fix; the 5.7–9.8 evidence) | (b) × 1.12 (diminishing returns when scaling) |
| q / qt | 60% / 70% | 60% / 72% (quote template, faster first reply) | same as (b) |
| Close | 24% | 25% / 26% / 27% (حصة follow-up within 24 h, max 3 touches) | same as (b) |
| Non-paid + B2B/month | 6 + 0 | 6–7 + 0/1/1 (repeat, referral, B2B at ~6,000 AOV [E]) | same as (b) |
| AOV | 4,200 | 4,350 (+3.5%: BYO → package, add-on attach) | 4,350 |

| Month | (a) chats · bookings · revenue · CM | (b) chats · bookings · revenue · CM | (c) chats · bookings · revenue · CM |
|---|---|---|---|
| Dec | 167 · 23.6 · 99.3k · 55.6k | 182 · 26.6 · 115.8k · 65.2k | 244 · 33.6 · 146.2k · 81.8k |
| Jan | 167 · 24.5 · 102.8k · 57.6k | 200 · 32.7 · 143.9k · 81.5k | 268 · 41.1 → **38 capped** · 167.0k · 93.8k |
| Feb | 167 · 20.3 · 85.2k · 47.4k | 211 · 28.9 · 127.2k · 71.8k | 282 · 36.0 · 158.1k · 88.7k |
| **3 months** | **500 · 68 · 287k · 161k** | **592 · 88 · 387k · 218k** | **793 · 108 · 471k · 264k** |
| Paid CAC / blended CAC | 119 / 88 AED | 91 / 68 AED | 102 / 84 AED |

**What the table says.**
- **(b) beats (a) by about 100k revenue and 58k contribution with no extra spend.** This is the plan.
- **(c) adds +3,000 AED of spend for +19 bookings, +84k revenue and +46k contribution.**
  - The marginal CAC is about 155 AED per booking. That is still well under the ~2,500 AED contribution per booking.
  - **However:** January hits capacity. About 3 bookings are lost, and every extra party is a weekend party, which raises crew-overtime and quality risk.
  - The raise only makes sense if (1) H2/H3 prove paid cost per booking is ≤ 100 AED, and (2) operations confirm weekday capacity. A weekday offer would move demand off the weekend.
  - Recommendation: **ask the owner in mid-December for a January-only test at 2,600 AED**, with the evidence.
- All contribution figures are before salaries and the van loan (≈15.7k/month fixed [E]).

---

## 2. Growth KPI framework

**Target logic:**
- **20% month over month** is used only where the base is small and the lever is fully ours: reels count, follower-to-chat, B2B pipeline, repeat. Small bases can grow fast.
- It is **not** used for revenue or bookings. Those are seasonal (Ramadan in Feb–Mar) and capped by capacity. They get seasonal targets.
- It is **not** used for cost metrics either. Those get floors and ceilings.

| # | KPI | Formula | Source | Baseline (Nov) | Dec target | Jan target | Logic |
|---|---|---|---|---|---|---|---|
| 1 | Net revenue | gross − refunds | business summary | 115.9k [V] | 115k | 140k | Seasonal; (b) path plus Nov actuals |
| 2 | Bookings | receipts (non-shop), by booking day | business summary | 25 [V] | 27 | 32 | Capacity ≤ 38 |
| 3 | AOV | value ÷ bookings | business summary | 4,616 [V]; 3,919 for Sep–Nov | ≥ 4,350 | ≥ 4,450 | +2–3%/month via mix; not 20% |
| 4 | Cost per chat | spend ÷ chats | Windsor | 9.6 blended / 14.4 last 7 days [V] | ≤ 11 | ≤ 10 | Skill target ≤ 10 |
| 5 | Chats | Meta conversations started | Windsor | 190 [V] | ≥ 180 | ≥ 200 | Follows from 4 at the cap |
| 6 | Qualified inquiries | leads tagged q | `whatsapp_leads` + حصة tag | not measured [E ~60%] | measured for 100% of leads | ≥ 120 | First month = measurement |
| 7 | Chat→booking | ad-linked bookings ÷ ad chats | `byAd.booked` after H2 | ~10% [E] | measured | ≥ 12% | Needs H2 deployed |
| 8 | Quote→booking | bookings ÷ quoted | lead status | ~24% [E] | measured | ≥ 26% | Follow-up lever |
| 9 | First-reply time (0777) | median minutes to first staff reply, 09:00–22:00 | `whatsapp_messages` echoes | not measured | measured | ≤ 15 min | Mums book whoever answers first |
| 10 | Paid CAC | spend ÷ ad-linked bookings | H3 weekly table | ~105–144 [E] | ≤ 110 | ≤ 100 | Skill target ≤ 100 |
| 11 | Repeat rate | customers with >1 receipt ÷ customers | `repeatCustomers` | 4.6% [V] | 4.8% | 5.2% | Slow-moving all-time ratio |
| 12 | Repeat/referral bookings per month | bookings flagged repeat or referral | receipts + referral code | ~1 [E] | 2 | 3 | Small base; +20–50% is sensible |
| 13 | Reels posted | count per week | IG API | 6 in 30 days, 0 on 19–26 Nov [V] | 6/week | 6/week | Floor, not growth |
| 14 | Reel skip rate (first 3 s) | median at 72 h | Windsor | 58.8–72.1% [V] | < 62% | < 60% | K2 hook standard |
| 15 | Saves + shares per reel | median | Windsor | 9 / 2 [V] | 12 | 15 | +20% MoM ok (small base, our lever) |
| 16 | Comments per week | count | Windsor | 0 [V] | ≥ 5 | ≥ 10 | From zero |
| 17 | Profile reach/day | avg | Windsor | 550 (726 in the last 12 days) [V] | 700 | 800 | Follows reel consistency |
| 18 | Story completion | last frame ÷ first frame reach | Windsor | 62% [V] | ≥ 65% | ≥ 67% | S3 lessons |
| 19 | Organic chats (keyword) | chats with an organic or «ستوري» keyword | keyword reader (M3/S4) | not measured | measured | ≥ 15 | Proves content → money |
| 20 | Website conversion | app paid orders ÷ checkout starts; app bookings per month | `orders`, `finance_receipts.source='app'` | 2 bookings in Nov [V]; abandoned carts 7 days = 0 [V] | measure sessions (GA/pixel) | ≥ 4 | Pixel must work first (H4) |
| 21 | Package share | named-package bookings ÷ all | byPackage | 68% Nov (45% Oct) [V] | ≥ 70% | ≥ 72% | Upsell lever |
| 22 | Add-on attach rate | events with ≥1 add-on ÷ events | `event_services` (N1) | not reported | measured | +5 pts | N1 report first |
| 23 | Refund rate | refunds ÷ gross | business summary | 12.7% Nov [V] | < 5% | < 5% | Find the cause of Nov's refunds (with خليفة) |
| 24 | B2B pipeline | prospects contacted · replies · proposals · won AED | `corporate_leads` | 0 [V] | 40 · 4 · 2 · 0 | 60 · 6 · 3 · 1 won | +20–50% MoM fine from zero |
| 25 | Contribution after ads | Rn × 0.58 − S | finance + Windsor | ≈ 65k [E] | ≥ 64k | ≥ 80k | Replace 0.58 with F2 actuals |
| 26 | Rules compliance | non-Instagram spend; month spend | Windsor | 2.49 AED leaked [V]; 1,825 | 0; ≤ 2,000 | 0; ≤ 2,000 | Hard rule |

---

## 3. Revenue and profitability strategy

| # | Initiative | Business value | Evidence | Priority | Owner | Resources | Success criteria |
|---|---|---|---|---|---|---|---|
| R1 | **Package-first quoting.** Every BYO chat gets the nearest package quoted next to it | BYO averages 2,726 vs Bronze 4,471. Converting 3 BYO a month ≈ +5k/month | Nov mix [V]; package share rose from 45% to 68% in one month | P1 | حصة + نوف | Quote template from the live catalogue | Package share ≥ 70%; AOV ≥ 4,350 |
| R2 | **Add-on upsell at quote and at D-7** (balloon arch, bubble house, clown act, face paint) | +200–400 AED/booking [E] | Add-on money already tracked (`receipt_addon_money`) | P1 report (N1), P2 message (N2: owner yes for the template) | نوف + حصة | N1 attach report; one approved template | Attach +5 pts; one message per event at most |
| R3 | **Bring back proven creatives** (old Mermaid 5.7, Bow 9.8) inside the current ad set | 30–40% more chats for the same 2,000 | Audit §1.4 [V] | P1 | حمدان | Existing footage; Saeed copy check | ≥ 60 AED and 3 days per ad; loser paused at > 1.3× |
| R4 | **Close-the-loop tracking** (H2 link manual receipts → lead; H3 weekly ad→booking table; H4 pixel/CAPI) | Makes CAC and ROAS real. It is a precondition for any budget raise | Facts 4 and 7 [V] | P1 | حمدان + ذياب | About 20 lines of code; no new keys | `byAd.booked` > 0; 100% of manual receipts with a phone linked |
| R5 | **Follow-up sequence** for quoted-not-booked leads: max 1 message/48 h, max 3, stop on "no", real prices | Close rate 24% → 27% ≈ +3 bookings/month [E] | Owner approved (RULES 28 Nov) | P1 (once the playbook says "LEARNED") | حصة | `hessa_playbook.md`; 0777 via Sultan | Quote→booking measured and ≥ 26% |
| R6 | **Seasonality calendar** (§4): National Day 2–3 Dec, winter break, New Year, Ramadan (~8 Feb 2027), Eid al-Fitr (~10 Mar 2027) | Ads and reels 2–4 weeks before demand | Mar 2026 = 28.9k (Ramadan) vs Apr = 100.5k [V]; «يلسة» Ramadan ad 11.4 AED/chat [V] | P1 | ميثا + حمدان | `marketingCalendar.ts` list | Each occasion has a reel and an ad slot ≥ 14 days ahead |
| R7 | **Ramadan / Eid product** (Ghabga «يلسة» setup, Eid kids' gathering, Garangao) | Fills the Feb–Mar dip | Proven Ramadan ad [V]; the 2026 dip [V] | P2 (proposal by 15 Dec, owner yes) | نوف | Existing inventory; price from the catalogue | Feb revenue ≥ 85k |
| R8 | **Repeat program**: birthday-anniversary reminder at 11 months + the existing win-back (600 AED off the next booking > 3,000) | A child has a birthday every year. 570 customers × even a 2% reactivation = 11 bookings | Repeat 4.6% [V]; win-back exists in code | P1 (owner yes for the template) | حصة + نوف | `winback.ts`; party dates from receipts | Repeat bookings 2–3/month; repeat rate ≥ 5.2% by Jan |
| R9 | **Referral offer**: "bring a mum" credit (e.g. a free add-on for both) | Cheapest CAC; mums share in groups | Saves/shares on the package-list reel (22/14) [V] | P2 (owner yes: offer + price) | نوف + حصة | Referral code on the receipt | ≥ 2 referral bookings/month |
| R10 | **B2B pipeline**: schools (sports day, graduation, Eid), companies (family day, National Day, Ramadan iftar for staff families), nurseries, compounds | Weekday demand uses idle crew capacity; corporate AOV ~6,000+ [E] | Corporate collateral + `corporate_leads` exist; B2B ON 28 Nov | P1 | مطر | Owner-approved first-touch template; proposal template from catalogue prices | 40 contacted/month, 2 proposals in Dec, first win by Jan |
| R11 | **Weekday offer** (Sun–Thu party, small discount or free add-on) | Moves demand off the capacity-bound weekend | Capacity model [E] | P2 (owner yes: price) | نوف + حمدان | One story set + ad copy variant | Weekday share +10 pts |
| R12 | **Price tests**: one variable at a time. Show "from" price vs full list price in the ad; Bronze+1 add-on bundle; Golden at 5,999 vs a 5,799 promo | Price-list images were 30–100% dearer per chat [V skill]; real price lines get the most re-reads in stories [V] | P2 | نوف (design) + حمدان (ads) | Owner yes before any new price | Cost/chat and close rate per arm at ≥ 60 AED, 3 days |
| R13 | **Refund root cause** (Nov 16.8k) | Each avoided refund is pure margin | Refunds ledger [V] | P1 | خليفة with حصة | Read-only refund reasons | Refund rate < 5% |
| R14 | **Collect receivables** (93,625 AED unpaid, 11,980 overdue) | Cash, not growth, but it funds growth | `outstanding` [V] | P1 (finance-owned) | خليفة | Existing reminders | Overdue = 0 |

---

## 4. Monthly marketing and content plan

### 4.1 Template (every month, written by the 1st)

1. **Last month's numbers:** KPIs 1–26 with targets, and red/green.
2. **Demand calendar:** occasions in the next 6 weeks, school holidays, and the booking lead time (2–4 weeks [E]; measure booking date vs party date).
3. **Budget pacing:** 2,000 cap ÷ days in the month = daily CBO. Any day above CBO counts as a raise and is told to the owner first. Month-end forecast is checked daily.
4. **Ads:** live ads with cost/chat; tests this month (one variable each); pause rule (1.3×, ≥ 60 AED, 3 days); keywords per ad.
5. **Content:**
   - Weekly themes for 6 reels a week, with hook type tagged.
   - 10 stories a day.
   - Organic keywords kept different from ad keywords.
   - Top-10 customer questions answered.
6. **Sales:** follow-up cadence, quote template changes, upsell focus.
7. **Retention / B2B:** reminders due this month, pipeline targets.
8. **Innovation:** at most 3 ideas, each with a test plan.
9. **Risks and owner decisions needed:** one line each.

### 4.2 December 2026 plan (within the rules)

| Item | Plan |
|---|---|
| Budget | 2,000 AED, about 64.5 AED/day, flat. Front-loading for National Day is only done after telling the owner (rule). |
| Ads week 1 (1–7 Dec) | Duplicate the old Mermaid and Bow videos into ad set `120254723630330422` with new keywords (H1). Keep the best current ad (Mermaid door, 9.2). Pause the full clown cut (0 chats). |
| Ads weeks 2–4 | Run the new hook version of the motion reel (H7, target s1→p25 ≥ 60%). Promote 1 organic reel that passes K4 (≥ 15 saves or skip < 58%). Run a winter-break angle: «إجازة الشتاء… حفلة في حديقة البيت». |
| National Day (2–3 Dec) | Awareness reel and story with real flag-colour footage only. It is too late to sell National Day parties, so the call to action is a "winter break" booking. |
| Winter break / New Year | Reels: garden before/after, bubble house, themes vote, Golden package list (the 18 Nov formula). Stories: an honest price line on frame 1, the offer on the last frame, all 10 posted in one batch. |
| Ramadan prep | By 15 Dec: نوف sends the owner the Ramadan/Eid product proposal. By 10 Jan: «يلسة»-style creative ready. Ramadan ads start about 2–3 weeks before ~8 Feb. |
| Sales | حصة: first reply ≤ 15 min, a quote with the package next to BYO, follow-up at 48 h (max 3). Starts after "LEARNED". |
| Retention | First birthday-anniversary list (Dec 2025 customers), template sent to the owner for a yes. |
| B2B | مطر: 40 schools/companies/nurseries contacted with the approved template. Two proposals focused on Jan–Mar school events and Ramadan staff-family evenings. |
| Measurement | H2/H3 live by 7 Dec. Pixel/CAPI status line. Keyword reader (M3). Story engine in git before stock ends on 3 Dec (S1). |
| Not allowed | Raising the budget, any placement besides Instagram, moving ads off 0777, AI-only openings for themes, new prices without the owner's yes. |

---

## 5. Scorecards per growth employee

### «حمدان»: ads
- **Objective:** most bookings per dirham within 2,000 AED/month, Instagram only, to 0777.
- **KPIs, baseline → Dec target:**
  - cost/chat 14.4 (7 days) → ≤ 11;
  - chats 190 → ≥ 180;
  - paid CAC ~105–144 [E] → measured and ≤ 110;
  - non-Instagram spend 2.49 → 0;
  - month spend ≤ 2,000.
- **Deliverables:**
  - daily 11:17 log with month-to-date and placement lines;
  - weekly ad→chat→booking→AED table (Thursday);
  - H1 test result;
  - creative tag sheet;
  - pixel/CAPI status.
- **Quality standard:** every decision has its number next to it. Tests follow ≥ 60 AED / 3 days / 1.3×. Professional naming. Real themes.
- **Dependencies:** ذياب (H2 link, keyword reader); كفو (new versions); سلطان (pixel check); owner (any raise).

### «ميثا»: content
- **Objective:** content that brings chats and saves, built on real customer questions.
- **KPIs:**
  - saves+shares per reel 9/2 → 12;
  - comments/week 0 → ≥ 5;
  - profile reach 550 → 700/day;
  - organic keyword chats: not measured → measured.
- **Deliverables:**
  - weekly ideas file (7 ideas, a top-10 questions block, a research block);
  - voice file `raw/team/eventana_voice.md`;
  - occasion calendar 3 weeks ahead;
  - organic keyword list.
- **Quality standard:** Saeed PASS. Real footage in the first second. Real price. One keyword. No banned words.
- **Dependencies:** حصة (questions); مايد/library (footage); ذياب (keyword reader).

### «كفو»: reels
- **Objective:** 6 reels a week that stop the scroll and feed paid creatives.
- **KPIs:**
  - reels/week ~1.5 → 6;
  - median skip 66% → < 62%;
  - avg watch 5.3 s → ≥ 6.5 s;
  - 1 promoted reel per fortnight.
- **Deliverables:**
  - a 3-reel buffer in git;
  - 24 h and 72 h metrics line per reel;
  - the H7 hook version;
  - the `kafu` production skill restored in the repo.
- **Quality standard:** frame 0 is real setup footage. Text inside the safe zone. Soft music. The clown never talks. One hook variable per reel.
- **Dependencies:** ميثا (scripts); footage library; حمدان (promotion).

### «مهرة»: stories
- **Objective:** daily reach to followers that turns into chats.
- **KPIs:**
  - completion 62% → ≥ 65%;
  - S1→S2 loss ≤ 10%;
  - «ستوري» chats: not measured → measured;
  - posting on time 10:00 (actual 12:47 on 28 Nov) → on time ≥ 6 of 7 days.
- **Deliverables:**
  - story engine in git (before 4 Dec);
  - `stories_posted.log` from API ids;
  - 3 Highlights (packages, themes, how to book).
- **Quality standard:** real photos, an honest price line, the eventanauae.com band on any booking mention, all 10 posted in one batch.
- **Dependencies:** ذياب (engine); Marsha (Highlights may need the phone).

### «حصة»: follow-up and sales
- **Objective:** turn chats into paid bookings and bring customers back.
- **KPIs:**
  - quote→booking ~24% [E] → ≥ 26%;
  - first reply: not measured → ≤ 15 min;
  - qualified-tag coverage 0 → 100%;
  - repeat/referral bookings ~1 → 2/month.
- **Deliverables:**
  - finish the playbook ("LEARNED");
  - daily lead log (new, qualified, quoted, booked, lost, with reason);
  - follow-up and win-back templates for the owner's yes.
- **Quality standard:** max 1 message per 48 h and 3 per lead, stop on no, real prices, 0777 only, ask Marsha when unsure, no personal data in reports.
- **Dependencies:** سلطان (0777 access); ذياب (H2 link); نوف (upsell offers); owner (templates).

### «مطر»: B2B
- **Objective:** a weekday and corporate revenue line that uses idle capacity.
- **KPIs:**
  - contacted 0 → 40/month;
  - replies → 4;
  - proposals → 2;
  - won AED → first deal by Jan.
- **Deliverables:**
  - target list (schools, nurseries, companies, compounds by emirate, no Al Gharbia);
  - AR/EN proposal template from catalogue prices;
  - weekly pipeline in the log;
  - Tabby live status.
- **Quality standard:** only owner-approved templates; prices only from the live catalogue; every lead has a stage and a next step.
- **Dependencies:** owner (template yes); ذياب (pipeline fields M3); نوف (school/corporate bundles).

### «نوف»: innovation
- **Objective:** a higher AOV and new seasonal products with a known margin.
- **KPIs:**
  - AOV 3,919 (Sep–Nov) → ≥ 4,350;
  - package share 68% → ≥ 70%;
  - add-on attach: not reported → measured;
  - 1 tested idea per month.
- **Deliverables:**
  - N1 add-on attach report;
  - Ramadan/Eid product proposal (by 15 Dec);
  - weekday offer and referral offer designs;
  - price-test plan.
- **Quality standard:** at most 3 ideas a month, each with owned vs to-buy, staff, price, estimated margin (marked "estimate" until F2), risk and a 1-line test. Nothing is published without the owner's yes.
- **Dependencies:** خليفة (F2 cost per event); شيخة (inventory, capacity); حمدان and مهرة (test channels).

---

## 6. Owner decisions needed (one word each, through «شمّا»)

1. Approve the follow-up, win-back and anniversary templates for حصة.
2. Approve the referral and weekday offers (the prices, once نوف proposes them).
3. Approve the B2B first-touch template for مطر.
4. **January budget test at 2,600 AED** (scenario c-lite). It is only asked once H2/H3 show paid CAC ≤ 100 AED and operations confirm capacity.

## 7. Data gaps that block a better model

1. Cost per booking per ad: H2 + H3.
2. Pixel/CAPI purchases: H4.
3. Real capacity per day and the weekend split: a read-only events query.
4. Cost per event: F2.
5. Package tagging of manual bookings: F1.
6. Organic vs paid attribution: M3/S4 keywords.
7. Recorded ad spend lags live spend: Nov expenses show 795 AED vs 1,825 AED live. Use Windsor for spend.
