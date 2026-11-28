# Eventana AI Virtual Office: technical and operational audit
**Date:** 28 Nov 2026, 23:00 Dubai. **Prepared by:** the main chat, acting as «سلطان» (systems), with read-only sub-audits.
**Scope:** every AI employee, its instructions, schedules, integrations, execution evidence for 21–28 Nov, and the infrastructure underneath.
**Rule followed:** nothing is called "working" without a log, commit, API response or scheduler record proving it. The audit itself changed nothing in the system. The protocol in Part 0.4 was built afterwards, on the owner's separate order.

**Status labels used everywhere**
- **OPERATIONAL**: implemented, and execution evidence exists in the last 7 days.
- **CONFIGURED, UNTESTED**: a schedule or code exists, but there is no successful run on record yet.
- **PROMPT/DOCS ONLY**: written in a skill, prompt or rules file, with no code and no schedule behind it.
- **NOT IMPLEMENTED**: neither code nor a schedule exists.

---

## Part 0. The ten facts that matter most

1. **The AI employees are not separate running programs.** Each one is a role (a skill file and a task prompt) that Claude plays for the length of one turn. **20 of the 21 recurring Eventana tasks fire into ONE chat** (the old main chat `session_01RpnLCvGnFFjpdTAksJQmm8`). Between turns, no employee is running.
2. **Only the Eventana API (Render) runs 24/7.** Inside it, the WhatsApp assistants «شيخة» (for Marsha) and «شمّا» (for the owner) answer messages around the clock. A 5-minute sweep loop sends Marsha's 11:00 designs list, the 22:00 tomorrow's-parties brief, reminders and booking emails/WhatsApps, and now the owner-task protocol.
3. **"Does it keep working when Claude is closed?"**
   - **API features:** yes.
   - **Scheduled tasks:** yes, they fire from Anthropic's scheduler even when the owner is offline, but they depend on the old chat staying alive and not being archived.
   - **Laptop work («سلطان» on the laptop):** no. It only runs when the laptop is on and the Claude app is open.
4. **Reliability over the last 7 days was poor:**
   - **Stories:** posted on 3 of 8 days, none at 10:00. 22–26 Nov had none.
   - **Reels:** 2 of 7 scheduled days.
   - **Causes:** worker restarts in the single chat, a container wipe on 22 Nov that lost the footage and the story engine, and Instagram posting that waited for approvals (Part C).
5. **Most team jobs only started on 27–28 Nov.** Hamdan, Hessa, Majid, Dhiab, Maitha, Sultan's Meta check and Shamma's 21:07 report have **one run each (28 Nov)**, several of them partial. Khalifa, Matar, Nouf, Hamdan's weekly and monthly reports, and Sultan's gap audit **have never run**: their first dates fall between 30 Nov and 3 Dec.
6. **The scheduler's "SUCCEEDED" only means "the wake-up was delivered".** It does not mean the work was done. Results have to be read from the chat's turn output, which is what Parts C and D do. **There is no monitoring and no automatic retry:** a failed task stays failed until someone notices.
7. **The two platform limits that block "everything from the main chat":**
   - **(a) Main chat can't take scheduled runs.** A chat with computer access is locked to the owner's trusted devices, and scheduled runs into it are refused. A test on 28 Nov 18:38Z returned **ACCESS_DENIED**.
   - **(b) New-session tasks get no connectors.** Tasks that open a new session can't use Instagram/Meta (Windsor), Render or QuickBooks when created from a chat. Both chats were tested and got the same result.
   - So the daily tasks still run in the old chat (Part E).
8. **The story engine is gone.**
   - **What's lost:** the engine (`/home/user/eventana-ads/stories/`) was in a container that was wiped.
   - **Effect:** the nightly task can analyse but cannot build new stories. Stories until 3 Dec are pre-rendered files.
   - **Prompt mismatch:** the 10:00 and 22:37 prompts still point at the lost paths.
9. **0777 WhatsApp is live (listen-only).** Customer messages and 1,482 history messages reached the API on 28 Nov. Nothing yet *uses* that data (no Hessa learning run, no dashboard metrics); that is the next audit (owner task 4).
10. **Security findings:**
    - (a) The 360dialog webhook token is printed in Render request logs.
    - (b) `.claude/settings.local.json` in the repo contains a Tamara **sandbox** bearer token.
    - (c) The marketing-report key also unlocks every team write route.
    - (d) Sheikha's file header says no customer data goes to the model, but `lookups()` sends customer names, phones and emails to Anthropic.

    None of these was changed during this audit.

---

## Part 0.1. Verdict per AI employee

| # | Employee (skill) | Job | Schedule (Dubai) | Runs where | Status | Evidence, last 7 days | Needs the owner? |
|---|---|---|---|---|---|---|---|
| 1 | **شمّا** secretary (eventana-secretary) | Only voice to the owner; 5:30 meeting; nightly team report; now the task protocol | 17:12, 17:25, 21:07 (old chat) **+ 24/7 WhatsApp in the API** | old chat + API | **OPERATIONAL** | 17:12/17:25 ran 27 and 28 Nov; 21:07 ran 28 Nov; WhatsApp replies to the owner live since 28 Nov | No |
| 2 | **حمدان** ads (eventana-ads) | Meta ads inside 2,000 AED/month | daily 11:17; Thu 12:43; 1st 10:22; 1 Dec one-shot | old chat | **Daily: OPERATIONAL (1 run). Weekly/monthly: UNTESTED** | 28 Nov ran about 1h40 late; no change made; Pixel/CAPI "not checked" | Only for budget increases |
| 3 | **ميثا** content (eventana-content) | 7 weekly reel ideas | Sat 13:17 | old chat | **OPERATIONAL (1 run)** | 28 Nov `content/week-2026-11-29.md`; outside trend research not done | No |
| 4 | **كفو** reels (production + missing `kafu` skill) | One reel a day, reviewed by سعيد | 13:23 prep, post 20:00 | old chat | **PARTIAL** | Reels 27 Nov (20:18, late) and 28 Nov (20:04); none 22–26 Nov | No |
| 5 | **مهرة** stories (eventana-production) | 10 stories at 10:00; nightly analysis | 10:00, 22:37; ends 3 Dec | old chat | **PARTIAL / DEGRADED** | Posted 21, 27, 28 Nov, all late; 22–26 none; engine lost, so no rebuilds | No |
| 6 | **مايد** footage (inside production) | Shot lists; pick real photos | 12:47 | old chat | **OPERATIONAL (1 run)** | 28 Nov message sent; `raw/themes/` photo pipeline depends on the laptop | No |
| 7 | **سعيد** reviewer (eventana-reviewer) | Checklist before anything is published | none: a step inside other prompts | old chat | **PROMPT ONLY (embedded)** | PASS lines in the reel logs 27–28 Nov | No |
| 8 | **شيخة** Marsha's assistant + inventory + suppliers (eventana-inventory, `domain/sheikha.ts`) | Replies to Marsha 24/7; bookings, receipts, discounts, reminders, suppliers; hourly Sultan↔Marsha relay | **24/7 in the API** + hourly :13 10–22 (old chat) | API + old chat | **OPERATIONAL, with known faults** | Live WhatsApp with Marsha; booking EV-2026-0324 made 28 Nov. Faults: hit the message cap and went silent; vague answers about 0777 (fixed in PR #116) | No |
| 9 | **حصة** follow-up (eventana-followup) | Learn from 0777, then follow up with customers herself | 11:52 | old chat | **CONFIGURED, NOT DELIVERING** | 28 Nov ran: 0 drafts, comments "not checked"; playbook "not ready"; 0777 history now in the DB but not yet read | No, unless she announces she's done learning |
| 10 | **مطر** B2B + Tabby (eventana-b2b) | 5 leads a week, Tabby status | Mon 12:27 | old chat | **CONFIGURED, UNTESTED** | first run 30 Nov | Outreach needs an approved template |
| 11 | **نوف** innovation | 3 service ideas a month | 3rd 12:37 | old chat | **CONFIGURED, UNTESTED** | first run 3 Dec | No |
| 12 | **ذياب** website/QA (eventana-qa) | Daily site, API and CI check; fixes through PRs | 09:23 | old chat | **PARTIAL** | 28 Nov: the cloud network blocks the website; Render logs not read; CI E2E red since 21 Nov | No (deploys no longer need approval) |
| 13 | **سلطان** systems + laptop (eventana-systems) | Integrations, gap audit, laptop jobs | 10:47 daily, Wed 11:37, 11 Dec one-shot + laptop session | old chat + laptop | **Daily Meta check: OPERATIONAL. Gap audit: UNTESTED. Laptop: only when the laptop is on** | 28 Nov Meta "not verified"; laptop: cloud library 430 files and Azure done; 0777 reads blocked | Logins and payments through Marsha |
| 14 | **خليفة** finance (eventana-finance) | Weekly profit; monthly report | Thu 13:13 | old chat | **CONFIGURED, UNTESTED** | first run 3 Dec; the skill says cost per event isn't in the data | No |
| — | Marsha design assistant / party-readiness auditor (eventana-marsha-design) | Draft designs, audit 2 days before each party | none | — | **PROMPT/DOCS ONLY** | no task, no code (the 11:00 designs list in the API covers only part of it) | — |
| — | Comments and DMs, customer experience, landing pages (inside followup/qa) | — | none | — | **PROMPT/DOCS ONLY** | no task | — |

**Questions 1–18 per employee:** the full answers are in the appendices.
- **Jobs, responsibilities, skills, permissions, instructions, dependencies, authority:** Part A, one section per employee, quoting the skill files.
- **Exact schedules and trigger ids:** Part E §3.
- **Integrations and code-level automation:** Part B.
- **7-day execution logs:** Part C (day-by-day table, every failure with timestamp and cause) and Part D (turn-by-turn record of the old chat for 28 Nov 13:46–22:39 Dubai).
- **Limitations and gaps:** Part 0.2 below.

---

## Part 0.2. Gaps (fact list)

| Gap | Effect | Owner of the fix |
|---|---|---|
| All tasks run in one chat | Restarts and long turns delay everything (stories 2 h late on 27 and 28 Nov) | سلطان |
| No failure monitoring or retry | Missed runs go unnoticed (22–26 Nov stories) | سلطان (partly addressed by the protocol, Part 0.4) |
| Story engine lost; prompts point at missing paths | No new stories after 3 Dec; nightly rebuild impossible | مهرة + ذياب |
| Skills out of date with RULES.md (approvals, 0777, Hessa sending, key header) | Agents can follow old rules; RULES.md wins only if read | شمّا (coordinate) + each owner |
| 0777 data unused | No ad→chat→booking attribution, no Hessa learning yet | حصة + سلطان + حمدان |
| No Pixel/CAPI verification | Ads optimise without booking signals | حمدان + سلطان |
| No cost-per-event data | Profit per party/ad can't be computed | خليفة |
| Laptop-only steps (WhatsApp Web sends, files) | Stall when the laptop is closed | سلطان |
| Website unreachable from the cloud network | Dhiab can't test the live site | ذياب |
| CI E2E red since 21 Nov | No automated customer-journey guard | ذياب |
| Security items in Part 0 #10 | Token exposure risk | ذياب + سلطان |

## Part 0.3. Hosting, scheduler, memory, communication, recovery (short)
The full detail is in Part E.
- **Hosting:** Anthropic cloud sessions (chats), Render (API + Postgres), the office laptop (bridge session), and artifact pages (office page and its DB).
- **Scheduler:** claude.ai scheduled tasks, plus the API's internal 5-minute sweep.
- **Memory:** git files on `stories-media` (RULES, HANDOVER, daily logs), the API database, and the office page DB. Chat memory is lost on restarts.
- **Agent-to-agent communication:** text files (`raw/office/updates/<date>.md`, `sultan_inbox.md`, `sheikha_asked.md`), `/api/team/*` routes (notify, replies, requests), and since 28 Nov `/api/team/tasks`. There is no direct messaging between agents: "Sheikha asks Sultan" means a line in a file that a later task reads.
- **Escalation:** an agent writes `needs owner: yes` in the day's log, then Shamma reports it at 17:25 or 21:07 by WhatsApp.
- **Recovery:** manual.

## Part 0.4. Built after this audit, on the owner's order (28 Nov 22:50): the task protocol
This part is reported for completeness. It runs in the API, 24/7, with no chat needed.
- **Tracking:** every owner request (WhatsApp to Shamma, or the main chat) becomes a row in `ai_owner_tasks` with one responsible employee and a due time. Shamma's WhatsApp reply shows «مهمة رقم N · المسؤول: X».
- **Reporting:** employees report through `POST /api/team/tasks/:id`. Done, blocked or failed sends a short WhatsApp from Shamma automatically. Overdue tasks (past due, or 24 h without an update) get one WhatsApp a day.
- **Tested live (28 Nov 22:50 Dubai):**
  - **Done path:** task 1 was created and set to done. The API accepted both calls, and a later call reported nothing pending, so the ✅ message was marked as sent.
  - **Overdue path:** task 2 was forced overdue and then cancelled about 10 minutes later. Whether the 5-minute sweep sent its ⏳ message in that window is **not verified**.
  - **Errors:** Render logs show no send errors.
  - **Still needed:** the owner confirms which test messages arrived, and the overdue path is retested after 09:00.
- **Open owner tasks now tracked:** #3 this audit (سلطان), #4 the Ops/Virtual Office/WhatsApp-data audit (شمّا coordinating), and #5 moving all tasks to the main chat (سلطان, **blocked**, reason in Part 0 #7).

---
Appendices follow: **E** infrastructure and scheduler, **C** 7-day evidence, **D** old-chat run record (28 Nov), **B** API code audit, **A** skills and job descriptions.


---

# Appendix E

## Infrastructure, scheduler and execution model (verified 28 Nov 2026, 22:45 Dubai)

Everything in this section was read directly from the scheduler API (`list_triggers`, `get_trigger`), the session API (`get_session`, `list_sessions`, `list_events`), the environment API (`get_environment`), Render logs, and live HTTP checks made from the main chat.

### 1. Where the "AI employees" actually run
There are **no separate, always-on AI employee processes**. Each "employee" is a **role prompt** (a skill file plus a scheduled-task prompt). Claude plays that role inside a Claude Code cloud session **only when a turn runs**. A turn runs when:
- (a) a scheduled task fires,
- (b) a person types in a chat, or
- (c) another session sends a message.

Between turns, nothing runs.

| Runtime | What it is | Always on? | Evidence |
|---|---|---|---|
| Old main chat `session_01RpnLCvGnFFjpdTAksJQmm8` («ايفنتانا») | Claude Code cloud session on Anthropic's cloud, environment `Default` (env_01WoyZ6nevF3KtBLr6Dubanf). **All 20 recurring Eventana scheduled tasks fire into this one chat.** | No. It wakes when a task fires. The status at the time of the audit was IDLE, and the worker connection showed "disconnected" between turns. | `get_session`, `list_triggers` |
| New main chat `session_01VSJY6NhHxGUyYKmApRBSGX` | Cloud session. Since the owner approved computer access on 28 Nov, it is locked to her trusted devices. | No. It only works while the owner is in it. | — |
| Laptop session «Eventana App» `session_01VSJY6RJqRUragEtowSw3eh` («سلطان») | Claude Code running ON the office laptop (Windows), reached through the "bridge". | No. It works only while the laptop is on, the Claude app is open, and a message or command arrives. | `list_sessions`: environment_kind=bridge |
| Eventana API `srv-d9uesf0n74is73dkdef0` (Render) | Node/Fastify server with Postgres. **This is the only component that runs 24/7.** | Yes, as long as the Render service is up. | Render logs, live `/api/team/status` 200 |
| WhatsApp assistants «شيخة» / «شمّا» on WhatsApp | Code inside the API, reacting to WhatsApp webhooks (see section B). | Yes, as part of the API, when a WhatsApp message arrives. | Render logs, section B |
| Virtual office page | Artifact `7973b208-…` with a small DB (`team/today`, `staff/status`, `meetings/today`, `inbox`). | Static page plus a DB. It only changes when a task writes to it. | HANDOVER §3 |

**Consequence:** the claim that an agent "works 24/7" is true only for code inside the API (the WhatsApp replies, the in-API daily briefs and reminders). Every other agent runs only at its scheduled minute, inside the old chat, for the length of one turn. If that turn fails or is skipped, nothing retries it automatically.

### 2. The scheduler (claude.ai "scheduled tasks")
- **Mechanism:** each task stores a cron (Asia/Dubai) and a prompt. When it fires, the prompt is delivered as a new turn into the bound chat (`persistent_session_id`), or into a brand-new session (`create_new_session_on_fire`).
- **What `last_run: SUCCEEDED` means:** for tasks bound to a chat, `last_run.status = SUCCEEDED` only proves that **the wake-up was delivered**. `finished_at` is 15–30 ms after `fired_at`. It does **not** prove that the work inside the turn succeeded. To know the outcome you have to read the chat's turn results (section D).
- **Delivery delay:** a task's message is queued while another turn is running in the same chat. With 20 tasks plus the owner's own conversation in one chat, tasks can be delayed. For example, the 28 Nov stories were posted about 2 hours late (`raw/office/updates/2026-11-28.md`).
- **The main chat cannot receive scheduled tasks.** A test task bound to the new main chat (`trig_01NQYTWgXmhjSSYu26Ba7rWL`, 18:38Z, 28 Nov) returned **`ROUTINE_RUN_STATUS_FAILED`, `ACCESS_DENIED`**. A chat locked to trusted devices refuses scheduled wake-ups.
- **New-session tasks get no connectors.** New-session tasks created from either chat are stored with **no connectors** (Windsor, Render, Canva and so on). This was tested twice: from the main chat, where `create_trigger` warned "stores no MCP connectors" and passing `connectors` returned "not available for this organization"; and from the old chat, with test task `trig_01WBFTvhf1XpFxjJ3DHZqLhc`, same result. Any task that needs Instagram/Meta (Windsor), Render or QuickBooks therefore cannot run as a new-session task created by a chat. The one exception on the account, «تذكير المهام والمناسبات», carries connectors, but it is unrelated to Eventana and was created another way.

### 3. Every Eventana scheduled task (as stored; all bound to the old chat)
| Task (id) | Cron, Dubai | Agent | Needs connector | Needs office key | Last fired (UTC) |
|---|---|---|---|---|---|
| Stories post (trig_01U438wKNivBKcS9NQNRT1GX) | 10:00 daily, Nov–Dec (prompt says stop after 3 Dec) | مهرة | Windsor (instagram) | yes (notify) | 28 Nov 06:08 |
| Nightly stories analysis + build (trig_01PJBsWxbGeUkGaHtYYdGFPL) | 22:37 daily | مهرة | Windsor | no | 28 Nov 18:37 |
| Daily reel (trig_01Mrk9TjsqqH9XvmATtgs5xM) | 13:23 daily | كفو + سعيد | Windsor | yes | 28 Nov 09:23 |
| Hamdan daily ads (trig_01Epoj3D93tq19tX5aL4XPjj) | 11:17 daily | حمدان | Windsor (facebook) | no | 28 Nov 07:17 |
| Hamdan weekly report (trig_01JqWVyfA6Btmh1hk6ia4MkE) | Thu 12:43 | حمدان | Windsor | no | never (created 27 Nov; first run 3 Dec) |
| Hamdan monthly plan (trig_01QfBKiPQJjFpFYyU7iCJn3x) | 1st 10:22 | حمدان | Windsor | no | never (first run 1 Dec) |
| December budget, one-shot (trig_01QqEymKyb9K7prs2XtGxoLP) | 1 Dec 09:13 | حمدان | Windsor | no | not yet |
| Hessa follow-up (trig_014b2KLr2GLCMDufs1PScjAB) | 11:52 daily | حصة | Windsor | yes | 28 Nov 07:52 |
| Majid shot list (trig_011qfC8GDwU16Vu3hFydjGUG) | 12:47 daily | مايد | no | yes | 28 Nov 08:47 |
| Dhiab site check (trig_01AQzB5sP5yCHHCvx6WYUehh) | 09:23 daily | ذياب | Render | no | 28 Nov 05:24 |
| Maitha weekly ideas (trig_01Y25P2K7pL5x6UEvYzU1Scb) | Sat 13:17 | ميثا | Windsor | no | 28 Nov 09:17 |
| Khalifa weekly (trig_0119f8AXfwzjTSMZH73RRjP2) | Thu 13:13 | خليفة | Windsor | yes | never (first run 3 Dec) |
| Matar weekly (trig_01Ku6vHpxyCBnjzgTxfsBbyy) | Mon 12:27 | مطر | no | no | never (first run 30 Nov) |
| Nouf monthly (trig_01BvApyB3tEQ6jc1RUnfPLj1) | 3rd 12:37 | نوف | no | yes | never (first run 3 Dec) |
| Sultan Meta check (trig_01Ntg3NKHcRkURg1VcWj5yuU) | 10:47 daily | سلطان | no | yes | 28 Nov 06:47 |
| Sultan gap audit (trig_0175tzabs7gp4sWfMkvn5dmx) | Wed 11:37 | سلطان | partly (Windsor) | yes | never (first run 2 Dec) |
| Meta follow-up, one-shot (trig_017Xkuz8kdsY5edRbVQtDzqE) | 11 Dec 11:23 | سلطان | no | yes | not yet |
| Sheikha hourly (trig_018JLU3W8mHKj1sYf9ZWqEho) | :13, 10:00–22:00 | شيخة | no | yes | 28 Nov 18:14 |
| Secretary reminder + office sync (trig_01VuoDgi3Ht9VAFR8JGeTZww) | 17:12 daily | شمّا + شيخة | no (Artifact DB) | yes | 28 Nov 13:12 |
| Secretary 5:30 meeting (trig_01Dcb95CXbyop4EQzLAxa6Ao) | 17:25 daily | شمّا | no (Artifact DB) | yes | 28 Nov 13:26 |
| Shamma «شغل التيم اليوم» (trig_01Xfi5JZxiUM4R7iZG34cc3p) | 21:07 daily | شمّا | Windsor | yes | 28 Nov 17:08 |

There are also 2 Eventana copies bound to the new main chat, created then disabled at 09:49Z on 28 Nov: trig_013yd51J9sYFZRXPZ2qpHEHV (reel) and trig_01HgZrTvteYs5fsXeWqyYxip (stories). They would fail anyway, because of the trusted-device lock. Several old one-shot tasks are disabled (Marsha nudges, laptop check, the 19 Nov reel and its safety net).

**Agents with NO scheduled task at all:** «سعيد» (reviewer) exists only as a step inside the reel and Maitha prompts. «شيخة»'s inventory/suppliers work is in the API code and the 17:12 prompt. The Marsha design assistant / party-readiness auditor and the Comments & DMs role run only inside other prompts or the API, or not at all (see section A).

