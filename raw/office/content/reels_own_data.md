# Eventana own data: Instagram performance and booking demand

Prepared 2026-12-05. All work was read-only.

## Sources (cited by tag below)

- **[IG]**: Windsor.ai `instagram` connector, account 17841403036617481 (@eventana.uae), `date_preset=last_2yearsT`, cache age 114 s, no force_refresh. Raw pull is in `ig_media_raw.json` (145 media items, posted 2024-12-06 to 2026-11-28: 73 images, 53 carousels, 19 reels). Fields used: media_reach, media_views, media_reel_total_interactions, media_saved, media_shares, media_reel_avg_watch_time, media_reel_skip_rate, timestamp, media_caption. Per Meta, profile visits and follows are "not supported for reels" and come back empty, so they are not used.
- **[FF]**: ffprobe duration plus 3 extracted frames (10%, 50%, 90%) from each reel downloaded from its media_url.
- **[RCPT]**: `finance_receipts` via q.sh. "Last 12 months" means `date >= current_date - 12 months` (2025-12-05 onward). That gives 242 receipts and AED 961,921 total_fils/100. 11 of them are dated after today, so `date` looks like the party date, not the payment date.
- **[EV]**: `events` joined to `themes` via q.sh. The table only starts on 2026-07-02 (125 rows, 3 cancelled), so it covers 5 months and overlaps with [RCPT]. Do not add the two together.
- **[WA]**: `whatsapp_messages` via q.sh, `direction='in'`, `created_at >= now() - 90 days`. Line `'0777'` has inbound messages only from 2026-11-29 (1,432 messages, 121 numbers after filtering). Older inbound sits on `line IS NULL` (from 2026-09-07), so both are included. I left out 23 numbers that are internal staff, bot, driver or supplier chats (any message matching marsha|EV-20xx-|crew|prep jobs|supplier|LPO|claude) and media placeholders such as "[photo]". That leaves 10,758 messages from 659 numbers. Topics are keyword regex in Arabic and English, counted as **distinct numbers**.

---

## A. Instagram reels

### Ranking (18 reels; DW02HDeCHXa excluded under the owner rule)

The primary sort is reach. Int% means total interactions / reach. S+S% means (saves + shares) / reach. All metrics are from [IG], length is from [FF], and day/time is converted to Dubai (UTC+4) from [IG].

