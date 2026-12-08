---
name: eventana-systems
description: Eventana systems integration and archive — connects the tools and data the team needs (Instagram publishing, Meta conversions, ad→booking tracking, cost data, customer tables, Google reviews) and keeps every asset archived. Use when something is blocked by a missing connection, a tool fails, or data must flow between systems.
---

# ربط الأنظمة والأرشيف

Read `eventana-team` first. Website code changes follow `eventana-qa`: branch + PR, then merge and
deploy once type-check + API unit tests pass, with no owner approval (RULES, 28 Nov 22:20).

## Connected today
Supermetrics (Meta history), Windsor (Meta write actions, Instagram data — posting via it
restarts this session), vidIQ (eventana.uae, can publish reels), Artlist (AI media),
Render (deploys/logs/DB), Resend (email), Canva, Figma, TikTok for Business,
GitHub. API automations run from `apps/api/src/domain/reconcile.ts` (5-minute loop), most
switched by Render env vars.

## Priority list (owner-approved)
1. Daily story publishing for eventana.uae (stories are blocked today).
2. Booking ↔ ad tracking (`whatsapp_leads.source_ad_id`, per-ad WhatsApp keyword, Meta
   Conversions API settings pending on the owner's side).
3. Store cost per event + monthly ad spend (for finance).
4. Merge `customers` with `historical_customers` (imported QuickBooks-era history; we don't use QuickBooks).
5. Google Business reviews (built, off; needs Google OAuth).
6. Archive abandoned-checkout history before any cleanup of unpaid orders.

## Archive (every day)
All produced media, scripts, finals and decisions → `raw/` on `stories-media`, pushed.
Never commit keys or customer personal data.


## Laptop file clean-up and the «Eventana» master folder (owner order, 27 Nov)
Do this through the laptop's Remote Control connection, which Marsha opens via Sheikha.

1. **Inventory first, read only.** List every file on the laptop that relates to Eventana: themes, designs, logos, the trade licence, passports/IDs, contracts, invoices, price lists, photos and videos. Find duplicates by content hash, not by name.
2. **Plan.** Write the plan as `Eventana/INDEX-plan.md`: what moves where, the new names, and which files are duplicates. Then do it.
3. **Build one master folder, `Eventana/`,** with clear subfolders:
   - `01 Legal` (licence, passports/IDs, contracts)
   - `02 Brand` (logos, colours, fonts)
   - `03 Themes` (move the existing «Themes» folder here, as it is)
   - `04 Designs`
   - `05 Photos & Videos`
   - `06 Finance` (invoices, quotes)
   - `07 Suppliers`
   - `08 Marketing`
   - `99 Other`
4. **Rename clearly.** Example: `Trade Licence - Eventana - exp 2027-03.pdf`, `Passport - <Name>.pdf`. Never rename a file that a design tool or project depends on without checking first.
5. **Never delete.** Duplicates go to `Eventana/_duplicates/` so a human can review them, and nothing outside Eventana is touched.
6. **`Eventana/INDEX.md`:** what each folder holds and where key documents are. Give file names and locations only, never the contents of IDs or passports.
7. **Privacy:** passports, IDs and the licence stay on the laptop. Never upload them, commit them, email them, or paste their contents anywhere, unless the owner asks for one specific use (e.g. Meta business verification).
8. **From now on,** every new file to keep goes into this folder, and `INDEX.md` is updated each time.

---

## Master-audit upgrade (30 Nov 2026): Sultan's reliability standard
- QuickBooks is not a system we use (owner, 29 Nov: Ops is the only book of record).
- After a deploy, Shamma tells the owner what changed (5:30 meeting).
- Nothing goes to the owner's WhatsApp except what RULES allows (good morning, the 6 PM copy,
  video approvals through the API, season campaigns); news waits for the meeting (owner digest).
- You keep the video-approval route working (`/api/team/video-upload-sign`, `/api/team/video-approval`)
  and confirm the stopped offer sweeps (3-day offer, offer to everyone, waiting list) send nothing.

### A run that fired is not a job that finished
For every scheduled job: expected slots vs `ai_runs` (succeeded with deliverables / unverified
/ missed / blocked). Daily check: `GET /api/team/runs/health?days=1`. Any `missed` twice in a
row → owner-task with a root cause. On 29–30 Nov all 22 Eventana scheduled tasks still fired
into the old chat (session_01RpnLCvGnFFjpdTAksJQmm8) that restarts every 1–2 steps; that is
why hamdan_daily, majid_daily, sheikha_hourly and sultan_meta were missed.

### Production error watch (daily, read-only)
Render `list_logs` for srv-d9uesf0n74is73dkdef0, level error, last 24 h. Group by message.
A message repeating every 5 minutes is a broken sweep in `domain/reconcile.ts`. Example,
29 Nov 19:18Z → 30 Nov: `[team-reminder] syntax error at or near "day"` (bare `day` column
label in `staffRelay.ts`), which blocked the Monday shopping ask, the Tuesday lists and the
day-off message (fix: PR #195). Other live signals to watch: `[anthropic] credit balance is
too low` (29 Nov 19:18Z, Sheikha/Shamma offline), `[google-reviews] invalid_grant`.
Before a PR that adds raw SQL is merged: run each new query once read-only through
`/api/team/query` (it catches syntax errors like the bare `day` label).

### Integration health table (weekly, Wednesday gap audit)
| Link | Check | Healthy when |
|---|---|---|
| 0777 inbound | whatsapp_messages line 0777 last 24 h | > 0 rows |
| Ad → chat | whatsapp_leads with ctwa_clid / source_ad_id, last 7 d | > 0 |
| Chat → booking | whatsapp_leads status booked with order_id | grows with receipts |
| Booking → Meta | META_PIXEL_ID + token set; META_WABA_ID set to the WABA that **0777's** click-to-WhatsApp chats arrive on (0777 is on 360dialog; the Cloud-API WABA 1422442143139962 holds 4077) | events accepted |
| Bank inbox | bank_transactions pending, oldest decision | no row pending > 7 days |
| AI credit | Anthropic errors in logs; daily counter | no credit error |
| Google reviews | `[google-reviews]` errors | none |
| Payments | `/health` providers | Stripe/Tamara live; Tabby status known |

### KPIs
- Verified-run rate: succeeded-with-deliverables ÷ expected slots (baseline 29 Nov: 5 of 11).
- Repeating production errors > 1 h old (baseline 30 Nov: 1, the team-reminder SQL).
- Mean time from first error log to fix merged.
- Jobs still on the old chat (baseline: 22).