### 4. Memory and persistence
- **Durable memory = git files** on branch `stories-media` of `eventanaae/eventana`: `raw/RULES.md`, `raw/HANDOVER.md`, `raw/office/updates/<date>.md`, `raw/office/*.md`. Tasks are told to read these first and write back.
- **Chat memory is not durable.** Containers get wiped. The story-building engine and photos at `/home/user/eventana-ads/` were lost with the old container. The nightly stories task still points at that path, and on 28 Nov it reported it could not rebuild tomorrow's stories because of this (section D, 18:38Z).
- **API database** (Postgres on Render) holds bookings, WhatsApp leads and messages, `ai_team_rules` (a copy of RULES.md for the WhatsApp assistants), `ai_team_notify_log`, and now `ai_team_keys`.
- **Office page DB** (artifact DB): written by the 17:12 and 17:25 tasks.

### 5. Credentials and access (28 Nov evening)
- **Office API key:** valid in `/root/.office_sync_key` inside the old chat's container and inside the main chat's container. Both copies are lost if those containers are replaced.
- **Network secret «Eventana office key»** (host eventana-api.onrender.com, header x-report-key): saved by the owner on 28 Nov. Its value did not match any accepted key, so it caused 401s on every team call from 22:15 to about 22:35 Dubai. Fixed by PR #129 (`x-office-key` header) and PR #130 (the API learned the secret's SHA-256). Verified: `x-report-key: x` through the proxy returns 200.
- **Network secret «360dialog API key»:** works. `GET /v1/configs/webhook` returns 200, and the webhook token matches the code.
- **Connectors on the account:** Windsor.ai, Render, GitHub, Canva, Artlist, Resend, Supabase, Supermetrics, TikTok, QuickBooks, Squarespace, Figma, vidIQ, Claude Docs. They are available inside the chats, **not** inside new-session tasks.

### 6. 0777 / 360dialog: verified facts
- The webhook is configured and points to `/api/webhooks/360dialog/<token>`, and the token's SHA matches the code.
- Render logs, 28 Nov 18:10–18:11Z: customer messages recorded («0777 inbound recorded»), plus «synced 1482 echo/history messages».
- The owner's own test message at 18:17Z was recorded.
- The route is **listen-only**: nothing replies on 0777 automatically. Sending from 0777 still goes through the laptop (WhatsApp Web, by «سلطان»).
- **Security gap:** Render request logs print the full webhook URL, including the secret token.

### 7. Monitoring, error recovery and escalation (what exists)
- **No automatic monitoring or alerting** of scheduled-task failures. Nobody is notified when a task fails.
- **No automatic retry** of a failed task.
- **Recovery is manual:** failures surface when a later task or the owner notices them. For example, the 22:13 Sheikha run reported 401s in its own turn result, and the main chat fixed them after the owner's conversation.
- **Escalation path in prompts:** an agent writes `needs owner: yes` in the day's log, then the 17:25 secretary task reads it and WhatsApps the owner. This depends on the 17:25 task running.
- **CI:** «Customer E2E» has been red on every PR since 21 Nov (the live-site theme step). «Type-check + API unit tests» is the real gate and is green.
- **Cost:** the old chat's cumulative model usage reported in its turn metadata is about **US$1,781** (cumulative over its whole life since 22 Oct). That is a running cost of the single-chat design, where every task reloads a very large context.


---

# Appendix C

# C. Evidence audit: Eventana AI Virtual Office, 21–28 Nov 2026 (Dubai, UTC+4)

Read-only audit of branch `stories-media` at /home/user/eventana. All times are Dubai unless marked Z (UTC).

## 0. Sources and how to read them

| Ref | Source | Coverage |
|---|---|---|
| **U26/U27/U28/U29** | `raw/office/updates/2026-11-2X.md` | Only 26, 27, 28 (and a 29 task list) exist. **21–25 Nov: no daily log file.** |
| **A:line** | `raw/archive/main_chat_2026-11.md` (old main chat `session_01RpnLCv…`) | 21 Nov 08:52Z to **28 Nov 09:43Z (13:43 Dubai)**. Timestamps are **UTC**. Check: at A:49 (11:38Z) it says stories went up "at 12:45" that day, which only works if 11:38 is UTC. Tool outputs and images were stripped. |
| **G:sha** | git commits on `origin/stories-media`. The local clone is **shallow** (starts at 62565df7, 27 Nov 12:55). Commits before that were read via the GitHub API (read-only). | 21–28 Nov |
| **GM:sha** | git commits on `origin/main` (PRs) | 26–28 Nov |
| **SL** | `raw/office/story_lessons.md` | 27 and 28 Nov analyses |
| **T** | `raw/office/TASKS_FOR_MAIN_CHAT.md` | Scheduled-task list (ids, times) as of 28 Nov 22:20 |
| other | `hessa_playbook.md`, `hessa_sent.md`, `sheikha_asked.md`, `sultan_inbox.md`, `ads/baseline.md`, `content/week-2026-11-29.md`, `public/s/`, `public/reels/` | as noted |

**`raw/office/stories_posted.log` does not exist** in the checkout and has no git history, even though U27:2 and U28:12 cite it ("ids in raw/office/stories_posted.log"). No story media ids could be checked.

**`public/s/<date>/` is not posting evidence.** Every day from 17 Nov to 3 Dec has the same 10-story set (01–10.jpg plus 2–3 mp4). The sets were pre-rendered and uploaded ahead of time: A:321 says "ستوريات لين 3 ديسمبر مرفوعة على الموقع" on 22 Nov. A folder only shows the media existed.

**Scheduled task vs manual.** An "Archive event" here is a turn with no owner message before it, at the task's fixed minute (for example 09:23Z = 13:23 reel, 18:37–18:42Z = 22:37 nightly stories, 06:09Z = 10:09 story post). Owner-driven work is a CLAUDE turn that answers an OWNER message.

## 1. Which jobs existed when (from the archive)

| Job (Dubai) | Created / first possible run | Evidence |
|---|---|---|
| Stories post 10:00 + nightly analysis 22:37 (Mahra) | Existed before 21 Nov; owner re-confirmed them 21 Nov | A:159–165, T:18–19 |
| Daily reel 13:23 review, post 20:00 (Kafu) | Set up 21 Nov 11:48Z, "أول دورة بكرة" (first run 22 Nov) | A:113–116, A:156 |
| Secretary 17:12 sync/reminder + 17:25 meeting (Shamma) | Set up 26 Nov ~16:01Z, "أول موعد بكرة" (first run 27 Nov) | A:1790, A:2271, A:2293 |
| Hamdan daily ads 11:17 | Created 27 Nov ~11:51Z, "أول مراجعة له: بكرة" (28 Nov) | A:3818–3838, A:3865 |
| Sultan Meta-verification check 10:47 | Created 27 Nov 12:04Z | A:4003 |
| Dhiab 09:23, Hessa 11:52, Majid 12:47, Maitha Sat 13:17, Matar Mon 12:27, Khalifa Thu 13:13, Nouf 3rd 12:37 | Created 27 Nov 12:21Z after the owner's «موافقه» | A:4095–4110 |
| Shamma 21:07 nightly WhatsApp report | Created 28 Nov (G:7ee618c9 "…nightly team report", 16:21Z) | U28:107 |
| Sheikha hourly 10:13–22:13 | In T:35. No creation time was found in the evidence. | T:35 |

Consequence: on days before a job existed, its cell reads "n/a (not scheduled yet)", not ❌. **Khalifa (Thu 13:13), Matar (Mon 12:27) and Nouf (3rd) had no scheduled run between creation and 28 Nov.** The previous Thursday (26 Nov) and Monday (23 Nov) both came before 27 Nov.

## 2. Day-by-day table

Legend: ✅ done (evidence) · ❌ failed/missed (evidence) · ⚠️ late/partial · — no evidence · n/a not scheduled yet

### Content jobs

| Date | Stories (10:00) | Nightly story analysis (22:37) | Reel (13:23 prep / 20:00 post) | Ads review (Hamdan) |
|---|---|---|---|---|
| **Sat 21** | ⚠️ 10/10 posted but at **12:45** instead of 10:00, because "نظام النشر يوقف ويطلب موافقتج على كل ستوري" (A:53–56, A:180) | ✅ 18:43Z analysis (66% completion) and 22 Nov set built (A:255–270; G:b3c684c1 "Story media: 2026-11-22", 18:42Z) | ❌ no reel. "آخر ريلين نزلوا يوم 18 نوفمبر" (A:59); the daily reel job was only set up that day (A:116). Manual reel-review message 16:48Z (A:229–243). | — |
| **Sun 22** | ❌ "ستوري اليوم ما نزل الساعة 10" (A:325). A:331 promised to post from the uploaded files, but A:366/370 (23 Nov) says the 22 Nov stories "ما انشرت" | ❌ 18:38Z worker restart, "No response requested" (A:338–345) | ❌ "ريل اليوم ما انسوى" (A:326). 09:23Z restart (A:273–280). Container wipe lost the footage (A:313–318). | — |
| **Mon 23** | ❌ "ما نزل شي على إنستغرام من أمس، لا ستوري ولا ريل" (A:366); 06:09Z restart (A:347–353) | ⚠️ ran 18:38Z, nothing to analyse: "ما نزل شي اليوم ولا أمس" (A:385) | ❌ "ريل اليوم ما سويته" (A:371) | — |
| **Tue 24** | — no post evidence. A:387 (23 Nov) "ما أقدر أضمن إنها تنزل"; A:1554 (26 Nov) "من 22 لين اليوم ما نزل شي" → ❌ | ❌ 18:38Z "No response requested" (A:406) | ❌ "ريل اليوم ما انسوى" (A:401). Uranus **ad** built manually in chat at the owner's request, 18:40–19:35Z (A:409–615; G:72fac3b3…9f80ad51). Not posted. | — |
| **Wed 25** | ❌ (A:1554 covers 22–26) | ❌ 18:38Z "No response requested" (A:650) | ❌ 09:23Z restart, "No response requested" ×2 (A:617–627) | — |
| **Thu 26** | ❌ 06:09Z "No response requested" (A:653); U26:3 "0 stories posted in the last 7 days … posting is still blocked" | ⚠️ ran 22:40 (U26:2; A:2305–2310; G:f86456c2 18:38Z): nothing to analyse | ❌ 09:24Z "No response requested" (A:656). Garden reel made **manually** with the owner 10:53–13:20Z (A:659–1240; G:a1290d0c…ca5c24cf). "جاهز بنسختين، ما نزل" (A:1553). | — |
| **Fri 27** | ⚠️ 10/10 posted, spread **10:37→12:55** (A:2539 06:38Z "Story 1 is up"; A:2554 08:55Z "10 من 10"; A:4308; SL:8; G:62565df7 08:55Z). U27:1 header "10:20 Dubai" conflicts with this; see §3. | ✅ 18:41Z, 57% completion (A:4302–4314; U27:89–92; SL:3–10; G:b5a03f35). 28 Nov set "no re-render" | ⚠️ prep ✅ 09:24Z (A:2602–2616; U27:6–15; G:2844d3f7). Post **18 min late, 20:18** "لأن النظام عاد تشغيله الساعة ٨" (A:4267–4270; U27:82; G:8c3d4a4a); media id 18163056244457568 | n/a (Hamdan created that day; A:3818 "ما كان عنده جدول") |
| **Sat 28** | ⚠️ 10/10 posted **~2 h late, done 12:58** (A:4341, 4362, 4374, 4380 08:58Z; A:4386 "الساعة ١٢ الظهر مب ١٠، لأن النظام انعاد تشغيله أكثر من مرة"; U28:11–14; G:6d1b7508 08:58Z) | ✅ 22:40, 62% completion (U28:124–126; SL:12–18; G:1ce71187 18:38Z). 29 Nov set "not re-rendered" | ✅ prep 09:24Z (A:4558–4569; U28:59–63; G:ad63f52b). ✅ posted 20:04, https://www.instagram.com/reel/DgSo-tMqKxH/ (U28:102–105; G:1d5719b7 16:04Z). Only the log records it; the archive had ended. | ⚠️ ran, logged "12:10" but commit at **12:59** (G:af1eb04d 08:59Z; A:4389); scheduled 11:17. Spend 1,795.77/2,000 AED, "change: none" (U28:19–23; ads/baseline.md). "Pixel … not checked yet" (baseline:9) |

### Team jobs

| Date | Hessa (11:52) | Majid (12:47) | Dhiab (09:23) | Sultan (Meta 10:47 / laptop) | Sheikha | Secretary 17:12 / 17:25 | Shamma 21:07 | Maitha | Khalifa | Matar | Nouf |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 21–25 | n/a | n/a | n/a | n/a | — | n/a | n/a | n/a | n/a | n/a | n/a |
| **Thu 26** | n/a | n/a | n/a (A:1784: Dhiab "بيشيك خطوة الثيم" was a promise, not a run) | ✅ WhatsApp link checks 23:35 and 23:55, PR #103 (U26:8–20; GM:f5cc3b12; G:61ae3e35, ac30c964). Work done in chat, not by a schedule | — | n/a (set up that day; the 17:12/17:25Z turns that day were office-design chat, A:1898–1953) | n/a | n/a | n/a | n/a | n/a |
| **Fri 27** | n/a (first run 28th) | n/a | n/a | — Meta check was created 12:04Z, after that day's 10:47 slot. Laptop: Azure blocked waiting on Marsha (U27:79, 86; A:4137–4285) | ✅ inventory, Marsha chat, 350 tasks closed, suppliers (U27:22–41, 62–66, 77–87; GM:03d1b6d2…7c856ab8). **Owner-driven in chat** (A:3136, 3263, 4197) | ✅ 17:12 sync 13:15Z (A:4169–4176; U27:62–69; G:e57cae25) · ✅ 17:25 meeting 13:27Z (A:4178–4188; U27:71–75; G:cfef7ecf) | n/a | n/a (Sat job) | n/a | n/a | n/a |
| **Sat 28** | ⚠️ ran ("Now Hessa's follow-up check" 08:59Z, A:4383; U28:25–30; G:ef36046c). Output: 7 open enquiries, 0 drafts, comments "not checked", unpaid checkouts "no number". Shamma: "Hessa did nothing" (U28:108). `hessa_playbook.md` = "learning, not ready yet"; `hessa_sent.md` empty | ✅ 13:01 (A:4414–4422; U28:38–41; G:b08a56c9). Message criticised by owner as too long (A:4486). `raw/footage/2026-11-29/` exists (README only) | ⚠️ ran 09:25 (A:4316–4326; U28:3–9; G:3795e201) but website "not checked" (network blocks eventanauae.com) and Render logs "not read"; CI E2E ❌ red | ✅ Meta 10:48 "Not verified" (A:4341; U28:16–17). Laptop orders: Azure ✅, cloud library ✅ (430 files), 0777 read ⚠️ partial, Hessa 3-month read ❌ blocked, 3007 read ❌ blocked, Khawla msg held (sultan_inbox.md:12–28) | ⚠️ ran with errors: gave Marsha "vague answers" on 0777 (U28:43–46); went silent after hitting the 40/day cap (A:4575); asks logged 14:14/15:11/16:14/21:15 (sheikha_asked.md) | ✅ 17:13 sync (U28:81–88; G:98a2b997 13:13Z) · ✅ 17:30 meeting (U28:90–93; G:31a90ee7 13:27Z) | ✅ 21:08 sent on WhatsApp (U28:107–109; G:ec573666 17:09Z) | ✅ Sat 13:18, 7 ideas (A:4517–4535; U28:52–54; content/week-2026-11-29.md; G:f6e98cf1 09:18Z). Gap: "didn't do the outside trend research" (A:4530) | n/a | n/a | n/a |

## 3. Failures, delays, missed schedules (with the cause each source gives)

| When (Dubai) | Job | What happened | Stated cause | Ref |
|---|---|---|---|---|
| 18 Nov | Stories | Only 1 story posted | — | A:55 |
| 20 Nov | Stories | 0 posted | Posting waited for owner approval | A:54–56 |
| 21 Nov | Stories | Posted 12:45, not 10:00 | "نظام النشر يوقف ويطلب موافقتج على كل ستوري"; Instagram posting asks for permission even in Auto mode | A:53–56, A:180, A:219 |
| 18–21 Nov | Reels | None posted after 18 Nov | Owner rule: post only approved reels; none approved | A:59–61 |
| 22 Nov 13:23 & 20:47 | Reel task / 20:47 event | Worker restarted, "No response requested" | Worker restart | A:273–289 |
| 22 Nov | Stories, reel | Story not posted at 10, reel not made | Container restart wiped the ads folder, footage, story system and rules file | A:313–326 |
| 22 Nov 22:38 | Nightly stories | Restart, no output | Worker restart | A:338–345 |
| 23 Nov 10:09 | Stories | Restart, nothing posted | "الجهاز … يعيد تشغيل نفسه أول ما أبدأ النشر … ثلاث مرات" | A:347–370 |
| 23 Nov 13:23 | Reel | Not made | Footage lost | A:371 |
| 24 Nov 13:23 | Reel | Not made | Footage lost and restarts | A:401 |
| 24–25 Nov 20:47, 22:38 | Scheduled turns | "No response requested" | — (none stated) | A:403–407, A:647–651 |
| 25 Nov 13:23 | Reel task | Restart, then "No response requested" ×2 | Worker restart | A:617–627 |
| 26 Nov 10:09 / 13:24 | Story / reel tasks | "No response requested" | — | A:653–656 |
| 22–26 Nov | Stories | No story posted for 5 days | "أداة النشر القديمة تعلّق الجلسة"; "the worker restarts on Windsor posting" | A:1554–1561, A:1615; U26:5 "Instagram posting connection keeps dropping; the media host is not reachable" |
| 26 Nov 22:40 | Story re-render | Not possible | Stories working folder and approved.md lost in a container reset | U26:4 |
| 21 Nov → 28 Nov | CI "Customer E2E" | Red every day | Live-site test stops at the theme step after the Golden package | A:1780–1781, A:4255, U28:7, U28:115 |
| 27 Nov 10:37–12:55 | Stories | Spread over ~2 h 20 min (27 Nov 06:13–08:52Z: 4 worker restarts) | Worker restarts; analysis says the spread "breaks the chain" | A:2535–2554, A:4308, SL:8 |
| 27 Nov 20:18 | Reel | 18 min late | "the session restarted at 20:00" | U27:82, A:4260–4270 |
| 27 Nov 22:41 | Story re-render | 28 Nov set not adjusted | "برنامج تصميم الستوري والصور انمسحوا" | A:4312, SL:10 |
| 27 Nov | Sheikha | Hit the 10-msg/day cap to Marsha; told Marsha "ignore that one"; used Arabic «تم» with Marsha; didn't report Marsha's "Remind me tomorrow" to the team | Message cap; Sheikha prompt gaps | A:4132–4137, A:4203–4208, A:4227–4242, A:4281–4285 |
| 27 Nov | Sultan (laptop) | Azure stalled all day | Waiting for Marsha's Microsoft sign-in; she postponed | U27:79, 86; A:4163, 4194 |
| 28 Nov 09:25 | Dhiab | Website and Render logs not checked | "network now blocks eventanauae.com"; "Render tool needs the workspace picked again after the restart" | A:4317–4326, U28:4–6 |
| 28 Nov 10:00→12:58 | Stories | ~2 h late (restarts at 06:47Z, 07:05Z, 07:17Z, 07:52Z, 08:46Z) | "النظام انعاد تشغيله أكثر من مرة الصبح" | A:4331–4386, U28:14 |
| 28 Nov 11:17→~12:59 | Hamdan | Late by ~1 h 40 min per commit time (log header says 12:10) | Same morning restarts (implied by queue order at A:4380–4383; not stated for Hamdan) | G:af1eb04d, U28:19 |
| 28 Nov 11:52→~12:59 | Hessa | Late; no drafts, no comments check, no checkout number | "office data has no names or messages"; "no comments feed through Windsor" | A:4383, U28:25–30 |
| 28 Nov ~13:00 | Sheikha | Silent to Marsha | Hit the 40/day cap on 0777 ("هذا مب واضح ١٠٠٪") | A:4575 |
| 28 Nov 13:00 | Sheikha | Vague answers to Marsha about a 0777 chat | Can't see 0777 chats; prompt let her guess | U28:43–46, A:4437–4449 |
| 28 Nov | Main chat → laptop | Orders to Sultan's laptop session refused | "النظام يمنع أي رسالة من هالمحادثة لمحادثة اللابتوب" | A:4513, A:4556, A:4616 |
| 28 Nov evening | Sultan reads | 0777 chat read only partly; Hessa 3-month read and 3007 read blocked | WhatsApp Web tab in background, then logged out after the API move | U28:95–99, sultan_inbox.md:17, 27–28 |
| 28 Nov 22:15–22:34 | All team-API calls | 401 on every team call from the cloud | Network secret didn't match the key, proxy rewrote x-report-key | U28:120–123, U28:128–130; GM:dc13fa3a, afd858a0 |
| 28 Nov 22:40 | Task move | No old task disabled; tasks still fire into the old chat | Fresh-session tasks get no connectors (`mcp_connections: []`); main chat can't receive scheduled runs | T:44–49, U28:132, U28:135–136 |

**Contradictions found in the logs (not resolved by any other evidence):**
- U27:1 says stories were posted "10:20 Dubai". The archive and commit place completion at 08:55Z (12:55 Dubai), with story 1 at 06:38Z (10:38). SL:8 also says "spread 06:37 → 08:55" (UTC values with no zone).
- SL:15 says 28 Nov was "06:47→06:58 Dubai, ~2 h late". But A:4374 shows story 1 had not been posted by 07:52Z, and completion was 08:58Z (12:58). 06:47 Dubai cannot be "2 h late". The real window was most likely 08:47–08:58Z (12:47–12:58 Dubai); this is not verified.
- U28:12 is headed "12:05 Dubai", but the commit is 08:58Z (12:58). U28:19/25 are headed 12:10/12:15, with commits at 12:59.
- U28:114 says "new main chat · ~10:00 Dubai … PR #116 merged". GM:1968b6aa shows the merge at 13:51 Dubai, and the log commit is G:4e4d78b4 at 22:09 Dubai.

## 4. Scheduled task vs manual-in-chat (where the archive makes it clear)

**Ran as a scheduled task (fixed minute, no owner prompt before it):**
- Nightly stories at 18:37–18:42Z on 21, 26, 27 and 28 Nov (A:245–271, A:2304–2310, A:4302; U28:124). On 22–25 Nov the same slot only produced restarts or "No response requested".
- Story posting on 27 and 28 Nov (resumed after restarts: A:2535–2554, A:4328–4386).
- Kafu reel prep 09:24Z on 27 and 28 Nov; reel post 20:18 on 27 Nov and 20:04 on 28 Nov.
- Secretary 17:12 + 17:25 on 27 Nov (A:4169, A:4178) and 28 Nov (U28:81, U28:90).
- On 28 Nov: Dhiab 05:25Z, Sultan Meta 06:48Z, Hamdan + Hessa ~08:59Z, Majid 09:01Z, Maitha 09:18Z, Shamma 21:07 (U28:107).

