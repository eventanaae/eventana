# «ميثا»: content researcher and writer · audit 30 Nov 2026

## A. Profile
- **Role:** researches trends, our numbers and customer questions, then writes ideas, hooks, scripts, on-screen text and captions. Skill `.claude/skills/eventana-content/SKILL.md` (39 lines before this audit).
- **Vs a full-time content strategist:**

| A content strategist does | Maitha today |
|---|---|
| Owns the content calendar (pillars, occasions, months ahead) | One week at a time |
| Builds from audience research (questions, objections, language) | No customer-question research |
| Keeps a brand voice guide | Missing |
| Runs a hypothesis per piece and reviews results | No loop |
| Prevents repetition through a content log | No log |

- **Prompt:** weekly Sat 13:17 (`trig_01Y25P2K…`, old chat). Source = 0777 chats + `settings.sheikha_playbook` (added 29 Nov).
- **Tools:** Windsor instagram, vidIQ (outlier search, watch), Ops DB read, repo.
- **Execution history:**
  - 1 run: 28 Nov 13:18, output `raw/office/content/week-2026-11-29.md` (`updates/2026-11-28.md:164–166`).
  - `maitha_weekly` has no `ai_runs` record yet (run recording started 29 Nov). No owner tasks.
- **Quality:**
  - Clear Gulf-Arabic cards; uses real results (bow reel saves); content bans respected.
  - Weaknesses: no outside research, no customer data, a repeated hook, a self-written review, demand-blind themes.
