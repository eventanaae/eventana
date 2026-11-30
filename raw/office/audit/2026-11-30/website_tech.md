# Website and technology audit (directive §15)
**Owner:** «ذياب» (website + QA), with «سلطان» (systems) for Render and integrations. **Tested:** 30 Nov 2026, 06:00–07:00 UTC (10:00–11:00 Dubai), read-only.
**Builds on:** `raw/office/website/2026-11-29_dhiab_website_audit.md` (the 29 Nov audit; not repeated, only re-verified). **Code:** `eventanaae/eventana` main @ `c98cafea` (`/health` commit).

No payment was made, no order created and no message sent. Customer data was not copied.

## للمالكة (مختصر)
- ✅ الموقع والدفع شغالين اليوم: الأسعار صح، وكود الخصم يشتغل، والإمارة اللي ما نخدمها تنرفض.
- ❌ في غلط في النظام من أمس الساعة ١١ بالليل: رسالة «شو ناقص» حق يوم الاثنين ما بتطلع للفريق اليوم إلا إذا نزل التصليح قبل الساعة ١٢ الظهر. التصليح جاهز، بس ينتظر أحد ينزله.
- ⚠️ من أصل ١٠ تصليحات اقترحها ذياب أمس، خلص منها ٢ بس. أهمها: زر الرجوع في التلفون للحين يطلّع الزبونة من الموقع.
- ⚠️ رسايل تابي وقوقل وتمارا اللي انكتبت أمس ما انرسلت لأحد.

---

## 1. Live site and booking journey (API level, no payment)
| # | Check | Result | Evidence |
|---|---|---|---|
| T1 | Home `/` | ✅ 200, 0.35 s, 26.6 KB | `curl` |
| T2 | Landing `/kids-birthday/` | ✅ 200, 0.59 s, 30.5 KB (own page) | `curl` |
| T3 | Ops `ops.eventanauae.com` | ✅ 200, 0.44 s | `curl` |
| T4 | API `/health` | ✅ 200. database ok, Stripe live, Tamara live, **Tabby sandbox**, Ziina disabled, `acceptsRealPayments: true`, `simulatedPaymentsAllowed: false` | `/health` |
| T5 | Catalogue | ✅ 9 packages (Golden 5,999 · Spa 5,999 · Summer 4,999 · Silver 4,799 · Teddy 3,899 · Bronze 3,599 · Twinkle 3,500 · Movie Night 2,199 · Gender Reveal 1,999), 50 themes, 63 services, 9 zones (Al Gharbia without a fee). Customer payment methods: Card/Apple Pay and Tamara only | `/api/catalogue` |
| T6 | Quote: Golden, Dubai, 20 Dec, 16:00, 20 kids, castle Lime | ✅ 5,999 + delivery 280 = **6,279**, no problems | `POST /api/quote` |
| T7 | Negative quote: Golden, Al Gharbia, tomorrow, 23:00 | ✅ refused with `too_soon`, `not_serviced`, `end_after_midnight`; `bookable: false` | `POST /api/quote` |
| T8 | Promo WELCOME10 on AED 3,000 | ✅ −300 | `POST /api/promo/check` |
| T9 | Promo WELCOME10 on AED 1,500 | ✅ refused, "Spend at least AED 2000" | same |
| T10 | Promo with the Golden cart | ✅ promo 599.90 (10% of the package, delivery excluded), total 5,679.10, no stacking | same, `final` |
| T11 | Invalid code / empty code | ✅ "This code isn't valid" / 400 `invalid_request` | same |
| T12 | Promo brute-force guard | ✅ 25 requests a minute per IP (`public.ts:211`); 8 test calls stayed under it | code |
| T13 | Start times | ✅ 15:00–20:00 allowed (4 h, midnight cut-off) | `/api/start-times` |
| T14 | Social proof | ✅ overall 4.5 from 37; per package Silver 5.0 (2), Bronze 3.8 (6), Golden 4.0 (3), **Spa 3.0 (1)** | `/api/social-proof` |
| T15 | CI on main | ✅ QA green, latest push 06:32Z | `gh run list` |

**Not testable from here:** the browser journey itself (mobile Back button, rendering, the Pay step UI). Those were verified from code (§3).

