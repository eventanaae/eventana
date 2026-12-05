# QA v2: gold_v2n.mp4 (Gold package reel)

Reviewer: «سعيد», independent QA. I changed nothing and posted nothing.
File: `reelsys/gold/gold_v2n.mp4`. Video: 1080×1920, 30 fps, 20.00 s. Audio: 20.10 s.

## How I checked it
- **Frames.** I pulled 4 frames a second for the whole reel (`saeed_qa2/sheet_01..05.png`), and looked at single frames 0–7, frames 590–599 and full-size frames at 0.0, 8.8, 10.4 and 13.9 s.
- **Cuts and frames.** I ran scene detection against the beat grid, checked brightness frame by frame, and ran freezedetect.
- **Audio.** I ran ebur128 and silencedetect, plus an RMS envelope.
- **Sources.** I checked each asset against `footage/INDEX.txt` and made contact sheets of source reels 10 and 11.

## Did v2 make the changes it claims?
| Claimed | Verified? |
|---|---|
| One clean Mickey hook shot with **no dark frames** | **No.** Frames 2–11 (0.067–0.37 s) dip to luma **33 → 37 → 52 → 69 → 86 → 101**, against 93 in frames 0–1 and about 106 after. The cause is `assets/hookm.mp4` itself: its frames 2–3 have luma 16, a fade from black at the start of the original reel. The viewer sees bright, then black, then a fade back up, in the first 0.4 s |
| Full question on screen from frame 0, with a dark top gradient | Yes. «إذا سألج ريلج: / ليش حفلة عيد الميلاد / بـ٦ آلاف؟ 🤨» is legible on the scrim at 0.0 s |
| Magazine layout, labels clear of the IG UI | Yes for labels (y≈330–420). The progress bar is at y≈250 ✔. But the bottom brand band with the logo sits at y≈1680–1780, **inside the bottom 400 px**, where the caption and username will cover it |
| New footage, all from the bow and Mickey parties | Mostly. Castle (reel 10), bubble, carts, welcome stand and clowns (reel 11) ✔. Item 1 is still the unicorn party (Wadema) and item 3 is still the spa table (reel 08) |
| No Halloween footage, no repeated shot | Yes ✔ |
| Price never shows 0, counts from 3,000, lands on a beat, unit «درهم» | Yes ✔ (15.6 → 5,999 at 16.57 s, beat 34). But 14.63–15.6 s shows only «كل هذا…» and then the title on an empty magenta card |
| 2.4 s end card with the pill pulsing on beats | Yes. The end card runs 17.6–20.0 s. Freezedetect still finds 18.73–19.5 s with nothing moving, so the pulse is subtle or starts late |
| "No face-painting shot exists" | **Not true.** Our own reel 11 (Df5LEs-lCln, around 20 s) has the clown painting a girl's face, labelled «رسم على الوجه». It also has a «توزيعات وهدايا» shot |

## Measured facts
- **Loudness:** −14.3 LUFS, LRA 1.4 LU, true peak −2.6 dBFS. No silences. The music fades from 19.6 s to 20.0 s.
- **Item cuts** at 3.900, 5.400, 6.833, 8.300, 9.800, 11.200, 12.700 and 14.633 s, plus the end card at 17.600 s, all land within 0 to 48 ms of a beat ✔. The hook has no cuts. One extra content change inside item 6 at 11.90 s (the cotton candy cart to the popcorn cart) is 198 ms off the beat.
- **Frozen:** 16.87–17.60 s (price) and 18.73–19.50 s (end card).

