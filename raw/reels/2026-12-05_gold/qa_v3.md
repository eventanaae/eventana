# QA v3: gold_v3n.mp4 (Gold package reel)

Reviewer: «سعيد», independent QA. I changed nothing and posted nothing.
File: `reelsys/gold/gold_v3n.mp4`. Video: 1080×1920, 30 fps, 20.00 s. Audio: 20.10 s.

## How I checked it
- **Frames.** I pulled 4 frames a second for the whole reel (`saeed_qa3/sheet_01..05.png`), looked at single frames 55–61 and 92–96 (the hook cuts), and full-size frames at 0.0, 9.0, 10.5 and 13.8 s.
- **Cuts and frames.** Scene detection against the beat grid, brightness frame by frame, blackdetect and freezedetect.
- **Audio.** ebur128, silencedetect and an RMS envelope.

## Did v3 make the changes it claims?
| # | Claimed | Verified? |
|---|---|---|
| 1 | No dark frames in the hook | **Yes ✔.** Frames 0–15 all have luma 107, and blackdetect finds nothing |
| 2 | Second hook shot on beat 4 with a flash | Yes ✔. The cut is at 1.900 s (−50 ms; the flash starts 1.5 frames early, which is fine). **But the mermaid source has its own internal cut at 3.133 s (+208 ms, off-beat)**, from the balloons to the table. So the hook is now 3 shots from 2 parties |
| 3 | Clown shot cropped to the ring of hands | Partly. See privacy below. The clown is now almost out of frame: only a strip of pink tutu shows. **«٣ مهرجين» has no clown on screen** |
| 4 | Price: title at 14.9 s, count 15.13→16.1 s, pill at 15.6 s | Yes ✔. No "0" at any point. **But the card is then frozen from 16.37 to 17.60 s (1.23 s)**, and its lower half is empty |
| 5 | Music ends on the beat with no fade, and the pill pulses | Yes ✔. RMS holds until 19.9 s, and the end card has no frozen stretch |
| 6 | Arabic-Indic digits everywhere | Yes ✔ (١/٧ … ٧/٧, ٤×٤, لـ٢٠, لـ٤٠, ١٠) |
| 7 | Bottom logo band removed, footage cards 1080×1450 | Yes ✔. The footage runs from y≈470 to the bottom. **Side effect: the item 7 pills now sit at y≈1140–1660, right-aligned to x≈1010.** «سماعة للأغاني» (y≈1550–1660) is in the bottom 400 px, and all four pills overlap the right action rail |
| 8 | Popcorn change on the beat | Yes ✔ (11.700 s, −2 ms) |
| 9 | No internal cut in the table clip | Yes ✔ (the 8.17 s cut is gone) |

## Measured facts
- **Loudness:** −14.3 LUFS, LRA 1.4 LU, true peak −2.6 dBFS. No silences.
- **Cuts:** 1.900 (−50 ms), 3.133 (**+208**), 3.900 (−1), 5.400 (+36), 6.833 (+7), 8.300 (+11), 9.800 (+48), 11.200 (−15), 11.700 (−2), 12.700 (+22), 14.633 (+5), 17.600 (+46).
- **Frozen:** only 16.37–17.60 s (the price card).

## Privacy ruling
- **Castle (8.3–9.8 s):** acceptable. The 3 children face the camera, but their faces are about 30–35 px wide at 1080 px, so they cannot be identified.
- **Bubble house (9.8–11.2 s):** borderline. The girl is seen from behind, which is fine. The boy on the right (about x 960–1060, y 800–900 in the output) is 3/4 to the camera, with a face about 80 px wide. Now that the card is larger, he is more recognisable than in v2. Add a light blur to his face.
- **Clown strip (12.67–14.63 s):** much better, but not clean. The boy at the right edge (x≈950–1080, y≈530–670) is smiling at 3/4 view, with eyes, nose and mouth visible at about 110 px. The boy on the left is in profile looking down (fine), and the centre girl is cut off at the forehead (fine). Blur the right boy, or move the crop 140 px down so his head is out of frame.
- **Children's names** are still readable on boards: "Saif Turns One" (0–1.9 s), "Wadema's Birthday" (3.9–5.37 s) and "Hana & Maryam & Alhanoof" (5.37–6.83 s). These are not faces, but get Marsha to confirm the parents are fine with it, or soften the names.