## 2. Production errors (Render logs, srv-d9uesf0n74is73dkdef0, read-only)
| # | Error | Since | Frequency | Impact | Status |
|---|---|---|---|---|---|
| E1 | `[team-reminder] failed: error: syntax error at or near "day"` | 29 Nov 19:18Z (first seen) | every 5 min | `staffRelay.ts:67` and `:166` use a bare `day` column label, which Postgres rejects (reproduced read-only: the same SELECT fails, and with `AS day` it returns `2026-11-30`). The Monday 10:00–12:00 "what's missing" ask, the Tuesday shopping lists and the day-off message (same promise chain, `reconcile.ts:371-380`) do not run. Introduced by PR #167 (29 Nov) | **Fix ready in PR #195** (green, opened 05:27Z by the daily Dhiab run), **not merged**: the Dhiab prompt still says "Do NOT merge (needs موافقة)", which contradicts RULES (28 Nov 22:20). Must be merged before 12:00 Dubai today |
| E2 | `[anthropic] … credit balance is too low` | 29 Nov 19:18Z | bursts | Sheikha and Shamma could not answer while it lasted | credit was restored (`ai_usage` has calls on 30 Nov); prevention: Sultan's error watch (skill, PR #197) |
| E3 | `[google-reviews] Google token endpoint 400 invalid_grant` | ≥ 29 Nov | every restart | new Google reviews are not read or answered | needs a Google sign-in in Ops; on Shamma's ask list since 29 Nov |
| E4 | 404s on `/api/health` and `/` of the API host | — | low | probes and crawlers hitting the API host | harmless; `/health` is the real path |

Log retrieval returned 503 ("log retrieval is currently unavailable") on a later CAPI-specific query, so CAPI send results could not be read from the logs today.

