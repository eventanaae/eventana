# Marketing and creative agency audit (directive §11) · 30 Nov 2026

Scope: «حمدان» (ads), «ميثا» (content), «كفو» (reels/production), «مهرة» (stories), «مايد» (footage), and the agency as a whole. Employee files with the error and development registers are in `employees/hamdan.md`, `maitha.md`, `kafu.md`, `mahra.md` and `majid.md`. Skill upgrades: PR https://github.com/eventanaae/eventana/pull/198 (branch `audit-g2`, not merged).

## Sources used (all read-only)
- **Ops DB** (`q.sh`): `events` + `orders` (status `paid`/`partially_refunded`, not cancelled: 120 parties, Jul–Dec 2026), `historical_orders` (1,670 sales receipts 2023–2026), `whatsapp_messages` (23,105 inbound, 1 Jun–29 Nov), `whatsapp_leads` (143), `email_campaigns`, `ai_runs`, `ai_owner_tasks`, `packages`, `settings.sheikha_playbook`.
- **Windsor MCP (read only, no `execute_action`).** Available and working on 30 Nov:
  - `instagram` 17841403036617481: reels for the last 30 days and stories for the last 14 days (only 29 Nov returned);
  - `facebook` 638060898452533: ads per ad and per day, 1–29 Nov.
- **Team API:** `GET /api/team/ads-weekly` and `runs/health?days=7`.
- **Scheduler:** `list_triggers` (all Eventana task prompts read, none edited).
- **Files:**
  - `raw/office/updates/2026-11-26…29.md`
  - `raw/office/content/*`
  - `raw/office/ads/baseline.md`
  - `raw/office/story_lessons.md`
  - `raw/library/` (430 files)
  - `public/s/*`
  - `public/reels/*`
  - `raw/office/executive/org_ops_review.md`
  - the 28 Nov audit
- **Transcript:** owner messages of 29 Nov (19:11, 19:17, 19:30).
- **Not accessible:** the reference post https://www.instagram.com/p/DgU9O9qCD-Q/ (WebFetch → `ENOTFOUND www.instagram.com`, 30 Nov; the main chat got the same error on 29 Nov 19:30). Instagram DMs and comments have no feed in Windsor for this account. Per-ad bookings can't be measured (attribution, below).

---

## 1. Real demand (what the plans must follow)

### By emirate (paid, not cancelled, parties Jul–Dec 2026)
| Emirate | Parties | AED | Avg AED | Parties since 1 Oct |
|---|---|---|---|---|
| Dubai | 41 | 134,523 | 3,281 | 28 |
| Abu Dhabi | 21 | 90,271 | 4,299 | 9 |
| Sharjah | 18 | 68,540 | 3,808 | 9 |
| Al Ain | 11 | 46,324 | 4,211 | 9 |
| Ajman | 10 | 29,343 | 2,934 | 2 |
| Fujairah | 10 | 37,753 | 3,775 | 6 |
| Ras Al Khaimah | 9 | 34,496 | 3,833 | 3 |

Nearly half of the parties (58 of 120) are outside Dubai and Abu Dhabi. Every posted caption uses only `#حفلات_دبي #حفلات_ابوظبي` (Windsor reels, 17–28 Nov). Al Ain and Abu Dhabi carry the highest average ticket.

### By package and service
- Packages on the event: Bronze 15, Golden 13, Silver 7, Summer 4, Spa 1; 79 parties were built from services.
- Most frequent service lines: Bronze 13, Medium Main Backdrop 12, Eventana Exclusive 10, Golden 10, Summer Splash 8, Welcoming Stand 8, Silver 6.
- History since Jan 2025 (`historical_orders`): Bronze 72, Silver 51, Golden 35, Summer 26.
- Bronze (3,599 AED) is the volume product; Golden (5,999) is the value product. Content since 17 Nov sold Golden 3 times and Bronze 0 times.

### By theme
- Polo 7, Bow 7, Mermaid 6, K-Pop Demon 4, Disney Princess 4, Fairy 3; 69 parties had no catalogue theme.
- December already booked (16 parties): K-Pop Demon ×3, Bow ×3, Disney Princess ×2, Hello Kitty ×2, plus Candy, Unicorn, Cinderella and 3 with no theme.
- Content since 17 Nov covered Bow, Mermaid and Mickey only. Nothing on Polo (boys) or K-Pop.

