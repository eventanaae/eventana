# Eventana cloud: map of the `stories-media` branch

Written 8 Dec 2026 (cloud clean-up). Read this to find where something lives.
`raw/RULES.md` is still the single source for rules; this file only says where things are.

There are **two stores**:

1. **This git branch** (`stories-media`): media, the photo library, stories, the story engine, older office notes.
   The whole `public/` folder is served at https://eventana-stories-media.onrender.com (publish dir `public`).
2. **The team files API** (`GET https://eventana-api.onrender.com/api/team/files?prefix=raw/`, read one with `?path=`):
   text files the AI employees save from 30 Nov on (daily logs, strategies, executive reports). These are **newer than git**.
   When the same path exists in both, the API copy is the live one for text written after 30 Nov (see "Known overlaps" below).

## Served (never move or rename: the URLs are posted and used by the API)

| Path | What | Who uses it |
|---|---|---|
| `public/s/<YYYY-MM-DD>/01..10.jpg` | Daily Instagram stories, 10 a day | Stories job (Mahra), Instagram posting, production stock check (`ls public/s/<date>`) |
| `public/reels/` | Published / ready reels (`eventana_<id>.mp4` + thumbs) | Ads (Hamdan), content, production reel buffer |
| `public/library/themes/` | Web copy of real party photos per theme | Sheikha's customer replies (`THEME_PHOTO_BASE` in the API) |
| `public/gifts/jadwal/` | Gift images | Served links |
| `public/index.html` | Site index | Static site |

## Team files read by jobs (keep in place)

| Path | What | Who uses it |
|---|---|---|
| `raw/RULES.md` | Owner rules, newest wins; synced to `/api/team/rules` | Everyone, read last before acting |
| `raw/HANDOVER.md` | Handover to the main chat (28 Nov) | Main chat |
| `raw/library/` | Cloud photo/brand library (see `raw/library/README.md`) | Content, production, ads |
| `raw/library/themes/themes/<theme>/` | 246 real party setup photos, 37 themes | Story 1 / reels must start from these (production skill) |
| `raw/library/themes/USED.md` | Register of used photos (no repeat within 60 days) | Production, Majid. **Also exists in the API, with different lines: merge pending** |
| `raw/library/ai-approved/` | Curated copy of the approved Ep01 library + published reels | Originals, content |
| `raw/originals/ep01_pink_bow/` | Approved Eventana Originals Ep01 library (venue, tables, characters, kids, items, plan, shots, tools) | eventana-originals skill |
| `raw/skills/eventana-originals/` | The only repo copy of the eventana-originals user skill | Originals |
| `raw/office/stories/engine/` | Story generator (`make_stories.py`, day specs, photo maps, Tajawal fonts) | Stories job; rebuild days with it |
| `raw/office/stories/plan-*.md` | Story plan for a week (referenced by its day spec) | Stories job |
| `raw/office/updates/<date>.md` | Daily team log (up to 7 Dec in git; 30 Nov on is in the API) | Every agent appends; Rashid, Shamma |
| `raw/office/prompts/` | Copies of Sheikha's and Shamma's live prompts + backups | Secretary, team skill |
| `raw/office/executive/` | Executive reviews (`org_ops_review.md` §A4/A5.3) | Rashid (eventana-executive) |
| `raw/office/audit/2026-11-30/` | Full audit: per-employee files, marketing calendar, registers | Executive, followup, reviewer, secretary, ads, content skills |
| `raw/office/audit/2026-11-28*` | First audit (history; linked from executive and recovery docs) | Reference |
| `raw/office/ads/` | Ads baseline (git copy 28 Nov; newer one in the API) | Hamdan |
| `raw/office/content/` | Weekly content plans, music register, reels research | Maitha, content skill |
| `raw/office/hr/` | Recruitment research | eventana-recruitment |
| `raw/office/finance/` | Finance records | Khalifa |
| `raw/office/khalifa/`, `directives/`, `recovery/`, `website/`, `kpi/` | Dated reports from late Nov | Reference (RULES links the recovery plan) |
| `raw/office/TASKS_FOR_MAIN_CHAT.md` | Scheduled jobs list (named in the API code) | Main chat, Systems |
| `raw/office/index.html` + `raw/office/img/` | Virtual office page backup (the live page is a claude.ai artifact) | Owner's office |
| `raw/office/ops_guide.md`, `sheikha_master_prompt.md` | Mirrors of prompts in the API code | Sheikha, Shamma |
| `raw/office/marsha_introduced.md`, `sultan_inbox.md`, `sultan_laptop_orders.md`, `hessa_playbook.md`, `hessa_sent.md`, `marsha_brief_paused.patch`, `owner_notes.md`, `sheikha_asked.md`, `story_lessons.md`, `quotes_2026-12-05.md` | Working notes named in RULES, HANDOVER, skills or logs | The named employee |
| `raw/team/` | Brand voice (`eventana_voice.md`), inventories, owner messages, WhatsApp teaching text | Content skill, team |

