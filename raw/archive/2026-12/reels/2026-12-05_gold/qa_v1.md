# QA v1: gold_v1n.mp4 (Gold package reel)

Reviewer: «سعيد», independent QA. I did not make this reel, and I changed nothing.
File: `reelsys/gold/gold_v1n.mp4`. Video: 1080×1920, 30 fps, 21.50 s. Audio: 48 kHz stereo, 21.60 s.

## How I checked it
- **Frames.** I pulled 4 frames a second for the whole reel (88 frames, `saeed_qa/sheet_01..06.png`). I looked at single frames around every cut and full-size frames at 0.0, 2.0, 2.6, 4.6, 13.9, 16.8 and 20.0 s.
- **Cuts.** I used scene detection (threshold 0.12) and compared each cut with the beat grid (0.4876 s from t=0). I also checked brightness frame by frame to find black or flash frames, and used freezedetect to find frozen stretches.
- **Audio.** I ran ebur128 and silencedetect (−40 dB, 0.3 s), plus an onset/RMS envelope.

## Measured facts
| Check | Result |
|---|---|
| Integrated loudness | **−14.3 LUFS** (target −14). LRA 1.4 LU. True peak **−2.6 dBFS** |
| Silences | None. The music fades out from 21.0 s to 21.5 s and does not loop |
| Real cuts and beat offset | 3.900 (−1 ms), 5.400 (+36), 6.833 (+7), 8.300 (+11), 9.800 (+48), 11.200 (−15), 12.700 (+22), 14.633 (+5), 17.600 (+46). **All item cuts land within 1.5 frames of a beat.** Hook cuts: 1.133 (**+158 ms, off-beat**) and 1.967–2.0 (on beat 4) |
| Black or flash frames | **Frames 62–65 (2.067–2.167 s) drop to luma 29–52, against about 111 around them.** The Mickey shot shows for 2 frames, then goes near-black, then fades back in. This is a visible flicker at the exact moment the price pill lands |
| Frozen stretches | 16.87–17.60 s (price card, 0.73 s). **19.33–21.47 s (end card, 2.1 s with nothing moving)** |
| Price card | Shows **"0 AED" from 14.75 to about 15.55 s** (about 0.8 s) before the count-up. A pause on any of those frames reads as a price of zero |
| Text in safe zones | The progress bar sits at **y≈180 px, inside the top 220 px**. The item 7 stack (y 760–1335, right edge x≈990) and the item 1–6 labels (y≈1040–1150, right edge x≈990) run into the right action rail. Nothing is in the bottom 400 px |