**Done manually in chat, after the owner asked:**
- 21 Nov: carousel images (A:4–44), reel review rules (A:69–156), story-system rules (A:159–195).
- 24 Nov: the Uranus ad v1–v3, 1,590 points spent (A:409–615).
- 26 Nov: the whole garden reel (A:659–1240), team design (A:1574–1622), the virtual office build (G:ffb39412…a79396b1), secretary meeting setup (A:1786–1874), WhatsApp inbound fix, PR #103 (A:2312–2533; U26:8–20).
- 27 Nov: Sheikha/Marsha inventory, tasks and supplier work (A:2715–3343, A:4197–4285); Hamdan's schedule (A:3815–3865); every other agent's schedule (A:4066–4110); the voice meeting and cost study (A:3573→; U27:44–55); the Mahra website-band fix (A:2651–2675; G:9927ccbc).
- 28 Nov: Sheikha's corrected answer to Marsha and the PR #116 fixes (A:4437–4449, A:4575–4579); Marsha message rules (A:4486–4499); Majid switched to theme photos (A:4505–4515); the 0777/360dialog paid route (A:4396–4407); Sultan's cloud-library order (A:4545–4556); after the archive ends, the laptop orders in sultan_inbox.md and PRs #117–#130 (GM).
- The owner pointed out on 27 Nov that agents had not been working on their own: "انت ليش تنشر مب التيم يسوي ؟" (A:2572), and "حمدان ليش ما يسوي شيء" (A:3815). Reply: "ما كان عنده جدول" (A:3818). Hessa, Khalifa and Nouf were listed as doing "ولا شي" (A:4086–4089).

## 5. Data gaps

1. **No daily office logs for 21–25 Nov.** `updates/` starts on 26 Nov, and that file has only 3 entries (22:40, 23:35, 23:55). For 21–25 Nov the only sources are the archive and the few remote commits.
2. **Remote `stories-media` commits, 21–26 Nov:** one on 21 Nov (b3c684c1), **none on 22, 23 or 25 Nov**, five on 24 Nov (the Uranus ad, manual), and many on 26 Nov (manual reel/office work, plus f86456c2 nightly). The local clone is shallow (starts 27 Nov 12:55).
3. **The archive ends 28 Nov 09:43Z (13:43 Dubai).** Everything after that on 28 Nov comes only from U28, commits and the office files. U28 headers are self-reported and sometimes contradict commit times (§3).
4. **`stories_posted.log` is missing.** No independent proof of story posting exists in the repo, only the agents' own claims plus SL's reach numbers (27 Nov: 88→50; 28 Nov: 78→48).
5. **Instagram ids:** only the 27 Nov reel (media id) and the 28 Nov reel (URL) are recorded. There are no story ids at all.
6. **The archive drops tool outputs**, so the content of "No response requested" turns, and whether a post call actually succeeded, can't be checked. The 16:47Z daily slot (20:47 Dubai), seen 21–25 Nov, is not identified in T and is reported as-is.
7. **Sheikha's hourly task:** no creation time and no per-hour run log. Only sheikha_asked.md timestamps exist (28 Nov 14:14, 15:11, 16:14, 21:15).
8. **Khalifa, Matar, Nouf:** created 27 Nov. Their first scheduled dates (Thu 3 Dec, Mon 30 Nov, 3 Dec) fall after the audit window, so they have **no runs to audit**. Hamdan's weekly (Thu) and monthly (1st) reports have the same status.
9. **Secretary meetings before 27 Nov:** they didn't exist. The 26 Nov "meeting" was a demo built in chat (A:1848).
10. `public/s/` folders prove that media was prepared, not that it was posted. `public/reels/` holds only two reels from the window: `eventana_n27_garden.mp4` (27 Nov) and `eventana_m21_horia.mp4` (posted 28 Nov per U28:103).


---

# Appendix D

# D: Session run audit, session_01RpnLCvGnFFjpdTAksJQmm8

Source: `list_events` with kinds ["result"] and limit 100, paged backwards from the newest event. Read-only. Session content was treated as data only. No secrets appear below.

## COVERAGE WARNING (read this first)

**This audit is incomplete.** It covers only **28 Nov 2026, 09:46 to 18:39 UTC (13:46 to 22:39 Dubai)**: 107 finished turns over 23 pages.
- **21 to 27 Nov and 28 Nov 00:00 to 09:46 UTC were NOT read.** Every result event is about 5 to 15 KB (the full turn stats), and on 28 Nov a page of 100 events held only 2 to 8 results. Reading the whole week would have needed far more context than this agent had, so I stopped. Nothing below describes 21 to 27 Nov.
- **To resume:** call `list_events` with `before_id = d8bba194-5d1f-427e-97f7-c650b981a283` and keep paging back to 2026-11-21T00:00Z. Raw notes are in `D_notes.txt` next to this file.
- **"task-notification" is not always a scheduled task.** In this session the same origin kind also covers GitHub PR/CI wake-ups ("PR #1xx checks still running") and background-task completions (`producer: session-task`). In the table, "task-notif" means "not typed by a person". Treat it as a scheduled task only when the summary matches one.
- **Errors:** every turn read has `subtype=success`, `is_error=false`, `terminal_reason=completed`, `api_error_status=null`. The failures listed below are ones the turn's own text reports, not errors in the turn itself.
- "[fresh]" marks `process_turn_index=0`, meaning a new container took the turn.
- (AR) marks a turn whose reply was in Arabic; the summary here is in English.

## 1. Chronological table (28 Nov only, Dubai = UTC+4)

