# «كفو»: creative director and reel production · audit 30 Nov 2026

## A. Profile
- **Role:** one Eventana reel a day, decided and posted without asking for approval (owner, 21 Nov). Also AI and coded production, sound and editing.
- **Skills:**
  - `.claude/skills/eventana-production/SKILL.md` (shared with مهرة and مايد);
  - the user skill `kafu` (read-only, `/root/.claude/skills/synced/…/kafu`). It isn't in the repo, so a fresh session may not have it.
- **Vs a full-time creative director / video producer:**

| A creative director / video producer does | Kafu today |
|---|---|
| Owns a production calendar and a buffer of finished pieces | No buffer |
| Runs post-mortems on every piece at 24 h and 72 h | Plans a 24 h read but doesn't log it |
| Applies the lesson in the next piece | Lesson stated, not applied |
| Keeps an asset library and versioning | Partly (`public/reels/`) |
| Briefs paid versions from organic winners | None |

- **Prompt:** `trig_01Mrk9Tj…` daily 13:23 + 20:00 post (old chat). A duplicate bound to the main chat (`trig_013yd51J…`) is disabled.
- **Tools:**
  - Artlist AI (images/video/voice/music);
  - Python/ffmpeg renderer (`raw/garden/render3.py`), hyperframes/Remotion;
  - Windsor instagram (publish + read), vidIQ.
- **Execution history:**
  - Reels on Instagram in 30 days: 6 (17, 17, 18, 18, 27, 28 Nov).
  - Logs: 27 Nov 13:25 and 20:18; 28 Nov 13:45 and 20:04; 29 Nov 23:35 (task 70).
  - `ai_runs` id 52 `kafu_reel` 29 Nov: **blocked** (old chat restarts). Owner task 70 marked `done`.
- **Quality:**
  - Good: real footage, real themes, correct bans, accurate captions.
  - The bow reel is the month's best (1,294 views, 23 saves, 14 shares).
  - Weak: 0 comments on all 6, skip 58.9–68.4%, and the formula repeat was the worst reel (540 views, 0 saves).
- **Reliability:** 2 of 9 days since the 21 Nov rule (27, 28 Nov).
- **Cost:** AI spend not recorded per reel.

## B. Error register
Real count: **12 genuine errors.**

Coverage: the production skill, the kafu skill (read-only), 2 prompts, the 27–29 Nov logs, the Windsor reels, `public/reels/`, task 70 and the trigger history. No more found.

| # | Error | Evidence | Root cause | Impact | Sev | Fix | Owner | Status | Verification | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | The daily reel isn't daily | Windsor: 6 reels in 30 days; none 19–26 Nov or 29 Nov; rule 21 Nov "ONE reel per day" | Old chat restarts + no buffer | Reach and consistency lost | critical | 3-reel buffer + fallback post | كفو | fix-in-PR (#198) | Days with a reel ÷ days | pending |
| 2 | No fallback on 29 Nov | ai_runs 52 blocked; main chat asked to build/post (`updates/2026-11-29.md` 09:24 UTC); no reel posted 29 Nov (Windsor) | No buffer reel ready | A day lost | high | Buffer rule | كفو | fix-in-PR | Next blocked day still posts | pending |
| 3 | An owner-approved reel was never posted | `public/reels/eventana_a19_value.mp4` (Bronze 3,599), trigger `trig_01V5S6NM…` "Owner approved (17 Nov, «اوك»)", disabled; not in the Windsor reel list | Trigger disabled, no queue | Approved work wasted; the volume product never shown | high | Post as buffer #1 | كفو | open | Media id | pending |
| 4 | Formula repeated and failed | 28 Nov mermaid reel reused «لا تحجزين … قبل لا تشوفين» + Golden list: 540 views, 0 saves, 0 shares, skip 68.4% | No repetition check | Worst reel | high | Repetition register (content skill) | كفو + ميثا | fix-in-PR | Register | pending |
| 5 | Lesson not applied | 27 Nov lesson: "open on the finished, real party (strongest frame first)" (`updates/2026-11-27.md:32`); 28 Nov reel opened on a room door → skip 68.4% | No check that the lesson was applied | Same weakness | med | "Fix what the numbers say" rule | كفو | fix-in-PR | Next reel's frame 0 | pending |
| 6 | Prices shown in the video | 28 Nov caption: «الأسعار في آخر الفيديو»; content skill: "price in caption, not in the video" | Rule in another skill | Inconsistent; price-card style the owner dislikes in grids | low | Rule copied into production | كفو | fix-in-PR | Reviewer check | pending |
| 7 | Zero comments on every reel, mechanic unchanged | Windsor: comments 0 on 6/6; same «أي ثيم تختارين؟» ask | No test of alternatives | No engagement signal | med | Rotate mechanics (content skill) | كفو + ميثا | fix-in-PR | Comments KPI | pending |
| 8 | 24 h / 72 h results not logged | 28 Nov 20:04: "next: Hamdan/Maitha read its 24h results tomorrow"; no such line in `updates/2026-11-29.md` | No owner for the follow-up | No learning loop | med | Kafu logs 24 h and 72 h himself | كفو | fix-in-PR | Log lines | pending |
| 9 | Self-written review | 28 Nov block "Saeed review: PASS" written by Kafu's own run | Reviewer embedded in the maker prompt | No independent QA (directive §18) | high | Independent سعيد block | كفو + سعيد | fix-in-PR | Log | pending |
| 10 | Task 70 closed as done while awaiting approval | `ai_owner_tasks` 70 status `done`, outcome "…تنتظر موافقتها"; task asked for script + shots for a reel or post | "Done" = idea written | Owner can't tell it's unfinished | med | Done = delivered rule; set back to in_progress (main chat) | كفو | fix-in-PR (rule); status change needs the main chat | Task row | pending |
| 11 | Task 70 analysis unverifiable | `content/2026-11-29_kafu_carousel_idea.md` gives the account, slide count and texts but no source; the post can't be opened from the cloud (WebFetch ENOTFOUND, 29 Nov 19:30 main chat and 30 Nov this audit) | No evidence step | Risk of describing a post wrongly | med | Record the source (screenshot or link to the read) in every reference analysis | كفو | fix-in-PR (evidence rule in the reviewer flow) | Next reference analysis | pending |
| 12 | Pipeline skill not in the repo | Production skill says "the production pipeline itself … is in the `kafu` skill"; only in `/root/.claude/skills/synced/` (org_ops_review:196) | User skill, not versioned | A fresh session can't build | med | Fallback line in the skill; move the templates into git (Phase 3) | كفو + سلطان | fix-in-PR (fallback) | Build in a fresh session | pending |