## 1. Score
| Area | Max | Score | Evidence |
|---|---|---|---|
| Idea and innovation | 15 | **13** | A strong, distinct concept: the husband-share joke, an itemised Gold package, the price reveal, and only real footage. It answers mums' first question (price, own_data §B), and no UAE competitor does this (market §3). Deductions: every item comes from a different party (mermaid, Mickey, unicorn, spa, Halloween, bow), so it never feels like one Gold party. No kids are shown *doing* the activities, which is the strongest 2026 pattern (market #8) |
| Hook | 15 | **11** | 0.0 s: «إذا سألج ريلج: / ليش حفلة عيد الميلاد» is on screen from frame 0 and is good Gulf humour, with a share target built in. Deductions: the curiosity payoff «بـ٦ آلاف؟ 🤨» only arrives at 1.97 s, and the near-black flicker at 2.07–2.17 s lands right on it. The gold line 1 on a pastel pink/lilac image (0.0–1.97 s) has weak contrast. The hook has 3 shots, with an off-beat cut at 1.13 s. Frame 0 is a balloon close-up, not a finished "wow" setup (market pattern 1) |
| Copy | 10 | **7** | Natural Gulf dialect: «طرشي له هالفيديو», «لين ٤٠ طفل», «وانتي بس استقبلي الضيوف», «ولا تنسين… طرشيه لريلج». «آلاف» is spelled correctly, and none of the banned words (كيك, خلفية, stand counts) appear. Deductions: «توزيعات للأطفال» (13.25 s) implies giveaways for every child, but the package has **10 giveaways for up to 40 kids**. «لوحة ترحيب باسم طفلج» (5.37 s) is not in the package list (it says "welcoming stand"), and the board shown reads "It's a Mermaid Bash", with no name. The price uses Latin digits and "AED" while every other number uses Arabic-Indic digits. «فخم» is filler |
| Retention | 15 | **11** | The ١/٧…٧/٧ badge, the progress bar and a cut every 1.47 s keep it moving through 3.9–14.6 s. Deductions: a dead "0 AED" at 14.75–15.55. A 3.9 s end card that is frozen for its last 2.1 s. No loop back to frame 0. The mermaid table shot is used twice (1.13–1.97 and about 5.9–6.83). At 21.5 s it runs longer than our winners (mean 15.4 s, own_data §A) |
| Visual direction | 15 | **10** | The real footage is bright and on-brand, and no faces are identifiable (the castle kids are under ghost sheets). Deductions: **item 6 (11.2–12.67) shows a Halloween "…Station" cart with glue bottles that looks like a slime station, with no cotton candy or popcorn visible.** **Item 7 (12.67–14.63) lays «٣ مهرجين / رسم على الوجه» over a spa-table close-up with no clown or face painting in it.** Halloween ghosts and witch hats (8.3–12.67) are out of season in December and look odd in a pastel Gold pitch. The price card and end card leave the lower 45–55% of the screen empty (16.8 s, 20.0 s) |
| Motion and edit | 15 | **11** | Item cuts land on the beat within ±50 ms. Each cut has a punch-in, a 2-frame flash, a label wipe and a badge pop, and the price count-up lands on the beat at 16.57 s. Deductions: the near-black flicker at 2.07 s, the off-beat hook cut at 1.13 s (+158 ms), and frozen frames at 16.87–17.6 and 19.33–21.47. The item 7 stack adds 4 lines in 0.73 s |
| Music and sound | 5 | **4** | Upbeat kids' pop with claps (it meets the 5 Dec "no birdsong" rule), −14.3 LUFS, −2.6 dBTP, no gaps. Deductions: there are no whoosh or pop effects on the cuts (the storyboard asked for them), and the fade-out at 21.0–21.5 kills any loop |
| On-screen CTA | 10 | **8** | 17.6–21.5 s: «اكتبي «ذهبية» على الواتساب» in a strong pill, the correct number +971 56 450 0777, eventanauae.com, a promise line, and the share callback «طرشيه لريلج 😉». Deductions: no urgency or reason to message now. The bottom ~40% of the card is empty. The card sits frozen for 2.1 s |
| **Total** | **100** | **75** | |

## 2. Verdict: **FAIL** (75/100 against a pass mark of 90)

The concept is right and fixes the owner's main complaint about the last reel: this one has real content (the items, the price and a CTA). It fails on finish. There is a flicker in the hook, the price card shows "0 AED", two items show footage that does not match their labels, and one claim is misleading (giveaways). An owner who pauses on any of these will reject it.

### Fact check against the Gold package
| On screen | Package | Status |
|---|---|---|
| ستاند بالون رئيسي فخم | balloon stands | OK (drop «فخم» or keep it as tone) |
| لوحة ترحيب باسم طفلج | welcoming stand | **Personalised name not confirmed**, and the shot shows no name |
| طاولات وكراسي بالثيم لـ٢٠ طفل | themed tables and chairs for 20 | OK |
| نطاطية ٤×٤ متر | 4×4 m bouncy castle | OK |
| بيت الفقاعات | 4×4 m Bubbles House | OK |
| غزل بنات وبوب كورن لـ٤٠ طفل | cotton candy and popcorn for 40 | Text OK, **footage wrong** |
| ٣ مهرجين · رسم على الوجه | 3 clowns, face painting for 40 | Text OK, **no footage of either** |
| توزيعات للأطفال | **10 giveaways** | **Misleading.** Write «١٠ توزيعات» |
| سماعة للأغاني | music speaker | OK |
| 5,999 AED · لين ٤٠ طفل · ٤ ساعات | AED 5,999, 40 kids, 4 h | OK |

### Other checks
- **RTL and numbers:** «بـ٦», «لـ٢٠», «لـ٤٠», «٤×٤» and the badges «١/٧…٧/٧» all render in the right order. Nothing is reversed. The «١/٧» and «٧/٧» glyphs at this weight look like "I/V" and "V/V", which is minor.
- **AI shown as real:** none found. The two stills, unicorn.jpg and bubble.jpg, are real party photos.
- **Children:** no faces can be identified. Children's names are readable on the boards: "Saif Turns One" (2.0–3.9 s) and "Wadema's Birthday" (3.9–5.37 s). Confirm consent or soften them.
- **Text speed:** item labels stay readable for about 1.1–1.3 s, which is fine for 3–6 words. In item 7, the last line «سماعة للأغاني» is up for only about 1.1 s before the price wipe, which is borderline.

