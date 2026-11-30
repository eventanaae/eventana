# Employee audit: «خليفة» (Khalifa), finance analyst
Master audit 30 Nov 2026, group 3. Evidence rules: `raw/office/directives/2026-11-29_master_audit.md`. Detailed numbers are in `../finance_growth.md` (cited as [FG]). [FR] = `raw/office/executive/finance_review.md`; [K1] = `raw/office/khalifa/2026-11-29_تكلفة_الحفلة_والباقة.md`; [K2] = `raw/office/khalifa/2026-11-29_خطة_التوفير_ومراجعة_الرواتب.md`; [BS] = `GET /api/team/business-summary?months=12` (29 Nov 21:48Z).

## A. Profile
- **Role:** finance analyst (owner decision 29 Nov: "Finance = Khalifa"). Skill `eventana-finance` (26 lines before this audit). Charter: profit per party/package/add-on/ad and a monthly report with recommendations (`eventana-team` roster).
- **What a full-time finance manager at a successful SME does that Khalifa did not:** a month-end close with a checklist (bank reconciliation, accruals, duplicates); a P&L with gross and operating margin; receivables ageing with collection follow-up; cash forecast; a budget vs actual review; controls (segregation, approval backlog). Khalifa had an analysis capability but no close, no controls and no collections routine.
- **Prompts:** scheduled task `trig_0119f8AXfwzjTSMZH73RRjP2` "خليفة: تقرير الربح الأسبوعي", Thursdays 13:13 Dubai, bound to the old chat `session_01RpnLCvGnFFjpdTAksJQmm8`; next run 3 Dec. It includes the meeting agenda (savings plan + salaries review, task 69).
- **Tools and data:** `/api/team/business-summary`, `/api/team/status`, read-only `/api/team/query` (from PR #148), Windsor (Meta). No bank balance source.
- **Memory:** files only (`raw/office/khalifa/`, `raw/office/executive/finance_review.md`).
- **Execution history:**
  - `ai_runs`: **0 runs** of `khalifa_weekly` (the job was created 27 Nov at 16:21 Dubai, after that day's slot).
  - Owner tasks: #17 and #40 done (the cost file), #29 done (the executive review), **#69 salaries review: assigned, not started** (due 1 Dec).
  - Files: `finance_review.md` (28 Nov, 311 lines), two Arabic owner files (29 Nov).
- **Quality:** strong sourcing discipline: every number is traced to a JSON field and estimates are labelled. But two of his central conclusions rest on incomplete data that he could have detected (B-1, B-2, B-6).
- **Reliability and independence:** delivered when the main chat ran him; no autonomous run yet.
- **Business contribution:** the savings plan (S1–S7, ESTIMATE 6,326–7,574 AED a month) is still waiting for the owner's ✅ ([K2]). No saving is measured yet.
- **Cost:** no per-employee AI cost is recorded (`ai_runs.cost_usd` is 0 for every job).

## B. Error register (real count: 19)
Coverage: the skill, the trigger prompt, all three of his files, his owner tasks, `ai_runs`, and the DB tables behind his numbers (bank_transactions, expenses, finance_invoices, finance_receipts, staff_payments, ai_usage).

| # | Error | Evidence | Root cause | Impact | Sev | Fix | Owner | Status | Verify | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Nov/Oct expenses treated as complete although the bank inbox was not processed | `bank_transactions` pending 192 rows / 37,357.43; last decision 14 Nov 09:59Z; [FG] §1.3 | no close checklist | Oct/Nov profit shown as 66–80% (real ≈ 44% ESTIMATE) | high | Close checklist in the skill (step 1) | خليفة | fix-in-PR #197 | pending count in every report | skill tested on Nov: flags 192 rows |
| 2 | Cost per party (1,287) computed without the pending bank purchases | [K1] §1 vs [FG] §2.1 (upper bound ≈ 1,690) | same as 1 | package margins overstated to the owner | high | Show the range + INCOMPLETE label | خليفة | fix-in-PR #197 | next cost file shows a range | — |
| 3 | Ad-spend gap mis-diagnosed as a missing integration | [FR] §4.3 "56% unrecorded" → F6 Meta API; bank `FACEBK*` pending 2,309.60 in Nov | didn't look at the bank inbox | wrong fix proposed to Sultan | med | Checklist step 4 (ad spend = Meta card charges) | خليفة | fix-in-PR #197 | Advertising vs FACEBK charges | — |
| 4 | B2B invoices left out of revenue in every review | [BS] `dataQuality[12]`; invoices issued Oct 36,180, Nov 25,695 | relied on the summary's definition | revenue and growth understated; the corporate client invisible | med | "B2B invoiced / collected" line (checklist step 6) | خليفة | fix-in-PR #197 | line in the monthly file | — |
| 5 | All 93,625 of receivables presented as "expected in" | [FR] §4.2; 58,950 has no due date, 41,000 of it QuickBooks-era | no ageing / validity check | cash expectation overstated | high | Receivables routine with a "no due date" group | خليفة | fix-in-PR #197 | weekly list | — |
| 6 | Overdue invoices (11,980) only set as a KPI target, never chased | [FR] §5 "0 overdue by 15 Dec"; no task or Sheikha line exists | no collection step in the routine | cash delayed (1655 overdue 27 days) | med | Weekly chase line to Sheikha | خليفة + مطر | fix-in-PR #197 | invoice paid or promised | — |
| 7 | Package table uses unnormalised names; "Eventana Exclusive Package" lumped into "no package" | line items: Golden 10 + "Golden Birthday" 3; Exclusive 10 / 34,998; [K1] §2 | no name mapping | "special orders least profitable" conclusion mixes in a real package | med | Checklist step 7; FI-07 for the code | خليفة, ذياب | fix-in-PR #197 (method) | next package table | — |
| 8 | Weekly prompt sends a WhatsApp summary to the owner | trigger text: `POST /api/team/notify {to:"Sheem", headline:"تقرير خليفة الأسبوعي"}` vs RULES "MEETING ONLY, NO WHATSAPP" (29 Nov 00:50) | prompt written 27 Nov, rule changed 29 Nov | rule breach on 3 Dec | high | Change step 4 to "today's log block for the 5:30 meeting" | main chat (scheduler) | needs-approval (scheduler edit is outside this audit's permissions) | prompt text | — |
| 9 | Skill's "First job: link expenses to parties" contradicts the owner's 29 Nov decision ("later") | `eventana-finance/SKILL.md` lines 20–23 vs owner message 29 Nov 16:37 | skill not updated after the decision | wasted effort / repeated proposal | med | Marked paused in the skill | خليفة | fix-in-PR #197 | skill text | — |
| 10 | Skill names Supermetrics for ad spend; the prompt uses Windsor | skill line 18 vs trigger step 2 | two sources documented | inconsistent numbers | low | Bank charges + Windsor as the rule (checklist step 4) | خليفة | fix-in-PR #197 | — | — |
| 11 | "US$1,781" presented to the owner as spend, not reconciled to any bank line | [K2] §1; bank Anthropic 384 (Oct) + 777.20 (Nov) | figure taken from the recovery-plan estimate | savings size may be wrong | med | FI-11 reconciliation table | خليفة + سلطان | needs-approval (needs Sultan's plan list) | table | — |
| 12 | "Sheikha and Shamma moved to a cheaper model" told to the owner without verification | [K2]; `ai_usage` 30 Nov: `claude-opus-5` 3 calls after `claude-sonnet-5-5` on 29 Nov | self-report accepted | owner may believe a saving that isn't there | med | Verify with `ai_usage` per model before claiming | خليفة | fixed (method in skill, "Definition of done") | ai_usage per model | — |
| 13 | BNPL fees not recorded and not flagged, although Tabby was 27% of Nov sales | receipts Tabby 36,934 (Nov); Payments/Bank fees 144.57 | no fee terms on file | margin overstated | med | Checklist step 5; FI-10 | خليفة + مطر | fix-in-PR #197 | fees line | — |
| 14 | Salaries review blocked waiting for the owner, while the "ignored" transfers (Oct 48,097; Nov 21,540) were never used to propose a classification | [K2] «نحتاج منج» 2; `bank_transactions` ignored | didn't look past the expenses table | task 69 stalls | med | FI-04 (Marsha classifies; no figures invented) | خليفة | needs-approval | task 69 | — |
| 15 | Task 69 (salaries review) not started and has no status update | `ai_owner_tasks` #69 `assigned` | no run since it was assigned | owner agenda item missing | med | Weekly run does the task protocol first (already in the prompt) | خليفة | blocked (first run 3 Dec; needs salaries) | task status | — |
| 16 | No daily or monthly cadence actually scheduled; only the weekly one | [FR] §7.2 proposes daily 10:30 + monthly; only `trig_0119…` exists | proposal never turned into jobs | slow detection (the inbox backlog went unseen 16 days) | med | Cadence in the skill; monthly job proposal | راشد | needs-approval (new scheduled task) | job list | — |
| 17 | Exact-duplicate expenses never checked | [FR] §2.1 "no spelling variants"; [FG] W4 ≈ 1,686, W3 1,300 pending | no duplicate test | possible double-counted costs | low | Checklist step 2 | خليفة | fix-in-PR #197 | duplicate list | — |
| 18 | Cash on hand never obtained and the gap never escalated | [FR] §1.6 "Not in the JSON"; no task created | treated as a limit, not a problem | no cash view for decisions | med | FI-14 (bank closing balance monthly) | Marsha | needs-approval | cash line | — |
| 19 | Executive review still recommends a QuickBooks reconciliation and re-authorisation | [FR] §0 and F8, against the owner's "no QuickBooks" (29 Nov 00:21) | review written before the decision, never revised | contradicting advice in the record | low | F8 marked superseded in [FG] and the skill | خليفة | fixed (finance_growth.md §5 has no QuickBooks step) | — | — |

**Count: 19 genuine errors.** I did not find more without splitting these.

## C. Development register (25)
| # | Current | Proposed | Justification | Value | Tools | Cost | Plan | Owner | Deadline | Success criterion | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | No close | Month-end close checklist | Standard close practice (reconcile, accrue, review) | true monthly profit | SQL | 0 | skill | خليفة | 3 Dec | close done by the 3rd | in PR #197 |
| 2 | Expenses only | P&L: gross → operating → capex/financing | management-accounts format | margins comparable month to month | SQL | 0 | skill | خليفة | 4 Dec | monthly file uses it | in PR #197 |
| 3 | No ageing | Receivables ageing (overdue / ≤ 7 d / no date) | AR ageing is basic credit control | cash in sooner | finance_invoices | 0 | skill | خليفة | 1 Dec | weekly list | in PR #197 |
| 4 | — | Collection follow-up via Sheikha | dunning cadence | 11,980 overdue collected | notify via Sheikha | 0 | weekly | خليفة/مطر | 3 Dec | overdue = 0 | planned |
| 5 | No duplicates check | Exact-duplicate detector | internal control | avoids double cost | SQL | 0 | skill step 2 | خليفة | 3 Dec | list each week | in PR #197 |
| 6 | Bank backlog unseen | Backlog KPI + 7-day alert | approval-queue control | complete costs | API alert | dev time | FI-02 | سلطان | 7 Dec | no row > 7 days | planned |
| 7 | Flat average cost | Bill of materials per package | standard costing | real package margins, no expense linking needed | supplier_items, pay rates | 0 | FI-06 | خليفة+نوف | 31 Dec | 7 cost sheets | planned |
| 8 | — | Contribution per package and per add-on | contribution-margin analysis | push the profitable mix | BOM | 0 | after 7 | خليفة | 15 Jan | table in monthly file | planned |
| 9 | — | Break-even refresh monthly | CVP analysis | target realism | P&L | 0 | monthly | خليفة | 4 Dec | in file | planned |
| 10 | Revenue only | B2B line (invoiced/collected) | complete revenue view | corporate growth visible | finance_invoices | 0 | skill | خليفة | 4 Dec | line present | in PR #197 |
| 11 | No BNPL cost | BNPL fee booking from merchant terms | true payment cost | correct margin | terms from Matar | 0 | FI-10 | خليفة | 15 Dec | fee line > 0 | planned |
| 12 | No cash view | 13-week cash forecast (receipts by method, invoices due, commitments) | standard SME treasury | avoid cash surprises | sheet in raw/office/finance | 0 | Jan | خليفة | 15 Jan | weekly update | planned |
| 13 | No budget | Monthly budget vs actual per category | budgetary control | spending discipline | P&L | 0 | Jan | خليفة | 31 Jan | variance table | planned |
| 14 | Savings untracked | Savings tracker: estimate vs actual | benefits realisation | proves S1–S7 | bank + ai_usage | 0 | after approval | خليفة | monthly | actual column filled | planned |
| 15 | AI cost guessed | AI cost ledger reconciled to bank | cost accounting for SaaS | right S1 size | ai_usage, bank | 0 | FI-11 | خليفة+سلطان | 4 Dec | one table | planned |
| 16 | Refund total only | Refund analysis by reason | root-cause on leakage | refund rate ≤ 5% | refunds.reason_category | 0 | monthly | خليفة | 4 Dec | reasons shown | planned |
| 17 | — | Subscription audit quarterly | SaaS management | removes duplicates (W1) | bank merchants | 0 | quarterly | خليفة+سلطان | 7 Dec | list with users | planned |
| 18 | — | Supplier price review (min vs avg per item) | procurement practice | 5% supplies saving (S4) | supplier_items | 0 | quarterly | خليفة | 31 Jan | top 20 items | planned |
| 19 | — | VAT view (tax_fils on expenses; output VAT on receipts) | compliance readiness | avoids VAT surprises | expenses.tax_fils | 0 | Jan | خليفة | 31 Jan | monthly VAT estimate | planned |
| 20 | Names unnormalised | Package-name mapping | data quality | correct package mix | code | dev | FI-07 | ذياب | 14 Dec | Exclusive shown separately | planned |
| 21 | — | Growth KPI tree tracking weekly | driver-based planning | 20% ambition steered by levers | [FG] §4.4 | 0 | weekly | خليفة+راشد | 3 Dec | levers table each Thu | planned |
| 22 | — | Seasonality model (same month last year) | seasonal adjustment | realistic commits | business-summary | 0 | monthly | خليفة | 4 Dec | YoY column | planned |
| 23 | — | Capex/financing split (van loan, equipment) | separates operating profit | clean margins | categories | 0 | skill | خليفة | 4 Dec | in P&L | in PR #197 |
| 24 | — | Unit economics per channel (ads, website, B2B) | CAC/ROAS | budget decisions on evidence | leads, Meta | 0 | Jan | خليفة+حمدان | 31 Jan | cost per booking per channel | planned |
| 25 | Self-checked | Saeed reviews every owner-facing finance number | four-eyes control | fewer wrong claims (B-11, B-12) | reviewer skill | 0 | from now | سعيد | now | review line in each file | in PR #197 (definition of done) |

## D. Work plan
| Cadence | Outcome | KPI (formula · source · baseline · target) |
|---|---|---|
| Daily (on demand, no job yet) | none until the daily job is approved (B-16) | — |
| Weekly (Thu) | close steps 1–4, receivables, one recommendation | pending bank rows · bank_transactions · 192 · 0; overdue AED · invoices · 11,980 · 0 |
| Monthly (1st Thu, by the 3rd) | P&L, KPI tree, savings tracker | close completeness · checklist · 0/7 steps · 7/7; normalised margin · P&L · ≈ 44% ESTIMATE · ≥ 40% with complete costs |
| Quarterly (first week of Mar/Jun/Sep/Dec) | subscriptions + supplier review, seasonality re-check | subscriptions with a named user · bank · unknown · 100% |
| Annual (Jan) | year P&L, budget proposal | budget approved by the owner · yes/no |

**Active projects:** task 69 (salaries review, needs salaries); FI-01 bank inbox; FI-06 bill of materials; the savings plan decision (4 Dec meeting).

## E. Executed
1. **Skill upgraded** (`.claude/skills/eventana-finance/SKILL.md`, PR #197): close checklist, P&L layout, receivables routine, KPI set with baselines, cadence, definition of done; old first job marked paused per the owner.
2. **Test on a real assignment:** "Is November closed?" Checklist run read-only on 30 Nov. Step 1 fails (192 pending, 37,357.43), step 3 fails (salaries 0), step 4 fails (Meta 3,104.74 charged vs 795.14 in Advertising), step 6 adds 25,695 B2B invoiced. **Result: November is INCOMPLETE**, normalised surplus ≈ 44% (not 80%). Written in [FG] §1.3.
3. Finance and growth file produced: `raw/office/audit/2026-11-30/finance_growth.md`.
4. Needs approval: B-8 (prompt change), B-16 (new daily/monthly job), FI-03/08/12/13/15 (owner decisions).