| # | Reel | Posted (Dubai) | Reach | Views | Int% | S+S% | Avg watch s | Skip | Length s | Footage | Theme | Hook type and first words |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | DWwXBmmCP5L | Sun 2026-04-05 19:51 | 6,875 | 9,235 | 5.5 | 3.2 | 8.5 | 49% | 15.9 | Real | Disney gender reveal | Story/POV (EN): "She trusted me with the vision…" |
| 2 | DZYZDEHojcA | Wed 2026-06-10 02:01 | 5,808 | 6,670 | 3.8 | 3.2 | 5.6 | 72% | 32.3 | Real | Stitch birthday, mascot | Call-out: "ندور على ام ضايعه…" (looking for a lost mum) |
| 3 | DQyWfzpk4wA | Sat 2025-11-08 11:18 | 5,584 | 13,928 | 0.6 | 0.1 | 6.9 | 55% | 4.2 | Graphic | Brand humour, fake "official apology" | Pattern-interrupt joke: "وجب التنبيه" |
| 4 | DVlY3GEE2IJ | Sat 2026-03-07 17:07 | 4,315 | 4,693 | 3.0 | 2.2 | 4.8 | 69% | n/a | Unknown (no media_url) | Ramadan setup | Trend + question: "الترتيب اللي صار ترند في رمضان 2026" |
| 5 | DU8SLG5E6Vc | Thu 2026-02-19 18:01 | 3,795 | 4,957 | 3.7 | 3.0 | 3.3 | 78% | 8.7 | Real | Ramadan night majlis | Call-out: "ندور على اي بنت او ام…" |
| 6 | DJUkQdjzItM | Tue 2025-05-06 22:01 | 3,314 | 4,809 | 5.3 | 4.5 | 6.3 | 63% | 13.3 | Real | Mermaid | Price-curiosity question: "لو قلت لكم هالحفلة كلفت أقل…" |
| 7 | DTF4cDtkxrp | Sun 2026-01-04 18:21 | 3,197 | 4,900 | 4.0 | 3.0 | 7.3 | 51% | 22.7 | Real | Fairy garden | Humour: "احتفلو معنا و اذا ماعندكم سلطان عندنا تابي" |
| 8 | DMPR6j6T5g4 | Fri 2025-07-18 10:19 | 2,959 | 3,361 | 0.8 | 0.5 | 4.3 | 58% | 10.3 | Real | KG graduation | Interactive game: "اختاروا رقم من 1 إلى 5" |
| 9 | DRHRetXk-rp | Sun 2025-11-16 14:16 | 2,884 | 2,933 | 1.8 | 1.3 | 4.1 | 68% | 15.7 | Real | Halloween | Creator story (EN): "Finally dropped the Halloween video…" |
| 10 | DNYwmczyrlW | Fri 2025-08-15 23:11 | 2,815 | 4,519 | 0.9 | 0.7 | 4.7 | 63% | 8.1 | AI-generated | Generic birthday | Direct CTA: "وانتو بعد احجزو ويانا" |
| 11 | DY72TKpIFzc | Fri 2026-05-29 23:58 | 2,591 | 3,315 | 4.9 | 3.6 | 6.3 | 64% | 27.1 | Real | Spa party | Warning: "تحذير للأمهات 🚨" |
| 12 | DK1_rdXzkPg | Fri 2025-06-13 18:05 | 1,982 | 2,729 | 1.3 | 0.5 | 4.5 | 66% | 10.2 | Real (staff promo) | AED 2,500 offer | Offer: "The rumors are TRUE!" |
| 13 | Df2rpPSjoLk | Tue 2026-11-17 23:28 | 1,191 | 1,517 | 2.1 | 1.4 | 6.5 | 64% | 53.0 | AI/graphic | Brand / clown | Identity: "قولي إنج تبين إيفنتانا" |
| 14 | DgQGN8tIW8w | Fri 2026-11-27 20:21 | 1,046 | 1,472 | 2.9 | 2.3 | 5.5 | 67% | 19.9 | Real | Mickey, park transformation | Transformation: "عطيتينا حديقة فاضية الساعة وحدة الظهر…" |
| 15 | Df5LEs-lCln | Wed 2026-11-18 22:41 | 975 | 1,344 | 4.7 | 3.8 | 7.5 | 59% | 30.2 | Hybrid | Bow, Golden package | Warning: "لا تحجزين حفلة بنتج قبل لا تشوفين هالفيديو" |
| 16 | Df5LKg5gHyy | Wed 2026-11-18 22:42 | 624 | 683 | 0.5 | 0.2 | 4.0 | 66% | 15.1 | Graphic (WhatsApp mock-up) | Mermaid | POV: "POV: باقي أسبوع على عيد ميلاد بنتج" |
| 17 | DgSo-tMqKxH | Sat 2026-11-28 20:04 | 577 | 664 | 0.9 | 0.2 | 4.4 | 68% | 26.1 | Hybrid (AI-looking opening) | Mermaid + price card | Question/warning: "تبين حفلة حورية لبنتج؟" |
| 18 | Df2ABecCdT2 | Tue 2026-11-17 17:07 | 511 | 570 | 1.2 | 0.4 | 4.5 | 69% | 33.2 | Graphic (pixel game) | Brand / packages | Gamified: "لعبة الحفلة: من «تعبت» لين «LEVEL UP!»" |

For context, the excluded DW02HDeCHXa had reach 373,646 and 71.7 s length [IG][FF].

**Top 10 vs bottom 10:** only 18 reels qualify, so the two groups overlap at ranks 9 and 10. The comparison below uses the non-overlapping **top 9 (ranks 1–9) vs bottom 9 (ranks 10–18)**.

