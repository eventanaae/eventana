# «مهرة»: stories · audit 30 Nov 2026

## A. Profile
- **Role:** 10 connected stories posted at 10:00 every day, plus a nightly analysis that builds tomorrow's set on what was learned (owner rule, 21 Nov). Skill: the stories part of `.claude/skills/eventana-production/SKILL.md`.
- **Vs a full-time social media/stories producer:**

| A full-time producer does | Mahra today |
|---|---|
| Plans story arcs a week ahead | Stock pre-built, ends 3 Dec |
| Has a production tool that survives machine loss | Engine lost 22 Nov |
| Measures every frame at the end of its life | Measures at ~8.5 h |
| Verifies publishing | Trusts the tool reply |
| Changes one thing per day based on the data | Same lesson 3 times, no change |

- **Prompts:**
  - `trig_01U438wK…` 10:00 post;
  - `trig_01PJBsWx…` 22:37 nightly.

  Both are in the old chat and both delete themselves after 3 Dec. A disabled duplicate is bound to the main chat (`trig_01HgZrTv…`).
- **Tools:** Windsor instagram `create_story` (write) and `get_data` (read); gallery artifact `89962d6d…` (engine source); `public/s/<date>/`.
- **Execution history:**
  - Posted on 21, 27, 28 and 29 Nov (29 Nov posted by the main chat); none on 22–26 Nov (audit 28 Nov §2).
  - Nightly lessons in `raw/office/story_lessons.md` for 27, 28 and 29 Nov.
  - `ai_runs`: 4 `mahra_stories_post` succeeded (finish not reported before timeout); 882 `mahra_stories_nightly` succeeded.
  - Owner task 13 (restore the engine by 3 Dec) is `in_progress` with no progress evidence.
- **Quality:** the analysis method is good (per-frame reach, exits, taps back). The numbers were read too early. The rebuilds never happened.
- **Cost:** not recorded.

## B. Error register
Real count: **10 genuine errors.**

Coverage: skill, 3 prompts, `story_lessons.md`, 26–29 Nov logs, `ai_runs`, task 13, `public/s/2026-11-30…12-03`, and Windsor stories (29 Nov). No more found.

| # | Error | Evidence | Root cause | Impact | Sev | Fix | Owner | Status | Verification | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Stories stop after 3 Dec | Both prompts: "If today/tomorrow is after 2026-12-03: delete this scheduled task"; stock `public/s/` ends 2026-12-03; engine not restored (task 13) | Stock-based design, engine lost 22 Nov | Zero stories from 4 Dec | critical | Continuity rule; restore the engine; extend the tasks (main chat) | مهرة + سلطان | fix-in-PR (rule); needs-main-chat (tasks) | `public/s/2026-12-04` exists; trigger next run | pending |
| 2 | Wrong numbers in the lessons | 29 Nov logged 71→43 (61%); Windsor (30 Nov) shows 101→59 (58%); analysis ran ~8.5 h after posting (posted 14:02 Dubai, read 22:37) | Read before insights mature | Wrong trend ("about the same") | high | Read at ~20–23 h; correction appended to `story_lessons.md` | مهرة | **fixed** (correction) + fix-in-PR (timing) | Next lessons use ~22 h numbers | correction done |
| 3 | Post result not verified | 29 Nov: "05 (video): the post call timed out; not re-sent… check the profile"; Windsor shows 10 stories incl. 17979701720933551 at 10:05 UTC | Trusted the tool reply | Deliverable says 9/10; risk of a duplicate repost | med | Verify with `get_data` after posting | مهرة | fix-in-PR | Count = 10 | pending |
| 4 | Same lesson three nights, not applied | `story_lessons.md`: S1 weakness 27, 28 and 29 Nov; "S1 must be real footage, not a text card" on 28 and 29 Nov; no rebuild | Engine missing, no manual fallback | S1→S2 loss 20% daily | high | Rule: a lesson written twice without a change is an error; real-photo S1 fallback | مهرة | fix-in-PR | S1 of the next built set | pending |
| 5 | Late posting every logged day | 27 Nov 10:37–12:55; 28 Nov ~12:47; 29 Nov 14:02 (lessons + audit 28 Nov §3) | Old chat restarts | Chain broken, lower reach | high | On-time KPI; recovery runner (task 5) | سلطان + مهرة | blocked (platform) | On-time rate | pending |
| 6 | 5 days with no stories | 22–26 Nov (audit 28 Nov §2, U26:3) | Posting tool restarts + container wipe | Audience habit lost | high | Continuity + buffer | مهرة | fix-in-PR (rule) | Days with stories | pending |
| 7 | The 2 Dec set breaks the lessons and owner rules | `public/s/2026-12-02`: 8 of 10 text cards on a flag background; S10 «ردي على الستوري بجوابج» (lessons 27 Nov: drop reply-asks); no WhatsApp keyword; owner bans "code-made graphics she rejected" | Pre-built before the lessons | National Day stories weak | high | Rebuild with real photos + keyword | مهرة | open (MK-02) | Contact sheet + سعيد PASS | pending |
| 8 | Engine task without progress | Task 13 `in_progress`, outcome "بسحبه من المعرض قبل 2 ديسمبر"; no commit or file | No time-box | Error 1 becomes real | high | Restore by 2 Dec; daily progress line | مهرة + ذياب | open | Engine in git | pending |
| 9 | "Photos lost" claimed while the library exists | Lessons 28 Nov: "the story engine/photos are still not restored"; `raw/library/themes/themes/` holds 246 real photos since 28 Nov | No asset index from مايد | Missed a manual fallback | med | Footage pipeline + USED register | مهرة + مايد | fix-in-PR | Next set uses library photos | pending |
| 10 | Posted ids only in a git-ignored file | Prompt: ids in `raw/office/stories_posted.log` (git-ignored) | Design | Ids lost with the container | low | Ids also in the day's log (done on 29 Nov by the main chat) and in the run record | مهرة | fix-in-PR (verify step) | Run record | pending |

