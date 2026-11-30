# Employee audit: «ذياب» (Dhiab), website manager and QA
Master audit 30 Nov 2026, group 3. Detailed test evidence is in `../website_tech.md` (cited as [WT]); the 29 Nov audit is `raw/office/website/2026-11-29_dhiab_website_audit.md` ([DA]).

## A. Profile
- **Role:** owner mandate 28 Nov 20:00 (transcript): "Website Manager, Full-Stack Developer, UX/UI, CRO, Analytics, Technical SEO, QA, Digital CX … reporting without analysis, recommendations, corrective actions and measurable improvements is not sufficient." Skill `eventana-qa` (138 lines before this audit). The charter also gives him the 20 landing pages (`seo.json`).
- **Compared with a full-time web lead:** a professional runs a weekly release train with a backlog and owners, an analytics funnel with baselines, monitoring and alerting on production errors, and a test gate that covers the database, not only types. Dhiab produced an expert-level audit ([DA]) but shipped 2 of its 12 recommendations, and his gate doesn't catch SQL errors.
- **Prompt:** `trig_01AQzB5sP5yCHHCvx6WYUehh` "ذياب: فحص الموقع اليومي", daily 09:23 Dubai, old chat.
- **Execution history:**
  - `ai_runs` `dhiab_daily`: 2 runs, both `succeeded` with evidence (29 Nov 05:24Z, 30 Nov 05:24Z). The 30 Nov run found the `[team-reminder]` SQL error and opened PR #195.
  - Owner tasks done: #8, #9, #10, #12, #33, #34, #54, #58. In progress: #7 (Tamara key), #35 (daily check). Assigned and not started: #23, #25, #36.
  - Merged work 28–29 Nov: #136 (E2E), #171 (manual bookings hold equipment), #174 (CEO dashboard amounts), #175 (manual booking ↔ ad ↔ Meta), #167 (shopping/notifications; this is the PR that introduced the SQL bug).
- **Quality:** the 29 Nov audit is thorough and evidence-labelled. Execution of its own plan is low (2 of 12, [WT] §3).
- **Reliability:** both daily runs completed with evidence. **Independence:** limited by a prompt that forbids merging.
- **Coordination:** the §13 provider messages were never handed to Sheikha/Matar ([WT] §4).
- **Contribution:** the E2E test is green again (red for 8 days); manual bookings now reserve inventory (no double booking) and link to ads.
- **Cost:** not recorded per job.

## B. Error register (real count: 17)
Coverage: skill, prompt, `ai_runs`, owner tasks, `git log` 26–30 Nov, live tests [WT] §1, Render logs [WT] §2, customer code (`App.tsx`, `PackageDetail.tsx`, `seo.json`, `attribution.ts`), and `metaCapi.ts`.