| | Top 9 | Bottom 9 | Source |
|---|---|---|---|
| Median reach | 3,795 | 1,046 | [IG] |
| Median Int% | 3.7% | 1.3% | [IG] |
| Median avg watch | 5.6 s | 4.7 s | [IG] |
| Median skip rate | 63% | 66% | [IG] |
| Mean length | 15.4 s (8 known) | 24.8 s | [FF] |
| Real footage | 7 of 9 (1 graphic, 1 unknown) | 3 real, 2 hybrid, 4 graphic/AI | [FF] frames |
| Occasion theme (gender reveal, Ramadan x2, graduation, Halloween) | 5 of 9 | 0 of 9 | captions + frames |
| Caption opens with a call-out, curiosity question or joke | 7 of 9 | 2 of 9 (most open with warning/POV/sales lines) | [IG] caption |
| Caption contains package list, price or WhatsApp keyword CTA | 1 of 9 | 7 of 9 | [IG] caption |
| Posting day | Sun 3, Sat 2, Wed, Thu, Tue, Fri | Fri 4, Tue 2, Wed 2, Sat 1 | [IG] timestamp +4h |
| Posting hour (Dubai) | median 18:01; 6 of 9 between 10:00 and 19:59 | median 22:41; 7 of 9 at 20:00 or later | [IG] timestamp +4h |

What the reels show (interpretation):
- Top reels are short (about 9–16 s), show real setups, open on a conversational hook aimed at mums, and tie to an occasion. Sunday afternoon to early evening is the most frequent slot among them.
- Bottom reels are longer (25–53 s), more often graphic or AI, end on a hard sell (prices, package lists, "اكتبي «…» على الواتساب"), and were posted late on Friday or Tuesday evenings.
- Caveat: 6 of the bottom 9 were posted between 17 and 28 Nov 2026, so they have had only 1–3 weeks to collect reach, and they came out in a burst of 6 reels in 12 days. Recency and frequency are mixed in with the creative factors, so treat this as a direction, not proof.
- Saves and shares track real footage. The 5 reels with S+S ≥ 3% are all real or hybrid setups (DWwX, DZYZ, DU8S, DJUk, DTF4 at the top, plus DY72 and Df5LEs).
- Format baseline [IG]: median reach is 2,850 for reels (n=18), 1,890 for images (n=73) and 1,597 for carousels (n=53).

### Our real-footage reels (own content)

Full permalinks and media_url values are in `real_footage_urls.tsv` in this folder. media_url values are signed CDN links that expire.

| # | Reel | Permalink |
|---|---|---|
| 1 | DWwXBmmCP5L | https://www.instagram.com/reel/DWwXBmmCP5L/ |
| 2 | DZYZDEHojcA | https://www.instagram.com/reel/DZYZDEHojcA/ |
| 3 | DU8SLG5E6Vc | https://www.instagram.com/reel/DU8SLG5E6Vc/ |
| 4 | DJUkQdjzItM | https://www.instagram.com/reel/DJUkQdjzItM/ |
| 5 | DTF4cDtkxrp | https://www.instagram.com/reel/DTF4cDtkxrp/ |
| 6 | DMPR6j6T5g4 | https://www.instagram.com/reel/DMPR6j6T5g4/ |
| 7 | DRHRetXk-rp | https://www.instagram.com/reel/DRHRetXk-rp/ |
| 8 | DY72TKpIFzc | https://www.instagram.com/reel/DY72TKpIFzc/ |
| 9 | DK1_rdXzkPg | https://www.instagram.com/reel/DK1_rdXzkPg/ |
| 10 | DgQGN8tIW8w | https://www.instagram.com/reel/DgQGN8tIW8w/ |
| 11 | Df5LEs-lCln | https://www.instagram.com/reel/Df5LEs-lCln/ (hybrid) |
| 12 | DgSo-tMqKxH | https://www.instagram.com/reel/DgSo-tMqKxH/ (hybrid) |

**15 clips were asked for, but only 12 exist.** The account has no VIDEO-type posts, and the Windsor connector does not expose carousel child videos. DW02HDeCHXa is real footage but was left out because of the celebrity collab.

### Footage index (`../footage/`, from [FF])

