---
name: eventana-reels
description: Eventana's mandatory Reels system (owner brief 5 Dec 2026, «REELS CREATIVE DIRECTOR & VIRAL CONTENT SYSTEM»). Use for EVERY reel, ad video or motion piece — from idea to research, 5 concepts, 10 hooks, storyboard, production, independent QA (≥90/100), owner approval, publishing and the 24h/72h/7d review. Overrides older reel lines in eventana-production and eventana-content where they differ.
---

# نظام الريلز (Reels system)

Read `eventana-team` and `raw/RULES.md` (stories-media) first. Owner, 5 Dec, after a rejected reel
(«تعبان وعديم محتوى… صوت عصافير»): every reel is a full creative and marketing project, made to
agency level. It is never a slideshow of photos with moving text.

## Owner's four tests (6 Dec — a reel failing ANY of these is rejected, whatever its score)
The 5 Dec Gold reel scored 91 with our rubric and the owner rejected it: «تقول للكستمر ٦٠٠٠ درهم في البداية! مافي هوك ألم، مافيه ليش، مافيه تشويق، مافيه قصة».
1. **Pain hook (ألم):** the first 1–3 s name a real pain the mum feels (from WhatsApp questions/complaints), never a price, never a cost joke.
2. **Why (ليش):** the reel makes clear why she needs us — the emotional reason, not a list of items.
3. **Suspense (تشويق):** a question opened at the start and answered only at the end.
4. **Story (قصة):** a person, a problem, a turning point, a result. An item list + price is not a reel.
Price is never in the hook; if used at all it comes after the story's payoff (prefer the caption).
Show the owner the SCRIPT (hook, story beats, ending) for approval before producing the video.

## Hard rules (each one came from a real failure)
1. **No reel is published without Sheem's OK** (5 Dec). Send her the final MP4, cover and caption through the secretary, then wait.
2. **Independent QA ≥ 90/100 before she sees it.** A separate agent or session scores it with the rubric below. The maker never scores its own work (audit: every past «Saeed PASS» was self-written).
3. **Real footage only, labelled.** Every asset in the manifest is tagged `REAL` or `AI`. AI is never shown as a real event. The 14 Kling clips in `raw/eventana_ai/` are AI, even though old logs call them "real footage".
4. **Music:** licensed, upbeat, energy from frame 0, no ambience, nature sounds or birdsong. Never reuse the garden track. Source: Artlist AI music (Lyria 3 Pro, Instrumental, Pop/Happy/Social, about 300 credits; our plan includes it). Catalogue downloads are watermarked on our plan, so never use them. Log each track in `raw/office/content/music_register.md`.
5. **Loudness** −14 LUFS integrated, true peak ≤ −1.5 dBTP (`loudnorm`). No silent first second.
6. **Cut on the beat.** Compute the beat grid from the track (`frames = round(n × fps × 60 / BPM)`). Every item cut lands within 1 frame of a beat.
7. **Frame 0 = the hook:** real footage of a finished setup, with the hook line already on screen. Never a logo, a black frame, or text alone.
8. **Children:** no identifiable face unless the family's consent is recorded. Default to setups, hands, backs and wide shots. Names on boards: only from parties we already published.
9. **Facts from the database.** Package contents and prices come from `packages` / `package_items`. No invented claims ("cheaper than…") without a source.
10. **Owner words:** no «كيك» (cake stands only), no «خلفية» (use «ستاند بالون رئيسي فخم»), no stand counts, no price-list grids or tables. Keep the party's real theme. Use Gulf dialect.
11. **Clean ending.** No frozen end card over 2.5 s. The last line holds at least 2 s.

## The process (all 9 steps, every reel, in this order)
1. **Research:** read `raw/office/content/reels_research.md` (market; refresh monthly with vidIQ
   outlier search and web sources, with links, never invented numbers). Re-read our own reel
   numbers via Windsor (`instagram`, account 17841403036617481) and the week's top WhatsApp
   questions (see `eventana-content`).
2. **Strategy:** goal (enquiries / saves / reach), audience, the feeling, why they finish, why they share.
3. **5 concepts** scored /50 (attention, share, save, conversion, feasible with the real footage we have). Pick the top one and write down why.
4. **10 hooks** compared (formula, emotion, clarity); pick the best. Banned clichés: "unforgettable memories", "make your dreams come true", "bring your vision to life", «لا تحجزين قبل لا تشوفين هذا» (already used).
5. **Storyboard table:** time (s) · shot (asset path + REAL/AI) · on-screen text · camera move · element motion · transition · sound · purpose. Every visual choice has a reason.
6. **Production:** HyperFrames (`/hyperframes` skill), 1080×1920, 30 fps, Tajawal + Noto Emoji via @font-face.
   Text sits in the band y 230–1330, clear of the right action rail. Use 3–5 transition types, each with a cause.
   No slow drift without purpose. Do not reuse the previous reel's motion style.
7. **Automatic checks:** `.claude/skills/eventana-reels/reel_check.sh <mp4>` (black/blank frames, silence,
   loudness, true peak, duration, resolution, scene cuts). Fix every failure.
8. **Independent QA:** a separate agent scores it with the rubric and writes `raw/office/qa/<date>_<reel>.md`.
   Below 90 → fix and send it back for re-review. Always compare against the best reels in the research file.
9. **Delivery to Sheem (through the secretary, in Gulf Arabic):**
   - the MP4
   - the cover (a frame with the hook)
   - the final caption (5 drafts written, best one chosen)
   - 5 researched hashtags
   - the posting time from data (our best: Sunday about 18:00–19:30 Dubai)
   - a 5-line strategy summary
   - the QA score

   Post only after her OK: Windsor `create_video_post` with `share_to_feed: true` and a `cover_url` or `thumb_offset`. Then verify the post from Instagram.

## QA rubric (/100, pass ≥ 90; evidence required for every score)
| Area | Points |
|---|---|
| Idea & innovation — must pass the owner's four tests (pain hook, why, suspense, story); fail any = total capped at 60 | 15 |
| Hook (first 1–3 s) | 15 |
| On-screen copy | 10 |
| Retention (curiosity loop, pacing, payoff) | 15 |
| Visual direction (composition, footage quality, brand) | 15 |
| Motion & edit (beat sync, transitions, readability) | 15 |
| Music & sound | 5 |
| Caption & CTA | 10 |

## After posting: performance loop
At 24 h, 72 h and 7 days, read plays, reach, average watch time, skip rate, shares, saves,
profile visits and follows (Windsor), plus WhatsApp messages with the reel's keyword, and
bookings that mention it. Write them to `raw/office/content/reels_log.md`, compare with the
account median, write one lesson, and apply it to the next reel. A lesson written twice
without a change is an error.

## Footage pipeline (the biggest gap, 5 Dec)
- Our library has no raw party video. Real clips exist only inside our posted reels, at 720p
  and often with burned-in text. Crop it out (see the magazine layout in the 5 Dec Gold reel)
  or ask for raw clips.
- On every party day, the crew films 5 vertical clips of 3–8 s each: wide setup, stand
  walk-in, details, inflatable in use, and kids from behind. Raw files go to `raw/footage/<date>/`
  with a REAL tag. This needs the owner's OK, because Marsha's clip requests are paused.
- Add a filming-consent line to the booking flow (market research §13: UAE privacy law).

## Templates and references
- 5 Dec trial reel (Gold package, «إذا سألج ريلج»): the composition is in `raw/reels/2026-12-05_gold/`,
  with the strategy, storyboard, captions and QA reports next to it. Use it as the quality bar, not as a template to copy.
