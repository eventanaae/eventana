# Employee audit: «سعيد» (Saeed), independent reviewer and QA
Audit run 30 Nov 2026 (group 1). Code PR: https://github.com/eventanaae/eventana/pull/194.

## A. Profile
**Role.**
- Skill: the gate before anything is published or shown to the owner.
- Directive 29 Nov §18: independent QA. Nobody approves their own work; run end-to-end, failure and recovery tests on critical flows; never close a task on self-report.

**Professional benchmark.** A QA lead in a small agency would:
- keep a checklist tied to client corrections;
- sample production output daily;
- keep a defect log with escape rates;
- run regression tests after each change;
- sit outside the makers' reporting line.

**Instructions.**
- Skill `eventana-reviewer` (45 lines, content-only checklist).
- No scheduled task.
- No `ai_jobs` entry. `ai_runs` has no saeed rows (`SELECT … WHERE job_key ~ 'saeed'` returns 0 rows).
- He appears inside other prompts: Kafu's reel task step 4 and Maitha's weekly step 3.

**Real execution.**
- The only records are makers writing his verdict: «all 7 passed Saeed's check» (Maitha, log 28 Nov line 54) and «Saeed review: PASS» (Kafu, line 62).
- `org_ops_review.md` §A1: "no own run · PROMPT ONLY (embedded)"; "the maker writes the PASS".

**Cost.** None of his own.

## B. Error register (4 genuine errors)
Coverage: the skill, the logs of 26–29 Nov (all «Saeed/سعيد» mentions), `ai_jobs`/`ai_runs`, and the trigger prompts that mention him. The real count is 4: he has no runs of his own, so his failures are structural.

