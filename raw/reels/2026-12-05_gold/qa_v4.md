# QA v4: gold_v4n.mp4 (Gold package reel)

Reviewer: «سعيد», independent QA. I changed nothing and posted nothing.
File: `reelsys/gold/gold_v4n.mp4`. Video: 1080×1920, 30 fps, 20.00 s. Audio: 20.10 s.

## How I checked it
- **Frames.** I pulled 4 frames a second for the whole reel (`saeed_qa4/sheet_01..05.png`), plus full-size frames at 2.9, 10.0, 10.9, 13.0, 14.3 and 16.9 s (`saeed_qa4/four.png`).
- **Cuts and frames.** Scene detection against the beat grid, brightness frame by frame, blackdetect and freezedetect.
- **Audio.** ebur128 and silencedetect.

## Did v4 make the changes it claims?
| # | Claimed | Verified? |
|---|---|---|
| 1 | Item 7 shows the clown with blurred boys, and the pills fit the safe zones | **Yes ✔.** The clown (wig, face, tutu) and the joined hands are on screen from 12.7 s. The centre boy has a feathered blur, and the right-hand child shows only the back of the head and an ear. The pills' right edge is at about 880 px and the last pill ends at about y 1390, clear of the rail and the bottom 400 px |
| 2 | The bubble-house boy is blurred, and there is no whip or sliver | Yes ✔. The boy is blurred at 10.0 s, and the clip ends cleanly at 11.2 s |
| 3 | Price card with 7 thumbnails popping on beats, no frozen half-card | Yes ✔. The thumbnails pop in from 16.25 to 17.0 s, and freezedetect finds **no frozen stretch anywhere in the reel**. The strip is small (each thumbnail about 110 px, at y≈1060–1180), and the card is still empty below y≈1250 (about 35% of the screen) |
| 4 | Single-take mermaid shot in the hook | Yes ✔. There is no cut between 1.900 and 3.900 s. The slow motion reads smoothly |
| 5 | Thumbnails made from the blurred clips | Yes ✔. The 5th and 7th thumbnails (bubble, clown) show no clear child face |

## Measured facts
- **Frame 0:** luma 107, and frames 0–11 are steady. No black frames.
- **Cuts:** 1.900 (−50 ms), 3.900 (−1), 5.400 (+36), 6.833 (+7), 8.300 (+11), 9.800 (+48), 11.200 (−15), 11.700 (−2), 12.700 (+22), 14.633 (+5), 17.600 (+46). **Every cut lands within 50 ms of a beat.**
- **Frozen stretches:** none. **Silences:** none.
- **Loudness:** −14.3 LUFS, LRA 1.4 LU, true peak −2.6 dBFS. The music ends on the beat at 20.0 s.

## Privacy ruling
- **No child's face is identifiable anywhere** in the castle, bubble or clown shots ✔. The clown is an adult performer (staff); confirm that she agreed to appear, as with any staff member.
- **Children's names on boards** ("Saif Turns One" 0–1.9 s, "Wadema's Birthday" 3.9–5.37 s, "Hana & Maryam & Alhanoof" 5.37–6.83 s) are not scored. I accept the coordinator's plan to put this to the owner as a consent question. Reels need her approval before posting anyway (5 Dec rule).

## 1. Score
| Area | Max | v1 | v2 | v3 | **v4** | Evidence |
|---|---|---|---|---|---|---|
| Idea and innovation | 15 | 13 | 12 | 12 | **12** | Unchanged. The concept is strong, but items 2, 5, 6 and 7 repeat the 18 Nov Gold reel (Df5LEs-lCln). This is a footage limit |
| Hook | 15 | 11 | 12 | 13 | **14** | Clean frame 0, the full question with «بـ٦ آلاف؟ 🤨» from 0.0 s on a scrim, and one flash cut on beat 4 to a single mermaid take. «طرشي له هالفيديو 👇» at 2.5 s ✔. Small deduction: two different parties inside 4 s (Mickey, then mermaid) |
| Copy | 10 | 7 | 9 | 9 | **9** | Every fact matches the package. Consistent Arabic-Indic digits. Natural Gulf dialect. Small deduction: «رسم على الوجه» is the only item with no picture |
| Retention | 15 | 11 | 12 | 13 | **14** | 20 s with no freeze, no black and no dead card. The count-up, then the thumbnail pops, then the pulsing CTA keep it moving to the last frame ✔. Small deduction: a long end card that does not loop |
| Visual direction | 15 | 10 | 11 | 12 | **13** | Real activity footage throughout, the clown in frame, large cards ✔. Deductions: the large blur blob sits in the middle of item 7 (13.0 s) and draws the eye. The price card (below y≈1250) and the end card (below y≈1400) still leave about a third of the screen empty. The 720p source looks soft at 1080×1450 |
| Motion and edit | 15 | 11 | 12 | 13 | **14** | Every cut is within 50 ms of a beat, every label and pill lands on a beat, the price lands on a beat, and the thumbnails pop on beats ✔. Small deduction: the hook slow motion and the item punch-ins are the only camera moves, so the edit grammar is a little repetitive |
| Music and sound | 5 | 4 | 4 | 4 | **4** | Clean, on-brand, −14.3 LUFS, ends on the beat. No transition or hit sounds |
| On-screen CTA | 10 | 8 | 8 | 8 | **8** | Keyword pill pulsing on beats, correct number, site, and the share callback ✔. Still no reason to message now, and the lower ~30% of the end card is empty |
| **Total** | **100** | 75 | 80 | 84 | **88** | |

## 2. Verdict: **FAIL** (88/100 against a pass mark of 90), by 2 points

**Nothing blocks it on rules, facts or privacy.** It is now a clean, honest, on-beat reel that I would be comfortable showing the owner as a candidate. It needs 2 more points, and the cheapest places to find them are below.

## 3. What still blocks 90 (all doable with what we have)
1. **CTA (+1 to +2).** Add a line under the number that gives a reason to write, using only things we already do and need no approval for. For example:
   - «اكتبي «ذهبية» ونرسل لج الثيمات والتفاصيل كاملة 💬»
   - «تقسيط مع تابي وتمارا ✔» — use this only if both are active for the Gold package; payment methods are a mandatory booking field, so Marsha or the Ops record can confirm in one line.

   Fill the empty lower part of the end card (y≈1400–1650) with the same 7-thumbnail strip from the price card. That repeats the value at the moment of action.
2. **Sound (+1).** SFX do not need Artlist. A short pop or whoosh can be made locally with ffmpeg: a 60 ms `anoisesrc` burst through a band-pass filter with a fast fade, or a short `sine` sweep. Put one at −20 to −24 dB on each item cut (3.90, 5.37, 6.83, 8.30, 9.77, 11.20, 12.67), plus a soft hit on the 5,999 landing (about 16.1 s). Keep integrated loudness at −14 ±0.5 LUFS.
3. **Price card space (+1, optional).** Make the thumbnail strip a 2-row grid at about 160 px per thumbnail, at y≈1060–1420, so the card fills and the items are recognisable.
4. **Item 7 blur (optional polish).** Make the blur smaller, a face-sized ellipse, or slightly reframe so the blurred boy sits off-centre. Then the clown, not the blur, is the focal point at 12.7–14.6 s.

Fixes 1 and 2 alone should take the reel to about 90–91. Fix 3 gives margin.
