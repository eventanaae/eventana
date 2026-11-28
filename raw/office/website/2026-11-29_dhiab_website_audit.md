# Eventana website: technical, conversion and growth audit
**Date:** 29 Nov 2026, 00:10 Dubai. **Author:** «ذياب» (website manager · full-stack · UX/CRO · analytics · technical SEO · QA).
**Mode:** read-only. No code was changed, nothing was committed or deployed. The only writes were a throw-away `vite build` into the session scratchpad (to measure the bundle) and this file.
**Builds on (not repeated):** `raw/office/audit/2026-11-28_virtual_office_audit.md` (Part 0, Appendix A §13), `raw/office/audit/2026-11-28_مراجعة_الأنظمة_والواتساب.md` (appendices dhiab_ops_dashboards, finance_ops_growth §3, marketing), `raw/RULES.md`, `raw/office/recovery/2026-11-29_recovery_plan.md`.

**Evidence labels used everywhere**
- **VERIFIED**: seen tonight in the code (`ev-work` main @ `b3a52ba2`), in the live site/API response, in the CI log, or in Render's service list. Each one names its source.
- **HYPOTHESIS**: inferred, plausible, not yet proven. Each one names the check that would prove or kill it.

**New fact for the team: the live site IS reachable from this cloud session tonight.** `curl https://eventanauae.com/` returned 200 at 20:05Z (the 28 Nov block was transient or proxy-side). Every "live" item below was read that way, read-only. The API commit serving prod is `e1e6162` (`/health`).

> RULES line 4 says the owner reads everything in Gulf Arabic. This English report is the team/technical copy. An Arabic owner summary is at §0.1; Shamma should send only that.

---

## 0. Executive summary

### 0.1 للمالكة (ملخص بسيط)
1. الموقع شغال، والدفع شغال: البطاقة/Apple Pay (Stripe) وتمارا «لايف». تابي للحين «تجريبي» بس.
2. التتبّع موجود (Google Analytics + إعلانات قوقل + بكسل ميتا)، بس ما يحسب ضغطة الواتساب ولا مين فتح الباقات. يعني ما نعرف الموقع كم يجيب حجوزات.
3. اختبار الموقع الأوتوماتيكي أحمر من ٢١ نوفمبر. السبب غلط في الاختبار نفسه، مب في الموقع. نصلحه هالأسبوع.
4. في الموقع للحين كلمة «خلفية» في أكثر من ٤٠ مكان (صفحات قوقل وأسماء الخدمات). نبدلها بـ«ستاند بالون رئيسي فخم».
5. زر «رجوع» في التلفون يطلّع الزبونة من الموقع كله بدل ما يرجعها خطوة. هذا يضيّع زباين.
6. صفحة كل باقة تعرض تقييمها بروحها: سبا ٣ نجوم (تقييم واحد)، برونز ٣.٨. نخليها تعرض التقييم العام ٤.٥ من ٣٦.
7. نوفمبر للحين: ٢٤ حجز و١٣٢,٦٨٩ درهم (من النظام). بس ما نعرف كم منهم جا من الموقع.
8. أول شي نسويه: نصلح الاختبار، نحسب ضغطات الواتساب، نصلح زر الرجوع، نبدل «خلفية». كلها بدون موافقة حسب قاعدتج.

### 0.2 The eight findings that matter most
1. **Payments are live and correctly gated (VERIFIED, `/health`):** Stripe `live`, Tamara `live`, Tabby `sandbox` (certification override `TABBY_QA_SANDBOX`, hidden behind a QA token), Ziina `disabled`, `acceptsRealPayments: true`, `simulatedPaymentsAllowed: false`. Customers see only "Card / Apple Pay" and Tamara (`/api/catalogue.paymentMethods`).
2. **All three ad/analytics tags are configured (VERIFIED, live bundle `index-CPiDiGvw.js`):** GA4 `G-05J3Q7GLRP`, Google Ads `AW-18411511080` with a purchase label, Meta Pixel `1218177689847042`. But they only see **page load, checkout hand-off and purchase**. Package views, WhatsApp clicks, wizard steps and in-app screens are invisible (§2).
3. **The CI "Customer E2E" failure is a test defect, not a site outage (VERIFIED, run 46138381100).** Line 54 is a race (castle colour clicked before it renders, so the CTA never says "theme"); when a retry gets past it, line 95 fails every time (its XPath picks the wrong `<div>` in `Build.tsx`). Barbie exists with photos live. PRs have been merged on type-check for 8 days with no journey guard.
4. **The app has no browser history (VERIFIED, `App.tsx:599` `go()` only calls `setScreen`; the file has `replaceState` and no `pushState`).** The phone's Back button leaves eventanauae.com from any step, the checkout included. This is the biggest UX leak found.
5. **Owner wording rules are broken on the public site (VERIFIED):** «خلفية» on 42 lines of `seo.json` (prerendered landing pages, FAQ JSON-LD), in the Arabic service names `serviceAr.ts:9,52-54` and `i18n.ts:846`. "All emirates / كل الإمارات" on 13 lines + the landing badge (`Landing.tsx:118`) while Al Gharbia is not served.
6. **Low per-package ratings are shown at the decision point (VERIFIED, `/api/social-proof` + `PackageDetail.tsx:65-70`):** Spa ⭐3.0 (1 review), Bronze ⭐3.8 (6), Golden ⭐4.0 (3), while the business average is ⭐4.5 from 36.
7. **Security headers in `render.yaml` are not applied (VERIFIED, `curl -I`):** live responses carry only `x-content-type-options`. No `X-Frame-Options`, `Referrer-Policy`, HSTS, CSP or `Permissions-Policy`. The Render services were created by hand, not from the blueprint, so the blueprint's headers/routes never applied.
8. **Technical-SEO duplicates (VERIFIED):** `/kids-birthday` (no slash) and any unknown path (`/nonexistent-page-xyz`) return **200 with the home page** (soft 404 + duplicate titles). Only `/<slug>/` serves the right landing page.

### 0.3 Top five actions (this week, no owner approval needed under RULES line 6)
| # | Action | Owner | Done when |
|---|---|---|---|
| A1 | Fix the E2E test (wait for the castle section; click by role; add `aria-label` to the Build "+" button) | ذياب | CI "Customer E2E" green on 2 consecutive daily runs |
| A2 | Add funnel events: `view_item` (package), `whatsapp_click` (with location), `begin_booking`, `checkout_step_n`, SPA `page_view` per screen; also into our own DB | ذياب | Events visible in GA4 DebugView + rows in our table |
| A3 | Add history navigation (`pushState`/`popstate`) so Back goes back one screen | ذياب | Manual test on Android + iPhone: Back from step 3 returns to step 2 |
| A4 | Replace «خلفية» → «ستاند بالون رئيسي فخم» and "All emirates" → "All emirates except Al Gharbia" (or list them) across `seo.json`, `serviceAr.ts`, `i18n.ts`, `Landing.tsx` | ذياب + سعيد review | `grep -c خلفية` = 0 in customer `src`; prerender rebuilt |
| A5 | Set security headers + 301s on the `eventana-customer` Render service (dashboard config) and show the overall rating instead of thin per-package ratings | ذياب (+ سلطان for Render dashboard) | `curl -I` shows the headers; `/kids-birthday` → 301 `/kids-birthday/` |

