---
name: eventana-originals
description: Eventana Originals — the AI drama reels (مسلسل إيفنتانا) set at one of our real party themes. Use when the owner says "ثيم يديد", "حلقة يديدة", "Eventana Originals", or asks to build a party venue, aerial, tables, characters or camera shots for a story reel. Holds the approved workflow, our real items and their measurements, the approved Ep01 (pink bow) library, and the mistakes not to repeat.
---

# Eventana Originals: how we build an episode

Read `eventana-team` and `kafu` first (voice, rules, video pipeline). This skill adds
the episode method that the owner approved on 6 Dec 2026 for Ep01 «الحنيش الحرامية».

## 0. Golden rules (the owner was hurt by every one of these)
1. **One source of truth.** Every approved piece goes into
   `raw/originals/<episode>/` the moment it is approved, and the edit is built ONLY
   from that folder. Never pull from older pilots, v2/v3 drafts or another theme.
   Before any video work, list the folder and say which files you will use.
2. **Change only what she asked.** Edit the approved base; never re-render the whole
   image to fix one thing. After each fix, diff against the approved version and
   check every other approved item (castle, bubble house, stands, chairs, bows,
   garden) is untouched before sending.
3. **Counts and placement are never left to an AI image model.** It changes counts,
   stacks items on top of each other and swaps hats/bottles. Tables and settings are
   built in **Blender** (section 4). AI is for people, textures, landscaping.
4. **Real proportions.** Use the real sizes in section 3. If something does not fit,
   change the furniture size (wider table, chairs out), never shrink our items.
5. Stills before video. Show stills; spend on video only after she approves them.
6. Keep: «مشهد تمثيلي» label, colourful logo with no white box, real customer names
   replaced (Ep01 child name = **Muhaira**), Arab-looking children.

7. **The old Ep01 pilot is dead (owner, 6 Dec night: «انسى التصميم القديم نهائيا»).**
   Never use the first pilot reel, its venue (Burj view / old villa), the black abaya,
   the daraa/mint look, or any image made before the approved plan. Only files in
   `raw/originals/ep01_pink_bow/` exist for this episode.

## 1. Episode pipeline
1. Theme brief → collect her REAL photos/videos of that theme's items (blur real names).
2. **Venue aerial (camera 1)**: villa as background only (nothing on its steps), ~2 m
   light-marble strip beside the villa, then a long planted border (tropical bed like
   bird-of-paradise + cordyline + clipped shrubs) with ornamental coconut palms without
   fruit, tall, upright, ordered and modern. No wall/fence. No European cypress, no date
   palms, no banana (looks fake).
3. Place items in the approved layout (section 2), with real sizes.
4. Tables in Blender (section 4), composited onto the aerial.
5. Characters in their latest approved outfits, shot INSIDE the approved decor
   (cameras 2–5). Show stills.
6. Video: animate approved stills, lipsync, ffmpeg edit, captions, label, end card.

## 2. Approved layout (Ep01, reuse for new themes unless told)
- Main stand (2 m) centred under the villa; popcorn + cotton candy stands left;
  bubble house (4×4×4 m) right with the bounce castle (4×4×4 m) below it.
- Castle balloon garland: slim, on the castle itself, from the top of the front wall
  climbing the left tower diagonally. White bottom → hot pink middle → light pink top.
  Nothing on the grass, no gap.
- Two tables below the stand; big satin bow with long tail: bottom-left corner of the
  left table, bottom-right corner of the right table. Entrance easel at the bottom.

## 3. Our real items and sizes
| Item | Real spec |
|---|---|
| Kids table | rectangular, white cloth; 4 chairs each side + 1 each end (10). Ep01 final: 180 × 108 cm so A3 mats stay on the table; chairs 1 cm off the table edge |
| Runner | narrow pink/white stripes, centre |
| Centrepiece | balloon cluster: pink bottom, white middle, pink top |
| Placemat | **A3 = 42 × 29.7 cm**, printed design per theme (Ep01: `items/placemat_A3_design.jpg`) |
| Plate | pink round ~18 cm, pink paper bow on top (`items/plate_paper_bow.png`), wooden fork + spoon |
| Hat | pink cone ~15 cm, small ribbon bow on the tip — stands on the runner |
| Water | small clear bottle (~15 cm), **pink cap** — on the placemat |
| Main stand | white arches, rainbow arch, giant dusty-pink bow, name sign, bow panel, garland white/light pink/deep pink, white fluted column + two-tier cake; light-pink fabric only behind the opening, stand stays WHITE |
| Popcorn sign | "POPCORN / A PARTY IN EVERY POP!" |
| Easel (entrance stand) | REAL one only: `items/entrance_easel_REAL_ref.jpg`. Natural light-wood easel, white board with a pink bow drawing, black script "Welcome To" + "<Name>'s", small spaced caps "BIRTHDAY PARTY", big puffy blush satin bow on top with long tails to the grass. NOT a white easel with gold text (plate_c5a is wrong, owner 7 Dec) |

