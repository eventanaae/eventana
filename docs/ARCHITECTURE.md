# Eventana architecture

A short map of the repository, so new work lands in the right place and stays tidy.
For business rules see `MASTER_REQUIREMENTS.md`; for deploy settings see `render.yaml`.

## Layout

```
apps/
  api/          Fastify + TypeScript engine (Render web service "eventana-api")
  customer/     React/Vite customer site + booking flow (static site, also wrapped by Capacitor)
  dashboard/    React/Vite internal Ops dashboard (static site, also wrapped by Capacitor)
packages/
  shared/       Types, catalogue, money/pricing/refund rules shared by all three apps
tests/e2e/      Playwright smoke test for the customer booking flow
design/         Design source files (HTML mock-ups, company profile PDF)
docs/           This file, archived review files (docs/archive/), session history
```

`packages/shared` must be built first (`npm run build -w @eventana/shared`); the
API and both front ends import it as `@eventana/shared`.

## API (`apps/api/src`)

| Folder | What lives there |
| --- | --- |
| `index.ts` | Process entry. Boot tasks (migrations, seeds, env-gated one-shots), then `buildServer()`, `listen`, `startReconciliation()` and the pollers. |
| `server.ts` | Builds the Fastify app: CORS, error handling, and registers every route module. |
| `config.ts` | All environment reading for real settings (providers, URLs, keys). `assertProductionReady()` refuses to boot a live provider without secrets. |
| `routes/` | HTTP handlers, one module per audience (see below). Thin: validate, call `domain/`, shape the response. |
| `domain/` | Business logic. One module per topic; most export plain functions and, where needed, a `sweepX()` for the reconcile loop. |
| `payments/` | Payment providers behind one interface (`provider.ts`): Stripe, Tabby, Tamara, Ziina, plus `simulated.ts` for local runs. `index.ts` picks the provider. |
| `integrations/` | Clients for outside services: WhatsApp (Meta + 360dialog), email, web push, Anthropic, Meta Ads/CAPI, Cloudinary, Google Calendar, speech-to-text. No business rules. |
| `db/` | `pool.ts` (Postgres pool, `withTransaction`, `claimOneShot`), `migrate.ts` + `schema.sql`, `seed.ts`, boot seeders, and env-gated one-shot scripts (see below). |
| `db/archive/` | Retired one-shot data fixes kept as a record. Excluded from `tsconfig.json`: never compiled or run. |
| `util/` | Small pure helpers used across modules: `dubai.ts` (Dubai date/hour), `phone.ts` (`last9`), `clientIp.ts`. |
| `office/` | HTML for the owner's virtual office board. |

### Routes

| Module | Prefix | Who calls it |
| --- | --- | --- |
| `public.ts` | `/api/customers`, `/api/orders`, `/api/public`, `/api/weather` | Customer site: catalogue, checkout, order status. Cannot confirm bookings or refund. |
| `events.ts` | `/api/events`, `/api/rewards`, `/api/devices` | Customer "My Event" pages, scoped to the event's owner. |
| `webhooks.ts` | `/api/webhooks`, `/simulator/:provider` | Payment providers and WhatsApp. Confirms bookings through the same path as reconciliation. |
| `staffAuth.ts` | `/api/staff` | Dashboard login (issues the `x-staff-token`). |
| `admin.ts` | `/api/admin` | The Ops dashboard. Staff token required. Refunds happen here only. |
| `teamStatus.ts` | `/api/team`, `/board`, `/tv` | Owner's virtual office, read-only team status, `/api/team/query` for read-only SQL. |
| `opsReadOnly.ts`, `opsWrite.ts` | `/api/ops` | Support assistant's database window (keyed). |
| `marketingReport.ts`, `igComment.ts`, `voiceRec.ts` | `/api/marketing`, `/api/ig`, `/api/voice-rec` | Marketing tools. |

New endpoints go in the module for their audience; put the logic in `domain/`.

### Domain modules (main groups)

