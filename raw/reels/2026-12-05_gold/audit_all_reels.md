# Eventana Reels: Independent Audit (5 Dec 2026)

Reviewer: independent, read-only. Nothing was posted or sent.
Sources: `origin/stories-media` (public/reels, raw/garden, raw/uranus, raw/eventana_ai, raw/RULES.md, raw/office/updates/*, story_lessons.md, ads/baseline.md, audit/2026-11-30/*, team/owner_messages.txt), the five skills in `/home/user/ev-work/.claude/skills/`, and the rejected reel's HyperFrames project (`scratchpad/reel/ev-reel/`).
Method: every reel copied to `reelsys/audit/reels/`. Frames pulled every 1.5 s (every 2 s for the 53 s reels) into timestamped contact sheets (`reelsys/audit/sheets/*.jpg`), with full-size frames where detail mattered (`reelsys/audit/fr/`). Audio checked with `volumedetect`, `ebur128` (integrated LUFS, LRA, true peak), a per-second momentary loudness trace, FFT band shares and spectrograms (`fr/spec_all.png`, `fr/d05_spec.png`). Performance numbers come from the team's own logs and were not re-pulled from Instagram.

**Verdict in one line:** the system turns out polished-looking slides fast, but nobody independently checks them, the "real footage" behind them is mostly AI, music is reused or synthetic, and lessons go into the log without changing the next reel. The 5 Dec reel is that system working as designed. It was not a one-off mistake.

---

## 0. Headline findings

1. **Most of the "real footage" is AI.** `raw/eventana_ai/*.mp4` holds 14 five-second Kling clips (1076×1924, 24 fps, the Kling signature). They include the mermaid door girl (03/04/13/14), the "surprised girl" (29), the clown giving a bag and face-painting (44/45/46/49), and the bubble house and castle kids (47/48). The same clips appear in the mermaid reel (m21, 0–7 s), the bow reel (g20, 18–21 s) and the Uranus ad. The garden reel's kids are Kling too (`raw/garden/bubble_kids.mp4`, `castle_kids.mp4`). Yet the logs call these "real footage" (`updates/2026-11-28.md:61`: «the real Mermaid door reel (26 s, real footage + voice)»), the 20 Nov lessons say «Real footage plus voice was best: the bow reel» (`owner_messages.txt:146`), and even the 30 Nov audit grades Kafu "Good: real footage" (`audit/2026-11-30/employees/kafu.md:28`). **The team's main creative lesson rests on mislabeled data.**
2. **"Saeed PASS" is never independent.** Every PASS in the logs was written by the maker (`updates/2026-11-28.md:54, 62`; `audit/2026-11-30/employees/saeed.md:23`). The reviewer still has no run of his own. Saeed checks *idea tables*, not rendered videos (`content/week-2026-12-06.md` «فحص سعيد 7 من 7»). There is no QA record for the 5 Dec reel at all.
3. **The 5 Dec reel went from scaffold to commit in 6 minutes.** `meta.json` createdAt 16:20:07Z, `index.html` 16:21, `out.mp4` 16:23, commit `7d7a78f5` 16:26:22. There was no log entry, no reviewer and no owner view. The rule against it was committed 10 minutes later (`6a6d740a` 16:36).
4. **The rejected reel's music was the garden reel's Lyria track, reused, with a known defect.** `assets/music.mp3` md5 `a4010bb3…` equals `raw/garden/music.mp3`. That track was logged as «Lyria, 31s; silence 3.05–4.48s» (`owner_messages.txt:598`). In d05 it opens with ~3.5 s of birdsong (frequency-sweep chirps at 2–8 kHz in the spectrogram), drops to dead silence at ~3.5–4.0 s (momentary loudness −46 LUFS at 4 s) and then ends loud (−13 LUFS at 12–14 s). LRA is 12.7 LU against 1–4 LU on every other reel.
5. **RULES.md contradicts itself, and the wrong line wins.** Line 85 (30 Nov): «INSTAGRAM POSTING NEEDS NO DAILY APPROVAL». Line 145 (5 Dec): «NEVER publish a reel without showing it to Sheem first». Line 145 sits *below* the header «CURRENT STATE … it overrides older lines below», and line 85 is not marked superseded. An agent that follows the file literally will keep posting without approval.

---

## 1. Per-reel review

Rubric: idea 15 · hook 15 · copy 10 · retention 15 · visual direction 15 · motion/edit 15 · sound 5 · caption/CTA 10 = 100.
Performance is from the team logs (`updates/2026-11-27.md:7-12`, `content/week-2026-12-06.md`, `ads/baseline.md`). The 30-day medians are skip 67%, saves 5.5, views 926 (`eventana-production` SKILL).

### 1.1 eventana_d05_surprise.mp4: rejected 5 Dec («تعبان وعديم محتوى»)
15.0 s · 1080×1920/30 · −18.6 LUFS, LRA 12.7 LU, TP −1.7 dBFS · HyperFrames HTML→video, 4 flat-colour slides.

| t | Scene |
|---|---|
| 0.0–0.5 | Pale-blue card with text only: «كيف تحتفلين بعيد ميلاد طفلج؟». No image on frame 0 (`fr/d05_pair.jpg`). Audio: birdsong. |
| 0.5–3.6 | A small tilted photo card pops in (a July WhatsApp still of a unicorn setup, ~35% of the frame) and slowly zooms. |
| 3.6–4.0 | Whip-pan. Music drops to near-silence (garden track gap). |
| 4.0–8.4 | Green card. A ribbon box reads «أكيد جايتنا أيام حلوة / بس الظاهر إنها مستحية شوي» over a circle crop of a teddy-bear foil balloon from a jungle setup. |
| 8.4–11.8 | Pink/lilac card: «النفسية تحتاج سبرايز» with a stretch-in type gag. Circle crop of an *empty* bubble house and spa tables (no kids). |
| 11.8–15.0 | Magenta end card: logo, «حفلة كاملة توصل لين بيتج», «اكتبي «حفلة» على الواتساب», number, site. Music finally kicks in loud. |

**Score: 29/100.** Idea 3 · hook 4 · copy 2 · retention 5 · visual 5 · motion 6 · sound 0 · caption/CTA 4.
- **Copy is lifted word-for-word from the «لولا» post** (`scratchpad/ref_lola/2.jpg`, `3.jpg`). In the reference, the "shy sweet days" line is a joke about a *turtle carrying a cake* and «سبرايز» sits on a cat holding a cake. Once those drawings are gone, the lines refer to nothing: a teddy balloon is not "shy". This is the «عديم محتوى» the owner named. It also repeats a third party's copy under our brand.
- **Nothing to buy.** No package, no price, no "what's included", no real party in motion. The 6–12 Dec plan written the same morning says «اسم الباقة وسعرها الحقيقي في كل ريل». The planned Saturday reel was «اختاري الثيم» with 4 real themes (`content/week-2026-11-29.md`, row 7). Neither was followed.
- **The hook breaks two written rules:** «أول ثانية تصوير حقيقي، بدون كلام على الشاشة قبل الصورة» (week plan) and «No code-made graphics; she rejected them» (`owner_messages.txt:55`).
- **Mismatched assets.** It uses three themes (unicorn, jungle, bow/spa) with no link to the copy. p1 (`unicorn 12.31.08 AM`) was already marked "picked" on 30 Nov in `USED.md`, and none of the d05 photos were logged there.
- **Sound:** birdsong, a silence hole and a loud tail. Owner: «No birdsong / nature music».
- **What works:** type is safe-zone compliant, the CTA card is clean, and the keyword, number and site are present.

### 1.2 eventana_g20_fyonka.mp4: bow / Golden package. The best of the set.
30.1 s · mono audio, −15.4 LUFS. Logged at 1,337 views, 23 saves, 14 shares, skip 58.9%. As an ad: 13.6 AED/chat.

| t | Scene |
|---|---|
| 0–4 | Real bow setup, slow push. «لا تحجزين حفلة بنتج / قبل لا تشوفين هالفيديو 👀». |
| 4.5–7 | Dark plum card «الباقة الذهبية بثيم الفيونكة» with a 10-box checklist UI. |
| 7.5–21 | Item-by-item with a "REC" frame and a numbered tag: main balloon stand, bubble house, cotton candy (40 kids), welcome stand with name, tables (20 kids), entertainers, face paint, giveaways. 18–21 s are Kling clips 44/49. |
| 22.5–25 | Polaroid grid of all items, «لو حجزتيهم كل واحد بروحه +8,000 AED» struck through, then «5,999 AED · ~150 درهم للطفل». |
| 25.5–28 | Phone mock-up: the user types «فيونكة». |
| 28.5–30 | Logo on plum. |

**Score: 71/100.** Idea 12 · hook 10 · copy 8 · retention 10 · visual 11 · motion 9 · sound 3 · caption 8.
- Strong value stack, an anchor price and a keyword. This is the only reel that gives a mum a reason to save it.
- Weaknesses:
  - Frame 0 is a static wide with text and no movement or person, so 59% still skip.
  - The 22.5 s polaroid grid conflicts with «Package displays: not text lists and not photo grids» (`owner_messages.txt:56`).
  - 18–21 s are AI clips presented as the party.
  - Price is in the video, against the «price in caption» rule in the production skill. The data says it works, so the rule should be fixed instead.
  - The music bed is generic, and the mono mix is flat.

### 1.3 eventana_n27_garden.mp4: Mickey garden, hook B (posted 27 Nov)
19.8 s · −12.3 LUFS · **true peak +0.7 dBFS (clips)** · identical md5 to `raw/garden/eventana_garden_reel_v3_hookB.mp4`. Logged at 1,426 views, 18 saves, 0 shares at first read.

| t | Scene |
|---|---|
| 0–1 | Finished Mickey "Saif turns one" setup in golden light. «هذي كانت حديقة فاضية / الساعة وحدة الظهر». The audio is silent for the first second (−30 dB). |
| 1.5–3.5 | Same shot with time pills «الظهر 2:00», then «العصر 3:40», over «…وخلال ساعات». |
| 4–5 | The frame dims almost to black: a dead beat. |
| 6–11 | Back to the setup, then white bounce castle with three kids (Kling). |
| 12 | Close-up of the Saif welcome sign: «كل تفصيلة مسوية بحب». |
| 13.5–17 | Bubble house with two kids (Kling): «وهذي اللحظة اللي تسوى كل شي». |
| 18–19.8 | Logo, «حفلة طفلج… علينا», «احجزي الحين واتساب 056 450 0777». |

**Score: 62/100.** Idea 11 · hook 9 · copy 6 · retention 9 · visual 11 · motion 9 · sound 2 · caption 5.
- **The "empty garden" is never shown.** The before/after claim has no "before", so the transformation is only asserted.
- The dim at 4–5 s kills momentum.
- Kids are AI composites. The grade is consistent and nice.
- Audio: the same birdsong-intro Lyria track, 1 s of silence at the start and an intersample clip at the end.
- The caption ask «أي ثيم تختارين؟» has 0 comments on every reel (content skill §1). There is no ad keyword.

### 1.4 eventana_m21_horia.mp4: mermaid door (posted 28 Nov)
26.0 s · −14.7 LUFS · VO + music. Logged at 540–654 views, 0 saves, 0 shares, skip 68.4–69%. As an ad: 12.7 AED/chat.

| t | Scene |
|---|---|
| 0–4.5 | A girl in a mermaid dress at a closed white door, which opens onto a mermaid setup (Kling clips 03/13/14). Stacked typewriter questions «تبين حفلة حورية؟ / تبينها مثل الحلم؟ / تبين بنتج ما تنساها؟». An empty pink bar is visible mid-type at 3.0 s. |
| 6 | Close-up of the girl's surprised face, hands on cheeks (Kling 29): «تخيلي عيونها 🥹». |
| 7.5–9 | Setup details: «حفلة احلامها صارت حقيقية», «بكل تفاصيلها». |
| 10.5–15 | Big centred words: «نطاطية» (mermaid lying on the bouncer), «ثيم كامل», «طاولات وكراسي», «توزيعات هدايا». |
| 16.5–19.5 | Mermaid performer at the gift shelf: «وانتي؟», then «عيشي فرحتها معاها والباقي علينا 🤍». |
| 21–26 | Blurred background with a white price-table card: Bronze 3,599 / Silver 4,799 / Golden 5,999, then «اكتبي «حورية» على الواتساب». |

**Score: 58/100.** Idea 9 · hook 8 · copy 7 · retention 6 · visual 10 · motion 8 · sound 4 · caption 6.
- It ignored the previous day's written lesson («open on the finished party») by opening on a door.
- It repeated the bow hook formula in the caption (`audit/…/kafu.md:44`).
- A child's face is the emotional peak, and it is AI, so the "real" claim is false. The consent rule for a real child would block it anyway.
- The ending price table is a text list (owner: no text lists).
- The mermaid performer and child both read as AI stock, not Eventana's crew.

### 1.5 eventana_a17.mp4: «قولي إنج تبين إيفنتانا» clown brand film (posted 17 Nov)
52.9 s · −14.3 LUFS · VO + music. Logged at 1,444–1,468 views, 9 saves, 8 shares, skip 64%, average watch 13%.

| t | Scene |
|---|---|
| 0–8 | AI studio clown with a purple bob and pink tutu holding signs: «تبين حفلة غير؟», «تبين ثيم محد سواه قبلج؟», then a snow globe with «تبين طفلج يتذكرها طول عمره؟», then a hand holding «قولي إنج تبين إيفنتانا». |
| 10–14 | «إحنا» + logo, «نحول فكرتج», a sketch card. |
| 16–19.6 | Grid paper: «ونوصلج للحفلة اللي تحلمين فيها». **A mouse cursor is baked into frames 18.4–19.6 s** (`fr/a17x.jpg`). |
| 20–27 | Clown reading a newspaper, binoculars with real kids' faces in the lenses, a book: «نعرف طفلج… شو يحب… وبعدها نبني حفلة متكاملة». |
| 28–35 | Polaroid piles of real setups (incl. a Disney Stitch figure) plus an app screenshot: «بالونات، مهرج، ألعاب، توزيعات». |
| 36–45 | Gift box, gilt frame, mirror: «وتتحفر في ذاكرتها», a «شكراً ماما» card, a real mum hugging two kids. |
| 46–52.9 | Kashida-stretched end text «إذا تبين حفلة تليق بطفلج، احجزي الحين، وقولي إنج تبين إيفنتانا». **No number, keyword or site.** |

**Score: 49/100.** Idea 8 · hook 8 · copy 5 · retention 5 · visual 9 · motion 7 · sound 3 · caption 4.
- It is an agency-style manifesto with no product until 28 s, and 53 s is far too long for cold traffic.
- The cursor artifact is a basic QC escape.
- Kashida stretching («تبيـــن») looks dated and hurts readability.
- The clown is the face of the brand while the rules ban the clown talking and treat her as a minor add-on.

### 1.6 eventana_a17_paid.mp4: paid copy of a17
52.9 s. It differs from a17 in only 75 frames (SSIM < 0.97 from frame 705 ≈ 23.5 s, where one polaroid in the binocular/collage beat changes). Logged as an ad («Clown reel full»): 14.5 AED spent → 0 chats, then 15.6 AED/chat.
**Score: 47/100.** The same breakdown as a17, minus 2 because it shipped as a paid ad with no keyword or number on screen. A 53 s ad on cold traffic is a format error. The 3.5 s "trim" that would make it ad-ready was never done.

### 1.7 eventana_a17_short_paid.mp4: 25 s cut
24.7 s · −14.3 LUFS. Logged as an ad («Clown reel short 25s»): 9.8–10.7 AED/chat, the **cheapest per chat**, but it gets little spend.

| t | Scene |
|---|---|
| 0–9 | The same clown signs and snow globe as a17, then «قولي إنج تبين إيفنتانا». |
| 10.5–13.5 | Polaroid piles with labels «تيم», **«كيك»**, «مهرج، ألعاب، وتوزيعات». |
| 15 | **An almost blank pink frame with a stray «و» glyph.** |
| 16.5 | Real mum with kids: «وتبان في كل صورة». |
| 18–24.7 | Text-only end card. No number, keyword or site. |

**Score: 47/100.** Idea 8 · hook 8 · copy 4 · retention 8 · visual 8 · motion 5 · sound 3 · caption 3.
- «كيك» breaks a standing rule («no cakes, cake stands only»).
- The blank frame at 15 s is a cut error.
- It is the best ad per chat **despite** these errors. Hamdan's data says to iterate on it, and nobody has.

### 1.8 eventana_a18_game.mp4: «LEVEL UP» pixel game (posted 17 Nov)
33.1 s · −14.0 LUFS · chiptune (square-wave harmonic stacks, 66% of energy below 200 Hz). Logged at 515–566 views, skip 67–69%, 2 saves. The owner's own lessons call it the worst.

| t | Scene |
|---|---|
| 0–3 | Pixel mum in a messy living room, error toasts «البالونات طارت!», «الكيك ما وصل!», «تحميل الحفلة… 3%», dialogue box «تعبت وانا ارتب…». |
| 4.5–9 | «لاعب جديد انضم: إيفنتانا!» (pixel clown), then a chat-screen mini-scene. |
| 10.5–18 | "Mission" checklist filling to 7/7, then an inventory grid of party items. |
| 19.5–24 | Town map route, «LEVEL UP!» with the family celebrating. |
| 25.5–27 | Real setup photo in a polaroid, «وهذي مب لعبة… هذي حفلات حقيقية». |
| 28.5–33 | Pixelated transition, then end card: keyword «حفلة», number, site, «PRESS START». |

**Score: 48/100.** Idea 7 · hook 6 · copy 6 · retention 5 · visual 7 · motion 8 · sound 3 · caption 6.
- The concept is coherent and well executed, but the product is invisible for 25 s and it is read-heavy.
- «الكيك ما وصل» again implies cakes.
- The real photos appear for 2 s.

### 1.9 eventana_a19_value.mp4: Bronze 3,599 value list. Approved «اوك» on 17 Nov; never posted.
18.5 s · −17.0 LUFS · the music has **0.1% of its energy above 2 kHz**: a muffled sine-like pad with no percussion, close to inaudible on a phone speaker. The first second is silent (−33.7 dB).

| t | Scene |
|---|---|
| 0–1.5 | Dimmed real photo of two girls at a table: «عيد ميلاد طفلج بعد أسبوع… 😰», then a pink sticker «تعبتي؟ 😮‍💨». |
| 3 | «كل شي بـ 3,599 من مكان واحد 👇», with the label **«خلفيتين بالونات»** (banned word «خلفية»). |
| 4.5–12 | Ten-item counter «✓ N من ١٠», one polaroid per item: tables and chairs (20 kids), main stand, 2 entertainers, popcorn (40), instant photos (10), music speaker. |
| 13.5 | «كل هذا… في حجز واحد ✨». |
| 15–18.5 | Magenta end card: «الباقة البرونزية 3,599 درهم · لين 40 طفل · 4 ساعات», keyword «حفلة», site. |

**Score: 54/100.** Idea 11 · hook 6 · copy 6 · retention 9 · visual 7 · motion 7 · sound 1 · caption 7.
- It answers the #1 customer question (price, 254 people) with the most-booked package. That is the right brief.
- Execution weaknesses: a dim, slow open; polaroids at ~40% of frame width; and a banned word.
- Leaving an owner-approved reel unposted for 18 days while posting nothing on 8 days is a planning failure (`audit/…/kafu.md:43`).

### 1.10 eventana_b19_chat.mp4: «POV باقي أسبوع» WhatsApp chat (posted 18 Nov)
15.0 s · −17.5 LUFS · music 96% in 200–2,000 Hz, nothing above 2 kHz. The first second is silent. Logged at 608–679 views, skip 67%, 0–1 saves.

| t | Scene |
|---|---|
| 0–1.5 | A mock WhatsApp header "Eventana Events ✅" and a pinned «POV: باقي أسبوع على عيد ميلاد بنتج 😭». The chat area is **empty** at frame 0, then the first bubble rises. |
| 3–7.5 | Mum: «عيد ميلاد بنتي بعد أسبوع وما سويت شي». Eventana: «ولا يهمج! شو الثيم؟». Mum: «حورية البحر!». An image collage of AI mermaid setups. |
| 9–10.5 | «من حفلاتنا 😍 نجهز كل شي…», «احجزوا لي!!», «تم ✅ حفلتها جاهزة». |
| 12–15 | Pink card: «حفلتها جاهزة… بس كلمينا 💬», keyword, site. |

**Score: 45/100.** Idea 8 · hook 4 · copy 7 · retention 6 · visual 6 · motion 6 · sound 1 · caption 7.
- The frame-0 empty chat is a textbook skip.
- Chat-POV is the most saturated reel format of 2025–26.
- The images inside the chat are AI, which defeats the "real parties" promise.

### Score table

| Reel | Score | Posted | Logged result |
|---|---|---|---|
| g20_fyonka | **71** | 18 Nov | best: 23 saves, 14 shares, skip 58.9% |
| n27_garden | 62 | 27 Nov | 1,426 views, 18 saves |
| m21_horia | 58 | 28 Nov | worst organic: 0 saves, skip 68.4% |
| a19_value | 54 | never (approved) | — |
| a17 | 49 | 17 Nov | most views, 13% watch |
| a18_game | 48 | 17 Nov | 2 saves, skip 69% |
| a17_paid | 47 | ad | ~0–1 chat |
| a17_short_paid | 47 | ad | cheapest chat 9.8 AED |
| b19_chat | 45 | 18 Nov | 0–1 save |
| d05_surprise | **29** | rejected 5 Dec | — |

**Average 51/100.** An agency would ship g20 after fixes, rework n27 and m21, and kill the rest. The scores follow the logged saves loosely: the only reels above 60 are the ones that show the product.

---

## 2. Twenty-five real problems

### Content

1. **Copied lines with no meaning.** d05 copies the «لولا» captions verbatim. Their punchline depended on illustrations of a turtle and a cat carrying cake. Evidence: d05 4.0–11.8 s vs `scratchpad/ref_lola/2.jpg`, `3.jpg`. RULES.md:145.
2. **No product in the rejected reel.** d05 shows no package, price, inclusions or real party in motion, against the same-day plan rule «اسم الباقة وسعرها الحقيقي في كل ريل» (`content/week-2026-12-06.md`, «القاعدة للأسبوع»).
3. **The planned reel was dropped silently.** Sat 5 Dec was planned as «اختاري الثيم» (`content/week-2026-11-29.md`, row 7). d05 replaced it with no log line. `updates/2026-12-05.md` has no kafu entry.
4. **The "real footage" lesson is built on AI clips.** `raw/eventana_ai/44–49.mp4` appear in g20 (18–21 s), and 03/13/14/29 make up m21's 0–7 s. The log at `updates/2026-11-28.md:61` says «real footage».
5. **Banned words and items keep escaping.** a19 at 3 s shows «خلفيتين بالونات». a17_short_paid at 12 s shows «كيك». a18 at 1.5 s shows «الكيك ما وصل». All are against the reviewer checklist «No «خلفية»… no cakes».
6. **Hook formula repeated after a written lesson.** «لا تحجزين…» was reused on the mermaid reel (0 saves, skip 68.4%), and the reel opened on a door the day after the lesson «open on the finished party» (`updates/2026-11-27.md:12`, `audit/…/kafu.md:44-45`).
7. **A dead engagement ask is still in use.** «أي ثيم تختارين؟» has 0 comments on every reel (content SKILL §1) and is still in the n27 caption (`updates/2026-11-27.md:13`).
8. **Long brand films sent to cold traffic.** a17/a17_paid run 52.9 s with 13% average watch. The paid full version got 0 chats on 14.5 AED (`ads/baseline.md`).

### Direction and edit

9. **Frame 0 is text or empty on 7 of 10 reels.** d05 0.0 s is text-only (`fr/d05_pair.jpg`). b19 0 s is an empty chat. a19 0 s is a dimmed photo. Skip is 59–69% on every logged reel.
10. **A mouse cursor is baked into a published reel.** a17 18.4–19.6 s (`fr/a17x.jpg`).
11. **Blank or broken frames.** a17_short_paid at 15 s is a blank pink frame with a stray «و». m21 shows empty typewriter bars at 3.0 s and 16.5 s. n27 dims almost to black at 4–5 s.
12. **Photo grids and text lists the owner rejected.** g20 at 22.5 s is a polaroid grid. m21 at 21–26 s is a price table. a17 at 28–34 s is a polaroid pile. Owner: «not text lists and not photo grids» (`owner_messages.txt:56`).
13. **Real setups shown as small cards.** d05 photos fill about 35% of the frame. a19 polaroids are about 40% wide. This breaks the production skill rule «main product centred, fully visible, close».
14. **Transformation claimed but never shown.** n27 says «هذي كانت حديقة فاضية» over the finished set at 0 s. No empty-garden shot exists anywhere in the reel.
15. **AI child faces at the emotional peak.** m21 at 6 s is Kling clip 29. AI kids also appear in n27 at 7.5–17 s. They are presented to mums as real Eventana parties: a trust risk and possibly misleading advertising.

### Sound

16. **Birdsong plus a silence hole on the rejected reel.** d05 0–3.5 s is chirps at 2–8 kHz, then near-silence at ~3.5–4.0 s (−46 LUFS momentary at 4 s). LRA is 12.7 LU (`fr/d05_spec.png`). The source track's gap was already documented («silence 3.05–4.48s», `owner_messages.txt:598`).
17. **Music reused across reels.** d05 `assets/music.mp3` and `raw/garden/music.mp3` share md5 `a4010bb3…`. There is no music register and no licence record.
18. **Synthetic beds that vanish on phone speakers.** a19 has 0.1% and b19 0.0% of energy above 2 kHz. Their first second is silent (−33.7 dB).
19. **Loudness is not mastered.** Integrated loudness ranges from −12.3 (n27) to −18.6 LUFS (d05). n27's true peak is +0.7 dBFS, so it clips. There is no −14 LUFS / −1 dBTP target anywhere in the skills.

### Production pipeline

20. **The reviewer does not exist as a process.** Every «Saeed PASS» was written by the maker (`audit/2026-11-30/employees/saeed.md:23`). The team charter tells agents to «do that step yourself under their skill and credit it to them» (`eventana-team` SKILL lines 72-73), which institutionalises self-grading.
21. **Shipped in 6 minutes with no gate.** HyperFrames project created 16:20:07Z, rendered 16:23, committed 16:26 (`7d7a78f5`). There is no QA file: `raw/office/qa/` does not exist on the branch.
22. **Contradictory approval rules.** RULES.md:85 (no approval needed) vs RULES.md:145 (owner approval required). Line 145 sits below a header that says the upper section overrides it.
23. **Promised control files were never created.** The skills reference `raw/office/content/reel_buffer.md`, `raw/office/content/repetition.md` and `raw/office/qa/<date>.md`. None exist on `stories-media`. `raw/footage/2026-11-29/` holds only `.keep`.
24. **Reels are not daily, and approved work is wasted.** There were 6 reels in 30 days, none on 19–26 Nov, 29 Nov or 1–4 Dec (`updates/2026-12-02.md` kafu 13:30: «today's reel not built or posted»). a19 has been approved since 17 Nov and is still unposted.
25. **The render pipeline is not reproducible.** `raw/garden/render3.py` hard-codes `/home/user/garden/vid/` (which does not exist) and imports `cv2` (not installed here). Its source plates are not in git. The `kafu` skill lives outside the repo (`eventana-production` SKILL), and `publish_media.sh` silently swaps audio for `pop.mp3` (`owner_messages.txt:148`).

---

## 3. Twenty-five improvement opportunities

1. **Build the next five reels from the g20 skeleton,** which is the only one above 70: a real setup → item counter → anchor price → keyword. Change one variable per reel (theme or package).
2. **Make frame 0 a moving real shot with a person or kid action,** with the text on top, never a text card. Reject any render whose frame 0 has less than 60% photo coverage (automate this with ffmpeg plus a PIL edge-density check).
3. **Iterate on a17_short_paid,** the cheapest ad at 9.8 AED/chat. Cut it to 15 s, remove «كيك» and the blank frame, and add the keyword and number. Hamdan asks for "one new 15s test ad from real party footage" (`updates/2026-12-03.md`), so ship that brief.
4. **Post a19 this week** after fixing «خلفيتين» → «ستاندين بالون», replacing its audio and opening on the main stand. It is owner-approved and answers the #1 customer question.
5. **Get real footage on party days.** Three parties ran on 5 Dec and K-Pop parties are coming. Brief the crew with Majid's existing 5-clip shot list (production SKILL "Footage"): 3–8 s vertical clips, no faces without consent. The owner's pause on clip requests needs her yes, so put it in the 5:30 meeting as a recommendation.
6. **Add a 6-minute rule in reverse.** No reel goes from render to publish in under 24 h. It sits in the buffer, gets an independent check, and is shown to Sheem (RULES:145).
7. **Run "Saeed" as a separate scheduled session** with read-only access. Its input is the rendered mp4 plus the checklist. Its output is `raw/office/qa/<date>.md` with a frame-sheet path, loudness numbers and PASS/FIX per checklist line. The maker cannot write there.
8. **Fix RULES.md now.** Mark line 85 «(superseded 5 Dec: see NEVER PUBLISH WITHOUT SHEEM)» and move line 145 into «CURRENT STATE › Marketing / Instagram».
9. **Label provenance on every asset:** `REAL` / `AI` / `AI-composite` in the filename and in USED.md. The reviewer rejects any log line that says "real footage" for an AI asset.
10. **Re-run the reel lessons with corrected provenance.** Re-tag the 6 posted reels and recompute "real vs AI" performance before any new rule is written.
11. **Set a sound spec:** upbeat khaleeji-pop or kids' party, 118–128 BPM, percussion from the first downbeat, no nature or ambient intro, energy above 2 kHz. Master to −14 LUFS integrated and −1 dBTP (ffmpeg `loudnorm`). Put both in the production skill.
12. **Keep a music register** at `raw/music/REGISTER.md` with track, source, licence or generation id, BPM, used-in and date. Allow no reuse within 30 days. Never reuse a track with a known defect.
13. **Cut to the beat.** Detect onsets with numpy (the same FFT/envelope method used in this audit; librosa is not installed) or Lyria's stated BPM. Snap HyperFrames `data-start` and the ffmpeg cut points to beats.
14. **Run an automated pre-flight QC script** (ffmpeg/PIL) that fails the render on any of these:
    - frames with a near-uniform colour (blank)
    - a cursor template match
    - momentary loudness below −40 LUFS for more than 0.3 s
    - true peak above −1 dBTP
    - LRA above 6 LU
    - text in the bottom 320 px
    - a duration over 30 s for organic or 20 s for ads
15. **Answer customer questions with one reel each:** «اللي في الصورة أي باقة؟», «فيديو ترتيب حقيقي», «وين توصلون», Tabby/Tamara (`content/week-2026-12-06.md`). The first two need real setup footage, which point 5 provides.
16. **Make a real time-lapse setup reel.** One locked phone on a tripod at a 5 Dec or 6 Dec party gives the before/after that n27 only claims.
17. **Replace «أي ثيم تختارين؟»** with a two-option choice on frame 0 (e.g. «فيونكة 🎀 ولا حورية 🧜‍♀️؟ اكتبي بالكومنت»), and measure comments at 72 h.
18. **Reference reels: copy the structure, never the words.** Write a "reference card": the hook mechanic, beat timing and why it works. Then write new Eventana lines tied to a real offer. The reviewer diffs the reel text against the reference text and rejects anything over 30% overlap.
19. **Drop kashida stretching and the tilted-card template look.** Use full-bleed footage with bold Tajawal 800, 2 lines maximum and 6–8 words per beat.
20. **Use English subtitles on 2 of 7 reels.** About half of 0777 contacts write in English (content SKILL §2).
21. **Keep a 3-reel buffer** in `public/reels/` with `reel_buffer.md`. The 20:00 slot posts the oldest *approved* reel when the day's build fails.
22. **Measure each reel at 24 h and 72 h** with Windsor `instagram` get_data (views, skip, average watch, saves, shares, comments) plus keyword chats from `whatsapp_messages`. Log two lines per reel, as the production skill already orders.
23. **Write a paid cut for every winner:** 15 s, keyword on screen from second 1, number and keyword in the last 3 s, its own ad keyword. The bow organic winner became the most-spent ad; repeat that for a19.
24. **Commit the pipeline to git:** a HyperFrames template project for the brand (fonts, logo, safe-zone guides, end card), the ffmpeg QC script and the render scripts with relative paths. Put them in `raw/pipeline/`, so a fresh session can rebuild any reel.
25. **Show Sheem a weekly approval board.** One artifact page with the 3 buffered reels (video, caption, QA result, a one-line recommendation each) for her yes/no at the 5:30 meeting. That satisfies RULES:145 without daily pings.

---

## 4. Tools, skills and agents

### What is in use

| Layer | Tool | Reality |
|---|---|---|
| Ideas | `eventana-content` (Maitha), vidIQ outlier search | Good weekly tables. No outlier links in the plans, ideas are checked only on paper, and the planned reels are often not made. |
| Assets | `raw/library/themes` (246 WhatsApp stills, July–Oct), `raw/eventana_ai` (Kling) | **No real video library.** `raw/footage/` is empty. The stills are 3:4 WhatsApp-compressed. |
| Generation | Artlist (Nano Banana 2, Kling 3.0, Lyria, Eleven v3), vidIQ generate_video/music | Used as the *main* footage source and then labelled real. No cost log per reel. |
| Edit | HyperFrames (HTML→video), Python/PIL + ffmpeg (`render3.py`), the `kafu` user skill | Fast slide-motion. No beat sync, loudness target, QC or template in git. `cv2` is missing in this container. |
| Music | Lyria only, reused files | No licensed catalogue, no register. The "SFX/music downloads are not in the plan" note (`owner_messages.txt:66`) means Artlist's `search_music` catalogue was effectively off-limits. |
| Review | `eventana-reviewer` (Saeed) | A checklist embedded in makers' prompts. **No runs of its own, and it never looks at the rendered video.** |
| Publish | vidIQ `instagram_publish_reel`; Windsor (session restarts) | Works from the main chat only, so posting failed on 29 Nov and 1–4 Dec. |
| Measure | Windsor `instagram`, Supermetrics play curves | Read ad hoc. No 24/72 h discipline for reels. |

### What is missing, and the fix available here

1. **A real raw-footage library.**
   - Fix: create `raw/footage/<date>_<theme>/` with a `SHOTS.md` (who shot it, consent, theme, package).
   - Fix: add a crew upload route. The Ops app already accepts task photos (`attach_photo`), so extend the same API with a video upload to the stories-media host.
   - Fix: until footage arrives, use the 246 stills full-bleed with a Ken Burns move, not as small cards.
2. **Beat sync.**
   - Fix: a `beats.py` script (numpy onset envelope + autocorrelation, as used above, which estimated 129 BPM on the garden track) that emits a cut list.
   - Fix: HyperFrames compositions read the cut list for `data-start`. For Lyria tracks, request the BPM in the prompt and verify it.
3. **A music licensing source.**
   - Fix: Artlist `search_music`/`get_track` is a licensed human-made catalogue. Confirm with Sheem whether the plan covers downloads; that is a one-time money question for the meeting.
   - Fix: otherwise, generate per-reel tracks with Lyria or vidIQ `generate_music` from a fixed spec (point 11 above), and log the generation id as the licence proof.
   - Fix: keep a 10-track vetted house library in `raw/music/`.
   - Note: trending Instagram audio cannot be attached through the publish API. If a trend sound matters, the owner adds it manually in the app at post time.
4. **Independent QA before posting.**
   - Fix: a separate scheduled session `saeed_qa`, which **must not be the maker's session**. It runs `qc.py` (frame sheet, cursor and blank detection, loudness, safe zone, duration) and does a visual read of the frame sheet against the checklist.
   - Fix: it writes `raw/office/qa/<date>.md`. The publisher refuses to post unless that file holds PASS for the file's md5.
   - Fix: the final gate is Sheem's yes (RULES:145).
5. **No self-grading.**
   - Fix: delete the charter clause «do that step yourself under their skill and credit it to them» (`eventana-team` lines 72-73) for review steps.
   - Fix: add a git pre-commit or CI check on `stories-media` that rejects any `updates/*.md` line containing "Saeed"/«سعيد» PASS unless it comes from the QA job's author tag.
6. **Provenance and truth in logs.**
   - Fix: an asset manifest (`raw/ASSETS.csv`: path, type REAL/AI, source, cost, consent).
   - Fix: the reviewer checklist gets a line: «any claim "real footage" matches the manifest».
7. **Reproducibility.**
   - Fix: `raw/pipeline/` with the HyperFrames brand template, `qc.py`, `beats.py`, `master.sh` (loudnorm −14 LUFS / −1 dBTP) and relative paths.
   - Fix: pull the `kafu` user skill's reel parts into `eventana-production/references/`.
   - Fix: install `opencv-python-headless` in the environment setup.
8. **Measurement loop.**
   - Fix: one scheduled read at +24 h and +72 h per reel via Windsor.
   - Fix: append to `raw/office/content/repetition.md` (to be created).
   - Fix: the content plan cannot ship without the previous week's 72 h table.
9. **Canva MCP** is connected to the wrong account. Do not use it for brand work until it is re-linked to Eventana's Canva (with the brand kit). It cannot help with video timing anyway.
10. **Agents.** Keep the five roles but change the handoffs:
    - Maitha writes cards with asset paths.
    - Majid supplies **real** clips and keeps the manifest.
    - Kafu renders.
    - Saeed QA is a separate session with veto.
    - Hamdan turns winners into ads.
    - The main chat posts only after Sheem's yes at the meeting.
    - Today one session plays several of these roles in a single run; that is the root cause behind problems 2, 9, 16, 20 and 21.

---

### Files produced by this audit
- `reelsys/audit/reels/*.mp4` (copies), `reelsys/audit/drafts/` (garden, uranus, eventana_ai)
- `reelsys/audit/sheets/*.jpg` (timestamped frame sheets), `reelsys/audit/fr/*` (detail frames and spectrograms)
- `reelsys/audit/src/*` (copies of the rules, logs and audits read)

Note for delivery: by RULES.md:9–10 the owner must receive an Arabic version of this report first.
