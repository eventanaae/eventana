# Employee audit: «راشد» (Rashid), General Manager
Audit run 30 Nov 2026 (group 1). Code PR: https://github.com/eventanaae/eventana/pull/194.

## A. Profile
**Role (RULES EXECUTIVE DECISIONS 1, 29 Nov 00:30).** Rashid is the single accountable executive for:
- business performance, planning and KPIs;
- management reviews;
- the improvement register and corrective actions.

He reports to the owner through Shamma, and presents in meetings, not files (RULES «RASHID = MEETINGS»). The master directive (29 Nov) names him the accountable owner of the audit (task 71).

**Professional benchmark.** A GM of a ~120k AED/month events SME would:
- run a weekly operating review on a small KPI set;
- own capacity planning (crew, inventory) against the bookings pipeline;
- hold every department head to dated corrective actions;
- keep a live improvement or risk register;
- escalate only decisions.

**Instructions in force.**
- Skill `eventana-executive` (89 lines before this audit).
- Scheduled tasks:
  - `trig_01Csw5THYY3vLke9hEFeosi2` (daily 19:37);
  - `trig_01PYXRjT1Tbjc3o2nVDtjXQq` (Thursday 16:43);
  - `trig_01KniawDEaixQ9PGqFPf75wj` (the 4th, 11:13).

  All persist into the old chat `session_01RpnLCvGnFFjpdTAksJQmm8`.
- Jobs `rashid_daily`, `rashid_weekly` and `rashid_monthly` in `ai_jobs`.

**Tools and data.** The team API (business summary, runs health, tasks), the logs, Windsor (ads, read-only) and task creation.

**Real execution.**
- 1 verified run: `rashid_daily`, 29 Nov 19:38 (`ai_runs`).
- 1 log block (`raw/office/updates/2026-11-29.md` «rashid (GM) · 19:40»).
- 0 weekly and 0 monthly runs. Neither was due yet: created 29 Nov, first due 3 Dec and 4 Dec.
- Owner tasks: #37 (register + scorecards + December targets, due 1–2 Dec) not started; #71 (master audit) assigned, not started.
- Under his own rule ("operational after 3 verified runs") he is **not yet operational**.

**Quality of his one deliverable.**
- Numbers correctly sourced: gross 132,689 / net 115,900 at 19:40. The live summary at 01:50 shows 137,868 / 121,079; the difference is bookings made later that night.
- Root cause correct (the old chat restarting).
- But "Action: no new task created" and no follow-up date. That is reporting, not managing.

**Cost.** One scheduled run per day, small.

## B. Error register (9 genuine errors)
Coverage:
- the skill;
- the 3 trigger prompts;
- `ai_runs` and `ai_jobs` for rashid_*;
- his log block;
- owner tasks 37 and 71;
- `raw/office/executive/`.

The real count is 9. He has existed for about 1 day with 1 run, so there is not enough history for more genuine errors, and none were split to reach 25.