**Table setting plan (owner's drawing, `tables/table_layout_plan_owner.pdf`)**
- 4 A3 mats along each long side, long edge on the table edge; all 4 start on the
  same top line and end on the same bottom line.
- 1 mat centred at each end, aligned with the side rows, < 1 cm gap to its neighbours.
- On each mat: plate + paper bow + cutlery; water bottle on the mat (grey circle).
- Hats on the runner (purple circles): 3 at the top end, 2 beside the balloons on
  each side, 2 more lower down, 3 at the bottom end; each hat centred on its mat's row.

## 4. Blender table method (tools in `raw/originals/ep01_pink_bow/tools/`)
- Blender 4.2 LTS headless (`/opt/blender/...`; download from download.blender.org).
- `scene.py`: builds mats (A3 textured), plates (lathe), paper bow (alpha plane),
  cutlery, bottles (glass + pink cap + label), hats (cones + ribbon), shadow catcher,
  soft sun. Renders two layers: back items and front items (for the balloon overlap).
  Args: `{"W":108,"L":180,"cluster_y":111,"out":"rL","res":[1600,2430],"samples":40,"oscale":1.9}`
- `comp.py` / `run_comp.py`: perspective-warps the render onto the table corners in
  the bare table photo, keeps the balloon cluster and the big satin bow in front,
  light grade + grain so it sits in the photo.
- Preview at 600×911 / 12 samples first (~20 s), then full (~4 min per table).
- Paste both tables back into the aerial table box, then restore the castle region
  from the approved aerial.

## 5. Approved Ep01 library — `raw/originals/ep01_pink_bow/`
- `venue/aerial_FINAL_v32.jpg`: camera-1 master (latest, tables in).
- `venue/aerial_base_no_table_items_v26.jpg`: same without table items.
- `tables/*`: bare tables, final tables, owner layout PDF.
- `characters/umw_party_look.jpg`: Um Wadeema, brown hair, pink satin dress + blush
  crystal organza abaya + Lady Dior bag.
- `characters/mahra_and_daughter_party_look.jpg`: Mahra, black hair, blush ruffle
  dress, pink Chanel bag; daughter: pink sequin dress, straight bangs, open hair.
- Cutouts of both for placing them INTO the approved venue.
- `items/*`: placemat design, paper bow, her real table photo.
- `plan/party_plan_with_cameras.jpg`: the APPROVED party plan with the 5 camera
  positions: 1 whole party · 2 Um Wadeema between the tables · 3 Mahra + daughter at
  the main stand · 4 bubble house + castle · 5 entrance easel. Every shot follows it.
- `kids/kids_in_bubble_house_APPROVED.jpg`: approved kids (Arab faces): girl in a
  milky-pink halter satin dress with small white bows, girl in pink long-sleeve satin
  with a pearl collar and big pearl bow at the waist, boy in white shirt + pink bow tie.
- `venue/main_stand_UPDATED_APPROVED.jpg`: THE approved main stand (owner, 7 Dec): small blush-pink
  two-tier pearl cake, fluted column the same width as the cake, round white floor platform,
  light-pink fabric only behind the opening. The old grey drip cake with candles is retired.
- `plan/garden_border_ref_IMG_3620.png`: owner's reference for the long planted border
  beside the villa with coconut palms between (still to apply to the aerial).
- Character shots are built FROM these files (decor + plan + kids), never from a
  generic "pink party" prompt.

## 6. Mistakes already made (don't repeat)
- Rebuilt the whole aerial to fix one thing → moved stands, recoloured the white stand,
  broke the castle and tables.
- Let the AI place table items → 3 chairs instead of 4, hats OR water instead of both,
  items stacked, mats smaller at the ends, mats hanging off the table.
- Used the old pilot (old venue, black abaya, daraa) when asked for the video.
- Forest / walls / cypress / date palms / fake bananas beside the villa.
- Used an AI-drawn easel (white, gold text) instead of her real entrance stand → always
  build the easel from `items/entrance_easel_REAL_ref.jpg`.
- Owner notes for character shots (7 Dec): Um Wadeema's abaya has tiny crystals that must
  sparkle a little; close shots, but the villa STAYS in the background (lower part
  visible, top cut by the frame) — never remove it; Mahra greets her
  with a Gulf greeting (hug + cheek kisses) when she arrives.