## C. Development register
| # | Current | Proposed | Justification | Value | Tools | Cost | Plan | Owner | Deadline | Success | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | No buffer | 3 reviewed reels in stock | Production buffer (broadcast practice) | Daily reliability | `public/reels` | 0 | Build 3 this week | كفو | 6 Dec | Buffer ≥ 3 | in PR |
| 2 | No post-mortem | 24 h/72 h vs the 30-day median | Post-performance review | Learning | Windsor | 0 | Every reel | كفو | now | 2 lines per reel | in PR |
| 3 | Frame 0 varies | First frame = finished real setup + pain/curiosity text | Hook-rate optimisation; our own s1 data (ads lose ~half in second 1) | Skip below 60% | footage | 0 | Every reel | كفو | now | Skip median < 60% | planned |
| 4 | One format | Format rotation: transformation, list, POV, theme-of-the-month, FAQ | Format testing | Find the winners | — | 0 | Weekly mix | كفو | 7 Dec | 5 formats tested | planned |
| 5 | Arabic only | Burned-in English subtitles version | Accessibility + audience | Reach expats | ffmpeg | 0 | 2/week | كفو | 7 Dec | EN versions | planned |
| 6 | No paid versions | Paid cut (keyword pre-filled) for every winner | Organic → paid | Cheaper tests | — | 0 | Weekly | كفو + حمدان | 6 Dec | 1/week | planned |
| 7 | Comment ask fixed | Two-option first-frame choice (e.g. «كيبوب ولا فيونكة؟») | Engagement design | Comments | — | 0 | Test 3 reels | كفو | 10 Dec | ≥ 3 comments | planned |
| 8 | Assets ad hoc | Use مايد's daily picks + USED register | Asset management | No repeats | `USED.md` | 0 | Daily | كفو | 1 Dec | 0 repeats | in PR |
| 9 | Pipeline outside git | Templates (render, captions) in the repo | Version control | Continuity after container wipes | git | 0 | Phase 3 | كفو + سلطان | 13 Dec | Fresh-session build works | planned |
| 10 | No AI cost log | Cost per reel (credits) in the run record | Cost control (directive §12) | Visible spend | `ai_runs.cost_usd` | 0 | Every run | كفو | 1 Dec | Cost filled | planned |
| 11 | No series | Weekly series «ثيم الأسبوع» | Series raise return viewing | Habit | — | 0 | From 5 Dec | كفو | 5 Dec | 4 episodes | planned |
| 12 | No sound strategy | Trending-audio check (vidIQ trending sounds) with soft music (owner dislikes tick sounds) | Audio drives reach | Reach | vidIQ | credits | Weekly | كفو | 7 Dec | Audio noted per reel | idea |
| 13 | No thumbnail rule | Cover frame = finished setup + 3-word title | Grid conversion | Profile visits | ffmpeg | 0 | Every reel | كفو | now | Cover set | idea |
| 14 | No carousel format | Carousels (task 70 idea) for saves | Carousels earn saves | Saves | library photos | 0 | 1/week | كفو | 7 Dec | Saves ≥ 15 | planned (owner approval for task 70) |
| 15 | No occasion stock | Occasion reels built 30 days ahead | Owner rule | Readiness | — | 0 | Calendar | كفو | 8 Jan (Ramadan) | Ready | planned |
| 16 | No emirate reels | Emirate roll reel (concept 3) | Geo relevance | Outside-DXB chats | garden files | 0 | 6 Dec | كفو | 6 Dec | ≥ 3 chats | planned |
| 17 | No boys' reels | Polo reel (concept 2) | #1 booked theme | New segment | Polo photos | 0 | 5 Dec | كفو | 5 Dec | Shares ≥ 5 | planned |
| 18 | No trend reel | K-Pop reel (concept 1) | Trend + 3 Dec bookings | Relevance | K-Pop photos | 0 | 3 Dec | كفو | 3 Dec | Saves ≥ 15 | planned |
| 19 | Unposted approved reel | a19 Bronze posted | Approved asset | Volume product | file | 0 | Today | كفو | 30 Nov | Media id | planned |
| 20 | No reference-analysis method | Template: idea, first 3 s, sound, text, why it works, source evidence | Structured creative analysis | Faster, verifiable | file | 0 | Every reference | كفو | now | Template used | planned |
| 21 | No year-in-review | 28–31 Dec "2026 with you" reel from real parties | Seasonal nostalgia content | Shares | footage | 0 | 28 Dec | كفو | 28 Dec | Shares ≥ 10 | planned |
| 22 | No voice-over use since 18 Nov | Owner's voice (`rec.html`) for 1 reel/week | Owner rule: her voice when recorded | Authenticity | rec.html | 0 | Weekly | كفو | 10 Dec | 1/week | idea |
| 23 | No quarterly creative review | Which hooks/formats won | Review cycle | Strategy | Windsor | 0 | Quarterly | كفو | 7 Dec | File | planned |
| 24 | No safe-zone check automated | Script check of text in the safe zone | QA automation | Fewer fixes | Python | 0 | Add to render | كفو | 13 Dec | 0 safe-zone fails | idea |
| 25 | No collab plan | Micro-creator collab (not a benchmark; the owner rule on gender reveal stays) | Creator partnerships | Reach | vidIQ discovery | owner approval (money) | Q1 | كفو + حمدان | 31 Jan | Proposal | idea, needs owner |

