# Eventana Executive Management Review: Organisation, Operations and Risk
**Date:** 29 Nov 2026 (prepared 28 Nov evening, Dubai). **Status:** draft for the owner «شيم» (Founder & CEO). Read-only: nothing was changed, sent or committed while writing it.
**Language note:** RULES.md «CURRENT STATE» (28 Nov 23:20) says everything the owner reads must be in simple Gulf Arabic, and a report for an outside reviewer gets an Arabic version for the owner first. This English text is the working/review copy. An Arabic summary must go to the owner (through شمّا) before she is asked to decide anything in it.

**Sources (all read in full or by section):**
- Audit of 28 Nov: `raw/office/audit/2026-11-28_virtual_office_audit.md` (Parts 0–0.4, Appendices A–E), Arabic summary `2026-11-28_ملخص_التدقيق.md`.
- Systems review: `raw/office/audit/2026-11-28_مراجعة_الأنظمة_والواتساب.md`, with the appendices *dhiab_ops_dashboards*, *sultan_hessa_whatsapp_data*, *finance_ops_growth* and *marketing*.
- `raw/office/recovery/2026-11-29_recovery_plan.md` (approved in full by the owner, RULES 28 Nov 23:55).
- `raw/RULES.md`, `raw/HANDOVER.md`, the 14 skills in `ev-work/.claude/skills/*/SKILL.md` (charter = `eventana-team`).
- Verified numbers: `raw/office/executive/business_summary_2026-11-29.json` (12 months to 30 Nov 2026, AED, Dubai months).

**Evidence rule used here:** a number is quoted only if it appears in one of these sources. Where none exists the text says **no baseline**. Audit labels are kept as given (OPERATIONAL / CONFIGURED-UNTESTED / PROMPT-DOCS ONLY / NOT IMPLEMENTED).

---

## Executive summary (10 points)
1. **Business context (verified):** 12-month net revenue **AED 929,694** from 235 confirmed bookings (average AED 3,942). November is the best month in the window: **AED 115,900 net**, 25 bookings, average AED 4,616. Accounts receivable stand at **AED 93,625** (9 invoices; 2 overdue, AED 11,980). Repeat rate is **1.3%** by the CEO definition and **4.6%** on the receipt book.
2. **The management system is thin.** 14 AI roles and 6 humans exist on the roster. In practice, only شمّا and شيخة (inside the API, 24/7) run reliably. 20 of 21 recurring jobs fire into one old chat. Khalifa, Matar, Nouf and Hamdan's weekly and monthly reports have never run.
3. **No single executive is accountable for performance.** The owner is the only cross-functional decision-maker. شمّا coordinates and reports but has no mandate over priorities, KPIs or improvement.
4. **Recommendation:** extend **شمّا from Secretary to Chief of Staff (the GM role)**. She becomes the single accountable executive for the management system: plan, KPIs, scorecards, reviews, the improvement register and the risk register. She keeps every secretary duty. The owner keeps final authority on strategy, money, people and policy. No new role is created.
5. **"Growth Manager" and "Operations Manager" do not exist in any Eventana file.** The nearest text is حمدان's skill ("the ads manager and project manager") and RULES' "Marsha = operations + design". «كفو ونص» is the growth manager for **مذاكرتي**, not Eventana, and must not be reused here (HANDOVER §2 forbids mixing the two). Recommended holders: **Growth lead = حمدان** (paid acquisition plus the ad → chat → booking funnel). **Operations lead = Marsha** (human, accountable for party delivery), with **شيخة as her operations coordinator**. Marsha's title change is an HR decision for the owner.
6. **Largest operational risk:** manual (WhatsApp/Ops) bookings do not reserve inventory, so the same inflatable can be booked twice. In November, 22 of 25 bookings were staff-created Ops receipts (channel "dashboard"), the path with no hold; 2 came through the app and 1 through a manual pay-link.
7. **Largest platform risk:** the old chat. If it restarts, is busy or is archived, stories, reels, ads reviews and team reports all stop. Instagram/ads jobs must stay in it because the owner ruled out a Windsor key (RULES 28 Nov).
8. **Content cliff:** pre-rendered stories run out on **3 Dec**, and the story engine was lost on 22 Nov. The recovery plan puts the engine in Phase 3 (roughly 10–13 Dec). It must be pulled forward.
9. **Numbers disagree across screens.** For example, November ad spend is AED 795 in the ledger-based summary but AED 1,824 month-to-date in Meta via Windsor. Manual bookings show AED 0 in the CEO tables. 0 of 1,274 expenses are linked to a party, so profit per party, package or ad cannot be computed yet.
10. **Plan:** a 90-day roadmap tied to recovery Phases 0–6, a management calendar that fits the existing schedule, 16 scorecards, a RACI matrix, a 15-item improvement register and a 12-item risk register (below).

---

# PART A: Organisation and management

## A1. Management audit of the structure

### A1.1 Roles as they really operate (audit Part 0.1 and Appendix A)
| Role | Holder | Skill text | Schedule / runtime | Audit status (28 Nov) | Reports to (actual) |
|---|---|---|---|---|---|
| Founder & CEO | شيم (human) | charter | — | final authority | — |
| Operations + design | Marsha (human; English only; off Tuesdays) | RULES, charter | 0777 phone | live | owner (admin items), field team below |
| Field team | Dindo, Diana, Gloria, Jane (humans) | charter only | auto crew assignment | live | Marsha |
| Secretary | شمّا | eventana-secretary (stale vs RULES) | 17:12, 17:25, 21:07 (old chat) + 24/7 WhatsApp in API | **OPERATIONAL** | owner |
| Marsha's assistant, inventory, suppliers | شيخة | eventana-inventory (stale) + probably eventana-marsha-design | 24/7 in API + hourly :13 (old chat) | **OPERATIONAL, known faults** | Marsha / شمّا |
| Ads | حمدان | eventana-ads | daily 11:17; Thu, 1st and 1 Dec never run | daily **OPERATIONAL (1 run)**; weekly/monthly **UNTESTED** | شمّا |
| Content | ميثا | eventana-content | Sat 13:17 | **OPERATIONAL (1 run)** | شمّا |
| Reels | كفو | eventana-production (+ missing `kafu` skill) | 13:23 prep / 20:00 post | **PARTIAL** (2 of 7 days) | شمّا |
| Stories | مهرة | eventana-production | 10:00, 22:37 | **PARTIAL / DEGRADED** (3 of 8 days, all late) | شمّا |
| Footage | مايد | **none** (roster line only) | 12:47 | **OPERATIONAL (1 run)**; clip collection paused by RULES | شمّا |
| Reviewer | سعيد | eventana-reviewer | **no own run** | **PROMPT ONLY (embedded)** | — |
| Follow-up | حصة | eventana-followup (stale) | 11:52 | **CONFIGURED, NOT DELIVERING** (0 drafts) | شمّا |
| B2B + Tabby/Tamara | مطر | eventana-b2b | Mon 12:27 | **UNTESTED** (first run 30 Nov) | شمّا |
| Innovation | نوف | eventana-innovation | 3rd 12:37 | **UNTESTED** (first run 3 Dec) | شمّا |
| Website / QA | ذياب | eventana-qa | 09:23 | **PARTIAL** (site blocked from the cloud; E2E red since 21 Nov) | شمّا |
| Systems + laptop | سلطان | eventana-systems (stale) | 10:47, Wed 11:37, laptop session | Meta check **OPERATIONAL**; gap audit **UNTESTED**; laptop only when on | شمّا |
| Finance | خليفة | eventana-finance | Thu 13:13 | **UNTESTED** (first run 3 Dec) | شمّا |