- **Booking and money:** `checkout`, `orders`, `confirm`, `inventory`, `manualReserve`, `refund`, `reschedule`, `discounts`, `offers`, `paymentFees`, `finance`, `financeReport`, `reconReport`, `quickbooks`, `syncStripeFees`, `syncZohoBank`, `bankInbox`, `bankImapPoll`, `wafeqPoll`, `recurringExpenses`, `invoiceDigest`.
- **Events and operations:** `lifecycle`, `eventEdit`, `eventContext`, `prep`, `staffing`, `deliveryStatus`, `readiness`, `audit`, `dailyAudit`, `maintenance`.
- **Customer messaging:** `notify` (email + WhatsApp queue), `whatsappLeads`, `whatsappAgent`, `whatsappSync`, `customerQueue`, `sheikhaCustomer` (customer-facing assistant), `webLeadAuto`, `salesFollowUp`, `questionNudge`, `feedbackReminders`, `abandonedCart`, `paidThanks`.
- **Marketing:** `marketing`, `marketingCalendar`, `campaigns`, `campaignApproval`, `offerBlast`, `silentOffer`, `todayOffer`, `followupOffer`, `winback`, `corporateOutreach`, `googleReviews`, `adsWeekly`, `attribution`, `siteAnalytics`, `aiStudio`, `videoApproval`, `storyWatch`.
- **Team and HR:** `staffAuth`, `staffDays`, `dayOff`, `leave`, `salaries`, `staffPayReport`, `incentives`, `staffBirthdays`, `staffReferral`, `staffRelay`, `recruitment`, `marshaKpi`.
- **Owner assistants:** `sheikha` (internal assistant briefs), `owner`, `ownerTasks`, `ownerReminders`, `ownerUpdate`, `ownerWindow`, `sheemQuestions`, `shammaMorning`, `meeting`, `officeBoard`, `assistant`.
- **Suppliers and buying:** `suppliers`, `supplierAgent`, `buyer`, `whatsappPurchase`, `missingCheck`, `shoppingReminder`.

## Background work

### The reconcile loop (`domain/reconcile.ts`)

`startReconciliation()` runs `reconcileOnce()` every `config.reconcileIntervalMs`
(about 5 minutes) and once 15 seconds after boot:

1. Payment safety net first: release stale holds, chase payments stuck in
   Processing through the provider, resolve them via the same code path as a
   webhook, alert on anything still open.
2. Then the time-based sweeps: notifications, campaigns, reminders, digests.
   `runSheikhaSweeps()` holds the customer-message and owner-brief sweeps as an
   ordered list; each step is isolated, so one failure is logged and the rest
   still run.

A Postgres advisory lock (`withSweepLock`, `SWEEP_LOCK_KEY`) makes the sweep
one-at-a-time across instances, because Render overlaps old and new instances
during a deploy.

**Adding a sweep:** write `sweepX()` in its domain module, make it idempotent
(dedupe with a row or an `app_kv` key such as `x_${dubaiDay}`), and add one
labelled line to the list in `reconcile.ts`. Never send from a sweep without a
"sent" stamp written in the same step.

Separate pollers started from `index.ts`: bank IMAP (`bankImapPoll`), corporate
reply polling, and Wafeq (`wafeqPoll`).

### Boot tasks and one-shots (`index.ts` + `db/`)

Everything inside `if (RUN_MIGRATIONS_ON_BOOT === 'true')` runs on every boot,
in order, before the server listens:

- `migrate()` (idempotent `CREATE ... IF NOT EXISTS`), `seedIfEmpty()`,
  catalogue sync, and seeders driven by env variables (`TEAM_SEED`, `DRIVERS_SEED`, ...).
- One-shot data fixes and owner-approved sends. Each is a `xxxFromEnv()` in
  `db/` that returns immediately unless its env flag is set, or that is guarded
  by an `app_kv` marker.

Rules for a new one-shot:

1. Put it in `db/<verbNoun>.ts` with one exported `<name>FromEnv()`.
2. Guard it. Use `claimOneShot('oneshot:<FLAG>:<value>')` from `db/pool.ts`, or
   a fixed `app_kv` key like `fix_<thing>_v1`. A failed marker read must skip,
   never re-run.
3. Wire it in `index.ts` with `.catch()` so a failure never stops boot.
4. After it has run in production (marker present), remove the wiring. Move the
   file to `db/archive/` if it records a data change worth keeping; otherwise
   delete it. Unset its Render env flag. Render caps a service at 300 env vars.

For one-off **read-only** questions, do not add a boot diagnostic. Use the
read-only `POST /api/team/query` endpoint instead.

`app_kv` is the marker table: `k` is the key, `v` the timestamp it was set.
The key itself carries any detail (`oneshot:FLAG:value`, `x_2026-12-08`).

## Front ends

- `apps/customer/src`: `App.tsx` (routes), `screens/` (pages), `api.ts` (all
  API calls), `i18n.ts` + `*Ar.ts` (Arabic copy), `landing.ts` + `scripts/prerender.mjs`
  (SEO landing pages built at `npm run build`). Static files in `public/` are
  served as-is (catalogue PDFs, theme photos, standalone pages like `rec.html`).
- `apps/dashboard/src`: `App.tsx` (shell and navigation), `views/` (one file per
  screen), `api.ts`, `locale.ts`, `offline.ts` (offline queue). `public/sw.js`
  is the service worker registered from `index.html`.

## Checks before a PR

```
npm ci && npm run build -w @eventana/shared
cd apps/api && service postgresql start && npx tsc --noEmit -p . && npx vitest run
npm run build -w @eventana/customer
npm run build -w @eventana/dashboard
```

API tests live in `apps/api/test/` and share one Postgres database
(`eventana_test`), so they run serially.