### Celebration, day and lead time
- Celebration type: kids 110, custom 4, adult 2, baby 2, corporate 1, graduation 1.
- Day of the week: Sat 42, Fri 29, Sun 18; Mon–Thu 31.
- Booking lead time: median 5 days. 70 of 120 were booked less than 7 days ahead and 18 at least 30 days ahead.

### Seasonality (`historical_orders`, sales receipts per month, AED)
- Peaks: Jan 2024 82.5k, Dec 2024 87.3k, Jan 2026 103.5k, Apr 2026 100.5k, Jul 2026 125.0k.
- Ramadan months dip:
  - Ramadan 2025 (≈1–30 Mar): Mar 2025 39.4k, then Apr 70.2k.
  - Ramadan 2026 (≈18 Feb–19 Mar): Mar 2026 28.9k (9 receipts), the lowest month of 2026, then Apr 100.5k.

### December pipeline
- 17 parties booked, with the last on 26 Dec.
- Weekends 19–20 Dec have 2 parties; 26–27 Dec have 1; 1–2 Jan has none.
- The winter school break is the open capacity to sell.

### Customer questions (distinct people, inbound WhatsApp since 1 Jun; staff and suppliers are mixed in, so treat these as indicative)
| Topic | People |
|---|---|
| Price / how much | 254 |
| Theme | 249 |
| Date / availability | 202 |
| Package | 161 |
| Balloons / stand / backdrop | 145 |
| Discount / offer | 110 |
| Delivery | 82 |
| Cakes (we don't sell cakes) | 66 |
| Inflatables | 58 |
| Tabby / Tamara | 52 |
| Entertainers | 52 |
| Corporate / school | 43 |
| Spa / makeup | 32 |
| Christmas tree (Nov only) | 28 |
| Baby / gender reveal | 17 |
| Ramadan / Eid | 13 |
| National Day | 10 |

- Inbound people per month: Jun 84, Jul 110, Aug 54, Sep 77, Oct 180, Nov 492. November includes the 6-month 0777 history import.
- Only 393 of about 750 people ever wrote in Arabic, so about half of the enquirers write in English. All reels are Arabic-only.
- None of the top questions has a piece of content answering it in the last 30 days. Reel and story captions were checked; there is no FAQ piece.

## 2. Attribution (ad → chat → booking)
- `GET /api/team/ads-weekly` (30 Nov), last 7 days:
  - 84 chats, of which 4 came from an ad;
  - 5 bookings worth 19,457 AED;
  - `spendAed` null and `metaConnected: false` (Meta read permission, owner task 68, assigned to سلطان).
- In November, 49 people opened a chat with Meta's default click-to-WhatsApp text «Hello! Can I get more info on this?». Only 4 of the 143 `whatsapp_leads` carry a `source_ad_id`.
- Ad keywords typed in November: «فيونكة» 4, «حورية» 1, «حفلة» 1, «اتحاد» 2.
- The keyword lives in the video and caption, not in the pre-filled message, so most ad chats can't be traced.
- Fix (ads skill, PR #198): set each ad's pre-filled WhatsApp message to its keyword, and keep `raw/office/ads/keywords.md`.

## 3. Ads (Windsor `facebook`, 1–29 Nov)
| Campaign | Days | Spend AED | Chats | AED/chat |
|---|---|---|---|---|
| «اختبار - الزيارات» (old; ads «Bow Theme», «golden», «Mermaid Theme») | 1–17 Nov | 1,107.48 | 128 | 8.65 |
| «محادثات واتساب \| حفلات الأطفال \| إنستقرام \| ٢٠٢٦» (new) | 17–29 Nov | 795.32 | 67 | 11.87 |
| New campaign, last 7 days (23–29 Nov) | 7 | 417.96 | 27 | 15.48 |
| **November total** | | **1,902.80** | **195** | **9.76** |

- Chats per day fell from 8.0 (1–16 Nov) to 5.2 (17–29 Nov).
- CPM per ad was 86–163 AED, and nobody diagnosed it.
- Hamdan's 28 Nov review said «change: none». It didn't compare with the old campaign and didn't treat the 15.6 AED/chat as an incident.
- Owner task 18 (test the old cheaper ads inside the current campaign) is still `assigned`, due 1 Dec.
- The approved paid garden reel (Mickey v3, RULES 26 Nov) was never launched as an ad.

## 4. Organic results and repetition

### Reels (Windsor, 30 days)
Only 6 reels against a one-per-day rule. None on 19–26 Nov or 29 Nov.

| Date | Reel | Views | Skip | Saves | Shares | Comments |
|---|---|---|---|---|---|---|
| 17 Nov | «قولي إنج تبين إيفنتانا» | 1,495 | 64.0% | 9 | 8 | 0 |
| 17 Nov | «لعبة الحفلة LEVEL UP» | 553 | 68.4% | 2 | 0 | 0 |
| 18 Nov | POV «باقي أسبوع» | 651 | 66.3% | 0 | 0 | 0 |
| 18 Nov | «لا تحجزين حفلة بنتج قبل لا تشوفين» (bow, Golden list) | 1,294 | 58.9% | 23 | 14 | 0 |
| 27 Nov | Garden → Saif's Mickey party | 1,202 | 68.0% | 16 | 0 | 0 |
| 28 Nov | Mermaid «لا تحجزين قبل لا تشوفين» (repeat hook, Golden list) | 540 | 68.4% | 0 | 0 | 0 |

Repetition found:
1. **Hook.** «لا تحجزين … قبل لا تشوفين» was used twice. The repeat was the worst reel, and Maitha's week plan uses it a third time (idea #1).
2. **Package.** The Golden 5,999 list appears in 3 of 6 captions, Bronze in none.
3. **Engagement ask.** «أي ثيم تختارين؟ 👇» and similar asks got 0 comments on all 6 reels, yet the plan asks again (idea #7).
4. **Stories.**
   - Story 1 is a text card day after day. The S1 lesson («S1 must be real footage») was written on 28 and 29 Nov and never applied.
   - The pre-built 2 Dec set has 8 text cards on a flag background and a «ردي على الستوري» reply-ask. The lessons say to drop reply-asks, and the owner rejected code-made graphics.
5. **Style.** Every caption has the same structure: hook line, list, price, keyword, 0777, website, 5 hashtags.

### Stories
- 29 Nov from Windsor: reach 101 → 59 (58% completion); S1→S2 loss 20.8%; replies 0 and shares 0.
- Mahra's log recorded 71 → 43 (61%) because she read it 8.5 h after posting.
- She also logged story 05 as not published, but it is live (id 17979701720933551).
- On-time posting: 0 of 3 logged days (27, 28 and 29 Nov were 0.6–4 h late).

## 5. Existing assets: used vs unused
| Asset | Count | Used since 17 Nov |
|---|---|---|
| `raw/library/themes/themes/` real setup photos (3:4) | 246 photos, 37 themes | Bow, Mermaid. No USED register exists, so the other 35 themes show no recorded use. |
| Biggest folders | Halloween 16, Mermaid 9, Bow 8, Jungle 8, Spa 8, Retro Mickey 7, Disney Gender Reveal 7, Unicorn 7 | |
| Booked themes with thin photo coverage | Polo 5 photos / 7 bookings; Spider-Man 1; Princess Peach 1 | Gaps for مايد |
| `public/reels/eventana_a19_value.mp4` (Bronze 3,599, owner «اوك» 17 Nov) | 1 | **Never posted** (not in the Windsor reel list; its trigger is disabled) |
| `raw/garden/eventana_garden_reel_v3*.mp4` (paid Mickey version, RULES 26 Nov) | 2 | Posted organic 27 Nov; **never an ad** |
| `raw/library/marketing/Eventana-Stories-Nov-Dec-2026/` | 16 day sets | Earlier story sets. Check before reuse so nothing repeats. |
| `raw/library/marketing/Eventana-Google-Products/` (6 package cards) | 6 | Not used in stories (owner rule: packages as her official card) |
| `raw/footage/2026-11-29/` | 0 clips | Clip requests paused by the owner (28 Nov) |
| 579 customers with email; `email_campaigns` | 0 consumer emails ever sent | 10 consumer drafts stuck in `pending_approval`, including National Day (#22, created 2 Nov, for 25 Nov) and festive season (#25, for 12 Dec) |

## 6. Owner task 70 (the reference post)
- **Can't open it.** WebFetch to instagram.com fails (`ENOTFOUND`) in this session, and it failed in the main chat on 29 Nov 19:30.
- Kafu's analysis (`raw/office/content/2026-11-29_kafu_carousel_idea.md`: a 4-image carousel «كيف تستغل يوم ميلادك الثلاثين؟» by «لولا») records no source or screenshot, so this audit can't verify it.
- Task 70 is marked `done`, but the deliverable is an idea awaiting approval, so it should be `in_progress`.
- Kafu's carousel «كيف تستغلين حفلة ولدج؟» stays a valid option.

Three more reel concepts, built from our own data and assets (no AI spend):

| # | Concept | Why (data) | Assets (paths) | Hook, frame 0 to 1.5 s | Beats (≈20 s) | Caption / keyword | Test variable and target |
|---|---|---|---|---|---|---|---|
| 1 | «الثيم اللي الكل يطلبه هالشهر: كيبوب» | K-Pop Demon has 4 paid parties, 3 of them in December; it's a trending film theme; no content on it | `raw/library/themes/themes/kpop demon hunter/` (6 photos) | Finished K-Pop setup, full and centred, with the text «بنتج تبي حفلة كيبوب؟ 💜» | 0–1.5 s finished stand; 1.5–8 s three detail shots with a slow push-in and one label each (ستاند بالون رئيسي فخم · ستاند استقبال باسمها · طاولات بالثيم); 8–15 s wide shot of the setup with «نجهزها في بيتج»; 15–20 s logo + «اكتبي «كيبوب»» | Silver 4,799 list (real items from Ops) in the caption; keyword «كيبوب»; hashtags with #حفلات_الشارقة #حفلات_العين | Trend-theme hook. Target: skip < 60%, saves ≥ 15, ≥ 5 keyword chats in 7 days |
| 2 | «حفلات الأولاد بعد لها ستايل: بولو 🐎» | Polo is the most-booked theme (7) but has zero content; every reel so far targets girls' themes | `raw/library/themes/themes/Polo/` (5 photos) + castle shots from `raw/garden/castle_v2.mp4` | Polo setup with the text «ولدج ما يبي وردي؟» | Polo stand → inflatable in use → table setup → logo | Bronze 3,599 value list (from the a19 caption, real items); keyword «بولو» | Audience: mums of boys. Target: shares ≥ 5, keyword chats ≥ 5 |
| 3 | «وين بيتج؟ العين، الشارقة، عجمان… نوصل لج» (winter break at home) | 58 of 120 parties are outside Dubai/AUH; Al Ain's avg ticket is 4,211; late-December weekends are empty | Garden empty → party frames `raw/garden/00_empty.png, stage1_stand.png … stage3_full.png` and `eventana_garden_reel_v3.mp4` | Empty garden with the text «عطلة الشتا… والحفلة في حديقة بيتج» | Empty → stand → full party (the garden transformation that won saves), then emirate names roll one by one (never «كل الإمارات», no Al Gharbia) | Delivery fee by emirate from Ops in the caption; keyword «شتا»; English subtitle version for expats | Geography hook + bilingual. Target: ≥ 3 chats from outside Dubai with «شتا» |

Each concept goes to «سعيد» for an independent PASS, then «كفو» builds it. Concept 3 is also the December ad (one ad, one keyword).

---

## 7. Gaps (agency level)
| # | Gap | Evidence | Impact |
|---|---|---|---|
| G1 | No written annual, quarterly or monthly marketing plan exists. Hamdan's monthly plan task hasn't run yet (first run 1 Dec); content plans are week-by-week only | `raw/office/ads/` holds only `baseline.md`; `raw/office/content/` holds 1 week file; health shows `hamdan_monthly` expected 0 | Seasons are missed (see G2) |
| G2 | One-month campaign lead time (owner, 29 Nov 19:17) is not met. Nothing was ready for National Day (2 Dec) by 2 Nov; the only items are a reel idea for 1 Dec and the 2 Dec stories | `content/week-2026-11-29.md` idea #3; `public/s/2026-12-02` | Lost occasion demand |
| G3 | 10 consumer email campaigns stuck in `pending_approval` past their dates (National Day #22, Commemoration #24, festive #25); 0 consumer emails ever sent to the 579 customers with email | `email_campaigns` | Free channel unused |
| G4 | Stories stop after 3 Dec: the stock ends and both story tasks self-delete after 3 Dec; the engine isn't restored (task 13 in progress, due 2 Dec) | `list_triggers` (trig_01U438wK…, trig_01PJBsWx…); `public/s/` | Zero stories from 4 Dec |
| G5 | Daily reel isn't daily: 6 in 30 days and no buffer | Windsor reels; ai_runs 52 `blocked` | Reach and consistency |
| G6 | Attribution covers about 8% of ad chats | §2 | Can't optimise by booking |
| G7 | Ads cost per chat rose 8.65 → 11.87 → 15.48 after the 17 Nov restructure, undetected | §3 | ~50% fewer chats per AED |
| G8 | Content ignores demand: top themes (Polo, K-Pop), the volume package (Bronze), half the geography (outside DXB/AUH), the top questions, and half the audience language | §1, §4 | Lower relevance and conversion |
| G9 | Repetition without learning (hook, Golden list, comment ask, text-card S1) | §4 | Falling results |
| G10 | Self-approval: makers write «سعيد ✅/PASS» themselves | `content/week-2026-11-29.md` «فحص سعيد»; updates 28 Nov kafu block | Directive §18 |
| G11 | Story numbers read too early, and posts not verified against Instagram | §4 | Wrong lessons |
| G12 | Approved assets not used (a19 Bronze reel, paid garden v3, package cards, 35 of 37 theme folders) | §5 | Paid-for work wasted |
| G13 | No voice file (`raw/team/eventana_voice.md` missing before this audit) and no repetition register | file system | Inconsistent copy |
| G14 | Footage lead had no skill text and a wrong path (`raw/themes/` doesn't exist), no USED register, and no consent rule | org_ops_review §A; `list_triggers` trig_011qfC8G… | Repeats and privacy risk |
| G15 | No competitor or outside research recorded (vidIQ step skipped) | audit 28 Nov A:4530; week file | Ideas from habit |
| G16 | High CPM (86–163 AED) never analysed; no audience or emirate breakdown | Windsor | Media efficiency |
| G17 | Weekly ad table goes out without spend (`spendAed` null) and task 11 was closed anyway | ads-weekly; ai_owner_tasks 11 | Owner sees "؟" |
| G18 | Instagram comments and DMs are not readable (no feed), so 0 comments can't be answered or learned from | hessa 28 Nov log; Windsor | Lost leads |
| G19 | Scheduled prompts are outdated: the Hamdan daily prompt points to a missing skill section; monthly and 1 Dec prompts block budget raises the owner now allows; several still say "WhatsApp to the owner" (meeting-only rule) | `list_triggers` | Wrong behaviour |

## 8. Strategy

### 8.1 Annual (Dec 2026 – Nov 2027)
**Objective:** grow paid bookings from the Nov 2026 base (26 parties, 106,672 AED by party date) toward the owner's 20% month-over-month ambition. Realistic targets are set with «راشد» (growth audit §13) and are not lowered silently.

**Positioning:** "everything for the party in one booking, delivered to your home, in every emirate except Al Gharbia". Two price doors: Bronze 3,599 (volume) and Golden 5,999 (value).

**Pillars:**
1. Real party transformations (empty → finished).
2. Theme of the month, from bookings and trends.
3. Answers to the top questions (price and inclusions, delivery to my emirate, Tabby/Tamara, cakes = cake stands only).
4. Occasions, one month ahead.
5. Mums' relief (the emotional line that got the first story reply).

**Channels:**
- Instagram reels: 1/day plus a 3-reel buffer.
- Stories: 10/day, 7 days built ahead.
- Meta ads: Instagram only, ads to 0777, 2,000 AED/month unless raised on evidence (owner decision #9).
- Email to 579 customers: one per occasion, approved.
- WhatsApp follow-up offer (RULES 29 Nov).

**Occasion calendar.** "Ready by" = owner rule, one month before. Islamic dates are astronomical estimates, subject to the moon-sighting announcement. School dates must be checked against the 2026-27 MoE/KHDA calendar.

| Occasion | Date (day) | Ready by | Note from our data |
|---|---|---|---|
| Commemoration Day | 30 Nov 2026 (Mon) | — | Today |
| UAE National Day (Eid Al Etihad, 55th) | 2 Dec 2026 (Wed); public holiday per the official announcement | 2 Nov: **missed** | 10 people asked; story set needs a rebuild (G4/G9) |
| Winter school break | ≈ 7 Dec 2026 – 3 Jan 2027 (verify) | ≈ 7 Nov: **late, act now** | Late-December weekends almost empty |
| Christmas | 25 Dec 2026 (Fri) | 25 Nov: **late** | 28 Christmas-tree enquiries in Nov; tree prices from Marsha/Ops only |
| New Year | 31 Dec (Thu) – 1 Jan 2027 (Fri) | 1 Dec: **due tomorrow** | No party booked on 1–2 Jan |
| January peak (back from break) | Jan 2027 | 1 Dec | Jan 2026 was the 2nd-best month (103.5k) |
| Ramadan 1448 | starts ≈ 8 Feb 2027 (Mon) | ≈ 8 Jan 2027 | The brief's "≈ mid Feb" is later than the astronomical estimate; plan on 8 Feb. Ramadan months are the trough (Mar 2026 28.9k): sell ghabga/family gatherings and pre-book Eid |
| Garangao (15 Ramadan) | ≈ 22 Feb 2027 (Mon) | ≈ 22 Jan | Kids' event, our core audience |
| Eid al-Fitr | ≈ 10 Mar 2027 (Wed) | ≈ 8 Feb | Post-Eid rebound (Apr 2026 100.5k) |
| Emirati Children's Day | 15 Mar 2027 (Mon) | 15 Feb | |
| Mother's Day | 21 Mar 2027 (Sun) | 21 Feb | Spa package (5,999) |
| Spring break | late Mar 2027 (verify) | late Feb | |
| Eid al-Adha | ≈ 16 May 2027 (Sun) | ≈ 16 Apr | |
| Summer break | ≈ early Jul 2027 (verify) | ≈ 1 Jun | Jul 2026 was the best month (125.0k): Summer/Summer Splash packages |
| Emirati Women's Day | 28 Aug 2027 (Sat) | 28 Jul | |
| Back to school | ≈ late Aug 2027 (verify) | late Jul | Corporate/school replies only (B2B outreach OFF) |
| Halloween | 31 Oct 2027 (Sun) | 1 Oct | 16 Halloween photos ready in the library |
| Flag Day / Commemoration / National Day 2027 | 3 Nov / 30 Nov (Tue) / 2 Dec 2027 (Thu) | 3 Oct / 30 Oct / **2 Nov 2027** | Don't repeat 2026's miss |

### 8.2 Quarterly (matches the owner's review calendar: first week of Mar/Jun/Sep/Dec)
| Quarter | Focus | Main campaigns | Agency KPIs (targets set with Rashid) |
|---|---|---|---|
| Q1 Dec–Feb | Fill the winter break, catch the January peak, prepare Ramadan | National Day (late), Winter-at-home, New Year, January theme-of-month, Ramadan/Garangao (ready 8 Jan) | Cost/chat ≤ 10 AED; attribution ≥ 80%; reels 1/day; stories on time ≥ 90% |
| Q2 Mar–May | Ramadan trough → Eid rebound | Eid al-Fitr, Children's Day, Mother's Day (Spa), Eid al-Adha | April ≥ Apr 2026 (100.5k) |
| Q3 Jun–Aug | Summer peak | Summer Splash, indoor parties, Women's Day | July ≥ Jul 2026 (125.0k) |
| Q4 Sep–Nov | Back to school, Halloween, National Day prep | Halloween (1 Oct), National Day (ready 2 Nov) | Every occasion ready 30 days ahead: 100% |

### 8.3 December 2026 in full
Weekly rhythm (all month):
- **Stories:** 10/day at 10:00, with S1 a real photo or clip.
- **Reels:** 1 at 20:00.
- **Hamdan:** daily 11:17; weekly Thu.
- **Maitha:** plan on Sat 13:17.
- **Majid:** asset picks at 12:47.
- **Rashid:** reviews on 3 Dec (Thu weekly) and 4 Dec (monthly).

| Date | Reel (20:00) | Stories (10:00) | Ads / email | Owner of the step |
|---|---|---|---|---|
| Mon 30 Nov | Post the approved a19 Bronze reel (buffer item #1) | Pre-built Arabic set | Restore the story engine; extend both story tasks past 3 Dec (main chat) | مهرة, كفو, سلطان |
| Tue 1 Dec | National Day reel from real party photos in flag colours (no text cards) | Pre-built (5 stories) | Monthly plan + budget (Hamdan monthly / 1 Dec task). **New Year and January campaign due in the meeting today** | حمدان, ميثا |
| Wed 2 Dec · National Day | «عيد الاتحاد في بيتج» (concept from week idea #3, real photos) | **Rebuild** the 2 Dec set: real photos, no reply-ask, one keyword «اتحاد» | — | مهرة |
| Thu 3 Dec | K-Pop concept #1 | Pre-built (5 stories) | Hamdan weekly: spend-filled table; start the test: old Bow Theme creative as a new version inside the live ad set (task 18) | حمدان |
| Fri 4 Dec | Bubble house (week idea #5) | **First engine-built set:** «اختاري الثيم» with Bow, K-Pop, Princess and Hello Kitty photos | Rashid monthly review (meeting) | مهرة |
| Sat 5 Dec | Polo concept #2 | Real-photo set | Maitha: next week's plan + loop-close | ميثا |
| Sun 6 Dec | Garden transformation re-cut (new first frame) | | Ad: winter-at-home concept #3 ready as a new version, keyword «شتا» | كفو, حمدان |
| 7–13 Dec (break starts ≈ 7 Dec) | Daily: theme-of-the-week K-Pop and Bow, Bronze value, Tabby/Tamara answer, "do you do cakes? cake stands only" | Daily: winter-break dates still open (from Ops), emirate of the day (Al Ain, Sharjah, Ajman, Fujairah, RAK) | Ad live: «شتا»; email #25 (festive, 12 Dec) goes to the owner's meeting for approval with fresh copy | ميثا, كفو, مهرة, حمدان |
| 14–20 Dec | Christmas-tree and festive setups (prices from Ops/Marsha only), New Year at home | Countdown to the holidays; real December party photos as they happen | Hamdan: scale «شتا» +20% only if cost/booking ≤ 100 AED and Marsha confirms free slots | حمدان |
| 21–27 Dec | Late-booking push ("we can still do it this weekend": median lead time is 5 days) | Available-dates stories | Pause festive ads on 26 Dec | حمدان |
| 28–31 Dec | New Year party reel; year in review from real 2026 parties | "2026 with you" story set | 31 Dec: Ramadan/Garangao brief to ميثا (ready by 8 Jan) | ميثا |

**December KPIs:**

| KPI | Baseline | Target |
|---|---|---|
| Ad cost per chat | 15.5 last 7 days | ≤ 10 AED |
| Ad chats per day | 5.2 | ≥ 8 |
| Reels posted | 6 in 30 days | 31 |
| Story days on time | 0 of 3 | ≥ 28 of 31 |
| Story completion | 58% | ≥ 62% |
| Comments per reel | 0 | ≥ 3 |
| Attribution coverage | 8% | ≥ 50% by 15 Dec, ≥ 80% by 31 Dec |
| Bookings for 19 Dec – 3 Jan | 4 already booked | Set with Rashid; never lowered silently |

### 8.4 Daily calendar (agency routine)
- **10:00** مهرة posts and verifies the ids with `get_data`.
- **11:17** حمدان runs the decision table.
- **12:47** مايد writes the asset picks.
- **13:23** كفو builds the reel, سعيد reviews it independently, and it's scheduled.
- **20:00** Reel posts.
- **Next morning, before 10:00** مهرة reads yesterday's stories at about 22 h. كفو logs the reel at 24 h and 72 h.
- **Saturday** ميثا writes the plan and closes the loop on last week.
- **Thursday** حمدان runs the weekly review, which feeds Rashid's weekly review.

---

## 9. Improvement register (marketing; to be merged into the permanent register by Rashid)
| ID | Problem | Action | Owner | Deadline | Status | Verification |
|---|---|---|---|---|---|---|
| MK-01 | Stories stop after 3 Dec | Restore the engine into git (task 13); extend both story tasks; build 7 days ahead | مهرة + سلطان | 2 Dec | Open (needs main chat for the tasks) | `public/s/2026-12-04…10` exist; trigger next_run after 3 Dec |
| MK-02 | 2 Dec set breaks the lessons (text cards, reply-ask) | Rebuild with real photos + keyword | مهرة | 1 Dec 22:00 | Open | Contact sheet + سعيد PASS |
| MK-03 | Cost per chat +79% since 17 Nov | Task 18 test (old Bow creative as a new version in the live ad set) + incident rule | حمدان | 3 Dec | Rule in PR #198; test open | Windsor 3-day cost/chat per version |
| MK-04 | Attribution 8% | Per-ad pre-filled keyword message; `keywords.md` | حمدان + سلطان | 7 Dec | Method in PR #198 | Share of ad chats with keyword or ad id |
| MK-05 | Weekly table without spend | Fill from Windsor until task 68 is done | حمدان | 3 Dec | Rule in PR #198 | Next weekly table has numbers |
| MK-06 | Approved a19 Bronze reel never posted | Post as buffer #1 | كفو | 30 Nov 20:00 | Open | Media id |
| MK-07 | No reel buffer | Keep 3 reviewed reels in `reel_buffer.md` | كفو | 6 Dec | Rule in PR #198 | Buffer count ≥ 3 |
| MK-08 | Repetition | `raw/office/content/repetition.md` register; hook reuse rule | ميثا | 5 Dec | Rule in PR #198 | Register exists; week plan cites it |
| MK-09 | Demand-blind plans | Weekly inputs (questions, themes, packages, emirates) | ميثا | 5 Dec | Rule in PR #198; demand baseline in §1 | Plan shows the counts |
| MK-10 | Self-approval | Independent سعيد block | سعيد + all makers | now | Rule in PR #198 | Log shows a سعيد block per item |
| MK-11 | Story numbers read too early; posts unverified | Read at ~22 h; verify ids | مهرة | 1 Dec | Rule in PR #198; 29 Nov corrected in `story_lessons.md` | Lessons use full-day numbers |
| MK-12 | Footage lead: wrong path, no USED register | Skill section + `raw/library/themes/USED.md` | مايد | 1 Dec | Skill in PR #198; prompt path needs the main chat | USED.md exists |
| MK-13 | Voice file missing | Created `raw/team/eventana_voice.md` | ميثا | 30 Nov | **Done (this audit)** | File exists |
| MK-14 | Email campaigns stuck | Put #25 (festive) and a New Year email in the owner's meeting with fresh copy; clear stale drafts | ميثا + شمّا | 2 Dec | Needs owner approval | `email_campaigns` status |
| MK-15 | Occasion lead time | Calendar §8.1 used by all; Ramadan ready by 8 Jan | حمدان + ميثا | ongoing | Open | Each occasion in the meeting ≥ 30 days ahead |
| MK-16 | Outdated scheduled prompts (Hamdan daily section, budget rule, WhatsApp-to-owner lines, Majid path, story self-delete) | Main chat updates the prompts (agents can't edit triggers in this audit) | سلطان (main chat) | 2 Dec | Open (needs main chat) | `list_triggers` text |
| MK-17 | Paid garden reel never run | Add as a new ad version, keyword «حديقة» | حمدان | 6 Dec | Open | Ad id + 3-day numbers |
| MK-18 | Instagram comments/DMs unreadable | Connect the comments feed (Windsor instagram comments field / Meta permission) | سلطان | 10 Dec | Open | Comments listed daily |
| MK-19 | English-speaking half of the enquirers not served | 2 of 7 weekly pieces with English captions/subtitles | ميثا + كفو | 7 Dec | Rule in PR #198 | Count in the week plan |
| MK-20 | Task 70 status | Set to `in_progress` until a concept is approved and produced; present the 3 concepts (§6) | كفو (via شمّا's meeting) | 30 Nov meeting | Open | Task row |

## 10. Tests of the upgraded skills (read-only, real data)
- **Ads.** The new weekly checklist was run on 1–29 Nov data (Windsor) and found the incident in §3 that the 28 Nov review missed. Decision under the new table: incident; run the task 18 test; no budget raise (cost/booking can't be measured).
- **Content.** The new inputs produced §1 and the 3 concepts in §6. Each cites the counts behind it, and none repeats a hook, package or ask from the register.
- **Production (stories).** The new timing and verification rules were applied to 29 Nov. Result: 58% completion, not 61%, and 10 stories live, not 9. The 2 Dec stock check gives **FAIL** (8 text cards, a reply-ask, no keyword).
- **Production (reels).** The buffer check found a19 ready and approved. Measurement against the 30-day median (views 926, skip 67%, saves 5.5) ranks the mermaid repeat last.
- **Footage.** Picks for December's booked themes: K-Pop Demon (6 photos), Bow (8), Disney Princess (4), Hello Kitty (4), Unicorn (7). Gap: Polo has 5 photos for 7 bookings. Details are in `employees/majid.md`.