### Compared with the best reels in market.md
- **@themim_catering (1.8M, the best local benchmark):** opens on the finished setup in frame 1, keeps the WhatsApp number on screen and loops seamlessly. Our frame 0 is a close-up, our number only appears at 18.8 s, and the reel does not loop.
- **Al Amira's price offer (their best reel):** clear all-in Gulf-Arabic pricing. We match it, and our itemisation is better.
- **The 17 s beat-synced POV tour (1.8M):** one location with cuts on the beat. We match the beat sync, but we jump between 6 unrelated parties.
- **Bubble performer (2.5M):** shows the activity happening. We show only décor and no action.

## 3. Prioritised fixes
1. **Remove the hook flicker at 2.067–2.167 s (frames 62–65).** hookb.mp4 starts with dark frames. Move its in-point about 0.25 s later, or start `#c0b` earlier underneath, so the «بـ٦ آلاف؟» pill lands at 1.967 s on a clean Mickey frame.
2. **Remove "0 AED" from 14.75–15.55 s.** Keep `#pr3` hidden (opacity 0) until the count starts. Start the count at 15.117 (beat 31) from about 4,000 and land 5,999 on beat 32 (15.60) or beat 34 (16.58). Never show 0.
3. **Fix item 6 (11.20–12.67).** Replace the Halloween slime-station cart with real cotton candy or popcorn footage. If we have none, drop item 6 as a shot and move «غزل بنات وبوب كورن لـ٤٠ طفل» into the item 7 stack over a real shot.
4. **Fix item 7 (12.67–14.63).** Use footage of clowns or face painting (backs, hands or a painted cheek with no face) in place of the spa table. Change «توزيعات للأطفال» to «١٠ توزيعات». Move the 4-line stack so its right edge is ≤ 880 px, or centre it, to stay clear of the like/comment/share rail.
5. **Remove the duplicate mermaid table shot and correct item 2 (5.37–6.83).** The hook shot at 1.13–1.97 reappears at about 5.9–6.83. Use one shot only and make the hook cut land on beat 2 (0.975) or remove it. Change «لوحة ترحيب باسم طفلج» to «لوحة ترحيب بالثيم» unless ops confirms name boards are standard, or show a board with a child's name on it.
6. **Shorten and liven the end card (17.6–21.47).** Cut it to about 2.5 s (end about 20.0 s, total about 20 s). Pulse the «ذهبية» pill on each beat so there is no frozen stretch. Use the empty lower half, for example a 3-icon recap (castle, bubbles, clowns). Bring the number in earlier, and let the last frame cut back to frame 0 so the reel loops.
7. **Strengthen frame 0 (0.0–0.98 s).** Show «بـ٦ آلاف؟ 🤨» from frame 0 (or by beat 1, 0.49 s) so the full question reads at once. Add a dark gradient scrim over the top 30% so the gold «إذا سألج ريلج:» reads on pastel. Open on the widest finished setup, not a balloon close-up.
8. **Replace the Halloween footage (8.30–9.77 bouncy castle with ghost costumes, 11.2 s ghost close-up).** Use a castle shot without Halloween props, ideally with kids bouncing (backs only), to add the activity footage market pattern 8 calls for.
9. **Move the progress bar** from y≈180 to y≥240 so Instagram's top bar does not cover it.
10. **Price card (14.63–17.55).** Write «٥٬٩٩٩ درهم» or «5,999 درهم» in Arabic, as the storyboard asks. Make the «لين ٤٠ طفل · ٤ ساعات» pill a solid white pill with text ≥ 54 px (it is now light text on a translucent pink pill). Fill the empty lower half, for example with «احفظي الفيديو 📌» to prompt saves, the save goal in strategy.md.
11. **Sound.** Add a soft whoosh or pop on each item cut (3.90, 5.37, 6.83, 8.30, 9.77, 11.20, 12.67) and a hit on the 16.57 price landing. Remove the 21.0–21.5 fade so the loop is seamless.
12. **Children's names:** "Saif" (2.0–3.9 s) and "Wadema" (3.9–5.37 s) are readable. Get consent from Marsha or the parents, or blur the names.

Expected effect: fixes 1–7 take this to about 86–88. Fixes 8–11 are needed to reach 90 or more.