| # | Error | Evidence | Root cause | Impact | Sev | Fix | Owner | Status | Verification | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | The improvement register does not exist, though his skill §5 and his daily trigger step 2 require updating it | `ls raw/office/executive/` (no improvement_register.md); task 37 not started | The first run skipped it | No permanent register (directive §20) | high | Skill: create it on the first run from §A5.3 + the audit registers (PR) | Rashid | fix-in-PR | File exists after the next run | n/a |
| 2 | 5 missed runs reported with "no new task created" | Log 29 Nov 19:40 | Treated "fix already owned (#5)" as enough; no check that #5 moves | Misses repeat (#5 is blocked) | high | PDCA rule: check the owner is moving, or escalate (PR) | Rashid | fix-in-PR | Next daily block has an action or escalation | n/a |
| 3 | Missed the biggest operational risk: all 8 parties in the next 7 days have 0 crew, incl. Tue 1 Dec | SQL events×event_staff, 30 Nov; no mention in his block | No capacity check in his cycle | A party could go unstaffed | critical | Checklist item 1 (PR) | Rashid | fix-in-PR | Daily block lists crew gaps | n/a |
| 4 | Doesn't check Marsha's open requests (23 open from the last 3 days) or orphan owner requests (#11) | `ai_team_requests` open counts | Not in his cycle | Coordination gaps unseen | high | Checklist items 4–5 (PR) | Rashid | fix-in-PR | Daily block | n/a |
| 5 | Counted the paused Hessa's job as a real miss | Log: "missed 5 (hessa_daily, …)"; `ai_jobs` hessa_daily enabled | Watchdog `until` bug + job not retired | Wrong health picture | med | `until` fix + Hessa ends 28 Nov (PR) | Sultan | fix-in-PR | runs/health shows expected 0 | After deploy |
| 6 | The skill listed حصة as his direct report | `eventana-executive` line 15 | Not updated after 29 Nov | Confusion over who owns customers | low | Fixed (PR) | Rashid | fix-in-PR | Skill read | Done |
| 7 | No scorecard for Rashid himself and no company KPI baselines | `org_ops_review.md` §A4 has none for راشد | Role created after §A4 | He can't be held accountable | med | Company KPI table with baselines (PR); the owner reviews his scorecard monthly | Rashid | fix-in-PR | Weekly uses the table | n/a |
| 8 | His daily trigger step 4 says "notify Sheem on WhatsApp if critical", against RULES «MEETING ONLY» (00:50) | `trig_01Csw5THYY3vLke9hEFeosi2` prompt | Prompt not reconciled; directive §24 allows critical items | Unclear channel | low | Skill states the rule (PR); the trigger prompt needs the main chat | main chat | needs-approval | Prompt diff | n/a |
| 9 | Audit task 71 left "assigned" (not in_progress) while the audit is running | `ai_owner_tasks` 71 | He hasn't run since it was created | The owner sees «ما بدوا» (dry-run update) | low | Set in_progress at the next run | Rashid | open | Task status | n/a |

## C. Development register (20)
20 items are listed. More would be generic for a 1-day-old role.

| # | Current | Proposed | Justification | Value | Tools | Cost | Plan | Owner | Deadline | Success | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Activity report | Exception-based daily (9-point checklist) | Management by exception | Problems found early | API + SQL | none | Skill (done) | Rashid | 30 Nov | ≥ 1 action per exception | done in PR |
| 2 | No register | improvement_register.md with measured results | Directive §20; ISO 9001 CAPA practice | Nothing re-reported unfixed | git | none | First run | Rashid | 1 Dec | file + tasks mirrored | planned |
| 3 | No capacity view | Crew capacity vs bookings, 14 days ahead | Capacity planning | No unstaffed party; sell only what can be delivered | events, team_members | none | SQL in daily | Rashid | 1 Dec | 100% crew at D-3 | planned |
| 4 | Targets unset | December targets with baselines (Sep 72k → Oct 108k → Nov 121k net) | OKR | Shared goal | business-summary | none | Task 37 | Rashid | 2 Dec | targets in tasks | planned |
| 5 | Salaries missing | Profit only with the salaries caveat until Khalifa records salaries | Finance accuracy | No overstated margin | Khalifa | none | Ask 16 to the owner | Khalifa | 4 Dec | salaries recorded | needs-approval |
| 6 | No pipeline view | Weekly pipeline: quoted value, expected bookings, conversion | Sales management | Revenue forecast | whatsapp_leads | none | SQL | Rashid | 3 Dec | forecast ±15% | proposed |
| 7 | Ads seen separately | Weekly ad → chat → booking → AED from ads-weekly | §19 cross-department | Budget decisions | ads-weekly | none | Weekly | Rashid | 3 Dec | in weekly | planned |
| 8 | No AI cost KPI | AI spend per booking and per assistant | Cost discipline | Savings plan (ask 15) | ai_usage | none | Monthly | Rashid | 4 Dec | trend shown | proposed |
| 9 | Missed-run analysis | Root cause per job + one owner + date | PDCA | Reliability ≥ 90% | runs/health | none | Daily | Rashid | ongoing | verified/expected ≥ 90% | planned |
| 10 | Customer service unmeasured | Weekly CS scorecard (waiting > 2 h, false sends, lead→booking) | §14 | Lost sales visible | Sheikha KPIs | none | Weekly | Rashid | 3 Dec | in weekly | planned |
| 11 | Seasonality | December peak plan (National Day, Christmas, New Year) | Seasonal planning | Capture peak demand | marketing calendar | none | Monthly | Rashid | 4 Dec | plan exists | proposed |
| 12 | Emirate demand | Bookings by emirate vs ad spend by emirate | §11 geography → campaigns | Targeting | business-summary byEmirate | none | Monthly | Rashid | 4 Dec | table | proposed |
| 13 | Package mix | Margin by package (Khalifa's estimates) in the monthly | Product management | Push profitable packages | khalifa files | none | Monthly | Rashid | 4 Dec | table | proposed |
| 14 | Refunds | Refund root-cause review (16,790 AED in Nov, 2 refunds) | Loss prevention | Fewer refunds | payments | none | Monthly | Rashid | 4 Dec | causes logged | proposed |
| 15 | Old-chat dependency | Track recovery-plan phase status weekly | Continuity (§16) | Tasks run 24/7 | recovery plan | none | Weekly | Rashid | 3 Dec | phase dates met | planned |
| 16 | Definition of done | Reject "done" tasks without evidence | Quality management | Real completion | ownerTasks | none | Weekly audit | Rashid | 3 Dec | 0 done-without-evidence | planned |
| 17 | Org review | Quarterly RACI check (one owner per function) | §10 | No gaps | org_ops §A3.3 | none | Q1 review | Rashid | 7 Dec | gaps listed | planned |
| 18 | Repeat customers | Repeat-rate KPI (customers with ≥ 2 events) | Retention | LTV | events | none | Monthly | Rashid | 4 Dec | baseline set | proposed |
| 19 | Reviews to the owner | 5 meeting lines: result vs target, top problem + fix, decision | RULES | The owner decides fast | meeting | none | Weekly | Rashid | 3 Dec | decisions < 24 h | planned |
| 20 | Annual plan | 2027 plan (revenue by month, capacity, budget) | Annual planning | Direction | all | none | December | Rashid | 31 Dec | plan approved | planned |

## D. Work plan and KPIs
Full table in `eventana-executive` (PR #194): daily exceptions; Thursday weekly; the 4th monthly; quarterly; annual. KPIs with baselines:

| KPI | Baseline | Target |
|---|---|---|
| Net revenue | Nov 121,079 AED | Dec ≥ 121,079; stretch 145,000 only if crew capacity allows |
| Confirmed bookings | 26 | 30 |
| AOV | 4,638 | ≥ 4,600 |
| Lead → booking | 12% | 15% |
| Crew coverage at D-3 | 0/8 | 100% |
| AI runs verified | e.g. sheikha_hourly 2/13 | ≥ 90% |

Active: task 37 (due 1–2 Dec), task 71 (audit), and the crew gap for 1–6 Dec.

## E. Execution
- **Skill upgraded (PR #194):**
  - method (scorecard, management by exception, PDCA + 5 Whys, definition of done);
  - a 9-point daily checklist built from real 30 Nov gaps;
  - register creation;
  - the KPI table with baselines;
  - the work plan;
  - the communication rule;
  - حصة removed from his direct reports.
- **Code (PR #194):** the watchdog `until` fix, so his health numbers stop counting paused jobs.
- **Skill test (real data, read-only, run by the auditor as Rashid, 30 Nov 01:50):**
  1. Crew: 8 of 8 parties (1–6 Dec) at 0 crew → **critical**, an owner-task for Sheikha/Marsha (to be created at his next run; the auditor makes no writes).
  2. Runs: sheikha_hourly 2/13 verified; hessa_daily falsely expected.
  3. Overdue tasks: #19 (Shamma) not started since 28 Nov.
  4. Orphan owner request #11.
  5. 23 open Marsha requests.
  6. False sends: 2 on 29 Nov.
  7. Money: Nov net 121,079 (on track vs Oct 107,926).
  8. Asks: #13 re-asks a settled decision (remove it).

  Result: the checklist found 4 issues his 29 Nov run missed (crew, orphan, open requests, the re-ask). That shows it works.