---

## 1. Website technical and business audit

### 1.1 What the site is (VERIFIED, code + Render)
- **Stack:** Vite 6 + React 18 SPA (`apps/customer`), prerendered landing pages (`scripts/prerender.mjs`, 20 pages + home, sitemap, robots, `llms.txt`). Served by Render static site `eventana-customer` (Starter plan) through Cloudflare (`server: cloudflare`, `cf-cache-status: HIT`, `s-maxage=300`).
- **API:** `eventana-api`, Render **Starter** web service in Frankfurt (does not sleep; the 50 s cold-start comment in `api.ts:69` is out of date). **No health-check path set** in Render (`healthCheckPath: ""`), although `/health` exists and `render.yaml` names it.
- **DB:** `eventana-db`, paid plan `0.1c-256mb`, 5 GB, disk autoscaling on, **no high availability, no read replica**.
- **Screens (one URL, state-routed):** Landing (search/desktop), Onboarding name gate, Home, Explore, PackageDetail, Themes/Custom theme, Build (BYO) + BuildIntake, MovieSelect, Checkout (6 steps), Payment/confirming, PayLink (manual WhatsApp offers), MyEvent, Profile, Shop + ShopCheckout, Assistant (AI), Designer, LeadForm, GuestFeedback, Terms, Privacy.

### 1.2 Booking flow (VERIFIED, code)
Home/Explore → PackageDetail (gallery, price with "was" price and % off, included items, castle colour if needed) → Themes (only kids themes **with photos**: 31 of 40 live) or custom theme (+AED 800 for kids) → Checkout wizard:
1. Who is the star (name/age, optional) · 2. Emirate + map pin or "pin later" · 3. Date + start time (24 h minimum lead, 72 h rush window +25%) · 4. Contact (guest allowed; account opt-in) · 5. Add-ons ("Add more items" round-trip keeps the package) · 6. Review, promo, points/credit, payment method, terms → Pay.

