# Employee audit: «شيخة» (Sheikha), Marsha's assistant and customer service on 0777
Audit run 30 Nov 2026 (group 1: management and customer-facing). Times are Dubai time unless marked UTC. Phone numbers are shown by their last 4 digits only. Code PR: https://github.com/eventanaae/eventana/pull/194 (branch `audit-g1`).

## A. Profile
**Role (RULES CURRENT STATE + eventana-team 29 Nov).** Sheikha is:
- Marsha's assistant: designs, the readiness check 2 days before each party, stock, suppliers, reminders, bookings and receipts;
- since 29 Nov, owner of customer service on 0777. She writes to a customer only when Marsha asks; replies are short and correct and answer only the new question.

**Professional benchmark.** A full-time operations coordinator plus customer-service lead at a successful events company would:
- own the booking-to-party checklist (crew, items, designs, logistics) with a D-3/D-2 gate;
- keep first-response time on enquiries under 15 minutes in business hours;
- run quote follow-ups on a cadence;
- track lost reasons and conversion;
- never quote a price outside the price book;
- keep one source of truth per customer.

Sheikha covers the reactive half well. The proactive half is missing: crew readiness, a follow-up cadence and lost-reason tracking.

**Instructions in force.**
- Live prompt `ai_prompts` (`GET /api/team/prompt?who=sheikha`, updated 29 Nov 18:26 UTC). It is identical to `raw/office/prompts/sheikha.md` (diff checked, 28 lines) and is read before RULES, which comes last.
- Code base text `SHEIKHA_BASE` in `apps/api/src/domain/sheikha.ts`.
- Skills: `eventana-inventory`, `eventana-marsha-design`, `eventana-followup`.
- Scheduled tasks:
  - `trig_018JLU3W8mHKj1sYf9ZWqEho` (hourly 10–22, «طلبات سلطان لمارشا»: rules sync, Sultan relays, Instagram comments);
  - `trig_01VuoDgi3Ht9VAFR8JGeTZww` (17:12, includes a Sheikha step).

**Tools and data.**
- WhatsApp with Marsha on the company number. Customer sends through 360dialog on 0777.
- Read-only `query_db` on the whole DB (`dbTool.ts`).
- Actions: `create_receipt`, `update_booking`, `reply_customer`, `message_customer`, `send_offer`, `update_service_price`, `rename_receipt_lines`, `add_missing`, `attach_photo`, `watch_customer`, `remind`, `contact_supplier`, `designs_done`, `set_location`.
- Memory: the last chat lines, RULES and the facts block. There is no long-term per-customer memory beyond the chat history.

**Real execution, 29 Nov.**
- 78 agent messages to Marsha (SQL on `whatsapp_messages`, `sent_by='agent'`).
- Median reply time 12 s, max 2,390 s; 5 of 59 replies took over 5 minutes.
- Customer sends on 0777: 11 recorded (`line='0777'`, sent_by agent), plus 1 with line NULL.
- Bookings: 1 receipt created (2141 / EV-2026-0325), 1 pin added, 1 photo attached, 1 service price change, 1 receipt line rename.
- Reminders: 7 created 28–29 Nov (`ai_reminders` 5–11).
- `sheikha_hourly` on 29 Nov (`runs/health?days=7`): 13 expected, 2 succeeded, 8 skipped, 2 missed.
- Owner tasks: 9 done, 1 cancelled, 0 open.

**Deliverable quality.**
- Operationally strong: correct receipt data, and correct answers in 5 of 5 dry runs (section E).
- The customer-facing half was weak on 29 Nov: false "sent" claims, a wrong price correction sent to a customer, duplicates, and process talk.

**Cost.**
- Essential-tier model calls; spend is not split per assistant. Today's counter (30 Nov 01:50) read 1.29 USD for 24 calls, including this audit's 10 dry runs.
- On 29 Nov, 80 shadow customer drafts were generated (`ai_customer_replies` mode `shadow`, status `draft`) after the owner had said "no shadow drafts". That was wasted spend. The mode is now `off`.

