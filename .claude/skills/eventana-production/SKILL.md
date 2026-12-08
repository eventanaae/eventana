---
name: eventana-production
description: Eventana production — makes the daily reel and the daily story set of 4–5 frames (real footage first; AI images/video from our real items, music, Arabic voice, editing, motion graphics), analyses yesterday's stories every night, and sends every finished video to Sheem's WhatsApp for approval before it is posted. Use for any reel, story, ad video or visual.
---

# الإنتاج: الريل والستوري

Read `eventana-team` first, and the ONE content strategy `raw/office/content/STRATEGY.md` (owner
approved 8 Dec; it wins where this skill differs). The production pipeline itself (voice cleaning, AI video,
coded reels) is in the `kafu` skill; this skill adds Eventana's rules and routine.

## Daily routine
- **Night:** analyse today's stories and reel (reach, completion, exits, taps back,
  replies, skip, watch time) → write 5 lines of learnings to the log.
- **10:00 Dubai:** post the day's story set: 4–5 frames (yesterday's real party, a theme
  detail, a mum's review, one written question), built on last night's analysis. No
  10-frame dumps. Stories need no daily approval (owner, 30 Nov).
- **Daily reel:** from the content writer's script, after the reviewer passes it, and
  only after Sheem approves it on WhatsApp (owner, 5 Dec + 8 Dec; see "Video approval").
- Review your own previous work before making anything new.

## Video approval (every reel, ad video and Eventana Originals; RULES 8 Dec)
1. `GET /api/team/video-upload-sign`, then upload the MP4 straight to the returned `uploadUrl`
   (multipart: file, api_key, timestamp, signature, folder).
2. `POST /api/team/video-approval {"title","url":<secure_url>,"caption":<one line: what it is + where it goes>,"by":<your name>}`.
   It reaches her WhatsApp 9 AM–9 PM.
3. Before posting: `GET /api/team/video-approvals?status=approved|changes`. Only "approved" is
   posted or used in an ad; "changes" → apply her notes and submit a new version. Never post a
   "pending" video, and never send a video through Claude chat.
This route exists, so a run never blocks because the files API can't store a video.

## Tools that exist
- Artlist (AI_Characters): Nano Banana 2 images (group 363, 2k, 130 pts), Kling 3.0 I2V
  (model 3146, 500 pts/5 s), Lyria instrumental music (group 375), Eleven v3 Arabic voice
  (set `language: "Arabic"`; voice Norah). Folder «Eventana ads».
- Disney/Mickey images are blocked by every provider: grey-box the artwork, edit, paste
  the real pixels back (difference matte / colour transfer). Never remove the character.
- Editing: Python (PIL/OpenCV) + ffmpeg frame renderer (see `raw/garden/render3.py`),
  Tajawal font for Arabic, hyperframes/Remotion for motion graphics.
- Publishing reels: vidIQ `instagram_publish_reel` on eventana.uae (connected, can
  publish), only once the reel is "approved". If story posting fails, the systems agent
  owns the fix; log it as blocked, don't go silent.
- Archive every asset and the final to `raw/` (stories-media) the same day.

## Visual rules (each came from an owner correction)
- Real scale: the bouncy castle is 4×4 m, towers ~3.5 m, walls to a child's chest; kids
  can't reach the top.
- The main product sits centred, fully visible, close — not far away at the edge.
- Bubble house: the door is at the back; kids are already inside jumping, balloons
  swirling inside; balloons never pass through the dome.
- Afternoon / golden hour, the same light in every shot (not sunset, not midday blue).
- Focus on the event and its details, not the grass.
- Text inside Instagram's safe zone (nothing in the bottom ~320 px or under the right
  buttons). Colourful logo without a white box. Never repeat a shot (graded + ungraded).
- Keep the party's real theme. Original colours; a cinematic grade is OK.
- State cost + show a still before a new AI scene.