| File | Length | Theme and shots |
|---|---|---|
| 01_DWwXBmmCP5L.mp4 | 15.9 s | Disney gender reveal: Lion King/Pooh cut-outs with greenery, couple opening a reveal box at night as pink balloons rise, "He or She" backdrop |
| 02_DZYZDEHojcA.mp4 | 32.3 s | Stitch birthday: Stitch mascot dancing on a villa lawn, cotton-candy cart, balloon arch |
| 03_DU8SLG5E6Vc.mp4 | 8.7 s | Ramadan night majlis: draped canopy, floor cushions, candles, top-down table shot |
| 04_DJUkQdjzItM.mp4 | 13.3 s | Mermaid: costumed mermaid on a pastel bouncy castle, hydrangea tables, balloon wall with mermaid tails |
| 05_DTF4cDtkxrp.mp4 | 22.7 s | Fairy garden: fairy cut-outs, cottage prop, pink/green balloons, joke text with AED 3,599 (480p) |
| 06_DMPR6j6T5g4.mp4 | 10.3 s | KG graduation: crayon/pencil balloon arch, girl with a sign on a white chair |
| 07_DRHRetXk-rp.mp4 | 15.7 s | Halloween: kids as ghosts/witches on a mint bouncy castle, slime station |
| 08_DY72TKpIFzc.mp4 | 27.1 s | Spa party: welcome sign, pink table with mirrors, headbands and masks, neon sign |
| 09_DK1_rdXzkPg.mp4 | 10.2 s | Staff in front of a balloon backdrop revealing the "2500 AED" offer on a phone (360p) |
| 10_DgQGN8tIW8w.mp4 | 19.9 s | Mickey in a park: empty lawn to finished party, white bouncy castle with kids |
| 11_Df5LEs-lCln.mp4 | 30.2 s | Bow (hybrid): pink bow tables, bouncy castle, entrance stand, clown with child, plus graphic package cards |
| 12_DgSo-tMqKxH.mp4 | 26.1 s | Mermaid (hybrid): AI-looking opening, then real pastel mermaid backdrop and gift shelf, ending on a price card |

---

## B. Demand from our own database

### Packages, last 12 months [RCPT]

Counts are distinct receipts containing the line item. Name variants are merged.

| Package | Receipts | Avg line price AED |
|---|---|---|
| Bronze Birthday (46 + 3 "Bronze Birthday") | 49 | ~3,600 |
| Silver Birthday (32 + 2) | 34 | ~4,800 |
| Golden Birthday (26 + 4) | 30 | 5,999 |
| Summer Splash | 20 | 2,065 |
| Summer Birthday | 16 | 4,187 |
| Eventana Exclusive | 14 | 3,500 |
| 2900 AED Offer (+1 "2999 Offer") | 7 | ~2,900 |
| Spa Party / Spa Birthday | 4 | 5,999 |

Cross-check from [EV] package_id (non-cancelled, Jul–Dec 2026): bronze 15, golden 15, silver 7, summer 4, spa 1, and 80 with no package set.

### Add-ons, last 12 months [RCPT]

| Add-on | Receipts |
|---|---|
| New theme charge (18 "New Theme Charge" + 6 "New Theme") | 24 |
| Main Stand Service | 14 |
| Medium Main Backdrop | 12 |
| Glam Dolls Show | 11 |
| Ice cream station/kiosk | 9 |
| Welcoming Stand | 9 |
| Chocolate fountain (station + standalone) | 8 |
| Popcorn (live + station) | 6 |
| Cotton candy (station + live) | 6 |
| Corn Station | 6 |
| Mascot / mascot character | 6 |
| Face painting (2 item names) | 6 |
| Give Aways | 5 (9 units) |
| Digital Theme | 4 |

### Themes [RCPT] and [EV]

- [RCPT], last 12 months: the theme field is filled on only 76 of 242 receipts. Bow 8 (incl. 1 "without bow"), Mermaid 8 (incl. "New Mermaid"), Polo 7 (incl. "Blue and White"), Disney Princess 5, K-Pop Demon 4, Fairy 4 (incl. Fairy Garden). Toy Story, Jungle, Circus, Snow White, VTC, Hello Kitty, Carnival, Unicorn and Custom have 2 each.
- [EV], non-cancelled, Jul–Dec 2026 (n=122): Polo 7, Mermaid 7, Bow 7, Disney Princess 4, K-Pop Demon 4, Fairy 3. 17 used a custom theme and 53 had no theme. The two sources largely overlap.
- **Consistent top 3: Bow, Mermaid, Polo, then Disney Princess and K-Pop Demon.** Custom theme work is also big: 24 "new theme" add-on charges [RCPT] and 17 custom events [EV].

