# Outstanding requirements you can execute NOW (no new owner approval, no new access)

Companion to `requirements_register.md` (same folder); the R-ids refer to it. Prepared on 30 Nov 2026.

**What qualifies.** An item is listed only when both of these are true:
- It is already covered by an owner rule or an approved plan: RULES L12 (deploy without approval), L27 (recovery plan approved, all phases), the owner's chat orders, or the 29 Nov directive.
- It needs no new key, login or dashboard click.

**Order.** Items are ranked by directive §21: 1 security, 2 safety, 3 money risk, 4 continuity, 5 lost revenue, 6 operational failures, 7 customer needs, 8 approved-but-unfinished, 9 growth, 10 efficiency. Inside a band, the more urgent item comes first.

**How to ship.**
- Code goes on a branch in its own worktree from `origin/main` of eventanaae/eventana, with a PR. Merge when "Type-check + API unit tests" is green (RULES L12). Render auto-deploys.
- Keep each PR small, and give it a one-line rollback note: "revert PR #n".
- Customer-facing message text, ad budget increases and theme changes keep their own rules. None of the items below changes them.

**Time-critical.** E05 must ship before the offer template is approved. The sweeps send from 11:00 Dubai on 30 Nov if WhatsApp approves the template overnight.

---

## Band 1: Security

### E01: Stop sending customers' full name, phone and email to the model (R-163, S6)
- **File:** `apps/api/src/domain/sheikha.ts`, `lookups()` (lines ~288–330).
- **Change 1.** In the phone and word lookups (the `SELECT c.name, c.phone, c.email …` queries), return:
  - `split_part(c.name,' ',1)` as `first_name`;
  - `right(regexp_replace(c.phone,'\D','','g'),4)` as `phone_last4`;
  - no email.
