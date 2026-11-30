# Employee audit: «سلطان» (Sultan), systems integration and 24/7 reliability
Master audit 30 Nov 2026, group 3. See also `../website_tech.md` ([WT]) and `../finance_growth.md` ([FG]). [K2] = `raw/office/khalifa/2026-11-29_خطة_التوفير_ومراجعة_الرواتب.md`.

## A. Profile
- **Role:** systems integration and archive (skill `eventana-systems`, 51 lines before this audit). The directive §16 makes him owner of 24/7 reliability: runtimes, triggers, queues, monitoring, recovery, cost. He also runs the laptop work (Meta verification, file clean-up) through the main chat.
- **Compared with a full-time SRE / integration lead:** a professional keeps an integration inventory with health checks, alerting on error rates, runbooks, change control for config, and moves workloads off a failing runtime before it causes misses. Sultan built real pieces (run records + watchdog #133, voice notes #164, AI credit alert #177, rules sync #126) but the scheduler still runs everything from one failing chat.
- **Prompts:** `trig_01Ntg3NKHcRkURg1VcWj5yuU` (daily Meta verification check, 10:47), `trig_0175tzabs7gp4sWfMkvn5dmx` (weekly gap audit, Wed 11:37), `trig_017Xkuz8kdsY5edRbVQtDzqE` (one-shot Meta follow-up, 11 Dec). All are bound to the old chat.
- **Execution history:**
  - `ai_runs` `sultan_meta`: 3 rows; 1 `unverified` (28 Nov), 1 `succeeded` that is a test ("acceptance check from main chat"), 1 `missed` (29 Nov). **No real verified run.**
  - Owner tasks done: #3, #15, #21, #28, #59, #62, #64, #65. Blocked: #5. In progress: #6, #20, #22. Assigned and not started: #24, #68.
  - Logs: `updates/2026-11-26.md` (0777 inbound diagnosis, PR #103), `updates/2026-11-28.md` (360dialog route, Azure).
- **Quality:** deep diagnoses (0777 never subscribed, PENDING number). Weak at closing loops (tasks open after their condition was met).
- **Cost:** not recorded per job.

## B. Error register (real count: 16)
Coverage: skill, 3 prompts, `ai_runs`, `runs/health`, owner tasks, Render logs, `meta-status`, `whatsapp_messages` counts, `bank_transactions`, and the trigger list (`list_triggers`, 30 Nov).

| # | Error | Evidence | Root cause | Impact | Sev | Fix | Owner | Status | Verify | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | All 22 Eventana scheduled tasks still fire into the old chat that restarts every 1–2 steps | `list_triggers`: `persistent_session_id` = session_01RpnLCvGnFFjpdTAksJQmm8 on every Eventana job; `updates/2026-11-29.md` "restarts every 1–2 tool calls" | task #5 blocked by the platform; no fallback per job | missed: hamdan_daily, majid_daily, sheikha_hourly ×2, sultan_meta (runs/health) | critical | move jobs one by one to fresh-session runners (like the 5:30 meeting runner `trig_01XurztY…`, `persist_session:false`, which succeeded) | سلطان | needs-approval (scheduler change) | runs/health missed = 0 | — |
| 2 | His own daily job has never produced a real verified run | `ai_runs` sultan_meta: unverified / test / missed | same as 1 | Meta verification not tracked | med | follows #1 | سلطان | blocked by #1 | succeeded with evidence | — |
| 3 | Prompts tell him to WhatsApp the owner | `trig_01Ntg3…` step 3 and `trig_017Xkuz8…` use `notify {to:"Sheem"}` vs RULES "MEETING ONLY" (29 Nov 00:50) | prompts not updated | rule breach when Meta verifies | high | route to the meeting digest | main chat | needs-approval (scheduler) | prompt text | — |
| 4 | Skill and gap-audit prompt still require the owner's «موافقة» to merge code | skill line 8; `trig_0175…` step 6 vs RULES 28 Nov 22:20 | not updated | fixes parked (same pattern as PR #195) | high | skill corrected; prompt change | سلطان / main chat | fix-in-PR #197 (skill); prompt needs-approval | skill text | done (skill) |
| 5 | Skill lists QuickBooks as connected and plans a QuickBooks customer merge | skill "Connected today", priority 4 vs owner 29 Nov "no QuickBooks" | not updated | wrong dependencies | med | corrected in skill | سلطان | fix-in-PR #197 | skill | done |
| 6 | 0777 token task left open after its condition was met | task #6/#20 "waiting for the first customer message"; 253 inbound 0777 messages since 28 Nov 20:00Z | no follow-up check | old token still valid (security) | med | remove old token, close #6/#20 (TR-12) | سلطان | open | inbound still arrives | — |
| 7 | Task #24 ($1,781 analysis) never updated; Khalifa delivered it instead | `ai_owner_tasks` #24 assigned; [K2] | duplicate assignment, no hand-over | owner sees an "open" task that's done elsewhere | low | close #24 with a pointer, or re-scope to the reconciliation (FI-11) | سلطان | open | task status | — |
| 8 | Missed runs never escalate | `runs/health?days=7`: `"escalate": false` on every job, including jobs with `missed` | watchdog built without escalation | misses only found by people reading | med | escalate after 2 misses in a row (skill KPI) | سلطان | fix-in-PR #197 (method); code open | runs/health | — |
| 9 | Meta ads-read permission (task #68) not started; due 30 Nov | `ai_owner_tasks` #68 assigned | not picked up | Hamdan's weekly table has no spend | med | do it or mark blocked with the reason | سلطان | open | ads-weekly shows spend | — |
| 10 | Bank inbox stalled 16 days with no system alert | last decision 14 Nov; 192 pending ([FG] §1.3) | no backlog monitor | Oct/Nov costs missing | high | FI-02 alert (> 7 days) | سلطان | open | alert line in the digest | — |
| 11 | Anthropic credit ran out (Sheikha/Shamma offline) before prevention existed | Render 29 Nov 19:18Z "credit balance is too low" | alert built the same evening (#177), no auto-top-up or threshold buffer | customer replies dropped | med | threshold alert at a balance buffer; owner decides top-up policy | سلطان | needs-approval (payment setting) | no credit errors | — |
| 12 | Google reviews sign-in expired and never turned into a task | Render `[google-reviews] invalid_grant` on every restart; only an «نحتاج منج» line | treated as an owner ask only | reviews not read or answered | low | task for Marsha (one English step) | سلطان | open | error gone | — |
| 13 | META_WABA_ID not configured; and the visible WABA is the wrong one for 0777 | `metaCapi.ts:116-118`; `meta-status`: WABA 1422442143139962 holds 4077, 0777 PENDING (0777 runs on 360dialog) | PR #175 shipped config-dependent code with no config step | ad clicks not credited in Meta | med | TR-10 with 0777's 360dialog WABA id | سلطان | open | Meta test event | — |
| 14 | Laptop orders #3 (Meta verification) and #4 (Tabby emails) open since 27 Nov | `raw/office/sultan_laptop_orders.md:31-34`; `meta-status` not_verified | depends on the laptop + Marsha | 360dialog cost continues; Tabby stuck | med | batch both into one Marsha task via Sheikha | سلطان | open | orders ticked | — |
| 15 | One failing sweep silently kills its neighbours | `reconcile.ts:371-380`: shopping ask, Tuesday lists and day-off message share one `.then`/`.catch` | sweeps grouped in one promise chain | the SQL error stopped 3 features | med | isolate each sweep's catch (small refactor) | سلطان | open (proposal; not done here to keep PR #195 clean) | each sweep logs separately | — |
| 16 | Stale "Test: task reaches main chat" job still enabled and failing | `trig_01NQYTWgXmhjSSYu26Ba7rWL` last run FAILED ACCESS_DENIED 29 Nov; enabled, next run 30 Nov | test never removed | noise in run health | low | disable it | main chat | needs-approval (scheduler) | trigger list | — |

**Count: 16 genuine errors.**

## C. Development register (25)
| # | Current | Proposed | Justification | Value | Tools | Cost | Plan | Owner | Deadline | Success | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | One chat runs every job | Fresh-session runner per job (`create_new_session_on_fire`) | isolate failures | no missed runs | scheduler | low | job by job, keep old until new passes QA | سلطان | 7 Dec | missed = 0 for 7 days | planned |
| 2 | Code-first | Move deterministic jobs into the API (cron in reconcile) | no AI for routine work | cost + reliability | API | dev | stories post, meeting, reminders | سلطان | 31 Dec | AI runs only for judgement | planned |
| 3 | No escalation | Escalate after 2 misses | alerting practice | faster fixes | ai_runs | dev | watchdog | سلطان | 7 Dec | escalations in the digest | planned |
| 4 | Errors unseen | Error-rate watch (group, repeat rule) | SRE golden signals | MTTR < 24 h | Render MCP | 0 | daily | سلطان | now | repeating errors = 0 | in PR #197 |
| 5 | No inventory | Integration health table weekly | service catalogue | gaps found early | skill table | 0 | Wednesday | سلطان | 2 Dec | table filled | in PR #197 |
| 6 | Sweeps coupled | Isolated sweeps with their own error counters | fault isolation | one bug ≠ 3 outages | reconcile.ts | dev | small PR | سلطان | 7 Dec | per-sweep logs | planned |
| 7 | — | Health endpoint for sweeps (last success per sweep) | observability | Dhiab can check them | API | dev | /api/team/sweeps | سلطان | 14 Dec | endpoint live | planned |
| 8 | Render health check unset | `/health` as Render health check | platform restart on hang | uptime | Render | 0 | dashboard | سلطان | 5 Dec | configured | planned |
| 9 | No backup drill | Restore drill to a throwaway DB | DR practice | data safety | Render | low | once | سلطان | 31 Dec | restore OK | planned |
| 10 | Credit cliff | Balance threshold alert + top-up policy | capacity management | assistants never offline | API + billing | 0 | owner policy | سلطان | 7 Dec | no credit errors | needs-approval |
| 11 | WABA unset | 0777 WABA id + CAPI test event | attribution | ads credited | 360dialog hub | 0 | TR-10 | سلطان | 5 Dec | event received | planned |
| 12 | Meta not verified | Licence upload via Marsha | unlocks free 0777 link | saves ≈ 200 AED/month | laptop | 0 | one task | سلطان | 7 Dec | verified | planned |
| 13 | Ads spend not read | ads_read token or Windsor feed into `ad_spend_daily` | data pipeline | ROAS | Meta | 0 | task 68 | سلطان | 5 Dec | weekly table has spend | planned |
| 14 | Bank backlog | Pending > 7 days alert | control | complete costs | API | dev | FI-02 | سلطان | 7 Dec | no stale rows | planned |
| 15 | Tokens linger | Secret-rotation register (what, where, rotated when) | key management | lower breach risk | file (names only) | 0 | Dec | سلطان | 15 Dec | every key has a date | planned |
| 16 | Secrets scan ad hoc | Secret scan in CI (pattern list as in [WT] §7) | shift-left security | no committed keys | CI | 0 | Dec | سلطان | 15 Dec | CI step green | planned |
| 17 | Headers missing | Render headers + redirects as code (blueprint link) | config as code | repeatable | Render | 0 | TR-06 | سلطان | 5 Dec | headers live | planned |
| 18 | Subscriptions unclear | Tool inventory with users and cost | SaaS management | W1/W2 savings | bank | 0 | with Khalifa | سلطان | 7 Dec | list | planned |
| 19 | AI cost unknown | Per-run cost in `ai_runs.cost_usd` | cost observability | savings proven | runner | dev | runner | سلطان | 14 Dec | cost_usd > 0 | planned |
| 20 | Laptop dependency | Move laptop-only files to `raw/library` (non-sensitive) | continuity | no laptop waits | git | 0 | ongoing | سلطان | 31 Dec | fewer laptop orders | planned |
| 21 | Google sign-in expires | OAuth expiry monitor | integration health | reviews flow | logs | 0 | weekly table | سلطان | 2 Dec | no invalid_grant | planned |
| 22 | Corp collection unknown | Confirm CORP_COLLECT off (outreach OFF) | owner rule | no wasted API calls | Render env (read) | 0 | check | سلطان | 2 Dec | env confirmed | planned |
| 23 | Duplicate tasks | Task hygiene: close done/duplicate tasks weekly | work management | honest open count | ai_owner_tasks | 0 | weekly | سلطان | now | 0 stale tasks | planned |
| 24 | Runbooks absent | Runbook per integration (0777, Tabby, Tamara, Stripe, Meta) | incident response | faster recovery | files | 0 | Dec | سلطان | 31 Dec | 5 runbooks | planned |
| 25 | — | Monthly reliability report to Rashid | service review | trend visibility | runs/health | 0 | monthly | سلطان | 4 Dec | verified-run rate trend | planned |

## D. Work plan
| Cadence | Outcome | KPI (formula · source · baseline · target) |
|---|---|---|
| Daily | error watch + run health; fix or task every repeating error | verified-run rate · runs/health · 5 of 11 (29 Nov) · ≥ 95%; repeating errors > 1 h · Render · 1 · 0 |
| Weekly (Wed) | integration health table, task hygiene | links healthy · table · unknown · 8/8 |
| Monthly (4th, for Rashid) | reliability report, cost per job | jobs on the old chat · trigger list · 22 · 0 |
| Quarterly | restore drill, key rotation review | keys with a rotation date · register · 0 · 100% |
| Annual | architecture review (API vs AI jobs) | AI cost per month · bank + ai_usage · unreconciled · owner budget |

**Active projects:** #5 (jobs off the old chat), #22 (watchdog), #6/#20 (token), #68 (ads read), Meta verification.

## E. Executed
1. **Skill upgraded** (`eventana-systems`, PR #197): corrected the QuickBooks and approval lines; added run verification, the production error watch, the integration health table (with which WABA CAPI needs) and KPIs.
2. **Test on a real assignment:** "What is broken in production right now?" The new error watch on 28–30 Nov logs found E1 (team-reminder SQL, every 5 min), E2 (AI credit) and E3 (Google OAuth) ([WT] §2). E1's root cause was confirmed read-only and its fix is PR #195.
3. Needs approval: #1, #3, #16 (scheduler changes) and #11 (payment setting).