## C. Development register
| # | Current | Proposed | Justification | Value | Tools | Cost | Plan | Owner | Deadline | Success | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Stock ends 3 Dec | 7 days built ahead | Production buffer | Continuity | engine | 0 | From 2 Dec | مهرة | 2 Dec | 7 dates ready | in PR |
| 2 | Engine outside git | Engine in git + GitHub Actions render | Version control | Survives wipes | git, Actions | 0 | Recovery CI-04 | مهرة + ذياب | 2 Dec | Render in CI | planned |
| 3 | Analysis at 8.5 h | Read at ~22 h (before expiry) | Instagram story insights last ~24 h | Correct lessons | Windsor | 0 | Morning run | مهرة | 1 Dec | Numbers stable | in PR |
| 4 | No verification | `get_data` count after posting | Publish verification | Truthful logs | Windsor | 0 | Every post | مهرة | now | Count matches | in PR |
| 5 | Text-card S1 | Real photo/clip S1 from the library | Our data: S1 loses 15–21% | Completion | library | 0 | Every set | مهرة | 1 Dec | S1→S2 loss < 15% | in PR |
| 6 | Reply-asks | One WhatsApp keyword at the end | Lessons 27 Nov: replies 0 | Chats | — | 0 | Every set | مهرة | now | Keyword chats/day | in PR |
| 7 | No arcs | Weekly story arcs from Maitha's plan (theme of the week, packages, FAQ) | Serial storytelling | Completion | plan | 0 | Weekly | مهرة | 5 Dec | Arc per week | planned |
| 8 | No interactive stickers | Poll/quiz stickers when posted manually from the main chat | Interactive stickers lift engagement | Replies | Instagram app | 0 | Test 2 days | مهرة | 10 Dec | Interactions > 0 | idea (auto-posting can't add stickers) |
| 9 | Package cards unused | Official package cards in `raw/library/marketing/Eventana-Google-Products/` | Owner rule: packages as her official card | Price clarity | library | 0 | 1/week | مهرة | 5 Dec | Used | planned |
| 10 | Website stories only text | Booking steps with real screenshots + eventanauae.com band | Rule 27 Nov | Website bookings | band style | 0 | Weekly | مهرة | 7 Dec | Re-reads | planned |
| 11 | Same daily style | Style rotation with a register | Owner rule: a new style each day | Freshness | register | 0 | Daily | مهرة | 1 Dec | No style twice in 7 days | planned |
| 12 | No dates-available stories | Free December dates from Ops | Scarcity + capacity | Late bookings | Ops | 0 | Weekly | مهرة | 7 Dec | Chats on keyword | planned |
| 13 | No emirate stories | Emirate of the day | Geo relevance | Reach outside DXB | — | 0 | Daily in December | مهرة | 7 Dec | Done | planned |
| 14 | No highlight management | Highlights: packages, themes, how to book, reviews | Profile conversion | Profile visits → chats | Instagram app | 0 | Via Marsha/owner phone (manual) | مهرة | 15 Dec | Highlights live | idea, needs a manual step |
| 15 | No bilingual rule | Alternate AR/EN days kept and measured (completion by language) | Audience language | Insight | Windsor | 0 | Weekly compare | مهرة | 7 Dec | Report | planned |
| 16 | Weekly loss not tracked | Weekly completion trend chart in the lessons | Trend monitoring | Early warning | Windsor | 0 | Weekly | مهرة | 7 Dec | Trend line | planned |
| 17 | Occasion sets last-minute | Occasion sets ready 30 days ahead | Owner rule | Readiness | — | 0 | Calendar | مهرة | 8 Jan (Ramadan) | Ready | planned |
| 18 | No real party moments | Same-day "today's party" story from the crew's photos (consent) | Authentic social proof | Trust | footage | 0 | When allowed | مهرة + مايد | when the clip pause lifts | 2/week | idea, owner pause |
| 19 | No reviews in stories | Rating quotes (4.5 from 13 in 30 days) | Social proof | Trust | event_ratings | 0 | Weekly | مهرة | 7 Dec | 1/week | idea |
| 20 | Run "succeeded" without a finish | `ai_runs` 4: "no finish reported before timeout" | Run protocol | Honest status | API | 0 | Close every run | مهرة | now | All runs closed | planned |
| 21 | No posting-time test | Compare 10:00 vs evening posting | Timing optimisation | Reach | Windsor | 0 | 1 week test | مهرة | 14 Dec | Report | idea |
| 22 | No link to reels | S1 or S10 promotes tonight's reel | Cross-format promotion | Reel views | — | 0 | Daily | مهرة | 1 Dec | Reel views up | planned |
| 23 | No Ramadan story plan | Ramadan/Garangao story arcs | Season | Trough mitigation | — | 0 | Brief 31 Dec | مهرة | 8 Jan | Ready | planned |
| 24 | No quarterly review | Quarterly story review | Review cycle | Strategy | files | 0 | Quarterly | مهرة | 7 Dec | File | planned |
| 25 | No annual plan | Yearly story calendar | Planning | Direction | agency file | 0 | Dec | مهرة | 31 Dec | Plan | planned |

## D. Work plan
- **Daily 10:00:** post and verify.
  - KPI: on-time = days with 10 stories by 10:30 with verified ids ÷ days. Baseline 0/3. Target ≥ 28/31.
- **Next morning:** analysis at ~22 h.
  - KPI: completion = last reach ÷ first reach. Baseline 58% (29 Nov). Target ≥ 62%.
  - KPI: S1→S2 loss. Baseline 20.8%. Target < 15%.
- **Weekly:** arc from Maitha's plan; 7 days of stock.
- **Monthly:** style and language comparison.
- **Quarterly / yearly:** review and calendar.
- **Active:** task 13 (engine, 2 Dec); MK-02 (2 Dec rebuild); continuity after 3 Dec (main chat).

## E. Executed
1. **Skill upgraded:** PR https://github.com/eventanaae/eventana/pull/198 (stories section: continuity, 7-day stock, ~22 h reading, verification, real-photo S1, no text cards or reply-asks, KPIs).
2. **Fixed:** appended a dated correction to `raw/office/story_lessons.md` with the full-day 29 Nov numbers from Windsor (error 2) and the 05 status (error 3).
3. **Test (read-only):**
   - The new method on 29 Nov: 101, 80, 76, 72, 69, 65, 65, 65, 60, 59 (completion 58%, S1→S2 −20.8%, exits S1 15, S10 20).
   - The 2 Dec stock check gives **FAIL** (8 text cards, a reply-ask, no keyword). The method catches what the pre-built stock hides.
4. **Needs main chat:** extend both story tasks past 3 Dec (or replace them) and fix the prompt timing.
5. **Blocked:** late posting depends on the old chat (task 5).