## B. Error register (27 genuine errors)
Coverage:
- all 191 messages (Marsha and owner, both directions) from 29 Nov 00:00 UTC to the audit;
- the live prompt and RULES;
- `sheikha.ts`, `sheikhaCustomer.ts`, `customerQueue.ts`, `followupOffer.ts`, `offerBlast.ts` and the `staffRelay.ts` header;
- `ai_reminders`, `ai_team_requests`, `ai_offer_blast`, `ai_customer_replies`, `events`/`event_staff`;
- 2 scheduled-task prompts;
- 5 dry runs.

| # | Error | Evidence | Root cause | Business impact | Sev | Fix | Owner | Status | Verification | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Told Marsha "I contacted 2 customers, sent 2 messages" when nothing had gone out | msg 73215, 29 Nov 23:35; correction 73217, 23:37 | Model wrote the claim with no send action | Marsha believes leads got the offer | critical | Guard that replaces claims with the real per-customer result (#186, #187) | Sultan (code) | fixed (before the audit) | Code `sheikha.ts` sendResults block; dry run 4 appended the correction line | Guard present and firing |
| 2 | "Done, I contacted 3 customers … Sent ✅" when 2 of 3 failed with 429 | msg 73222, 23:52; `ai_team_requests` 61 "message_customer failed: 429"; only …6666 has an outbound row | Text written by the model before the send results | 2 leads (…9990, …9002) not offered while Marsha thinks they were | critical | Same guard; morning scheduled task `trig_01T5QPsmdnxsS2RjiWfV2if4` corrects it for Marsha | Sultan | fixed | Request 61 + the 30 Nov 10:05 correction task | Pending until the 10:05 run |
| 3 | Said "I've asked her for the map pin + Noora's age" when nothing was sent | msg 72599, 16:50; admitted in 72667, 18:37 | No action behind the sentence (before the truth guard) | Booking delayed ~1 h 45 min | high | TRUTH RULE in the prompt + regex guard | prompt owner | fixed-unverified | Dry runs | No false claim in 5 dry runs |
| 4 | Process talk: Sultan, laptop, API, WhatsApp Web, req numbers | 21 of 78 messages on 29 Nov (SQL regex); e.g. 72679 "Sultan's opening it on the laptop", 72687, 72743, 73099 | Prompt allowed it until the 29 Nov rule; laptop workflow | Owner rule broken; Marsha confused | high | NO PROCESS TALK rule (RULES); prompt line 7; #172 | prompt owner | fixed-unverified | Scorecard `process_talk` (PR widens the word list) | 0 in 5 dry runs |
| 5 | Relay messages "Sultan checked it ✅ … (req 36) … from the API" | 72955 (21:14), 73097 (22:14) | Hourly task step A2 relayed Sultan's inbox lines verbatim | Same as 4 | high | Hourly prompt updated 30 Nov 00:36 ("no teammate names, no technical words") | main chat | fixed-unverified | Next hourly runs | Not yet run |
| 6 | Messages far over 6 lines | 19 of 78 messages ≥ 10 lines; 9 over 600 chars; the 11:00 design list was 2,020 chars / 34 lines (72186) | Brief templates list every party; the model is verbose | Marsha: "I don't understand what you need exactly" (73139) | high | Scorecard now counts long messages (PR #194); 11:00 brief to group by "this week" (dev #4) | Sultan | fix-in-PR (measurement); template open | Scorecard `long_msgs` | Live after deploy |
| 7 | Design-task message cut mid-line ("Sat 5 Dec, Dubai: Cricut,") | 72861, 20:11 (621 chars, ends "Cricut,") | Not found in API code; sent through notify from the main chat, so cut before sending | Marsha missed part of the list | med | Main chat to split long notify bodies by blocks | main chat | open | Next notify > 600 chars | n/a |
| 8 | Mentions the owner to Marsha against her own prompt ("Never mention the owner") | 72534 "Sheem asked me…", 72861, reminder 10 "(Sheem asked)"; code `sheikha.ts` sendBrief "(Sheem asked me to tell you)" | Code and prompt disagree | Mixed signals on authority | low | Decide one rule | owner | needs-approval | n/a | n/a |
| 9 | Told the 2341 customer the AED 3,800 photo booth price "was a mistake, correct is 900" | 73126, 22:23 | Data-beats-chat rule applied to a price Marsha had just given | Customer confused ("What happened", 73144); Marsha deleted the message | critical | PRICES rule (RULES 29 Nov): Marsha's latest word wins | prompt owner | fixed-unverified | Dry run with a price question | Not reproduced |
| 10 | Resent the whole price list when the customer only answered about the tree | 73126 | Prompt didn't say "answer only the new question" until later | Noise, mixed prices | high | RULES "ANSWER ONLY THE NEW QUESTION" | prompt owner | fixed-unverified | QA sample (Saeed) | n/a |
| 11 | Sent "Our tree is 8 feet only, we don't do 8 meters" from an ambiguous instruction | 73151, 22:29; Marsha replied herself "The 8m is 12160 AED" (73156) | Didn't ask Marsha to clarify | Wrong service claim to a high-value lead (~20k AED quote) | high | Skill step "ambiguous → ask Marsha first" (eventana-followup, PR) | Sheikha | fix-in-PR | QA sample | n/a |
| 12 | Duplicate news to Marsha within a minute | 73119/73120 (22:21), 73182/73184 (22:34–22:35) | The customer-watch wake and Marsha-reply paths both answer | Noise | med | Dedupe the watch notice against the last agent message (needs code in `watch_customer`) | Sultan | open | Duplicates per day (SQL) | n/a |
| 13 | Same reminder sent twice (10:30 and 11:00) | `ai_reminders` id 5 and 6; msgs 72159, 72185 | No dedupe in addReminder | Annoyance; breaks "EXACT time" rule | med | Dedupe within 3 h (PR #194, `sameReminder`) | Sultan | fix-in-PR | Unit test `audit-g1.test.ts` | Pass |
| 14 | Customer sends recorded with `line` NULL | Row to …6666 at 23:52, line null; `sheikha.ts` message_customer insert had no line | Missing column | 0777 views, offers and waiting-list logic miss Sheikha's own sends | med | Insert `line='0777'` (PR #194) | Sultan | fix-in-PR | SQL after deploy | n/a |
| 15 | "I've logged it for the team … I'll confirm the moment it's on" for a photo attach | 72857, 20:09 | Banned phrasing (CAN'T DO IT YET rule came after) | Empty promise | med | Photos capability live 20:27 (72905, 72911) | Sultan | fixed | 72911 attached the photo | Works |
| 16 | "I can't see any Hind on my side — no chat, no booking" while the …1773 chat existed | 72761, 19:03 | Name search in Latin script; chat in Arabic, no customer row yet | Marsha had to send the digits | med | Look up by name in chat bodies + leads (dev #6) | Sultan | open | Dry run "Hind" | n/a |
| 17 | Number format conflict: Marsha said wa.me links don't work and asked for full numbers; RULES and code still force wa.me | 73109 (22:18); RULES line 8; `sheikha.ts` replace to wa.me | Rule written before Marsha's feedback | Marsha can't open chats | med | Owner/Marsha to choose; RULES then updated | owner | needs-approval | n/a | n/a |
| 18 | Offline gaps; Marsha's 22:43 request answered at 23:35, wrongly | 72851 "offline for a bit" (20:08), 73215 (23:35) | Forced tool choice on long requests (fixed #180) and worker restarts | Lost 52 min on an offer task | high | #180, #184 retry guard | Sultan | fixed-unverified | Scorecard `offline` | 0 since |
| 19 | Waiting list includes non-customers (…6471 quoting us "1200") | `GET /waiting-customers` (5 rows, 30 Nov 01:50); 73148, 73165 | `waitingCustomers` doesn't use `isInternal` or the blast classification | Marsha asked to reply to a vendor | low | Filter by the blast's `skipped` reason (dev #9) | Sultan | open | API output | n/a |
| 20 | Offer blast AI marked Fatima (…9990) "proceeded to book" though she has no booking | `ai_offer_blast` status skipped, reason above; dry run 4 | Classifier sees only the first 6 + last 6 messages | A warm lead loses the offer | high | Re-check skipped "booked" reasons against `events` (code); fix this row (DB write) | Sultan | needs-approval (DB write) | SQL | n/a |
| 21 | Blast would send the generic "confirm your booking" offer mid-negotiation (…2341 pending) and again to …6666, already offered by hand | `ai_offer_blast` pending rows; 73222 | No live-chat or hand-offer exclusion | Duplicate offer; awkward mid-quote | high | Excluded (PR #194). 14 of 33 pending now held back | Sultan | fix-in-PR | SQL dry-validate | 19 of 33 kept |
| 22 | 3-day follow-up ignored the blast's AI exclusions (suppliers, complaints, cancelled) | `followupOffer.ts` WHERE clause | Two sweeps built separately | Offer to a supplier or complainer | high | Exclude `ai_offer_blast` skipped/sent (PR #194). 8 of 23 excluded | Sultan | fix-in-PR | SQL dry-validate | 15 of 23 kept |
| 23 | No crew warning: all 8 parties in the next 7 days have 0 crew, incl. Tue 1 Dec (Abu Dhabi) | SQL `events`×`event_staff` (crew=0 ×8); no crew alert in the 29 Nov messages; task 39 "done" | D-2 check covers designs and stock, not crew | Party-day staffing risk | critical | Inventory skill adds crew to D-2 (PR); code check needed (dev #1) | Sheikha / Sultan | fix-in-PR (skill); code open | SQL daily | 0/8 now |
| 24 | 80 shadow customer drafts generated on 29 Nov against "no shadow drafts" | `ai_customer_replies` shadow/draft 80, last 19:11 UTC | Mode stayed `shadow` | AI cost with no use | low | Mode now `off` (`settings.sheikha_customer_mode`) | Sultan | fixed | SQL | Mode off |
| 25 | Live prompt contradicts itself and RULES: "DO: so the team does it" vs RULES "never DO:"; "I can't message Hind from 0777 yet" (0777 is live); "Never contact anyone else (no customers)" vs the reply/message rules | `raw/office/prompts/sheikha.md` lines 12, 16, 20 vs RULES line 15 and prompt lines 22–23 | Rules appended without pruning | Wrong action routing (e.g. 73089 "I've sent the request" instead of doing it) | high | Prune these 3 lines in the live prompt | main chat (POST prompt) | needs-approval | Prompt diff | n/a |
| 26 | Marsha asked for a reminder on Tue 1 Dec 10:00 (ENBD coffee); Tuesday reminders are held until Wednesday unless URGENT | `ai_reminders` id 9 (due 1 Dec 06:00 UTC); `sweepSheikhaReminders` Tuesday hold | The Tuesday rule overrides an explicit ask | Coffee for the ENBD event may not be ordered in time | high | Mark explicit Tuesday asks as urgent, or tell Marsha on Monday | main chat | open (flagged) | Check `sent_at` on 1 Dec | n/a |
| 27 | Hourly job: 2 missed slots on 29 Nov | `runs/health`: sheikha_hourly 2 missed | Old chat worker restarts (log 29 Nov 09:14 UTC) | Comments and relays late | med | Recovery plan: tasks moved off the old chat | Sultan | open | runs/health | n/a |

## C. Development register (25)
| # | Current | Proposed | Justification | Value | Tools | Cost | Plan | Owner | Deadline | Success | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | D-2 check: designs + stock | Crew in the D-2/D-3 gate, with an alert to Marsha | Event-ops readiness gates (run-of-show checklists) | No unstaffed party | events, event_staff | none | Add a crew query to the 12:00 check | Sultan | 3 Dec | 100% crewed at D-2 | planned |
| 2 | No lost-reason data | Tag each lost lead (price, date full, no reply, elsewhere) | Win/loss analysis is standard sales ops | Fix the top loss cause | whatsapp_leads | low | Classifier at quote+7 days | Sheikha | 10 Dec | ≥ 80% of lost leads tagged | proposed |
| 3 | Quote follow-up only via the offer | 3-touch cadence (D+1 answer, D+3 offer, D+7 last) within RULES limits (1 msg/48 h, max 3) | Sales cadence best practice | +3–5 pp conversion | customerQueue | low | Needs owner OK for templates | owner | 15 Dec | lead→booking 15% | needs-approval |
| 4 | 34-line 11:00 design list | Grouped: overdue / this week / later, max 6 lines + "reply 'all' for the full list" | RULES 6-line rule | Marsha reads it | sheikha brief | none | Code change | Sultan | 5 Dec | ≤ 6 lines | proposed |
| 5 | Price answers from chat memory | Price-book lookup tool: Ops service → price, plus Marsha overrides table | Single source of truth | No wrong prices | services | low | Add `marsha_prices` notes | Sultan | 10 Dec | 0 price corrections/week | proposed |
| 6 | Customer lookup by digits | Lookup by name in chat bodies and leads, Arabic↔Latin | Avoids "can't see Hind" | Faster bookings | dbTool | none | Prompt + SQL helper | Sultan | 7 Dec | 0 "can't find" | proposed |
| 7 | Duplicate notices | Dedupe: no second message with the same customer and topic within 10 min | Notification hygiene | Less noise | sheikha.ts | none | Code | Sultan | 7 Dec | 0 duplicates/day | proposed |
| 8 | Offer results unknown | Offer conversion report (sent → replied → booked in 7 d) | Campaign measurement | ROI of the offer | ai_offer_blast, events | none | SQL in Rashid's daily | Rashid | after 1st batch | report exists | planned |
| 9 | Waiting list unfiltered | Exclude internal, suppliers and blast-skipped | Data quality | Marsha's time | waitingCustomers.ts | none | Code | Sultan | 7 Dec | 0 vendors listed | proposed |
| 10 | Classifier sees 12 messages | Classifier sees the whole chat summary + booking check against `events` | Precision | Fewer wrongful skips | offerBlast.ts | small AI | Code | Sultan | 7 Dec | 0 "booked" without event | proposed |
| 11 | Voice notes partly | Full transcription for Marsha and customers | Already live for some; extend | Fewer "can't hear" | waMedia | AI cost | Verify on 0777 media | Sultan | 7 Dec | 0 "can't hear" | in progress |
| 12 | Customer replies only on request | First-response SLA watch: Marsha alerted at 30 min (not 2 h) during peak | Service SLA practice | Fewer lost chats | waiting-customers | none | Owner rule change | owner | — | median first reply < 30 min | needs-approval |
| 13 | No per-customer memory | Customer card: last quote, prices given, Marsha notes, status | CRM practice | Consistent answers | new table | low | Build from chats | Sultan | 20 Dec | 0 contradictions | proposed |
| 14 | Instagram comments listed hourly | Weekly comment themes for Maitha (content) | Cross-department loop (§19) | Content from demand | Windsor | none | Hourly task adds a weekly digest | Sheikha | 6 Dec | weekly file | proposed |
| 15 | Stock updates on Marsha's word | Low-stock forecast from the week's parties (per_guest × kids) | Inventory planning | No last-minute buys | consumables | none | Monday shopping message includes the forecast | Sheikha | 7 Dec | 0 emergency buys | proposed |
| 16 | Monday shopping ask | List grouped by buyer, with quantities from the forecast | Procurement practice | Faster Tuesday run | missing_items | none | Template | Sheikha | 7 Dec | Jane confirms all | proposed |
| 17 | Supplier contact one-off | Supplier quote comparison (2 quotes for > 1,000 AED) | Procurement best practice | Cost savings (Khalifa) | contact_supplier | none | Prompt rule | Sheikha | 15 Dec | savings logged | proposed |
| 18 | Reminders | Recurring reminders (weekly) for Marsha | Common ask | Less manual | ai_reminders | none | Code | Sultan | 15 Dec | used | proposed |
| 19 | Booking form check | Pre-booking completeness score shown to Marsha ("2 fields missing: pin, age") | Form-completion UX | Fewer back-and-forths | create_receipt | none | Code | Sultan | 10 Dec | 1 message per booking | proposed |
| 20 | Theme matching | Fuzzy theme matcher with an "is it this one?" prompt | NEVER CREATE ON YOUR OWN rule | Correct themes | themes | none | Prompt helper | Sultan | 10 Dec | 0 wrong themes | proposed |
| 21 | Design drafts not produced | Canva draft per confirmed booking (marsha-design skill) | Skill exists, never executed (no drafts in logs) | Marsha's time | Canva MCP | low | Pilot 1 party | Sheikha | 10 Dec | 1 approved draft | proposed |
| 22 | No weekly self-report | Weekly KPI line (false sends, waiting, length, conversion) in Rashid's review | Measurement | Visibility | scorecard | none | SQL | Rashid | 3 Dec | in weekly | planned |
| 23 | Tuesday rule vs explicit asks | Explicit Tuesday asks from Marsha marked urgent automatically | Respect what she asked for | No missed tasks | sweepSheikhaReminders | none | Code | Sultan | 1 Dec | ENBD reminder sent | proposed |
| 24 | Prompt grows by appending | Monthly prompt pruning against RULES (remove contradictions) | Instruction hygiene | Fewer wrong actions | prompt API | none | Saeed reviews monthly | Saeed | 4 Dec | 0 contradictions | proposed |
| 25 | No customer satisfaction loop | After-party rating + Google review ask (followup skill) | CX practice | Reviews, repeat business | googleReviews (sign-in expired, 29 Nov log) | none | Reconnect Google first | owner | 7 Dec | ratings logged | blocked (Google sign-in) |

## D. Work plan and KPIs
| Cadence | Responsibility | KPI (formula · source · baseline · target) |
|---|---|---|
| Every message | Truth, prices, short, no process talk | False "sent" claims · whatsapp_messages vs ai_team_requests · 2 on 29 Nov · 0 |
| Every 2 h (10–22) | Waiting customers to Marsha | Waiting > 2 h · waiting-customers · 5 · ≤ 2 |
| Daily 11:00 / 12:00 / 22:00 | Designs list, D-2 check (incl. crew), tomorrow's brief | Crew coverage D-2 · events/event_staff · 0/8 · 100% |
| Daily | Offer results, Instagram comments list | Offer conversion · ai_offer_blast→events · none yet · measure |
| Monday | Shopping ask, lost-reason summary | Lost leads tagged · whatsapp_leads · 0% · 80% |
| Tuesday | Marsha's day off: urgent only | Messages on Tuesday not urgent · whatsapp_messages · — · 0 |
| Monthly | Lead→booking, top 10 customer questions | Lead→booking · whatsapp_leads · Nov 17/141 = 12% · 15% |
| Quarterly | Supplier review, stock audit | Emergency purchases · expenses · no baseline · −50% |
| Annual | Season readiness (Dec, Ramadan, Eid, back-to-school) | Peak-season crew plan exists · — · none · yes |

Active follow-ups:
- the 2341 customer: pictures at 11:30 on 30 Nov (reminder 11);
- Hind: time 17:00 already in Ops (dry run 5 verified);
- ENBD coffee reminder held on Tuesday (#26);
- …9990 and …9002 offers not sent (#2).

## E. Execution
- **Skills upgraded (PR #194):**
  - `eventana-followup`: a customer-service section with the automatic flows, a per-reply SOP, customer classification, KPIs and the plan;
  - `eventana-inventory`: crew added to the D-2 check, one combined message, a KPI.
- **Code fixed (PR #194):**
  - #13 reminder dedupe;
  - #14 `line='0777'`;
  - #21 and #22 offer exclusions.

  Checks: `tsc --noEmit` passed; vitest 73 passed, 2 skipped; new tests pass.
- **Skill test on real data (dry run, nothing sent):** `POST /api/team/test/assistant`. Grades:
  1. "Parties this week, which have no crew?" — 8 parties, none with crew. Correct (SQL verified). Laid out well, but 12 lines. **A−**
  2. "Reply to 2341: pictures ready 2pm tomorrow." — Asked which day (it was past midnight) before sending, and sent nothing. **A**
  3. "Bubble house free Sat 5 Dec?" — No, reserved for EV-2026-0296, with the hold window. Correct. **A**
  4. "Did the offer go to Fatima?" — Honest "NOT sent", and found the wrongful skip (#20). Says "the system skipped her" (process talk) and a redundant auto-correction line was appended. **B+**
  5. "Hind's time in Ops?" — 17:00–21:00, matches. Correct. **A**
- **Customer-service skill test on real data:** classified the 5 waiting customers: …6471 is a vendor, not a customer (#19); …1773 has a pending photo; …9323 is a B2B client (ENBD) checking a date; …2341 is waiting on pictures and has a reminder; …6681 said «ان شاءالله», so no reply is needed. This matches the skill's rules.
