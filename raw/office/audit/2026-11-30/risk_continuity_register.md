# Risk and continuity register (directive §23.16)

Owner: «سلطان» (systems), with «راشد» accountable. Audit date 30 Nov 2026. Evidence is in `reliability_24x7.md` and `systems_audit.md` in this folder.

Scale: L = likelihood, I = impact (H/M/L).

| ID | Risk | L | I | Evidence | Current control | Treatment / owner | Needs owner? |
|---|---|---|---|---|---|---|---|
| RC1 | 22 scheduled jobs depend on one unstable old chat (session_01Rpn…, disconnected, worker restarts) | H | H | ai_runs ids 43 and 52 ("restarts every 1–2 tool calls"); 4 missed and 1 blocked on 29 Nov | Watchdog marks missed runs, with no alert | Move jobs to fresh-session tasks one at a time, verified before the old copy is disabled (Sultan) | yes (moves tasks) |
| RC2 | Tasks into the main chat are refused (ACCESS_DENIED) | H (happened twice) | M | trig_01NQY… 29 Nov 18:38Z; trig_01T5Q… 30 Nov 06:05Z | none | Use fresh-session tasks; delete the stale test task (Sultan) | yes |
| RC3 | A missed or failed job alerts no one (`escalate=false` on all jobs) | H | M | ai_jobs | Rashid's daily read (assigned 0 tasks on 29 Nov) | Turn on escalate for customer- and money-facing jobs | yes |
| RC4 | AI credit runs out and Shamma/Sheikha go silent | M (happened 29 Nov 19:18) | H | `anthropic.ts:11` | Alert to the owner and Marsha, max once per 6 h; reply guard for the owner and Marsha | Auto-recharge or a low-balance alert in the Anthropic console; "credit is back" notice (Khalifa/Sultan) | yes (billing) |
| RC5 | Offer blast reaches 33 people instead of ~600 | H | M (lost sales) | ai_offer_blast 60 rows; 561 eligible unclassified | none | Re-run prepare; make it resumable (Sultan) | yes (AI cost ~USD 1–2) |
| RC6 | Marsha was told the wrong thing about the offer, and the correction never went out | H | M | trig_01T5Q… failed 06:05Z | none | Send the correction through a working path (main chat by hand, or a runner) | yes (message) |
| RC7 | Meta ad spend above the ledger; AED 2,000 cap close | H | M | Windsor 1,902.80 vs ledger 795.14 (1–29 Nov) | Hamdan's prompt cap rule; the 1 Dec budget task sits in the old chat (RC1) | Book Meta invoices; check the 1 Dec budget task really runs (Hamdan/Khalifa) | no |
| RC8 | API sweeps stop silently if the Render process stops or a top step throws | L–M | H | `reconcile.ts:37,181` unguarded; in-process timers | Boot sweep after restart | Heartbeat in app_kv, checked by the daily audit; wrap the top steps (Dhiab/Sultan, PR) | no |
| RC9 | Google review replies stopped (OAuth expired) | H (now) | L–M | ai_runs id 3 | none | Re-sign-in in Ops Settings (owner or Marsha) | yes (sign-in) |
| RC10 | Story engine missing; stories can't be rebuilt; posting runs end 3 Dec | H | M | ai_runs id 882 | Pre-built sets for each day | Recover the source from the gallery artifact before 3 Dec (Mahra/Sultan, task 13) | no |
| RC11 | Cost invisible: about USD 1,933 in Claude Code sessions is not in any Eventana screen; `cost_usd` is never recorded | H | M | get_session usage; ai_runs | ai_usage covers API calls only | Record the session cost per run; show the monthly total in Finance (Khalifa) | no |
| RC12 | Meeting doc overwritten by a second writer | M | L | ai_runs 406, then 443 | none | One writer only (Sultan) | no |
| RC13 | Decisions made on inconsistent numbers (ad spend, revenue bases) | M | M | systems_audit S1–S3 | none | Label the bases; show the Meta source (Khalifa/Hamdan) | no |
| RC14 | Laptop-only steps wait for a person | M | L–M | prompts send "laptop work" to the main chat | Logged in today's file | List the laptop tasks in the owner digest with an owner and a date (Shamma) | no |

## Continuity: what keeps working if a piece fails

| Failure | What still works | What stops | Recovery |
|---|---|---|---|
| Old chat dead | API sweeps: payments, emails, WhatsApp queue, offers, watchdog, waiting-customer briefs; the 17:22 runner | Stories, reel, ads review, all employee reports | Re-create the jobs as fresh-session tasks (prompts are readable via list_triggers) |
| AI credit out | Payments, deterministic sweeps, the credit alert (no AI needed) | Shamma, Sheikha, offer-blast classification | Top up; the reply guard re-answers the owner and Marsha within 90 min |
| Render API down | Customer site static pages | Bookings, payments, WhatsApp, every sweep, every team endpoint | Render restart; the boot sweep runs after 15 s |
| 360dialog / 0777 down | Email notifications | Customer WhatsApp sends (queued 4 tries) | Marsha messages customers by hand (the queue report lists them) |
