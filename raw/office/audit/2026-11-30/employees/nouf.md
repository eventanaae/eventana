# Employee audit: «نوف» (Nouf), service innovation
Master audit 30 Nov 2026, group 3. Data citations: [DB] read-only `/api/team/query`, 30 Nov.

## A. Profile
- **Role:** monthly new service, add-on and package ideas from trends, what customers order, and margins (skill `eventana-innovation`, 19 lines before this audit; charter "Service innovation").
- **Compared with a full-time product/innovation manager:** a professional runs a stage-gate pipeline (evidence → concept → business case → cheap test → launch → post-launch review), keeps the demand data current, and measures revenue from new items. The skill had a 1-line test plan and no data source that holds manual-booking add-ons.
- **Prompt:** `trig_01BvApyB3tEQ6jc1RUnfPLj1` "نوف: أفكار الخدمات الشهرية", the 3rd of each month 12:37 Dubai, old chat. First run 3 Dec.
- **Execution history:** `ai_runs`: 0. Owner tasks: none. Files: no `raw/office/innovation/` folder exists. Logs: Nouf is mentioned only in prompt lists (`updates/2026-11-28.md`, `2026-11-29.md`). **No deliverable yet** (the job has not reached its first slot).
- **Cost:** none.

## B. Error register (real count: 6)
Coverage: skill, prompt, `ai_runs`, tasks, logs, and the data the job would use (`events`, `event_services`, `finance_receipts.line_items`, catalogue). The job has never run, so execution errors can't exist yet.

| # | Error | Evidence | Root cause | Impact | Sev | Fix | Owner | Status | Verify | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Monthly prompt sends the ideas to the owner on WhatsApp | `trig_01BvApyB…` step 4: `notify {to:"Sheem", headline:"أفكار نوف"}` vs RULES "MEETING ONLY, NO WHATSAPP" (29 Nov 00:50) | prompt older than the rule | breach on 3 Dec | high | route to the meeting (today's log block) | main chat | needs-approval (scheduler) | prompt text | — |
| 2 | Skill points to a demand source that misses ~90% of sales | skill "orders/add-ons from the catalogue and bookings"; `event_services` has 3 rows for Sep–Nov events, while receipts hold the add-ons (e.g. Medium Main stand ×12, Chocolate fountain ×3) | manual bookings store add-ons only on receipts | ideas built on an empty table | high | line-items query in the skill | نوف | fix-in-PR #197 | query returns data | tested: 25+ items |
| 3 | Prompt step 1 uses `/api/team/status` for "what customers book" | trigger text | status gives counts, not line items | shallow analysis | low | use the line-items query | نوف | fix-in-PR #197 (skill) | — | — |
| 4 | Skill lacks the owner rules that bind new items | no mention of «NEVER CREATE ON YOUR OWN», Movie Night, «خلفية», cakes | written 26 Nov, before the rules | an idea could be created or worded against her rules | med | rules block in the upgrade | نوف | fix-in-PR #197 | skill text | done |
| 5 | A best-seller that isn't on the website was never examined | "Eventana Exclusive Package": 10 sold, AED 34,998 (Sep–Nov receipts); not in `/api/catalogue` (9 packages) | no demand review yet | possible online revenue missed | med | first idea candidate for 3 Dec (owner decides) | نوف | open | idea page | — |
| 6 | No test-result review step: ideas never close the loop | skill "Monthly: max 3 ideas … test plan" with no review of the previous tests | method gap | ideas pile up untested | med | stage-gate with review first (skill) | نوف | fix-in-PR #197 | review section in each file | — |

**Count: 6 genuine errors.** Nouf has not run yet, so the rest of the 25 don't exist; coverage is listed above.