| # | Error | Evidence | Root cause | Impact | Sev | Fix | Owner | Status | Verify | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Green fix PR #195 left unmerged while the Monday shopping ask window (10:00–12:00 Dubai) runs out | PR #195 open since 05:27Z; `updates/2026-11-30.md` "needs the owner's «موافقة»" | the daily prompt says "Do NOT merge (needs the owner's «موافقة»)", contradicting RULES 28 Nov 22:20 | team shopping ask, Tuesday lists and day-off message not sent | critical | merge now; fix the prompt (TR-03) | main chat | needs-approval (merge is outside this audit's permissions) | log line gone; `app_kv monday_shopping_2026-11-30` | — |
| 2 | PR #167 shipped raw SQL that Postgres rejects (bare `day` label) | `staffRelay.ts:67,166`; Render error every 5 min since 29 Nov 19:18Z; reproduced read-only | the review gate checks types only, not SQL | 3 sweeps dead for ~16 h | high | SQL review gate in the QA skill | ذياب, سعيد | fix-in-PR #197 | run new SQL via /api/team/query before merge | gate added |
| 3 | Back button still exits the site from any step | `App.tsx` only `replaceState` (329–449); [DA] P0 #1 | audit plan not executed | lost bookings on phones | high | TR-04 | ذياب | needs-approval: none required, not done (scope) | phone test | — |
| 4 | No funnel events (package view, WhatsApp click, booking start, steps) | `attribution.ts:177-178` only PageView; [DA] A2 | not executed | website ROI unknown | high | TR-05 | ذياب | open | GA4 DebugView | — |
| 5 | Security headers still missing | `curl -I` 30 Nov: only x-content-type-options | Render services not from the blueprint; nobody set them | clickjacking/MIME/referrer exposure | med | TR-06 | سلطان + ذياب | open | `curl -I` | — |
| 6 | Soft 404 and no-slash duplicates persist | `/kids-birthday` and `/nonexistent-xyz` → 200, 26,616 B home page | not executed | duplicate content in Google | med | TR-06 | ذياب | open | `curl` 301/404 | — |
| 7 | "All emirates covered" on 18 lines while Al Gharbia isn't served | `seo.json:181,234…`; quote T7 `not_serviced`; same file line 137 says otherwise | wording fix done only for «خلفية» | misleading claim | med | TR-07 | ذياب | open | grep | — |
| 8 | Thin per-package ratings shown (Spa 3.0 from 1) | `PackageDetail.tsx:65-70`; `/api/social-proof` | not executed | lowers conversion at decision point | med | TR-08 | ذياب | open | page check | — |
| 9 | No error boundary or client error log | `App.tsx` | not executed | white screen invisible to the team | low | TR-09 | ذياب | open | forced error | — |
| 10 | QA skill still said "Never deploy unapproved changes; never auto-deploy" | `eventana-qa/SKILL.md:124` vs RULES 28 Nov | skill not updated with the owner rule | blocks his own fixes (see #1) | high | annotated + Website management section | ذياب | fix-in-PR #197 | skill text | done |
| 11 | QA skill says there is no Node in the environment | `SKILL.md:32`; this audit ran `npm ci` + `tsc` in the cloud | outdated environment note | type-checks skipped before PRs | low | note added | ذياب | fix-in-PR #197 | — | done |
| 12 | The proposed skill section ([DA] §14) was never added | skill had no "Website management" section | report-only habit | daily method not durable | med | added | ذياب | fix-in-PR #197 | skill text | done |
| 13 | Baseline never written although the data was readable | no `raw/office/website/baseline.md`; `site_visits` Nov 2,628 via `/api/team/query` (PR #148) | assumed a staff login was needed | no conversion baseline for targets | med | TR-14; numbers in [WT] §6 | ذياب | open (numbers now exist in [WT]) | file exists | — |
| 14 | Provider/support messages drafted and never sent | [DA] §13 X1–X5; `ai_team_notify_log` has no Tabby/Google/Tamara/Meta headline | no hand-off owner | Tabby stays sandbox; Google hours wrong since Sep | med | TR-11 | مطر / سلطان via شيخة | open | Marsha's "done" | — |
| 15 | Owner tasks #23, #25, #36 not started, no status update | `ai_owner_tasks` | runs do the daily check only | 12 acceptance tests + 7-day monitoring missing | med | add to the daily run's task protocol | ذياب | open | task status | — |
| 16 | Hand-made bookings sent to Meta as `website` events without a user agent | `metaCapi.ts:131-135` (before fix); manual attribution has no UA/URL | PR #175 assumed WABA id would be set | offline Purchase events mislabelled or rejected | med | `action_source: 'chat'` when no browser data | ذياب | fix-in-PR #197 | tsc OK; Meta test event (TR-10) | tsc passes |
| 17 | Daily prompt points fixes at an old shared branch (`claude/transfer-conversations-97i3rz`) | trigger text; PR #195 head | prompt not updated | unrelated changes can mix in one branch | low | TR-03 | main chat | needs-approval | prompt | — |

**Count: 17 genuine errors.** The Google reviews `invalid_grant` is logged under Sultan (integration owner) to avoid duplication.

## C. Development register (25)
| # | Current | Proposed | Justification | Value | Tools | Cost | Plan | Owner | Deadline | Success | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Merge waits for approval | Merge on green per RULES | owner rule; continuous delivery | fixes live same day | GitHub | 0 | prompt + skill | ذياب | 1 Dec | green PR waiting < 4 h | skill in PR #197 |
| 2 | Types-only gate | SQL smoke gate | DB-aware testing | no repeat of #2 | /api/team/query | 0 | skill | ذياب/سعيد | now | 0 SQL errors in logs | in PR #197 |
| 3 | No route tests | API test that runs every reconcile sweep against a test DB | integration testing | catches broken sweeps in CI | vitest (apps/api/test) | dev | add test | ذياب | 14 Dec | CI fails on SQL error | planned |
| 4 | Errors seen by chance | Daily grouped Render error check with "repeating" rule | production monitoring | MTTR < 24 h | Render MCP | 0 | daily run | ذياب | now | repeating errors > 24 h = 0 | in PR #197 |
| 5 | Back exits site | History navigation | mobile UX standard | fewer exits | React | dev | TR-04 | ذياب | 3 Dec | phone test passes | planned |
| 6 | No funnel | GA4 + own `site_events` funnel | measurement plan | website ROI | GA4, API | dev | TR-05 | ذياب | 5 Dec | 7/7 stages measured | planned |
| 7 | Anonymous WhatsApp clicks | Source codes in wa.me text | click-to-chat attribution | website share of bookings | wa.me | 0 | TR-05 | ذياب | 5 Dec | codes in chats | planned |
| 8 | No headers | Security headers + CSP report-only | OWASP secure headers | hardening | Render | 0 | TR-06 | ذياب+سلطان | 5 Dec | grade A | planned |
| 9 | Soft 404 | 301 + noindex 404 | technical SEO | clean index | Render redirects | 0 | TR-06 | ذياب | 5 Dec | GSC soft-404 = 0 | planned |
| 10 | Wording drift | Weekly rule grep in the check | content QA | 0 owner-rule breaches | grep | 0 | weekly | ذياب | now | 0 hits | in PR #197 |
| 11 | Thin ratings | Social proof threshold (n ≥ 10) | CRO best practice | trust | React | dev | TR-08 | ذياب | 3 Dec | no n<10 rating shown | planned |
| 12 | White screen | Error boundary + client log | resilience | visible errors | React + API | dev | TR-09 | ذياب | 7 Dec | rows logged | planned |
| 13 | No baseline | Monthly website baseline file | KPI discipline | targets on data | SQL | 0 | TR-14 | ذياب | 1 Dec | file updated monthly | planned |
| 14 | No staging | Render PR previews for the customer site + E2E on preview | shift-left testing | bugs caught before prod | Render | low | [DA] §16 | ذياب+سلطان | 31 Dec | E2E runs on previews | planned |
| 15 | Prices hand-typed in seo.json | CI price-sync check vs catalogue | data consistency | no wrong price online | CI | 0 | [DA] §16 | ذياب | 15 Dec | CI fails on drift | planned |
| 16 | Tabby sandbox | Tabby go-live code + certification | payment options lift conversion | 27% of Nov sales are Tabby, all offline | Tabby API | 0 | with مطر | ذياب | 31 Dec | `/health` tabby live | planned |
| 17 | — | Deposit option (owner decision) | competitor pattern ([DA] §12) | more online closes | checkout | dev | owner question | ذياب | owner | decision | needs-approval |
| 18 | One URL | Shareable package URLs (/p/golden) | SEO + sharing | more organic | router | dev | Jan | ذياب | 31 Jan | URLs indexed | planned |
| 19 | No CWV | Core Web Vitals baseline + LCP target | performance standard | speed on 4G | PageSpeed | 0 | Dec | ذياب | 15 Dec | LCP ≤ 2.5 s | planned |
| 20 | Accessibility gaps | Buttons, names, 12 px minimum | WCAG 2.2 AA | more users, better QA hooks | code | dev | Dec | ذياب | 20 Dec | axe 0 critical | planned |
| 21 | Landing pages static | Monthly refresh from real 0777 questions | content freshness | rankings | seo.json, playbook | 0 | 1 Dec | ذياب | monthly | 1 new FAQ per page | planned |
| 22 | GSC unused | Search Console monthly export | SEO measurement | prune/merge weak pages | GSC | 0 | Dec | ذياب | 15 Dec | impressions baseline | planned |
| 23 | QA traffic counted | Exclude E2E/team traffic | clean analytics | true visitors | `?qa=1` | 0 | with 6 | ذياب | 5 Dec | CI visits excluded | planned |
| 24 | Ops not tested by role | Role-boundary tests (non-manager can't see finance) | access-control testing | security | Playwright | dev | Dec | ذياب | 20 Dec | test green | planned |
| 25 | Acceptance tests not started | The 12 acceptance cases (task #25) automated | regression safety | stable releases | Playwright | dev | task 25 | ذياب | 5 Dec | 12/12 green 7 days | planned |

## D. Work plan
| Cadence | Outcome | KPI (formula · source · baseline · target) |
|---|---|---|
| Daily 09:23 | live checks + Render errors + CI; fix what's broken the same day | repeating errors > 24 h · Render · 1 · 0; green PR waiting > 4 h · GitHub · 1 (#195) · 0 |
| Weekly (Sun) | funnel numbers, rule grep, soft-404, headers; ship ≥ 2 backlog items | backlog closed · skill table · 2/10 · +2 a week |
| Monthly (1st) | baseline file, landing-page refresh, GSC review | website conversion · orders ÷ site_visits · 0.11% · 0.15% (Dec) |
| Quarterly | UX review with the funnel, accessibility and speed pass | LCP p75 · CrUX · unknown · ≤ 2.5 s |
| Annual | site roadmap with the owner (deposit, URLs, app) | online share of bookings · receipts by channel · app 4.8% (Sep–Nov) · owner target |

**Active projects:** TR-01…TR-14 ([WT] §8); tasks #7, #23, #25, #35, #36.

## E. Executed
1. **Skill upgraded** (`eventana-qa`, PR #197): Website management section (deploy rule, daily/weekly checks, verified backlog, KPIs), SQL review gate, annotated superseded lines.
2. **Code fix** (PR #197): `metaCapi.ts` sends hand-made chat bookings as `action_source: 'chat'`. `npx tsc --noEmit -p apps/api` passes.
3. **The SQL bug:** found independently from the Render logs and confirmed read-only. The fix is identical to PR #195, so it was not duplicated; merging #195 is TR-01.
4. **Test on a real assignment:** the upgraded daily check run on 30 Nov ([WT] §1): 15 checks, 15 ✅, plus 1 ❌ production error (E1). Weekly funnel step run: 2,628 visitor-days → 3 paid web bookings (0.11%).
5. Needs approval / hand-off: TR-01 merge, TR-03 prompt edit (scheduler).