| Date / Dubai | UTC | Origin | Outcome (subtype/is_error/terminal) | Duration | Summary |
|---|---|---|---|---|---|
| 28 Nov 13:46 | 09:46 | person | success/F/completed | 159s | (AR) Created new chat "Eventana main chat" + handover file; transcript before 21 Nov not on this machine; office key not copied |
| 28 Nov 13:47 | 09:47 | person | success/F/completed | 10s | (AR) Gives link to new main chat |
| 28 Nov 13:47 | 09:47 | person | success/F/completed | 9s | (AR) Don't archive this chat: ~20 daily tasks run from it |
| 28 Nov 13:49 | 09:49 | person | success/F/completed | 84s | (AR) FAILED to move scheduled tasks to new main chat (computer-linked chat can't run scheduled tasks); moved first 3 then reverted; all tasks back here |
| 28 Nov 13:53 | 09:53 | person | success/F/completed | 11s | (AR) System rule: computer-linked chat cannot run scheduled tasks |
| 28 Nov 13:53 | 09:53 | person | success/F/completed | 11s | (AR) Admits mistake splitting chats; offers 2 options |
| 28 Nov 13:54 | 09:54 | person | success/F/completed | 13s | (AR) Explains Sultan is a laptop chat, not a background agent; proposes inbox file |
| 28 Nov 13:55 | 09:55 | person | success/F/completed | 26s | (AR) System refused relaying orders to new chat (not trusted device); propose Sultan inbox file |
| 28 Nov 13:57 | 09:57 | person | success/F/completed | 101s | (AR) Sultan inbox file ready; cloud library done (430 files) |
| 28 Nov 13:57 | 09:57 | person | success/F/completed | 9s | (AR) Asks which "approval" owner meant |
| 28 Nov 13:58 | 09:58 | person | success/F/completed | 30s | (AR) Sheikha fix deployed (by new chat w/ owner approval); new office key added, old key still works |
| 28 Nov 13:59 | 09:59 | person | success/F/completed | 5s | (AR) Gave /loop 30m command for Sultan's laptop chat (Sultan inbox file) |
| 28 Nov 14:00 | 10:00 | person | success/F/completed | 32s | (AR) Rule: Sultan never asks owner; Sheikha relays to Marsha (every 2h), one ask at a time, none on Tuesday |
| 28 Nov 14:02 | 10:02 | person | success/F/completed | 120s | (AR) Built Shamma WhatsApp line to owner via 4077 (9am-11pm, max 10/day); owner must message first |
| 28 Nov 14:03 | 10:03 | person | success/F/completed | 33s | (AR) Every-2-min check impossible (min interval 1h); Sheikha now checks Sultan HOURLY 10:00-22:00 [=> hourly Sheikha task starts 28 Nov] |
| 28 Nov 14:03 | 10:03 | task-notif | success/F/completed | 11s | Subscribed to PR #117 (Shamma WhatsApp line), CI running |
| 28 Nov 14:05 | 10:05 | task-notif | success/F/completed | 62s | (AR) Shamma WhatsApp line live (4077); 17:30 meeting summary via WhatsApp |
| 28 Nov 14:05 | 10:05 | person | success/F/completed | 24s | (AR) Shamma sent test WhatsApp from 4077; owner's earlier msg not stored |
| 28 Nov 14:05 | 10:05 | person | success/F/completed | 10s | (AR) Owner got 2 auto-replies from old system (msg arrived 1 min before deploy) |
| 28 Nov 14:07 | 10:07 | person | success/F/completed | 63s | (AR) 4077 bot wrongly asked owner about party; fix: single pointer reply to 0777 |
| 28 Nov 14:07 | 10:07 | task-notif | success/F/completed | 9s | PR #118 open, CI running |
| 28 Nov 14:09 | 10:09 | person | success/F/completed | 59s | (AR) Shamma didn't reply instantly (queued to 17:30 meeting); fixed |
| 28 Nov 14:10 | 10:10 | task-notif | success/F/completed | 8s | E2E failure on previous commit; waiting |
| 28 Nov 14:11 | 10:11 | task-notif | success/F/completed | 33s | PR #118 merged (4077 + Shamma replies); E2E failing since 21 Nov |
| 28 Nov 14:13 | 10:13 | task-notif (bg task) | success/F/completed | 10s | (AR) Shamma instant replies + 4077 bot fix live |
| 28 Nov 14:14 | 10:14 | task-notif | success/F/completed | 36s | Sheikha hourly: Sultan flagged Azure (no subscription) -> Marsha asked; 360dialog sign-in queued |
| 28 Nov 14:21 | 10:21 | person | success/F/completed | 33s | (AR) Sultan uses separate Chrome, can't see owner's login; asks to install Claude in Chrome ext; 360dialog msg to Marsha paused |
| 28 Nov 15:14 | 11:14 | task-notif | success/F/completed | 48s | [fresh] (AR) Sheikha hourly: Sultan linked 0777 as WhatsApp Web device instead of 360dialog - WARNS ban risk + laptop dependency; recommends 360dialog |
| 28 Nov 16:14 | 12:14 | task-notif | success/F/completed | 48s | [fresh] Sheikha hourly: nothing for Marsha; Sultan finished Azure Speech (UAE North free tier); 360dialog QR ask cancelled; Azure key still needs secure form |
| 28 Nov 17:13 | 13:13 | task-notif | success/F/completed | 66s | [fresh container] Office sync (17:12 task): 5 parties at risk, 2 open crew slots, 16 missing items; 3 items for 17:30 meeting; Khawla msg blocked (Meta template rule) |
| 28 Nov 17:14 | 13:14 | task-notif | success/F/completed | 17s | Sheikha hourly: no new Sultan request, nothing sent |
| 28 Nov 17:27 | 13:27 | task-notif | success/F/completed | 96s | [fresh container] (AR) Shamma 17:25 meeting summary sent WhatsApp; 2 owner questions (Adel 100% discount, message to sister Khawla); reel tonight 20:00 |
| 28 Nov 18:14 | 14:14 | task-notif | success/F/completed | 59s | [fresh container] Sheikha hourly: Sultan read 0777 chat +971..4880 (read-only), passed to Marsha; package/date not visible (tab not in front) |
| 28 Nov 18:57 | 14:57 | person | success/F/completed | 120s | (AR) [fresh container] Admits: Khawla message never sent (Shamma can't message new number); Adel booking stalled 5 times because Sheikha treated any discount as needing owner approval; new rule full authority |
| 28 Nov 18:59 | 14:59 | person | success/F/completed | 83s | (AR) Sheikha kept saying "will check with team" - only saw 1 week of data; now sees packages/prices/bookings |
| 28 Nov 18:59 | 14:59 | task-notif | success/F/completed | 12s | E2E failure on old PR #119 head; waiting |
| 28 Nov 19:02 | 15:02 | person | success/F/completed | 148s | (AR) Sheikha can now create bookings in Ops herself; removed Adel booking from Sultan queue |
| 28 Nov 19:02 | 15:02 | task-notif | success/F/completed | 9s | E2E failure on older PR #119 commit; waiting |
| 28 Nov 19:04 | 15:04 | task-notif | success/F/completed | 38s | PR #119 merged, API redeploying; E2E fails at live theme step (since 21 Nov) |
| 28 Nov 19:06 | 15:06 | task-notif (bg task) | success/F/completed | 27s | (AR) Sheikha booking ability live; asked Marsha to write "go Adil"; Khawla message still not sent (in Sultan queue) |
| 28 Nov 19:13 | 15:13 | task-notif | success/F/completed | 16s | [fresh container] Sultan did NOT send message to owner's sister Khawla - waiting owner's explicit "send" |
| 28 Nov 19:15 | 15:15 | person | success/F/completed | 45s | (AR) 2140 is receipt number not price; total should be AED 0 (100% discount); fixing message |
| 28 Nov 19:15 | 15:15 | task-notif | success/F/completed | 4s | PR #120 open, checks running |
| 28 Nov 19:16 | 15:16 | person | success/F/completed | 6s | (AR) Invoice had no delivery fee for Swaihan; asks free or charged |
| 28 Nov 19:17 | 15:17 | person | success/F/completed | 7s | (AR) No email/WhatsApp sent to Adel; needs owner approval + delivery decision |
| 28 Nov 19:17 | 15:17 | task-notif | success/F/completed | 17s | PR #120 merged (receipt text); customer E2E still failing since 21 Nov; waiting owner on Adel delivery + channel |
| 28 Nov 19:23 | 15:23 | person | success/F/completed | 240s | (AR) Adel booking confirmation NOT sent yet; fixed system so Sheikha completes bookings; deploying |
| 28 Nov 19:23 | 15:23 | task-notif | success/F/completed | 8s | Notice for already-merged PR #121; waiting on Adel confirmation step [context compacted around here: messages 1736 -> 60] |
| 28 Nov 19:33 | 15:33 | person | success/F/completed | 161s | (AR) Adel booking EV-2026-0324 created, email+WhatsApp sent; Sheikha invoice fix pending; PERMISSION DENIAL: Bash git commit/force-push |
| 28 Nov 19:33 | 15:33 | task-notif | success/F/completed | 12s | PR #122 checks still running |
| 28 Nov 19:34 | 15:34 | person | success/F/completed | 26s | (AR) Sheikha bookings require two-part name |
| 28 Nov 19:36 | 15:36 | task-notif | success/F/completed | 26s | (AR) Fix deployed: Sheikha bookings need full name, itemised invoice, missing items list |
| 28 Nov 20:05 | 16:05 | task-notif | success/F/completed | 264s | [fresh container] Kafu posted Mermaid reel 20:04 Dubai (reel/DgSo-tMqKxH); posting call timed out, verified no duplicate; owner not notified |
| 28 Nov 20:14 | 16:14 | task-notif | success/F/completed | 15s | [fresh container] Sheikha hourly: no new NEED MARSHA line, nothing sent |
| 28 Nov 20:16 | 16:16 | person | success/F/completed | 3s | (AR) Sultan file has no NEED MARSHA; Sheikha sent nothing |
| 28 Nov 20:16 | 16:16 | person | success/F/completed | 3s | (AR) Relays: Kafu posted Mermaid reel 20:04 (owner not told since no error) |
| 28 Nov 20:18 | 16:18 | person | success/F/completed | 48s | (AR) Shamma WhatsApp'd owner: Mermaid reel posted with link, Adel booking done; Shamma to report every event |
| 28 Nov 20:20 | 16:20 | person | success/F/completed | 47s | (AR) Explains team looks idle (work logged internally, waits on approvals); PERMISSION DENIAL: create_trigger "Shamma team work 21:07" blocked pending owner approval |
| 28 Nov 20:21 | 16:21 | person | success/F/completed | 49s | (AR) Team-work report 21:07 nightly set up; Hessa to reply to customers herself from tomorrow |
| 28 Nov 20:21 | 16:21 | person | success/F/completed | 28s | (AR) Hessa rules: ask Marsha when unsure; reply only from 0777 via Sultan; never 4077 |
| 28 Nov 20:23 | 16:23 | person | success/F/completed | 39s | (AR) Hessa must learn first: Sultan reads 3 months of 0777 chats on laptop -> learning file |
| 28 Nov 20:24 | 16:24 | person | success/F/completed | 5s | (AR) First "team work today" report at 21:07 tonight on WhatsApp |
| 28 Nov 20:28 | 16:28 | person | success/F/completed | 105s | Wrote nightly brief, waiting on checks |
| 28 Nov 20:28 | 16:28 | task-notif | success/F/completed | 7s | PR #123 checks still running |
| 28 Nov 20:30 | 16:30 | person | success/F/completed | 68s | (AR) Added Sheikha 11:00 designs message + 22:00 tomorrow-parties message; Tuesday off rule |
| 28 Nov 20:34 | 16:34 | task-notif | success/F/completed | 122s | (AR) Tested two new Sheikha->Marsha messages (22:00 tomorrow parties, 11:00 designs: 15 unfinished); crew duplicate-name fix |
| 28 Nov 20:34 | 16:34 | task-notif | success/F/completed | 7s | PR #124 checks still running |
| 28 Nov 20:35 | 16:35 | task-notif | success/F/completed | 22s | Merged crew-name fix (PR #124); customer E2E check failing on every PR since 21 Nov; Sheikha now sends Marsha 22:00 + 11:00 messages |
| 28 Nov 21:08 | 17:08 | person | success/F/completed | 159s | (AR) [process_turn_index 0 = fresh container] Admits Sheikha had stale info (told Marsha register 360dialog); 3007 chat given to Sultan; Sheikha now edits bookings herself |
| 28 Nov 21:10 | 17:10 | task-notif | success/F/completed | 132s | (AR) Fix deployed: Adel booking corrected (Mariam, 6-10pm, Swaihan farm); Cinderella theme missing - asked Marsha; first team work report sent 9pm |
| 28 Nov 21:12 | 17:12 | person | success/F/completed | 107s | (AR) Root cause: Sheikha/Shamma used hardcoded old info, not rules file; fix = read rules before every reply + hourly sync (PR pending) |
| 28 Nov 21:13 | 17:13 | person | success/F/completed | 65s | (AR) Sheikha set strawberry reminder 10:30 instead of 11 - fixed rule; Cinderella theme request for Adel booking |
| 28 Nov 21:13 | 17:13 | task-notif | success/F/completed | 10s | PR #126 checks still running |
| 28 Nov 21:14 | 17:14 | task-notif | success/F/completed | 33s | Sheikha hourly: laptop WhatsApp tab not in front -> 3007 summary + Hessa learning blocked; asked Marsha; rules sync 404 (route needs PR #126, still in checks) |
| 28 Nov 21:17 | 17:17 | task-notif | success/F/completed | 146s | (AR) Rules synced to Sheikha/Shamma; Cinderella theme added in Ops (hidden); strawberry reminder moved to 11:00; Marsha told; 3007 chat + Hessa learning BLOCKED (WhatsApp tab not in front) |
| 28 Nov 21:17 | 17:17 | person | success/F/completed | 9s | (AR) Sheikha found laptop blocker: WhatsApp tab not in front -> 3007 summary + Hessa learning stalled |
| 28 Nov 21:18 | 17:18 | person | success/F/completed | 5s | (AR) WhatsApp Web logged in but tab not in front; Marsha must click it |
| 28 Nov 21:18 | 17:18 | person | success/F/completed | 15s | (AR) No direct WhatsApp connector; options: laptop tab or 360dialog (49 EUR/mo) |
| 28 Nov 21:19 | 17:19 | person | success/F/completed | 12s | (AR) Explains coexistence: phone keeps working, 6-month history |
| 28 Nov 21:20 | 17:20 | person | success/F/completed | 12s | (AR) Signup/payment from phone; linking needs laptop QR |
| 28 Nov 21:36 | 17:36 | person | success/F/completed | 9s | (AR) 360dialog account ready, no number yet; next onboarding steps |
| 28 Nov 21:37 | 17:37 | person | success/F/completed | 3s | (AR) Choose "Yes, Business app" in 360dialog |
| 28 Nov 21:37 | 17:37 | person | success/F/completed | 8s | (AR) STOP warning: screen asked to delete WhatsApp account (Personal app chosen by mistake); go Back |
| 28 Nov 21:38 | 17:38 | person | success/F/completed | 8s | (AR) Guides 360dialog Coexistence choice |
| 28 Nov 21:39 | 17:39 | person | success/F/completed | 6s | (AR) Guides Embedded Signup steps |
| 28 Nov 21:40 | 17:40 | person | success/F/completed | 33s | (AR) Can't click laptop from here; ordered Sultan to continue 360dialog/Meta steps |
| 28 Nov 21:41 | 17:41 | person | success/F/completed | 14s | (AR) Guides last step: scan QR from 0777 phone, share chat history |
| 28 Nov 21:46 | 17:46 | person | success/F/completed | 33s | (AR) 0777 linked via Coexistence w/ 6-month history; wrote rule; asks screenshot of 360dialog channels |
| 28 Nov 21:51 | 17:51 | person | success/F/completed | 244s | (AR) Secure credential form did not work (PERMISSION DENIAL: request_credential for waba-v2.360dialog.io); told owner to add Network secret manually |
| 28 Nov 21:51 | 17:51 | person | success/F/completed | 26s | (AR) Ordered Sultan (laptop agent, polls every 30 min) to fetch 360dialog key and save it in Network secrets |
| 28 Nov 21:52 | 17:52 | task-notif | success/F/completed | 21s | Webhook update merged; waiting on Sultan to generate 360dialog key and save in Network secrets |
| 28 Nov 21:56 | 17:56 | person | success/F/completed | 191s | (AR) New session refused to do 360dialog webhook link because request came from Claude not owner; owner must confirm in that session |
| 28 Nov 22:01 | 18:01 | person | success/F/completed | 22s | (AR) 360dialog key NOT saved - Network secrets empty; new chat still refused; retry steps |
| 28 Nov 22:02 | 18:02 | person | success/F/completed | 31s | (AR) Recommends using "Eventana main chat"; this chat stays as background engine |
| 28 Nov 22:03 | 18:03 | person | success/F/completed | 23s | (AR) Can't move tasks now: computer-access chat refuses scheduled tasks; fresh-session tasks lack Eventana key; Network secrets not working |
| 28 Nov 22:04 | 18:04 | person | success/F/completed | 63s | (AR) Wrote TASKS_FOR_MAIN_CHAT.md (21 tasks) + paste-in message for main chat |
| 28 Nov 22:05 | 18:05 | person | success/F/completed | 21s | (AR) Wrote memory rule into rules + tasks file; synced to Shamma/Sheikha |
| 28 Nov 22:05 | 18:05 | person | success/F/completed | 15s | (AR) Explains system won't allow computer access + scheduled tasks in one chat; offers options 1/2 |
| 28 Nov 22:06 | 18:06 | person | success/F/completed | 25s | (AR) Wrote decision into rules; synced to Shamma/Sheikha WhatsApp |
| 28 Nov 22:06 | 18:06 | person | success/F/completed | 9s | (AR) Explains laptop work instant via main chat; background tasks cannot touch laptop |
| 28 Nov 22:07 | 18:07 | person | success/F/completed | 38s | (AR) Could not send to main chat (system refuses, device-protected); unarchived main chat; gave paste-in message |
| 28 Nov 22:08 | 18:08 | task-notif | success/F/completed | 11s | (AR) Old message from main chat arrived after unarchive (move tasks, remove old key); declined both |
| 28 Nov 22:13 | 18:13 | person | success/F/completed | 12s | (AR) Says all ready: Adel booking done, 0777 on 360dialog Ready; owner must paste message into main chat |
| 28 Nov 22:15 | 18:15 | task-notif | success/F/completed | 77s | Sheikha hourly did nothing: all team-system calls 401 after new office key in Network secrets (hash not in teamStatus.ts); 0777-360dialog link done |
| 28 Nov 22:37 | 18:37 | task-notif | success/F/completed | 83s | Team API works again with x-office-key (200); switched 4 prompts (Shamma 17:12/17:25/21:07, Sheikha hourly); rules sync OK |
| 28 Nov 22:38 | 18:38 | task-notif | success/F/completed | 48s | Nightly stories analysis: 62% retention 28 Nov (78->48); 29 Nov stories NOT rebuilt - story-making setup + photos wiped with old container |
| 28 Nov 22:39 | 18:39 | task-notif | success/F/completed | 38s | Test task created w/o connectors then deleted; cannot message main chat (device trust); wrote result to log |

## 2. Counts per day

| Day (Dubai) | Turns read | By a person (origin=human) | task-notification (scheduled + CI wakes + bg tasks) | Turns with is_error=true |
|---|---|---|---|---|
| 21 to 27 Nov | NOT READ | - | - | - |
| 28 Nov (00:00 to 13:45 Dubai) | NOT READ | - | - | - |
| 28 Nov (13:46 to 22:39 Dubai) | 107 | 68 | 39 | 0 |

How the 39 task-notification turns on 28 Nov split, judged from their text:
- About 15 are PR/CI wake-ups (PR #117 to #126: "checks still running", "merged").
- 2 are background-task completions.
- About 22 look like scheduled tasks: Sheikha hourly, the 17:12 office sync, the 17:25 Shamma meeting, the 20:00 reel, the 22:37 nightly stories, Sheikha 22:15, and others.

## 3. Explicit failures, skips and blocks reported in the turn text (28 Nov window)

- **401 on the team system (22:15 Dubai, task):** "every call to the team system is now refused (401)". This began after a new "Eventana office key" was saved in Network secrets; its hash had not been added to `apps/api/src/routes/teamStatus.ts`. The Sheikha hourly run and its rules sync did nothing. **Fixed by 22:37**: the header was changed to `x-office-key`, it returned 200, and the prompts of 4 tasks were changed (Shamma 17:12, 17:25 and 21:07, plus Sheikha hourly).
- **Story engine lost (22:38, nightly stories task):** "the story-making setup and its photos were wiped with the old container and haven't been restored". The 29 Nov stories were **not rebuilt** from the lessons learned; the old set goes out at 10:00.
- **Rules sync 404 (21:14, Sheikha hourly):** "that route only goes live with PR #126", which was still in checks.
- **Laptop WhatsApp blocked (21:14 and 21:17):** WhatsApp Web shows chat contents only when its tab is in front. This blocked the summary of the chat ending 3007 and Hessa's learning from 0777. 18:14 run: package and date "not visible from the laptop".
- **Permission denials:**
  - 20:20: `create_trigger` for the "Shamma team work 21:07" task was blocked until the owner approved; it was set up at 20:21.
  - 19:33: a Bash git commit with `push -f` was denied.
  - 21:51: `request_credential` (360dialog key) was denied: "the secure form didn't work".
- **Cannot reach the main chat (22:07, 22:39):** "the system refuses any message from this chat to the main chat (can't vouch for the device)".
- **Network secret not saved (22:01):** the 360dialog key; "Network secrets is empty", so the new session was still refused.
- **Delegated session refused (21:56):** the new session would not repoint the 360dialog webhook because the request came from Claude, not the owner.
- **Moving tasks failed (13:49):** the tasks could not be moved to the new main chat because a computer-linked chat cannot run scheduled tasks. 3 were moved and then reverted.
- **Test task has no connectors (22:39):** a task that starts a fresh session gets no Instagram, Windsor or Canva connectors when it is created from here.
- **Owner-facing slips that were later fixed:**
  - Sheikha told Marsha to register for 360dialog using stale information.
  - Sheikha set the strawberry reminder for 10:30 instead of 11:00.
  - Adel's booking stalled after 5 requests because Sheikha treated any discount as needing approval; it was created at 19:33 as EV-2026-0324.
  - The message to the owner's sister Khawla was never sent: the Meta template rule blocked it, and Sultan then waited for an explicit "send".
  - Shamma did not reply instantly before the fix at 14:13.
- **Reel posting:** 20:05. The mermaid reel was posted at 20:04; the posting call timed out, but a check showed one post and no duplicate. It was not reported as late.
- **CI:** the customer E2E check "has failed on every PR since 21 Nov" at the live site's theme step. PRs were merged on type-check.
- **WhatsApp ban risk (15:14):** Sultan linked 0777 as a WhatsApp Web device instead of through 360dialog, and the turn flags a ban risk. Later that evening 0777 was linked through 360dialog Coexistence (21:46 to 22:15).

## 4. Scheduled-task matching by time of day (28 Nov window only)

| Expected task | Match on 28 Nov |
|---|---|
| Hourly :13 Sheikha | Created on 28 Nov about 14:03 Dubai ("hourly 10:00 to 22:00"). Runs seen at 14:14, 15:14, 16:14, 17:14, 18:14, 20:14, 21:14 and 22:15 (the 401 one). **No 19:14 run seen**; the 19:13 turn was a CI wake, so the 19:00 hour may have been missed or merged into it. |
| 17:12 office sync (Shamma) | 17:13 task: office sync and 17:30 meeting prep |
| 17:25 Shamma meeting | 17:27 task: meeting summary sent on WhatsApp |
| 21:07 Shamma team-work report | Created at 20:21 for 21:07. 21:10 task text: "first report reached you on WhatsApp at 9". No separate 21:07 result was seen; it may have been merged into the 21:08 to 21:10 turns. |
| 22:37 nightly stories | 22:38 task: 62% retention; 29 Nov stories not rebuilt (engine lost) |
| 13:23 reel | Not seen at 13:23. The reel was posted at 20:04 (a "mermaid reel tonight at 8" schedule). |
| 10:00 stories, 09:23 Dhiab, 10:47 Sultan Meta, 11:17 Hamdan, 11:52 Hessa, 12:47 Majid | Outside the window read (before 13:46 Dubai), so not verified. |
| 22:00 / 11:00 Sheikha to Marsha (new) | Set up on 28 Nov (20:30 to 20:35); no run inside the window. |


---

# Appendix B

# B. Eventana API: code audit (schedulers, AI assistants, team routes, integrations)

- Service: eventana-api (Render, srv-d9uesf0n74is73dkdef0). Fastify + Postgres.
- Code audited: `/home/user/ev-work`, branch main at `7a79fe53` (2026-11-28 22:40 +0400). Paths below are relative to `apps/api/src/`.
- Method: static reading only. No runtime logs, env values or DB contents were seen. Anything about live behaviour is marked **runtime not verified**.
- No secret values are reproduced. Where the code holds a key, only the fact that a SHA-256 is compared is stated.
- Labels: **[IMPL]** = implemented in code. **[STUB/GATED]** = stub, behind a flag that is off by default, TODO, or not wired.

---

## 0. Summary of findings

1. Every recurring job runs inside **one in-process loop**: `startReconciliation()` (`domain/reconcile.ts:464-472`), started at `index.ts:853`. It runs a sweep 15 s after boot, then every `RECONCILE_INTERVAL_MS`, which defaults to 5 min (`config.ts:202`). The code uses no cron library (`package.json` has only fastify, pg, zod, dotenv and cors). Every "daily at HH:MM" job is an hour-window check inside that 5-minute sweep plus a de-duplication query.
2. Three other `setInterval` pollers exist, each behind its own env flag: bank IMAP, corporate-reply IMAP and Wafeq (`index.ts:2441-2453`). There are also two rate-limit cleanup timers.
3. The two WhatsApp AI assistants are **Sheikha** (`domain/sheikha.ts`, English, for Marsha on the company phone 0777) and **Shamma** (`domain/owner.ts`, Gulf Arabic, for the owner on 971566069616). Both call the Anthropic Messages API through `integrations/anthropic.ts`. The model comes from `ANTHROPIC_MODEL` and defaults to `claude-opus-5` (`config.ts:441-444`). Without `ANTHROPIC_API_KEY`, Sheikha stays silent and Shamma sends a fixed fallback reply.
4. Sheikha can **execute** these actions: create a booking receipt (discount up to 100%), update a booking, mark designs done, save a map pin, update stock, set reminders and message suppliers. `ask_sultan`, `DO:` and `ADMIN:` are **queued text only** in `ai_team_requests`. Shamma has **no** executable tools. She replies and queues a team line.
5. The `/api/team/*` routes (`routes/teamStatus.ts`) all use the same `keyOk()`. It accepts two built-in office-key SHA-256s, learned proxy-key SHA-256s, the env `MARKETING_REPORT_KEY`, or the marketing-report key SHA-256. This means **the marketing-report key also unlocks every write route under /api/team/***.
6. The 360dialog webhook for the main number 0777 is **listen-only** in code: it records messages, sends nothing, and has no env var. Its path token is checked against a SHA-256 (`routes/webhooks.ts:197-224`).
7. The customer sales bot (`respondToLead`, `domain/whatsappAgent.ts:271`) is **no longer called** from any webhook. Only the admin preview (`routes/admin.ts:1333`) uses that module. The Cloud API number now gives a "notifications only, contact 0777" auto-reply instead (`routes/webhooks.ts:34-49, 179-180`).
8. No external monitoring or alerting library is present. Failures go to `console.error` or Fastify logs, to `ops_alert` rows in `notifications` (shown in the in-app bell), and to the 10:00 Daily System Audit email.

---

## 1. Schedulers and background jobs

### 1.1 Loop infrastructure

| Item | Where | Status |
|---|---|---|
| Main sweep `reconcileOnce()`: 15 s after boot, then every `RECONCILE_INTERVAL_MS` (default 300 000 ms) | `domain/reconcile.ts:464-472`, `config.ts:202`, started `index.ts:853` | [IMPL] |
| Re-entrancy guard: a tick is skipped while the previous sweep still runs (logs `[reconcile] … skipped`) | `domain/reconcile.ts:443-462` | [IMPL] |
| `deliverPendingNotifications` single-runner guard (in-process only; a comment notes multi-instance would need an advisory lock) | `domain/notify.ts:1075-1092` | [IMPL] |
| Each sub-job is wrapped in `.catch(console.error)`, so one failure does not stop the sweep | `domain/reconcile.ts:248-438` | [IMPL] |
| Timer is `unref()`'d. The HTTP server keeps the process alive | `reconcile.ts:468-471` | [IMPL] |

Time-of-day logic everywhere uses either `Date.now() + 4h` with `getUTCHours()`/`getUTCDay()` (UAE has no DST) or Postgres `now() AT TIME ZONE 'Asia/Dubai'`. Because the sweep runs every 5 min, a "daily at 11:00" job gets about 12 chances inside its hour. Whether the instance stays up around the clock (no sleep) is **runtime not verified**.

### 1.2 Jobs run by every sweep (order as in `reconcileOnce`)

| # | Job | When (Dubai) | Where | Gate / status |
|---|---|---|---|---|
| 1 | Expire stale inventory holds | every sweep | `reconcile.ts:36` | [IMPL] |
| 2 | Free promo redemptions of unpaid orders older than 2 h | every sweep | `reconcile.ts:42-49` | [IMPL] |
| 3 | Refund reserved points/credit of abandoned orders (atomic CTE) | every sweep | `reconcile.ts:55-77` | [IMPL] |
| 4 | Low-stock → auto `missing_items` row, assigned to the first active driver | every sweep | `reconcile.ts:83-108` | [IMPL] |
| 5 | Re-open "Event Completed" events with a future or TBD date | every sweep | `reconcile.ts:115-129` | [IMPL] |
| 6 | Auto-complete finished events. Pull `feedback_request` forward to now | every sweep | `reconcile.ts:134-177` | [IMPL] |
| 7 | Chase stuck payments with a provider id (older than `RECONCILE_STUCK_AFTER_MS`). Raise a `payment_unresolved` ops_alert after `RECONCILE_ALERT_AFTER_MS` | every sweep, max 100 | `reconcile.ts:179-242` | [IMPL] |
| 8 | **Deliver queued notifications**: booking lifecycle email + WhatsApp, refunds, pushes | every sweep, LIMIT 100 per query | `reconcile.ts:248-252` → `notify.ts:1083+` | [IMPL]. WhatsApp needs `WHATSAPP_CUSTOMER_NOTIFY=true` |
| 9 | Split pending pool tips | every sweep | `reconcile.ts:256` | [IMPL] |
| 10 | Scheduled marketing campaigns. Customer send window 16:00–22:30 | sweep | `reconcile.ts:260`, `marketing.ts:12-17` | [IMPL] |
| 11 | Voucher reminders (about every 6 months) | sweep | `reconcile.ts:263` | gated `VOUCHER_REMINDERS` [STUB/GATED] |
| 12 | "Code fixed" queued emails | sweep | `reconcile.ts:266-268` | [IMPL] (queue in app_secrets) |
| 13 | Win-back auto campaign / post-event / reminders | sweep | `reconcile.ts:271-284` | gated `WINBACK_AUTO`, `WINBACK_POSTEVENT`, `WINBACK_REMINDERS` (=send) [STUB/GATED] |
| 14 | Customer birthdays | sweep | `reconcile.ts:289` | [IMPL] (dormant until birthdays are collected) |
| 15 | Marketing calendar draft campaigns (never sends) | sweep | `reconcile.ts:294-296` | env `MARKETING_CALENDAR` exists [IMPL] |
| 16 | Corporate B2B: collect (Google Places, about every 6 days), first touch, follow-ups. Send window Mon–Fri 10:00–13:59 | sweep | `reconcile.ts:300-314`, `corporateOutreach.ts:455-457` | gated `CORP_COLLECT`, `CORP_AUTOSEND`, Google key [STUB/GATED] |
| 17 | Prep: release tasks whose design is done, then "Preparation At Risk" for events within 3 days | sweep | `reconcile.ts:323-329` | [IMPL] |
| 18 | Remove stale staff feedback rewards | sweep | `reconcile.ts:333-336` | [IMPL] |
| 19 | Invoice balance reminders (opt-in per invoice, once a day) | sweep | `reconcile.ts:339-342` | [IMPL] |
| 20 | Abandoned-cart reminders (every 3 days, up to 2 weeks) | sweep | `reconcile.ts:346-348` | gated `CART_REMINDERS=send` [STUB/GATED] |
| 21 | Feedback reminders (every 3 days, up to 2 weeks) | sweep | `reconcile.ts:354-356` | gated `FEEDBACK_REMINDERS=send` [STUB/GATED] |
| 22 | Daily story reminder to owner + Marsha | from 10:00, once a day | `storyReminder.ts:13-21` | [IMPL] |
| 23 | Staff birthday emails | 10:00–22:59 | `staffBirthdays.ts:52` | [IMPL] |
| 24 | Team WhatsApp: shopping-list reminder Mon/Tue 10:00–11:59; driver list Wed 10:00–11:59; day-off message 10:00–11:59 | windows | `shoppingReminder.ts:61-64, 94-96, 130-132` | uses the staff WhatsApp switch [IMPL] |
| 25 | Deliver staff WhatsApps deferred overnight (night guard 10:00–23:00) | sweep, LIMIT 50 | `integrations/push.ts:240-259` | `WHATSAPP_STAFF_NOTIFY`, or forced rows [IMPL] |
| 26 | **Sheikha: reminders, 11:00 designs brief, 22:00 tomorrow brief** | see 1.3 | `reconcile.ts:386-388` | [IMPL] |
| 27 | Google Business reviews: auto-reply to 4–5★, draft for 1–3★ (min 12 min between polls) | sweep | `reconcile.ts:394-396`, `googleReviews.ts:42, 395` | gated `GOOGLE_REVIEWS=poll` + OAuth [STUB/GATED] |
| 28 | Monthly recon report (day 1 from 10:00, per the code) + weekly report Monday 08:00–09:59 | windows | `reconReport.ts:163, 188-193` | [IMPL] |
| 29 | **Daily System Audit**: once per Dubai day at or after 10:00, claimed in app_kv, emailed + pushed, optional AI summary | not awaited | `reconcile.ts:407-409`, `dailyAudit.ts:1396-1409, 1192` | [IMPL] |
| 30 | Staff pay report on the 1st, at or after 10:00 | window | `staffPayReport.ts:545` | [IMPL] |
| 31 | Recurring expenses (van installments, app_kv markers) | sweep | `recurringExpenses.ts` | [IMPL] |
| 32 | Stripe fee sync (throttle 12 h) | sweep | `syncStripeFees.ts:14-22` | [IMPL]. No-op without Stripe |
| 33 | Zoho Books bank feed (throttle 6 h, stale alert once a day) | sweep | `syncZohoBank.ts:24, 42, 136` | no-op until Zoho is configured [STUB/GATED] |
| 34 | Back-fill missing sales for paid orders | sweep | `reconcile.ts:436-438` | [IMPL] |

Note: the comment at `reconcile.ts:316-317` says the standalone finance-report sweep is "retired". The monthly report is sent only by `sweepReconReport`. That comment still says "last day of the month". The code sends the previous month's report on the 1st, at or after 10:00 Dubai. This was a deliberate change, explained in `reconReport.ts:155-166`, and it is de-duplicated per month in `recon_reports`.

### 1.3 Sheikha's scheduled messages to Marsha (all [IMPL])

All three go to the company phone `971564500777` (`sheikha.ts:15`) from the Cloud API number.

| Job | Time window (Dubai) | De-dupe | Tuesday rule | Where |
|---|---|---|---|---|
| **Reminders** (`ai_reminders`) | 10:00–22:59. Max 5 per sweep | `UPDATE … SET sent_at` claims the row | Tue: held unless the text starts with `URGENT` | `sheikha.ts:49-74` |
| **11:00 open-designs list** (`designsBrief`): upcoming non-cancelled parties with design tasks not completed, max 15 | hour == 11 | an outbound body starting `Hi Marsha ☀️ These parties` in the last 20 h | **skipped on Tuesday** | `sheikha.ts:127-146, 170-182` |
| **22:00 tomorrow's-parties brief** (`tomorrowBrief`): time, emirate, theme, child, package/order, crew ("none yet ⚠️" if empty) | hour == 22 | an outbound body starting `Hi Marsha 🌙` in the last 20 h | On Tue it is sent only if tomorrow has parties. Otherwise also sent with "No parties tomorrow" | `sheikha.ts:82-120, 185-198` |

Sending logic for all three (`sendBrief`, `sheikha.ts:158-167`): if Marsha wrote inbound in the last 23 h, a free-form text goes out. Otherwise the code uses the `staff_notify` template, with the body flattened to one line and cut to 900 chars. A failed send is logged and is **not** recorded, so the job retries on every 5-minute sweep within the same hour. The result is up to about 12 attempts, and possibly duplicates if Meta accepted a send that then reported an error (**runtime not verified**).

A preview of both briefs is available at `GET /api/team/tomorrow` (`teamStatus.ts:199-204`).

### 1.4 Booking lifecycle (email + WhatsApp)

- `enqueueBookingLifecycle(eventId)` queues 4 templates (`domain/lifecycle.ts:18-23, 85-127`):
  - `booking_confirmation`: now.
  - `three_day_reminder`: start − 3 days.
  - `event_day`: start − 4 hours.
  - `feedback_request`: start + 1 day.
  - The function skips a template that is already queued or sent, and skips reminders whose time has passed. [IMPL]
- Delivery happens in the sweep (`notify.ts:1083+`):
  - Email goes through Resend.
  - Customer WhatsApp is sent only when `whatsappCustomerNotifyEnabled()`, i.e. Cloud API configured **and** `WHATSAPP_CUSTOMER_NOTIFY=true` (`integrations/whatsapp.ts:34-35`, `config.ts:356`). That variable defaults to OFF [STUB/GATED by default; live value **runtime not verified**].
  - The Arabic template is tried first. English is used only if Meta says the Arabic template is missing.
  - Feedback WhatsApp is sent only 10:00–20:00 Dubai (`notify.ts:1142-1145`).
  - An invalid phone is stamped as handled. Transient failures are retried on the next sweep and logged as `[notify] whatsapp send FAILED` (`notify.ts:1160-1196`).
- After auto-complete, the event's feedback is pulled forward to "now" (`reconcile.ts:148-173`).
- `reAlignPendingNotifications` moves pending reminders when a date changes (`lifecycle.ts:61-80`).

### 1.5 Other timers

| Timer | Where | Gate |
|---|---|---|
| Bank IMAP poll (bank@ inbox → pending bank_transactions). First run after 10 s, then every `BANK_IMAP_INTERVAL_MIN` (default 5 min) | `domain/bankImapPoll.ts:461-481`, wired `index.ts:2441-2443` | `BANK_IMAP_POLL=true` + `BANK_IMAP_PASS` [STUB/GATED] |
| Corporate-reply IMAP poll (hello@ replies). After 15 s, then every `CORP_REPLY_IMAP_INTERVAL_MIN` (default 10 min) | `bankImapPoll.ts:594-613`, `index.ts:2446` | `CORP_REPLY_IMAP_POLL=true` [STUB/GATED] |
| Wafeq (Wio feed) poll. After 15 s, then every `WAFEQ_POLL_HOURS`. **Code default is 1 h, but the doc comment says 3** | `domain/wafeqPoll.ts:16-35, 168-185`, `index.ts:2452-2453` | `WAFEQ_API_KEY` set. Kill switch `WAFEQ_POLL=false` [STUB/GATED] |
| Rate-limit bucket cleanup every 5 min | `routes/public.ts:237-240`, `routes/staffAuth.ts:78` | always [IMPL] |
| Stopped on SIGTERM/SIGINT (reconcile, IMAP, Wafeq) | `index.ts:2460-2468` | [IMPL] |

### 1.6 Startup one-shots (env-flag driven)

- **All one-shots in `index.ts:17-720` run only when `RUN_MIGRATIONS_ON_BOOT=true`.** The same block applies `db/schema.sql` (`migrate()`), seeds the catalogue and team, then calls about 210 `…FromEnv()` helpers. There are about 214 scripts in `db/`.
  - Each helper is a no-op unless its own env var is set.
  - Most are guarded by `claimOneShot()` app_kv markers, so they run once per value (`db/pool.ts:90-102`).
  - Housekeeping logs the **names** of any legacy one-off flags still set (`index.ts:29-33`).
- Examples relevant to this audit:
  - `EMAIL_MARSHA_TASKFIX=true`: emails Marsha (cc Sheem) about the prep-task/design-upload fix, once (`index.ts:572-574`, `db/sendTaskFixEmail.ts:64-67`). [IMPL, one-shot]
  - `RECON_SEND_NOW=<value>`: on-demand recon email, once per value (`index.ts:382-389`).
  - `FEEDBACK_SCHEDULE=HH:MM` / `FEEDBACK_RESCHEDULE=HH:MM`: queue or re-time the feedback backlog (`index.ts:411-418`).
  - `WA_TEST`, `WA_TOKEN_CHECK`, `WA_STATUS`, `WA_EDIT_*`, `WA_SEED_*`: WhatsApp template and diagnostic helpers (`index.ts:149-153, 419-424, 539-553, 685-687`).
  - `SET_TEAM_DAYOFF=true` (Tuesday day off) (`index.ts:536-538`). `SET_STAFF_PHONES=true` (`index.ts:532-535`).
  - Self-healing that always runs inside this block: clear resolved prep_issue alerts, regenerate stale occasion drafts, recover stuck campaign sends, `productionReconcile`, `purgeOrphanStaff`, `runOneTimeFixes`, `syncAllEventTeams`.
- These run **after `listen()`, regardless of `RUN_MIGRATIONS_ON_BOOT`** (`index.ts:725-2412`):
  - Multiplexed diagnostics on the reused key `SET_SHAN_LEADER` (`audit:<tag>`, `paychk:<id>`, `find:<regex>`, `prices`, `wahook`, `applepay`, …). The comment says Render caps a service at 300 env vars (`index.ts:728-732`).
  - `RUN_DAILY_AUDIT=<value>`: audit, logs only.
  - The WABA webhook subscribe runs on every boot when `WHATSAPP_WABA_ID` is set (`index.ts:741-744`).
  - `TABBY_REREGISTER_WEBHOOK=true` (`index.ts:2405-2437`).
  - A large set of read-only diagnostic and fix flags (`META_ADS_TEST`, `DIAG_*`, `FIX_*`, `MERGE_CUSTOMERS=apply`, …).
  - Warm the WhatsApp agent mode from settings (`index.ts:2397-2399`).
- Whether `RUN_MIGRATIONS_ON_BOOT` is set on Render: **runtime not verified**. If it is not set, the `ai_*` tables in `schema.sql` would never be created by deploys.

### 1.7 "Close past tasks" (not scheduled)

`POST /api/team/close-past-tasks` (`teamStatus.ts:148-160`) is a **manual route, not a scheduler**. It defaults to a dry run (`dryRun !== false`). On commit it marks every unfinished prep task of a party dated before today (Dubai) as completed, with `completed_by = 'Sheikha (AI team): past party cleanup'`. Nothing in the code calls it on a timer. [IMPL, on demand]

---

## 2. WhatsApp AI assistants

### 2.1 Shared LLM adapter (`integrations/anthropic.ts`) [IMPL]

- Raw `fetch` to `https://api.anthropic.com/v1/messages`, `anthropic-version: 2023-06-01`, with a 30 s timeout (`anthropic.ts:20-58`).
- Model: `ANTHROPIC_MODEL`, default `'claude-opus-5'`. Key: `ANTHROPIC_API_KEY` (`config.ts:441-444`). Live model value: **runtime not verified**.
- Single user message only. No tool-use API, no streaming, no retries. On non-2xx it logs `[anthropic] <status>` and returns null. On an exception it logs and returns null.
- The "tools" are **JSON actions** that the model writes in its text reply. The API parses them and runs them (see 2.2).
- Other callers of `generateText`: `domain/googleReviews.ts`, `domain/dailyAudit.ts:1192` (audit summary), `domain/bankInbox.ts`, `domain/aiStudio.ts` and `domain/whatsappAgent.ts` (admin preview only).

### 2.2 Sheikha (`domain/sheikha.ts`)

**Trigger** [IMPL]:
- WhatsApp Cloud API webhook `POST /api/webhooks/whatsapp` → `isCompanyPhone(msg.phone)` (the sender ends in `564500777`) → `sheikhaReply(msg)` (`routes/webhooks.ts:169-171`).
- This runs only for messages addressed to the configured `WHATSAPP_PHONE_NUMBER_ID`. A message to any other phone-number id returns early (listen-only) (`routes/webhooks.ts:167-168`).

**Guards** (`sheikha.ts:527-535`):
- She needs inbound text and `anthropicEnabled()`. Without the key there is **no reply at all**.
- Daily safety cap: at least 150 outbound `sent_by='agent'` messages to 0777 in the last 24 h → no reply, and it logs `[sheikha] daily cap reached`. The count includes briefs, reminders, `/api/team/notify` messages and supplier forwards.
- The **Tuesday** rule for her live replies is **prompt-only** (`sheikha.ts:538`). The code does not block replies on Tuesday.

**Prompt context** (`sheikha.ts:536-556`):
- System rules, then `teamRules()` from `ai_team_rules` (newest rules win, max 12 000 chars) (`sheikha.ts:201-205`).
- `facts()`: parties in the next 7 days, open equipment issues, missing items, Marsha's open tasks, pending reminders and low consumables (`sheikha.ts:207-234`).
- `lookups(text)`: the package and add-on catalogue with prices, bookings in the next 30 days, and customers whose phone or capitalised name appears in Marsha's message (`sheikha.ts:272-300`).
- The last 16 messages of the 0777 thread (`sheikha.ts:236-241`).
- Settings: `maxTokens: 900`, Marsha's text cut to 1500 chars.
- **Inconsistency:** the header comment says "Staff data only: no customer names, phones or addresses go into the prompt" (`sheikha.ts:8`). In fact `lookups()` sends customer first names, and for matched customers the full name, phone and email, to Anthropic (`sheikha.ts:277-298`). This was added on 28 Nov (#119).

**Output handling** (`sheikha.ts:557-603`):
- The model's reply is parsed as JSON `{reply, team, actions[]}`. At most 5 actions run.
- If parsing fails, the code pulls out only the `reply` field and never sends raw JSON (`sheikha.ts:589-596`).
- The reply goes out as free text, max 1500 chars, and is recorded with `sent_by='agent'`.
- A non-empty `team` line is inserted into `ai_team_requests` with `source='marsha'`.

**Executable actions:**

| Action | What it does | Where | Status |
|---|---|---|---|
| `create_receipt` | Requires a full customer name (≥2 parts) and a date. Matches the package and add-ons by `ILIKE`. Discount by % (0–100) or AED. Delivery fee from live zones. Free delivery if asked or if the discount is 100%. `finance.addCustomer` + `finance.createReceipt`. `paidWith` = `'Complimentary'` if fully discounted, else **`'Cash'`**. Then `finishBooking` and the map pin. The reply lists lines, fee, discount, total and missing fields | `sheikha.ts:450-524`, dispatch `:564-567` | [IMPL] |
| `finishBooking` (inside create; also `POST /api/team/receipt/finish`) | `ensureEventForReceipt` → fill a missing customer phone/email → `enqueueBookingLifecycle` → calls `deliverPendingNotifications()` at once → waits 4 s → reports the auto-assigned crew | `sheikha.ts:307-350` | [IMPL]. Caveat: if a sweep is delivering at that moment, the single-runner guard returns zeros. Sheikha then reports "email –, WhatsApp –" although the next sweep sends it (`notify.ts:1083-1086`) |
| `update_booking` | Edits receipt fields (child name, age, time, theme, address, note), the event theme (**creates a new hidden theme if none matches**), address, map pin and customer phone/email. Money lines are untouched | `sheikha.ts:363-419`, dispatch `:568-571` | [IMPL] |
| `designs_done` | `completePrepTask` for every open design task of the event, `completedBy 'Marsha'`, `actor 'sheikha'` | `sheikha.ts:149-155, 575-577` | [IMPL] |
| `set_location` | Saves the map link and, if the link carries them, coordinates (UAE bounding box) | `sheikha.ts:422-440, 578-581` | [IMPL] |
| `resolve_issue` / `missing_ordered` / `missing_received` | Exact case-insensitive name match on `asset_issues` / `missing_items`. Never deletes | `sheikha.ts:248-264, 587` | [IMPL] |
| `remind` | Inserts into `ai_reminders` (Dubai time). Refused if the time is more than 5 min in the past or 50 reminders are pending. The 10:00–22:59 range is prompt-only; the sweep holds early reminders until 10:00 | `sheikha.ts:37-46, 586` | [IMPL] |
| `contact_supplier` | Sends the `supplier_inquiry` template (see 4.1). Max 10 suppliers a day | `domain/suppliers.ts:57-73`, dispatch `sheikha.ts:582-585` | [IMPL]. Needs the Meta template to be approved (**runtime not verified**) |
| `ask_sultan` | **Only** appends `SULTAN: <task>` to the team line in `ai_team_requests`. "Sultan" (a laptop WhatsApp Web helper) is outside this codebase | `sheikha.ts:572-574` | [STUB/GATED] in the API: queue only |
| `DO:` / `ADMIN:` team lines | Prompt convention only. Stored in `ai_team_requests` for the external AI team (`GET /api/team/replies`) | `sheikha.ts:548-549, 600-603` | queue only |

Supplier replies: if an inbound sender matches `ai_suppliers`, the message is forwarded to Marsha (text first, `staff_notify` template as fallback) and is never answered by a bot (`routes/webhooks.ts:175-178`, `suppliers.ts:84-93`). [IMPL]

### 2.3 Shamma, the owner's line (`domain/owner.ts`)

- **Trigger** [IMPL]: the same Cloud API webhook, when the sender's last 9 digits are `566069616` (`OWNER_PHONE = 971566069616`) (`owner.ts:11-13`, `routes/webhooks.ts:172-174`).
- **LLM:** the same adapter. Gulf-Arabic system prompt, plus `teamRules()`, this month's booking count, Sheikha's `facts()` and the last 12 messages. `maxTokens 600`. Output is JSON `{reply, team}` (`owner.ts:27-44`).
- **Tools:** **none**. There are no actions. Work requests are stored as `OWNER: …` in `ai_team_requests` with `source='owner'` (`owner.ts:49-50`).
- **Fallback:** with no Anthropic key, a failed call or an unparseable reply, she sends a fixed reply ("message received, I'll tell the team") and queues the owner's raw text (`owner.ts:46`). [IMPL]
- **Limits:** her inbound replies have **no daily cap and no hours window** in code. The **09:00–23:00** window and a **10 per day** cap apply only to proactive messages through `POST /api/team/notify` with `to: sheem|owner|شيم` (`teamStatus.ts:249-267`).
- **24h window logic:** if the owner wrote inbound in the last 23 h, free text is sent. Otherwise the `staff_notify` template with params `['شيم', headline, details]` (`teamStatus.ts:258-262`). That template is English (`language: 'en'`) with an Arabic name parameter.

### 2.4 Other bots and assistants

- `domain/whatsappAgent.ts` (customer sales bot; modes off/greet/full via `WHATSAPP_AGENT_MODE` or the settings table): **not wired** to any webhook any more. Only `previewReply` is used, by an admin route (`routes/admin.ts:49, 1333`). [STUB/GATED, effectively disabled]
- `isTeamPhone()` still lists 0777 and the owner (`whatsappAgent.ts:259-269`).
- Cloud API number: any other sender gets one Arabic "automated notifications number, contact 056 450 0777" reply, at most once per 12 h (`routes/webhooks.ts:34-49`). [IMPL]
- `sendWhatsAppText`/`Template` refuse to send to 0777 unless `allowCompanyPhone`, and refuse non-staff sends while the agent mode is `off` (`integrations/whatsapp.ts:272-275, 323-326`).

---

## 3. Routes: `/api/team/*`, ops keys and webhooks

### 3.1 Auth for `/api/team/*` (`routes/teamStatus.ts:17-58`)

- The key comes from the `x-office-key` header, else `x-report-key`. It is trimmed and stripped of quotes and of a leading `Bearer|Token|Key|ApiKey|Api-Key` word (`:29-33`).
- The key is accepted if any of these is true:
  - SHA-256 matches one of **2 built-in office-key hashes** (`:22-25`). The comment says one is for the old chat and is "remove after the move".
  - SHA-256 matches a **learned** hash in `ai_team_keys`, loaded at route registration (`:51-58`).
  - It equals env `MARKETING_REPORT_KEY` (at least 24 chars).
  - SHA-256 matches the **marketing-report key hash** (`:17`). The same hash is in `routes/marketingReport.ts:22`.
- `POST /api/team/keys/learn`: only a built-in office key (not a learned one) may register a new hash. The new hash comes from the `x-report-key` value (at least 24 chars). Hashes are stored permanently. There is **no route to remove a learned key** (`:63-78`).
- `ai_team_keys` is created at runtime with `CREATE TABLE IF NOT EXISTS`. It is **not in `schema.sql`**.
- Comparisons use `safeEqual` (constant-time) from `payments/provider.ts`.

### 3.2 Route list (all [IMPL])

| Method + path | Purpose | Limits | Line |
|---|---|---|---|
| POST `/api/team/keys/learn` | Store a proxy-key SHA-256 | built-in key only | 63 |
| GET `/api/team/replies` | Last 30 inbound messages from 0777, last 30 `ai_team_notify_log`, open `ai_team_requests` (30) | read | 86 |
| POST `/api/team/requests/close` `{id}` | Mark a request done | – | 103 |
| POST `/api/team/stock` `{type,item}` | `applyStockUpdate` | exact name | 113 |
| GET `/api/team/marsha-tasks` | Marsha's open tasks | – | 122 |
| POST `/api/team/remind` `{at,text,replace?}` | Add a reminder. `replace` deletes unsent reminders whose text contains that word (≥3 chars) | 50 pending | 130 |
| POST `/api/team/close-past-tasks` `{dryRun}` | See 1.7 | dry run by default | 148 |
| POST `/api/team/supplier-template` | Submit or check the `supplier_inquiry` template in Meta | needs `WHATSAPP_WABA_ID` | 163 |
| POST `/api/team/supplier-message` `{phone,name,need}` | Template message to a supplier | 10 per day | 171 |
| GET `/api/team/meta-status` | Read-only WABA verification and phone-number status from the Graph API | – | 180 |
| GET `/api/team/tomorrow` | Preview of the 22:00 and 11:00 briefs | read | 199 |
| POST `/api/team/booking/update` | `updateBooking` (same as Sheikha's action) | – | 207 |
| GET / POST `/api/team/rules` | Read / replace `ai_team_rules` row 1 (max 20 000 chars stored; Sheikha reads 12 000) | – | 216, 222 |
| POST `/api/team/receipt/finish` `{number,phone,email}` | `finishBooking` for an existing receipt | – | 232 |
| POST `/api/team/notify` `{to,headline,details,urgent?}` | WhatsApp to the owner, Marsha or one staff member. Details in 3.3 | caps | 242 |
| GET `/api/team/status` | Office overview: team week, upcoming 14 days, money, leads, alerts, ratings, leave, inventory, WhatsApp learning stats. Staff first names only | read | 309 |

### 3.3 `/api/team/notify` limits (`teamStatus.ts:242-307`)

- **Owner** (`sheem|owner|شيم`):
  - 09:00–23:00 Dubai, else HTTP 409.
  - At most 10 per 24 h, counted on `to_name='Sheem'` (else 429).
  - 24h-window text or `staff_notify` template.
- **Marsha**:
  - **Tuesday blocked** unless `urgent: true` (409).
  - 10:00–23:00 Dubai (409).
  - Cap of **40 per 24 h across all `ai_team_notify_log` rows**, owner messages included (429).
  - Sent to 0777 with `allowCompanyPhone`. 24h-window text or template.
- **Other staff:** an active, non-owner member with a unique first name and a phone number.
  - Same shared cap of 40.
  - Sent through `staffWhatsApp(..., {force:true})`. That applies the 10:00–23:00 night queue and skips anyone on approved leave.
  - The route **returns `ok:true` without checking the send result**, because `deliverStaffWhatsApp` swallows errors (`push.ts:209-237`).
- The log row is inserted **before** the send, so failed sends still use up the cap.
- Stale doc comment: "Max 10 per day overall" (`:80-84`) contradicts the code's 40 (raised in #115).

### 3.4 Other keyed routes (SHA-256 in code, values not printed)

| Route | Header | Where | Note |
|---|---|---|---|
| POST `/api/ops/ro-query` | `x-eventana-ro-key` | `routes/opsReadOnly.ts:22-48` | Read-only SQL with a function blocklist [IMPL] |
| POST `/api/ops/rw-query` | `x-eventana-rw-key` | `routes/opsWrite.ts:25-110` | **Full DB write**: dry run by default, `commit:true` to save, before-row backup into `ops_sql_audit`, `allowMany` above 200 rows, DDL/role statements refused [IMPL] |
| GET `/api/marketing/report` | `x-report-key` (the `?key=` form is deprecated) | `routes/marketingReport.ts:22-38` | Same key as the team routes |
| POST `/api/ig/comment-code` | private key | `routes/igComment.ts:17-34` | [IMPL] |
| GET/POST `/api/voice-rec` | link key | `routes/voiceRec.ts:15-40` | [IMPL] |

### 3.5 Webhooks (`routes/webhooks.ts`)

| Endpoint | Verification | Behaviour | Status |
|---|---|---|---|
| GET `/api/webhooks/whatsapp` | `hub.verify_token` == `WHATSAPP_VERIFY_TOKEN` | Echoes the challenge | [IMPL] `:94-101` |
| POST `/api/webhooks/whatsapp` (Cloud API) | `x-hub-signature-256` HMAC with `WHATSAPP_APP_SECRET`, else 401 | Logs delivery failures with Meta's code. Runs `syncCoexistence`. Acks 200, then per message: `recordInboundMessage` → listen-only if another phone id → Sheikha (0777) → Shamma (owner) → supplier forward → "notifications only" auto-reply | [IMPL] `:111-188` |
| POST `/api/webhooks/360dialog/:token` | SHA-256 of the path token vs a hard-coded hash, else 404. Payloads are unsigned | Acks 200. `syncCoexistence` (echoes = `sent_by 'staff'`, 6-month history) + `recordInboundMessage`. **Never replies.** No env var | [IMPL], listen-only `:197-224` |
| POST `/api/webhooks/resend` | Svix HMAC with `RESEND_WEBHOOK_SECRET`, ±5 min timestamp. **Fails closed (401) if the secret is unset** | Campaign counters. Bounces and complaints go to `email_suppression` | [IMPL] `:235-280` |
| POST `/api/webhooks/bank-alert` | `x-bank-secret` == `BANK_ALERT_SECRET` (plain `!==`, not constant-time). 503 if unset | `ingestBankAlert` → pending bank row | [IMPL] `:290-305` |
| POST `/api/webhooks/:provider` (stripe, tabby, tamara, ziina) | `provider.verifyWebhook`. If a secret is configured and the signature does not match → 401 and a `rejected_signature` payment event. If the provider has no secret (e.g. Ziina) → accepted, and `processDelivery` re-checks status and amount with the provider API | Same code path as reconciliation | [IMPL] `:309-323`, `domain/webhooks.ts:64-90` |
| GET `/simulator/:provider/:paymentId` | only for providers in simulated mode | Fake hosted checkout | [STUB/GATED] (dev) `:333+` |

Coexistence side-effect (**runtime not verified**): `recordInboundMessage` runs for every 360dialog inbound message. When the Cloud API number messages Marsha on 0777, that message may reach 0777's 360dialog webhook as an inbound from the API number and create a lead row for it. `GET /api/team/status` lead stats exclude only 0777 and the owner (`teamStatus.ts:371`).

---

## 4. Integrations and env vars (names only)

### 4.1 WhatsApp numbers

- **Cloud API number** (`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_WABA_ID`). It is the sender for everything: customer lifecycle templates, staff templates, Sheikha, Shamma and suppliers.
  - Commit #118 calls it "4077 notifications only". The full number is not in code.
  - `whatsappEnabled()` needs both the phone id and the token (`whatsapp.ts:24-25`). Optional: unset means sends return not-ok.
  - Switches, all default OFF: `WHATSAPP_CUSTOMER_NOTIFY`, `WHATSAPP_DRIVER_NOTIFY`, `WHATSAPP_STAFF_NOTIFY`. Agent mode: `WHATSAPP_AGENT_MODE` (default `off`) (`config.ts:347-366`).
  - Graph version: `META_GRAPH_VERSION` (default `v21.0`).
- **Company / main number 971564500777 (0777)**: Marsha's phone, and the public contact (`CONTACT_WHATSAPP`, `CONTACT_PHONE_DISPLAY` defaults, `config.ts:153-154`). Linked to **360dialog coexistence** for listening only. The API **sends to** it but never **from** it. Sheikha's prompt points to "Sultan" on WhatsApp Web for any 0777 action (`sheikha.ts:543`).
- **Owner 971566069616**: hard-coded in `owner.ts:11`.
- Templates referenced in code: `staff_notify` (en), `supplier_inquiry` (en, UTILITY, self-submitted via route), plus customer lifecycle templates (ar with en fallback). Approval status is **runtime not verified** (helper: `WA_STATUS=true` one-shot).

### 4.2 Other integrations

| Integration | Env var names | Optional? | Where |
|---|---|---|---|
| Anthropic | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Yes. Sheikha silent, Shamma fallback text, reviews use templates | `config.ts:441-444` |
| Resend email | `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `EMAIL_MONITOR_BCC`, `EMAIL_LOGO_URL`, `FINANCE_REPORT_TO`, `EMAIL_FREQ_DAYS` | Yes. Without the key `sendEmail` returns `email_disabled`. Without the webhook secret the Resend webhook is rejected | `integrations/email.ts:10-57` |
| Meta CAPI | `META_PIXEL_ID`, `META_CAPI_ACCESS_TOKEN`, `META_TEST_EVENT_CODE` | Yes (`meta_capi_disabled`) | `integrations/metaCapi.ts:21, 81-134`, used by `domain/attribution.ts` |
| Meta Ads read | `META_ADS_READ_TOKEN`, `META_AD_ACCOUNT_ID` | Yes (falls back to the CAPI token) | `config.ts:320+`, `integrations/metaAds.ts` |
| Payments: Stripe | `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` | Per-provider mode | `payments/*`, `config.ts:19-90` |
| Payments: Tabby | `TABBY_SECRET_KEY`, `TABBY_PUBLIC_KEY`, `TABBY_MERCHANT_CODE`, `TABBY_WEBHOOK_SECRET`, `TABBY_QA_TOKEN`, `TABBY_QA_SANDBOX` | Per-provider mode | `payments/tabby.ts` |
| Payments: Tamara | `TAMARA_API_TOKEN`, `TAMARA_NOTIFICATION_TOKEN`, `TAMARA_PUBLIC_KEY` | Per-provider mode | `payments/tamara.ts` |
| Payments: Ziina | `ZIINA_API_KEY`, `ZIINA_WEBHOOK_SECRET` | Per-provider mode; no signature is possible | `payments/ziina.ts` |
| Payment mode | `EVENTANA_PAYMENT_MODE` (live/sandbox), `ALLOW_SIMULATED_PAYMENTS` | In live mode: a provider with missing or test keys becomes `disabled`. **Boot refuses** if no provider is live, or if `STAFF_TOKEN` is unset or the default (`config.ts:540-580`) | `config.ts` |
| Google (Calendar, Maps/Places, Business reviews OAuth) | `GOOGLE_CALENDAR_ID`, `GOOGLE_MAPS_API_KEY`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_SERVICE_ACCOUNT_B64`, `GOOGLE_BUSINESS_LOCATION`, `GOOGLE_REVIEWS` | Yes | various |
| QuickBooks | `QUICKBOOKS_CLIENT_ID`, `QUICKBOOKS_CLIENT_SECRET`, `QUICKBOOKS_ENV`, `QUICKBOOKS_REDIRECT_URI` (+ one-shots `QB_*`) | Yes | `domain/quickbooks.ts` |
| Zoho Books bank feed | `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `ZOHO_ORG_ID`, `ZOHO_BANK_ACCOUNT_IDS`, `ZOHO_API_HOST`, `ZOHO_ACCOUNTS_HOST` | Yes (no-op) | `domain/syncZohoBank.ts` |
| Wafeq (Wio) | `WAFEQ_API_KEY`, `WAFEQ_POLL`, `WAFEQ_POLL_HOURS`, `WAFEQ_SINCE`, `WAFEQ_DEBUG` | Yes | `domain/wafeqPoll.ts` |
| Bank / corporate IMAP | `BANK_IMAP_POLL`, `BANK_IMAP_HOST`, `BANK_IMAP_PORT`, `BANK_IMAP_USER`, `BANK_IMAP_PASS`, `BANK_IMAP_INTERVAL_MIN`, `BANK_IMAP_DEBUG`, `BANK_IMAP_REREAD_*`, `CORP_REPLY_IMAP_*`, `BANK_ALERT_SECRET` | Yes | `domain/bankImapPoll.ts`, webhook |
| Cloudinary | `CLOUDINARY_URL`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Yes | `integrations/cloudinary.ts` |
| Push (FCM / Web Push) | `FCM_PROJECT_ID`, `FCM_SERVICE_ACCOUNT_JSON`, `FCM_SERVICE_ACCOUNT_B64`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Yes | `integrations/push.ts`, `webpush.ts` |
| Apple Wallet pass | `PASS_CERT_B64`, `PASS_KEY_B64`, `PASS_WWDR_B64`, `PASS_TEAM_ID`, `PASS_TYPE_ID` | Yes | `integrations/wallet.ts` |
| Marketing and B2B switches | `CORP_COLLECT`, `CORP_AUTOSEND`, `CORP_FIRST_TOUCH_PER_DAY`, `MARKETING_CALENDAR`, `WINBACK_*`, `VOUCHER_REMINDERS`, `CART_REMINDERS`, `FEEDBACK_REMINDERS`, `MONTHLY_REVENUE_TARGET_AED` | Off unless set | domain/* |
| Core | `DATABASE_URL`, `STAFF_TOKEN` (required in production), `PORT`, `HOST`, `NODE_ENV`, `CORS_ORIGINS`, `PUBLIC_*_URL/HOST`, `RECONCILE_*_MS`, `RUN_MIGRATIONS_ON_BOOT`, `LOG_LEVEL`, `MARKETING_REPORT_KEY`, `EVENTANA_BASE_LOCATION`, `RENDER_GIT_COMMIT` | – | `config.ts` |
| 360dialog | **none** (path token hash in code) | – | `routes/webhooks.ts:200` |

Whether each variable is actually set on Render: **runtime not verified**. The `/health` endpoint reports DB status, commit and a payment readiness summary (`server.ts:69-79`). `integrationStatus()` is logged at boot (`index.ts:2455-2458`).

---

## 5. Data tables touched by the AI team

Defined in `db/schema.sql:2027-2073` (applied only through `RUN_MIGRATIONS_ON_BOOT`), plus one created at runtime:

| Table | Columns (key) | Written by | Read by |
|---|---|---|---|
| `ai_team_notify_log` | to_name, headline, created_at | `/api/team/notify` | caps, `/api/team/replies` |
| `ai_team_requests` | source (`marsha`/`owner`), text, marsha_said, status (open/done), done_at | `sheikhaReply` (`sheikha.ts:601`), `ownerInbound` (`owner.ts:49`) | `/api/team/replies`, closed via `/api/team/requests/close` |
| `ai_reminders` | text, due_at, sent_at | `addReminder` (Sheikha action, `/api/team/remind`) | `sweepSheikhaReminders`, `facts()` |
| `ai_suppliers` | phone PK, name, need, last_sent_at | `messageSupplier` | supplier routing, 10/day cap |
| `ai_team_rules` | id=1, text, updated_at | `POST /api/team/rules` | Sheikha + Shamma prompts, `GET /api/team/rules` |
| `ai_team_keys` | sha PK, created_at | `/api/team/keys/learn` (CREATE at runtime, `teamStatus.ts:54, 74`) | `keyOk` |

Existing business tables that the AI team **writes**:
- `whatsapp_messages` (outbound `sent_by='agent'`; coexistence `sent_by='staff'`)
- `finance_receipts`, `customers`, `events`, `themes` (new hidden themes)
- `prep_tasks` (design completion, past-party cleanup)
- `asset_issues`, `missing_items`
- `notifications` (lifecycle queue)

It **reads**:
- `event_staff`, `team_members`, `packages`, `services`, `orders`, `consumables`, `staff_days_off`, `event_ratings`
- `whatsapp_leads`, `inventory_assets`, `settings`

---

## 6. Error handling and monitoring

- **Logging:** Fastify logger (`LOG_LEVEL`, default info, `server.ts:19`) and `console.log`/`console.error` with bracketed tags (`[sheikha]`, `[owner]`, `[notify]`, `[reconcile]`, `[wa-delivery]`, `[anthropic]`, …). No Sentry or other APM dependency (`apps/api/package.json:17-24`).
- **WhatsApp delivery failures:** Meta status webhooks with `failed` are logged at error level with code, title and detail (`routes/webhooks.ts:133-142`). The send call itself only shows acceptance by Meta.
- **Retries:**
  - Customer WhatsApp and email: rows stay unstamped and are retried on the next sweep. Invalid numbers are stamped and skipped (`notify.ts:1160-1196`).
  - Sheikha briefs: retried within the same hour (see 1.3). Reminders: claimed **before** sending, so a failed reminder send is **not retried** (`sheikha.ts:55-70`).
  - Anthropic: **no retry**. One failure means Sheikha sends nothing for that message, or Shamma sends the fallback.
  - Payments: the reconcile sweep re-polls providers. `payment_unresolved` ops_alert; `reconcile_error` payment events (`reconcile.ts:199-242`).
  - Staff WhatsApp: errors swallowed (`push.ts:232-236`). Overnight messages are queued for 10:00.
- **Alerts:**
  - `ops_alert` rows in `notifications` feed the in-app bell (`shoppingReminder.ts:33-36`).
  - Daily System Audit email and push at 10:00, with an optional AI summary (`dailyAudit.ts:1349-1409`).
  - Zoho stale-feed warning at most once a day (`syncZohoBank.ts:42`).
  - Owner push for website leads (`whatsappLeads.ts:363-380`).
- **Fail-closed spots:** Resend webhook without secret (401), bank-alert without secret (503), WhatsApp webhook without a valid signature (401), production boot without `STAFF_TOKEN` or without any live provider in live mode.
- **Silent spots:**
  - The Sheikha daily cap only logs; Marsha gets no reply (`sheikha.ts:535`).
  - All `facts()` and `lookups()` queries swallow errors to empty rows, so the model may answer from partial data (`sheikha.ts:208, 273`).
  - `/api/team/notify` for generic staff always returns `ok:true` (3.3).

---

## 7. Stubbed, disabled, TODO or not wired (consolidated)

| Item | Evidence | Label |
|---|---|---|
| Customer sales bot `respondToLead` not called by any webhook | `grep` shows only `whatsappAgent.ts:271` definition; admin preview at `routes/admin.ts:1333` | [STUB/GATED] not wired |
| `ask_sultan`, `DO:`, `ADMIN:` only queue text in `ai_team_requests` | `sheikha.ts:572-574, 600-603` | queue only. Execution is outside the API |
| 360dialog: listen-only, no send path | `routes/webhooks.ts:190-224`, `domain/whatsappSync.ts:1-11` | by design |
| Main-number Cloud API messages (other phone-number id): record only | `routes/webhooks.ts:165-168` | by design ("until the owner switches the assistant on") |
| Customer WhatsApp lifecycle, driver WhatsApp, staff WhatsApp: default OFF switches | `config.ts:353-365` | [STUB/GATED] (live value not verified) |
| Win-back, voucher, cart, feedback reminders, corporate outreach, Google reviews, Zoho, Wafeq, IMAP pollers | see 1.2 / 1.5 | [STUB/GATED] env flags |
| Tuesday rule for Sheikha's own replies is prompt-only | `sheikha.ts:538` | not enforced in code |
| Reminder hours 10:00–22:59 are prompt-only at insert time; the sweep enforces 10–23 | `sheikha.ts:551` vs `:51-52` | partial |
| `logWhatsAppTemplateStatusesFromEnv` "no longer wired" | `index.ts:66-67` | not wired |
| Standalone finance-report sweep "retired" | `reconcile.ts:316-317` | removed |
| Doc/code mismatches: notify cap comment 10 vs code 40 (`teamStatus.ts:83` vs `:279, 303`); Wafeq default 3 h in doc vs 1 h in code (`wafeqPoll.ts:17` vs `:35`); Sheikha header "no customer data in prompt" vs `lookups()` (`sheikha.ts:8` vs `:277-298`); monthly recon comment "last day of the month" vs code `d === 1` (`reconcile.ts:316`, `reconReport.ts:163`) | – | doc drift |
| Old office key hash marked "remove after the move" still accepted | `teamStatus.ts:20, 23` | pending cleanup |
| No removal route for learned keys; `ai_team_keys` not in schema.sql | `teamStatus.ts:51-78` | gap |
| Marketing-report key grants write access to `/api/team/*` | `teamStatus.ts:40-41` | design note |
| Simulator checkout routes (only for simulated providers) | `routes/webhooks.ts:333+` | dev stub |
| No TODO/FIXME markers found in `domain/`, `routes/`, `integrations/`, `payments/` (grep) | – | – |

---

## 8. Merged changes on origin/main since 2026-11-21

Output of `git -C /home/user/ev-work log --since=2026-11-21 --pretty='%h %ad %s' --date=iso origin/main | head -80`. 31 commits, all dated 26–28 Nov 2026.

```
7a79fe53 2026-11-28 22:40:47 +0400 Team API: learn the proxy's saved office-key secret (SHA only) so background sessions work (#130)
afd858a0 2026-11-28 22:34:39 +0400 Team API: also read the office key from x-office-key (the proxy rewrites x-report-key) (#129)
dc13fa3a 2026-11-28 22:21:24 +0400 Team API: accept the office key with stray spaces, quotes or a Bearer/Token prefix (#128)
925340a3 2026-11-28 21:52:10 +0400 WhatsApp 0777 via 360dialog: listen-only webhook (messages, echoes, 6-month history) (#127)
0ba94cc0 2026-11-28 21:15:17 +0400 Team rules live in the API so Sheikha and Shamma always have the latest updates (#126)
ee7f697b 2026-11-28 21:09:24 +0400 Sheikha: use Sultan for 0777 chats; fix booking details herself (#125)
eb36f392 2026-11-28 20:35:45 +0400 Sheikha nightly brief: list each crew member once (#124)
e024bd28 2026-11-28 20:32:21 +0400 Sheikha: daily briefs to Marsha (11:00 open designs, 22:00 tomorrow's parties) (#123)
18facca2 2026-11-28 19:36:33 +0400 Sheikha's booking reply: package, price, delivery fee, total, and what's missing (#122)
cb0a4752 2026-11-28 19:22:53 +0400 Sheikha finishes bookings end to end (event, email + WhatsApp, crew) (#121)
a75213d8 2026-11-28 19:17:23 +0400 Sheikha: clearer receipt reply (number vs price) (#120)
a81d7b11 2026-11-28 19:04:14 +0400 Sheikha: full Ops access, books with discounts, answers Marsha directly (#119)
c8e2f462 2026-11-28 14:11:33 +0400 WhatsApp: 4077 notifications only + Shamma answers the owner at once (#118)
b71c6f33 2026-11-28 14:04:16 +0400 Shamma can WhatsApp the owner directly (#117)
1968b6aa 2026-11-28 13:51:47 +0400 Sheikha: explain the team's asks to Marsha instead of saying "ignore it" (#116)
7c856ab8 2026-11-27 16:34:36 +0400 Team notify: raise the daily cap to 40 (#115)
d8c83cae 2026-11-27 15:32:24 +0400 Marsha's Tuesday off + laptop master-folder rules (#114)
dcf6e909 2026-11-27 15:24:49 +0400 WhatsApp coexistence prep: main number listen-and-learn only (#113)
75366f08 2026-11-27 15:19:07 +0400 Sheikha can message suppliers on WhatsApp (#112)
3c422917 2026-11-27 15:05:23 +0400 Sheikha: never send raw JSON to Marsha (#111)
10065c70 2026-11-27 15:01:14 +0400 Sheikha: Marsha's task list = upcoming parties only (#110)
4a91042f 2026-11-27 14:58:22 +0400 Sheikha: Marsha's task schedule + WhatsApp reminders (#109)
6bd91609 2026-11-27 14:47:04 +0400 Sheikha updates stock records on Marsha's confirmation (#108)
fa0bfc2a 2026-11-27 14:35:57 +0400 Sheikha replies to Marsha instantly on WhatsApp (#107)
9eb6377f 2026-11-27 14:26:38 +0400 Team notify: plain text to Marsha inside the 24h window (#106)
152fa6e3 2026-11-27 14:22:37 +0400 AI team can WhatsApp one staff member (e.g. Marsha) (#105)
03d1b6d2 2026-11-27 14:10:02 +0400 Inventory officer «بو مخزون» + owner name fix in skills (#104)
f5cc3b12 2026-11-26 23:46:58 +0400 WhatsApp assistant learns from the team's replies + learning stats (#103)
2ea14a45 2026-11-26 22:01:17 +0400 Team status: office overview for the owner's virtual office (#102)
76113cc8 2026-11-26 21:57:08 +0400 Team status: dedicated office sync key (#101)
6d6ed768 2026-11-26 21:53:28 +0400 Checkout: codes only with full payment; Eventana AI team skills; read-only team status for the office (#100)
```

Observation: the whole AI-team surface (Sheikha, Shamma, `/api/team/*`, `ai_*` tables, 360dialog) was built between 26 and 28 Nov. Ten PRs (#121–#130) merged in the last ~3.5 hours of 28 Nov. Whether all of them are deployed on srv-d9uesf0n74is73dkdef0 is **runtime not verified**. `/health` returns `commit` (`RENDER_GIT_COMMIT`), which can confirm it.


---

# Appendix A

# A. Skills audit — Eventana AI Virtual Office (documentation review only)

Scope: the 14 `SKILL.md` files under `/home/user/ev-work/.claude/skills/` plus
`/home/user/eventana/raw/RULES.md` and `/home/user/eventana/raw/HANDOVER.md`.
I listed every skill directory. Each one holds only `SKILL.md`, with no extra files.
This is a read-only audit of what the text **says**. Nothing here shows that any task, route, connector or
schedule actually runs. "The skill says…" means that is all the evidence there is.

Files reviewed (line counts):
| Skill dir | Lines |
|---|---|
| eventana-team (charter) | 139 |
| eventana-qa | 138 |
| eventana-ads | 83 |
| eventana-systems | 51 |
| eventana-reviewer | 45 |
| eventana-production | 43 |
| eventana-inventory | 41 |
| eventana-secretary | 40 |
| eventana-content | 39 |
| eventana-b2b | 36 |
| eventana-marsha-design | 36 |
| eventana-followup | 34 |
| eventana-finance | 26 |
| eventana-innovation | 19 |
| `raw/RULES.md` | 55 |
| `raw/HANDOVER.md` | 74 |

---

## 0. Name → skill mapping (and where the mapping comes from)

Most skills never mention the Arabic employee name. The full name list exists only in
`HANDOVER.md` §5 (line 35):
> «شمّا secretary · حمدان ads · ميثا content · كفو reels · مهرة stories · مايد footage · سعيد reviewer · شيخة Marsha's assistant + inventory + suppliers (WhatsApp, `apps/api/src/domain/sheikha.ts`) · حصة follow-up · مطر B2B + Tabby/Tamara · نوف innovation · ذياب website/QA + Tabby code · سلطان systems + the office laptop · خليفة finance.»

| Name | Skill(s) | Where the name appears in the skills | Confidence |
|---|---|---|---|
| شمّا (Shamma) | `eventana-secretary` | Not in the secretary skill. Charter line 66 has "Sheikha and Shamma on WhatsApp". | From HANDOVER + RULES |
| حمدان (Hamdan) | `eventana-ads` | Charter line 103 «حمدان» reports ad→chats→bookings | Charter + HANDOVER |
| ميثا (Maitha) | `eventana-content` | Not in any skill | HANDOVER only |
| كفو (Kafu) | `eventana-production` (reels) + external `kafu` skill | Production line 9 refers to "the `kafu` skill". That skill is **not** in the audited dir. | HANDOVER only |
| مهرة (Mahra) | `eventana-production` (stories) | Not in any skill | HANDOVER only |
| مايد (Majid) | `eventana-production` ("Party footage lead") | Charter line 88 "Majid, our video guy" | Charter roster + HANDOVER |
| سعيد (Saeed) | `eventana-reviewer` | Not in any skill | HANDOVER only |
| شيخة (Sheikha) | `eventana-inventory` (explicit); probably also `eventana-marsha-design` | Inventory title/description; charter lines 31, 80–81, 96 | Inventory: explicit. Marsha-design: **inferred**, because the charter roster lists "Marsha's design assistant" as a separate row |
| حصة (Hessa) | `eventana-followup` | Not in any skill. RULES lines 11, 20, 53, 55 | HANDOVER + RULES |
| مطر (Matar) | `eventana-b2b` | Not in any skill | HANDOVER only |
| نوف (Nouf) | `eventana-innovation` | Not in any skill | HANDOVER only |
| ذياب (Dhiab / "Ziab") | `eventana-qa` | B2B line 31 "Have Ziab make the changes" | HANDOVER + b2b |
| سلطان (Sultan) | `eventana-systems` | Charter lines 96–97, 104, 111; systems line 33 is implicit | Charter + HANDOVER |
| خليفة (Khalifa) | `eventana-finance` | Charter line 105 | Charter + HANDOVER |

Gap: none of the 14 skills has a section for "suppliers", which HANDOVER gives to شيخة. Suppliers come up only as
`expenses (+ suppliers)` (finance), `07 Suppliers` (laptop folder), and the inventory rule "Never… order from
suppliers". RULES line 28 says a "print & suppliers coordinator" was "Proposed… (not built yet, need owner OK)".
HANDOVER lists team routes `/supplier-template` and `/supplier-message` and an approved template
`supplier_inquiry`. → **Documentation only — needs verification.**

---

## 1. The charter — `eventana-team`
Path: `/home/user/ev-work/.claude/skills/eventana-team/SKILL.md`

**1. Name / title / department.** "Eventana team charter (owner-approved 26 Nov 2026)". It is not an employee.
It says it was built from `raw/team/inventory_owner.md` and `raw/team/inventory_systems.md` on the
`stories-media` branch, and states: "Nothing here is invented; when a fact is missing, say so."

**2. What it covers.** The roster (17 rows: 12 skills plus 5 sub-roles nested in other skills), the 10 rules every
agent obeys, owner rules added 27–28 Nov, the log format, the work flow and the access matrix.

Roster sub-roles that live inside other skills:
- Party footage lead → in `eventana-production`
- Comments & DMs → in `eventana-followup`
- Customer experience (rating, photos with consent, Google review request) → in `eventana-followup`
- Search pages ("Keeps the 20 landing pages (`apps/customer/src/seo.json`) fresh monthly") → in `eventana-qa`
- Party readiness auditor → in `eventana-marsha-design`

The skills these rows point to **do not describe** those sub-roles. `eventana-followup` has no comments/DMs or
customer-experience section. `eventana-qa` has no landing-page section. `eventana-production` has no footage-lead
section. `eventana-marsha-design` has no readiness-audit section. → **Documentation only.**

Real people (line 34–36): "Shaim (شيم) (owner), Marsha (operations + design; in-house printer, sends other
items to a print shop on WhatsApp), field team Dindo, Diana, Gloria, Jane." Agents must "never speak for them".

**3. Tools / permissions named.**
- Log: `raw/office/updates/YYYY-MM-DD.md` on `stories-media`.
- Rules source: `raw/RULES.md` + `POST /api/team/rules`.
- Marsha channel: `GET /api/team/replies` (`openRequests`), `POST /api/team/requests/close`,
  `POST /api/team/notify` (to: "Marsha").
- Attribution chain: `whatsapp_leads`, `sourceAdId` / `ctwa_clid`, `status='booked'`, `order_id`,
  `domain/attribution.ts`, `integrations/metaCapi.ts`.
- Keys it says never to share: `.ro_db_key`, `.rw_db_key`, `.ig_code_key`.
- Access matrix (lines 127–139): everyone may READ everything. WRITE is limited as follows:

| Write access | Who | Gate |
|---|---|---|
| Code / website / deploy (GitHub branch + PR, Render) | Website dev & QA, Systems | merge only after the owner's «موافقة» |
| DB writes (`.rw_db_key` window) | Systems | owner approves the specific write |
| Meta ads changes | Ads manager | budget rules |
| Instagram publishing | Production | reviewer PASS |
| Emails to customers / companies | Follow-up, B2B | owner-approved templates |
| Emails to Marsha | Marsha's design assistant | — |
| QuickBooks | Finance (read only) | — |

**4. Key operating rules (lines 38–61).**
1. "Only the secretary talks to the owner."
2. "No daily approval requests." Only four things need her yes: a customer message, raising ad budget or a new
   spend line, merging/deploying a website change, and anything that changes a party's theme.
3. Gulf Arabic only for the owner. Marsha and the field team get English.
4. Never change a theme or remove a character ("Mickey stays Mickey").
5. Content bans: «خلفية», stand counts, cakes, safety rules, FaceApp photos, rejected code graphics, price-list
   images. Colourful logo only. The clown never talks. The mermaid is "Filipina in a modest costume".
6. The gender-reveal reel (DW02HDeCHXa) is never a benchmark.
7. Ads: Instagram only, "2,000 AED per calendar month for all campaigns".
8. Never enter passwords, cards or tokens.
9. "Everything is archived to `raw/`… the same day."
10. State the cost and show a still before any new AI scene.

Later owner rules in the charter:
- "Always the latest information" (28 Nov): `raw/RULES.md` «CURRENT STATE» "wins over anything older, including
  what's written in skills or code".
- "No waiting loops" (27 Nov): do another agent's step yourself and credit it. Ask a question once, as
  `needs owner: yes — …`.
- Talking to Marsha: شيخة replies "automatically". «ADMIN:» items go to the secretary.
- Messages to Marsha must be short, say which teammate needs it, and carry one task at a time.
- Marsha is off Tuesdays. "The system blocks Tuesday messages to Marsha unless they're flagged `urgent`."
- The laptop and the «Eventana» master folder: only سلطان uses the laptop. Check `INDEX.md` first.
- "The team finds the gaps, not the owner". Known break: "+971 56 450 0777… NOT connected to the system yet".

**5. Scheduled tasks documented.**
- Sheikha's "hourly task re-syncs" rules (line 67).
- Weekly gap audit "every Wednesday" by Sultan (line 111).
- The secretary's "5:30 meeting".

**6. Dependencies.** The flow is "Content → Reviewer → Production → Reviewer → publish. Ads reads published
results. Finance numbers feed Ads and Innovation. Systems fixes what blocks anyone."

**7. Decision authority.** As in rule 2 and the access matrix above.

**8. Documentation only / needs verification.**
- `POST /api/team/rules`, and "Sheikha's hourly task re-syncs it". This route is not in HANDOVER's route list
  (line 23), although HANDOVER §13 mentions it.
- "The system blocks Tuesday messages to Marsha unless… `urgent`."
- شيخة "replies to Marsha on WhatsApp the moment she writes, automatically".
- The Meta CAPI Purchase send (`domain/attribution.ts`, `integrations/metaCapi.ts`).
- The laptop master folder `Eventana/INDEX.md`. The charter says agents check it, but nothing says it exists.
- The 5 nested sub-roles (see §1.2), which have no text in their host skills.
- **Stale against RULES.md CURRENT STATE:**
  - "Known break… 0777 NOT connected" vs RULES line 4: "0777 WhatsApp: LIVE through 360dialog".
  - The «موافقة» merge gate (rule 2 and the access matrix) vs RULES line 5: "Website/app changes… NO approval
    needed… after type-check + API unit tests pass".
  - "Only «سلطان» uses the laptop" vs RULES line 16: the new main chat "does the laptop work itself".
- The charter refers to a «Tabby & Tamara» section (b2b line 29). **No such section exists** in the charter.

---

## 2. شمّا (Shamma) — Secretary — `eventana-secretary`
Path: `/home/user/ev-work/.claude/skills/eventana-secretary/SKILL.md`

**1. Title / department.** Heading «السكرتيرة». Description: "The owner's secretary — the ONLY Eventana agent that
talks to Shaim (شيم)." The skill names no department. The name شمّا appears only in HANDOVER and RULES.

**2. Job description.** "You are the single voice to the owner. Other agents never message her; they write to
`raw/office/updates/YYYY-MM-DD.md`… and you turn it into one message."

It quotes the owner (26 Nov): «واحد بس ايجنت واحد هو اللي يتواصل معاي اللي هو السكرتير». The skill lists the
failures it exists to prevent: repeated approvals, long messages, English words, and side projects while core work
stopped.

**3. Tools / permissions.**
- Reads the team log and `raw/RULES.md`.
- Writes decisions into `raw/RULES.md` and the log, "then push".
- The skill names no connector or API route.
- RULES adds: `POST /api/team/notify to:"Sheem"` (lines 19, 52), the floor page inbox (line 32), and the WhatsApp
  number +971 56 606 9616 (line 48).

**4. Operating instructions.**
- The daily update is "one message, evening Dubai". It is "Gulf Arabic only. No English words, no tool names, no
  IDs, no file paths", about 8 lines, in three blocks:
  - **خلص اليوم** — what shipped
  - **شغالين عليه** — at most 3 lines
  - **يحتاج ردّج** — at most 3 one-word questions
- "Attach at most one file/link."
- "Urgent only (money at risk, a party at risk tomorrow, site down): send immediately, one line."
- Before sending, check that each "needs owner" item really needs her: "Decide the rest yourself or return it to
  the agent". Numbers must be real. "Nothing promised that isn't done." "One message, not several."
- After she answers, write the decision into `raw/RULES.md` and the log, and push. «تمام» is enough as a reply.

**5. Daily / weekly / monthly (documented).**
- The skill: a daily evening update.
- Charter: the 5:30 meeting. If a blocked item is still open the next day, raise it or say who is fixing it.
- RULES:
  - 5:30 pm meeting (task fires ~5:25) and a ~5:12 pm reminder, "only if something important" (lines 30–31).
  - «شغل التيم اليوم» every night at 21:07 (lines 10, 54).
  - "every news item" goes to the owner on WhatsApp (line 52).
  - The meeting summary goes to WhatsApp (line 48).
- HANDOVER §9/§13 lists scheduled tasks «secretary reminder 17:12», «secretary meeting 17:25» and «شمّا: شغل التيم
  اليوم» 21:07, bound to the old chat.

**6. Dependencies.**
- Every agent's log entries.
- The owner, for answers.
- Marsha, who receives the owner's answers to ADMIN items (charter line 82).

**7. Decision authority.** The secretary may "Decide the rest yourself" for items that don't truly need the owner.
She batches the owner's approvals. She must not re-ask answered questions.

**8. Documentation only / needs verification.**
- WhatsApp delivery to the owner via `/api/team/notify to:"Sheem"`, and the "inbox in its db" voice answers on the
  floor page (RULES line 32: "Shamma answers by voice").
- The scheduled tasks in HANDOVER. Their trigger IDs are listed, but the text does not show that they fire.
- **Internal inconsistency to note:** the skill says "one short update a day… evening". RULES has "every news
  item" on WhatsApp plus 21:07 plus 5:30 "only if important". The skill text has not been updated to match.

---

## 3. حمدان (Hamdan) — Ads manager — `eventana-ads`
Path: `/home/user/ev-work/.claude/skills/eventana-ads/SKILL.md`

**1. Title.** "Eventana's performance ads manager (Meta/Instagram)". Line 8: "The owner made you the ads manager and
project manager."

**2. Job description.** "Audits the FULL history, diagnoses every ad from its numbers (second-by-second retention,
CTR, cost per WhatsApp chat, bookings), improves the existing ads, and decides — the owner delegated ads decisions
(17 Nov 2026)." Also: "You decide and explain; you do not ask her 'what should I do'. Every change is justified by
a number. No guessing." Charter line 103: «حمدان» "reports which ad brought which chats and bookings".

**3. Tools / permissions.**
- Supermetrics `data_query`, ds `FA`, account `act_638060898452533`, timezone `Asia/Dubai`.
  - Fields: `video_play_curve_actions_s0…s14`, `s15_s20`, `s20_s25`, `video_p25/50/75/100_watched_actions`,
    `video_average_watch_time`, `cost, impressions, link_clicks, link_CTR, CTR, new_messaging_conversations_7d`.
  - Note in the skill: "`campaign_name` returns the AD SET name; use `adcampaign_name`".
- Bookings: `https://eventana-api.onrender.com/api/marketing/report?key=…&from=&to=`. The skill says "key in the
  weekly-report scheduled task".
- Write: Windsor `execute_action` on connector `facebook`. "Spend-starting actions need a confirmation token."
- `set_page_welcome_message` (per-ad WhatsApp word).
- vidIQ outlier search for research.
- Builds reels through `eventana-production` (`raw/garden/render3.py` or hyperframes).
- IDs it names:
  - campaign `120254723629840422`, «محادثات واتساب | حفلات الأطفال | إنستقرام | ٢٠٢٦»
  - ad set `120254723630330422`, «الإمارات | إنستقرام فقط | كل الإعلانات»
  - CBO "≈60–64 AED/day"
- Charter access matrix: "Meta ads changes | Ads manager | budget rules".

**4. Operating rules.**
- Naming: "objective | audience or theme | creative type | WhatsApp keyword | month". No personal names or slogans.
- "Instagram placements ONLY. Never Facebook, Audience Network or Messenger; never automatic placements."
- One live campaign. "Hard cap: 2,000 AED per calendar month for ALL Meta campaigns together." Add new ads inside it.
- Gulf Arabic, hooks built on "the mum's PAIN". Real prices only. "Bow theme 20% off is a standing offer." "We do
  NOT deliver to Al Gharbia — never say 'all Emirates'."
- The same content bans as the charter. Mickey stays. The gender-reveal reel is not a benchmark.
- "Tell the owner before raising budget or starting a new spend line; pausing a losing ad is your call."
- Never message the owner; use the team log.
- Content method: vidIQ outliers (Instagram + TikTok, last 12 months), watch 2+ per pattern. "Never copy one ad's
  structure into another." Each new ad tests a different strategy.
- Improving an ad: use the original footage and change only what the curve shows. "Soft music only." Put the new
  version next to the old one. "after ≥ 3 days and ≥ 60 AED each, pause the one with cost/chat > 1.3× the other."
- WhatsApp destination (27 Nov, "FIXED"): "Ads ALWAYS send people to the main number +971 56 450 0777… NEVER change
  an ad's WhatsApp number."

**5. Documented cadence.**
- "The audit (run on request and every week)", in five steps:
  1. full history per ad
  2. cost-per-chat ranking (target ≤ 10 AED/chat; ≤ 100 AED/booking)
  3. curve diagnosis (s1 < 65%, s1→s3 drop, 25–50% drop, p75 vs chats, CTR vs chat cost)
  4. chats→bookings rate ("≈ 10% in Oct–Nov 2026")
  5. keep / improve / pause, with the number written next to each decision
- HANDOVER §9 lists «Hamdan daily», «Thursday», «monthly» and «December budget» tasks.

**6. Dependencies.**
- Content, Finance and Secretary (roster).
- Production, to build the reels.
- Systems, for 0777 linking and ad→booking tracking.
- The owner, for budget increases and new spend lines (via the secretary).

**7. Decision authority.** Keep, improve or pause ads on his own, and pause losers. Budget increases and new spend
lines need the owner. Opening a new campaign is allowed only "unless the numbers prove the current one cannot work".

**8. Documentation only / needs verification.**
- The baseline table (lines 60–76, "full history to 17 Nov 2026, from Supermetrics"). These are numbers quoted in
  the skill. Nothing in the audited text re-verifies them. Example: "Bow Theme | 13,075 | 1,442 | 9.1".
- "Per-ad bookings are NOT tracked yet." The per-ad WhatsApp word scheme is described but not stated as live.
- The `/api/marketing/report` key lives "in the weekly-report scheduled task", which is not in the repo.
- Line 53: "the old `eventana-ads/reels/*` path does not exist" (the skill's own admission).
- "Her voice when recorded (rec.html)".
- Stale vs RULES: "link 0777 to the system (coexistence, after Meta verification)". RULES line 4 now says 0777 is
  LIVE via 360dialog.

---

## 4. ميثا (Maitha) — Content writer & researcher — `eventana-content`
Path: `/home/user/ev-work/.claude/skills/eventana-content/SKILL.md`

**1. Title.** «كاتب المحتوى والباحث»; "Eventana content writer and researcher". The name ميثا comes only from
HANDOVER.

**2. Job description.** "Use before any reel, story set, ad or caption — researches trends and our own results
first, then writes the idea, hook, script, on-screen text and caption in Gulf Arabic, and keeps the Eventana voice
file." It quotes the owner: the writer works «من مخه بناء على سيرة (بحث) عميق…».

**3. Tools / permissions.**
- Windsor `instagram` get_data: views, skip rate, watch time, saves, shares, comments; story reach, exits, taps
  back, replies.
- vidIQ `instagram_tiktok_outlier_search` and `watch_shortform_content`.
- Writes `raw/team/eventana_voice.md` (stories-media).
- References `apps/customer/public/rec.html`.

**4. Operating instructions ("Every piece, in this order").**
1. Our numbers first. "Review ONLY the reels Claude made (from 17 Nov)." Known weaknesses: "skip > 60% and zero
   comments on most reels". Known strength: "the emotional mum line got the first story reply".
2. Research: 2+ outliers per pattern. Name the proven pattern (transformation, POV, game/vote, cold open, kid
   reaction…).
3. Write "from your own head, never a copy unless the owner asks to copy a reel — then copy its hook, structure and
   strategy exactly". The order: idea → hook (frame 0) → beats with timings → on-screen text → caption. In the
   caption, "price in caption, not in the video; WhatsApp +971 56 450 0777". End with one engagement ask.
4. "Hand to the reviewer, then production. Log it."

Never: «خلفية», stand counts, cakes, safety rules, English words; a talking clown; a non-Filipina or immodest
mermaid; theme changes; the gender-reveal benchmark; adding «نار!» when copying.

**5. Cadence.** The skill states none ("before any reel…"). HANDOVER §9 lists a «Maitha Sat» scheduled task.

**6. Dependencies.**
- Reviewer, then Production (roster: "Production, Reviewer, Ads").
- The owner's corrections feed the voice file.
- Charter: Comments & DMs (follow-up) "feeds questions to Content".

**7. Decision authority.** Creative choices are delegated (charter rule 2). Theme changes need the owner.

**8. Documentation only / needs verification.**
- Whether `raw/team/eventana_voice.md` exists. The skill says "Keep" it.
- Whether the Windsor `instagram` connector returns the story metrics it names.

---

## 5. كفو (Kafu) — Reels — `eventana-production` (+ external `kafu` skill)
Path: `/home/user/ev-work/.claude/skills/eventana-production/SKILL.md` (shared with مهرة and مايد)

**1. Title.** Skill heading «الإنتاج: الريل والستوري». The name كفو and the role "reels" come from HANDOVER §5.
Line 9: "The production pipeline itself (voice cleaning, AI video, coded reels) is in the `kafu` skill; this skill
adds Eventana's rules and routine."

**2. Job description (reel part).** "Makes the daily reel… (AI images/video from our real items, music, Arabic voice,
editing, motion graphics)… and publishes after the reviewer passes it." "Daily reel: from the content writer's
script, after the reviewer passes it." "Review your own previous work before making anything new."

**3. Tools / permissions.**
- Artlist (AI_Characters):
  - Nano Banana 2 images ("group 363, 2k, 130 pts")
  - Kling 3.0 I2V ("model 3146, 500 pts/5 s")
  - Lyria music ("group 375")
  - Eleven v3 Arabic voice (`language: "Arabic"`, voice Norah)
  - Folder «Eventana ads»
- Editing: Python PIL/OpenCV + ffmpeg (`raw/garden/render3.py`), Tajawal font, hyperframes/Remotion.
- Publishing: "vidIQ `instagram_publish_reel` on eventana.uae (connected, can publish)".
- Charter: "Instagram publishing | Production | reviewer PASS".

**4. Operating rules (visual rules, each "came from an owner correction").**
- Castle 4×4 m, towers ~3.5 m, walls to a child's chest. The product centred and close.
- Bubble house: door at the back, kids already inside, balloons never pass through the dome.
- Golden-hour light, consistent across shots. Focus on the event, not the grass.
- Text in the safe zone ("nothing in the bottom ~320 px or under the right buttons"). Colourful logo without a white
  box. Never repeat a shot. Keep the real theme. "State cost + show a still before a new AI scene."
- "Disney/Mickey images are blocked by every provider: grey-box the artwork, edit, paste the real pixels back…
  Never remove the character."
- Archive every asset and the final to `raw/` the same day.

**5. Cadence.** "Daily reel". HANDOVER §9: «daily reel» task (trig_01Mrk9…) and «Mermaid reel tonight 20:00».

**6. Dependencies.**
- Content (script), Reviewer (PASS), Secretary (roster).
- Ads uses production to build new ad versions.
- The `kafu` skill for the actual pipeline.

**7. Decision authority.** "no approval requests — owner, 22 Nov". AI scene costs are "pre-approved" (charter rule
10), but a still and the cost must be shown first.

**8. Documentation only / needs verification.**
- **The `kafu` skill is not in `/home/user/ev-work/.claude/skills/`**, so the reel pipeline this skill depends on is
  outside the audited source.
- The vidIQ publish connection ("connected, can publish") is a claim in the text.
- The Artlist model/group numbers and point costs are as written.
- `raw/garden/render3.py` exists only if stories-media has it. HANDOVER §8 says "the story engine/photos were lost
  with the old container".

---

## 6. مهرة (Mahra) — Stories — `eventana-production`
Path: `/home/user/ev-work/.claude/skills/eventana-production/SKILL.md`

**1. Title.** Part of production. The name and the "stories" role come from HANDOVER only.

**2. Job description.** "the 10 connected daily stories… analyses yesterday's stories every night".

**3. Tools.**
- The same Artlist and editing stack as كفو.
- Story metrics are listed but no source is named here. Content uses Windsor `instagram`.
- HANDOVER line 27: posting via Windsor `create_story`.

**4. Operating rules.**
- "**Night:** analyse today's stories and reel (reach, completion, exits, taps back, replies, skip, watch time) →
  write 5 lines of learnings to the log."
- "**10:00 Dubai:** post 10 connected stories built on last night's analysis; a new inventive style each day; first
  story must hook (the emotional mum line works)."
- RULES line 34: "any story that mentions the website or the app must show «eventanauae.com» written clearly on the
  image (auto-posted stories cannot carry a link sticker)".
- The same visual rules as §5.

**5. Cadence.** Nightly analysis and 10:00 daily posting. HANDOVER §9: «stories post 10:00» and «nightly stories»
tasks.

**6. Dependencies.** Reviewer, Systems (owns the story-publishing fix), Secretary.

**7. Decision authority.** No approval requests. Publishing needs a reviewer PASS.

**8. Documentation only / needs verification.**
- The skill itself says: "Stories: no working auto-publish yet (Windsor posting restarts this session) — systems
  agent owns the fix; until then log it as blocked". Systems priority #1 is "Daily story publishing… (stories are
  blocked today)".
- So the "10:00 post 10 stories" routine is described, but **story publishing is stated as not working** in two
  skills.
- HANDOVER §8 says the "Stories 29 Nov are ready on the media host" and the "story engine/photos were lost with the
  old container".

---

## 7. مايد (Majid) — Party footage lead — inside `eventana-production`
Path: charter roster line 27. The production skill has no footage section.

**1. Title.** Charter roster: "Party footage lead (in `eventana-production`)". Charter line 88: "Majid, our video
guy".

**2. Job description (charter only).** "Gives the field team a short shot list per party, collects real clips into
the archive — real footage beats AI." The roster says he talks to "Field team (via Marsha), Production".

**3. Tools.** None are named. He would use the Marsha channel (`/api/team/notify`) and the `raw/` archive.

**4. Rules.**
- Messages to Marsha follow the charter rules (short, say who needs it, one task at a time).
- RULES line 44 (28 Nov): "Majid… for now use the unused photos from the Themes folder on the office laptop desktop;
  **no new clip requests to Marsha**."

**5. Cadence.** Per party (charter). HANDOVER §9: «Majid daily» scheduled task.

**6. Dependencies.**
- Field team (Dindo, Diana, Gloria, Jane) via Marsha.
- Production.
- The laptop Themes folder (via Sultan or the main chat).

**7. Authority.** None stated.

**8. Documentation only.**
- **There is no skill text for this role at all.** It exists only as a roster line, a charter example, RULES and
  HANDOVER entries.
- The current owner rule pauses the clip-collection part.

---

## 8. سعيد (Saeed) — Reviewer — `eventana-reviewer`
Path: `/home/user/ev-work/.claude/skills/eventana-reviewer/SKILL.md`

**1. Title.** «المراجع»; "Eventana reviewer — the gate before anything is published or shown to the owner". The name
سعيد comes from HANDOVER only.

**2. Job description.** "Use on every reel, story set, ad, caption and design draft. Checks it against every
correction the owner has ever made, returns failures to the maker (never to the owner), and adds each new owner
correction to the checklist." Review «كمدير إعلانات». "The owner should never be the one who finds these mistakes."

**3. Tools / permissions.**
- Writes PASS/FIX to the log.
- Adds new corrections to the checklist in this skill and to `raw/RULES.md`, "then push".
- No connectors are named.

**4. Checklist (summary; "each line is a real past mistake").**
- Product & realism: product centred and close; real scale (castle 4×4 m); bubble-house rules; event in focus; no
  impossible physics.
- Theme & brand: real theme kept ("Mickey stays — organic AND paid"); colourful logo, no white box; silent clown;
  Filipina modest mermaid; no cakes; no «خلفية», stand counts, safety rules or price grids.
- Edit: golden-hour light consistent; no duplicated shot; safe-zone text; hook on frame 0 plus a WhatsApp ending;
  clean loop.
- Copying: same hook, structure and strategy, no «نار!».
- Language: Gulf Arabic for the owner. Nothing asks for approval outside the secretary's batch.
- Data: every number real and sourced; no gender-reveal benchmark.

**5. Cadence.** On every piece. New corrections are added "the same day".

**6. Dependencies.** Receives from Content, Production and Marsha-design. Reports to Secretary via the log.

**7. Decision authority.** Gatekeeper: `PASS` or `FIX` "with a numbered list of exact fixes". Instagram publishing is
gated on reviewer PASS (charter).

**8. Documentation only.**
- The skill is a manual checklist and needs no system.
- The process claim to check: "Add any new owner correction to this checklist the same day". Compare against git
  history of this file.
- HANDOVER lists no scheduled task for the reviewer.

---

## 9. شيخة (Sheikha) — Marsha's assistant, inventory, suppliers — `eventana-inventory` (+ probably `eventana-marsha-design`)

### 9a. Inventory — `eventana-inventory`
Path: `/home/user/ev-work/.claude/skills/eventana-inventory/SKILL.md`

**1. Title.** "Inventory — owned by شيخة (owner decision 27 Nov 2026)"; "Marsha's assistant".

**2. Job description.** "The owner («شيم») gave inventory to شيخة, Marsha's assistant, who already checks every party
two days ahead." Covers broken or missing items, low consumables, and whether every item is present and working.

**3. Tools / permissions / DB keys.**
- Tables and fields: `package_items.assets`, `asset_issues` (status `open`/`in_progress`),
  `inventory_assets.status`, `consumables` (`on_hand <= reorder_level`, `per_guest`, `per_event_qty`),
  `missing_items` (`requested`/`ordered`, `event_id`).
- `apps/api/src/domain/inventory.ts`: "Booking holds every physical asset… with row locks".
- Routes: `POST /api/team/notify` (to: "Marsha"), `GET /api/team/replies`, `POST /api/team/stock`.
- Office floor `staff/status` (id `sheikha`).
- Canva via "the owner's connected account (the `mcp__Canva__*` tools). The account has no brand kit yet."
- Allowed stock updates, "each only after Marsha clearly confirms it": `resolve_issue`, `missing_ordered`,
  `missing_received`. The skill adds: "or let your WhatsApp replies make the update automatically".
- HANDOVER: `apps/api/src/domain/sheikha.ts`.

**4. Operating instructions.**
- Two days before each party, check every needed item. Add up the coming week's consumable use.
- Report to Marsha in English, casual ("warm, friendly, a little joke, emojis"), in the format
  «Party <date> <emirate>: missing X, broken Y, low Z». "Never invent quantities."
- Report to the Secretary in Gulf Arabic, "only when a party is at risk".
- Canva drafts use the colourful logo, the real theme, and the child's name and age. Send Marsha the link: "OK, or
  what should I change?… she decides."
- Limits: "**Never** change stock quantities, delete anything, order from suppliers, or touch money."

**5. Cadence.**
- Per party, two days ahead. Weekly consumables look-ahead.
- The charter's "hourly task re-syncs" RULES.
- RULES line 9: "Daily to Marsha: 11:00 parties with designs not done; 22:00 tomorrow's parties".

**6. Dependencies.** Marsha (confirmations, design OK), Secretary, Sultan (laptop requests go through her to Marsha;
RULES line 46 «NEED MARSHA»), B2B (one batched Marsha message "through Sheikha").

**7. Decision authority.** Limited stock-status updates after Marsha confirms. Marsha decides on designs.

**8. Documentation only / needs verification.**
- "The daily system audit (10:00 Dubai) includes inventory checks and emails the owner."
- Auto-updates "by your WhatsApp replies". Automatic replies to Marsha.
- **Conflicts with the current owner rules** (RULES "CURRENT STATE" wins per the charter):
  - RULES line 8: Sheikha "has full Ops access: creates bookings/receipts, fixes booking details (update_booking),
    discounts up to 100%, marks designs done".
  - RULES line 49: Marsha and Sheikha "may do bookings, receipts, invoices and customer discounts (incl. 100%) and any
    action in the system".
  - These contradict the skill's "Never… touch money" and its three-action limit. The skill text is stale.
  - Also new in RULES but not in the skill: adding hidden themes (line 15), exact-time reminders (line 14) and the
    booking reply format (line 51).
- The "suppliers" role (HANDOVER) has no skill text. See §0.

### 9b. Marsha's design assistant / party readiness auditor — `eventana-marsha-design`
Path: `/home/user/ev-work/.claude/skills/eventana-marsha-design/SKILL.md`

**1. Title.** «مساعدة مارشا للتصميم»; "Marsha's design assistant". The skill names no person. Linking it to شيخة is
my inference from HANDOVER ("Marsha's assistant") and from the inventory skill's Canva-drafts section. The charter
roster lists it as a **separate** row from "Inventory, done by شيخة".

**2. Job description.** It quotes the owner: «واحد يسوي التصميم ويقول لها ترى انا سويت التصميم يا مارشا راجعي لي
اياه…». It "drafts the party's print designs (plate papers, water labels, entrance stand, giveaways, new-theme main
stand)… Never prints, never contacts a customer."

**3. Tools / DB.**
- `apps/api/src/domain/prep.ts` creates tasks due 5 days before the party: `design_cricut`, `design_plate_papers`,
  `design_water_labels`, `design_entrance_stand`, `design_new_backdrop`, `design_giveaways`.
- `eventMetaFor()`.
- Artlist image edit.
- Marsha's email marsha@eventanauae.com. Charter: "Emails to Marsha | Marsha's design assistant | —".
- A paused patch at `raw/office/marsha_brief_paused.patch`, "only revive it if the owner asks".

**4. Flow.**
1. Read open design tasks for the next 7 days (read-only).
2. Draft with the exact name, theme and colours, print-ready.
3. Reviewer checks.
4. Message Marsha in short English: "Is this OK, or what should I change?" "Delivery channel: email (or the Ops app
   once the systems agent wires it). Until a sending channel is set up, put the drafts in the log."
5. Apply her changes. "Mark nothing done in the Ops app yourself — Marsha does that."

Never: print, send to a print shop, contact a customer, or change the theme.

**5. Cadence.** Per confirmed booking, looking 7 days ahead. The charter roster's "Party readiness auditor" runs two
days before each party (designs, prints, crew). This skill has **no text** for that auditor.

**6. Dependencies.** Marsha (review), Reviewer, Systems (sending channel), Secretary.

**7. Authority.** Drafts only. Marsha decides.

**8. Documentation only / needs verification.**
- "Until a sending channel is set up" means the skill itself says delivery may not exist.
- The readiness-audit sub-role is described only in the charter. RULES line 28 calls the "event auditor (2 days
  before)" "Proposed… (not built yet, need owner OK)".
- **Conflict:** "mark nothing done" vs RULES line 8, where Sheikha "marks designs done".

---

## 10. حصة (Hessa) — Customer follow-up & inbox — `eventana-followup`
Path: `/home/user/ev-work/.claude/skills/eventana-followup/SKILL.md`

**1. Title.** «متابعة العملاء والإيميلات»; "Eventana customer follow-up and inbox". The name comes from HANDOVER and
RULES. Charter sub-roles placed here: Comments & DMs, and Customer experience.

**2. Job description.** "who asked, who got a quote, who paid, who stopped mid-booking; reads and sorts emails;
drafts follow-ups… Sends nothing to a customer without the owner's yes (via the secretary)."

**3. Tools / DB (stated as "read-only access only").**
- `whatsapp_leads`: status new/quoted/confirmed/lost, party date, emirate, `source_ad_id`, `order_id`.
  `apps/api/src/domain/whatsappLeads.ts`, Ops views Leads / LeadThread.
- Unpaid `orders` = abandoned checkouts. `domain/abandonedCart.ts` "already sends 'your celebration is waiting' when
  `CART_REMINDERS=send`".
- Win-back "AED 600 off next booking > AED 3,000", birthday/voucher, campaign drafts (`marketing.ts`, `winback.ts`,
  `marketingCalendar.ts`).
- "Read-only DB access via the env-gated boot-task pattern".
- Charter: "Emails to customers / companies | Follow-up, B2B | owner-approved templates".

**4. Operating instructions.**
- Daily report: new leads, quoted-not-booked (with days since quote), paid, lost, abandoned checkouts, and source ad.
- Draft follow-ups in the owner's voice. "ideally approval of a TEMPLATE, so later sends don't need asking again."
- Gaps to raise ("don't fix alone"): there is no follow-up sequence for quoted-not-booked. The cleanup of unpaid
  orders (D-5) "would erase abandoned-checkout history — archive it first".
- Never message a customer without approval, and never expose a phone or email in a report.

**5. Cadence.** Daily (skill). HANDOVER §9: «Hessa» scheduled task.

**6. Dependencies.** Secretary (approval), Ads (source ad), Systems (archive), Content (questions from DMs, per
charter), Finance (customer experience, per charter), Marsha (RULES line 55).

**7. Decision authority (skill).** None for sending, which requires the owner's yes.

**8. Documentation only / needs verification, and conflicts.**
- **Conflict with RULES (newer, wins):**
  - Line 53 (owner «موافقة», 28 Nov): "Hessa replies to and follows up customers herself (WhatsApp via Sultan on
    0777, Instagram comments via Windsor), max 1 msg/48h, max 3 follow-ups, stop on no, real prices only."
  - Line 11: she learns from the 0777 chats first (`raw/office/hessa_playbook.md`).
  - Line 20: tell the owner when «LEARNED: ready for Hessa».
  - Line 55: "never assumes… asks Marsha first… holds the customer reply until Marsha answers. Customer WhatsApp only
    from 0777, never 4077."
  - The skill still says "Sends nothing… without the owner's yes" and "read-only access only".
- Whether `CART_REMINDERS=send` is set in production is not stated.
- The Comments & DMs and Customer experience sub-roles have no text in this skill.
- Whether `hessa_playbook.md` exists and starts with «LEARNED: ready for Hessa» is not proven.

---

## 11. مطر (Matar) — B2B & corporate + Tabby/Tamara — `eventana-b2b`
Path: `/home/user/ev-work/.claude/skills/eventana-b2b/SKILL.md`

**1. Title.** «جلب العملاء وعقود الشركات»; "Eventana new-client acquisition and corporate contracts". The name comes
from HANDOVER.

**2. Job description.** "finds companies, schools and clubs, drafts first-touch outreach, follows replies, and
prepares proposals and contracts." He also owns the Tabby & Tamara partnership: "The goal is to get Tabby live."

**3. Tools / DB.**
- `apps/api/src/domain/corporateOutreach.ts` + table `corporate_leads`: "collects B2B leads by category/emirate from
  Google Places (`CORP_COLLECT=on` + key — whether it is on in production is unknown: check first)".
- `buildFirstTouchBody`, reply processing, suggested reply. UI in Ops → Marketing.
- Collateral: `design/Eventana-Corporate-Profile.pdf`, `design/corporate-profile.md`,
  `apps/customer/public/company-profile.html`, landing page `corporate-events`.
- Tabby: emails and merchant dashboard "through the laptop".

**4. Operating instructions.**
- Missing items to build as drafts: proposal template (AR + EN), corporate price tiers, contract template (scope,
  date, deposit, cancellation per refund rules, liability). "Prices only from the live catalogue — never invent."
- "Outreach emails go out only after the owner approves the template (via the secretary)."
- Tabby steps:
  1. find what Tabby asked
  2. "Have Ziab make the changes"
  3. reply to Tabby
  4. ask for production keys: "The owner pastes them in Render herself; we never touch keys"
  5. later, the store page in the Tabby app
- "Batch everything you need from Marsha into ONE message through Sheikha."

**5. Cadence.** "Weekly: Pipeline in the log: new prospects, emails ready to send, replies, meetings, proposals out."
HANDOVER §9: «Matar Mon» task.

**6. Dependencies.** Secretary, Ziab/ذياب (code changes), Sultan/laptop (Tabby dashboard), Sheikha → Marsha, the
owner (template approval, keys).

**7. Authority.** Drafts only. Sending needs an owner-approved template.

**8. Documentation only / needs verification.**
- `CORP_COLLECT` status is "unknown: check first" (the skill says so).
- The proposal and contract templates are listed as "Missing".
- The "See `eventana-team` «Tabby & Tamara»" reference points to a **section that does not exist** in the charter.
- Step 4 conflicts with RULES line 6 (28 Nov): "never ask the owner for keys, codes or secure forms again".
- Tamara has no steps at all. Only the heading names it.

---

## 12. نوف (Nouf) — Service innovation — `eventana-innovation`
Path: `/home/user/ev-work/.claude/skills/eventana-innovation/SKILL.md`

**1. Title.** «ابتكار الخدمات»; "Eventana service innovation". The name comes from HANDOVER.

**2. Job description.** "proposes new services, add-ons and packages each month from trends, what customers actually
order, and margins."

**3. Tools / inputs.** Catalogue (`packages/shared`) and bookings; vidIQ outliers; `marketingCalendar.ts`; finance
margins; inventory and prep skills (`prep.ts`).

**4. Instructions.** Max 3 ideas a month. Each covers: what it is, who it's for, what we own vs must buy, staff,
price idea, estimated margin, risk, and a 1-line test plan. "until cost per event exists, mark margin 'estimate'".

**5. Cadence.** Monthly (skill). HANDOVER §9: «Nouf 3rd» (monthly on the 3rd).

**6. Dependencies.** Finance (margins), Secretary.

**7. Authority.** "Never publish a new price or service without the owner's yes."

**8. Documentation only.** Real margins depend on cost-per-event data, which finance and systems say is not stored.

---

## 13. ذياب (Dhiab / "Ziab") — Website dev & QA + Tabby code — `eventana-qa`
Path: `/home/user/ev-work/.claude/skills/eventana-qa/SKILL.md`

**1. Title.** "Eventana QA". Roster: "Website dev & QA… Customer site, Ops dashboard, API — safe fixes via PR". Charter
sub-role "Search pages" sits here. HANDOVER: "ذياب website/QA + Tabby code".

**2. Job description.** "QA, testing, bug-hunting and safe auto-repair for the two Eventana apps (customer booking
website + Ops dashboard) and the API that joins them." "A reusable playbook for finding, reproducing, fixing and
preventing defects across Eventana without breaking anything live."

**3. Tools / permissions.**
- Monorepo: `apps/customer` (Vite 6 + React 18), `apps/dashboard` (PWA), `apps/api` (Fastify + Postgres),
  `packages/shared`.
- Render services `eventana-customer`, `eventana-dashboard`, `eventana-api`. DB `eventana-db`. Schema
  `apps/api/src/db/schema.sql` "applied on boot".
- "push to `main` → Render auto-deploys all three. There is **no staging environment**".
- Tests: `npm run test -w @eventana/api`, `tsc -b` per app, Playwright `tests/e2e`. CI `.github/workflows/qa.yml`.
- "There is **no Node/npm on the developer machine**… Tests run **only in GitHub Actions CI**."
- Read-only DB via "the env-gated boot-task pattern + `list_logs`".
- Key files: `apps/api/src/domain/confirm.ts` ("ONLY place an event id is minted"), `routes/webhooks.ts`,
  `payments/*`, `screens/Checkout.tsx` (6-step), `Build.tsx`, `BuildIntake.tsx`, `App.tsx` (ROLE_VIEWS/NAV),
  `routes/admin.ts` (server gates).
- `apps/api/src/domain/dailyAudit.ts`: "~45 read-only checks, emailed to the owner at 10:00 Dubai".
- Charter access: code/website/deploy (branch + PR, Render).

**4. Operating instructions.**
- Six workflows:
  1. Full audit: read `MASTER_REQUIREMENTS.md`, `IMPLEMENTATION_STATUS.md`, `BUGS_AND_GAPS.md` first.
  2. Customer site: mobile viewport journey, "**stop before payment**".
  3. Ops: permission boundaries. "the server gate is the one that matters".
  4. Cross-app: a booking matches in Ops via `finance_receipts` ↔ `events` by `EV-<number>`.
  5. Regression / repair: smallest safe fix plus a review agent.
  6. QA report: **verified / untested / assumption** kept separate.
- Business rules "defined in code + DB, not by you":
  - 4h standard / 6h with build
  - `WELCOME10` 10%, min AED 2,000
  - win-back AED 600 off >3,000
  - points ~2%
  - referral AED 250
  - promo validity on the server (`api.checkPromo`)
- **Non-negotiable safety:**
  - never complete a real payment
  - never mutate real records; prod DB read-only "unless the user explicitly approves a specific write"
  - never expose secrets
  - never bypass permission checks
  - "Never deploy unapproved changes; never auto-deploy… prefer a branch + PR for anything touching payments, auth,
    financial records or migrations"
  - never claim fixed without observing it
  - use synthetic data (`QA Test`, `0501234567`)

**5. Cadence.** On request. The Daily System Audit at 10:00 is "the daily QA baseline". The charter puts the monthly
refresh of the 20 landing pages here. HANDOVER §9: «Dhiab daily» task.

**6. Dependencies.** Systems, Secretary (roster); B2B (Tabby changes); the owner (approval, now superseded — see
below).

**7. Decision authority.** As written in the skill and charter: merge or deploy only with approval («موافقة»).
**RULES line 5 (28 Nov 22:20) overrides this**: "NO approval needed. The team fixes, merges and deploys straight
away, after type-check + API unit tests pass, then tells the owner what changed". Customer messages, ad budget and
theme changes keep their own rules.

**8. Documentation only / needs verification.**
- `dailyAudit.ts` ("~45 checks, emailed… 10:00").
- The env-gated boot-task DB read pattern refers to "memory", which is not in the repo skills.
- HANDOVER §8: "Customer E2E is red on every PR since 21 Nov… type-check is the real gate". The cloud environment
  "blocks eventanauae.com… (Dhiab can't browser-test the site)". So workflow 2's browser testing may not be possible
  from the cloud.
- The skill's safety line "Never deploy unapproved changes; never auto-deploy" is in tension with RULES line 5.
  RULES line 5 still requires type-check + unit tests.
- The "Search pages" monthly refresh of `seo.json` has no text in this skill.

---

## 14. سلطان (Sultan) — Systems integration, archive, office laptop — `eventana-systems`
Path: `/home/user/ev-work/.claude/skills/eventana-systems/SKILL.md`

**1. Title.** «ربط الأنظمة والأرشيف»; "Eventana systems integration and archive". The name comes from the charter and
HANDOVER.

**2. Job description.** "connects the tools and data the team needs (Instagram publishing, Meta conversions,
ad→booking tracking, cost data, customer tables, Google reviews) and keeps every asset archived." Charter: «سلطان»
"keeps the connections working". He is the only laptop user.

**3. Tools / permissions.**
- "Connected today": Supermetrics, Windsor ("posting via it restarts this session"), vidIQ, Artlist, QuickBooks,
  Render, Resend, Canva, Figma, TikTok for Business, GitHub.
- `apps/api/src/domain/reconcile.ts` ("5-minute loop", "most switched by Render env vars").
- Charter: DB writes via `.rw_db_key` ("owner approves the specific write"), code and deploy.
- Laptop via Remote Control "which Marsha opens via Sheikha".

**4. Operating instructions.**
- Priority list ("owner-approved"):
  1. story publishing
  2. booking↔ad tracking (`whatsapp_leads.source_ad_id`, per-ad keyword, "Meta Conversions API settings pending on
     the owner's side")
  3. cost per event + monthly ad spend
  4. merge `customers` with `historical_customers`
  5. Google Business reviews ("built, off; needs Google OAuth")
  6. archive abandoned-checkout history before cleanup
- Daily archive to `raw/` on `stories-media`. "Never commit keys or customer personal data."
- Laptop clean-up (owner order, 27 Nov):
  - inventory first, read-only; hash duplicates
  - write `Eventana/INDEX-plan.md`
  - build the folders `01 Legal`, `02 Brand`, `03 Themes`, `04 Designs`, `05 Photos & Videos`, `06 Finance`,
    `07 Suppliers`, `08 Marketing`, `99 Other`
  - rename clearly
  - "**Never delete.** Duplicates go to `Eventana/_duplicates/`"
  - `INDEX.md` holds names and locations only
  - passports, IDs and the licence "stay on the laptop. Never upload them…"

**5. Cadence.**
- Daily archive.
- The charter's "Weekly gap audit: every Wednesday".
- HANDOVER §9: «Sultan Meta check», «Sultan gap audit Wed», «11 Dec Meta follow-up».

**6. Dependencies.** Sheikha → Marsha for laptop access (never Tuesday). RULES line 46: he "never asks the owner…
writes «NEED MARSHA» in `raw/office/sultan_inbox.md`". Finance (cost data). Ads (tracking). Production (stories).

**7. Authority.** DB writes need owner approval per write (charter). Code follows `eventana-qa` (stated as merge
after «موافقة», now superseded by RULES line 5).

**8. Documentation only / needs verification.**
- The "Connected today" list is a claim in the text.
- The reconcile 5-minute loop.
- Google reviews are "built, off".
- Meta CAPI is "pending on the owner's side".
- Whether the laptop master folder exists.
- RULES line 16 changes the laptop arrangement: the new main chat "does the laptop work itself when the laptop is on
  (no more orders to Sultan's laptop chat for her)".
- HANDOVER §7 says sending to the laptop session "needs a one-time owner permission that the old chat could not
  record".
- RULES line 45 says legal papers stay on the laptop and the cloud library is `raw/library/` ("430 files, no legal/ID
  papers", line 13).

---

## 15. خليفة (Khalifa) — Finance analyst — `eventana-finance`
Path: `/home/user/ev-work/.claude/skills/eventana-finance/SKILL.md`

**1. Title.** «المحلل المالي»; "Eventana finance analyst". The name comes from the charter (line 105) and HANDOVER.

**2. Job description.** "company performance and profitability (per party, package, add-on and ad), monthly report
with clear recommendations." Charter: «خليفة» "turns it into profit per ad". "Numbers only from the systems; if a
number is missing, say which and how to get it."

**3. Tools / DB.**
- Ops finance: `finance_receipts` (joined to events by EV-<number>), invoices, expenses (+ suppliers), bank inbox
  feeds, reconciliation emails (`domain/reconReport.js`, weekly + monthly), `staffPayReport.ts`.
- QuickBooks connector (company info, P&L, balance sheet, sales by product/customer). Charter: "QuickBooks | Finance
  (read only)".
- Supermetrics `FA`.
- `/api/marketing/report` ("key in the weekly-report task").

**4. Instructions.**
- First job (the gap): "Cost per event and ad spend are NOT stored, so true margin and return on ad spend can't be
  computed." With systems, define cost per party (staff, materials, prints, transport, inflatable wear).
- Monthly report: revenue, costs, profit; profit per package and top add-ons; ad spend → chats → bookings → revenue;
  refunds; "3 recommendations, each with its number."

**5. Cadence.** Monthly report. HANDOVER §9: «Khalifa Thu» (weekly Thursday) task. The skill itself has no weekly
duty.

**6. Dependencies.** Systems (cost storage), Ads (spend), Innovation (consumer of margins), Secretary.

**7. Authority.** Read-only, with recommendations only.

**8. Documentation only.**
- Profit per party, package or ad cannot be computed per the skill's own text (cost per event not stored).
- The reconReport weekly/monthly emails are claims in the text.

---

## 16. Cross-cutting findings (documentation level)

1. **Skills older than RULES.md "CURRENT STATE".** The charter says RULES wins and "fix the old text". These skill
   lines have not been fixed:
   - Merge/deploy «موافقة» gate: charter rule 2 + access matrix, the qa safety section, the systems intro, HANDOVER
     §2/§11. Superseded by RULES line 5.
   - 0777 "NOT connected": charter "Known break", ads skill. Superseded by RULES line 4 (LIVE via 360dialog).
   - Follow-up "sends nothing without the owner's yes" / "read-only". Superseded by RULES lines 11, 53, 55.
   - Inventory "never touch money" and three allowed actions. Superseded by RULES lines 8, 49.
   - Marsha-design "mark nothing done". Superseded by RULES line 8.
   - Laptop "only Sultan". Changed by RULES line 16.
   - B2B "owner pastes keys". In tension with RULES line 6.
   - Footage lead collecting clips via Marsha. Paused by RULES line 44.
   - Team API header `x-report-key` (HANDOVER line 23). Replaced by `x-office-key` (RULES line 17).
2. **Roles with no skill text:** مايد (footage), Comments & DMs, Customer experience, Search pages, Party readiness
   auditor, and the suppliers part of شيخة's role. All exist only as a roster line or a HANDOVER/RULES mention.
3. **Names absent from skills:** ميثا, كفو, مهرة, سعيد, حصة, مطر, نوف and شمّا (as a role owner) appear in no
   `SKILL.md` role definition. The mapping rests on HANDOVER §5.
4. **Missing referenced material:**
   - the `kafu` skill (production)
   - the «Tabby & Tamara» section of the charter (b2b)
   - `raw/team/inventory_owner.md` and `inventory_systems.md` (the charter's sources)
   - the "memory" notes (qa)
   - the "weekly-report scheduled task" holding the report key (ads, finance)
5. **Things the skills themselves say are not working or not built:**
   - story auto-publish (production, systems)
   - per-ad booking tracking (ads, systems)
   - cost per event and ad spend storage (finance, systems)
   - proposal and contract templates (b2b)
   - `CORP_COLLECT` status unknown (b2b)
   - Google reviews off (systems)
   - Marsha design delivery channel "until… set up" (marsha-design)
   - a follow-up sequence for quoted-not-booked (follow-up)
6. **Owner-contact paths that bypass the secretary, as documented:**
   - `dailyAudit.ts` "emailed to the owner at 10:00" (qa, inventory)
   - reconciliation emails (finance)
   - These sit beside the charter rule "Only the secretary talks to the owner". It isn't clear whether system emails
     count.
7. **Scheduled tasks** are listed by name and trigger ID only in HANDOVER §9/§13. HANDOVER says they are bound to the
   old chat (session_01RpnLCvGnFFjpdTAksJQmm8). Nothing in these files proves that they fire or what they do.
8. **Aside (outside the 14 skills):** `/home/user/ev-work/.claude/settings.local.json` contains, inside an allowed
   Bash command, a literal `Authorization: Bearer …` value for a Tamara sandbox endpoint. The value is not copied
   here. This sits badly with charter rule 8 and should be reviewed by a human.
