# 24/7 operational reliability audit (directive §16, owner: «سلطان»)

Audit run 30 Nov 2026, between 01:30 and 10:40 Dubai. Read-only except for the code PR. Sources:
- `list_triggers`: 3 pages, 39 scheduled tasks. I read them and edited none.
- `GET /api/team/runs/health?days=7` and `GET /api/team/runs`.
- The `ai_jobs`, `ai_runs`, `ai_usage`, `ai_offer_blast`, `ai_followup_offers` and `ai_customer_queue` tables.
- `get_session` on the old chat (session_01RpnLCvGnFFjpdTAksJQmm8) and on the main chat.
- Code at `origin/main` c98cafea.

## 0. Key facts

- **A fired task is not a finished job.** For every task bound to an existing chat, the scheduler records `fired_at → finished_at` in about 20–30 ms (e.g. `sheikha_hourly` 29 Nov 18:14:01.650Z → 18:14:01.681Z). That timestamp only says the wake-up message was delivered. The only proof that a job finished is the job's own row in `ai_runs` with a deliverable.
- **22 of the 25 enabled Eventana tasks fire into the OLD chat** (session_01RpnLCvGnFFjpdTAksJQmm8). Of the other 3, 2 fire into the main chat and 1 starts a fresh session; the 3 mthakarti tasks are not counted.
  - That chat is `IDLE`, `connection_status: disconnected`, and carries 228K tokens of context. Its lifetime cost is USD 1,681.62 (`get_session` usage.cost_usd).
  - On 29 Nov its worker "restarts every 1–2 tool calls" (`ai_runs` id 43 and id 52, error text). That is why the reel was blocked and several runs were only partial.
- **Tasks that fire into the main chat are refused by the platform.**
  - "Test: task reaches main chat" (trig_01NQYTWgXmhjSSYu26Ba7rWL): `ROUTINE_RUN_FAILURE_REASON_ACCESS_DENIED` on 29 Nov 18:38Z.
  - "Tell Marsha 2 offers didn't send" (trig_01T5QPsmdnxsS2RjiWfV2if4): `ACCESS_DENIED` on **30 Nov 06:05:50Z**. Marsha was not corrected this morning and the owner got no line. The scheduler will retry on 1 Dec 06:05Z.
  - The old chat's own last status says the same thing: it could not send to the main chat "because the system requires a trusted device".
- **The only task built the supported way works.** "Shamma 5:30 meeting to office floor" (trig_01XurztYmBWWREzkZyKhqB1r) starts a fresh session each time.
  - On 29 Nov it ran for 37 s (13:53:05 → 13:53:42Z) and wrote a run record (`ai_runs` id 443).
  - It fired at 17:53 Dubai against a 17:22 cron, so it was 31 minutes late.

## 1. Job health table (ai_jobs watched from 29 Nov 03:59 Dubai; 29 Nov plus 30 Nov to 10:35)