## 3. Recommendations that were made and never built (29 Nov audit, re-verified 30 Nov)
| Rec (29 Nov) | Status 30 Nov | Evidence |
|---|---|---|
| A1 E2E journey test green | ✅ done | PR #136; CI green |
| A4 «خلفية» removed from the site | ✅ done | `grep` = 0 in `apps/customer` |
| A3 Back button: `pushState`/`popstate` | ❌ not built | `App.tsx` has only `replaceState` (lines 329–449) |
| A2 Funnel events (view_item, whatsapp_click, begin_booking, checkout_step) + own `site_events` | ❌ not built | no such events in `apps/customer/src`; the only Pixel calls are `init` + `PageView` (`attribution.ts:177-178`) |
| WhatsApp links with a source code (W-HOME, W-PKG-…) | ❌ not built | — |
| A5 Security headers on the static services | ❌ not set | `curl -I /` today: only `x-content-type-options` |
| Slash 301s + soft 404 | ❌ not fixed | `/kids-birthday` and `/nonexistent-xyz` both return 200 with the 26,616-byte home page |
| "All emirates" wording | ❌ not fixed | `seo.json:181`, `:234` and 16 more lines; Al Gharbia is not served (T7) |
| Overall rating instead of thin per-package ratings | ❌ not fixed | `PackageDetail.tsx:65-70`; Spa shows 3.0 from 1 review (T14) |
| Error boundary + `/api/client-error` | ❌ not built | — |
| QA skill "Website management" section (§14 of the audit) | ❌ was never added → **added in PR #197** | skill diff |
| Baseline file `raw/office/website/baseline.md` | ❌ not created | the data was readable through `/api/team/query` from 29 Nov (PR #148) |

**Built: 2 of 12.** All of these are website changes that need no owner approval (RULES, 28 Nov 22:20).

## 4. Unsent support and provider emails
The 29 Nov audit §13 drafted the exact messages. `ai_team_notify_log` has **no** notification about Tabby, Tamara, Google or Meta since then, and the daily logs (`updates/2026-11-26…30.md`) have no Tabby line at all.
| # | Item | Drafted | Sent? | Who should send | Blocker |
|---|---|---|---|---|---|
| X1 | Tabby go-live (certification status + production keys) | 29 Nov §13 | ❌ | مطر through Marsha (Sheikha, one English task) | what Tabby asked is on the laptop (order #4, open since 27 Nov) |
| X2 | Tamara sandbox token regeneration + app-directory listing | 29 Nov §13 | ❌ | سلطان through Marsha | owner task #7 still in progress |
| X3 | Meta business verification (licence upload) | 29 Nov §13; laptop order #3 | ❌ | سلطان | laptop; `meta-status` today: `not_verified` |
| X4 | Google Business Profile hours (shows 09:00–24:00, real 10:00–22:00) | 29 Nov §13, pending since Sep | ❌ | Marsha (one English task) | none |
| X5 | Meta CAPI test event | 29 Nov §13 | ❌ | ذياب / سلطان | needs Events Manager access |
| X8 | Instagram DM permission in Windsor | 29 Nov §13 | ❌ | سلطان | needs a login |

Marsha gets one task at a time (RULES), so the order should be X4 (no blocker, 2 minutes), then X1, then X2.

## 5. SEO
- ✅ `robots.txt` 200 (search engines and AI crawlers allowed), `sitemap.xml` 200, prerendered landing pages with their own HTML (T2), canonical with the trailing slash, FAQ JSON-LD (29 Nov audit §11).
- ❌ Soft 404s and no-slash duplicates (§3). Every typo URL is indexable as a copy of the home page.
- ❌ "All emirates covered" on 18 lines of `apps/customer/src/seo.json`, while the same file's FAQ (line 137) correctly says Al Gharbia isn't served. That's a self-contradiction on the same page.
- ⚠️ No Search Console numbers in the team's hands: no impressions or clicks baseline for the 20 landing pages (29 Nov audit §3 "No baseline yet"; still none).
- Proposal: a monthly landing-page refresh (in the QA skill since 26 Nov, never scheduled). First run on 1 Dec together with the wording fix.

## 6. Analytics and tracking
| Layer | State | Evidence |
|---|---|---|
| GA4 `G-05J3Q7GLRP`, Google Ads `AW-18411511080`, Meta Pixel `1218177689847042` | configured; page load, checkout hand-off and purchase only | 29 Nov audit §0.2; Pixel calls `attribution.ts:177-178` |
| Own visits | `site_visits`: Sep 640, Oct 862, **Nov 2,628** visitor-days | [DB] |
| Website funnel (Nov) | 2,628 visitor-days → 6 booking orders (3 paid, 1 partially refunded, 3 cancelled) → **conversion ≈ 0.11%** | `orders` (source null, kind booking) |
| WhatsApp leads | Nov 145 new; 15 linked to a booking; 6 with an ad click id (`ctwa_clid`) | `whatsapp_leads` |
| Meta CAPI (server) | Purchase sent from the payment webhook and, since PR #175, from hand-made bookings (`manualAttribution.ts`) | code |
| **META_WABA_ID missing** | `metaCapi.ts:116-118`: without it, a booking that came from a click-to-WhatsApp ad is not sent as a `business_messaging` event with its `ctwa_clid`, so Meta can't credit the ad | code; PR #175 notes "when the WABA id is set" |
| **Which WABA** | `/api/team/meta-status` lists WABA `1422442143139962` with **4077** (Cloud API) and 0777 as `PENDING`. 0777, the number all ads go to, runs on 360dialog. Setting META_WABA_ID to 1422442143139962 would attach 0777's ad clicks to the wrong account. The value must be the WABA id shown in the 360dialog hub for 0777 | `meta-status` |
| **Mislabelled offline events (fixed in PR #197)** | without the WABA id, hand-made bookings went to Meta as `action_source: 'website'` with no user agent and no URL; Meta requires `client_user_agent` for website events. Now sent as `chat` | `metaCapi.ts`, PR #197 |

## 7. Security
**Committed-secret scan** of the main worktree (file names only, values never printed). Patterns: Stripe live/test keys, AWS keys, Google API keys, Slack, GitHub PATs, private keys, Meta tokens, Anthropic keys, Resend keys, webhook secrets, JWTs; plus `.env`, `*.pem`, `*.key` and secret-named files.
| File | Finding | Verdict |
|---|---|---|
| `apps/customer/public/hatta.html`, `apps/customer/public/hatta-festival.html`, `apps/customer/public/hatta-festival/index.html` | token-like strings | **false positive**: all inside the 19 base64 `data:` images; 0 matches after stripping them |
| `apps/customer/ios-config/GoogleService-Info.plist`, `apps/dashboard/ios-config/GoogleService-Info.plist` | Firebase/Google API key | public by design in a mobile config; check it is restricted to the bundle ids in Google Cloud |
| `apps/customer/.env.production`, `apps/dashboard/.env.production` | only `VITE_API_HOST` (public hostname); the dashboard file explicitly keeps `VITE_STAFF_TOKEN` out | OK |
| `.env.example` | template | OK |
| `/api/catalogue` → `mapsKey` | Google Maps browser key served publicly | normal for Maps JS; it must be HTTP-referrer-restricted to eventanauae.com (not verifiable from here) |

**Git history (not re-scanned; known):** the Tamara sandbox token was in history (owner task #7, in progress since 28 Nov: "removed from the files, must be regenerated in the Tamara dashboard"); `.claude/settings.local.json` was untracked in PR #132. Rotation of the 360dialog webhook token (task #6/#20) waits for "the first customer message with the new token", but **253 inbound 0777 messages** have arrived since 28 Nov 20:00Z [DB], so the old token can now be removed and the task closed.

**Headers:** only `x-content-type-options` on the customer site (`curl -I`). HSTS, CSP (report-only first), `X-Frame-Options`/`frame-ancestors`, `Referrer-Policy` and `Permissions-Policy` are missing because the Render static services were created by hand, not from `render.yaml` (29 Nov audit §1.9).

## 8. Tech register (actions)
| # | Action | Owner | Approval | Deadline | Verify by |
|---|---|---|---|---|---|
| TR-01 | Merge PR #195 (Monday/Tuesday shopping SQL) | main chat / ذياب | none (RULES) | **before 12:00 Dubai 30 Nov** | E1 gone from the logs; `app_kv` has `monday_shopping_2026-11-30` |
| TR-02 | Merge PR #197 (skills + CAPI `chat` source) after review | Saeed review → merge | none | 1 Dec | CI green |
| TR-03 | Fix the Dhiab daily prompt: remove "Do NOT merge (needs موافقة)" and the old branch name | main chat (scheduler) | none | 1 Dec | prompt text |
| TR-04 | History navigation (A3) | ذياب | none | 3 Dec | Back from checkout step 3 returns to step 2 on a phone |
| TR-05 | Funnel events + WhatsApp source codes (A2) | ذياب | none | 5 Dec | events in GA4 DebugView; codes visible in 0777 chats |
| TR-06 | Slash 301s, soft-404 noindex, security headers on Render | سلطان (dashboard) + ذياب (values) | none | 5 Dec | `curl -I`; `/kids-birthday` → 301 |
| TR-07 | "All emirates" → "All emirates except Al Gharbia" | ذياب | none | 2 Dec | grep = 0 |
| TR-08 | Business rating on PackageDetail until a package has ≥ 10 reviews | ذياب | none | 3 Dec | Spa no longer shows 3.0 |
| TR-09 | Error boundary + rate-limited `/api/client-error` | ذياب | none | 7 Dec | a forced render error shows a friendly screen and logs a row |
| TR-10 | Set META_WABA_ID to **0777's** WABA from the 360dialog hub, then send one Meta test event | سلطان | none (config, no customer impact) | 5 Dec | Events Manager shows a business_messaging event |
| TR-11 | Send X4 (Google hours), then X1 (Tabby), then X2 (Tamara) through Sheikha, one at a time | مطر / سلطان | none | X4 1 Dec | Marsha's "done" |
| TR-12 | Close task #6/#20: remove the old 0777 webhook token | سلطان | none | 1 Dec | inbound still arriving after removal |
| TR-13 | SQL smoke check in review: every new raw SQL query is run once read-only via `/api/team/query` before merge | ذياب / سعيد | none | from now | added to the QA and systems skills (PR #197) |
| TR-14 | Website baseline file with the Nov numbers in §6 | ذياب | none | 1 Dec | `raw/office/website/baseline.md` exists |
