# Eventana Virtual Office: Infrastructure Recovery Plan (for owner approval)
**Date:** 28/29 Nov 2026. **Owner task #21** (design), with #19–#26 for the other parts. **Technical lead:** سلطان. **QA:** ذياب. **Coordination and reporting:** شمّا.
**Basis:** the audit of 28 Nov (`raw/office/audit/2026-11-28_virtual_office_audit.md`) and the systems review (`raw/office/audit/2026-11-28_مراجعة_الأنظمة_والواتساب.md`).
**Principle:** repair and extend what exists. The Render API, the Postgres DB, Ops, the Virtual Office page, the skills, the rules and every employee stay. Nothing is rebuilt from scratch.
**What this document is:** a plan. Items in §1.1 are already being fixed (small, safe, under the owner's "deploy without approval" rule). Everything in §2–§8 waits for the owner's «موافقة».

---

## 1. Priority 1: Security

### 1.1 Fixing now (PR #132, safe, no behaviour change)
| # | Vulnerability | Fix | Status |
|---|---|---|---|
| S1 | The 360dialog webhook token is printed in Render request logs | The request-log serializer masks the token in `/api/webhooks/360dialog/<token>`, plus `token`, `key`, `secret`, `signature` and `api_key` query values | In PR #132 |
| S2 | Token rotation (the old token was visible in the logs) | The API accepts both the old and the new hash. Then the 360dialog webhook is re-pointed to the new token through its API, the inbound flow is verified, and a follow-up PR removes the old hash | Step 1 in PR #132 |
| S3 | `.claude/settings.local.json` in the repo holds a Tamara **sandbox** bearer token | The file is untracked and git-ignored. **It is still in git history, so the token must be rotated in the Tamara dashboard.** | Untracked in PR #132. The rotation is an owner/Marsha step: one click in Tamara |

### 1.2 Needs approval (changes access behaviour)
| # | Vulnerability | Proposed fix | Risk of the fix | Effort |
|---|---|---|---|---|
| S4 | The marketing-report key also unlocks every team write route | Split the permissions: the report key keeps read-only routes, and only office keys can write | The weekly marketing-report job must keep working; tested first | 2 h |
| S5 | No role-based access on team routes (every key can do everything) | Per-key scopes in `ai_team_keys`: `read`, `notify`, `ops-write`, `admin`. Each employee job gets the smallest scope it needs. Learned keys can be revoked. | Low, done in steps | 1 day |
| S6 | Customer data goes to the model: Sheikha's `lookups()` sends customer names, phones and emails to Anthropic | Send only what the reply needs: the first name and the last 4 digits of the phone, unless a booking action needs the full record | Sheikha must still be able to create bookings, so the full record is passed only when a create/update action is taken | 0.5 day |
| S7 | Full phone numbers in logs; no message retention limit; no opt-out handling | Mask phones in logs to the last 4 digits; set a retention policy (owner decision: for example 24 months); treat "stop" as an opt-out in Hessa's flow | Policy decision | 0.5 day plus a decision |
| S8 | Keys exist only inside chat containers (`/root/.office_sync_key`) | All runtime secrets live in Render env vars or the DB key table (SHA only); chats use the network-secret proxy. No key in any file. | None | Part of Phase 1 |

**Security acceptance criteria:**
- A log search for the webhook path shows `[redacted]`.
- After rotation, the old token returns 404.
- Inbound 0777 messages still arrive.
- The Tamara sandbox key is rotated.
- The report key returns 401 on write routes.
- Every team key has a scope.
- No customer email or full phone number appears in model prompts except for booking actions.

---

## 2. Priority 2: Reliable 24/7 architecture

### 2.1 Why the current design fails
- **One overloaded chat:** 20 tasks fire into one long chat. When it restarts or is busy, tasks queue up or are lost (stories 2 h late, nothing posted 22–26 Nov).
- **No monitoring:** nothing checks that a run produced its deliverable.
- **Memory is lost:** memory and tools sat inside a container that was wiped.
- **High cost:** every turn re-reads about 3 million cached tokens of chat history (Priority 7).
- **Platform limit:** a chat with computer access cannot receive scheduled runs (ACCESS_DENIED, verified), and new-session tasks get no connectors (verified twice). **This limit is not bypassed.** The new design moves the work out of chats.

### 2.2 Proposed design: the "Eventana Runner", inside the existing Render API and Postgres
```
            ┌───────────── existing Render web service (eventana-api) ─────────────┐
  cron ───▶ │  Scheduler (existing 5-min sweep) ──▶ ai_runs queue (Postgres)        │
  events ─▶ │  (WhatsApp in, booking made, payment, owner task) ──▶ ai_runs queue   │
            │  Worker: claims runs with SELECT … FOR UPDATE SKIP LOCKED             │
            │    ├─ deterministic jobs (plain code, no AI)                          │
            │    └─ AI jobs: Claude Messages API + tools (our own TypeScript code)  │
            │  Watchdog: missed / stuck / failed → retry → escalate (Shamma)        │
            └───────────────────────────────────────────────────────────────────────┘
   heavy media jobs (story & reel rendering) ──▶ GitHub Actions runner (ffmpeg, Python, Playwright),
   triggered by the Runner, results written back to ai_runs
```
- **Tables** (new, added next to the existing ones; nothing existing is changed):
  - `ai_jobs`: one row per employee job. Columns: employee, schedule or event trigger, model, effort, prompt file, tool list, timeout, max retries, dependencies, scope.
  - `ai_runs`: one row per execution. It carries every Priority-4 field (§4).
  - `ai_memory`: per-employee durable memory (lessons, playbooks). It is mirrored nightly to `raw/` on stories-media, so files stay readable.
  - `ai_costs`: tokens and USD per run, from the API `usage` fields.
- **Scheduling and events:** the existing 5-minute sweep enqueues due runs. Events (a new WhatsApp lead, a booking created, a task assigned) enqueue runs directly.
- **Duplicate prevention:** a unique key on (job, scheduled_for), plus an idempotency key on every outward action. A story or post is checked against the Instagram API before posting.
- **Parallel processing:** at most 3 AI runs at once, and 1 per employee.
- **Timeouts and retries:** each run has a hard timeout. On failure it retries 2 times with backoff, then escalates. After a Render restart, runs stuck in `running` past their timeout are re-queued.
- **Dependencies:** for example, Kafu's post waits for Saeed's QA PASS, and Shamma's 17:25 meeting waits for the 17:12 sync.
- **Persistent memory and files:** Postgres is the source of truth, mirrored to git. Media is stored on the existing stories-media host.
- **Cost monitoring:** every run stores its tokens and USD. There is a daily ceiling per employee and a monthly ceiling for the office. When a ceiling is hit, the job pauses and Shamma tells the owner.
- **Escalation:** failures and blocks become owner-task rows (the protocol is already live), and Shamma sends one short WhatsApp.

### 2.3 Why this option (alternatives considered)
| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **A. Runner in the existing Render API + Claude Messages API** (recommended for most jobs) | Reuses Render, the DB and the existing code. Runs 24/7 without any chat. Cheapest. Full logs and control | We write and maintain the harness: about 1–2 weeks of work | **Recommended** |
| B. Claude Managed Agents scheduled deployments | Anthropic hosts the agent loop and a sandbox; native scheduling | Beta. Bills session runtime on top of tokens. Credentials go in a vault. Our data lives in Render anyway | Optional later, for heavy creative jobs only |
| C. Keep the chat-based scheduled tasks | Nothing to build | This is what failed; costly; can't be monitored properly | Interim only, until each job is migrated |

### 2.4 What genuinely needs a human or the laptop
| Need | Why | Who |
|---|---|---|
| Logins, payments, Meta business verification, Tamara/Tabby dashboards, Azure | The platforms require a person; we never type passwords or card details | Owner or Marsha, once |
| One-time API credentials for the Runner: Windsor (Instagram/ads read and post) or Meta Graph tokens | Render can't use claude.ai connectors | **Owner, once, through a secure form.** This is the only "code" the plan needs. It can be skipped by keeping the Instagram jobs in chat tasks |
| Legal documents (licence, IDs) | Stay on the laptop by owner rule | Owner |
| **Sending from 0777**: today done on the laptop with WhatsApp Web | **Can move to the cloud:** 360dialog coexistence lets the API send from 0777 within the 24 h window or with approved templates | Code change, Phase 4. This removes the laptop dependency for customer messages |

---

## 3. Priority 3: Employee recovery (one by one)
| Employee | Problem (from the audit) | Fix | Done when (acceptance) |
|---|---|---|---|
| مهرة | The story engine was lost with a container | Rebuild the engine in git (`tools/stories/` on main). Render stories in GitHub Actions and publish to the media host. Fix the prompt paths. Read the posting log back from the Instagram API | 3 consecutive days built and posted on time, with media ids stored |
| كفو | Reels on 2 of 7 days | Keep a buffer of 3 ready reels. The render pipeline lives in git. Saeed's QA is a separate run. Post at 20:00 with a duplicate check | 7 of 7 days posted, each with a media id and a QA PASS |
| ذياب | The cloud network blocks the live site; Customer E2E red since 21 Nov | Run the live-site checks in **GitHub Actions** (it can reach the site) on a daily schedule and write the results to `ai_runs`. Fix the theme-step selector in the E2E test | E2E green on main; a daily live check is recorded |
| حصة | 0777 data unused; follow-up flow incomplete | A redacted read-only history route. A learning run builds `ai_memory/hessa_playbook`. Follow-ups are sent from 0777 through 360dialog (Phase 4) within the limits in RULES.md | Playbook "LEARNED" with counts; first follow-ups logged; owner told |
| حمدان | Attribution incomplete; Pixel/CAPI unverified | Link manual bookings to leads (booking → lead → ad); a CAPI check; a weekly ad → chat → booking → AED table | The table shows bookings per ad; CAPI test events are visible in Events Manager |
| سعيد | QA isn't independently verifiable | Saeed becomes a separate run: deterministic checks (banned words such as «خلفية», cakes, stand counts, numbers, links) plus a model review with the checklist. PASS or FAIL is stored on the item | Every published item has a stored QA record |
| خليفة | No cost per event | The Ops expense form links an expense to a party (the field exists, unused); a cost-per-event view | Profit per party for at least 80% of last month's parties |
| شيخة | Manual bookings don't reserve inventory; conflicting «DO:» instruction | Reserve inventory on manual bookings; a double-booking guard; remove the conflicting line | A double-booking test is blocked; prompt conflicts = 0 |
| سلطان | Laptop-dependent jobs | 0777 send mode (Phase 4); cloud library already done | No customer message needs the laptop |
| All | Instructions outdated or in conflict with RULES.md | Shamma runs a prompt and skill audit (owner task #26); conflicting lines are fixed in skills on main | 0 conflicts in the audit list |

**Rule:** no employee is called "operational" until 3 verified runs are recorded in `ai_runs`.

---

## 4. Priority 4: Execution records (`ai_runs`)
Fields: `run_id`, `job_id`, `employee`, `scheduled_for`, `started_at`, `finished_at`, `status` (queued, running, succeeded, failed, timed_out, skipped, blocked), `deliverables` (JSON: media ids, file paths, PR links, message ids), `evidence` (JSON: API read-backs, screenshots, counts), `error`, `blockers`, `attempt`, `qa_result` (Saeed), `input_tokens`, `output_tokens`, `cost_usd`, `model`.
- **Verified success:** a run counts as `succeeded` only when its deliverable is verified, for example an Instagram media id read back, a WhatsApp message id returned, or a file present. The scheduler's SUCCEEDED is never treated as proof.
- **Interim (Phase 0, small, can start now):** the existing chat tasks report their start and finish to `POST /api/team/runs`, and the watchdog flags any expected run that didn't report. This gives real monitoring before the new Runner exists.

## 5. Priority 5: Existing dashboards (enhance, don't replace)
- **Ops:** a new "AI team" section inside the existing Ops app.
  - Runs: today, failures, retries, cost.
  - Owner tasks (`ai_owner_tasks`), per-employee performance, alerts.
- **CEO tab:** one definition per KPI, shared by Ops, CEO and the Office.
  - Fix manual bookings counting as 0 AED.
  - Show the forecast, trend and top customers that the API already computes.
- **Virtual Office page:** reads live from `/api/team/*` (runs, tasks, statuses) instead of the once-a-day copy. Hard-coded panels move to data.
- **Data joins:** WhatsApp → leads (with source number and ad), bookings → leads → ads → spend, cost per event.

## 6. Priority 6: Proactive employees
Each employee gets recurring jobs plus event triggers in `ai_jobs`:
- a new lead → Hessa
- a booking created → Sheikha's readiness check 2 days before the party
- ad spend spike or cost per chat worse than 2× the average → Hamdan
- a failed run → Sultan
- a new owner task → its assignee

Every run ends with:
1. done or blocked;
2. one improvement suggestion, stored in `ai_memory`;
3. a follow-up on anything still open.

Decisions outside an employee's authority become owner tasks (escalation through Shamma).

---

## 7. Priority 7: Cost
### 7.1 Where the US$1,781 went (measured from the old chat's own turn metadata)
- The old chat is one conversation that has run since 22 Oct, with about 500k tokens of context. Every scheduled task and every owner message is a turn that re-reads that context.
- Turn metadata from 28 Nov shows about 2.6–7.0 million cached tokens read per turn, costing about **US$0.70–1.60 per turn**, even for an hourly check that does nothing.
- The cumulative total is about 5.5 billion cached tokens read, with Claude Opus 5.5 on every turn.
- At about 40 or more turns a day (the hourly Sheikha check, story, reel and team tasks, GitHub notifications, owner chat), that is about **US$40–50 per day, or about US$1,200–1,500 per month**.

### 7.2 Proposed model and execution method per job
| Job | Method | Model | Est. cost/run | Runs/month | Est. US$/month |
|---|---|---|---|---|---|
| Sheikha hourly relay, office sync, Meta check, rules sync, watchdog | **Plain code (no AI)** | none | 0 | ~600 | 0 |
| Story posting at 10:00 (prebuilt files) | Code | none | 0 | 30 | 0 |
| Nightly stories analysis and build | AI + render in Actions | Opus 5.5 | ~0.50 | 30 | ~15 |
| Daily reel (pick, caption) + Saeed QA | AI + render in Actions | Opus 5.5 + Sonnet 5.5 QA | ~0.60 | 30 | ~18 |
| Hamdan daily / weekly / monthly | AI | Sonnet 5.5 (Opus for the monthly plan) | 0.10–0.40 | 35 | ~6 |
| Hessa daily (and the learning run once) | AI | Sonnet 5.5 | ~0.20 | 30 | ~6 (+~5 once) |
| Majid, Maitha, Dhiab summary, Khalifa, Matar, Nouf | AI | Sonnet 5.5 / Haiku 5.5 | 0.05–0.30 | ~60 | ~8 |
| Shamma 17:25 meeting + 21:07 report | AI | Sonnet 5.5 | ~0.10 | 60 | ~6 |
| Sheikha and Shamma WhatsApp replies (already in the API) | AI, existing | current model | as today | — | unchanged |
| **Total, new Runner (estimate)** | | | | | **~US$60–90** |
| Render: no new service needed in Phase 1 (runs inside eventana-api). Optional background worker later | | | | | 0 (later ~US$7) |
| GitHub Actions for rendering and live checks | | | | | free tier likely enough |

**Expected saving:** from about US$1,200–1,500 a month down to about US$60–100 a month. These are estimates, to be confirmed with real `ai_costs` data in the first week.
**No new paid service** is introduced without the owner's yes.
**Other cost levers:**
- prompt caching on the fixed skill and rules prefix;
- small per-run context instead of one huge chat;
- Batches for non-urgent analyses;
- deterministic code wherever no judgement is needed.

---

## 8. Priority 8: Acceptance tests (run by ذياب, results in `ai_runs`)
| # | Scenario | How tested | Pass = (business outcome) |
|---|---|---|---|
| T1 | Owner offline | No owner messages for 24 h | All daily jobs ran; deliverables verified |
| T2 | Claude closed | No chat open for 24 h | Same as T1. The Runner doesn't depend on chats |
| T3 | Laptop off | Laptop off for 24 h | No cloud job blocked; laptop-only items queued and reported |
| T4 | Worker restart | Restart the Render service during a run | The run is re-queued after its timeout and completes once (no duplicate post) |
| T5 | Failed integration | Point Windsor/IG at a bad endpoint in staging | The run fails cleanly, retries 2×, escalates; the owner gets one ⚠️ |
| T6 | Expired credential | Use a revoked key in staging | Detected as `auth_error`, with a clear blocker on the owner task |
| T7 | Several tasks at once | Enqueue 10 runs | At most 3 in parallel; all complete; no duplicates |
| T8 | Missed schedule | Block the sweep for 30 min | The watchdog detects it, runs the catch-up once, and records it |
| T9 | Failed task | Force a failure | Retries are recorded; the final status is failed; Shamma alerts |
| T10 | Duplicate delivery | Enqueue the same scheduled run twice | Only one executes (unique key) |
| T11 | Employee handover | Reassign an open owner task | The new assignee gets it; history is kept |
| T12 | WhatsApp notification | Done, blocked and late paths | The owner receives each message (the owner confirms) |

After T1–T12 pass: **7 consecutive days** of monitoring with 100% of expected runs recorded and at least 95% verified-successful. Only then is the system declared reliable.

---

## 9. Phased implementation plan (each phase needs its own «موافقة» unless marked safe)
| Phase | Scope | Days | Owner | Safe without approval? |
|---|---|---|---|---|
| 0 | Security fixes §1.1; `ai_runs` + `POST /api/team/runs`; watchdog for the existing chat tasks; the prompt conflict audit | 1–2 | سلطان / ذياب / شمّا | **Yes** (small, no behaviour change) |
| 1 | Runner core in the existing API (queue, worker, retries, timeouts, dedupe, cost table). Move the deterministic jobs (Sheikha relay, office sync, Meta check, rules sync, 10:00 story posting) | 3–4 | سلطان | Needs approval |
| 2 | AI jobs on the Messages API: Hamdan, Hessa, Majid, Maitha, Khalifa, Matar, Nouf, Shamma reports. Saeed QA as a separate run | 4–5 | سلطان + each employee | Needs approval (plus one credential form for Windsor or Meta) |
| 3 | Content production: story engine and reel pipeline in git and GitHub Actions; Dhiab's live checks and the E2E fix | 3–4 | مهرة / كفو / ذياب | Needs approval |
| 4 | 0777 send mode (360dialog); manual bookings → inventory and leads; cost per event; S4–S7 | 3–4 | ذياب / سلطان / خليفة / شيخة | Needs approval (S7 needs a policy decision) |
| 5 | Dashboards: AI-team section in Ops, KPI unification, live Office page | 3 | ذياب | Needs approval |
| 6 | Acceptance tests T1–T12, then 7-day monitoring. Each old chat task is disabled only after its new job has 3 verified runs | 7+ | ذياب / شمّا | Yes (testing only) |

**Old chat tasks are never disabled before their replacement has 3 verified runs.**

## 10. Decisions needed from the owner (each a one-word answer)
1. Approve the architecture (Option A: Runner inside the existing Render API)? «موافقة»
2. Approve Phases 1–5 in order, with Shamma reporting each phase's result?
3. For Instagram/ads in the cloud: allow **one** secure credential form (Windsor API key), or keep those jobs in chat tasks?
4. The message retention period for customer chats (for example 24 months)?
5. B2B outreach: on or off?
