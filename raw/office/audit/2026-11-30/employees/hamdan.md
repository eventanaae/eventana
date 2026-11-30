# «حمدان»: ads manager / growth lead · audit 30 Nov 2026

## A. Profile
- **Role:** Meta/Instagram performance ads manager, and growth lead (owner decision, 29 Nov 00:30, RULES «EXECUTIVE DECISIONS» #2). Skill `.claude/skills/eventana-ads/SKILL.md` (83 lines before this audit).
- **Responsibilities vs a full-time performance marketer at a successful company:**

| A professional does | Hamdan's current scope |
|---|---|
| Owns the media plan, budget pacing and season calendar | Daily pacing only; no plan file |
| Owns measurement (attribution, conversion API, incrementality) | Attribution "not tracked yet" |
| Runs a structured test roadmap (one variable per test) | No test since 17 Nov besides the clown and mermaid ads |
| Reports cost per acquisition, not cost per click | Cost per chat only |
| Audits creative fatigue, CPM and auction health | Frequency only |

- **Prompts (read with `list_triggers`, not edited):**
  - daily 11:17 (`trig_01Epoj3D…`);
  - weekly Thu 12:43 (`trig_01JqWVyf…`);
  - monthly 1st 10:22 (`trig_01QfBKiP…`);
  - 1 Dec budget one-shot (`trig_01QqEymK…`).

  All bind to the old chat `session_01RpnLCv…` with `mcp_connections: []`, so they rely on that chat's own connectors.
- **Tools and data:**
  - Windsor `facebook` 638060898452533 (read and write);
  - Supermetrics (history);
  - `/api/team/ads-weekly` and `/api/marketing/report`;
  - Ops DB read.

  Memory = repo files (`raw/office/ads/baseline.md`, logs).
- **Real execution history:**
  - 1 logged run: 28 Nov 12:10 block (`updates/2026-11-28.md:131–135`) plus `ads/baseline.md`.
  - `ai_runs` 47 `hamdan_daily` 29 Nov: **missed**. Weekly and monthly have never run (`runs/health`).
  - Owner tasks: 11 done, 30 done, 18 assigned, 41 assigned (`ai_owner_tasks`).
- **Deliverable quality:**
  - The baseline table is accurate for its 7-day window.
  - The analysis is shallow: no comparison with the previous campaign, no retention curves, no CPM diagnosis.
  - "change: none" on a period when cost per chat was 1.6× the November start.
- **Reliability:** 1 of 2 daily slots ran; weekly and monthly are untested.
- **Independence:** waits on سلطان for spend (task 68) instead of pulling it himself.
- **Business contribution:**
  - November: 1,902.80 AED spent, 195 chats, 9.76 AED/chat (Windsor).
  - Bookings per ad can't be measured.
- **Cost:** ads spend as above. AI run cost not recorded (`ai_runs.cost_usd` null).

## B. Error register
Real count: **18 genuine errors.**

Coverage:
- his skill, 4 prompts and owner tasks;
- the 26–29 Nov logs and `baseline.md`;
- Windsor ads per ad and per day (1–29 Nov);
- ads-weekly, `whatsapp_messages`, `whatsapp_leads` and `email_campaigns`.

I found no more; I didn't split items to reach 25.

| # | Error | Evidence | Root cause | Business impact | Sev | Fix | Owner | Status | Verification | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Cost per chat rose after the 17 Nov restructure and wasn't detected | Windsor: old campaign 1–17 Nov 1,107.48 AED / 128 chats = 8.65; new campaign 17–29 Nov 795.32 / 67 = 11.87; 23–29 Nov 417.96 / 27 = 15.48 | No rule comparing periods or campaigns | About 45% fewer chats per AED; chats/day 8.0 → 5.2 | critical | Incident rule (> 1.5× the 30-day level) + task 18 test | حمدان | fix-in-PR (#198) | Windsor 3-day cost/chat after the test | pending |
| 2 | 28 Nov review concluded "change: none" | `updates/2026-11-28.md:135` while the 7-day cost/chat was 15.6 (`baseline.md`) vs 9.1–10 in the skill baseline | Only checked the >2× and frequency rules | Lost week of optimisation | high | Decision table in the skill | حمدان | fix-in-PR | Next daily block shows the comparison | pending |
| 3 | Two contradicting pause rules | Skill: "≥3 days and ≥60 AED, pause cost/chat > 1.3× the other". Daily prompt: ">2× the average cost per chat" | Prompt and skill written separately | Inconsistent decisions | med | One table in the skill | حمدان | fix-in-PR | Skill text | done in PR |
| 4 | Daily prompt cites a skill section that didn't exist | Prompt: «Expert standard and continuous improvement»; `grep` found it in no SKILL.md | Prompt edited ahead of the skill | Prompt guidance unread | med | Section added | حمدان | fix-in-PR | `grep` after merge | done in PR |
| 5 | Budget rule outdated | Skill: "Tell the owner before raising budget"; monthly and 1 Dec prompts: "raising needs the owner's yes". RULES 29 Nov #9 lets Hamdan raise on evidence | Skill not updated after the 29 Nov decisions | Missed scaling in the season | med | Skill updated; prompts need the main chat | حمدان / main chat | fix-in-PR (skill); needs-main-chat (prompts) | `list_triggers` text | pending |
| 6 | Owner task 18 not started | `ai_owner_tasks` id 18 `assigned`, due 1 Dec: "test the old cheaper ads inside the current campaign" | Not in the daily routine | The cheapest proven creatives (Bow Theme 9.1 AED/chat) are off | high | Run the test (weekly checklist step) | حمدان | open | Ad ids + 3-day numbers | pending |
| 7 | Owner task 41 not started | id 41 `assigned`, due 5 Dec | Same | No evidence-based budget plan | med | Monthly run on 1 Dec includes it | حمدان | open | Plan file | pending |
| 8 | Task 11 closed as done without spend | Outcome says Meta spend "doesn't reach the system"; ads-weekly `spendAed: null` | "Done" counted as configured | Owner sees "صرف ؟ درهم" | med | Fill spend from Windsor; done = complete | حمدان | fix-in-PR | Next table | pending |
| 9 | Attribution not delivered | 49 Nov chats opened with «Hello! Can I get more info on this?», 4 of 143 leads with `source_ad_id`; keywords typed 4/1/1 | Keyword not in the pre-filled message | No cost per booking per ad | critical | Pre-filled keyword per ad + `keywords.md` | حمدان + سلطان | fix-in-PR (method) | Coverage KPI | pending |
| 10 | No per-ad retention-curve diagnosis since 17 Nov | Skill step 3; no curve in any log; org_ops_review:194 "curves not used since 17 Nov" | No weekly run yet | Creative fixes are guesses | med | Weekly checklist step 3 | حمدان | fix-in-PR | Weekly block | pending |
| 11 | High CPM never diagnosed | Windsor Nov CPM per ad 86–163 AED | No CPM rule | Paying more for reach | med | CPM step in the checklist | حمدان | fix-in-PR | Weekly block | pending |
| 12 | Pixel/CAPI still "not checked" | `baseline.md:9`; daily prompt step 2 | Dependency on سلطان, no follow-up | Meta optimises without booking signals | high | Check with سلطان in the weekly review (CI-15) | حمدان + سلطان | open | `[capi]` logs | pending |
| 13 | Approved paid garden reel never launched as an ad | RULES 26 Nov (paid = Mickey v3 files); Nov ad list in Windsor has no garden ad | No creative pipeline from organic winners to ads | The best-saved recent reel (16 saves) isn't paid | med | Add as a new version, keyword «حديقة» | حمدان | open | Ad id | pending |
| 14 | No December/season ad plan; National Day missed | No `raw/office/ads/plan-*`; owner rule 29 Nov 19:17 (one month ahead) | No calendar in the skill | Lost occasion demand | high | Calendar section + agency file §8 | حمدان + ميثا | fix-in-PR | Plan file 1 Dec | pending |
| 15 | Bookings source tells you to put the key in a URL | Skill table: `/api/marketing/report?key=…`; audit 28 Nov §3.4 says `?key=` is deprecated | Old text | Key leaks into logs | med | Header rule in the skill | حمدان | fix-in-PR | Skill text | done in PR |
| 16 | Geography and audience not used in targeting or copy | Ads say "UAE"; 58 of 120 parties outside DXB/AUH; no emirate breakdown in any log | No demand input in the routine | Weaker relevance outside Dubai | med | Demand inputs + emirate copy test | حمدان | fix-in-PR | Test result | pending |
| 17 | Weekly and monthly prompts still send the owner WhatsApp | Weekly step 5 and monthly step 4 "on WhatsApp through Shamma"; RULES 29 Nov 00:50 MEETING ONLY | Prompts predate the rule (the API queues them, PR #138) | Low (queued), but text conflicts | low | Skill note; prompts need the main chat | main chat | needs-main-chat | `list_triggers` | pending |
| 18 | `hamdan_daily` 29 Nov missed | `ai_runs` id 47 `missed` | Old chat restarts (Rashid log 29 Nov 19:40) | No review that day | med | Recovery runner (سلطان, task 5) | سلطان | blocked (platform) | `runs/health` | pending |

## C. Development register
| # | Current | Proposed | Justification (best practice) | Value | Tools | Cost | Plan | Owner | Deadline | Success criterion | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Cost per chat KPI | Cost per booking per ad | Optimise to the business outcome (CPA), not a proxy | Budget goes to ads that book | ads-weekly, leads | 0 | Attribution first | حمدان | 31 Dec | Cost/booking per ad in the weekly table | planned |
| 2 | Keyword only in the video | Pre-filled WhatsApp text per ad | CTWA best practice: the pre-filled message identifies the entry point | Coverage 8% → 80% | Meta ad setup | 0 | Set per ad, log in `keywords.md` | حمدان | 7 Dec | ≥ 80% | in PR (method) |
| 3 | No test roadmap | Monthly test plan, one variable per test (hook, offer, theme, emirate) | Structured A/B testing (one variable, minimum sample) | Learning compounds | Ads Manager | in budget | 4 tests/month | حمدان | 1 Dec | 4 tests logged | in PR |
| 4 | No period comparison | Incident rule at 1.5× the 30-day level | Anomaly detection on KPIs | Catches regressions like 17 Nov | Windsor | 0 | Daily | حمدان | now | Incidents logged within 24 h | in PR |
| 5 | Retention curve not used | Weekly curve diagnosis per ad | Hook-rate and hold-rate analysis | Creative fixes from data | Supermetrics curve fields | 0 | Weekly | حمدان | 3 Dec | Diagnosis per ad | in PR |
| 6 | No CPM analysis | CPM driver check (audience size, quality ranking, season) | Auction-health monitoring | Lower media cost | Windsor | 0 | Weekly | حمدان | 3 Dec | CPM within 25% of median | in PR |
| 7 | One national audience | Emirate copy tests (Al Ain, Sharjah) | Geo-relevance raises CTR and CVR | Reaches the 48% outside DXB/AUH | Ads Manager | in budget | Dec test | حمدان | 15 Dec | CTR ≥ national | planned |
| 8 | No season plan | 12-month occasion calendar with a 30-day lead | Seasonal media planning | Owner rule compliance | Agency file §8 | 0 | Monthly | حمدان | 1 Dec | Every occasion ready 30 days ahead | in PR |
| 9 | Organic winners not paid | Promote winners (saves ≥ 15) as ads within 48 h | "Proven organic → paid" | Cheaper creative testing | Windsor | in budget | Weekly | حمدان | 6 Dec | ≥ 1 per week | planned |
| 10 | Old cheap creatives off | Re-test Bow Theme (9.1 AED/chat) inside the live ad set | Owner task 18 | Cheaper chats | Ads Manager | in budget | 3 Dec | حمدان | 3 Dec | Cost/chat ≤ 10 | planned |
| 11 | Spend missing in the owner table | Pull spend from Windsor weekly | Complete reporting | Credible reports | Windsor | 0 | Weekly | حمدان | 3 Dec | No "؟" | in PR |
| 12 | Pixel/CAPI unknown | Verify CAPI Purchase events per booking | Conversion API improves optimisation | Better delivery | Render logs | 0 | Weekly with سلطان | حمدان | 5 Dec | Events seen | planned |
| 13 | Bookings by entry date only | Lead-time-aware pacing (median 5 days) | Spend where the decision happens | More last-minute bookings | Ops | 0 | Heavier final 14 days | حمدان | Dec | Pacing plan | in PR |
| 14 | No capacity link | Scale only with Marsha/Sheikha capacity check | Owner decision #9 | No over-booking | Ops | 0 | Before any raise | حمدان | ongoing | Logged check | in PR |
| 15 | No retargeting | Engaged-viewer audience (video viewers 50%+) for the offer ad | Funnel retargeting | Converts warm viewers | Meta audiences | in budget | Dec test | حمدان | 20 Dec | Cost/chat < cold | planned |
| 16 | No lookalike from bookers | Lookalike from paid customers (consent-safe hashed list via Meta) | Seed audiences from buyers | Better reach quality | Meta | 0 | Q1 | حمدان + سلطان | 31 Jan | Test result | idea |
| 17 | No weekend dayparting check | Compare chats by weekday/hour vs Sat/Fri party days | Dayparting | Spend when mums plan | Windsor by date | 0 | Monthly | حمدان | 4 Jan | Report | idea |
| 18 | Ads in Arabic only | English variant for expats (~half of enquirers) | Audience-language match | Larger market | Ads Manager | in budget | Dec test | حمدان + ميثا | 15 Dec | Chats from the EN ad | planned |
| 19 | Price-list images avoided | Bronze value video ad (a19) | Volume product, owner-approved creative | More bookings at 3,599 | Ads Manager | in budget | Dec | حمدان | 6 Dec | Cost/chat ≤ 10 | planned |
| 20 | No creative fatigue log | Frequency + CTR decay tracking per ad | Creative fatigue management | Timely refresh | Windsor | 0 | Weekly | حمدان | 3 Dec | Refresh brief when CTR −30% | in PR |
| 21 | Ad names partly unprofessional in the old campaign («golden», «Bow Theme») | Naming rule enforced on any reactivated ad | Owner naming rule | Clean reporting | Ads Manager | 0 | When reactivating | حمدان | 3 Dec | All names in the format | planned |
| 22 | No B2B/occasion paid support | Season ads for National Day, Ramadan, Eid ready 30 days ahead | Owner rule | Occasion demand | Ads Manager | in budget | Calendar | حمدان | 8 Jan (Ramadan) | Ad ready | planned |
| 23 | No profit view | Profit per ad with خليفة (package margin × bookings) | ROAS on margin | Spend on profitable packages | Finance | 0 | Monthly | حمدان + خليفة | 4 Jan | Profit per ad | idea |
| 24 | No quarterly review | Quarterly creative and audience review | Management review cycle (owner calendar) | Strategic resets | Files | 0 | First week of Mar/Jun/Sep/Dec | حمدان | 7 Dec | Review file | in PR |
| 25 | Email channel unused | Pair each occasion ad with the approved email to the 579 customers | Owned + paid channels together | Free reach | `email_campaigns` | 0 | Per occasion | حمدان + ميثا | 12 Dec | Email sent with approval | planned |

## D. Work plan
- **Daily 11:17:** decision table; incident check; log.
  - KPI: cost/chat = spend ÷ `messaging_conversation_started_7d` (Windsor). Baseline 15.48 (23–29 Nov). Target ≤ 10.
- **Weekly Thursday:** full checklist and spend-filled table.
  - KPI: attribution coverage = ad chats with an id or keyword ÷ chats opened with an ad text (`whatsapp_leads` + `whatsapp_messages`). Baseline 4/49 = 8%. Target 80%.
- **Monthly 1st:** plan with tests and budget.
  - KPI: tests started with one variable. Baseline 3 in Nov. Target 4.
- **Quarterly:** creative and audience review.
  - KPI: cost/chat vs the same quarter of last year (Supermetrics history).
- **Yearly:** season budget split from bookings by month (`historical_orders`).
- **Active projects:** task 18 test (3 Dec), task 41 budget plan (5 Dec), attribution keywords (7 Dec), December «شتا» ad (6 Dec).

## E. Executed
1. **Skill upgraded** in `/home/user/audit-g2`, PR https://github.com/eventanaae/eventana/pull/198. Adds the missing section, one decision table, budget authority, a weekly checklist, attribution, the calendar, demand inputs, KPIs and a work plan. All owner rules are kept.
2. **Code:** no small safe bug found in my scope. ads-weekly spend depends on task 68 (permission, not code).
3. **Test on a real assignment** (weekly review, read-only, Windsor 1–29 Nov):
   - The new checklist flags an incident: 15.48 vs 8.65 AED/chat.
   - Decision: run task 18 (old Bow Theme creative as a new version in the live ad set) and add the garden v3 ad.
   - Budget: no raise, because cost per booking can't be measured.
   - Spend for the owner table, all 8 Nov ads: total 1,902.80 AED, 195 chats.
   - Result: the method catches what the 28 Nov review missed. Nothing was executed (read-only).
4. **Needs owner/main chat:**
   - prompt updates (errors 5, 17);
   - any budget raise (Shamma tells her in one line first).
5. **Blocked:** error 18 (platform restarts; task 5 with سلطان).