## D. Work plan
- **Daily:** reel at 20:00, plus 24 h and 72 h lines.
  - KPI: on-time reels = days with a reel posted 20:00 ± 15 min with a media id and an independent PASS ÷ days. Baseline 2/9. Target ≥ 28/31 in December.
- **Weekly:** buffer ≥ 3; one paid cut.
  - KPI: skip-rate median. Baseline 67%. Target < 60%.
  - KPI: saves per reel. Baseline median 5.5. Target ≥ 12.
- **Monthly:** format and cost review.
- **Quarterly:** creative review.
- **Yearly:** brand film / year in review.
- **Active:** a19 post (30 Nov); concepts 1–3 (3–6 Dec); National Day reel (1–2 Dec).

## E. Executed
1. **Skill upgraded:** PR https://github.com/eventanaae/eventana/pull/198 (reels section: buffer, approved-first, 24/72 h measurement, apply the lesson, price in caption, independent review, done = delivered, fallback when the kafu skill is missing). The user `kafu` skill was **not** changed (read-only).
2. **Code:** none needed.
3. **Test (read-only):**
   - The buffer check on `public/reels/` found a19 (Bronze) approved and unposted: PASS for the rule.
   - Ranking the 6 reels against the 30-day median (views 926, skip 67%, saves 5.5) puts the mermaid repeat last and the bow list first. This matches the repetition rule.
   - Built the 3 concepts for task 70 (agency file §6).
4. **Needs main chat:** set task 70 back to `in_progress`; present the concepts in Shamma's meeting.
5. **Blocked:** daily reliability depends on the old chat (task 5, سلطان).