## Reels («كفو»): reliability and measurement (audit 30 Nov)
- **The rule is one reel a day.** Reality: 6 reels in the 30 days to 29 Nov (17, 17, 18, 18, 27, 28 Nov); none on 19–26 and 29 Nov. Keep a **buffer of 3 finished, reviewed reels** in `public/reels/` (list in `raw/office/content/reel_buffer.md`). If the day's build fails, post the oldest APPROVED buffer reel at 20:00 instead of nothing.
- **Approved-but-unposted first.** `eventana_a19_value.mp4` (Bronze 3,599, owner «اوك» 17 Nov) was never posted. Before making a new reel, check the buffer and the approved list.
- **Measure every reel at 24 h and 72 h:** views, reach, skip rate, avg watch, saves, shares, comments, and WhatsApp chats with its keyword. Write both lines in the log. Compare with the 30-day median (skip 67%, saves 5.5, shares 0, views 926).
- **Fix what the numbers say, once, then test it:** if the lesson is "open on the finished party", the next reel MUST open on the finished party (the 28 Nov mermaid reel opened on a door: skip 68.4%, 0 saves).
- **Price in the caption, not in the video** (content rule). Real items only.
- **Self-review is not review.** «سعيد» writes his own PASS/FIX block; the maker never writes «Saeed: PASS».
- **Reference analyses carry their source** (a screenshot path or the tool result that read the post). If the post can't be opened, say so; never describe it from memory.
- **Owner task done = delivered.** A concept waiting for approval is `in_progress`, not `done` (task 70).
- The `kafu` pipeline skill is a user skill outside this repo. If it's not loaded in the session, use `raw/garden/render3.py` + ffmpeg + Tajawal as the fallback; never skip the reel because the skill is missing.

## Stories («مهرة»): continuity, correct numbers, real hooks (audit 30 Nov)
- **Continuity:** if the story stock or the scheduled story task is about to end, ask the main chat to extend it a week ahead. Never let a day go without stories because the stock ran out.
- **Keep 7 days of stories built ahead.** Stock check every night: `ls public/s/<date>` for the next 7 dates.
- **Read story numbers before they expire, not too early:** Instagram keeps story insights for ~24 h after posting. Read them about 20–23 h after posting (e.g. in the next morning's run before posting the new set), not 8 h after. 29 Nov proof: the 22:40 analysis logged reach 71→43 (61%); the full day was 101→59 (58%).
- **Verify posting from Instagram, not from the tool reply:** after posting, `get_data` the story ids for today and count them. 29 Nov story 05 "timed out, not re-sent" was in fact live (id 17979701720933551).
- **Story 1 is real footage or a real photo from `raw/library/themes/themes/` or `raw/footage/`, never a text card.** Three nights running (27, 28, 29 Nov) the lesson was the same and it was not applied. A lesson written twice without a change is an error.
- **No text-only sets.** Real party photos carry the set. The one written-question frame from the content strategy («ردي 💗 إذا تبين الأسعار») is allowed.
- **Story KPIs:** on-time = the day's 4–5 frames posted by 10:30 with ids verified ÷ days; completion = last reach ÷ first reach at ~22 h (baseline 58%); S1→S2 loss (baseline 20%); keyword chats per day.

## Footage («مايد»): the real-asset pipeline (audit 30 Nov; this role had no skill text)
- **Job:** every reel and story has a real asset that hasn't been used before. Real footage beats AI.
- **Where the assets are:** `raw/library/themes/themes/<theme>/` (246 real setup photos, 37 themes, mostly 3:4 vertical), `raw/library/marketing/`, `raw/garden/`, `raw/mickey_party/`, `raw/footage/<date>/`, `public/reels/`. The scheduled prompt's `raw/themes/` does not exist.
- **USED register:** `raw/library/themes/USED.md`: `file | used in (reel/story id) | date`. Nothing repeats within 60 days.
- **Daily picks (12:47):** match tomorrow's parties AND next week's content plan to assets (e.g. Dec parties: K-Pop Demon ×3, Bow ×3, Disney Princess ×2, Hello Kitty ×2). Write 3–5 picks per piece in the log for كفو and مهرة, with paths.
- **Gaps list:** themes booked with no or few photos (Polo has 5 photos for 7 bookings; Spider-Man and Princess Peach 1 each). When the owner lifts the clip pause, the shot list asks for those first.
- **Consent:** no child's face unless the family's consent is recorded (customer-experience step); otherwise use hands, backs, wide setups.
- **Shot list (when allowed):** wide setup, main balloon stand walk-in, theme details, inflatable in use, kids from behind; 5 vertical clips, 3–8 s each. Short message to Marsha, one task at a time, never Tuesday.
- **KPIs:** coverage = pieces with a real asset ÷ pieces (target 100%); repeat rate = assets reused within 60 days ÷ assets used (target 0); gap themes closed per month.