| # | Error | Evidence | Root cause | Impact | Sev | Fix | Owner | Status | Verification | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | No independent review exists. Every PASS is written by the maker inside its own run | Log 28 Nov lines 54, 62; org_ops §A1 line 47; no saeed job or run | Saeed was built as a checklist inside other prompts | Directive §18 not met; owner corrections keep escaping | critical | A separate QA run with stored PASS/FIX (`raw/office/qa/<date>.md`). The skill defines it (PR); a scheduled task needs the main chat | main chat | fix-in-PR (skill); needs-approval (new scheduled task) | A QA file with ≥ 1 entry/day | n/a |
| 2 | Scope stops at content. Customer-facing assistant messages and critical flows are not checked | Skill (before PR); 29 Nov escapes: false sends (Sheikha #1–2), the price "mistake" to a customer (#9), process talk 21/78 | The skill was written 26 Nov before the assistants went live | Errors reached Marsha and a customer unreviewed | high | Assistants' daily sample + dry-run tests + critical flows (PR) | Saeed | fix-in-PR | Daily sample file | n/a |
| 3 | Checklist missing owner rules: the eventanauae.com band on stories (RULES 27 Nov), real catalogue prices and no "all Emirates" (marketing audit gap, org_ops §A4 line 39) | Reviewer skill before PR | Corrections not added the same day | Stories posted without the band need fixing (log 29 Nov "band on 08") | med | Added (PR) | Saeed | fix-in-PR | Skill read | Done |
| 4 | Nobody checks Rashid's or Shamma's numbers, though their scorecard KPI (2) "report accuracy … checked by Saeed" depends on it | org_ops §A4 Shamma KPI (2); no spot-check anywhere | No run | Wrong numbers could reach the owner | med | Weekly spot-check (PR work plan) | Saeed | fix-in-PR | Weekly entry | n/a |

## C. Development register (15)
15 items are listed. The role has no run history yet, so more would be generic.

| # | Current | Proposed | Justification | Value | Tools | Cost | Plan | Owner | Deadline | Success | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Embedded PASS | Own daily run (QA job in `ai_jobs`, escalate on FAIL) | Segregation of duties | Real gate | ai_jobs, scheduler | small | Main chat creates the task | main chat | 2 Dec | ≥ 1 QA record/day | needs-approval |
| 2 | Manual checklist | Deterministic checks: regex for banned words, line count, English in owner text, wa.me format, "sent" vs outbound rows | Automated QA first, model second | Cheap, consistent | SQL | none | SQL in the QA run | Saeed | 3 Dec | checks run daily | proposed |
| 3 | No dry runs | Weekly 10-case regression via `test/assistant` | Regression testing | Prompt changes don't break | API | ~0.5 USD/week | Script | Saeed | 3 Dec | score ≥ 4.5/5 | proposed |
| 4 | No escape metric | Escapes log: every owner or Marsha correction → was it covered? | Defect-escape rate (QA practice) | Learn | qa file | none | Daily | Saeed | 1 Dec | log exists | proposed |
| 5 | Reel review after the fact | Pre-publish gate: reel id + PASS before scheduling | Gate before release | Fewer owner rejections | Kafu task | none | Kafu prompt step 4 points to the QA file | main chat | 3 Dec | 100% of reels | proposed |
| 6 | No flow tests | Booking → receipt → confirmation test on a staging receipt | E2E testing | Revenue path safe | qa skill | none | With Dhiab | Dhiab/Saeed | 7 Dec | test passes | proposed |
| 7 | — | Failure test: AI down → fallback line reaches the owner and Marsha | Recovery testing (§18) | Never silent | test endpoint | none | Simulate | Sultan | 7 Dec | fallback seen | proposed |
| 8 | — | 429 test: send results correct when WhatsApp throttles | Real 29 Nov failure | Truthful sends | d360 | none | Unit test | Sultan | 7 Dec | test | proposed |
| 9 | — | Tuesday test: Marsha messages held, urgent passes | RULES | Respect day off | sweep | none | Unit test | Sultan | 7 Dec | test | proposed |
| 10 | — | Offer sweep audit: sample 10 pending rows before each batch | Customer-safety | No wrong offers | ai_offer_blast | none | Daily during the blast | Saeed | first batch | 0 wrong recipients | proposed |
| 11 | — | Monthly checklist pruning | Checklist hygiene | Usable list | skill | none | Monthly | Saeed | 4 Dec | ≤ 40 items | proposed |
| 12 | — | Number spot-check of the weekly/monthly packs | Report accuracy KPI | Correct numbers | business-summary | none | Weekly | Saeed | 3 Dec | 100% match | planned |
| 13 | — | Story QA: the band, safe zone, tag present | Stories rules | Fewer reposts | media host | none | Daily 09:45 | Saeed | 1 Dec | 0 fixes after posting | proposed |
| 14 | — | Ads creative through QA (org_ops §A1.3 overlap) | Same standard paid and organic | Brand safety | Hamdan | none | Hamdan prompt | main chat | 7 Dec | 100% | proposed |
| 15 | — | Quarterly full E2E of all critical flows | §18 | Confidence | all | none | Quarterly | Saeed | Mar 2027 | report | planned |

## D. Work plan and KPIs
- **Daily:** the assistants' sample (≥ 20 messages) and the content gate.
- **Weekly:** the dry-run regression and the number spot-check.
- **Monthly:** the escapes review and checklist pruning.
- **Quarterly:** full E2E.

| KPI | Formula | Baseline | Target |
|---|---|---|---|
| Independent QA coverage | items with a separate QA record ÷ items | 0% | 100% of reels/ads; daily assistant sample |
| Escapes | owner or Marsha corrections on items that passed | no baseline | 0 |
| Checklist freshness | same-day additions ÷ owner corrections | no baseline | 100% |

## E. Execution
- **Skill upgraded (PR #194):** an independent-QA section, the 7-point assistant checklist from real 29 Nov errors, the dry-run procedure, critical flows, KPIs, the plan and 2 missing content rules.
- **Skill test on real data (this audit, acting as Saeed):** I applied the new assistant checklist to all 92 agent messages of 29 Nov (78 to Marsha, 14 to the owner). FIX findings:
  - false sent: 2;
  - wrong price correction: 1;
  - resent list: 1;
  - process talk: 21 + 7;
  - long: 19;
  - duplicates: 2 pairs;
  - English to the owner: 1.

  These became the entries in the Sheikha and Shamma registers. The checklist found every error the owner and Marsha had complained about, so it covers the real failure modes.