| Job (ai_jobs key) | Scheduled task | Bound to | Expected so far | What really happened (ai_runs) | Verdict |
|---|---|---|---|---|---|
| mahra_stories_post 10:00 | trig_01U438… | old chat | 2 | 29 Nov: id 4, 9 of 10 stories, start 10:01, finish 14:46 (4 h 45 min; it timed out first). 30 Nov: id 1820 still `running` at 10:35 | partial, slow |
| mahra_stories_nightly 22:37 | trig_01PJBs… | old chat | 1 | id 882 `succeeded`, but "story engine missing (task 13), no rebuild" | ran, but no new stories built |
| kafu_reel 13:23 | trig_01Mrk9… | old chat | 1 | id 52 `blocked` ("old chat worker restarts…") | **failed: no reel 29 Nov** |
| hamdan_daily 11:17 | trig_01Epoj… | old chat | 1 | id 47 `missed` | **missed** |
| majid_daily 12:47 | trig_011qfC… | old chat | 1 | id 142 `missed` | **missed** |
| sultan_meta 10:47 | trig_01Ntg3… | old chat | 1 | 29 Nov slot id 25 `missed`. Ids 1–2 are acceptance tests from 28 Nov | **missed** |
| dhiab_daily 09:23 | trig_01AQzB… | old chat | 2 | id 3 and id 1765 `succeeded`, with log commits | OK |
| sheikha_hourly :13 (10–22) | trig_018JLU… | old chat | 13 on 29 Nov | 2 missed (10:13, 11:13), 8 `skipped` (rules sync only), 2 succeeded (21:13, 22:14 with notify ids) | ran, mostly no-op |
| shamma_1712 | trig_01VuoD… | old chat | 1 | id 374 `succeeded`, but "Marsha replies + D-2 inventory check not done" | partial |
| shamma_1725 (meeting) | trig_01XurztY… (runner) plus old trig_01Dcb95 (disabled 13:53Z) | fresh session / old chat | 1 | 3 `succeeded` rows (ids 399, 406, 443): the runner wrote meetings/today **after** the 17:25 meeting | duplicate runs, last write wins |
| rashid_daily 19:37 | trig_01Csw5… | old chat | 1 | id 590 `succeeded`, `tasks: []` | ran, no tasks assigned |
| hessa_daily | trig_014b2K… disabled 29 Nov 19:51Z | old chat | 1 | id 85 `missed` | paused by owner; false "missed" (fixed in audit-g1 `until`) |
| weekly/monthly (hamdan_weekly, khalifa_weekly, rashid_weekly, rashid_monthly, maitha_weekly, matar_weekly, nouf_monthly, sultan_gap_audit, training_weekly, hamdan_monthly) | old chat | old chat | 0 so far | first slots 30 Nov to 5 Dec | not yet tested; at risk (same chat) |

Summary for 29 Nov, the only full day watched:
- 14 daily or hourly jobs.
- 3 delivered fully: dhiab, rashid, and Sheikha's 2 evening runs.
- 4 partial: stories, the 17:12 meeting, the 17:25 meeting, and the nightly stories.
- 1 blocked: the reel.
- 4 missed: hamdan, majid, sultan_meta, and Sheikha 10:13/11:13.
- `cost_usd` is NULL on all 27 runs, so no cost per job is recorded anywhere.

### Cost
- Claude Code sessions, which carry the scheduled work: old chat USD 1,681.62 lifetime; main chat USD 251.52 (`get_session`).
- Each wake re-reads about 228K tokens of cached context. 13 Sheikha wakes a day, 8 of 12 of them no-ops on 29 Nov, are mostly paid for nothing (§16: "no needless continuous AI activity").
- API-side Shamma/Sheikha usage (`ai_usage`): 29 Nov USD 0.82 (12 calls; counting began mid-day); 30 Nov to 10:35, USD 1.43 (27 calls). The Claude Code cost does not appear in any Eventana screen.

## 2. Dependencies