## C. Development register (15 feasible)
| # | Current | Proposed | Justification | Value | Tools | Cost | Plan | Owner | Deadline | Success | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | — | Stage-gate one-pager per idea | stage-gate method | fewer bad launches | skill | 0 | skill | نوف | 3 Dec | each idea has 6 sections | in PR #197 |
| 2 | Empty data | Receipt line-items demand table monthly | evidence-based product | real demand | SQL | 0 | skill | نوف | 3 Dec | table in the file | in PR #197 |
| 3 | — | Attach-rate KPI baseline (receipts with ≥ 1 add-on) | upsell measurement | ABV growth | SQL | 0 | 3 Dec | نوف | 3 Dec | baseline set | planned |
| 4 | — | Productise "Exclusive" (contents, price, website listing) | proven seller | online sales | catalogue | 0 | idea → Marsha → owner | نوف | 3 Dec | decision | needs-approval |
| 5 | — | Station bundle (corn / ice cream / chocolate fountain / sliders) as one add-on | 15 station sales Sep–Nov | higher attach | catalogue | 0 | idea | نوف | 3 Jan | test with 5 enquiries | planned |
| 6 | — | Ramadan / Garangao and Eid offers from what we own | seasonal demand (Ramadan ≈ 8 Feb) | fill the Feb–Mar dip ([FG] §4.2) | inventory_assets | 0 | brief with Matar | نوف | 15 Jan | idea at the owner | planned |
| 7 | — | Theme demand map (Polo 7, Bow 7, Mermaid 5, K-Pop 4; 30 custom) | demand sensing | right new themes with photos | events.theme_id | 0 | monthly | نوف | 3 Dec | top-5 list | planned |
| 8 | — | Custom-theme brief analysis (what people ask for that we don't have) | voice of customer | new themes | events.custom_theme | 0 | monthly | نوف | 3 Jan | 3 recurring asks | planned |
| 9 | — | 0777 question mining (Sheikha's playbook) for missing services | VoC | ideas from real asks | settings.sheikha_playbook | 0 | monthly | نوف | 3 Dec | 3 asks cited | planned |
| 10 | Margin guessed | Margin from Khalifa's bill of materials (FI-06) | business case | no loss-makers | BOM | 0 | after FI-06 | نوف+خليفة | 31 Jan | margin per idea | planned |
| 11 | — | Capacity check per idea (single Bubbles House, crew on party day) | operations fit | no over-selling | inventory_holds | 0 | each idea | نوف | 3 Dec | capacity line | planned |
| 12 | — | Cheapest test library (story poll, Sheikha line, 5-enquiry offer) | lean testing | cheap learning | Instagram, 0777 | 0 | each idea | نوف | 3 Dec | test run monthly | planned |
| 13 | — | Decision rule written before each test | avoids hindsight bias | honest results | file | 0 | each idea | نوف | 3 Dec | rule present | planned |
| 14 | — | Post-launch review at 30/90 days (sales, margin, complaints) | benefits realisation | kill or keep | receipts, ratings | 0 | per launch | نوف | rolling | review done | planned |
| 15 | — | Competitor watch quarterly (Wild Child, PartyMonster, Kids Zone, from the 29 Nov website audit §12) | market intelligence | positioning | web | 0 | quarterly | نوف | Mar | 1-page note | planned |

## D. Work plan
| Cadence | Outcome | KPI (formula · source · baseline · target) |
|---|---|---|
| Monthly (3rd) | review last tests, then ≤ 3 ideas with evidence, cost and a test | ideas tested ÷ proposed · innovation file · 0/0 · ≥ 1 test a month |
| Quarterly | competitor watch, theme map | revenue from items launched in the last 6 months · receipts · 0 · tracked |
| Annual | service roadmap with the owner (seasons, new packages) | attach rate · line items · baseline 3 Dec · +2 pt a year |

**Active projects:** first monthly file on 3 Dec (`raw/office/innovation/2026-12.md`), using the line-items table.

## E. Executed
1. **Skill upgraded** (`eventana-innovation`, PR #197): owner rules, the real demand source with its query, the stage-gate method, KPIs.
2. **Test on a real assignment:** "What do customers actually buy beyond the package?" Line-items query run read-only for Sep–Nov. Result:
   - Top lines by value: Golden 59,990 (10) + "Golden Birthday" 17,997 (3); Bronze 46,787 (13); "Eventana Exclusive Package" 34,998 (10); Silver 23,895 (5); Medium Main stand 20,050 (12).
   - Stations: chocolate fountain 4,520 (3), ice cream 3,750 (4), burger sliders 3,700 (2), corn 3,600 (4).
   - **Conclusion for 3 Dec:** two evidence-backed candidates, the Exclusive package online and a station bundle. Both need Marsha's yes, then the owner's.
3. Needs approval: B-1 (prompt), C-4 (productising Exclusive).