### Child age [RCPT]

- Uses `age` where the value is a whole number from 1 to 14, so adult values (22, 45) and text are dropped. n=26, all within the last 12 months.
- **Mean 4.6, median 3.** Most common is age 1 (7), then 2 (5) and 3 (3).
- Sample is small: only 26 of 653 receipts have a usable age. [EV].children_count averages 1.0, which looks like a default value, so it is not used.

### Busiest months

- Last 12 months, receipts by `date` [RCPT]: **Nov 2026 has 27 receipts / AED 126,610**, Aug 26, Oct 25, Jan 2026 23 / AED 103,454, Apr 23 / AED 100,543 and Jul 22. Quietest was **Mar 2026 with 9**, which falls in Ramadan. Dec 2025 (from the 5th) and Dec 2026 (18 so far, including future-dated) are partial months.
- All years, 2023 to today [RCPT, n≈642]: Apr 68, Jan 67, Nov 61, Feb 58, Aug 57. Lowest are May 40 and Jun 41.
- [EV] by event_date: Nov 26, Oct 24, Aug 21, Jul 20, Dec 18 (to date), Sep 13.
- Day of week, last 12 months [RCPT]: Sat 92, Fri 71, Sun 31, and 9–16 on each weekday.
- Emirate [EV]: Dubai 42, Abu Dhabi 22, Sharjah 18, Al Ain 11, Ajman 10, Fujairah 10, RAK 9.

### Top 20 recurring customer questions and objections, last 90 days [WA]

Counted as distinct customer numbers out of 659, keyword-matched, so the figures are approximate. 313 numbers also sent greeting-only openers, which are not counted. No names or numbers are reproduced.

| # | Question / objection (paraphrased) | Numbers |
|---|---|---|
| 1 | How much is it / what's the final price? | 224 |
| 2 | Do you have this specific theme (named or from a photo)? | 194 |
| 3 | Do you cover my emirate/area (Al Ain, Abu Dhabi, RAK, Sharjah…)? | 164 (broad match; 22 asked it explicitly) |
| 4 | It's for N kids, is that OK / how many children does it cover? | 136 |
| 5 | Send me your packages / which packages do you have? | 134 |
| 6 | I want a specific date (mostly weekends) | 132 |
| 7 | Can I change colours, the name or design details? | 132 |
| 8 | How do I book / confirm the booking? | 121 |
| 9 | Send photos or videos of previous setups for this theme | 114 |
| 10 | When will the team arrive and set up / how long does it run? | 112 (43 arrival time, 22 duration/extra hours) |
| 11 | Are you available on this date? | 108 |
| 12 | Add-on questions: bouncy castle, popcorn/cotton candy/ice cream, face painting/hair, clowns/mascots | 104 (food carts 63, face/hair 47, bouncy 41, entertainers 33) |
| 13 | What exactly is included? (incl. ad template "How much is the party and does it include everything?" from 18 numbers) | 95 |
| 14 | Discount, offer or promo code? | 77 |
| 15 | Payment method: link, bank transfer, card | 77 |
| 16 | Can I remove or swap items (no popcorn, no tables, slide instead of castle, no theme)? | 65 |
| 17 | Cake / cake stand questions | 53 |
| 18 | Food stations (burger, hot dog, menu) | 41 |
| 19 | Other occasions: gender reveal, graduation, Ramadan, National Day | 40 |
| 20 | Price objections: too expensive, delivery fee too high, "others deliver free", any cheaper package? | 24 expensive/budget + 23 delivery-fee questions |

Also seen: Tabby/Tamara instalments (32 numbers), pay 50% now and the rest later (28), cancel/reschedule/refund (28), invoice/receipt (20).

---

### Files

- `own_data.md`: this file
- `ig_media_raw.json`: raw Windsor.ai pull
- `real_footage_urls.tsv`: permalink and media_url for the 12 real-footage reels
- `../footage/`: 12 clips, `INDEX.txt` and `frames/`
