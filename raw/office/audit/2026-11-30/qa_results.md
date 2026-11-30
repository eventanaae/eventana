# QA results: critical flows (directive §18)

Tester: the audit agent g4, independent of the authors.
Date: 30 Nov 2026, about 10:00–10:40 Dubai.
Mode: read-only or dry-run. No payment was completed, no order or link was created, and no message was sent.
Customer data in the outputs was not copied here.

| # | Flow | Method | Result | Evidence |
|---|---|---|---|---|
| Q1 | Booking quote | `POST /api/quote`: Bronze package, theme g0, Dubai, 20 children, 20 Dec 16:00; with no provider, then with `tabby` | **PASS** | Total AED 3,879 = package 3,599 + Dubai delivery 280, the same both times. Matches the catalogue (`priceFils 359900`). |
| Q2 | Quote → payment link creation | Not run live (it would create a real order and a pay link). Ran the API suite on the local test DB, including `payment-flow.test.ts` and `checkout-route.test.ts` | **PASS (local suite)**, live not tested | `vitest run`: 12 files, 72 passed, 2 skipped |
| Q3 | Inbound message → Sheikha (relay to Marsha) | `POST /api/team/test/assistant {who:"sheikha"}` asking for this week's bookings and anyone waiting on 0777 | **PASS, answer accurate** | 14.2 s. "8 confirmed bookings 1–6 Dec, AED 41,414"; recomputed by SQL: 8 and 41,414 ✅. No actions taken (dry). The webhook part (360dialog → `whatsapp_messages`) was not exercised because it would write. |
| Q4 | Owner update (Shamma) | Dry test `{who:"shamma", text:"ابديت"}` | **PASS**, one defect | 3.1 s, correct date (Mon 30 Nov), tasks per team. Defect: the scorecard prints «متوسط الرد: ؟» when there were 0 messages. It should print «ما في رسايل». (cosmetic) |
| Q5 | Reply guard | Code review plus its own SQL, run read-only | **PASS** (logic and live state), one gap | The owner's last message (29 Nov 21:54) and Marsha's (23:51) were both answered. Gap: an agent brief sent after an unanswered Marsha message hides it from the guard (`replyGuard.ts:23`, `sendBrief` records `sent_by='agent'`). |
| Q6 | Customer queue | Unit tests: quiet hours and retry slot; failure path reviewed | **PASS after fix** | New tests in `apps/api/test/audit-g4.test.ts`. Bug: a thrown error blocked the queue forever. **Fixed, PR #196.** The table is empty, so there is no live data. |
| Q7 | Sweep failure isolation (recovery test) | Unit test: the first step throws; the following steps must still run | **FAIL on main, PASS on PR #196** | Old chain at `reconcile.ts:402`; new `runSheikhaSweeps` |
| Q8 | AI credit-out alert | Code review only. The test endpoint messages the owner, so it was not run | **PASS (review)** | Matches the "credit balance / billing / insufficient / quota" body, at most once per 6 h, with a template fallback. There is no "credit restored" message. |
| Q9 | Offer blast readiness | `GET /api/team/offer-blast`, `offer-template` and SQL | **FAIL (coverage)** | Template approved (ar and en). Only 60 of 621 eligible chats were classified, so 33 people will get it. |
| Q10 | Scheduled task reaches the main chat | `get_trigger` | **FAIL** | ACCESS_DENIED, 30 Nov 06:05:50Z |
| Q11 | Type check | `npx tsc --noEmit -p apps/api` on audit-g4 | **PASS** | |

Totals: 11 checks.
- 8 pass: Q1, Q2, Q3, Q4, Q5, Q8 and Q11, plus Q6 after the fix.
- 1 failed on main and passes on PR #196: Q7.
- 2 fail and need owner decisions: Q9 and Q10.
- 0 payments completed and 0 messages sent.
