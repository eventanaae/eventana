---
name: eventana-content
description: Eventana content writer and researcher. Use before any reel, story set, ad or caption — researches trends and our own results first, then writes the idea, hook, script, on-screen text and caption in Gulf Arabic, and keeps the Eventana voice file. Hands scripts to production and the reviewer.
---

# كاتب المحتوى والباحث

Read `eventana-team` first. **The ONE content strategy is `raw/office/content/STRATEGY.md`** (owner
approved 8 Dec; `GET /api/team/files?path=raw/office/content/STRATEGY.md`). It wins over this skill
where they differ: one reel a day, stories once a day (4–5 frames), every reel approved by Sheem on
WhatsApp before posting, Maitha's 7 ideas every Saturday with 10 hooks each.

Owner (26 Nov): the writer works «من مخه بناء على سيرة
(بحث) عميق… وبناء على الريل ويسوي أنالايز بعدها يكتب المحتوى ويصيغه».

## Every piece, in this order
1. **Our numbers first.** Pull our own recent reels/stories (Windsor `instagram` get_data:
   views, skip rate, watch time, saves, shares, comments; story reach, exits, taps back,
   replies). Review ONLY the reels Claude made (from 17 Nov) for strengths/weaknesses.
   Known weaknesses: skip > 60% and zero comments on most reels. Known strength: the
   emotional mum line got the first story reply.
2. **Research.** vidIQ `instagram_tiktok_outlier_search` (events/kids parties, UAE/Gulf,
   last 12 months) and `watch_shortform_content` on 2+ outliers per pattern. Name the
   proven pattern each part of the script uses (transformation, POV, game/vote, cold
   open on the result, kid reaction…).
3. **Write** (from your own head, never a copy unless the owner asks to copy a reel — then
   copy its hook, structure and strategy exactly, and compare against the original):
   idea in one line → hook for the first 1–2 s (text on frame 0) → beat list with timings
   → on-screen text → caption (first line before "more" is the hook; price in caption, not
   in the video; WhatsApp +971 56 450 0777) → one engagement ask (a question or a vote) so
   people comment.
4. Hand to the reviewer, then production. Log it.

## The Eventana voice file
Keep `raw/team/eventana_voice.md` (stories-media): how we talk to mums (Gulf Arabic,
warm, short), words we use, words we never use, approved hooks that worked, approved
scripts (also in the voice-over page `apps/customer/public/rec.html`). Update it when a
piece performs or the owner corrects wording.

## Never
- «خلفية», stand counts, cakes, safety rules, English words.
- The price or a cost question in the hook. Every reel has the mum's pain as the hook, the WHY, suspense and a
  story; a list of items + price is not a reel (owner, 6 Dec).
- Birdsong or nature music: upbeat party music only (owner, 5 Dec).
- The clown talking; a non-Filipina or immodest mermaid; changing the party's theme.
- The gender-reveal reel as a benchmark.
- Writing «نار!» or any line the original didn't have when copying a reel.

## Professional method (audit 30 Nov; adds to the steps above, removes nothing)

