# Retirement check: «حصة» (Hessa), paused and replaced by Sheikha (owner, 29 Nov)
Audit run 30 Nov 2026 (group 1). Scope: verify a clean retirement only. Her old role is not to be restored (brief). PR: https://github.com/eventanaae/eventana/pull/194.

| Check | Evidence | Result |
|---|---|---|
| Scheduled task off | `trig_014b2KLr2GLCMDufs1PScjAB` enabled=false (updated 29 Nov 19:51 UTC); last fired 29 Nov 07:53 UTC | ✅ |
| Watchdog job retired | `ai_jobs.hessa_daily` enabled=true; a `missed` run on 29 Nov 07:52 UTC; counted as a miss in Rashid's 29 Nov block | ❌ → fixed in PR: `until '2026-11-28'`, plus the watchdog now honours `until` (it was broken for every job: DATE parsed as a Date) |
| New tasks not routed to her | `ownerTasks.ts` ROUTES sent customer words (زبون/متابع/follow/lead/كومنت…) to حصة | ❌ → fixed in PR: routed to شيخة (unit test) |
| Open tasks assigned to her | `SELECT count(*) FROM ai_owner_tasks WHERE assignee='حصة'` returns 0 | ✅ |
| Duplicate customer replies | Sheikha's auto customer mode `settings.sheikha_customer_mode='off'`; no Hessa sender exists in code; Hessa never sent (her task wrote sends to the log only, and playbook status "learning, not ready yet") | ✅ (no duplicate path) |
| Instagram-comment duty orphaned? | Moved: Sheikha hourly task step C lists unanswered comments for Marsha with suggested replies | ✅ |
| Skills mention her as active | `eventana-executive` listed her as a Growth report | ❌ → fixed in PR. `eventana-followup` and `eventana-team` already say Sheikha |
| Other prompts still name her | The training task `trig_01944CjcoaiYAYxPt36ztM3w` still trains «حصة»; the disabled 21:07 task lists her | ⚠️ needs the main chat to edit the training prompt (agents may not edit scheduled tasks). Wasted ~4 min a week; no customer risk |
| Stale instructions in the logs | `updates/2026-11-29.md` line 4 «حصة: learning first…» | ⚠️ historical log; no action |
| Old scorecard | `org_ops_review.md` §A4 still has an active حصة scorecard | ⚠️ the KPIs were moved to Sheikha in `eventana-followup` (PR); §A4 needs a note «paused 29 Nov» by Rashid |
| Her files | `raw/office/hessa_playbook.md`, `hessa_sent.md` kept as history | ✅ kept (all chats are kept forever per RULES) |
| Update icon | `ownerUpdate.ts` TEAM icon for حصة | ✅ harmless (only shows if she has tasks) |

**Verdict.** Her duties have all moved (customers → Sheikha on Marsha's request; comments → Sheikha hourly), and nothing sends to customers in her name. Two system leftovers are fixed in PR #194: the false "missed" runs and task routing. One prompt leftover (the training task) needs the main chat.