- **Change 2.** Keep the booking history string, but leave the customer name out of it.
- **Change 3.** Where a `create_receipt` or `update_booking` action needs the full record, it already resolves it server-side from the receipt or EV id. Check this in `sheikha.ts` around the action executor; if any action relies on the prompt carrying the phone or email, resolve it from the DB there instead.
- **Test.** Add `apps/api/test/lookupsMinimised.test.ts`. Seed a customer, call `lookups()` with a text that contains the seeded test phone, and assert that the output has no email and no 9-digit phone.
- **Done when:** the test is green; a Sheikha booking still completes in test mode (PR #166 route); the register row R-163 → implemented-unverified.

### E02: Give team keys scopes, and make the report key read-only (R-162, R-165, S4/S5)
- **DB, additive:** `apps/api/src/db/schema.sql`:
  - `ALTER TABLE ai_team_keys ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'admin';`
  - `ALTER TABLE ai_team_keys ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;`
- **Code:** `apps/api/src/routes/teamStatus.ts`.
  - Replace the single `keyOk()` gate with `keyScope(hdr): 'read'|'notify'|'ops-write'|'admin'|null`.
  - GET routes (`status`, `tasks`, `runs/health`, `business-summary`, `ads-weekly`, `waiting-customers`, `query`) need `read`.
  - `POST /notify` needs `notify`.
  - Booking and receipt routes need `ops-write`.
  - `rules`, `prompt` and key management need `admin`.
  - The marketing-report key gets `read`.
  - Revoked keys return 401.
- **Keep working:** existing keys default to `admin`, so nothing breaks on deploy. Lowering the report key is a follow-up `UPDATE` through a migration file. Recovery §1.2 S4 says the weekly marketing report must still run, so test that first.
- **Test:** unit tests for each scope, and a 401 for the report key on `POST /api/team/notify`.

### E03: Finish rotating the 360dialog token (R-160, S2)
- **Step 1.** In `apps/api/src/routes/webhooks.ts` (the `SHAS` list, around line 210), after a match, record which hash matched. Use an upsert into `app_kv`: key `d360_hash_hits_<index>`, value = count + last time.
- **Step 2.** After 24 hours with hits on index 1 and none on index 0, delete the old hash line (`'0509b01e…' // old`) in a second PR.
- **Test.** The old token returns 404 (security acceptance criterion in recovery §1.1).

### E04: Mask phone numbers in request and console logs (R-164 first half, S7)
- **File:** `apps/api/src/server.ts`, the request-log serializer (lines 20–30).
- **Change 1.** Add a replace for `/(\+?971|0)?5\d{8}/g` → `***` + last 4 digits.
- **Change 2.** Move `maskPhone` from `audit.ts:15` into a shared util and use it in the `console.log` calls that print phones. Find them with `git grep -n "console.log(.*phone"` in `apps/api/src/domain`.
- **Test.** A unit test on the serializer.

## Band 2: Safety (party readiness)

### E05: Make the two-day readiness check provable (R-096)
- **File:** `apps/api/src/domain/sheikha.ts`, `sweepTwoDayCheck` (line 911).
- **Change.** At the end of every run, write one `ai_runs` row:
  - `job_key='sheikha_d2'`, `source='api'`, `status='succeeded'`;
  - `deliverables`: `{events_checked:[EV ids], gaps_sent:n}`.
  - Also add an `ai_jobs` row `sheikha_d2`, daily at 12:00, so the watchdog flags a missed day.
- **Why.** Today a quiet day can't be told apart from a day the check never ran.
- **Done when:** on 1 Dec, `ai_runs` shows `sheikha_d2` with the parties of 3 Dec listed.

## Band 3: Money risk (and the standing of the 0777 number)

### E06: Follow-up offer: no double offers, and respect people who declined (R-025, R-164 second half) ⚠️ before 30 Nov 11:00
- **File:** `apps/api/src/domain/followupOffer.ts`, `followupCandidates()`.
- **Change 1.** Add `AND NOT EXISTS (SELECT 1 FROM ai_offer_blast b WHERE b.phone9 = right(l.phone, 9) AND b.status IN ('pending','sent','failed'))`. Today one customer can get both the blast and the 3-day offer.
- **Change 2.** Exclude people who declined or asked to stop. Reuse the blast's classification:
  - skip when `ai_offer_blast.status='skipped'` and `reason` is not-interested, complaint or cancelled;
  - when the blast never classified the person, run the same classifier as `offerBlast.ts` (the read-and-classify step around lines 36–80) before sending.
- **Change 3.** Add the column `whatsapp_opt_out BOOLEAN DEFAULT FALSE` to `customers` (schema.sql, additive). Set it when a customer writes "stop / لا تراسلوني"; honour it in both sweeps.
- **Test.** Unit test: a phone already in `ai_offer_blast` as pending is not a follow-up candidate.
- **Owner rule basis:** her Sheikha prompt §12 ("stop promotional follow-ups when customers decline"), RULES L4 (customers only, not people who weren't interested) and RULES L109 (stop on no).

### E07: Correct the false "all employees on Opus" claim, and put the model choice to the owner (R-118)
- **Now:**
  - Edit `raw/office/owner_notes.md` (stories-media), last row. Change "✅ all run on Claude Opus 5.5" to "⚠️ the scheduled employees run on Opus 5.5; Sheikha's and Shamma's WhatsApp replies run on Sonnet 5.5 (`config.ts:445` chatModel) since the 29 Nov savings change; this goes against the 28 Nov rule and needs your decision".
  - Add a meeting point for شمّا (in Gulf Arabic, with the numbers from `ai_usage`): "Sonnet 5.5 for the two assistants saves about half the cost per reply. Opus 5.5 matches your rule «مابا اقل». Our recommendation: …".
- **Do not change the model silently in either direction.** The owner decides at the meeting. The rule itself is hers, so restoring it needs no new approval if she prefers capability.

### E08: Make the AI-credit alert to the owner provable (R-074)
- **File:** `apps/api/src/integrations/anthropic.ts`, lines 20–40.
- **Change.** After `sendWhatsAppTemplate` to `OWNER_PHONE`:
  - call `recordOutboundMessage({phone: OWNER_PHONE, body: 'AI credit ran out ⚠️ …', messageId: tp.messageId, sentBy:'agent'})`;
  - insert into `ai_team_notify_log ('Sheem', 'AI credit ran out')`.
  - Do the same for the Marsha copy.
- **Don't** fire a live test; the next real outage is the test. The DB rows prove delivery.

## Band 4: Continuity

### E09: Create the permanent improvement register (R-142, RC5); Rashid's daily prompt already depends on it
- **File (stories-media):** `raw/office/executive/improvement_register.md`.
- **Fields:** A5.2 of the executive review: `id · raised_on · source · problem · evidence · improvement · category · owner · priority · owner_ok_needed · deadline · status · acceptance · verification · closed_on`.
- **Seed:** CI-01…CI-15 from Exec Review A5.3, updated with today's evidence from the register. For example, CI-03 is now "Done-unverified (ai_runs live, escalation off)" and CI-05 O1 is "Done (PR #171)". Then add every not-done row of `requirements_register.md` with its R-id.
- **Then (code, additive):** table `ai_improvements` with the same fields, next to `ai_owner_tasks` (`schema.sql`), plus `GET/POST /api/team/improvements` (scope `read`/`admin` after E02). Mirror it to the md nightly in the existing sweep.

### E10: Switch watchdog escalation on (R-113, RC2)
- **File:** `apps/api/src/domain/aiRuns.ts` (the watchdog that writes `status='missed'`) and the `ai_jobs` seed in `schema.sql`.
- **Change 1.** Set `escalate=true` for the daily jobs: `sheikha_hourly`, `mahra_stories_post`, `mahra_stories_nightly`, `kafu_reel`, `hamdan_daily`, `majid_daily`, `dhiab_daily`, `sultan_meta`, `shamma_1725` and `rashid_daily`.
- **Change 2.** On `missed`, `failed` or `blocked` for an escalating job:
  - call `queueOwnerDigest('⚠️ <employee>: <job> ما اشتغل', '<error>')` once per job per day;
  - create an owner task for سلطان with the job key in the title, deduplicated per day;
  - set `escalated_at`.
- **Test:** a unit test with a fake missed slot.

### E11: Rebuild the story engine in git before stock runs out on 3 Dec (R-048, task 13, CI-04)
- **Source:** artifact `https://claude.ai/code/artifact/89962d6d-9ebd-49b7-82f5-500ddbcc1e1e`, the `src/*.py.txt` files. Read them with the Artifact read action, then `list_files` / `read_file`.
- **Target:** `tools/stories/` on a branch from main (`run.py`, `plan.py`, `plan_en.py`, assets list) plus `.github/workflows/stories.yml` (manual dispatch, Python + ffmpeg, renders into an artifact that the nightly task copies to `public/s/<date>/` on stories-media).
- **Done when:** a render of 4 Dec from git matches the house style (contact sheet checked by سعيد), and task 13 is closed with the PR link.

### E12: Fix the scheduled-task prompts that contradict owner rules (R-079, R-060, RC3)
- **Who:** the main chat only, with `update_trigger`. Do not change schedules.
- **trig_01AQzB5s (Dhiab daily):**
  - replace "smallest safe fix on branch claude/transfer-conversations-97i3rz, open a PR. Do NOT merge (needs the owner's «موافقة»). ONE question for Shamma: «ننزل تصليح …؟»"
  - with "smallest safe fix on a new branch from main, open a PR, merge when Type-check + API unit tests are green (RULES L12), then log what changed".
- **trig_0175tzab (Sultan gap audit):** "code via PR with the owner's «موافقة»" → "code via PR, merged when CI is green (RULES L12)".
- **trig_01QfBKiP (Hamdan monthly):** "raising the total needs the owner's yes" → "raising follows RULES L40: Hamdan decides on measured cost per booking + capacity confirmed by Marsha/Sheikha; Shamma tells the owner in one line before it takes effect".
- **trig_01Mrk9Tj (reel) and trig_01U438wK (stories):** the paths `/home/user/sm/...` don't exist in fresh containers. Use "the stories-media checkout".
- **Log** each change in `raw/office/updates/2026-11-30.md`.

### E13: Move the deterministic hourly work out of the unstable old chat (R-145, R-110 Phase 1 start)
- **File:** `apps/api/src/domain/reconcile.ts`, the 5-minute sweep.
- **Change.** Add `sweepRulesSync()`, at most hourly:
  - fetch `raw/RULES.md` from the stories-media branch through the GitHub contents API (the API already has a GitHub token for deploy hooks? **Check first:** if it has none, skip this item. No new key);
  - upsert `ai_team_rules`.
- **Then** remove step 0b from trig_018JLU3W. This keeps the rules fresh even while the old chat restarts.
- **If no token exists:** add a "Sync rules" button in Ops admin, owner/manager only, that accepts the RULES text. The main chat calls `POST /api/team/rules` after every RULES edit, as today.

## Band 5: Lost revenue

### E14: Sales funnel in Sheikha's daily report (R-031, R-033)
- **File 1:** `apps/api/src/domain/ownerUpdate.ts`, the "Sheikha & Shamma performance" block.
- **Change.** From `whatsapp_leads` and `orders`, for the last 24 h, add:
  - new enquiries, and how many came from ads (`source_ad_id`);
  - unanswered for more than 2 h (from `waitingCustomers()`);
  - quoted, booked and conversion (booked ÷ new, 30-day rolling);
  - the top 3 asked packages and themes, by keyword count in the inbound text.
- **File 2:** `schema.sql`. Add lead stages `pending_info`, `awaiting_payment` and `payment_check`, plus a `next_action TEXT` column (additive). Let Sheikha's `update_booking` and `watch_customer` set them.

### E15: Tag the 0777 history so attribution and the playbook use the right number (R-090, R-003)
- **File:** a new `apps/api/src/db/tag0777History.ts`, one-off and idempotent, run from the admin route like the other `db/*.ts` fixes.
- **Change.** Messages that arrived through the 360dialog history import (identify them by the `wa_message_id` format the coexistence sync writes; check `domain/whatsappSync.ts`) → `line='0777'`. Messages sent through the Cloud API from 4077 (`integrations/whatsapp.ts`) → `line='4077'`.
- **Safety:** dry-run first and count. Only the `line` column changes; no message text changes, and nothing is deleted (RULES L29).

## Band 6: Operational failures

### E16: Clean up the contradictions in RULES.md CURRENT STATE (RC3; R-011, R-013, R-044, R-099, R-135)
- **Who:** the main chat. Edit `raw/RULES.md`, then sync it (`POST /api/team/rules`, as every RULES edit already does).
- **Mark as replaced, without deleting the history:**
  - L17 ("Daily to the owner on WhatsApp … 21:07") → "replaced by MEETING ONLY (L76) and directive §24";
  - L21 (new themes) → "replaced by NEVER CREATE ON YOUR OWN (L72)";
  - L25 («قولوا لي» = WhatsApp) and L108 → replaced by L76;
  - L30 (B2B ON) → "replaced 29 Nov: B2B outreach OFF, reply only to companies that contact us";
  - L73: delete "Marsha's commission yes/no" (removed by the owner, chat #75, PR #154);
  - L75: "Wednesday shopping list" → "Tuesday shopping; Monday message (team skill, owner 29 Nov)";
  - L110 (21:07 report) → replaced by L76.
- **Also add** the directive §24 line: "WhatsApp to the owner only for significant results, critical problems, delays, decisions; very short; everything else in the meeting."

### E17: Banned-word filter on messages to Marsha (R-019, R-023)
- **File:** `apps/api/src/routes/teamStatus.ts`, the `/api/team/notify` branch for `to:'marsha'`.
- **Change.** Before sending, reject with 422 any text that contains:
  - Arabic script (`/[؀-ۿ]/`);
  - or `/\b(Sultan|API|laptop|360dialog|WhatsApp Web|server|request #?\d+|task #?\d+)\b/i`.
- The error tells the caller to rewrite. Do the same check in the Sheikha reply path in `sheikha.ts`, with a re-ask.

### E18: Make the waiting-customers and late-message paths visible (R-028, R-016)
- **Files:** `waitingCustomers.ts` and `customerQueue.ts`.
- **Change.** Write an `ai_team_notify_log` row (`to_name='Marsha'`, `headline='waiting customers'`) per ask, and one per queued send.
- **Then** run the test-mode route (PR #166) for a 23:30 send and record the result in `ai_runs`.

## Band 7: Customer needs

### E19: Knowledge-gap register for Sheikha (R-032)
- **DB:** `schema.sql` gets `ai_knowledge_gaps (id, asked_at, question, answer, answered_by, source_phone_last4, applied_at)`.
- **Code:** `sheikha.ts` gets a new action `{"type":"record_clarification","question":"…","answer":"…"}`. When Marsha corrects a fact, the prompt asks for it, and the playbook builder (`playbook.ts`) appends the answered gaps.

## Band 8: Approved but unfinished

### E20: Backfill owner_notes.md and register the directive's sub-tasks (R-138, R-151, R-152)
- **Who:** شمّا, from the main chat or the meeting runner.
- **Notes:** add one row per 29–30 Nov order to `raw/office/owner_notes.md`, with the R-id from the register and the real status. For example:
  - "29 Nov · Sheikha = customer service · R-001 · ✅";
  - "30 Nov · one-time offer to everyone · R-026 · ⏳ waits for WhatsApp approval".
- **Tasks:** create one owner task per not-done row ranked P1–P4 here (`POST /api/team/tasks {title:"R-xxx …", assignee, dueHours}`).

### E21: Close or update the stale owner tasks (R-129)
- **Tasks:** 18, 19, 23, 24, 25, 36, 37, 41 (no update since they were created) and 20 (past due).
- **Each owner** posts `POST /api/team/tasks/<id>` with `in_progress`, `blocked` (with the reason) or `done` (with evidence).
- **Already supported by files:**
  - task 24: `raw/office/khalifa/2026-11-29_خطة_التوفير_ومراجعة_الرواتب.md` exists → in_progress, "presented at the 30 Nov meeting";
  - task 69: salaries section in the same file → in_progress; data source `staffPayReport.ts`.

### E22: Dhiab's self-review and website backlog (R-084, R-085, R-087)
- **File (stories-media):** `raw/office/website/2026-11-30_dhiab_self_review.md`. For each past Dhiab item (from the `updates/*.md` "dhiab" blocks), record: reported → fixed? → evidence.
- **Backlog:** enter the open items into the improvement register (E09) with `category='website'`.
- **Support log:** start `raw/office/website/support_log.md`. First entry: Google Business token expired (invalid_grant), needs a person to sign in from Ops, status blocked.

### E23: Turn the content idea into content (R-052)
- **What:** build the «كيف تستغلين حفلة ولدج؟» carousel from `raw/office/content/2026-11-29_kafu_carousel_idea.md`, using real photos from `raw/library/photos-videos`.
- **QA:** سعيد's checklist; store PASS/FAIL in `ai_runs`.
- **Posting** waits for the owner's existing approval rule for new formats. The production itself needs no approval.

## Band 9: Growth

### E24: Hamdan's test of cheaper older ads at the same budget (R-065, task 18)
- **Who:** the main chat (the Windsor connector is there).
- **Steps:**
  - Read the last 30 days per ad (`facebook`, account 638060898452533).
  - Inside campaign 120254723629840422, re-activate the 1–2 older ads with the lowest cost per chat, and keep the daily budget unchanged.
  - Log the ad ids in `raw/office/ads/baseline.md`.
  - Review after 72 h.
- **Authority:** within the 2,000 AED cap and Hamdan's documented rules, so no new approval.

## Band 10: Efficiency

### E25: Fill `scheduled_for` and cost on every run (R-111)
- **File:** `apps/api/src/routes/teamStatus.ts`, `POST /api/team/runs`.
- **Change 1.** When a run starts with `{job}`, set `scheduled_for` to the most recent due slot of `ai_jobs.schedule`.
- **Change 2.** Accept `cost_usd` / `input_tokens` / `output_tokens` in the finish call. For API-side AI calls, the counter in `anthropic.ts` already has the numbers per call, so add a `run_id` argument and attribute the cost to the run.

---

## Top 10 to do first

| Rank | Item | Why first |
|---|---|---|
| 1 | E06 | Goes live with the template approval (30 Nov 11:00) |
| 2 | E01 | Security |
| 3 | E02 | Security |
| 4 | E03 | Security |
| 5 | E04 | Security |
| 6 | E05 | Party safety |
| 7 | E10 | Continuity: failures currently reach nobody |
| 8 | E09 | Continuity: Rashid's daily cycle depends on it |
| 9 | E11 | Stories stop after 3 Dec |
| 10 | E16 + E12 | Stops RC3 from re-creating old behaviour |

E06 is first in time but not first in priority class: it is ranked first only because of the 11:00 deadline.

## Not executable now: blockers (go to Shamma's «نحتاج منج», one line each)

| Item | Blocker |
|---|---|
| R-024 | Offer wording «والمواعيد قاعدة تمتلي» / "dates are filling up" against the owner's no-false-urgency rule. Owner or Marsha must confirm; a new template name and approval are needed |
| R-062 | Meta ads read access |
| R-094 | Google reviews re-sign-in |
| R-127 | Meta business verification (licence upload) |
| R-161 | Tamara key rotation (dashboard click) |
| R-108 / R-109 | Moving and archiving the old chat (platform `ACCESS_DENIED`) |
| R-118 | Model choice for Sheikha/Shamma (owner decision at the meeting) |
| R-117 | Auto-recharge of AI credit (owner's billing decision) |