**On the old chat (session_01Rpn…):** 22 enabled scheduled tasks.
- Daily: stories 10:00, stories 22:37, reel 13:23, hamdan 11:17, majid 12:47, dhiab 09:23, sultan_meta 10:47, Sheikha hourly, shamma 17:12, rashid 19:37.
- Weekly: hamdan Thu, khalifa Thu, rashid Thu, maitha Sat, matar Mon, sultan Wed, training Fri.
- Monthly: hamdan 1st, nouf 3rd, rashid 4th.
- One-shots: December budget 1 Dec 05:13Z; Meta follow-up 11 Dec.
- The December budget one-shot (owner's AED 2,000 cap) is in the same failing chat.

**On the main chat:** 2 enabled one-shots, both failing with ACCESS_DENIED (the Marsha correction and the old test). The test keeps re-firing daily (next 30 Nov 18:38Z).

**Duplicates:**
- Disabled copies of the stories (trig_01HgZr…) and reel (trig_013yd5…) tasks are bound to the main chat.
- The enabled originals are in the old chat.
- If someone re-enables the copies, both run.

**On the owner's laptop:**
- Prompts route "laptop work" to the main chat log: sultan_meta step 0; the Shamma 17:25 prompt («شغل اللابتوب اكتبه بالسجل للمحادثة الرئيسية»); the gap audit, item 5 "the laptop (main chat)".
- Nothing runs on the laptop by schedule. Any laptop step waits until a person opens it.

**On manual steps:**
- Google Business re-sign-in. OAuth `invalid_grant` since 29 Nov (`ai_runs` id 3; office floor dhiab status). Google review replies are stopped.
- Anthropic credit top-up. It ran out on 29 Nov at 19:18 (prompt comment, `anthropic.ts:11`). There is no auto-recharge in code.
- Meta business verification (daily check).
- Meta ads-read permission (owner task 68, quoted in the hamdan_weekly prompt). Without it, `ads-weekly` spend is empty.
- Salaries for Sep–Nov not entered (owner update dry run).
- The story engine is missing (task 13).

## 3. In-API sweeps (`apps/api/src/domain/reconcile.ts`)

- **Frequency.**
  - `reconcileOnce` runs 15 s after boot, then every `RECONCILE_INTERVAL_MS`: default 5 min (`config.ts:202`). The production value was not checked.
  - There is a re-entrancy guard (`runSweepGuarded`).
  - The reply guard runs every 60 s (`replyGuard.ts:42`).
  - Both are in-process `setInterval` timers, so they stop whenever the Render instance stops or restarts. No external heartbeat or uptime check exists in code.
- **Error handling.**
  - Most steps have their own `.catch(console.error)`.
  - Three gaps:
    1. `expireStaleHolds` (line 37) and the payment-chase query (line 181) are not wrapped. If either throws, the whole sweep aborts: no customer emails or WhatsApps, no offers, no watchdog.
    2. The Sheikha chain (old line 402) ran the briefs, waiting customers, customer queue, 3-day offer and offer blast in one chain. One throw skipped all later steps. **Fixed in PR #196.**
    3. Errors go only to `console.error`. No sweep failure creates an owner task or alert.
- **Retries.**
  - Payments: re-polled every sweep, with an ops alert after 30 min.
  - Customer queue: 4 tries, then `failed` and Marsha is told. Before PR #196, a thrown error never counted a try.
  - Reply guard: 8 tries, 5 min apart.
  - Offers: one try only. The 3-day offer stores `ok=false` and never retries; the blast marks `failed`.
- **Alerts.**
  - Watchdog (`aiRuns.ts` `sweepAiRuns`): it marks `missed` and `timed_out`, but `escalate=false` on all 23 jobs (`ai_jobs` query), so a missed run alerts no one. Rashid's 19:37 run is the only reader, and on 29 Nov it assigned no tasks (`tasks: []`).

## 4. Customer-facing safety nets

| Net | Code | State (evidence) | Gaps |
|---|---|---|---|
| AI credit-out alert | `integrations/anthropic.ts:15–43`, called on every non-OK response (lines 163, 227, 282) | Matches `credit balance|billing|insufficient|quota`. At most once per 6 h. WhatsApp text to the owner, falling back to the `staff_notify` template. Push to Marsha. Item in the owner digest. A test endpoint exists (`/api/team/test/credit-alert`, not run: it messages the owner) | No "credit is back" notice. No automatic re-answer for customers' 0777 messages lost while the credit was out (the reply guard covers only the owner and Marsha). Separate USD 10/day spend alert (line 75). |
| Reply guard | `replyGuard.ts` | Live check (read-only SQL, 30 Nov 10:3x): the latest owner message (29 Nov 21:54) and Marsha message (23:51) were both answered. `app_kv` holds 4 retry keys ever. | Covers only the owner and Marsha, not 0777 customers (by design: Sheikha answers customers only when Marsha asks). An agent brief sent after Marsha's unanswered message (e.g. `sendBrief`, `sheikha.ts:168`, recorded `sent_by='agent'`) makes the guard think she was answered. |
| Waiting customers | `waitingCustomers.ts` | Every even hour 10–22. `GET /api/team/waiting-customers` = 5 waiting now | Reports each message once. No escalation if Marsha doesn't act. |
| Customer queue | `customerQueue.ts` | `ai_customer_queue` is **empty** (never used yet). Quiet hours 22:00–09:00; retry in 15 min or the next 10:00 | Marsha's report has no Tuesday guard (followupOffer/offerBlast have one). The throw-blocks-queue bug is fixed in PR #196. |
| 3-day follow-up offer | `followupOffer.ts` | Template `eventana_offer_3000` approved ar+en (`GET offer-template`). `ai_followup_offers` = 0 rows; `nextFollowups` = 0 | One try; failures are never retried. |
| Offer blast | `offerBlast.ts` | **Prepared 60 chats only** (01:33–01:34 Dubai, 30 Nov): 33 pending, 27 skipped. **561 eligible chats were never classified** (eligibility SQL: 621 UAE non-customer non-team chats, minus 60). Sending starts 11:00 Dubai; 33 is all that will go. | `prepareOfferBlast` stops at the first empty AI answer (`if (!rows.length) break`) and nothing resumes it. The 10:05 task would have prepared only "if status empty", so it would not have resumed it either. The owner's decision was "everyone who messaged and didn't book". |

## 5. Platform limits (stated accurately) and supported alternatives

1. **The scheduler's success is only delivery of a wake-up message to a chat.**
   - Use `ai_runs` with deliverables as the only proof. This is already built; make every prompt close its run.
2. **A scheduled task into an existing chat runs only if that chat can resume and the platform allows the delivery.**
   - Old chat: delivered, but the worker was unstable on 29 Nov.
   - Main chat: refused (ACCESS_DENIED) twice.
   - Supported alternative: fresh-session-per-fire tasks (`create_new_session_on_fire`). Each prompt must be self-contained: clone the repo, read the rules, report the run. The 17:22 runner proves the pattern works (37 s, run recorded).
3. **Chat-to-chat messages from the old chat to the main chat were refused** ("requires a trusted device").
   - Hand work over through files on stories-media and through `/api/team/tasks` and `/api/team/runs`, not chat messages.
4. **The minimum interval of a scheduled task is normally hourly, and each run is a full AI session.**
   - Deterministic checks belong in the API sweep, which costs no AI: rules sync, waiting customers, the watchdog, Meta verification status.
   - Example: Sheikha's hourly wake spent most runs only POSTing `raw/RULES.md`.
5. **In-API timers stop when the Render process stops.**
   - Add an external uptime ping or a "last sweep at" heartbeat in `app_kv` that the daily audit checks. Not verified whether the instance is always-on.

## 6. Recommendations (owner approval where marked)

1. **(approval)** Move the 22 old-chat tasks to fresh-session tasks with self-contained prompts, one department at a time, starting with the reel, stories and hamdan_daily. Disable each old copy only after the new one has a verified run. Delete the stale main-chat test task and the two disabled duplicates.
2. **(approval)** Turn on `escalate` for the daily customer- and money-facing jobs via `POST /api/team/jobs/:key {escalate:true}`: stories post, kafu_reel, hamdan_daily, dhiab_daily, shamma_1725 and sheikha_hourly.
3. **(approval, ~USD 1–2 AI)** Re-run `POST /api/team/offer-blast/prepare` until all 621 chats are classified, and correct the Marsha message: the 10:05 task failed.
4. **(code, next PR)**
   - Wrap `expireStaleHolds` and the payment chase in their own try/catch.
   - Write a sweep heartbeat to `app_kv`.
   - Make `prepareOfferBlast` resumable from the sweep.
   - Record `costUsd` from each run.
5. **(code)** Move the rules sync into the API (a `stories-media` push hook or a daily pull) so Sheikha's hourly wake can become event-driven.