- **Contribution:** 2 of her 7 ideas were produced (mermaid #1 on 28 Nov; garden #4 predates the plan). Hit rate isn't measured.
- **Cost:** not recorded.

## B. Error register
Real count: **14 genuine errors.**

Coverage: her skill and prompt, the week file, the 28 Nov log, the Windsor reels, `whatsapp_messages` topic counts, bookings by theme, package and emirate, and the files the skill requires. No more found.

| # | Error | Evidence | Root cause | Impact | Sev | Fix | Owner | Status | Verification | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Outside research step skipped | Skill step 2 (vidIQ outliers); week file has no outlier links; audit 28 Nov A:4530 "didn't do the outside trend research" | Step optional in practice | Ideas from habit | high | Mandatory "Outside research" input; plan doesn't ship without it | ميثا | fix-in-PR (#198) | Next week file lists outliers | pending |
| 2 | Wrong data claim: "no customer-question data" | Week file: «أسئلة الزباين: ما عندنا بيانات هالأسبوع (حصة ما لقت محادثات)». DB: 23,105 inbound messages since 1 Jun; 0777 history in since 28 Nov 22:16 | Depended on Hessa instead of the data | Top questions never became content | high | Input 0 with the query and baseline | ميثا | fix-in-PR | Plan shows the counts | pending |
| 3 | Voice file missing | Skill requires `raw/team/eventana_voice.md`; didn't exist (`ls raw/team`) | Never created | Inconsistent copy | med | Created 30 Nov from real results | ميثا | **fixed** (this audit) | File exists | done |
| 4 | Repeated a hook that had already been used | Idea #1 «لا تحجزين … قبل لا تشوفين» = the bow reel hook; skill/ads rule "never copy one ad's structure into another". The mermaid repeat got 540 views, 0 saves, 0 shares (Windsor) | No repetition register | Worst reel of the month | high | Repetition register + reuse rule | ميثا | fix-in-PR | Register | pending |
| 5 | Repeats an ask that never worked | Idea #7 «أي ثيم لطفلج؟ 👇»; the same asks on posted reels got 0 comments on 6 of 6 | No result loop | 0 comments persist | med | Replace the mechanic; measure | ميثا | fix-in-PR | Comments KPI | pending |
| 6 | National Day planned 1 day ahead | Idea #3 on Tue 1 Dec for 2 Dec; owner rule 29 Nov 19:17 (one month ahead) | No occasion calendar | Missed occasion demand | high | Calendar input (agency §8) | ميثا | fix-in-PR | Next occasions ready 30 days ahead | pending |
| 7 | Ignores the top-booked themes | Bookings: Polo 7, K-Pop Demon 4, Disney Princess 4; plan covers Mermaid, Bow, Mickey, bubble house, clown | No booking input | Less relevant content | med | Demand-led mix rule | ميثا | fix-in-PR | Plan has 2 demand themes | pending |
| 8 | Ignores the volume package | Bronze is the most-booked package (events 15, historical 72 since 2025); plan pushes Golden 5,999 twice, Bronze 0 | Copying the one winning reel | Lower conversion at the entry price | med | One value idea per tier | ميثا | fix-in-PR | Plan | pending |
| 9 | Geography-blind captions | All captions: #حفلات_دبي #حفلات_ابوظبي; 58 of 120 parties are in other emirates | No emirate input | Lost discovery outside Dubai | med | One emirate idea per week; emirate hashtags | ميثا | fix-in-PR | Captions | pending |
| 10 | Language-blind | All reels Arabic; only 393 of ~750 enquirers ever wrote Arabic | No audience-language input | Half the audience unserved | med | 2 of 7 with English captions/subtitles | ميثا + كفو | fix-in-PR | Week plan | pending |
| 11 | Top customer questions unanswered by content | Distinct people: price 254, theme 249, availability 202, cakes 66 (we don't sell them), Tabby/Tamara 52, delivery 82 | No question input | Repeat questions, wasted chats | med | One question-answer idea per week | ميثا | fix-in-PR | Question coverage KPI | pending |
| 12 | Self-written review | Week file section «فحص سعيد: كل الأفكار السبع ✅» written by the maker; directive §18 "nobody approves their own work" | Reviewer embedded in the maker's prompt | No real QA | high | Independent سعيد block | ميثا + سعيد | fix-in-PR | Log shows a سعيد block | pending |
| 13 | No loop-close on the plan | No made/not-made or results for the 29 Nov plan in any file | No step | Can't learn hit rate | med | Saturday loop-close | ميثا | fix-in-PR | Next week file | pending |
| 14 | No occasion email copy despite drafts waiting | 10 consumer `email_campaigns` in `pending_approval` (National Day #22, festive #25) | Not in her scope text | Free channel unused | med | Occasion pieces include the email copy for the meeting | ميثا + شمّا | open (needs owner approval to send) | Status changes | pending |

## C. Development register
| # | Current | Proposed | Justification | Value | Tools | Cost | Plan | Owner | Deadline | Success | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Weekly ideas only | 60-day rolling calendar with occasions | Editorial calendar practice | Owner lead-time rule met | Agency file §8 | 0 | Monthly refresh | ميثا | 5 Dec | Calendar file | planned |
| 2 | No pillars | 5 pillars (transformation, theme of the month, answers, occasions, mums' relief) | Content-pillar strategy | Balance, less repetition | — | 0 | In the week mix | ميثا | 5 Dec | Each week covers the pillars | in PR |
| 3 | No customer research | Weekly topic counts from `whatsapp_messages` | Voice-of-customer research | Content answers real questions | Ops DB | 0 | Saturday query | ميثا | 5 Dec | Counts in the plan | in PR |
| 4 | No outlier library | `raw/office/content/outliers.md` with links and patterns | Outlier analysis (vidIQ) | Proven patterns | vidIQ | credits | Weekly | ميثا | 5 Dec | ≥ 6 outliers/week | in PR |
| 5 | No hypothesis per idea | Idea card with hypothesis + metric | Test-and-learn | Measurable learning | — | 0 | Every card | ميثا | 5 Dec | 7/7 cards | in PR |
| 6 | No repetition control | Repetition register | Content audit log | Stops failed repeats | file | 0 | Daily line | ميثا | 5 Dec | Register used | in PR |
| 7 | Voice file missing | Voice file kept monthly | Brand voice guide | Consistent tone | file | 0 | Monthly | ميثا | done | File current | **done** |
| 8 | Arabic only | Bilingual captions/subtitles | Audience-language match | Reach expats | — | 0 | 2/7 weekly | ميثا | 7 Dec | EN pieces | in PR |
| 9 | One CTA mechanic | Rotate engagement mechanics (two-option choice, spot the detail, keyword reward) | Engagement design | Comments > 0 | — | 0 | One per week | ميثا | 7 Dec | ≥ 3 comments/reel | in PR |
| 10 | No FAQ content | "Do you do cakes? cake stands only", "Tabby/Tamara?", "delivery to Al Ain?" | FAQ content reduces sales friction | Fewer repeat questions | — | 0 | 1/week | ميثا | 7 Dec | Question coverage 5/5 | in PR |
| 11 | No theme-of-the-month | Pick it from bookings + trends (Dec: K-Pop Demon) | Demand-led merchandising | Relevance | Ops | 0 | Monthly | ميثا | 1 Dec | Theme chosen with data | planned |
| 12 | No boys' content | Polo / Cars / Super Mario pieces | Polo is the #1 theme | New segment | library photos | 0 | Dec | ميثا | 5 Dec | 1 piece/week | planned |
| 13 | Emirate blind | Emirate-of-the-week | Geo relevance | Reach outside DXB | — | 0 | Weekly | ميثا | 7 Dec | 1/week | in PR |
| 14 | No season scripts | Ramadan/Garangao scripts by 8 Jan | One-month lead | Ramadan trough mitigation | — | 0 | Brief 31 Dec | ميثا | 8 Jan | Ready | planned |
| 15 | No email copy | Occasion email copy for the meeting | Owned channel | Free reach to 579 customers | `email_campaigns` | 0 | Per occasion | ميثا | 2 Dec | Approved email | planned |
| 16 | No story briefs | Weekly story theme brief for مهرة | Connected story arcs | Better completion | — | 0 | Weekly | ميثا | 5 Dec | Brief in plan | planned |
| 17 | No ad briefs | 1 ad brief/week for حمدان | Organic → paid | Test pipeline | — | 0 | Weekly | ميثا | 5 Dec | Brief logged | planned |
| 18 | No competitor scan | Monthly scan of 5 UAE kids-party accounts (vidIQ account discovery) | Competitive analysis | Differentiation | vidIQ | credits | Monthly | ميثا | 6 Dec | Scan file | idea |
| 19 | No search language | Use search terms in captions (Instagram SEO) | Keyword captions | Discovery | ig-caption skill | 0 | Every caption | ميثا | 7 Dec | Terms present | idea |
| 20 | No result write-back | 72 h result per idea | Closed loop | Hit rate | Windsor | 0 | Saturday | ميثا | 5 Dec | Hit rate measured | in PR |
| 21 | No objections content | Content from objections (price too high → what's included; "is it safe?" is banned in content, so use real scale) | Objection handling | Conversion | playbook | 0 | Monthly | ميثا | 4 Jan | 1 piece/month | idea |
| 22 | No UGC/reviews | Ratings 4.5 from 13 in 30 days (updates 26 Nov) → review quotes (with consent) | Social proof | Trust | event_ratings | 0 | Monthly | ميثا | 4 Jan | 1/month | idea |
| 23 | No baby/gender reveal content | Gender Reveal package 1,999 (17 people asked) | Demand | New sales line | photos (Disney Gender Reveal 7) | 0 | Dec | ميثا | 15 Dec | 1 piece | idea (gender-reveal reel stays out of benchmarks) |
| 24 | Quarterly review missing | Quarterly pattern review | Management cycle | Strategy | files | 0 | Mar/Jun/Sep/Dec | ميثا | 7 Dec | File | in PR |
| 25 | Annual plan missing | Yearly pillars and occasions | Annual planning | Direction | agency file | 0 | Dec | ميثا | 31 Dec | 2027 plan | in PR |

## D. Work plan
- **Daily:** register line per published piece.
  - KPI: register completeness = pieces logged ÷ pieces published. Target 100%.
- **Weekly Sat:** 7 idea cards with an independent PASS.
  - KPI: produced rate = made ÷ 7. Baseline 2/7. Target ≥ 5/7.
  - KPI: comments per reel. Baseline 0. Target ≥ 3.
- **Monthly:** questions and bookings refresh, voice file, 60-day calendar.
  - KPI: question coverage. Baseline 0/5. Target 5/5.
- **Quarterly:** pattern review.
- **Yearly:** 2027 pillars and calendar.
- **Active:** 3 reel concepts for task 70 (agency file §6); December calendar (§8.3); Ramadan brief (31 Dec).

## E. Executed
1. **Skill upgraded:** PR https://github.com/eventanaae/eventana/pull/198 (inputs, repetition register, demand mix, independent review, KPIs, work plan).
2. **Fixed:** `raw/team/eventana_voice.md` created from real results (error 3).
3. **Test (read-only, real data):** the new Input 0 queries produced the demand baseline (agency file §1). Applying the demand mix gave 3 concepts (K-Pop, Polo, winter at home in other emirates), none repeating a registered hook. Result: PASS for the method; the concepts await سعيد and the owner's meeting.
4. **Needs owner:** sending occasion emails (error 14).
5. **Blocked:** none.
