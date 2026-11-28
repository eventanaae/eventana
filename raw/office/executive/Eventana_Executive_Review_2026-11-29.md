# Eventana: Consolidated Executive Management Review
**Date:** 29 Nov 2026
**Coordinated by:** شمّا (owner task #27)
**Contributors:**
- خليفة (finance)
- the growth team: حمدان, ميثا, كفو, مهرة, حصة, مطر, نوف
- شيخة (operations)
- سلطان and ذياب (systems, website)

**Data basis:**
- verified 12-month aggregates from the live Eventana API (`business_summary_2026-11-29.json`)
- the 28 Nov audits
- the recovery plan
- RULES.md and the skills

Every number is traced to a source. Estimates are marked ESTIMATE or [E]. Nothing in this review has been implemented. Structural changes wait for the owner's approval.

## Where each of the 17 requested deliverables is
| # | Deliverable | Section |
|---|---|---|
| 1 | Organisational and management audit | Part A1 (org_ops) |
| 2 | Recommended executive leadership structure | Part A2 |
| 3 | Updated responsibilities for every employee | Part A3 |
| 4 | Required skills and capability improvements | Part A3 |
| 5 | Responsibility and authority matrix (RACI) | Part A3 |
| 6 | Verified financial assessment | Finance §1 |
| 7 | Complete expense analysis | Finance §2 |
| 8 | Cost-saving opportunities with impact | Finance §3 |
| 9 | Revenue and profitability strategy | Growth §1–§3 |
| 10 | Company-wide KPI framework | Finance §5, Growth §2, scorecards A4 |
| 11 | Individual employee scorecards | Part A4 |
| 12 | Monthly business and departmental plans | Growth §4 (December plan) |
| 13 | Continuous-improvement framework and register | Part A5.2–A5.3 |
| 14 | Management review calendar | Part A5.1 |
| 15 | Dashboard enhancement plan | Part B8.1 |
| 16 | Prioritised implementation roadmap | Part B8.2 |
| 17 | Additional professional recommendations | Risk register B7, Finance §6, Growth §3, website audit (`raw/office/website/2026-11-29_dhiab_website_audit.md`) |

## Owner decisions (one word each)
- **D1:** extend شمّا to Chief of Staff (the GM role).
- **D2:** make Marsha the Operations lead, with شيخة as her coordinator.
- **D3:** who may issue refunds.
- **D4:** the review calendar.
- **D5:** inventory holds and the check 2 days before each party.
- **D6:** whether QuickBooks remains the book of record.
- **D7:** the standard cost per package.
- **D8:** privacy and opt-out rules under UAE PDPL.

**Growth decision:** keep the ad budget at 2,000 for now. A January test at 2,600 happens only if measured cost per booking is 100 AED or less and operations confirm the capacity.


---

# PART A & B: Organisation, management, operations and risk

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


---

# FINANCE: Financial assessment and expense analysis (خليفة)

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


---

# GROWTH: Growth model, KPIs and revenue strategy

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
