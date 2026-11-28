# Every daily/weekly Eventana task (for the main chat) — 28 Nov 2026
Owner (28 Nov, 22:10): «ابغي كل المهام اليومية تنتقل للمحادثة الأساسية». Below is every Eventana scheduled task. Each one's FULL prompt is stored on the account: read it with `get_trigger <id>` (exact text, nothing lost). They all still fire into the OLD chat (session_01RpnLCvGnFFjpdTAksJQmm8) today.

## Memory rule (owner, 28 Nov): tasks live in memory, not in a chat
Every task prompt must START by reading the memory (git pull stories-media; raw/RULES.md «CURRENT STATE»; yesterday's and today's raw/office/updates/; the agent's own files, e.g. stories lessons, ads baseline, hessa_playbook.md) and END by writing what it did and learned back into those files and pushing. No task may depend on anything kept only inside a chat.

## How to move them (do it in this order, nothing may be lost)
1. A chat with computer access can't receive scheduled runs (persistent_session_requires_trusted_device). So recreate each one as a FRESH-SESSION task: `create_trigger` with the same name, schedule and prompt, `create_new_session_on_fire: true`.
2. Fresh sessions don't have the office key (`/root/.office_sync_key` exists only in the old chat's container). First make a NEW office key: generate it in your container, add its SHA-256 to the accepted keys in `apps/api/src/routes/teamStatus.ts` (PR, merge), then save the key value as a Network secret on the Default environment (host `eventana-api.onrender.com`, header `x-report-key`) with `request_credential` — the owner pastes it there; it never goes in chat. In each prompt replace «header x-report-key from /root/.office_sync_key» with «send header x-report-key: x (the proxy adds the real key)».
3. Fresh sessions start in a new container: each prompt must `git clone`/fetch the eventana repo and the `stories-media` branch itself (paths like /home/user/sm won't exist).
4. Test ONE task with fire_trigger, check it worked, then do the rest.
5. Only after each new task exists and works: `update_trigger enabled=false` on the old one. Never delete first.
6. Write the new ids here and in raw/HANDOVER.md, push.

## The tasks (Dubai time)
| Old id | Name | When | Who |
|---|---|---|---|
| trig_01U438wKNivBKcS9NQNRT1GX | نشر ستوريات إيفنتانا ١٠ الصبح | daily 10:00 (till 3 Dec) | مهرة |
| trig_01PJBsWxbGeUkGaHtYYdGFPL | ستوريات إيفنتانا الليلية (analysis + build tomorrow) | daily 22:37 (till 3 Dec) | مهرة |
| trig_01Mrk9TjsqqH9XvmATtgs5xM | ريل إيفنتانا اليومي (review + one reel, post 20:00) | daily 13:23 | كفو + سعيد |
| trig_01Epoj3D93tq19tX5aL4XPjj | حمدان: مراجعة الإعلانات اليومية | daily 11:17 | حمدان |
| trig_01JqWVyfA6Btmh1hk6ia4MkE | حمدان: تقرير الإعلانات الأسبوعي | Thu 12:43 | حمدان |
| trig_01QfBKiPQJjFpFYyU7iCJn3x | حمدان: خطة التحسين الشهرية | 1st 10:22 | حمدان |
| trig_01QqEymKyb9K7prs2XtGxoLP | ميزانية ديسمبر ٢٠٠٠ درهم | once 1 Dec 09:13 | حمدان |
| trig_014b2KLr2GLCMDufs1PScjAB | حصة: متابعة الزباين اليومية (learning first) | daily 11:52 | حصة |
| trig_011qfC8GDwU16Vu3hFydjGUG | مايد: قائمة لقطات الحفلات | daily 12:47 | مايد |
| trig_01AQzB5sP5yCHHCvx6WYUehh | ذياب: فحص الموقع اليومي | daily 09:23 | ذياب |
| trig_01Y25P2K7pL5x6UEvYzU1Scb | ميثا: أفكار المحتوى الأسبوعية | Sat 13:17 | ميثا |
| trig_0119f8AXfwzjTSMZH73RRjP2 | خليفة: تقرير الربح الأسبوعي | Thu 13:13 | خليفة |
| trig_01Ku6vHpxyCBnjzgTxfsBbyy | مطر: الشركات وتابي الأسبوعي | Mon 12:27 | مطر |
| trig_01BvApyB3tEQ6jc1RUnfPLj1 | نوف: أفكار الخدمات الشهرية | 3rd 12:37 | نوف |
| trig_01Ntg3NKHcRkURg1VcWj5yuU | سلطان: يشيك توثيق ميتا كل يوم | daily 10:47 | سلطان |
| trig_0175tzabs7gp4sWfMkvn5dmx | سلطان: فحص الثغرات الأسبوعي | Wed 11:37 | سلطان |
| trig_017Xkuz8kdsY5edRbVQtDzqE | متابعة توثيق ميتا وربط 0777 | once 11 Dec 11:23 | سلطان |
| trig_018JLU3W8mHKj1sYf9ZWqEho | شيخة: طلبات سلطان لمارشا + sync RULES.md to the API | hourly 10:13–22:13 | شيخة |
| trig_01VuoDgi3Ht9VAFR8JGeTZww | تذكير السكرتيرة قبل الاجتماع (+ office sync, Sheikha↔Marsha) | daily 17:12 | شمّا + شيخة |
| trig_01Dcb95CXbyop4EQzLAxa6Ao | تحديث السكرتيرة اليومي (5:30 meeting) | daily 17:25 | شمّا |
| trig_01Xfi5JZxiUM4R7iZG34cc3p | شمّا: شغل التيم اليوم (WhatsApp to the owner) | daily 21:07 | شمّا |

Not Eventana (leave alone): مذاكرتي reels 16:28 / 20:57 (fresh sessions already), كفو ونص weekly (another chat).

Also running inside the API itself (no move needed): Sheikha's 11:00 open-designs list and 22:00 tomorrow's-parties brief to Marsha, Marsha reminders, booking lifecycle emails/WhatsApp.

## Status from the main chat (28 Nov, 22:20 Dubai)
- 0777 / 360dialog: DONE. API key saved on the Default environment (Network secret), webhook = our /api/webhooks/360dialog/<token> route, token SHA matches the code. Nothing left to link.
- Office key: the new key is live in the API (PR #116). Saving it as a Network secret (host eventana-api.onrender.com, header x-report-key) was refused on the form the first time, so the owner needs to allow it once. Until then fresh-session tasks can't call the team API.
- BLOCKER for the move: fresh-session tasks created from a chat get NO connectors (Windsor, Render, QuickBooks…), because the account doesn't allow the connectors setting. Tasks that need Windsor/Render/QuickBooks (stories, reel, Hamdan ×3, Hessa, Maitha, Dhiab, Shamma 21:07, Khalifa, Sultan gap audit) can only move if they're created from the claude.ai routines page, or they stay in the old chat.
- So: NO old task was disabled. Everything still runs in the old chat (session_01RpnLCvGnFFjpdTAksJQmm8). Never archive it.
- Can move once the office key is saved (no connector needed): Sheikha hourly, secretary 17:12 + 17:25, Majid, Sultan Meta check, 11 Dec Meta follow-up.