### A1.2 Roles that exist only on paper (evidence: audit A §16.2, Part 0.1, RULES line 34)
- **Party-readiness auditor (D-2):** a roster line only. RULES calls it "proposed… not built yet, need owner OK". `sweepPrepAtRisk` checks only unfinished tasks within 3 days.
- **Marsha's design assistant:** the skill exists but no task or code runs it, and its delivery channel is "until a sending channel is set up". The Canva-drafts section of the inventory skill overlaps it.
- **Comments & DMs and Customer experience** (inside follow-up): no skill text and no task. IG comments are readable (0 in 30 days); IG DMs are refused by Windsor.
- **Search pages (20 landing pages):** no skill text and no task.
- **Footage lead (مايد):** no skill text at all. Clip requests to Marsha are paused (RULES 28 Nov).
- **Reviewer (سعيد):** "the maker writes the PASS". There is no independent check (marketing appendix §2).
- **Print & suppliers coordinator:** "proposed, not built". In code, Sheikha's `contact_supplier` (max 10/day) is the only supplier function.
- **Hamdan's weekly/monthly, Khalifa, Matar, Nouf, Sultan's gap audit:** scheduled but never run.

### A1.3 Overlaps
| Overlap | Evidence | Effect | Resolution |
|---|---|---|---|
| شيخة vs Marsha design assistant | inventory skill has a Canva-drafts section; charter lists the design assistant as a separate row | Nobody is clearly accountable for drafts | Give drafts to شيخة; retire the separate row; the D-2 auditor joins her role |
| سلطان vs ذياب on code, security and deploy | both have code/deploy write access; the recovery plan splits S1–S8 between them | Two owners for one fix | سلطان = integrations, keys, infra; ذياب = app code, tests, dashboards; one named owner per CI item |
| حمدان "project manager" vs شمّا coordination | ads skill line 8 | Ambiguous programme lead | حمدان is project lead for growth only; شمّا is the cross-team lead |
| حمدان vs كفو/ميثا on creative | the ads skill builds reels through production | Creative made outside the reviewer flow | Ads creative goes through ميثا → سعيد → كفو like organic |
| حمدان vs خليفة on ROAS | charter splits "chats/bookings per ad" and "profit per ad" | Two numbers for one KPI | خليفة owns money definitions; حمدان owns attribution counts |
| شمّا vs شيخة on WhatsApp and the office sync | the 17:12 task is "شمّا + شيخة" | Unclear who owns the office snapshot | شمّا owns the sync and the office page |
| Main chat vs سلطان on the laptop | RULES line 17 ("main chat does the laptop work") vs charter "only Sultan" | Conflicting instruction | RULES wins; fix the skill text (owner task #26) |
| حصة, شيخة, سلطان on customer messages | Hessa asks Marsha; sends from 0777 via the laptop | Three hand-offs per customer reply | 0777 send mode (Phase 4) removes the laptop step |
| ذياب and مطر on Tabby | both skills | — | مطر = partner relationship; ذياب = code |

### A1.4 Gaps: responsibilities nobody owns
1. **Monitoring and verified completion.** Scheduler "SUCCEEDED" only means the wake-up was delivered. No watchdog and no retry exist. The recovery plan assigns it to سلطان (Phase 0 `ai_runs`).
2. **One KPI definition per metric.** The same KPI is computed 3–4 ways across Home, CEO, Leads and the Office (dhiab §1.5). No owner is named.
3. **Accounts receivable and collections.** AED 93,625 is unpaid, AED 11,980 of it overdue. Invoice reminders are opt-in per invoice. No skill owns chasing.
4. **Cost per event.** خليفة is named, but no role owns the data capture: the expense form never sends `event_id`, so 0 of 1,274 expenses are linked.
5. **Procurement and company purchases.** RULES makes these admin (owner decides). Supplier quotes and price comparisons (`supplier_items`) have no analyst.
6. **Privacy and data protection.** No policy owner. The owner ruled "keep ALL customer conversations forever" (RULES). The systems review recommends a retention rule, opt-out handling and a PDPL check (R10).
7. **Field-team performance and scheduling.** Crew is auto-assigned and ratings exist (`event_ratings`), but nobody reviews them.
8. **Unanswered-lead response.** No alert exists. Hessa is not delivering. 115 new WhatsApp leads in November show 0 linked bookings (the link is broken, not proof of zero sales).
9. **AI cost control.** The old chat has cost about US$1,781 since 22 Oct, and the run-rate is US$1,200–1,500/month. No budget owner is named, and the plan proposes ceilings.
10. **The continuous-improvement and risk registers.** They don't exist (designed in A5 and B7).
11. **QuickBooks as book of record / VAT.** It is not reconciled with Ops, and QuickBooks access needs the owner to sign in again (finance appendix §1.6).

### A1.5 Reporting lines and communication (as built)
- All AI agents → day log `raw/office/updates/<date>.md` → شمّا (17:25 meeting, 21:07 report) → owner on WhatsApp. There is no direct agent-to-agent messaging; "X asks Y" means a line in a file (audit Part 0.3).
- Owner requests → `ai_owner_tasks` (task protocol, live 28 Nov) with one assignee → automatic WhatsApp updates from شمّا.
- Marsha ↔ شيخة on WhatsApp (24/7, API). Team → Marsha only through `/api/team/notify`: one task at a time, never on Tuesdays unless urgent.
- سلطان → «NEED MARSHA» in `sultan_inbox.md` → شيخة → Marsha.
- Field team ← Marsha.
- **Weakness:** every AI line runs through one chat and one secretary, and the escalation path depends on the 17:25 task running.

### A1.6 Decision rights (current, newest rule wins)
| Decision | Current holder | Source |
|---|---|---|
| Strategy, money, prices, new services, budgets | Owner | charter rule 2; innovation skill |
| Ad budget increase / new spend line | Owner (via شمّا) | charter rule 2, RULES |
| Pause or improve ads within the 2,000 AED cap | حمدان | ads skill |
| Website/app fix, merge and deploy | Team, after type-check + unit tests; tell the owner after | RULES 28 Nov 22:20 (overrides the old «موافقة» gate) |
| DB writes through the rw window | سلطان, owner approves each write | charter access matrix (not overridden) |
| Bookings, receipts, invoices, discounts up to 100% | Marsha, شيخة | RULES 28 Nov |
| Salaries, leave, hiring, policies, company purchases | Owner ("admin") | RULES 28 Nov |
| Customer follow-ups from 0777 | حصة, within limits (1 msg/48 h, max 3, stop on no, real prices) after «LEARNED» | RULES 28 Nov |
| B2B first contact | مطر, owner-approved templates | RULES 28 Nov (B2B ON) |
| Theme or character change | Owner | charter rule 4 |
| Publishing to Instagram | كفو/مهرة after a سعيد PASS | charter access matrix |
| **Unresolved conflict:** customer refunds | Charter lists refunds as ADMIN; RULES 28 Nov lists only salaries, leave, hiring, policies and purchases as admin | Owner to confirm in one word |

---

## A2. Executive leadership recommendation

### A2.1 What the business needs from the role
- One accountable owner of **business performance, planning and continuous improvement** below the CEO.
- Cross-functional sight (sales, ops, finance, content, systems).
- An existing channel to the owner that respects the "one voice" rule.
- Independence from building work, so the role can judge it.
- Evidence of reliable operation.

### A2.2 Candidate assessment (existing roles only)
| Candidate | Strengths (evidence) | Weaknesses (evidence) | Fit |
|---|---|---|---|
| **شمّا** (secretary) | The only OPERATIONAL coordination role (17:12/17:25 ran 27–28 Nov; 21:07 ran 28 Nov). 24/7 owner line in the API. Already the sole voice to the owner (charter rule 1). Runs the task protocol notifications. Already "coordination and reporting" lead of the recovery plan and of the systems review. Authority to "decide the rest yourself" (skill) | Skill out of date with RULES. WhatsApp Shamma has no executable tools. The inbox is not polled between turns. The scheduled part depends on the old chat. No KPI ownership today | **Best fit, with an extension** |
| **سلطان** (systems) | Technical lead of the recovery plan; owns integrations and the gap audit | Builder of most fixes (he would grade his own work). Laptop-dependent. The gap audit has never run. Narrow (systems) | No. Keep as technical lead |
| **حمدان** (ads) | Skill calls him "project manager"; decides on numbers | Only 1 run. Scope is paid ads. Per-ad bookings not tracked. Weekly/monthly never ran | No. Growth lead (A2.4) |
| **خليفة** (finance) | Owns money definitions; natural owner of P&L KPIs | Never run. No cost-per-event data. QuickBooks needs re-auth | No. KPI/finance controller |
| **شيخة** (ops assistant) | 24/7, has real tools (bookings, receipts, reminders, suppliers) | Assistant to a human; English-facing; known faults (cap silence, prompt conflict); executor, not planner | No. Operations coordinator |
| **Marsha** (human) | Runs operations and design, approves bank items, real authority over party delivery | One person, already overloaded (one-task-at-a-time rule, off Tuesdays). No finance/marketing scope. Admin items go to the owner | No for GM. Yes for the Operations lead |

### A2.3 Recommendation: extend شمّا to **Chief of Staff (GM role)**
**Accountable for:** the management system, meaning the plan, KPIs, reviews, scorecards, the improvement register and the risk register, and for making sure every agent delivers against its scorecard. She is accountable for **running** the business review. She is **not** accountable for decisions the owner reserves.

**What changes (additions to `eventana-secretary`, to be written by شمّا under owner task #26 after the owner says «موافقة»):**
1. **Weekly business review** (Thursday, after خليفة and حمدان report) and **monthly management review** (the 4th). She prepares the KPI pack from one metrics source (CI-10) and writes the actions into the register.
2. **Priorities:** sets each AI employee's weekly top 3 within approved plans. Reassigns `ai_owner_tasks` between AI employees when an assignee is blocked (T11 in the recovery plan already supports handover).
3. **Acceptance:** applies the recovery plan's rule that "no employee is called operational until 3 verified runs are recorded in `ai_runs`". She marks scorecard status green/amber/red.
4. **Registers:** owns the continuous-improvement register (A5.2) and the risk register (B7). Every item has one owner and a date.
5. **Corrective action:** may pause an AI job that breaches its cost ceiling or fails 2 runs in a row, then tells the owner (one line). She opens a CI item when a scorecard trigger fires.
6. **Instruction integrity:** owns the skill/RULES conflict audit (task #26) and re-runs it monthly.

**What she keeps (unchanged):** the only voice to the owner; Gulf Arabic only; 17:12 sync, 17:25 meeting, 21:07 «شغل التيم اليوم»; batching of owner questions and never re-asking; writing decisions to RULES.md and `/api/team/rules`; the WhatsApp task notifications.

**What she does not get:** money (budgets, prices, refunds, discounts beyond the rules), HR (salaries, leave, hiring, titles), policy, customer messages outside agreed templates, theme changes, technical builds (سلطان/ذياب), or line management of Marsha and the field team. The owner remains Founder & CEO with final authority.

**Conditions so the extension is real:**
- Read access for her runs to `ai_runs`, `ai_owner_tasks` and the shared metrics (recovery Phases 0, 2 and 5).
- She moves to the Runner in Phase 2 (Sonnet 5.5, about US$6/month in the plan), so the GM role does not depend on the old chat.
- The owner reviews **her** scorecard monthly, because she must not grade herself. سعيد spot-checks the numbers in her weekly pack.
- Single-point-of-failure guard: the task protocol keeps sending done/blocked/overdue WhatsApps from the API even if her chat turn fails.

### A2.4 Growth Manager and Operations Manager for Eventana (no new roles)
| Function | Recommended existing holder | Scope | Supported by | Owner decision |
|---|---|---|---|---|
| **Growth lead** | **حمدان** | The ad → chat → booking funnel, the 2,000 AED cap, the weekly ad → booking table, the growth KPIs in the weekly review | ميثا, كفو, مهرة (content), حصة (conversion), مطر (B2B), خليفة (money) | No new title needed; confirm in the meeting |
| **Operations lead** | **Marsha** (human) | Party delivery end to end: designs, prints, inventory readiness, crew, party day, quality | شيخة as operations coordinator (D-2 audit, stock, suppliers, briefs), field team | **Yes**: a staff role/title change is admin (RULES) |
| Not used | «كفو ونص» | Growth manager for مذاكرتي only | — | — |

---

## A3. Updated responsibilities, capabilities and authority

### A3.1 Responsibilities per employee (concise, current rules applied)
| Employee | Updated responsibilities | Removed / clarified |
|---|---|---|
| شيم (owner) | Strategy, money, prices, people, policy, final approvals; monthly and quarterly reviews; approves the CI items marked "Owner OK" | Stops being the one who discovers gaps (charter) |
| Marsha | Operations lead: party delivery quality, design approval, bank-inbox approvals, print shop, field team direction | Receives one task at a time; never on Tuesdays |
| Field team | Setup and teardown, print pickup, missing/broken item reports, party photos when Majid asks (paused now) | — |
| شمّا | Chief of Staff (A2.3) plus all secretary duties | — |
| شيخة | Marsha's assistant; bookings and receipts (full Ops access); stock records; suppliers; 11:00/22:00 briefs; **D-2 readiness audit**; design drafts (absorbs the design-assistant row) | Remove the stale "never touch money" text and the `DO:` line |
| حمدان | Growth lead; daily ads review; weekly ad → chat → booking table; monthly plan; Pixel/CAPI check; placement guard | Budget increases stay with the owner |
| ميثا | Weekly ideas from our numbers, outside research and 0777 customer questions; the voice file | — |
| كفو | Daily reel at 20:00; a 3-reel buffer; 24 h/72 h measurement | — |
| مهرة | 10:00 stories with media ids logged; nightly analysis; story engine in git | — |
| مايد | Shot lists and the real-photo pipeline from `raw/library/`/themes | Clip requests to Marsha paused (RULES) |
| سعيد | **Independent QA run**: deterministic checks plus model review; PASS/FAIL stored on each item; also checks شمّا's numbers | Makers no longer write their own PASS |
| حصة | Learn from 0777 (via a DB route, not the laptop); daily follow-up queue; follow-ups within the RULES limits; lost reasons; comments | Remove "read-only / sends nothing" text |
| مطر | B2B pipeline (ON); proposal and contract drafts; Tabby/Tamara status from the API | Never asks the owner for keys |
| نوف | Monthly ideas (max 3) with cost and margin labelled "estimate" until cost per event exists; add-on attach report | — |
| ذياب | App code, tests, dashboards, live checks in GitHub Actions, acceptance tests T1–T12 | — |
| سلطان | Infrastructure, integrations, keys/security, the Runner, watchdog, WhatsApp data, laptop jobs | — |
| خليفة | KPI definitions for money; monthly P&L; cost per event v1; AR/collections watch; QuickBooks comparison | — |

### A3.2 Required skill and capability improvements
| Employee | Capability gap (evidence) | Improvement |
|---|---|---|
| شمّا | No KPI pack; inbox not polled; stale skill | Read routes for runs/tasks/metrics; review templates; a Runner job |
| شيخة | Cap silence; prompt conflict; guesses about 0777 | Remove the `DO:` line (O7); cap alert to شمّا; readiness-check logic (O2) |
| حمدان | 7-day view only; no booking numbers; curves not used since 17 Nov | Use `/api/marketing/report` and per-ad spend storage (F3); weekly curves |
| ميثا | No outside research; voice file missing | vidIQ research step; create `raw/team/eventana_voice.md` |
| كفو | `kafu` skill missing from the repo; footage via the laptop | Pipeline in git (Phase 3); a reel buffer |
| مهرة | Engine lost; no posting log | Engine in git; log from Instagram API ids |
| مايد | No skill text | Write a short footage section in `eventana-production` |
| سعيد | Embedded only | Separate run with deterministic checks (Phase 2) |
| حصة | Data blocked on the laptop; no follow-up log | `learning-pairs` route (R4), `/api/team/followups` (R8), follow-up log (R7) |
| مطر | No templates; pipeline stages missing | Proposal/contract drafts; M3 fields |
| نوف | No margin data | N1 attach report now; margins after F2 |
| ذياب | Site blocked from the cloud; no dashboard tests | Live checks in Actions; R11 dashboard regression tests |
| سلطان | Laptop dependence; no monitoring | 0777 send mode; `ai_runs` + watchdog |
| خليفة | No cost data; QuickBooks unreadable | F2 cost per event; owner re-authorises QuickBooks |
| Marsha | Retyping bookings; manual bank approvals | O3 chat → draft receipt (needs Owner OK); auto-categoriser |

### A3.3 RACI / authority matrix
R = does the work · A = accountable (one per row) · C = consulted · I = informed. **O** = always needs the owner's yes.

| Decision / activity | Owner | شمّا | Marsha | شيخة | حمدان | ميثا/كفو/مهرة | سعيد | حصة | مطر | نوف | خليفة | سلطان | ذياب |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Strategy, annual targets, new business lines | **A (O)** | R | C | | C | | | | C | C | C | | |
| Monthly plan & priorities | A | **R** | C | C | C | C | | C | C | C | C | C | C |
| Ad budget increase / new spend line | **A (O)** | I | | | R | | | | | | C | | |
| Pause/improve ads inside cap | I | I | | | **A/R** | C | C | | | | I | | |
| Content ideas & creative | I | I | | | C | **A/R** | C | | | | | | |
| Publish reel/story | | I | | | I | **A/R** | R (PASS) | | | | | | |
| Theme/character change | **A (O)** | I | C | | | | | | | | | | |
| Customer follow-up (within RULES limits) | I | I | C | | | | | **A/R** | | | | C | |
| New customer message template / offer | **A (O)** | R | C | | | C | C | R | | C | | | |
| Booking, receipt, invoice, discount | I | | **A** | R | | | | | | | I | | |
| Refunds | **A (O)** until the conflict is resolved | C | R | C | | | | | | | C | | |
| Party readiness (D-2) & delivery | I | I | **A** | R | | | | | | | | | C |
| Supplier quotes | I | | A | **R** | | | | | | | C | | |
| Company purchase / supplier order | **A (O)** | I | R | C | | | | | | | C | | |
| Prices, packages, new services | **A (O)** | C | C | | C | | | | C | R | R | | |
| B2B outreach (approved templates) | I | I | | | | | | | **A/R** | C | | | |
| Contract with a company | **A (O)** | C | C | | | | | | R | | C | | |
| Website/app change & deploy | I (after) | I | | | | | | | | | | C | **A/R** |
| DB write (rw window) | **A (O)** per write | I | | | | | | | | | | R | C |
| Keys, credentials, security fixes | I | I | | | | | | | | | | **A/R** | R |
| KPI definitions | C | R | | | C | | | | | | **A** | | R |
| Monthly P&L & finance report | I | C | | | C | | | | | C | **A/R** | | |
| Salaries, leave, hiring, titles, policy | **A (O)** | I | C | | | | | | | | C | | |
| Data retention & privacy policy | **A (O)** | C | | | | | | C | | | | R | C |
| CI register & risk register upkeep | I | **A/R** | C | C | C | C | C | C | C | C | C | C | C |
| AI job pause on cost/failure | I | **A** | | | | | | | | | | R | |

**Always needs the owner (O):** ad budget increases and new spend lines; theme/character changes; prices, packages and new services; new customer message templates and offers; company purchases; contracts; salaries, leave, hiring, titles and policies; DB writes; data-retention and privacy policy; refunds (until clarified); any new paid service (recovery plan §7.2).

---

## A4. Individual scorecards

### A4.1 Template
| Field | Content |
|---|---|
| Objective | One sentence: the business outcome |
| KPIs (formula) | 2–3 KPIs, each with an exact formula and data source |
| Baseline | A verified number with its source, or **no baseline** |
| Monthly target | Numeric target for December 2026 |
| Deliverables | What must exist and when |
| Quality standard | Definition of acceptable |
| Dependencies | Who or what must work first |
| Corrective-action trigger | The condition that opens a CI item / escalation |

**Rules:** status = green/amber/red, set by شمّا weekly. An AI KPI counts only runs recorded in `ai_runs` with verified deliverables (recovery §4). Human scorecards (Marsha, field team) are drafts: adopting them is an HR/policy decision for the owner.

### A4.2 Filled scorecards

**شمّا — Chief of Staff / secretary**
- Objective: the owner gets one accurate, short daily picture, and every owner task reaches done or a named blocker.
- KPIs: (1) owner tasks closed on time = tasks done by due ÷ tasks due; (2) report accuracy = numbers in reports matching the source ÷ numbers checked by سعيد; (3) review cadence = reviews held ÷ reviews scheduled.
- Baseline: 17:12/17:25 ran 27 and 28 Nov; 21:07 ran 28 Nov; task protocol live 28 Nov, overdue path **not verified**. On-time %: **no baseline**.
- Target (Dec): ≥ 90% on time; 100% accuracy on the sample; 4 of 4 weekly reviews + 1 monthly.
- Deliverables: daily 17:25 + 21:07; Thursday KPI pack; monthly review pack on the 4th; CI and risk registers updated weekly; skill conflict audit (#26) by 1 Dec.
- Quality: Gulf Arabic, ~8 lines, ≤ 3 one-word questions, no re-asked questions.
- Dependencies: `ai_runs`, metrics module, every agent's log, the old chat until Phase 2.
- Trigger: any owner task overdue > 24 h without a blocker; a wrong number sent to the owner; a missed meeting.

**شيخة — operations coordinator / inventory / suppliers**
- Objective: Marsha never discovers a missing item, design or crew gap on party day.
- KPIs: (1) D-2 coverage = parties checked at D-2 ÷ parties held; (2) double bookings = overlapping asset holds with no alert; (3) reply availability = hours silent due to the cap ÷ 24.
- Baseline: D-2 audit **not built**; holds for manual bookings = 0 by code (finance appendix §2.1); cap silence observed 27 and 28 Nov.
- Target: 100% D-2 coverage from go-live; 0 undetected double bookings; 0 cap silences.
- Deliverables: 11:00 designs list; 22:00 brief; D-2 message per at-risk party; stock updates after Marsha confirms.
- Quality: English, casual, «Party <date> <emirate>: missing X, broken Y, low Z», never invented quantities; full customer name on bookings.
- Dependencies: O1 holds, O2 sweep (ذياب), Marsha's confirmations.
- Trigger: any party-day issue that D-2 should have caught; any cap silence.

**حمدان — ads / growth lead**
- Objective: the most bookings from the 2,000 AED monthly cap, Instagram only, ads on 0777.
- KPIs: (1) cost per chat = Meta spend ÷ `messaging_conversation_started_7d`; (2) cost per booking per ad = spend per ad ÷ bookings linked to that ad's leads; (3) cap compliance = spend ≤ 2,000 AED and spend outside Instagram = 0.
- Baseline: Nov MTD 1,824.04 AED (Windsor); current campaign 11.56 AED/chat, last 7 days 14.4; old Mermaid ad 5.68; 94.0 AED on Facebook placements in 30 days; pixel purchases 0; cost per booking: **no baseline**.
- Target: ≤ 10 AED/chat (skill target); cost/booking ≤ 100 AED once measurable; 0 AED outside Instagram.
- Deliverables: daily review 11:17; Thursday ad → chat → booking table; monthly plan on the 1st; Pixel/CAPI check.
- Quality: every decision has its number; ≥ 3 days and ≥ 60 AED before judging; 1.3× pause rule.
- Dependencies: CI-06 (manual bookings → leads), F3 per-ad spend, سلطان (CAPI).
- Trigger: cost/chat > 2× the 30-day average (recovery §6); any non-Instagram spend; projected spend > 2,000.

**ميثا — content**
- Objective: ideas grounded in our numbers and real customer questions.
- KPIs: (1) ideas delivered = ideas with a سعيد PASS by Sat 13:17 ÷ 7; (2) idea hit rate = produced reels whose skip rate is below the 30-day median ÷ reels produced.
- Baseline: 1 run (28 Nov), 7 ideas; outside research not done; voice file missing; hit rate **no baseline**.
- Target: 7/7 weekly; voice file created by 6 Dec; ≥ 50% hit rate.
- Deliverables: weekly plan; voice file; a monthly list of customer questions from the 0777 aggregates.
- Quality: Gulf Arabic, content bans respected, price only in the caption, 0777 in the caption.
- Dependencies: حصة playbook, Windsor, vidIQ.
- Trigger: a missed Saturday plan; 2 weeks with no outside research.

**كفو — reels**
- Objective: one quality reel every day at 20:00.
- KPIs: (1) on-time reels = days with a reel posted 20:00 ± 15 min with a media id and QA PASS ÷ days; (2) first-3 s skip rate (Windsor); (3) buffer = ready reels in stock.
- Baseline: 2 of 7 scheduled days (audit); 6 reels in 30 days; skip 58.8%–72.1%.
- Target: 7/7 days; skip ≤ 60%; buffer ≥ 3.
- Deliverables: daily reel; 24 h and 72 h results in the log.
- Quality: سعيد checklist; real footage first; theme kept.
- Dependencies: ميثا, مايد, سعيد, Phase 3 pipeline in git.
- Trigger: a missed day; buffer < 2.

**مهرة — stories**
- Objective: 10 connected stories at 10:00 every day.
- KPIs: (1) on-time story days = days with 10 stories posted by 10:30 with Instagram ids ÷ days; (2) completion = last-frame reach ÷ first-frame reach.
- Baseline: 3 of 8 days posted, 0 on time; 28 Nov posted 12:47–12:58; completion 62% (28 Nov), 57% (27 Nov).
- Target: ≥ 27 of 31 days on time; completion ≥ 65%.
- Deliverables: engine in git and rendering by 2 Dec; daily posting log from API ids; nightly 5-line analysis.
- Quality: eventanauae.com band on any website/app story; content bans.
- Dependencies: ذياب (Actions render), Windsor posting in the old chat.
- Trigger: stock < 2 days ahead; any day not posted by 11:00.

**مايد — footage**
- Objective: real party imagery for every reel and story.
- KPIs: share of published items using real Eventana photos/footage = items with real assets ÷ items published.
- Baseline: 1 run (28 Nov); owner said the message was too long; share **no baseline**.
- Target: ≥ 70%.
- Deliverables: daily selection from `raw/library/`/themes; a short shot list per party when clip requests resume.
- Quality: Marsha messages per RULES (short, who needs it, one task); no new clip requests until the owner lifts the pause.
- Dependencies: the cloud library (430 files), laptop Themes folder, Marsha.
- Trigger: a reel/story day with no real asset available.

**سعيد — reviewer**
- Objective: the owner never finds a mistake the checklist covers.
- KPIs: (1) QA coverage = published items with a stored independent QA record ÷ published items; (2) escapes = owner corrections on items that passed.
- Baseline: 0% independent (PASS written by the maker); escapes **no baseline**.
- Target: 100% coverage from Phase 2; 0 escapes.
- Deliverables: PASS/FAIL with numbered fixes; checklist updated the same day as any owner correction; spot-check of شمّا's numbers.
- Quality: checklist includes the eventanauae.com band, no "all Emirates"/Al Gharbia, real catalogue prices, organic vs ad keyword (gaps found in the marketing audit).
- Dependencies: Phase 2 separate run.
- Trigger: any escape.

**حصة — follow-up**
- Objective: no enquiry is lost for lack of a reply or follow-up.
- KPIs: (1) unanswered > 2 h in staff hours = 0777 chats whose last message is inbound and older than 2 h; (2) lead → booking within 14 days = leads with a linked booking ÷ new leads; (3) follow-ups sent within RULES limits.
- Baseline: 0 drafts on 28 Nov; playbook "learning, not ready"; 115 new leads in Nov with 0 linked bookings (the link is broken); unanswered: **no baseline**.
- Target: playbook «LEARNED» by 6 Dec; unanswered > 2 h ≤ 5/day; conversion measured weekly from go-live.
- Deliverables: daily queue; follow-up log; lost reasons; 3–5 line learning summary to the owner via شمّا.
- Quality: max 1 msg/48 h, max 3, stop on no, real prices, 0777 only, ask Marsha when unsure.
- Dependencies: R4 route, R5 alerts, 0777 send mode (Phase 4).
- Trigger: any run with open leads and 0 drafts; an opt-out ignored.

**مطر — B2B + Tabby/Tamara**
- Objective: a corporate/school pipeline and BNPL available to customers.
- KPIs: (1) qualified prospects added per week; (2) proposals sent; (3) BNPL status per provider from the API.
- Baseline: never run; outreach code retired 16 Oct; **no baseline**.
- Target: 5 prospects/week (the cadence given in audit Part 0.1); proposal template by 15 Dec; BNPL status logged by 5 Dec.
- Deliverables: Monday pipeline; templates; Tabby steps.
- Quality: prices only from the live catalogue; owner-approved first-contact template.
- Dependencies: owner template approval; ذياب; M3 fields.
- Trigger: 2 Mondays with no pipeline entry.

**نوف — innovation**
- Objective: up to 3 tested, margin-aware service ideas a month.
- KPIs: ideas with cost, margin (estimate label) and test plan ÷ 3; ideas taken to a test.
- Baseline: never run; **no baseline**.
- Target: 3/3 on the 3rd; add-on attach report (N1) in December.
- Deliverables: monthly ideas; N1 report.
- Quality: margin labelled "estimate" until F2 exists.
- Dependencies: خليفة F2, catalogue, bookings.
- Trigger: a missed month.

**ذياب — website/QA**
- Objective: the site, Ops and API work, and every number on a dashboard is tested.
- KPIs: (1) CI green rate = main builds green ÷ builds; (2) daily live check recorded (yes/no); (3) dashboard metric tests count.
- Baseline: Customer E2E red since 21 Nov; no Ops screen or dashboard route has a test; live site unreachable from the cloud.
- Target: E2E green on main by 10 Dec; daily live check 100%; R11 tests in CI by 20 Dec.
- Deliverables: Actions live check; E2E fix; T1–T12 acceptance; dashboard items in B8.
- Quality: verified / untested / assumption kept separate; never claim fixed without observing it.
- Dependencies: GitHub Actions, سلطان.
- Trigger: E2E red > 24 h on main; a dashboard number mismatch.

**سلطان — systems**
- Objective: 24/7 reliable infrastructure with no laptop dependence for customers.
- KPIs: (1) verified run rate = runs with verified deliverables ÷ expected runs; (2) open security items from S1–S8; (3) laptop-dependent customer messages.
- Baseline: no monitoring; 4 security findings open (S1–S3 in PR #132); 0777 send still via the laptop; verified run rate **no baseline**.
- Target: ≥ 95% verified over 7 days (recovery §8); S1–S8 closed by 20 Dec; 0 laptop-dependent customer messages after Phase 4.
- Deliverables: Phase 0–4 items; Wednesday gap audit.
- Quality: never print keys; never ask the owner for codes.
- Dependencies: ذياب, Render, 360dialog.
- Trigger: any expected run missing > 2 h; any key found in a log or file.

**خليفة — finance**
- Objective: true profit per party, package and ad, and money numbers that agree everywhere.
- KPIs: (1) cost coverage = parties with linked costs ÷ parties held; (2) KPI agreement = headline numbers identical across Home/CEO/Office; (3) overdue AR.
- Baseline: 0 of 1,274 expenses linked (0%); Nov ad spend 795 (ledger) vs 1,824 (Meta); AR 93,625 with 11,980 overdue (2 invoices).
- Target: ≥ 80% of last month's parties with profit (recovery §3); 100% KPI agreement after CI-10; overdue AR reported weekly.
- Deliverables: Thursday finance note; monthly report with 3 recommendations; F1/F2 specs.
- Quality: numbers only from systems; missing numbers named with how to get them.
- Dependencies: ذياب (F1/F2), owner (standard costs, QuickBooks re-auth).
- Trigger: any month with < 50% cost coverage; any KPI mismatch.

**Marsha — operations lead (human; draft for the owner)**
- Objective: every party delivered complete, on time and on theme.
- KPIs: (1) parties with no day-of issue ÷ parties; (2) designs done by D-2 ÷ parties; (3) average customer rating (`event_ratings`).
- Baseline: design tasks often stay "not started" (27 Nov log); **no baseline** for the others.
- Target: set by the owner.
- Deliverables: design approvals; bank-inbox approvals; print orders.
- Quality: per owner standards.
- Dependencies: شيخة, field team, print shop.
- Trigger: a party at risk at D-2 with no plan.

**Field team (Dindo, Diana, Gloria, Jane; human; draft)**
- Objective: safe, complete, on-time setup and teardown.
- KPIs: on-time arrival ÷ parties; missing/broken items reported the same day; rating (`event_ratings`).
- Baseline: **no baseline**.
- Target: set by the owner with Marsha.
- Deliverables: print pickups, setup photos.
- Quality: per Marsha.
- Dependencies: crew assignment, the 22:00 brief.
- Trigger: a late arrival or an unreported broken item.

---

## A5. Management review calendar and the continuous-improvement register

### A5.1 Calendar (Dubai time; built on the existing schedule, so nothing is duplicated)
| Cadence | When | Who | Inputs | Outputs |
|---|---|---|---|---|
| Daily | 09:23 | ذياب | CI, Render logs, live check (Actions) | ✅/❌ per check in the log |
| Daily | 10:00 | system | Daily System Audit email (~45 checks) | owner email + push (outside شمّا; see B8) |
| Daily | 10:00 / 22:37 | مهرة | stories stock; Instagram metrics | post with ids; 5-line analysis |
| Daily | 10:47 | سلطان | Meta status; from Phase 0 the watchdog | blockers in the log |
| Daily | 11:00 / 22:00 | شيخة (API) | designs open; tomorrow's parties | WhatsApp to Marsha (not Tuesdays, except the 22:00 rule) |
| Daily | 11:17 | حمدان | Windsor 7-day ad data | keep/improve/pause with numbers |
| Daily | 11:52 | حصة | follow-up queue | drafts/sends within limits |
| Daily | 13:23 / 20:00 | كفو + سعيد | script, footage | reel with media id and PASS |
| Daily | 17:12 / 17:25 | شمّا | logs, tasks, office snapshot | 5:30 meeting summary (only if important) |
| Daily | 21:07 | شمّا | every agent's result | «شغل التيم اليوم» on WhatsApp |
| Weekly | Mon 08:00 | system | weekly recon email | owner email |
| Weekly | Mon 12:27 | مطر | pipeline | B2B log |
| Weekly | Wed 11:37 | سلطان | integration chain | gap audit entries |
| Weekly | Thu 12:43 / 13:13 | حمدان / خليفة | ad table; finance note | inputs to the review |
| **Weekly (new)** | **Thu 17:25** (the normal meeting slot) | **شمّا** prepares; owner receives the summary | scorecards, KPI pack, CI register, risk changes | 3 decisions max for the owner; updated register |
| Weekly | Sat 13:17 | ميثا | numbers, research | weekly content plan |
| Monthly | 1st 10:00 / 10:22 | system / حمدان | recon email; monthly ad plan | inputs |
| Monthly | 3rd 12:37 | نوف | catalogue, demand | up to 3 ideas |
| **Monthly (new)** | **4th, 17:25** (skip to the 5th if the 4th is a Tuesday and Marsha is needed) | owner + شمّا; Marsha consulted by English summary | month P&L, scorecards, CI and risk registers, roadmap status | monthly priorities; approvals; scorecard targets |
| **Quarterly (new)** | first week of Mar 2027, then quarterly | owner + شمّا | 3 months of reviews, risks, the role structure | strategy check, role and RACI changes, risk refresh |

### A5.2 Continuous-improvement register: design
**Location:** add a table `ai_improvements` next to `ai_owner_tasks` (an additive table, like the recovery plan's `ai_*` tables), mirrored to `raw/office/improvements.md` nightly. Owned by شمّا.
**Fields:** `id` · `raised_on` · `source` (audit ref, scorecard trigger, owner, incident) · `problem` · `evidence` · `improvement` · `category` (security, reliability, ops, finance, growth, content, data, governance) · `owner` (one) · `contributors` · `priority` (P1–P3) · `owner_ok_needed` (yes/no) · `recovery_phase` · `deadline` · `status` (Not started / In progress / Blocked / Done-unverified / Verified / Dropped) · `kpi_affected` · `acceptance` · `verification` (PR, `ai_runs` id, query) · `next_review` · `closed_on`.
**Rule:** an item reaches "Verified" only with evidence, the same standard as `ai_runs`.

### A5.3 Seed: top 15 improvements from the audits
| ID | Improvement (source) | Owner | Deadline | Owner OK? | Status |
|---|---|---|---|---|---|
| CI-01 | Mask the 360dialog token in logs and rotate it (S1/S2; WhatsApp R1) | سلطان | 30 Nov | no (Phase 0) | In progress (PR #132) |
| CI-02 | Rotate the Tamara sandbox token that sits in git history (S3) | سلطان, with Marsha via شيخة for the one dashboard click | 3 Dec | no | In progress (untracked in PR #132; rotation not done) |
| CI-03 | `ai_runs` + `POST /api/team/runs` + watchdog for the existing chat tasks (Phase 0) | سلطان | 1 Dec | no (approved plan) | Not started |
| CI-04 | Story engine rebuilt in git, rendering in Actions, **pulled forward from Phase 3** (stock ends 3 Dec) | مهرة + ذياب | 2 Dec | no (approved plan) | Not started |
| CI-05 | Guard now: daily-audit check "upcoming party with assets but no hold" (X2); then reserve inventory on manual bookings (O1) | شيخة (spec) + ذياب | X2 1 Dec; O1 10 Dec | X2 no; O1 yes (finance appendix) | Not started |
| CI-06 | Link manual bookings to WhatsApp leads and send CAPI (X1/R1/H2) | حمدان + ذياب | 10 Dec | yes (data to Meta) | Not started |
| CI-07 | Separate 0777/4077 in the data (R2) and block 4077 replies on 0777 leads (R11) | سلطان + ذياب | 3 Dec | no | Not started |
| CI-08 | Hessa learning route + playbook from the DB, not the laptop (R4) | حصة + سلطان | 6 Dec | no (approved plan) | Not started (playbook "learning") |
| CI-09 | Unanswered-message alerts + median first-reply time (R5) | سلطان (build), حصة (act) | 6 Dec | no | Not started |
| CI-10 | One metrics module; fix manual bookings at AED 0 in CEO tables (dhiab R2, F1) | ذياب, with خليفة defining | 13 Dec | no | Not started |
| CI-11 | Cost per event v1: party picker on expenses + standard costs (F2/R4) | خليفة + ذياب | 17 Dec | yes (cost definitions) | Not started |
| CI-12 | D-2 party-readiness audit (O2) | شيخة + ذياب | 10 Dec | yes (RULES line 34) | Not started |
| CI-13 | Skill/prompt conflict audit (#26), including Sheikha's `DO:` line (O7) and the inventory skill's false claim that bookings hold every asset | شمّا | 1 Dec | no | Not started |
| CI-14 | Key scopes and revocation (S4/S5), customer-data minimisation to the model (S6), phone masking in logs (S7) | سلطان | 17 Dec | S7 retention: owner already chose "keep all"; see risk R6 | Not started |
| CI-15 | Placement guard (no spend outside Instagram) + Pixel/CAPI check (H4/H5) | حمدان + سلطان | 5 Dec | no | Not started |

---

# PART B: Operations and risk

## B6. Operations review

### B6.1 End-to-end flow (finance_ops_growth §2.1, Appendix B, RULES)
| Stage | How it works | Automated | Manual | Missing / broken |
|---|---|---|---|---|
| Lead | Ads → 0777 (listen-only via 360dialog since 28 Nov); 4077 auto-points to 0777 | lead capture, CTWA referral on live 0777 inbound | replies typed on the 0777 phone | no unanswered alert; 0777 and 4077 mixed; history created no leads; IG DMs not accessible |
| Booking | App checkout, or a manual receipt by Marsha/شيخة in Ops (22 of 25 in Nov) | app: holds, consumables, CAPI, lead link; Sheikha `create_receipt` | Marsha retypes WhatsApp details | manual bookings: **no inventory hold, no consumables draw-down, no lead link, no CAPI**, `children_count=0`, placeholder addresses (76 in the window) |
| Event + lifecycle | `ensureEventForReceipt`; email + WhatsApp templates (confirmation, D-3, D-day, feedback) | yes (customer WhatsApp needs `WHATSAPP_CUSTOMER_NOTIFY`, value not verified) | — | Sheikha may report "email –" when a sweep is running (race) |
| Design | Prep tasks due D-5; 11:00 list to Marsha; "done" via Sheikha | task creation, reminder | Marsha designs (Cricut, plate papers, labels, stands) | design drafts role is paper only; real status lives in Marsha's head |
| Prints | In-house printer; other items to a print shop on WhatsApp; field team collects | — | fully manual | no print list, no print cost, no supplier SLA |
| Inventory | Assets, consumables, missing items, asset issues | low-stock → missing item; holds for app bookings | Marsha confirms; Sheikha updates 3 statuses | no D-2 check; no broken-asset ↔ party check; no consumable forecast |
| Procurement / suppliers | `contact_supplier` template (10/day); replies forwarded to Marsha | quote requests | purchases (admin → owner) | no supplier comparison; `supplier_items` not linked to consumables/packages |
| Crew & logistics | `assignStaffForEvent`; 22:00 brief; driver lists, Mon/Tue shopping, Wed driver list | yes | changes by Marsha | crew changes after 17:12 not seen in the office; staff WhatsApp errors swallowed |
| Party day | Driver app, setup photos, ETA | partly | crew | no day-of issue log feeding a KPI |
| Feedback | Auto-complete → feedback request; ratings → rewards; Google reviews | feedback request | — | feedback/cart reminders gated off; Google reviews off (OAuth); customer-experience role on paper |
| Money | Receipts → `receipt_money_by_day`; bank inbox (Zoho/Wafeq/IMAP) | capture | Marsha approves each bank row | cost per event; salaries absent from the ledger after the QuickBooks sync ended 28 Sep (Salaries: Oct AED 1.05, Nov none), which overstates Oct–Nov profit (**verify**) |

### B6.2 Quality assurance
- **Content QA:** سعيد's checklist is strong, but it is applied by the maker. Make it independent (Phase 2) and add the four gaps from the marketing audit.
- **Code QA:** type-check and unit tests are the real gate. Customer E2E has been red since 21 Nov. No dashboard tests exist. Deploys no longer need approval (RULES), which raises the importance of tests (R11).
- **Operational QA:** no D-2 audit; `sweepPrepAtRisk` covers only open tasks. Recommendation: O2 plus a day-of issue log reviewed weekly.
- **Data QA:** the business summary lists 12 data-quality flags (for example, 12 receipts ≤ AED 0 count as bookings; 9 converted orders differ from their receipt totals; the refunds ledger starts 1 Oct). خليفة owns a monthly data-quality note.

### B6.3 Automated vs manual vs missing: summary
- **Automated and working (API, 24/7):** WhatsApp assistants, 5-minute sweep (holds for app orders, notifications, Sheikha briefs, prep at-risk, daily audit, recon emails, staff pay report, bank feeds), task protocol.
- **Automated but fragile (chat-bound):** stories, reels, ads review, follow-up, team reports.
- **Manual:** manual bookings, design, prints, bank approvals, 0777 replies, purchasing, laptop jobs.
- **Missing:** D-2 audit, inventory holds on manual bookings, cost per event, unanswered alerts, monitoring/retry, AI-team dashboard, privacy controls.

## B7. Risk register (top 12)
L = likelihood, I = impact (H/M/L).
| # | Risk | Category | L | I | Mitigation | Owner |
|---|---|---|---|---|---|---|
| R1 | The old chat stops (restart, queue, archive): 20 of 21 jobs fail together; IG/ads jobs must stay there (no Windsor key, RULES) | Platform dependency | H (restarts seen 22–28 Nov) | H | Never archive; Runner Phases 1–2 for all non-IG jobs; watchdog (CI-03); for IG jobs accept the residual risk or the owner revisits the key decision | سلطان |
| R2 | The same inflatable is booked twice through manual bookings | Operational | M–H (22/25 Nov bookings are staff receipts) | H | CI-05 guard now, O1 by 10 Dec, D-2 audit | شيخة / ذياب |
| R3 | No stories after 3 Dec (engine lost) during the National Day / December season | Operational / marketing | H | M | CI-04 by 2 Dec; reel buffer of 3 | مهرة |
| R4 | Failures go unseen ("SUCCEEDED" = delivered, not done) | Operational | H | M–H | `ai_runs` verified success; 3-verified-runs rule; 7-day monitoring | سلطان / شمّا |
| R5 | Secret exposure: webhook token in logs, Tamara token in git history, report key unlocks writes, keys only in containers, no key revocation | Data / security | M | H | CI-01, CI-02, CI-14; secrets only in Render env/DB hashes | سلطان |
| R6 | Customer personal data: names, phones and emails sent to the model; full phones in logs; all chats kept forever including non-customers; no opt-out handling | Legal / privacy (UAE PDPL; WhatsApp opt-in for marketing) | M | H | S6/S7 minimisation and masking; opt-out flag before Hessa sends; owner gets legal advice on the "keep forever" rule; privacy note | Owner (policy) / سلطان |
| R7 | Key-person and laptop: Marsha is the only human for ops and design (one task at a time, off Tuesdays); laptop holds legal docs and 0777 WhatsApp Web sends; owner is the only approver | Key-person | M | H | 0777 send mode (Phase 4); cloud library; D-2 audit and O3 draft receipts reduce Marsha's load; documented deputy for Tuesdays (owner decision) | Owner / سلطان |
| R8 | Wrong money decisions from inconsistent numbers: ad spend 795 vs 1,824; manual bookings at AED 0 in CEO; cash-on-hand is a ledger figure; salaries missing Oct–Nov; no cost per event | Financial | H | M–H | CI-10, CI-11, R3 labels; خليفة's data-quality note; QuickBooks re-auth and comparison (F4) | خليفة |
| R9 | Cash collection: AED 93,625 receivable, AED 11,980 overdue, no owner for chasing | Financial | M | M | خليفة reports AR weekly; owner decides the chase policy; invoice reminders switched on per invoice | خليفة / owner |
| R10 | Lead leakage: no unanswered alert; Hessa not delivering; conversion not measurable | Revenue | H | M | CI-08, CI-09; follow-up log; lost reasons (R7 in the WhatsApp audit) | حصة |
| R11 | Channel and ad-platform compliance: 4077 replies to 0777 customers against the owner's rule; spend outside Instagram (94 AED in 30 days); pixel 0 purchases; Meta business not verified; earlier WhatsApp Web device link flagged a ban risk; message caps silence Sheikha | Platform / compliance | M | M–H | CI-07, CI-15; Meta verification follow-up (11 Dec task); cap alert | سلطان / حمدان |
| R12 | AI cost and governance drift: US$1,200–1,500/month run-rate with no ceiling; skills contradict RULES; roles on paper | Financial / governance | H | M | Runner with per-run costs and ceilings (~US$60–100/month estimate); CI-13 monthly; scorecards | شمّا / سلطان |

## B8. Dashboard enhancement plan and 90-day roadmap

### B8.1 Dashboards: connect, don't rebuild
| Dashboard | Connect / fix (source) | Feeds |
|---|---|---|
| **Ops** | New owner-only "AI team" section reading `ai_owner_tasks`, `ai_runs`, costs, last-run age (R5, Phase 5). Daily per-ad spend from `metaAds.ts` into `ad_spend_daily` (F3/R7). Event P&L view (R4/F2). D-2 readiness alerts in Updates (O2). Phone Menu entries for Reports, KPIs and Reviews; fix or remove `BankInbox.tsx` (R10). Disable 4077 reply for 0777 leads (R11). Fix the "Booked & paid" label | شيخة, حصة, خليفة, حمدان |
| **CEO** | Repoint to the shared metrics module (CI-10). Fix manual bookings at AED 0 (F1). Relabel cash as "ledger balance" and "total customers" (R3). Render the forecast, trend, pipeline, insights, top customers and deltas the API already computes (R6). Clickable alerts. Add ad spend, cost per booking, lead response time, AI-team status and CAPI health tiles | owner, شمّا's weekly pack |
| **Virtual Office** | Read live `/api/team/*` (runs, tasks, statuses) instead of the 17:12 snapshot. Replace hard-coded `T[].st`, `ASKS` and rules with data. Show "last synced" age. Label simulated chatter and sampled answers. Make inbox messages into `ai_owner_tasks` (R9, R14) | owner |
| **Shared** | Dashboard regression tests in CI (R11). Name-based logic replaced by flags (R12). The 10:00 Daily System Audit and recon emails summarised by شمّا, so the owner gets one voice (audit A §16.6) | ذياب |

### B8.2 Prioritised 90-day roadmap (29 Nov 2026 → 26 Feb 2027)
| Window | Recovery phase | Deliverables (CI ids) | Owner | Exit criterion |
|---|---|---|---|---|
| Days 1–3 (29 Nov–1 Dec) | Phase 0 (safe) | CI-01, CI-03, CI-13, X2 guard (CI-05a); owner decisions D1–D4 below | سلطان, ذياب, شمّا | token redacted; first runs recorded; conflicts list = 0 open P1 |
| Days 2–4 (by 2 Dec) | **Phase 3 item pulled forward** | CI-04 story engine | مهرة, ذياب | 2 Dec stories built from git |
| Days 3–7 (by 5 Dec) | Phase 1 | Runner core; deterministic jobs moved; CI-02, CI-07, CI-15 | سلطان, حمدان | T7 and T10 pass; no 4077 reply to 0777 |
| Days 7–14 (by 12 Dec) | Phase 2 | AI jobs on the Messages API (Hamdan, Hessa, Majid, Maitha, Khalifa, Matar, Nouf, Shamma); سعيد as a separate run; CI-08, CI-09; first weekly business review (Thu 3 Dec, then 10 Dec) | سلطان + each employee, شمّا | 3 verified runs per migrated job |
| Days 10–18 (by 17 Dec) | Phase 4 (+ pulled-forward O1/O2) | 0777 send mode; CI-05 (O1), CI-06, CI-12, CI-11 v1, CI-14 | ذياب, سلطان, خليفة, شيخة | double-booking test blocked; first event P&L |
| Days 15–21 (by 20 Dec) | Phase 5 | B8.1 dashboards; CI-10 | ذياب | identical "today" numbers on all screens |
| Days 21–35 (to 3 Jan) | Phase 6 | T1–T12; 7-day monitoring ≥ 95% verified; old chat tasks disabled one by one (only after 3 verified runs) | ذياب, شمّا | system declared reliable |
| 4 Jan (monthly review) | — | First monthly management review with December scorecards | owner, شمّا | targets for January set |
| Days 36–60 (to 27 Jan) | P2 items | F4 QuickBooks comparison; O3 draft receipts (Owner OK); O5 auto-close; O6 consumables look-ahead; R7 lead owner/lost rules; M3 B2B pipeline; N1/N4; R13 keyword attribution | خليفة, شيخة, حصة, مطر, نوف | each with verified acceptance |
| Days 61–90 (to 26 Feb) | P2–P3 | F6 fees per order; F7 salary allocation (Owner OK); R8 preferences; S5 highlights; quarterly review prep | خليفة, ميثا, شمّا | first quarterly review held early March |

### B8.3 Owner decisions needed (to be asked by شمّا in Arabic, one word each)
1. **D1:** Extend شمّا to Chief of Staff (the GM role) as defined in A2.3? «موافقة»/«لا».
2. **D2:** Marsha as Eventana's Operations lead, with شيخة as her coordinator (staff title = admin decision)?
3. **D3:** Refunds: may Marsha/شيخة issue them, or do they stay with the owner?
4. **D4:** Weekly review on Thursday at the 5:30 slot, monthly on the 4th?
5. **D5:** O1 inventory holds and the O2 D-2 audit (both marked "Owner OK" in the audit)?
6. **D6:** Is QuickBooks still the book of record (for the accountant/VAT)? If yes, re-authorise the connector.
7. **D7:** Standard cost per package (needed for cost per event v1)?
8. **D8:** Get legal advice on "keep all chats forever" under UAE PDPL; add an opt-out rule for follow-ups?