**Strengths (VERIFIED):** server-side quote and promo validation; idempotency key with duplicate-order recovery (`Checkout.tsx:568-582`); localised refusal reasons; draft + step persistence across the add-items round trip; optional backup phone (the old #1 stall reason removed); Arabic-digit input.

**Weaknesses:**
- No history (finding 0.2-4). **VERIFIED.**
- Phone first visits to `/` meet the **Onboarding name/birthday gate** before any product (`App.tsx:778`; "Skip for now" exists). **HYPOTHESIS:** costs first-visit engagement. Check: GA4 engagement rate on `/` for mobile vs desktop (desktop skips it).
- The wizard has 6 steps before Pay. Steps 1 and 5 are optional by design but still cost a screen each. **HYPOTHESIS** that merging 1 into 4 and making 5 skippable lifts step-6 reach. Needs step events (A2) first.

### 1.3 Payment flow (VERIFIED)
- Pay creates an `orders` row (`awaiting_payment`) and hands off to Stripe (embedded `clientSecret`) or a hosted redirect (Tamara). Confirmation is minted only by the webhook (`domain/confirm.ts`); the Payment screen polls and shows the order ref + WhatsApp after 60 s.
- Promo codes are refused with BNPL (owner rule, PR #100). Explore shows a BNPL badge only when a BNPL provider is live (`Explore.tsx:13`).
- **Stale code comments (low):** `Checkout.tsx:198-199` still says card/Apple Pay "settle through Ziina"; Ziina is retired (`config.ts:468`). Tidy when touching the file.
- **Tabby:** integrated, certification-sandbox only; live keys never issued (§13).

### 1.4 Package presentation (VERIFIED, live catalogue)
Nine packages live: Golden 5,999 · Spa 5,999 · Summer 4,999 · Silver 4,799 · Gender Teddy 3,899 · Bronze 3,599 · Gender Disney 3,500 · Movie 2,199 · Gender Reveal 1,999 (AED). Every card shows a struck "was" price and "% off" (`wasPriceFils`).
- **Risk (HYPOTHESIS, legal/brand):** a permanent "was" price on every package can read as a fake discount (UAE consumer-protection practice expects a real former price). Ask the owner whether the "was" price was ever charged; if not, change to "Save X vs separate items" with the BYO sum.
- Per-package ratings with n = 1–6 shown at the decision point (finding 0.2-6).
- No side-by-side comparison inside the app (the `compare-packages` landing page exists for SEO only).

### 1.5 Content and owner-rule compliance (VERIFIED)
| Rule (RULES.md) | Site state | Where |
|---|---|---|
| No «خلفية» → «ستاند بالون رئيسي فخم» | 42 lines in `seo.json`; service names «خلفية رئيسية صغيرة/متوسطة», «خلفية عملاقة»; `qb.decorSub` | `seo.json`, `serviceAr.ts:9,52-54`, `i18n.ts:846` |
| No cakes | Food "pancake" only (fine). English backdrop details list "one cake stand" / "three cake stands" | `packages/shared/src/catalogue.ts:163-165` (owner to confirm whether a cake stand counts) |
| Never "all Emirates" (no Al Gharbia) | "All emirates" badge on every landing page; «كل الإمارات» 13× | `Landing.tsx:118`, `seo.json` |
| Real themes | Themes title says "40 Themes with Photos"; live: 40 kids themes, **31 with photos** | `seo.json` page `party-themes-dubai` |
| Keep all customer chats forever (28 Nov) | Privacy page says non-booking WhatsApp enquiries are deleted after two years | `Privacy.tsx:68` |
| Opening hours 10:00–22:00 | `seo.json` note (3 Sep): Google Business Profile still shows 09:00–24:00 | external, §13 |

### 1.6 Navigation and IA
- No URL per screen (VERIFIED): a package or theme can't be shared as a link, analytics can't see screens, Back exits.
- WhatsApp is reachable only from Landing (hero + footer), the Assistant, the error screen and the slow-payment notice (VERIFIED `grep wa.me`). **No persistent WhatsApp entry inside Home / PackageDetail / Checkout.** Every `wa.me` link has **no prefilled text**, so a website chat can't be told apart from an ad or organic chat.

### 1.7 Performance (VERIFIED, local `vite build` of main = live hashes)
| Chunk | Raw | Gzip |
|---|---|---|
| `index` (app shell, includes the whole `seo.json`) | 253 kB | 65 kB |
| `react` | 143 kB | 46 kB |
| `i18n` (both languages) | 81 kB | 27 kB |
| **Initial JS total** | **477 kB** | **137 kB** |
Plus three Google font families (Fredoka, Quicksand, Sacramento) render-blocking from `fonts.googleapis.com`. Screens are lazy-loaded (good); Cloudinary images resized on URL (good).
- **Risks (HYPOTHESIS until measured):** `seo.json` (31 themes, 20 pages of AR+EN copy and FAQs) ships to every app visitor though only Landing needs it; ~27 kB gz of the language not in use; Sacramento used for a logo only. API in Frankfurt adds ~100–130 ms per call from the UAE (HYPOTHESIS; measure with a RUM `fetch` timing). **Measure first:** PageSpeed Insights / CrUX for `/` and `/kids-birthday/` (mobile) and GA4 `web_vitals` (add in A2).

### 1.8 Accessibility (VERIFIED counts, code)
- 44 clickable `<div>`s (castle colours, package items, theme cards, Build row text): not focusable, no role, invisible to screen readers.
- The Build "+" button and PackageDetail "‹" back button have no accessible name (also why the E2E test needs XPath).
- 160+ text styles at ≤ 11 px (e.g. 35 in `Checkout.tsx`), several in muted grey on pink: likely below WCAG AA contrast (HYPOTHESIS; check with axe).
- Good: `html lang/dir` follows the language toggle (`i18n.ts:38-39`); 59 `aria-label`s on inputs.

### 1.9 Security headers and hardening (VERIFIED, `curl -I`)
- Live: only `x-content-type-options: nosniff`. Missing: `Strict-Transport-Security`, `Content-Security-Policy` (start report-only), `X-Frame-Options`/`frame-ancestors`, `Referrer-Policy`, `Permissions-Policy` (geolocation is used by the map; allow `self` only).
- Root cause: services were created manually (Render list shows no blueprint link), so `render.yaml` headers/routes are documentation only. Set them in the Render dashboard (Headers + Redirects/Rewrites) for `eventana-customer` and `eventana-dashboard`.
- Already handled elsewhere (don't duplicate): webhook token redaction (PR #132), Tamara sandbox token rotation, report-key scope (recovery plan S1–S8).

### 1.10 Error handling (VERIFIED)
- Catalogue failure → friendly screen + retry + WhatsApp (`App.tsx:787-803`). Checkout errors mapped to localised reasons; network errors distinguished. Analytics wrapped in try/catch everywhere.
- **Gap:** no React error boundary around the screens (a render exception = white page). No client error reporting (no Sentry or `/api/client-error`). **Add both** (cheap; makes problems visible to Dhiab without the live browser).

---

## 2. Current conversion funnel: what is measured, where

| # | Stage | Measured today? | Where (VERIFIED) | What to add |
|---|---|---|---|---|
| 1 | Visit | **Yes** | GA4 `page_view` on load (`googleTag.ts`); Meta `PageView` (`attribution.ts`); own `site_visits` (one row per browser per day, `POST /api/track`, `public.ts:950`) → `GET /api/admin/web-funnel` (owner/manager) | Exclude CI/QA traffic (the daily E2E run counts as a visitor): send `?qa=1` and skip the ping |
| 1b | Source | **Partly** | `fbclid/gclid/gbraid/wbraid/utm_*` captured 90 days (`attribution.ts`) and stored on `orders.attribution` at checkout | Store attribution on the **visit** too (first touch), so non-buyers have a source |
| 2 | Package view | **No** | — | GA4 `view_item` + Meta `ViewContent` {item_id, price}; own `site_events(kind='view_package')` |
| 3 | WhatsApp click | **No** | — | GA4 `whatsapp_click` {placement, page, package}; Meta `Contact`; prefilled text with a page code, e.g. `wa.me/971564500777?text=مرحبا، شفت باقة الذهبية في الموقع (W-GOLD)` so the chat itself carries the source and Hessa/Sheikha can read it in `whatsapp_messages` |
| 4 | Booking start | **No** | — | GA4 `begin_booking` when Checkout step 1 opens; `checkout_step` {n} on each Next |
| 5 | Checkout (pay hand-off) | **Yes** | GA4 `begin_checkout`, Meta `InitiateCheckout` (`Checkout.tsx:543-544`); own `orders` row `awaiting_payment`; abandoned-cart reminders (`domain/abandonedCart.ts`, ≤5, 3-day spacing) | Count it in a dashboard (none shows "pay taps → paid" today) |
| 6 | Payment | **Yes** | `payments`, `payment_events`; GA4 `purchase` + Ads conversion after the server says confirmed (`Payment.tsx:77`, de-duplicated per order) ; Meta `Purchase` via CAPI from the webhook (`domain/webhooks.ts:357`) | Verify CAPI env (`META_CAPI_ACCESS_TOKEN`) is set: Windsor shows 0 pixel purchases in 30 days (marketing audit fact 4) |
| 7 | Confirmed booking | **Yes (all channels)** | `events` (EV-number minted in `confirm.ts`), `finance_receipts` (manual too) | Tag each event with `source` (website / WhatsApp-manual / pay-link / walk-in) so website share is computable |
| — | WhatsApp chat → booking | **Partly** | `whatsapp_leads` (ctwa_clid from 28 Nov 22:16), `linkOrderToLead()` only on online-payment webhooks | Link manual receipts to leads by phone (marketing audit H2; ذياب owns the code) |

**Own event table proposal (small):** `site_events(id, visitor_hash, day, ts, kind, screen, package_id, placement, step, attribution jsonb)` written by a batched `POST /api/track` (same route, `kind` field). No personal data, same hashing as `site_visits`. One SQL view gives the whole funnel per day/source without depending on GA4 sampling or consent.

---

## 3. Verified baseline

| Metric | Value | Source / definition | Status |
|---|---|---|---|
| Bookings, Nov 2026 MTD | **24** (receipts) / 25 (events created) | `/api/team/status` 29 Nov 00:05: `finance_receipts` count with total>0, non-QuickBooks, by `booked_on`; events by `created_at` | VERIFIED (the 24 vs 25 gap is the known "same KPI, two definitions" issue) |
| Revenue, Nov MTD (gross, by booking date) | **AED 132,689.20** | same route | VERIFIED |
| Average booking value | **AED 5,528.72** = 132,689.20 / 24 | arithmetic | VERIFIED (includes add-ons merged into receipts) |
| Unpaid website checkouts, last 7 days | **0** | `orders` kind=booking, `awaiting_payment`, created < 7 d | VERIFIED value. HYPOTHESIS: almost nobody reaches Pay on the site; check `orders` paid/total for 30 d |
| Open WhatsApp leads (status new) | **117** | `whatsapp_leads` | VERIFIED; "booked this week" = 0 is the linking defect, not a fact about sales |
| Ratings | site ⭐4.5 / 36; last 30 d ⭐4.4 / 12; per package: Silver 5.0 (1), Golden 4.0 (3), Bronze 3.8 (6), Spa 3.0 (1) | `/api/social-proof`, `event_ratings` | VERIFIED |
| WhatsApp volume (0777 history since 1 Jun) | 1,195 chats, 22,817 customer messages | `whatsapp_messages` via team status | VERIFIED |
| Meta ads, Nov 1–28 | AED 1,824.04 spend; 190 chats (128 old + 62 current campaign) | marketing audit §0 (Windsor) | VERIFIED there, not re-pulled |
| Website visitors, sessions, conversion rates | **No baseline yet — measurement needed** | Data exists in `site_visits` + GA4 `G-05J3Q7GLRP`; neither was readable from this session (staff token / GA4 connector not available) | Get it: Ops → web-funnel (owner/manager login), or GA4 Reports → Acquisition, last 28 days; log the 4 numbers in `raw/office/website/baseline.md` |
| Package-view, WhatsApp-click, booking-start rates | **No baseline yet** | not tracked (§2) | Starts the day A2 ships; first usable read after 14 days |
| Website-sourced share of bookings | **No baseline yet** | `orders.source` app vs manual exists for paid orders; manual receipts carry no source | One read-only SQL: paid `orders` with `source IS NULL OR 'app'` in Nov vs 24 receipts |
| Core Web Vitals | **No baseline yet** | — | PageSpeed Insights mobile for `/` and `/kids-birthday/`; then GA4 `web_vitals` |
| Search impressions/clicks for the 20 pages | **No baseline yet** | Search Console is verified (`public/googlec709c437d3029474.html`) | Export Performance → Pages, 3 months |

---

## 4. Prioritised list of existing problems
Severity: **P0** loses money or trust now · **P1** blocks measurement or growth · **P2** quality · **P3** polish.

| # | P | Problem | Evidence | Status |
|---|---|---|---|---|
| 1 | P0 | Back button exits the site from any screen, checkout included | `App.tsx:599`; no `pushState` | VERIFIED |
| 2 | P0 | Owner wording rules broken on public pages («خلفية», "All emirates", "40 themes with photos") | §1.5 | VERIFIED |
| 3 | P1 | CI "Customer E2E" red since 21 Nov; PRs merged without a journey guard | run 46138381100: line 54 race, line 95 wrong XPath | VERIFIED |
| 4 | P1 | Funnel blind spots: package view, WhatsApp click, booking start, steps, in-app screens | §2 | VERIFIED |
| 5 | P1 | Manual/WhatsApp bookings never linked to leads or ads | `linkOrderToLead` only via `attribution.ts:62` ← webhook | VERIFIED (prior audit) |
| 6 | P1 | WhatsApp links carry no source text; website chats indistinguishable | all `wa.me` hrefs | VERIFIED |
| 7 | P1 | Thin, low per-package ratings shown on PackageDetail | §1.4 | VERIFIED |
| 8 | P1 | Security headers missing; blueprint not applied | `curl -I`; Render list | VERIFIED |
| 9 | P1 | Soft 404s and no-slash duplicates of every landing page | `curl` `/kids-birthday`, `/nonexistent-page-xyz` | VERIFIED |
| 10 | P1 | Meta CAPI Purchase possibly not configured (0 pixel purchases in 30 d) | Windsor (marketing audit) | HYPOTHESIS: check Events Manager test events / env name present |
| 11 | P1 | Privacy notice contradicts the "keep all chats" rule | `Privacy.tsx:68` vs RULES | VERIFIED; owner/legal wording decision |
| 12 | P2 | Onboarding gate before content on phones | `App.tsx:778` | VERIFIED gate; impact HYPOTHESIS |
| 13 | P2 | Permanent "was" price on all packages | `wasPriceFils` | VERIFIED; legal risk HYPOTHESIS |
| 14 | P2 | No error boundary, no client error logging | `App.tsx` | VERIFIED |
| 15 | P2 | 44 clickable divs, unnamed icon buttons, ≤11 px text | §1.8 | VERIFIED |
| 16 | P2 | `seo.json` + both languages in the initial bundle; 3 blocking font families | §1.7 | VERIFIED size; impact HYPOTHESIS |
| 17 | P2 | Render health-check path unset on the API (Render can't detect a hung API) | Render service details | VERIFIED |
| 18 | P2 | No persistent WhatsApp entry inside the app screens | §1.6 | VERIFIED |
| 19 | P3 | Stale comments (Ziina, cold start), seed delivery fee 420 vs live 450 (Abu Dhabi) | `Checkout.tsx:198`, `api.ts:69`, `catalogue.ts:45` | VERIFIED; customers see the right 450 |
| 20 | P3 | Internal BNPL email calls the owner «Shaima» (RULES: «شيم») | `db/sendBnplRequest.ts` | VERIFIED |

---

## 5. Solutions for each significant problem

**#1 History navigation.** In `App.tsx` `go()`: `history.pushState({ screen: target }, '', currentPath)` and a `popstate` listener that calls `setScreen(e.state?.screen ?? 'home')`; checkout steps push `{screen:'checkout', step}` too. Keep one URL for now (no router migration). Later: real paths (`/p/golden`, `/themes/barbie`) for sharing and SEO. *Why:* stops exits on Android Back. *When:* this week. *Measured by:* GA4 exit rate on `checkout_step` events; manual test.

**#2 Wording.** One PR: Arabic «خلفية رئيسية …» → «ستاند بالون رئيسي فخم» (S/M/L: «ستاند بالون رئيسي فخم – صغير/متوسط/كبير»); English "backdrop" may stay in English copy unless the owner wants "main balloon stand" (ask once via Shamma). "All emirates" → "All emirates except Al Gharbia" / «كل الإمارات ما عدا الغربية». Themes title → "31 Themes with Real Photos (40 available)". Saeed reviews the diff. *Measured by:* `grep` = 0; prerendered HTML checked with `curl`.

**#3 E2E.** In `customer-booking.smoke.spec.ts`: `await page.getByText('Choose Your Bouncy Castle Color').waitFor()` then `page.getByText('Lime', { exact: true }).first().click()`; replace line 95 with `page.getByRole('button', { name: 'Add Corn Station' })` after adding `aria-label={`${ar?'أضف':'Add'} ${svcName(...)}`}` to the Build "+" button (also fixes a11y). Add a second spec for a **landing page** (title, H1, CTA, WhatsApp href) and a **no-pay Tamara visibility** check. Make E2E a required check once green 3 days. *Measured by:* CI history.

**#4/#6 Funnel events + WhatsApp source.** A tiny `track(kind, props)` helper fanning out to GA4, Pixel and our `/api/track`. Prefilled WhatsApp text with a short code per placement (`W-HOME`, `W-PKG-GOLD`, `W-LP-kids-birthday`, `W-PAY`). Hessa/Sheikha read the code in `whatsapp_messages` (no new key). *Measured by:* events in GA4 DebugView; codes appearing in chats.

**#5 Manual bookings ↔ leads.** In the receipt-creation path (Ops + Sheikha `create_booking`), call `linkOrderToLead(receiptId, phone)` by last-9-digits match; backfill Nov receipts once (dry-run first, read-only report, then the write). *Measured by:* `whatsapp_leads.status='booked'` count ≈ receipts with a matching phone.

**#7 Ratings.** Show the business rating (⭐4.5 · 36 confirmed parties) on every package; per-package only when n ≥ 10. Add 3 real Google reviews (the `google_reviews` table exists) as text quotes, not schema rating. *Measured by:* A/B not feasible; before/after `view_item → begin_booking` rate.

**#8 Headers.** Render dashboard → `eventana-customer` → Headers: HSTS `max-age=31536000; includeSubDomains`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: geolocation=(self), camera=(), microphone=()`, `Content-Security-Policy-Report-Only` listing self, Stripe, Tamara, Google tag, Meta, Cloudinary, Google Maps, fonts. Enforce after 14 days without violations. *Measured by:* securityheaders.com grade ≥ A.

**#9 Soft 404 / slashes.** Render Redirects: `/<slug>` → `/<slug>/` 301 for the 20 slugs (before the `/*` rewrite). For unknown paths, prerender a `404.html` and have the SPA set `<meta name="robots" content="noindex">` on unknown routes (Render static rewrites can't return 404 with the catch-all). *Measured by:* Search Console "Duplicate without canonical" and "Soft 404" counts fall to 0.

**#10 CAPI.** Read-only: `GET /api/admin` integration status or Render env names list; send one Test Event from Events Manager. If missing, it is a key → background task per RULES line 7 (don't ask the owner).

**#11 Privacy.** Draft new line: "We keep WhatsApp conversations for as long as needed to serve you and to improve our service" and route to Shamma for the owner's OK (policy text, not code).

**#12–#18:** Onboarding gate → show Home first, ask the name after the first package view (test it, §9). "Was" price → owner question. Error boundary + `POST /api/client-error` (rate-limited). Convert clickable divs to buttons. Move `seo.json` out of the app shell (dynamic `import()` in Landing only), load only the active language, drop Sacramento. Set Render health check `/health`. Floating WhatsApp button on Home/PackageDetail (not on the Pay step).

---

## 6. Immediate corrective action plan (this week, 29 Nov – 5 Dec)
All website changes follow RULES line 6: type-check + API unit tests green → merge → deploy → Shamma tells the owner in one Arabic line. Payments/auth stay on a branch + PR with a review agent.

| Day | Action | Owner | Check |
|---|---|---|---|
| Sun 29 | Log this report's 4-number baseline from Ops web-funnel + GA4 (via an owner/manager screen share is NOT needed: Sheikha has Ops access; ask her to read the web-funnel card in English, one ask) | ذياب → شيخة | `raw/office/website/baseline.md` |
| Sun 29 | E2E fix PR (#3) + Build "+" aria-label | ذياب | CI green |
| Mon 30 | Wording PR (#2) reviewed by سعيد | ذياب, سعيد | grep 0; live `curl` |
| Mon 30 | Render dashboard: headers (report-only CSP), slash 301s, API health check | سلطان (dashboard), ذياب (values) | `curl -I` |
| Tue 1 | History navigation (#1) + error boundary | ذياب | manual Android/iOS test via a crew phone photo/video |
| Wed 2 | Funnel events + WhatsApp codes (#4/#6) | ذياب | GA4 DebugView |
| Thu 3 | Ratings display change (#7) | ذياب | live check |
| Thu 3 | Manual-booking ↔ lead link, dry-run report | ذياب + حمدان | counts match |
| Fri 4 | Send the Tabby / Meta / GBP messages in §13 through Marsha (one task at a time, RULES line 49) | مطر, سلطان | replies logged |
| Daily 09:23 | Site check that is never "not checked": `curl` status + title of `/`, 3 landing pages, `/health` providers, `/api/catalogue` counts, CI result | ذياب | ✅/❌ lines in `updates/<date>.md` |

---

## 7. 30-day roadmap (to 29 Dec)
**Week 1:** §6.
**Week 2 — measurement complete:** `site_events` table + one SQL funnel view; Ops "Website funnel" card extended to view→chat→start→pay→paid per source; CAPI verified; GA4 key events marked (whatsapp_click, begin_checkout, purchase); Google Ads conversion = purchase + whatsapp_click (secondary).
**Week 3 — UX fixes with the most leverage:** persistent WhatsApp button; Home before the name gate; in-app package comparison (3 columns: Bronze / Silver / Golden, what's included, guests, hours); accessibility pass (buttons, names, 12 px minimum); bundle trims (§5 #16).
**Week 4 — SEO and content:** monthly refresh of the 20 landing pages (prices synced from the live catalogue, new real photos, FAQ from the 0777 top questions in `hessa_playbook.md`); 404 handling; Search Console review; first experiment read-outs (§9).
**Exit criteria (29 Dec):** E2E green 20/20 days; every funnel stage measured; baseline month (Dec) complete; zero rule violations in a weekly grep.

---

## 8. 90-day growth strategy (Dec – Feb)
1. **Make the website the WhatsApp booster, not a competitor to it.** Ads stay on 0777 (owner rule). The site's job: answer price/theme/area questions, build trust, then hand to 0777 with a source code or close online. Measure both exits.
2. **Pay-link as the bridge.** Most bookings are closed in chat. Push the existing `PayLink` (manual offers) so chat customers pay online (card/Tamara) instead of transfer: every pay-link is a measured, attributed, CAPI-reported booking. Target in §15.
3. **Local SEO for intent we already rank-proof:** 20 pages exist; add 6–8 more areas only when Search Console shows impressions (Arabian Ranches, Al Barsha already, Jumeirah, Dubai Hills, Al Reem, Khalifa City, Sharjah Al Khan, Ajman Al Nuaimiya — HYPOTHESIS list, validate with GSC queries).
4. **Occasion calendar:** UAE National Day (2 Dec), winter break, Ramadan (Feb–Mar 2027 approx.; HYPOTHESIS, confirm dates), Eid. Landing sections live 3–4 weeks ahead.
5. **Reviews engine:** the GuestFeedback flow already collects stars; route 5★ to a Google review link (owner OK), show quotes on site. Target ≥ 60 Google reviews by end of Feb (HYPOTHESIS baseline; read GBP count first).
6. **Retargeting audiences** (pixel already live): "viewed package, no chat" and "began checkout, no pay" → Instagram-only retargeting inside the 2,000 AED cap (Hamdan decides; budget increases need the owner).

---

## 9. CRO strategy and experiment program
**Honest constraint:** Eventana books ~24 parties/month in total; website bookings are probably a minority (0 unpaid checkouts in 7 days). Classic A/B tests on *bookings* are statistically impossible. Required sample per arm at 80% power, α = 0.05: `n ≈ 16·p(1−p)/δ²`. For a 5% WhatsApp-click rate and a +40% relative lift (δ = 2 pp): n ≈ 1,900 visitors per arm. For a 1% booking rate and +50% (δ = 0.5 pp): ≈ 6,300 per arm, i.e. many months.
**Therefore:** (a) test on micro-conversions (package view rate, WhatsApp click rate, step-4 reach); (b) run tests as 2-week alternating time blocks (A week / B week) when traffic is below ~1,000 sessions/week; (c) ship obvious fixes (bugs, rule breaks, Back button) without testing; (d) decide with a pre-written rule: keep B if its rate is higher and the Bayesian probability of being better ≥ 90% after the minimum sample.

| # | Hypothesis | Primary metric | Min. sample / duration | Type |
|---|---|---|---|---|
| E1 | Showing Home before the name gate raises first-visit package views on phones | package views per mobile session | 1,900 sessions/arm or 4 weeks alternating | split or time blocks |
| E2 | A floating WhatsApp button (with source code) raises chats without lowering online checkouts | whatsapp_click rate; guard: begin_checkout rate | 1,900/arm | split |
| E3 | Business rating (4.5/36) instead of per-package rating raises package→booking-start | begin_booking / view_item | 4 weeks before/after (no split possible, low n) | pre/post |
| E4 | A 3-package comparison table raises Silver/Golden share | share of begin_booking on ≥ 4,799 packages | 8 weeks pre/post | pre/post |
| E5 | Tamara "4 interest-free payments of AED X" under each price raises begin_checkout | begin_checkout / begin_booking | 4 weeks alternating | time blocks |
| E6 | Real party photo in the landing hero (instead of blobs) raises CTA clicks | CTA + WhatsApp clicks per landing session | 1,900/arm | split |
All tests: one change at a time, logged in `raw/office/website/experiments.md` (start date, arms, rule, result), no theme or price changes (owner rules).

---

## 10. UX/UI recommendations (mobile-first, Arabic/English, trust)
- **Default language:** today follows the phone (`i18n.ts:24`). Many UAE mums run English phones but chat in Arabic. Keep auto, but make the toggle a visible «عربي / EN» pill in the header of every screen (it is on Landing only). Measure language switches (event).
- **Arabic quality:** RTL is set on `html`; check numerals/currency direction in price rows ("AED 5,999" inside RTL) and keep Gulf wording consistent with the ads (حورية، فيونكة keywords).
- **Trust block on Home and PackageDetail:** ⭐4.5 from 36 confirmed parties · real photos per theme · "Pay by card, Apple Pay or Tamara in 4" · "Licensed Dubai company, Al Barsha 2" · WhatsApp 056 450 0777 · free reschedule/cancellation terms in one line (from Terms).
- **Real photos first:** Landing hero uses decorative blobs (`Landing.tsx:121-125`); use the page's own theme photo (already on Cloudinary in `seo.json`).
- **Tap targets ≥ 44 px, text ≥ 12 px, AA contrast**; turn clickable divs into buttons.
- **Checkout:** show the running total and what's included on every step (not only step 6); explain the 72 h rush fee before the date picker, not after.
- **Post-payment:** "What happens next" timeline (design call, crew, day-of) and WhatsApp confirmation; reduces "did it go through?" chats.

---

## 11. SEO strategy
**Technical (VERIFIED state → action):** prerendered HTML, canonical with slash, LocalBusiness/Organization + FAQPage JSON-LD, sitemap (21 URLs), robots allowing search + AI crawlers, `llms.txt` — strong foundation. Fix: slash 301s and soft 404s (#9); add `hreflang`-free bilingual is fine, but add `og:locale` per language already present; add `BreadcrumbList`; keep no self-served `aggregateRating` (correct per Google guidelines, `prerender.mjs:117-127`); add `Service` + `Offer` with `priceCurrency AED` per package (prices from the live catalogue at build, not hand-typed).
**Local UAE:** Google Business Profile hours fix (§13); consistent NAP on GBP, HiDubai, Instagram bio; categories "Party planner", "Balloon artist", "Party equipment rental service"; weekly GBP photo posts from real parties (Majid's photos); answer GBP Q&A with the same FAQ text.
**The 20 landing pages:** keep prices synced (they are generated from `seo.json`; add a build check that fails if a `seo.json` price differs from `/api/catalogue`). Monthly refresh: one new FAQ from real 0777 questions, one new photo, current offer. Fix rule violations first (#2). Track each page in Search Console (impressions, CTR, position) and in GA4 (landing sessions → CTA/WhatsApp click). Prune or merge pages with zero impressions after 90 days.
**Content gaps (HYPOTHESIS, validate with GSC):** "gender reveal Dubai price", "bouncy castle rental Sharjah", "kids party Abu Dhabi home", Arabic queries «تنظيم حفلات أطفال دبي», «ستاند بالون دبي».

---

## 12. Competitor and international benchmark
Sources: web search 29 Nov 2026 (two competitor domains could not be fetched from this session's network; data below is from search snippets, so treat prices as indicative).

| Competitor | Model | What they do better | Where Eventana is ahead |
|---|---|---|---|
| Wild Child Events — [packages](https://wildchilddubai.com/packages/), [birthday packages](https://wildchilddubai.com/birthday-party-packages-dubai/) | At-home organiser; AED 2,990 / 4,990 / 6,990 for 20 kids, 2 h, +VAT, free delivery | Clear 3-tier ladder, "free delivery" message | 4 h parties, 40 kids, online payment |
| PartyMonster — [price calculator](https://www.partymonster.ae/pages/party-prices-party-monster), [organiser guide](https://www.partymonster.ae/pages/best-kids-birthday-party-organizers-in-dubai-and-abu-dhabi) | Organiser; online price calculator; AED 999–2,999 tiers, +AED 30 per extra child | Instant price calculator; content page ranking for "best organisers" | Server-priced real checkout, BNPL |
| Kids Zone — [venue packages](https://www.kidszone.ae/birthday-party/), [mobile party](https://www.kidszone.ae/party-anywhere-dubai/) | Venue + mobile parties from AED 2,300 | Instant online date confirmation with AED 500 deposit | Theme library with photos |
| Leo & Loona — [birthday](https://leoloona.ae/kids-birthday-party/) | Venue, from AED 2,253 | Strong brand, online booking | At-home setup anywhere |
| Dubai Party Planners — [packages](https://dubaipartyplanners.com/party-packages) | Compare packages, request availability, WhatsApp | Side-by-side package comparison | Pay online now |
| Rent Fun Parties — [packages](https://rentfunparties.com/packages/); Splash n Bounce — [garden packages](https://splashnbounce.com/garden-party-packages-in-dubai/) | Rental combos AED 550–2,795 | Low entry price | Full styled setup |
| bestimate.ae — [2026 cost guide](https://bestimate.ae/blog/kids-birthday-party-dubai-cost-guide) | Content site | Owns "kids party cost Dubai" intent | We have `kids-party-cost-dubai`; compare rankings in GSC |

**Takeaways for Eventana:** (1) a **deposit option** (Kids Zone's AED 500 hold) is a known UAE pattern; Eventana has only full pay or Tamara. HYPOTHESIS: a deposit/balance option lifts online closes. Owner decision. (2) An **instant price builder** exists (Build Your Own) but isn't promoted on landing pages. (3) Competitors quote 15–20 kids / 2 h; Eventana's 40 kids / 4 h is a differentiator the hero doesn't say.

**International best-in-class patterns (reference, not fetched this session):** Airbnb ([airbnb.com](https://www.airbnb.com)) total price shown early and "you won't be charged yet"; Booking.com ([booking.com](https://www.booking.com)) free-cancellation badge and review count beside every price; OpenTable ([opentable.com](https://www.opentable.com)) date/time availability as the first step; Fresha ([fresha.com](https://www.fresha.com)) deposit + pay-at-venue split; The Bash / GigSalad (marketplace quote-request with verified reviews and a held deposit; [GigSalad fees](https://velvelettes.com/blog/gigsalad-pricing-fees), [comparison](https://www.dylangalvin.com/blog/gigmasters-vs-gigsalad-which-one-is-better-for-booking)); Baymard Institute ([cart-abandonment research](https://baymard.com/lists/cart-abandonment-rate)) — unexpected extra costs and forced accounts are the top checkout-abandonment causes; Eventana already allows guest checkout, but delivery and rush fees appear late.

---

## 13. Outstanding external requests (provider/support)
| # | Item | Status (evidence) | Next step / exact message |
|---|---|---|---|
| X1 | **Tabby go-live** | Integration done; prod runs Tabby in certification sandbox (`/health` mode `sandbox`). What Tabby asked is unknown: laptop order #4 (`sultan_laptop_orders.md`) to read Tabby's emails is open; one-shot request email exists (`db/sendBnplRequest.ts`) | To Marsha (via Sheikha, one task): "Hi Marsha, Matar (our partnerships helper) needs one thing for Tabby: please forward to info@eventanauae.com the last email from tabby.ai, or reply to it with the message below. Type done when sent." To Tabby: "Hello Tabby team, Eventana Events (eventanauae.com, Dubai) has finished the Tabby checkout integration and it is running in your sandbox on our live site for certification. Please tell us which certification cases are still open, or activate our merchant account for production and issue the live Secret Key, Public Key and Merchant Code. Webhook: https://eventana-api.onrender.com/api/webhooks/tabby. Thank you, Eventana Events." |
| X2 | **Tamara** | Live (`/health`). Sandbox bearer token was in git history; rotation pending (recovery plan S3) | To Marsha: "Hi Marsha, Sultan (our systems helper) needs the Tamara sandbox token renewed. Please log in to partners.tamara.co → Settings → API, click regenerate on the SANDBOX token only (not live). Type done." Then ask Tamara: "Please list Eventana Events in the Tamara app store directory and send your on-site widget guidelines." |
| X3 | **Meta Business verification** | «Eventana uae» 132396364683121 `not_verified` (HANDOVER:24); laptop order #3 open | To Marsha when the laptop is on: "Hi Marsha, Sultan needs 5 minutes: on business.facebook.com/settings/security press Start verification and upload the trade licence from the Eventana folder. Type done." |
| X4 | **Google Business Profile hours** | GBP shows 09:00–24:00; real hours 10:00–22:00 (owner, 3 Sep, `seo.json` note). Pending since September | To Marsha: "Hi Marsha, our website team found Google Maps shows the wrong hours. Please open business.google.com → Eventana → Edit profile → Hours and set every day 10:00 to 22:00. Type done." Same fix on HiDubai. |
| X5 | **Meta CAPI token check** | 0 pixel purchases in 30 d (Windsor) | Internal read-only check first (§5 #10). If the token is missing it becomes a background task (RULES line 7) |
| X6 | **Google Ads offline conversions** | gclid stored; no developer token (`googleTag.ts` header) | Low priority: browser conversion tag already reports purchases. Revisit only if Google Search ads start |
| X7 | **360dialog webhook token rotation** | In progress (recovery plan S2) | Owned by سلطان; Dhiab verifies inbound still arrives after the switch |
| X8 | **Instagram DMs via Windsor** | "Application does not have permission" (marketing audit fact 6) | Reconnect the Instagram account in Windsor with messaging permission (needs a login → laptop task, not the owner) |

---

## 14. Proposed new section for `.claude/skills/eventana-qa/SKILL.md`
(Proposal only; the skill file was not edited.)

```markdown
## Website management (ذياب, owner rules 28 Nov)
You manage eventanauae.com end to end: uptime, payments health, analytics, CRO, technical SEO, the 20 landing pages and QA.

### Daily 09:23 check (never write "not checked": use curl/API if the browser is blocked)
1. `curl -s -o /dev/null -w "%{http_code}"` for `/`, `/kids-birthday/`, `/party-themes-dubai/`; title matches the page.
2. `GET https://eventana-api.onrender.com/health`: database ok, stripe live, tamara live, tabby mode, commit.
3. `GET /api/catalogue`: packages count, kids themes with photos, delivery fees equal `seo.json`.
4. CI: last QA run result per job (GitHub Actions). Red E2E is a P1 to fix the same day, not a note.
5. Render: last deploy status of eventana-customer / eventana-api; error logs last 24 h.
6. Log ✅/❌ per line in `raw/office/updates/<date>.md`; open a task for every ❌.

### Weekly (Sunday)
- Funnel table (visits → package views → WhatsApp clicks → booking starts → pay taps → paid → confirmed) per source, from `site_events` + `orders` + `events`; write to `raw/office/website/weekly/<date>.md`.
- Rule grep on customer `src` + `seo.json`: «خلفية», «كيك», "cake", "all emirates", «كل الإمارات». Must be 0 (or the approved exceptions).
- Experiment log update (`raw/office/website/experiments.md`).

### Monthly (1st)
- Refresh the 20 landing pages in `apps/customer/src/seo.json`: prices from the live catalogue, one new real-question FAQ, one new real photo; Search Console pages report; Core Web Vitals.
- Security headers check (`curl -I`), dependency audit (`npm audit --omit=dev`), Render plan/health-check review.

### Deploy rule (RULES line 6 overrides the older "never auto-deploy" line)
Website/app changes: type-check + API unit tests green → merge → deploy → Shamma tells the owner in one Gulf-Arabic line. Payments, auth, financial records, migrations: branch + PR + review agent first. Theme and price changes keep their own owner rules.

### Definition of done
A fix is done only when observed live (curl/API/browser) and the E2E (if relevant) is green. "Reported" is not "fixed".
```

**Responsibilities (RACI):** ذياب **R/A** site, analytics implementation, SEO pages, QA, Tabby code; حمدان **C** on events used by ads; مطر **R** Tabby/Tamara relationship; سلطان **R** Render dashboard and laptop steps; سعيد **C** wording review; شمّا **I** owner reporting.

---

## 15. Quantitative monthly targets (with formulas)
Targets start from the December baseline; numbers marked "set after baseline" are filled on 1 Jan from real data. 20% MoM relative lift is used only on rates with enough volume to be meaningful.

| KPI | Formula | Dec target | Jan–Feb |
|---|---|---|---|
| E2E pass rate | green daily runs / runs | ≥ 95% | 100% |
| Funnel coverage | measured stages / 7 | 7/7 by 15 Dec | 7/7 |
| Rule violations live | grep hits | 0 | 0 |
| Website sessions | GA4 sessions (excl. QA) | set after baseline | +20% MoM (SEO + GBP) |
| Package view rate | sessions with view_item / sessions | set after baseline | +20% relative MoM |
| WhatsApp click rate | sessions with whatsapp_click / sessions | set after baseline | +20% relative MoM |
| Booking-start rate | begin_booking / view_item sessions | set after baseline | +10% relative MoM (lower volume) |
| Pay-tap → paid | paid booking orders / booking orders created | measure | ≥ 60% (HYPOTHESIS benchmark) |
| Website-closed share | bookings paid online (app + pay-link) / all bookings (receipts) | measure | +2 bookings/month absolute, not % (low n) |
| Pay-link usage | pay-link paid orders / WhatsApp-closed bookings | measure | 25% by Feb |
| Website conversions to Meta | CAPI Purchase events received / paid online orders | 100% | 100% |
| Landing-page reach | GSC impressions for the 20 pages | set after baseline | +20% MoM |
| Rating shown | business avg (n) | ≥ 4.5 (n ≥ 36) | keep ≥ 4.5 |
| LCP (mobile p75, `/`) | CrUX/GA4 | measure | ≤ 2.5 s |

---

## 16. Additional professional recommendations
1. **Own a staging lane:** Render pull-request previews are off; enable previews for `eventana-customer` only (static, cheap) and point E2E `BASE_URL` at the preview, so the journey is tested before prod, not after.
2. **Separate QA traffic** from analytics (header/param) so the daily E2E and team clicks don't inflate visitors.
3. **Price-sync guard:** a CI step that diffs `seo.json` package/delivery prices against `packages/shared` and fails on drift (the seed already differs for Abu Dhabi: 420 vs live 450).
4. **Database resilience:** single 256 MB instance, no HA. Confirm Render's daily backups are on and do one restore drill to a throw-away DB (read-only to prod).
5. **Consent:** UAE PDPL and Meta/Google policies expect a cookie/consent notice for ad tags. Add a light banner with Google Consent Mode v2 (default granted for analytics in the UAE only if legal agrees; HYPOTHESIS — get a legal read).
6. **Deposit option** (competitor pattern) as an owner decision, not a test.
7. **Sell the differentiator:** "4 hours · up to 40 kids · set up anywhere in the UAE except Al Gharbia" in every hero.

---

## 17. Review of Dhiab's own past performance (21–28 Nov)
| What | Record (evidence) | Verdict | Corrective action |
|---|---|---|---|
| CI E2E red | Reported red on every PR and in the 28 Nov check (`updates/2026-11-28.md:7`; audit C §3 line 294) for 8 days; no fix, no root cause | **Reported, not fixed** | Root cause done tonight (§4 #3); fix PR is A1, first job on 29 Nov |
| 26 Nov "بيشيك خطوة الثيم" | A promise in chat, never run (audit C table, A:1784) | **Promised, not done** | Every promise becomes an `ai_owner_tasks` row with a due time |
| Daily 09:23 check (trig_01AQzB5sP5yCHHCvx6WYUehh) | Ran once (28 Nov) and logged "website not checked", "Render logs not read" | **Ran, did not deliver** | New checklist (§14) uses curl/API/Render MCP; tonight proved all three work |
| Monthly refresh of the 20 landing pages | Charter assigns it; no schedule, no run, and the pages still carry «خلفية» | **Assigned, never scheduled** | Monthly item in the skill; first run 1 Dec with the wording fix |
| Tabby code ownership (HANDOVER) | No progress or status line since 27 Nov | **Not started** | X1 in §13 with مطر |
| Security items flagged 28 Nov | Partly fixed by PR #132 (others in the recovery plan) | **Partly done** | Headers (A5) added to my list; verify S1/S2 after rotation |
| Story engine lost (shared with مهرة) | Not rebuilt; stories end 3 Dec | **Open** | Not website scope; flag to Mahra/Sultan, offer code help |
| Ops dashboards audit (29 Nov) | Delivered (appendix dhiab_ops_dashboards) | **Done** | Its fixes (one KPI definition) feed §3 |
**Pattern to stop:** treating "logged it" as "handled it", and stopping at the first blocked tool. **Rule for myself:** a red check gets a root cause the same day and a fix within 48 h, or a task with a named blocker.

---

### Appendix: evidence commands (all read-only)
- `curl -I https://eventanauae.com/` · `curl https://eventanauae.com/{kids-birthday,kids-birthday/,nonexistent-page-xyz,robots.txt,sitemap.xml}`
- `curl https://eventana-api.onrender.com/{health,api/catalogue,api/social-proof}` · `GET /api/team/status` (office key header)
- GitHub Actions run 46138381100 job 140958666198 log (28 Nov 11:07Z)
- Render MCP `list_services`, `list_postgres_instances` (workspace tea-d9ud9r0n74is73dg9akg)
- `npx vite build --outDir <scratchpad>` in `apps/customer` (no repo files changed)