## Media working folders

| Path | What |
|---|---|
| `raw/garden/` | Garden reel assets; `render3.py` is the reference renderer (production + ads skills); final Mickey v3 files kept (RULES 26 Nov) |
| `raw/mickey_party/` | Real Mickey party photos (production skill) |
| `raw/footage/<date>/` | Real footage drop folder (empty so far) |
| `raw/eventana_ai/` | 14 AI (Kling) clips used in g20/m21. They are AI, not real footage |
| `raw/uranus/` | Uranus reel: final `eventana_uranus_v3.mp4` + source clips and audio |
| `raw/reels/2026-12-05_gold/` | Gold reel project, final v5, QA v5, strategy, caption |

## Archive (`raw/archive/<YYYY-MM>/…`)

Old, duplicate or superseded files, moved (never deleted) with their path under `raw/` kept:
`raw/X/Y` → `raw/archive/<month of last change>/X/Y`. Nothing in here is read by a job.

| Archived | Why |
|---|---|
| `2026-11/office/index_2d.html`, `index_v13.html`, `index_v17.html`, `index_css3d.html`, `index_all_businesses.html` | Old virtual-office page versions; the live one is `raw/office/index.html` (audit 30 Nov, S13) |
| `2026-11/office/sheet_2026-11-28.jpg`, `instagram_routines_for_owner.md` | One-off image and one-off paste text from late Nov; nothing references them |
| `2026-11/garden/eventana_garden_reel.mp4`, `_v2.mp4`, `render.py`, `render2.py`, `render_paid.py` | Drafts superseded by v3 / `render3.py`; the no-character paid version was discarded (RULES 26 Nov) |
| `2026-11/uranus/draft_part1.mp4`, `eventana_uranus.mp4`, `eventana_uranus_v2f.mp4` | Drafts superseded by `eventana_uranus_v3.mp4` |
| `2026-12/reels/2026-12-05_gold/qa_v1..v4.md` | QA of drafts; `qa_v5.md` (final) stays |
| `2026-11/skills/*` (14 skills) | 27 Nov copies; the live skills are in `.claude/skills/` on `main` |
| `main_chat_2026-11.md` | Old main chat transcript (left at its old path, HANDOVER links it) |

## Known overlaps (do not "fix" by deleting)

- `raw/library/ai-approved/originals_ep01_pink_bow/` and `raw/originals/ep01_pink_bow/` hold the same files (both are kept: library copy + working copy).
- `public/library/themes/` is the served copy of `raw/library/themes/themes/`.
- `public/reels/eventana_n27_garden.mp4` = `raw/garden/eventana_garden_reel_v3_hookB.mp4` = `raw/library/ai-approved/published_reels/…`.
- Same path in git and the API with different text: `raw/library/themes/USED.md`, `raw/office/ads/baseline.md`, `raw/office/updates/2026-11-30 … 2026-12-07.md`. They need a merge (union of lines), not a choice of one side.