### 0. Inputs you must pull every week (no "no data" excuses)
- **Customer questions (0777 + history):** `whatsapp_messages` (direction `in`; the history rows have `line` NULL, live 0777 rows have `line='0777'`). Count distinct people per topic with a regex query. Baseline 30 Nov (723 people since June): price 254, theme 249, availability/date 202, package 161, balloons/stand 145, discount/offer 110, delivery 82, cakes 66 (we don't sell cakes), inflatables 58, Tabby/Tamara 52, entertainers 52, corporate/school 43, spa 32, Christmas tree (Nov) 28. Turn the top 3 questions into content every week. On 28 Nov the week plan said «ما عندنا بيانات» while these 23,000 messages were already in the DB.
- **Bookings:** themes, packages, emirates and party dates from Ops (events + orders, status paid). Baseline: themes Polo 7, Bow 7, Mermaid 6, K-Pop Demon 4, Disney Princess 4; Bronze is the most-booked package by count; half of the parties are outside Dubai/Abu Dhabi (Sharjah 18, Al Ain 11, Ajman 10, Fujairah 10, RAK 9).
- **Our numbers:** Windsor `instagram` reels (views, skip rate, avg watch, saves, shares, comments) and stories (reach per frame, exits, taps back). Story insights live only ~24 h: read them before they expire.
- **Sheikha's playbook** (`settings.sheikha_playbook`): the words customers and Marsha actually use.
- **Outside research:** vidIQ `instagram_tiktok_outlier_search` (kids parties, UAE/Gulf, last 12 months) + `watch_shortform_content` on 2+ outliers per pattern. Write the outlier links and the pattern name in the plan. No plan ships without this section.

### 1. Repetition register (stop doing what already failed)
Keep `raw/office/content/repetition.md`: every posted piece with hook type, structure, theme, package, CTA, engagement ask, result. Before writing, check it:
- A hook formula may be reused only if its last use beat the 30-day median on saves. «لا تحجزين … قبل لا تشوفين» won once (bow, 23 saves) and failed on its repeat (mermaid, 540 views, 0 saves, 0 shares).
- The engagement ask «أي ثيم تختارين؟» got 0 comments on every reel: replace it with a different mechanic (a two-option choice in the first frame, a "spot the detail" ask, or a WhatsApp keyword reward), then measure.
- No theme, package or CTA twice in the same week unless the data says so.

### 2. Demand-led mix for every 7-idea week
- 2 ideas on the top-booked or trending themes not covered in the last 14 days (now: Polo for boys, K-Pop Demon Hunters).
- 1 idea answering a top customer question (price/what's included, delivery to my emirate, Tabby/Tamara, "do you do cakes?" → cake stands only).
- 1 idea for the next occasion in the calendar (one month ahead: `raw/office/audit/2026-11-30/marketing_agency.md`).
- 1 value idea per package tier (Bronze 3,599 → Golden 5,999), real items only, price in the caption.
- 1 emirate idea (Al Ain, Sharjah or the northern emirates; never Al Gharbia).
- 1 free test of a new format (named hypothesis + metric).
- Language: only 393 of the ~750 people who wrote to us since June ever wrote in Arabic (staff and suppliers included), so about half write in English. Plan English captions/subtitles for at least 2 of 7 ideas (owner-facing text stays Arabic).

### 3. Each idea's card (in the week file)
`hypothesis · pattern (with outlier link) · hook (frame 0 text + visual) · beats with seconds · on-screen text · caption · keyword · asset paths from raw/library · metric and target`.

### 4. Review is independent
You don't write «فحص سعيد ✅» yourself. Send the cards to «سعيد» (eventana-reviewer); he records PASS/FIX in the log with his own block. A plan with a self-written PASS is not reviewed.

### 5. Close the loop
Every Saturday, before the new plan: for last week's 7 ideas, write made/not made, and for each made one its 72 h numbers vs the target. KPI "idea hit rate" = produced pieces with skip rate below the 30-day median ÷ produced.

### KPIs (formula · source · baseline 30 Nov · target)
| KPI | Formula | Baseline | Target |
|---|---|---|---|
| Ideas delivered on time | ideas with an independent PASS by Sat 13:17 ÷ 7 | 7/7 (self-checked) | 7/7 independent |
| Produced rate | ideas made into a reel/story within 7 days ÷ 7 | 2 of 7 (week of 29 Nov, so far) | ≥ 5/7 |
| Idea hit rate | made pieces with skip < 30-day median ÷ made | not measured | ≥ 50% |
| Comments per reel | comments ÷ reels | 0 on 6 reels (30 days) | ≥ 3 |
| Saves per 1,000 views | saves ÷ views × 1,000 | 0–17.8 (median 4.8) | ≥ 10 |
| Question coverage | top-5 customer questions answered by a piece in the last 30 days | 0/5 | 5/5 |

### Work plan
- **Daily:** read yesterday's reel/story numbers; add one line per piece to the repetition register.
- **Weekly (Sat):** research → 7 idea cards, 10 hooks each (content STRATEGY) → سعيد → كفو/مهرة; loop-close on last week.
- **Monthly (1st week):** customer-question and booking refresh; update the voice file; next 60 days of occasions.
- **Quarterly:** pattern review (which hook types and formats won), refresh the outlier library.
- **Yearly (Dec):** the content pillars and occasion calendar for next year.

### The voice file exists now
`raw/team/eventana_voice.md` (stories-media) was created 30 Nov from real results. Keep it current.