## 1. Score
| Area | Max | v1 | **v2** | Evidence |
|---|---|---|---|---|
| Idea and innovation | 15 | 13 | **12** | The husband hook plus an itemised price is still the right concept. But reel 11 (Df5LEs-lCln, "Golden package", posted 18 Nov, reach 975) already did the same thing: the same bow footage, the same item list, the same 5,999 reveal and a WhatsApp keyword. Only the hook and the layout are new, and the owner has already seen this body |
| Hook | 15 | 11 | **12** | The full question is readable at frame 0 on a dark scrim, and «طرشي له هالفيديو 👇» comes in at 2.5 s ✔. Deductions: the bright→black→fade flicker at 0.067–0.37 s, in the very moment skip rate is measured. One slow push on a static shot for 3.9 s, with nothing changing except the pill at 2.5 s |
| Copy | 10 | 7 | **9** | Fixed: «١٠ توزيعات», «ستاند ترحيب بالثيم», «درهم», and «وفوقها بعد…» is natural Gulf. Remaining: the badges now use **Latin digits** "1/7…7/7" (4.0–14.6 s), while the labels use Arabic-Indic digits (٣, ١٠, لـ٢٠, لـ٤٠). Pick one system |
| Retention | 15 | 11 | **12** | 20 s, no dead "0", and a shorter end card ✔. Deductions: a 3.9 s single-shot hook. About 1 s of near-empty price card (14.63–15.6). Two frozen stretches. No loop: the last frame (pink end card, silent) jumps back to a frame that dips to black |
| Visual direction | 15 | 10 | **11** | Big gain: kids doing the activities (castle 8.3 s, bubble 9.8 s, clowns 12.7 s), and the real cotton candy and popcorn carts ✔. Deductions: **the clown shot (12.67–14.63) shows identifiable children's faces** (the boy on the right at about 3/4 view, smiling; the girl in the centre side-on; full-size frame at 13.9 s). The layout shrinks the footage to about y 470–1620 (60% of the screen), and the 720p source looks soft at that size. The bottom band is wasted under the IG caption. Items 1 and 3 come from other parties (unicorn, spa) |
| Motion and edit | 15 | 11 | **12** | Cuts on the beat, punch-ins, label wipes, and the price lands on a beat ✔. Deductions: the black dip at the start, two freezes, and the off-beat cart change at 11.9 s |
| Music and sound | 5 | 4 | **4** | Upbeat, −14.3 LUFS, clean. No SFX; accepted as a known limit, but it still costs the point |
| On-screen CTA | 10 | 8 | **8** | Keyword pill, correct number, site, and the share callback, with a pulse ✔. Still no reason to message now, and the bottom ~45% of the card is empty |
| **Total** | **100** | 75 | **80** | |

## 2. Verdict: **FAIL** (80/100 against a pass mark of 90)

This is clearly better than v1: real activities, correct carts, fixed facts and no "0 AED". Two things on their own block release:
1. **The privacy rule.** Children's faces can be identified in the clown shot.
2. **Dark frames are still at the start**, although the brief says they were removed.

### On privacy (the coordinator asked for a ruling)
- **Castle (8.3–9.8 s):** acceptable. The 3 children are far away and their faces are about 30 px at 1080 width, so they cannot be identified.
- **Bubble house (9.8–11.2 s):** acceptable with care. The girl is seen from behind. The boy is side-on and small; a light blur on him is safer but not required.
- **Clowns (12.67–14.63 s): not acceptable as it is.** At least two children's faces are clear at phone size. "Already posted on our own account" is not proof of guardian consent. The owner's rule is that faces must not be identifiable, and UAE law (market.md §5) ties publication to guardian consent. Re-using the footage is also a new publication, possibly in paid use. Blur the faces, or crop to the clown and the ring of joined hands (the bottom third of the shot).

## 3. Remaining fixes, by priority
1. **Trim the first 0.4 s (12 frames) of `assets/hookm.mp4`**, or use frame 12 onward, so frames 0–11 have no black dip. Re-check: luma of frames 0–15 should stay within ±15 of each other.
2. **Clown shot, 12.67–14.63 s:** blur every child's face (a tracked blur), or reframe to the clown plus the hands. Do this before the owner sees it.
3. **Add the real face-painting shot from reel 11** (Df5LEs-lCln, about 20 s, the clown painting a cheek). Crop to the brush, the hand and the cheek so the girl's face cannot be identified, and put «رسم على الوجه» on that shot. Then the clown shot only has to carry «٣ مهرجين».
4. **Fill the dead price time, 14.63–15.6 s.** Bring «الباقة الذهبية» in at 14.75 and start the count at 15.12 (beat 31). Or put a small 3×3 recap grid of the item shots under the title (reel 11 did this well) so the card is never empty.
5. **Make it loop.** End the music on a downbeat with no fade (cut at 19.995 on beat 41 ≈ 19.99), and make the last end-card frame match the colour of frame 0, or cut straight back to the Mickey frame. Remove the frozen stretch at 18.73–19.5 with a beat pulse on the pill and the number.
6. **Use one numeral system.** Badges "1/7…7/7" against labels «٣ / ١٠ / لـ٤٠». Either all Arabic-Indic (١/٧ …) or all Latin; Arabic-Indic matches the rest of the copy.
7. **Use the screen better.** Drop or shrink the bottom logo band (it sits in the bottom 400 px under the caption) and let the footage run from about y 470 to about y 1500 at a larger size. Or put the logo in the top band beside the badge.
8. **Hook motion (0–3.9 s):** add one beat-synced change at 1.95 s (beat 4), such as a punch-in to the Mickey cut-out or a second angle of the same Mickey setup, so the first 4 s are not one static frame.
9. **Item 6, 11.20–12.67:** move the cotton candy → popcorn change from 11.90 to 11.70 (beat 24) or 12.19 (beat 25).
10. **Optional, for originality:** the body now repeats reel 11 almost shot for shot. Consider opening items 1 and 3 on Mickey-party shots (reel 10) so this reel looks different from the 18 Nov one.

Expected effect: fixes 1–5 take this to about 87–89. Fixes 6–8 are needed to clear 90. Fixes 1 and 2 are blockers whatever the score.
