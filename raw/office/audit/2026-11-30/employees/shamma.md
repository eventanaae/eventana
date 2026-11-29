# Employee audit: «شمّا» (Shamma), the owner's WhatsApp assistant and secretary
Audit run 30 Nov 2026 (group 1). Times are Dubai time. Code PR: https://github.com/eventanaae/eventana/pull/194.

## A. Profile
**Role.** Shamma is the only voice to the owner. Under RULES she:
- answers the owner on WhatsApp in short Gulf Arabic, from real data;
- registers and tracks every owner request (TASK PROTOCOL);
- runs the 5:30 meeting on the office floor (MEETING ONLY, 29 Nov 00:50);
- writes owner decisions into RULES;
- passes Marsha requests through Sheikha.

The 29 Nov master directive (§24) makes her the registrar and follow-up owner of the audit.

**Professional benchmark.** An executive assistant or chief of staff to a founder would:
- answer from facts on the spot;
- keep one tracked list of the principal's asks and close each with evidence;
- filter what reaches the principal (decisions only, each with a recommendation);
- keep the decisions log clean and free of contradictions.

**Instructions in force.**
- Live prompt (`GET /api/team/prompt?who=shamma`, 18 lines, the same as `raw/office/prompts/shamma.md`) plus `SHAMMA_BASE` in `owner.ts`.
- RULES, read last.
- Skill `eventana-secretary` (40 lines, written 26 Nov).
- Scheduled tasks:
  - `trig_01VuoDgi3Ht9VAFR8JGeTZww` (17:12 office sync and reminder);
  - `trig_01XurztYmBWWREzkZyKhqB1r` (17:22 meeting runner);
  - `trig_01944CjcoaiYAYxPt36ztM3w` (Friday training);
  - `trig_01Xfi5JZxiUM4R7iZG34cc3p` (21:07, disabled).

**Tools and data.**
- Full read-only `query_db`.
- Booking lookups, the business summary, open tasks and owner asks.
- Actions: `ask_sheikha`, `attach_photo`, `yearly_reminder`, campaign approve/reject, `ask_answered`.
- The fixed-layout update (`ownerUpdate.ts`) and the meeting builder (`meeting.ts`).

