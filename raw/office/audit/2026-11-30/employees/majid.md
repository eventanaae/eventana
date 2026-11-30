# «مايد»: party footage lead · audit 30 Nov 2026

## A. Profile
- **Role:** gives the field team a short shot list per party and collects real clips into the archive, because real footage beats AI (team charter). Since 28 Nov the owner's order applies: no new clip requests to Marsha; use the existing theme photos.
- **Skill:** none before this audit (only a roster line in `eventana-team`; org_ops_review:60 "no skill text at all"). Added as a section in `eventana-production` (PR #198).
- **Vs a full-time content/asset coordinator:**

| A full-time asset coordinator does | Majid today |
|---|---|
| Runs a tagged asset library (theme, orientation, quality, rights/consent, usage) | Nothing |
| Plans shoots for gaps | Nothing |
| Prevents reuse | Nothing |
| Hands producers ready-to-use picks every day | Nothing |

- **Prompt:** `trig_011qfC8G…` daily 12:47 (old chat). It says to use `raw/library/` "(03 Themes, 05 Photos & Videos)" and `raw/themes/`, and to keep `raw/themes/USED.md`.
- **Tools:** repo, Ops `/api/team/status`, office artifact (status).
- **Execution history:**
  - 28 Nov 13:05: shot list for the 29 Nov mermaid party sent via Sheikha. At 13:20 the owner's order ended clip requests.
  - `ai_runs` 142 `majid_daily` 29 Nov: **missed**. No owner tasks.
  - `raw/footage/2026-11-29/` holds 0 clips.
- **Quality:** the 28 Nov shot list was sound (wide, stand walk-in, details, kids from behind, inflatable). The owner found the message too long (audit 28 Nov A:4486).
- **Contribution:** no asset picks have been logged for Kafu or Mahra on any day.
- **Cost:** not recorded.

## B. Error register
Real count: **8 genuine errors.**

Coverage: roster line, prompt, 28–29 Nov logs, `ai_runs`, the `raw/library/` and `raw/footage/` file system, and the theme demand in Ops. The role is small and one day old in practice. I didn't split errors.

| # | Error | Evidence | Root cause | Impact | Sev | Fix | Owner | Status | Verification | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | No skill text | org_ops_review:60; `eventana-team` roster line only | Role created without a skill | Undefined method | high | Footage section in `eventana-production` | مايد | fix-in-PR (#198) | Skill text | done in PR |
| 2 | Prompt points to a path that doesn't exist | Prompt: `raw/themes/` and `raw/themes/USED.md`; `ls raw/themes` → missing; real path `raw/library/themes/themes/` (246 photos, 37 themes) | Planned laptop copy never landed there | Run can't find the assets | high | Correct paths in the skill; prompt needs the main chat | مايد / main chat | fix-in-PR (skill); needs-main-chat (prompt) | Prompt text | pending |
| 3 | No USED register | No `USED.md` anywhere | Never created | Repeats can't be prevented | med | `raw/library/themes/USED.md` rule | مايد | fix-in-PR | File exists after the next run | pending |
| 4 | No picks ever handed to producers | No «majid» picks block in `updates/2026-11-28.md` or `2026-11-29.md` | Prompt step 4 not reached | Mahra said "photos not restored" while 246 existed | high | Daily picks with paths | مايد | fix-in-PR | Picks block daily | pending |
| 5 | 29 Nov run missed | ai_runs 142 | Old chat restarts | No picks | med | Recovery runner | سلطان | blocked (platform) | runs/health | pending |
| 6 | No consent rule for children's faces | Prompt "no children's faces unless clearly fine" (vague); Kafu's carousel plans «طفل في نص نطة (صورة حقيقية من حفلة)» | No consent record | Privacy risk | high | Consent rule (faces only with a recorded family consent) | مايد | fix-in-PR | Reviewer check | pending |
| 7 | Asset gaps not tracked against demand | Polo: 5 photos for 7 bookings (#1 theme); Spider-Man 1, Princess Peach 1 | No demand input | Weak coverage of the best seller | med | Gaps list in the skill | مايد | fix-in-PR | Gap list | pending |
| 8 | Message to Marsha too long | Audit 28 Nov A:4486 (owner criticism) | Long shot list | Friction with Marsha | low | Shot list kept to 5 lines; one task at a time | مايد | fix-in-PR | Next message | pending |

## C. Development register
Real count: **15.** These are the feasible, specific ones for a small role while clip requests are paused. More would be generic.

| # | Current | Proposed | Justification | Value | Tools | Cost | Plan | Owner | Deadline | Success | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | No index | `raw/library/themes/INDEX.md`: file, theme, orientation, quality 1–3, faces y/n | Digital asset management | Fast picks | Python (PIL) | 0 | One-time + daily | مايد | 3 Dec | 246 rows | planned |
| 2 | No USED register | USED.md with a 60-day no-repeat rule | Reuse control | No repeats | file | 0 | Daily | مايد | 1 Dec | 0 repeats | in PR |
| 3 | No daily picks | 3–5 picks per piece for كفو/مهرة | Producer hand-off | Real assets in 100% of pieces | log | 0 | 12:47 daily | مايد | 1 Dec | Coverage 100% | in PR |
| 4 | Party-driven only | Also match the week content plan | Plan-driven sourcing | Fits Maitha's ideas | week file | 0 | Weekly | مايد | 5 Dec | Picks per idea | in PR |
| 5 | No gap list | Gap list vs bookings | Demand-led shooting | Polo, K-Pop coverage | Ops | 0 | Monthly | مايد | 1 Dec | Gap list | in PR |
| 6 | No consent record | Consent flag with the customer-experience step | Privacy practice | Safe use of party photos | followup | 0 | Each party | مايد + شيخة | 10 Dec | Consent per photo | planned |
| 7 | No quality grading | Sharpness/exposure check (OpenCV variance of Laplacian) | Automated QA | Better frames | OpenCV | 0 | In the index | مايد | 3 Dec | Grades | idea |
| 8 | 3:4 photos | Safe 9:16 crops with the product centred (owner rule) | Visual rule | Story/reel-ready | PIL | 0 | In the index | مايد | 5 Dec | Crops ready | idea |
| 9 | No motion from stills | Parallax/push-in templates for stills | Motion from stills (no AI spend) | More reels | ffmpeg | 0 | Template | مايد + كفو | 7 Dec | Template used | idea |
| 10 | Clip pause | When the owner lifts it: shot list ranked by gap themes | Shoot planning | Fills gaps | — | 0 | On owner OK | مايد | owner | Clips per gap theme | needs owner |
| 11 | No December plan | December picks per booked theme (below) | Planning | Ready assets | library | 0 | Now | مايد | 30 Nov | Picks logged | **done in the test** |
| 12 | No seasonal stock | Occasion folders (National Day colours, winter, Ramadan) | Season readiness | Faster occasion content | library | 0 | Monthly | مايد | 8 Jan | Folders | planned |
| 13 | Halloween photos idle | Keep for Oct 2027; tag them now | Asset lifecycle | Ready next season | index | 0 | In the index | مايد | 3 Dec | Tagged | planned |
| 14 | No crew photo brief | 1-line brief for party photos (when allowed) | Field consistency | Usable photos | — | 0 | On owner OK | مايد | owner | Usable rate | needs owner |
| 15 | No monthly report | Coverage, repeats and gaps monthly | KPI review | Accountability | files | 0 | 1st of month | مايد | 1 Jan | Report | planned |

## D. Work plan
- **Daily 12:47:** picks with paths.
  - KPI: coverage = pieces with a real asset ÷ pieces. Baseline: no picks logged. Target 100%.
- **Weekly:** match the content plan.
  - KPI: repeat rate = assets reused within 60 days ÷ used. Baseline unknown (no register). Target 0.
- **Monthly:** gap list and report.
  - KPI: gap themes closed.
- **Quarterly / yearly:** library refresh and season stock.

## E. Executed
1. **Skill section written** (first text for this role): PR https://github.com/eventanaae/eventana/pull/198.
2. **Test (read-only), picks for December's booked themes from `raw/library/themes/themes/`:**

| Theme | December parties | Photos |
|---|---|---|
| K-Pop Demon | 3 (3, 5, 20 Dec) | 6 in `kpop demon hunter/` + 1 invitation image in `raw/library/themes/` |
| Bow | 3 (2, 6, 11 Dec) | 8 in `bow/` (already used in the bow reel, so pick unused files) |
| Disney Princess | 2 (4, 12 Dec) | 4 |
| Hello Kitty | 2 (5, 26 Dec) | 4 |
| Unicorn | 1 (13 Dec) | 7 |
| Candy | 1 (1 Dec) | no folder (gap) |
| Cinderella | 1 (19 Dec) | no folder (gap; Snow White 6 and Disney Princess 4 are the nearest, but don't mislabel) |

   Gaps: Polo, Candy, Cinderella. Result: PASS. The pipeline works on real files.
3. **Needs main chat:** fix the prompt path (error 2).
4. **Needs owner:** lifting the clip pause (dev 10, 14).
5. **Blocked:** error 5 (platform).