## 1. Score
| Area | Max | v1 | v2 | **v3** | Evidence |
|---|---|---|---|---|---|
| Idea and innovation | 15 | 13 | 12 | **12** | Unchanged. The husband hook with an itemised price is right, but items 2, 5, 6 and 7 repeat the 18 Nov Gold reel (Df5LEs-lCln). That is a footage limit, as the coordinator says, but the owner has seen that body before |
| Hook | 15 | 11 | 12 | **13** | A clean frame 0 (luma 107), the full question with «بـ٦ آلاف؟ 🤨» from 0.0 s, a scrim, a second shot on beat 4, and the share pill at 2.5 s ✔. Deductions: 3 shots from 2 different parties (Mickey → mermaid stand → mermaid table) in 3.9 s, and the 3.133 s cut is 208 ms off the beat |
| Copy | 10 | 7 | 9 | **9** | All facts match the package. Digits are consistent. Natural Gulf dialect throughout. Small deduction: «رسم على الوجه» and now «٣ مهرجين» are claimed with no picture showing them |
| Retention | 15 | 11 | 12 | **13** | 20 s, a clean start, no "0", a living end card, and every cut on the beat ✔. Deductions: the 1.23 s frozen price card with an empty lower half (16.37–17.6). Item 7 (12.67–14.63) is the value climax, but it is a thin strip of footage over 60% empty magenta |
| Visual direction | 15 | 10 | 11 | **12** | Bigger footage cards (1080×1450) and real activities: bouncing at 8.3 s, bubbles at 9.8 s, carts at 11.2 s ✔. Deductions: item 7 has no clown in frame and looks empty. One child's face is still identifiable in item 7 and one is borderline in item 5 |
| Motion and edit | 15 | 11 | 12 | **13** | Item cuts are within 48 ms of the beat, the price lands on a beat, and the pill pulses on beats ✔. Deductions: the off-beat hook cut at 3.133 s and the price-card freeze |
| Music and sound | 5 | 4 | 4 | **4** | Upbeat and clean, −14.3 LUFS, ends on the beat. No SFX (a known limit) |
| On-screen CTA | 10 | 8 | 8 | **8** | Keyword pill pulsing on the beat, correct number, site, and the share callback ✔. Still no reason to message now, and the bottom ~45% of the card is empty |
| **Total** | **100** | 75 | 80 | **84** | |

## 2. Verdict: **FAIL** (84/100 against a pass mark of 90)

It is getting close. The two v2 blockers are mostly fixed: the dark frames are gone, and the clown shot is far less exposed. What holds it back now is **item 7**, the moment that should prove the value. The clown has been cropped out, the pills fall into the right-rail and bottom zones, and one child's face is still identifiable. The empty, frozen price card adds to it.

## 3. Remaining fixes, by priority
1. **Rebuild item 7 (12.67–14.63 s).** This is the biggest gain.
   - Reframe the clown clip so the **clown is in frame**: her purple wig and upper body, plus the joined hands. Place the strip at y≈470–1150 and move the crop window so the right-hand boy's head is out of frame, or blur him.
   - Move the four pills into the band **above the bottom 400 px and away from the right rail**: centred, right edge ≤ 880 px, last pill ending at y ≤ 1450. Or set them as a 2×2 grid at y≈1180–1440.
2. **Blur the boy in the bubble-house shot** (9.8–11.2 s, about x 960–1060, y 800–900). A light tracked blur is enough.
3. **Fill the price card (14.63–17.6 s).** Remove the 1.23 s freeze. Put a small 3×3 grid of the item shots, or the 7 item icons, in the empty lower half (y≈1150–1500), popping in on beats after 16.1 s. It also gives viewers a reason to save. Pulse the 5,999 lightly on beats 34 and 35.
4. **Hook (1.97–3.9 s):** stay on the mermaid stand to 3.9 s, or make the stand → table change land on beat 6 (2.93 s) instead of 3.133 s. Better still, use a second Mickey angle so the hook is one party.
5. **On-screen CTA:** add one urgency or ease line under the number, for example «نرد عليج خلال دقايق 💬» or «حجزنا ينفد قبل الإجازة». Use only a true claim that Marsha confirms. Use the empty lower half of the end card (y≈1250–1450) for it.
6. **Children's names on boards** (Saif 0–1.9 s, Wadema 3.9–5.37 s, Hana, Maryam and Alhanoof 5.37–6.83 s): get Marsha to confirm the parents agree, or soften the names.
7. **Optional, for originality:** if any non-bow footage of the welcome stand or the carts turns up, swap it in so the reel stops looking like the 18 Nov one.

Expected effect: fixes 1–3 take this to about 89–90. Fix 4 or 5 on top should clear 90. Fixes 1 and 2 are needed under the privacy rule regardless of score.