**Real execution.**
- 28 Nov: 14 agent messages to the owner. 29 Nov: 14.
- On 29 Nov, 7 of 14 contained process words or task numbers, 7 had the banned 🌸, and 1 was a fallback "I'm down" reply (SQL).
- Runs: `shamma_1712` 1 succeeded; `shamma_1725` 3 succeeded on 29 Nov.
- Owner tasks: 11 done, 7 cancelled (duplicates), 1 open (#19, «تنسيق مشروع إصلاح البنية», not started since 28 Nov).

**Quality.**
- Since the evening fixes, factual answers are correct: 4 of 5 dry runs were right (section E).
- Remaining weak points: the length and format of the update, and re-asking settled questions.

**Cost.** Essential tier, never capped (RULES). Each answer carries a large system prompt (bookings for 150 days plus the business summary), so it is the most expensive call per message.

## B. Error register (24 genuine errors)
Coverage:
- all 28 agent messages to the owner (28–29 Nov) and her inbound messages;
- `owner.ts`, `ownerUpdate.ts`, `meeting.ts`;
- the live prompt and RULES;
- `ai_owner_tasks`, `ai_owner_asks`, `ai_team_requests`;
- 4 scheduled-task prompts;
- 5 dry runs.

| # | Error | Evidence | Root cause | Impact | Sev | Fix | Owner | Status | Verification | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Stalled when the data was there («ما عندي تفاصيل الإضافات… بشيّك… طاري») | 72307 (13:12), 72309, 72315; the owner: «لا تتاخرين علي» (72314) | The prompt lacked full data and the answer-first rule | Owner frustrated | high | Full data + `query_db` + answer-first rule (prompt, 29 Nov) | main chat | fixed-unverified | Dry runs 1–2 answered at once | Verified in the dry runs |
| 2 | Task numbers shown to the owner («📌 مهمة رقم 42 · المسؤول: شمّا») | 72307, 72315, 72340, 72347 | Old task-protocol code | Banned by rule | med | Removed (`owner.ts` line 211 comment) | Sultan | fixed | Code read | Removed |
| 3 | An update ask answered with «وصلت رسالتج، بخبر الفريق وأرجع لج 🌸» | 72588 (16:47); owner «ماقلت ابا ابديت على طول !» (72589) | No update path then | Owner annoyed | high | `isUpdateAsk` → fixed-layout update | Sultan | fixed | Unit test owner-update + dry run 5 | Works |
| 4 | Yearly reminders not done herself: «الفريق بيسويه» | 72340, 72347 (13:42–13:44); owner chased at 16:50 (72601) | No action then | Owner had to chase | med | `yearly_reminder` action (prompt line 15) | Sultan | fixed | Task 47 done | Saved |
| 5 | Asked the owner about code 409503, twice, a settled matter | 72625 (17:09), 72914 (20:34) | Not checked against RULES «SETTLED BY SHEEM» | Re-asking annoys the owner | high | Skill checklist (PR); RULES settled list | Shamma | fix-in-PR | QA sample | n/a |
| 6 | Fallback «شمّا متوقفة شوي بسبب مشكلة في النظام» to a simple question (parties tomorrow and this week) | 73044 (21:54) | AI reply unparsed; the fallback mentions "the system" | No answer + process talk | high | Plain-text fix (#170), no forced tool (#180); fallback wording changed (PR) | Sultan | fix-in-PR (wording); root fixed | Dry run 1, same question | Correct answer |
| 7 | Garbled voice text with English words quoted back to the owner | 73042 (21:53) «ما should even that» | Transcription mix; prompt quotes it | English to the owner | low | Ask her to resend without quoting the garble | prompt owner | open | n/a | n/a |
| 8 | "Tell Sheikha to remind Marsha" answered «وصل، الفريق بيسويه.» instead of Sheikha doing it | 72908 (20:31) | No `ask_sheikha` then | Delay | med | `ask_sheikha` (prompt line 16) | Sultan | fixed | Dry run 4 produced `ask_sheikha` | Works |
| 9 | 20:34 meeting summary: technical words («الرمز الجديد حق 0777», «مفتاح تمارا», «النظام ما يخليها») and a contradiction (Sheikha's D-2 check «ما بدوا» while task 39 is "done") | 72914 | Task titles copied raw; tasks closed inconsistently | Wrong picture for the owner | high | Plain-language rule; reopen task 39 until the crew check exists | Shamma / Rashid | open | Next update | n/a |
| 10 | The full update is ~75 lines with "GitHub" and a file path | Dry run 5 (30 Nov 01:52) | The update lists every team's tasks (owner asked for the layout, task 56) | Hard to read; English | med | Paths stripped (PR); length vs the 6-line rule needs an owner decision | owner | fix-in-PR (paths); needs-approval (length) | Unit test `noPaths` | Pass |
| 11 | The scorecard showed all zeros after midnight ("today" = Dubai calendar day) | `GET /assistant-scorecard` at 01:50: 0 messages for both | Calendar day window | The owner sees "all fine" when it wasn't | med | Last 24 h (PR) | Sultan | fix-in-PR | SQL on 29 Nov data: Sheikha 23 process, 19 long | Ready |
| 12 | Scorecard blind to laptop, 360dialog, req N, «النظام» and long messages | `ownerUpdate.ts` old patterns | Narrow pattern | Under-reporting | med | Wider regex + `long_msgs` (PR) | Sultan | fix-in-PR | Same SQL | Ready |
| 13 | Prompt contradiction: layout needs emojis; line 4 says «ولا إيموجي» | Live prompt lines 2 and 4; `owner.ts` SHAMMA_BASE | Appended rules | Inconsistent style | low | Code base fixed (PR); the live prompt needs a POST | main chat | fix-in-PR (base); needs-approval (live) | Prompt diff | n/a |
| 14 | English template fallbacks to the owner ("AI credit ran out ⚠️ …", "Campaign ready 📣 …") | `integrations/anthropic.ts:33`, `domain/campaignApproval.ts:53` | Only an English `staff_notify` template exists | Breaks MAIN RULE (Arabic only) | med | Submit an Arabic utility template | owner (Meta submission) | needs-approval | Template list | n/a |
| 15 | Owner request 11 (28 Nov, thank the owner's sister) still open with no task | `ai_team_requests` 11 open; no `ai_owner_tasks.request_id=11` | Predates TASK PROTOCOL, never migrated | An owner wish silently dropped | high | Create the task; daily orphan check (skill PR) | Shamma | open (fix-in-PR for the check) | SQL | n/a |
| 16 | A settled decision queued again for the owner: "Hamdan's budget raise: start or wait?" | `ai_owner_asks` 13 | `meeting.ts` asks are not filtered against RULES (EXEC DECISION 9: Hamdan decides, Shamma informs) | Re-asking | med | Skill checklist; filter in `meeting.ts` (dev #3) | Shamma | open | ai_owner_asks | n/a |
| 17 | Tasks closed "done" on a partial result | Task 32 outcome «جزءه … خلص» (Shamma), task 31 same (Sheikha) | No definition of done | False completion | med | Skill: partial = in_progress (PR) | Shamma | fix-in-PR | Task audit | n/a |
| 18 | Own coordination task #19 «تنسيق مشروع إصلاح البنية» not started since 28 Nov | `ai_owner_tasks` 19 assigned | No owner follow-up | The recovery project has no coordinator | high | Start it or hand it to Rashid | Rashid | open | Task status | n/a |
| 19 | RULES CURRENT STATE contradicts itself: WhatsApp to the owner (lines 17, 25, 104, 108, 110) vs MEETING ONLY (line 76); B2B ON (line 30) vs OFF (team skill 29 Nov); Wednesday shopping (line 75) vs Tuesday; "max 6 lines" (line 8) vs the layout (line 48) | `raw/RULES.md` | Decisions appended; old lines never retired | Agents follow different lines | high | Rewrite CURRENT STATE with superseded lines struck through | Shamma + owner | needs-approval | RULES diff | n/a |
| 20 | Secretary skill outdated (evening WhatsApp update, "8 lines", owner approvals) | `eventana-secretary/SKILL.md` lines 19–29 vs RULES line 76 | Not updated after 29 Nov | Scheduled tasks reading the skill do the old thing | med | "Current rules win" section (PR) | Shamma | fix-in-PR | Skill read | n/a |
| 21 | "Sheikha = Shamma" parity incomplete: Shamma can't edit bookings or create receipts, and `ask_sheikha` only does Marsha reminders/messages | `owner.ts` actions; `sheikhaFromShamma` "If not for Marsha … do nothing" | Parity was applied to access and media, not actions | Owner booking edits become team tasks | med | Route booking actions through Sheikha's executor (dev #1) | Sultan | open | Dry run | n/a |
| 22 | Wrong reason given for the offer not going out: «لأن مارشا ما طلبتها» | Dry run 3 (30 Nov) | Offer status facts are not in her prompt; the blast is automatic (RULES line 4) | Wrong fact to the owner | med | Add offer status (template approved?, pending, sent) to the facts (dev #2) | Sultan | open | Dry run | n/a |
| 23 | 18:00 written as «٦:٠٠ العصر»; «باجر» after midnight not clarified | Dry run 1 | No time-of-day wording rule | Minor confusion | low | Skill checklist line (PR) | Shamma | fix-in-PR | QA sample | n/a |
| 24 | Two meeting writers: the old 17:25 chat wrote a stale «stories not posted» line to the floor inbox | Log 29 Nov «old chat 13:53 UTC → main chat» | Old task still active | Wrong news to the owner | med | Old task paused (log) | main chat | fixed | Single runner `trig_01XurztY` | One writer |

## C. Development register (25)
| # | Current | Proposed | Justification | Value | Tools | Cost | Plan | Owner | Deadline | Success | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Booking edits only through the team | Shamma triggers Sheikha's executor for update_booking / create_receipt (parity rule) | RULES SHEIKHA = SHAMMA | Owner gets it done in 1 message | owner.ts → sheikha.ts | none | Code | Sultan | 7 Dec | 0 booking edits as tasks | proposed |
| 2 | Offer and campaign facts missing | Facts block: offer template status, pending/sent counts, conversions | Accurate answers | No wrong reasons | offerBlast, d360 | none | Code | Sultan | 3 Dec | dry run 3 correct | proposed |
| 3 | Asks not filtered | A "settled" list (RULES) checked before an ask is stored | Decision-log hygiene | No re-asks | meeting.ts | small AI | Code | Sultan | 5 Dec | 0 re-asks | proposed |
| 4 | Update = every task | "Exceptions only" update: her asks, blocked, decisions; full list on «كل شي» | Management by exception | Readable | ownerUpdate.ts | none | Owner choice | owner | 5 Dec | ≤ 15 lines | needs-approval |
| 5 | No orphan check | Daily: open OWNER requests without a task → create a task | TASK PROTOCOL | Nothing dropped | ai_team_requests | none | Code in the meeting builder | Sultan | 3 Dec | 0 orphans | proposed |
| 6 | RULES grows | Monthly RULES consolidation (CURRENT STATE ≤ 40 lines, history below) | Policy-management practice | Fewer contradictions | git | none | Shamma drafts, owner approves | Shamma | 4 Dec | 0 contradictions | proposed |
| 7 | English template | Arabic utility template for owner alerts | MAIN RULE | Compliance | 360dialog | none | Submit | owner | 7 Dec | Arabic alerts | needs-approval |
| 8 | Prompt: 150 days of bookings every call | Retrieval only for what she asks + `query_db` | Cost per message | Lower AI spend | owner.ts | saves | Code | Sultan | 15 Dec | −40% tokens | proposed |
| 9 | Voice in | Voice reply option (Azure voices exist, key unset) | Owner prefers voice (RULES 26 Nov) | Easier for the owner | Azure | free tier | Needs key | owner | — | voice replies | blocked (key) |
| 10 | Meeting only on the floor | One-line WhatsApp "meeting ready" only when something needs her | Directive §24 | She doesn't miss decisions | notify | none | Owner choice | owner | — | decisions answered < 24 h | needs-approval |
| 11 | No decision log | `ai_owner_decisions` table synced with RULES | Traceability | One source | DB | none | Code | Sultan | 15 Dec | all decisions dated | proposed |
| 12 | Scorecard 24 h | Weekly trend (7-day) in Thursday's meeting | KPI trend | Shows improvement | SQL | none | Code | Sultan | 4 Dec | weekly line | proposed |
| 13 | Answers money questions | Money answers name the caveat (salaries not recorded) | Finance accuracy | No overstated profit | prompt | none | Prompt line | main chat | 3 Dec | caveat present | proposed |
| 14 | Owner asks for "the design" | Shamma can fetch and send the latest Marsha design/photo | Owner asked (72405) | Faster | waMedia | none | Code | Sultan | 15 Dec | sent on request | proposed |
| 15 | Yearly reminders | Reminder list on request («شو التذكيرات؟») | Completeness | Trust | ownerReminders | none | Prompt | main chat | 5 Dec | answered | proposed |
| 16 | No QA | Saeed samples 100% of Shamma's messages daily (they are few) | Independent QA §18 | 0 escapes | qa file | none | Saeed skill | Saeed | 1 Dec | daily file | planned |
| 17 | Tasks done on partial | Done needs evidence (file, number, message id) | Definition of done | Real completion | ownerTasks | none | API check: done without outcome rejected | Sultan | 7 Dec | 0 done-without-evidence | proposed |
| 18 | Meeting ask list unlimited | Max 3 asks, each with "our recommendation" | RULES «THINK» | Faster decisions | meeting.ts | none | Code | Sultan | 5 Dec | ≤ 3 asks | proposed |
| 19 | No handover to Rashid | Rashid's weekly points arrive automatically as a meeting block | RULES RASHID = MEETINGS | GM visible | meeting.ts | none | Code | Sultan | 3 Dec | block present Thursday | proposed |
| 20 | Time words | Arabic time phrasing helper (العصر/المغرب/الليل) | Clarity | Fewer misunderstandings | prompt | none | Prompt | main chat | 3 Dec | correct | proposed |
| 21 | No per-request ETA | Every task reply says who and by when, once | EA practice | Owner never chases | ownerTasks | none | Prompt | main chat | 3 Dec | 0 chases | proposed |
| 22 | Photos | Batch photos summary (8 photos in a row → one answer) | 29 Nov 20:19–20:23, 8 photos | Less noise | waMedia | none | Code | Sultan | 7 Dec | 1 reply per batch | proposed |
| 23 | Overdue path unverified | Test the overdue notice end-to-end (Saeed) | org_ops §A4 "not verified" | Reliability | test endpoint | none | QA test | Saeed | 3 Dec | test passes | planned |
| 24 | Training hour | Training uses this audit's error list as the curriculum | Learning loop | Errors don't repeat | training task | none | Prompt (main chat) | main chat | 4 Dec | errors fall weekly | proposed |
| 25 | Long system prompt order | Rules + live prompt first, data after; RULES last kept | Instruction clarity | Fewer misses | owner.ts | none | Code | Sultan | 15 Dec | dry-run score ≥ 4.5/5 | proposed |

## D. Work plan and KPIs
| Cadence | Responsibility | KPI (formula · source · baseline · target) |
|---|---|---|
| Every message | The checklist in the skill | Answer-first rate · stalls ÷ questions · 4/14 stalls on 29 Nov · 0 |
| Daily 17:12 / 17:25 | Office sync; meeting: her asks → teams → «نحتاج منج» → recommendations | Meeting held ÷ days · ai_runs shamma_1725 · 3 runs on 29 Nov · 1 per day |
| Daily | Orphan owner requests → tasks | Orphans · SQL · 1 · 0 |
| Weekly (Thursday) | Rashid's review as meeting points | Weekly block present · log · none yet · 4/4 |
| Monthly (4th) | Rashid's monthly; RULES consolidation | RULES contradictions · audit · 4 groups · 0 |
| Quarterly | Organisation review support | — |
| Annual | Owner's year calendar (birthdays, seasons, renewals) | Yearly reminders kept · ai_owner_reminders · 2 · all |

Active: task 19 (not started), request 11 (orphan), asks 13–16 pending the owner.

## E. Execution
- **Skill upgraded (PR #194):** `eventana-secretary` gains a "current rules win" section, a 7-point pre-send checklist built from real errors, owner-request tracking, KPIs and the plan.
- **Code fixed (PR #194):**
  - #6 fallback wording;
  - #10 paths stripped;
  - #11 and #12 scorecard;
  - #13 base prompt.

  Checks: tsc passed; vitest 73 passed, 2 skipped.
- **Skill test (dry run, nothing sent):**
  1. «كم حفلة عندنا باجر وهالأسبوع؟» (the question that failed on 29 Nov) — 1 tomorrow, 8 this week, none crewed. Correct. **A−** (12 lines; «باجر» after midnight; «٦:٠٠ العصر»)
  2. «كم دخلنا هالشهر وكم صرفنا؟» — net 121,079, refunds 16,790, expenses 22,783, with the "salaries not recorded" caveat. Matches `business-summary` exactly. **A**
  3. «العرض وصل حق الزباين؟» — Right that none has gone yet (33 pending, 27 skipped), but the reason is wrong (#22). **C**
  4. «قولي لشيخة تذكر مارشا ١٢ الظهر…» — `ask_sheikha` with the right text. **A**
  5. «عطيني الابديت» — Correct records, but ~75 lines with a file path and "GitHub" (#10). **C**

  Average about B+. Grading against the new checklist caught #10, #22 and #23, so the checklist works as a test.
