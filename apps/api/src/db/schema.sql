-- Eventana engine schema.
--
-- Design notes that matter:
--   * Money is BIGINT fils everywhere (1 AED = 100 fils). No floats.
--   * booking status and payment status are SEPARATE columns on separate
--     tables. Production work keys off the order/event status, which only
--     advances when a provider webhook says the payment succeeded.
--   * payment_events is append-only. It is the audit trail the finance
--     and dispute processes read; nothing updates or deletes from it.
--   * inventory_holds carries both the temporary hold and the firm
--     reservation, so converting one into the other is a status change
--     inside the confirming transaction rather than a delete + insert.

CREATE TABLE IF NOT EXISTS settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  TEXT
);

CREATE TABLE IF NOT EXISTS delivery_zones (
  id                  SERIAL PRIMARY KEY,
  zone_name           TEXT NOT NULL,
  emirate             TEXT NOT NULL UNIQUE,
  areas               TEXT[],
  fee_fils            BIGINT,
  available           BOOLEAN NOT NULL DEFAULT TRUE,
  special_conditions  TEXT,
  effective_date      DATE NOT NULL DEFAULT CURRENT_DATE
);

CREATE TABLE IF NOT EXISTS service_categories (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  note               TEXT NOT NULL DEFAULT '',
  celebration_types  TEXT[] NOT NULL,
  sort_order         INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS services (
  id                  TEXT PRIMARY KEY,
  name                TEXT NOT NULL,
  category_id         TEXT NOT NULL REFERENCES service_categories(id),
  price_fils          BIGINT NOT NULL,
  short_description   TEXT NOT NULL DEFAULT '',
  detail              TEXT,
  pricing             JSONB NOT NULL,
  requires_assets     TEXT[] NOT NULL DEFAULT '{}',
  is_inflatable       BOOLEAN NOT NULL DEFAULT FALSE,
  is_food_station     BOOLEAN NOT NULL DEFAULT FALSE,
  extra_serving_fils  BIGINT,
  needs_admin_review  BOOLEAN NOT NULL DEFAULT FALSE,
  celebration_types   TEXT[] NOT NULL,
  badge               TEXT,
  gradient            TEXT NOT NULL DEFAULT '',
  active              BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS packages (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  price_fils        BIGINT NOT NULL,
  capacity          TEXT NOT NULL,
  duration_hours    INT NOT NULL DEFAULT 4,
  tag               TEXT,
  gradient          TEXT NOT NULL DEFAULT '',
  has_castle_choice BOOLEAN NOT NULL DEFAULT FALSE,
  active            BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS package_items (
  id          SERIAL PRIMARY KEY,
  package_id  TEXT NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  detail      TEXT NOT NULL DEFAULT '',
  assets      TEXT[] NOT NULL DEFAULT '{}',
  sort_order  INT NOT NULL DEFAULT 0
);

-- Additive: a hero cover image + an inspiration gallery for each package.
ALTER TABLE packages ADD COLUMN IF NOT EXISTS cover_image_url TEXT;
-- Additive: which celebration a package belongs to (kids, gender, …). A
-- package only shows for its own celebration.
ALTER TABLE packages ADD COLUMN IF NOT EXISTS celebration_type TEXT NOT NULL DEFAULT 'kids';

CREATE TABLE IF NOT EXISTS package_inspiration (
  id          SERIAL PRIMARY KEY,
  package_id  TEXT NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  image_url   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS themes (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  tags              TEXT[] NOT NULL DEFAULT '{}',
  colors            TEXT[] NOT NULL DEFAULT '{}',
  gradient          TEXT NOT NULL DEFAULT '',
  cover_image_url   TEXT,
  popular           BOOLEAN NOT NULL DEFAULT FALSE,
  featured          BOOLEAN NOT NULL DEFAULT FALSE,
  active            BOOLEAN NOT NULL DEFAULT TRUE,
  celebration_type  TEXT NOT NULL,
  sort_order        INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS theme_inspiration (
  id        SERIAL PRIMARY KEY,
  theme_id  TEXT NOT NULL REFERENCES themes(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory_assets (
  code                    TEXT PRIMARY KEY,
  name                    TEXT NOT NULL,
  variant                 TEXT,
  units                   INT NOT NULL DEFAULT 1,
  buffer_before_minutes   INT NOT NULL DEFAULT 60,
  buffer_after_minutes    INT NOT NULL DEFAULT 90,
  status                  TEXT NOT NULL DEFAULT 'available',
  notes                   TEXT
);

CREATE TABLE IF NOT EXISTS customers (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  phone          TEXT NOT NULL,
  email          TEXT,
  loyalty_points INT NOT NULL DEFAULT 0,
  loyalty_tier   TEXT NOT NULL DEFAULT 'SILVER',
  registered_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Additive: self-service account password (salt:hash). Customers created
-- before self-registration simply have NULL here.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS password_hash TEXT;

-- Where this customer record came from. NULL = created in the app (guest checkout
-- or self-registration). 'quickbooks' = migrated from historical_customers so we
-- can market to past WhatsApp customers; they're passwordless until they register
-- (which claims the row). Their invoices stay in historical_orders untouched.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS origin TEXT;

-- A mandatory backup contact number, captured at checkout (guest or account).
ALTER TABLE customers ADD COLUMN IF NOT EXISTS backup_phone TEXT;
-- The customer's OWN birthday (not the celebrant's) — powers the yearly birthday
-- greeting. Dormant until collected. birthday_greeted_year dedupes to once a year.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS birthday DATE;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS birthday_greeted_year INT;

-- Date of birth (optional): powers birthday greetings/automation and age-based
-- marketing segments. Collected at registration and editable in the profile.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS date_of_birth DATE;

-- Referral programme + store credit.
--  referral_code: this customer's own shareable code.
--  referred_by: the code they signed up with (credits its owner on first booking).
--  referral_credit_fils: spendable store credit (welcome credit + referral rewards).
--  referral_rewarded: guards the one-time referrer reward on the referee's 1st booking.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS referral_code TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS referred_by TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS referral_credit_fils INT NOT NULL DEFAULT 0;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS referral_rewarded BOOLEAN NOT NULL DEFAULT FALSE;
CREATE UNIQUE INDEX IF NOT EXISTS customers_referral_code_idx ON customers (referral_code);

-- Marketing promo codes the dashboard can create.
CREATE TABLE IF NOT EXISTS promo_codes (
  code           TEXT PRIMARY KEY,          -- stored uppercased
  kind           TEXT NOT NULL,             -- 'percent' | 'fixed'
  value          INT NOT NULL,              -- percent (1-100) or fils
  min_spend_fils INT NOT NULL DEFAULT 0,
  max_uses       INT,                       -- NULL = unlimited
  uses           INT NOT NULL DEFAULT 0,
  active         BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Personal vouchers (e.g. the 20%-off "next booking" reward) reuse this table.
--  customer_id: NULL = a public marketing code; set = usable only by that customer.
--  auto_reminder: this is a personal reward we nudge the customer about every 6 months.
--  last_reminded_at: when the last reminder email went out (NULL = never).
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS customer_id TEXT;
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS auto_reminder BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS last_reminded_at TIMESTAMPTZ;
-- Which campaign minted this code (NULL = ad-hoc / dashboard). 'winback' = the
-- post-event & old-customer "come back" AED 600 code; its reminder cadence and
-- email copy differ from the 20%-off next-booking voucher.
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS campaign TEXT;
CREATE INDEX IF NOT EXISTS promo_codes_customer_idx ON promo_codes (customer_id);
-- Instagram comment offer (campaign 'igcomment'): the IG handle the code was issued to.
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS ig_username TEXT;
CREATE INDEX IF NOT EXISTS promo_codes_ig_idx ON promo_codes (campaign, ig_username);

-- One redemption per customer per code (also the audit trail).
CREATE TABLE IF NOT EXISTS promo_redemptions (
  id          BIGSERIAL PRIMARY KEY,
  code        TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  order_id    TEXT NOT NULL,
  amount_fils INT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (code, customer_id)
);

-- Launch promo codes (owner can add/disable more from the dashboard).
INSERT INTO promo_codes (code, kind, value, min_spend_fils, campaign) VALUES
  ('WELCOME10', 'percent', 10, 200000, 'welcome'),   -- 10% off, min AED 2,000, first booking only
  ('EVENTANA50', 'fixed', 5000, 100000, NULL)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS orders (
  id               TEXT PRIMARY KEY,
  kind             TEXT NOT NULL DEFAULT 'booking',   -- booking | addon
  customer_id      TEXT NOT NULL REFERENCES customers(id),
  event_id         TEXT,                              -- set for addon orders
  status           TEXT NOT NULL DEFAULT 'awaiting_payment',
  currency         TEXT NOT NULL DEFAULT 'AED',
  total_fils       BIGINT NOT NULL,
  -- The cart exactly as submitted, and the quote the SERVER computed from
  -- it. Keeping both makes an amount dispute answerable months later.
  cart             JSONB NOT NULL,
  quote            JSONB NOT NULL,
  idempotency_key  TEXT UNIQUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status, updated_at);
CREATE INDEX IF NOT EXISTS orders_event_idx ON orders (event_id);

-- Additive: where this order came from. Captured by the app on the landing
-- click (fbclid / utm_* / the Meta browser cookies) and carried through to
-- checkout, so a paid booking can be posted back to Meta against the exact
-- ad that produced it. NULL for every order taken before this existed, and
-- for anyone who arrives without campaign parameters.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS attribution JSONB;

-- Additive: where the ORDER was created from. 'app' (customer self-serve, the
-- default/NULL) or 'manual' (a Manager-created WhatsApp order paid via a link).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS source TEXT;

-- Abandoned-cart recovery: when we last nudged the customer to finish an
-- unpaid checkout, and how many times, so reminders never spam.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cart_reminded_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cart_reminder_count INT NOT NULL DEFAULT 0;

-- Loyalty points / store credit are RESERVED (decremented) at checkout so two
-- concurrent unpaid orders can't spend the same balance twice. If such an order
-- is abandoned (never paid), the reconcile sweep refunds the reserved balance and
-- stamps this so the refund happens exactly once.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discounts_reversed_at TIMESTAMPTZ;

-- Website analytics: one row per anonymous visitor per day (a random id kept in
-- the browser, hashed server-side — no personal data). Powers the visitors →
-- registered → booked funnel. `hits` counts repeat opens that day.
CREATE TABLE IF NOT EXISTS site_visits (
  visitor_hash TEXT NOT NULL,
  day          DATE NOT NULL DEFAULT current_date,
  hits         INT NOT NULL DEFAULT 1,
  first_seen   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (visitor_hash, day)
);
CREATE INDEX IF NOT EXISTS site_visits_day_idx ON site_visits (day);
-- Owner, 11 Dec: TRUE once the visitor kept the page open a few seconds (the
-- site pings with engaged:true after that); bots and 1-second bounces stay FALSE.
ALTER TABLE site_visits ADD COLUMN IF NOT EXISTS engaged BOOLEAN NOT NULL DEFAULT false;

-- Monthly reconciliation + audit report: one row per month once it's emailed,
-- so the sweep sends it exactly once (like finance_reports).
CREATE TABLE IF NOT EXISTS recon_reports (
  month      TEXT PRIMARY KEY,          -- YYYY-MM
  sent_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  recipients INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id                   TEXT PRIMARY KEY,
  order_id             TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider             TEXT NOT NULL,
  provider_payment_id  TEXT,
  status               TEXT NOT NULL DEFAULT 'created',
  amount_fils          BIGINT NOT NULL,
  captured_fils        BIGINT NOT NULL DEFAULT 0,
  refunded_fils        BIGINT NOT NULL DEFAULT 0,
  checkout_url         TEXT,
  last_provider_status TEXT,
  raw                  JSONB,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One provider payment maps to exactly one Eventana payment row. This
-- unique index is what makes duplicate webhook delivery a no-op rather
-- than a second booking.
CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_ref_idx
  ON payments (provider, provider_payment_id)
  WHERE provider_payment_id IS NOT NULL;

-- Append-only audit log. Never UPDATE, never DELETE.
CREATE TABLE IF NOT EXISTS payment_events (
  id           BIGSERIAL PRIMARY KEY,
  payment_id   TEXT,
  order_id     TEXT,
  provider     TEXT NOT NULL,
  old_status   TEXT,
  new_status   TEXT NOT NULL,
  source       TEXT NOT NULL,        -- webhook | poll | api | admin | system
  provider_status TEXT,
  amount_fils  BIGINT,
  payload      JSONB,
  note         TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payment_events_order_idx ON payment_events (order_id, created_at);
-- Hot-path lookups that were doing sequential scans (found in the 2026-09-13
-- review): every payment-confirmation webhook + refund + finance read hits
-- payments by order_id; event views read event_services/messages by event_id;
-- the loyalty view reads by customer_id. Add the missing indexes.
CREATE INDEX IF NOT EXISTS payments_order_idx ON payments (order_id);
-- (event_services / messages / loyalty_transactions indexes are created right
-- after loyalty_transactions below — those tables do not exist yet here, which
-- broke a fresh install.)

-- Webhook receipts. The unique key makes replayed deliveries idempotent
-- even before the payment row is looked at.
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id                   BIGSERIAL PRIMARY KEY,
  provider             TEXT NOT NULL,
  provider_payment_id  TEXT NOT NULL,
  provider_status      TEXT NOT NULL,
  signature_ok         BOOLEAN NOT NULL,
  payload              JSONB NOT NULL,
  received_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at         TIMESTAMPTZ,
  outcome              TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS webhook_deliveries_dedupe_idx
  ON webhook_deliveries (provider, provider_payment_id, provider_status);

CREATE TABLE IF NOT EXISTS events (
  id                TEXT PRIMARY KEY,               -- EV-2026-0187
  order_id          TEXT NOT NULL REFERENCES orders(id),
  customer_id       TEXT NOT NULL REFERENCES customers(id),
  celebration_type  TEXT NOT NULL,
  package_id        TEXT REFERENCES packages(id),
  theme_id          TEXT,
  custom_theme      BOOLEAN NOT NULL DEFAULT FALSE,
  custom_theme_brief JSONB,
  event_date        DATE NOT NULL,
  start_time        TEXT NOT NULL,
  base_end_time     TEXT NOT NULL,
  extra_hours       INT NOT NULL DEFAULT 0,
  children_count    INT NOT NULL DEFAULT 0,
  emirate           TEXT NOT NULL,
  address           JSONB NOT NULL,
  map_lat           DOUBLE PRECISION NOT NULL,
  map_lng           DOUBLE PRECISION NOT NULL,
  castle_variant    TEXT,
  phase             TEXT NOT NULL DEFAULT 'Booking Confirmed',
  eta               TEXT,
  chat_open         BOOLEAN NOT NULL DEFAULT TRUE,
  -- 'Cancelled' is a terminal phase, not a stage: it suppresses live
  -- tracking and closes every self-service purchase and change.
  cancelled_at        TIMESTAMPTZ,
  cancellation_reason TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Additive migration for databases created before cancellation existed.
ALTER TABLE events ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE events ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;

-- Google Calendar sync: id of the mirrored event in the shared team calendar.
ALTER TABLE events ADD COLUMN IF NOT EXISTS google_calendar_event_id TEXT;

-- Movie Night: the film the customer picked (previously dropped at checkout).
ALTER TABLE events ADD COLUMN IF NOT EXISTS movie_id TEXT;
-- Custom-theme brief carried from the booking (older DBs may lack the column).
ALTER TABLE events ADD COLUMN IF NOT EXISTS custom_theme_brief JSONB;
-- A free-text address / Google Maps link the team can set for the event (esp.
-- converted/manual bookings that never captured a map pin). The exact pin, when
-- known, still lives in map_lat/map_lng.
ALTER TABLE events ADD COLUMN IF NOT EXISTS location_note TEXT;
-- A note the owner/manager writes for the team about this event (e.g. something
-- the customer said) — internal, shown to everyone working the event.
ALTER TABLE events ADD COLUMN IF NOT EXISTS team_note TEXT;
-- The customer hasn't fixed an event date yet. event_date stays NOT NULL (a
-- placeholder), but while this is true the app/receipt show "TBD" and no
-- date-based customer reminder is sent. Cleared when a real date is set.
ALTER TABLE events ADD COLUMN IF NOT EXISTS date_tbd BOOLEAN NOT NULL DEFAULT FALSE;

-- Where an event came from. NULL = a normal app/dashboard booking.
-- 'quickbooks_import' = a past WhatsApp party converted from historical_orders
-- so it's a first-class event (feedback, unified history), not split by source.
ALTER TABLE events ADD COLUMN IF NOT EXISTS source TEXT;

-- Feedback-reminder cadence: a customer who didn't rate their party after it
-- ended is nudged again every 3 days for up to two weeks, then left alone.
-- These track the last nudge + how many, so reminders never spam and stop the
-- moment a rating is submitted. NULL/0 for every event before this existed.
ALTER TABLE events ADD COLUMN IF NOT EXISTS feedback_reminded_at TIMESTAMPTZ;
ALTER TABLE events ADD COLUMN IF NOT EXISTS feedback_reminder_count INT NOT NULL DEFAULT 0;

-- Drivers roster. Shan is the main driver; for far / multiple same-day events we
-- hire drivers with their own car (kind 'own_car') or a part-timer to drive the
-- company van (kind 'van'). Kept OUT of team_members so freelance drivers don't
-- clutter HR. Their WhatsApp number lets the driver-notification pipeline reach
-- whoever is assigned to an event's driver slot (matched by name to
-- event_staff.part_time_name). Seeded from DRIVERS_SEED (phones out of git).
CREATE TABLE IF NOT EXISTS drivers (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  phone      TEXT,
  kind       TEXT NOT NULL DEFAULT 'own_car', -- 'main' | 'own_car' | 'van'
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS drivers_name_key ON drivers (lower(name));

CREATE TABLE IF NOT EXISTS event_services (
  id          SERIAL PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  service_id  TEXT REFERENCES services(id),
  label       TEXT NOT NULL,
  quantity    INT NOT NULL DEFAULT 1,
  amount_fils BIGINT NOT NULL DEFAULT 0,
  source      TEXT NOT NULL DEFAULT 'booking',   -- booking | addon
  order_id    TEXT REFERENCES orders(id)
);

CREATE TABLE IF NOT EXISTS event_setup_photos (
  id          SERIAL PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  item_key    TEXT NOT NULL,
  photo_url   TEXT,
  description TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Delivery tracking: truck size + customer price per delivery. A row keyed by
-- event_id carries the truck/price for an event's delivery; a row with event_id
-- NULL is a MANUAL delivery (external driver, no event) the owner added.
CREATE TABLE IF NOT EXISTS deliveries (
  id           BIGSERIAL PRIMARY KEY,
  event_id     TEXT UNIQUE,            -- one row per event; NULL = manual delivery
  del_date     DATE,
  driver_name  TEXT,
  driver_type  TEXT,                   -- own_van | part_time | external
  emirate      TEXT,
  truck        TEXT,                   -- small | big
  price_fils   BIGINT,                 -- customer charge (from schedule or override)
  price_manual BOOLEAN NOT NULL DEFAULT false,
  note         TEXT,
  created_by   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Part-timer contacts (clowns / face-painters) — name + phone, so payout
-- WhatsApps can reach them. Seeded from PARTTIMERS_SEED (PII kept out of git).
CREATE TABLE IF NOT EXISTS part_timers (
  id        BIGSERIAL PRIMARY KEY,
  name      TEXT NOT NULL,
  name_norm TEXT NOT NULL UNIQUE,     -- lower(btrim(name)) — match key
  phone     TEXT,
  active    BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Monthly payout record: who was paid, for which month, how much, with the
-- transfer receipt — so a person is marked paid and the receipt is on file.
CREATE TABLE IF NOT EXISTS staff_payments (
  id          BIGSERIAL PRIMARY KEY,
  person_name TEXT NOT NULL,
  person_kind TEXT NOT NULL,          -- part_timer | driver
  month       TEXT NOT NULL,          -- YYYY-MM
  amount_fils BIGINT NOT NULL DEFAULT 0,
  receipt_url TEXT,
  paid_by     TEXT,
  paid_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (person_kind, person_name, month)
);

-- Dedup marker so the monthly part-timer/driver email is sent once per month.
CREATE TABLE IF NOT EXISTS staff_pay_reports (
  month   TEXT PRIMARY KEY,   -- YYYY-MM (the month the report covers)
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Post-event photo gallery: the owner/team upload photos of the finished party.
CREATE TABLE IF NOT EXISTS event_photos (
  id          BIGSERIAL PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  url         TEXT NOT NULL,
  uploaded_by TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS event_photos_event_idx ON event_photos (event_id);

-- A hold is temporary (expires_at) and becomes a firm reservation on
-- payment. Both live here so the transition is a status update.
CREATE TABLE IF NOT EXISTS inventory_holds (
  id          BIGSERIAL PRIMARY KEY,
  asset_code  TEXT NOT NULL REFERENCES inventory_assets(code),
  order_id    TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  event_id    TEXT,
  starts_at   TIMESTAMPTZ NOT NULL,   -- event start MINUS prep buffer
  ends_at     TIMESTAMPTZ NOT NULL,   -- event end PLUS breakdown buffer
  expires_at  TIMESTAMPTZ,            -- NULL once reserved
  status      TEXT NOT NULL DEFAULT 'held',  -- held | reserved | released
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inventory_holds_asset_idx
  ON inventory_holds (asset_code, status, starts_at, ends_at);

CREATE TABLE IF NOT EXISTS team_members (
  id      TEXT PRIMARY KEY,
  name    TEXT NOT NULL,
  role    TEXT NOT NULL,
  color   TEXT NOT NULL DEFAULT '#F06CA8',
  active  BOOLEAN NOT NULL DEFAULT TRUE
);

-- Additive: dashboard access level (owner | manager | employee) and a
-- personal login token, so staff sign in as themselves with the right scope.
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS access_level TEXT NOT NULL DEFAULT 'employee';
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS access_token TEXT;

CREATE TABLE IF NOT EXISTS event_team (
  event_id  TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES team_members(id),
  PRIMARY KEY (event_id, member_id)
);

CREATE TABLE IF NOT EXISTS event_tasks (
  id          BIGSERIAL PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  department  TEXT NOT NULL,
  title       TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open',   -- open | done | blocked
  blocked_reason TEXT,
  due_at      TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS event_tasks_event_idx ON event_tasks (event_id, department);

CREATE TABLE IF NOT EXISTS messages (
  id         BIGSERIAL PRIMARY KEY,
  event_id   TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  sender     TEXT NOT NULL,          -- customer | team
  author     TEXT,                   -- staff display name; never a phone number
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS designs (
  id          BIGSERIAL PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  version     INT NOT NULL,
  image_url   TEXT,
  status      TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | changes_requested
  customer_note TEXT,
  decided_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS designs_event_version_idx ON designs (event_id, version);

CREATE TABLE IF NOT EXISTS loyalty_transactions (
  id          BIGSERIAL PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  event_id    TEXT,
  order_id    TEXT,
  points      INT NOT NULL,
  reason      TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Hot-path indexes (2026-09-13 review), placed after their tables exist.
CREATE INDEX IF NOT EXISTS event_services_event_idx ON event_services (event_id);
CREATE INDEX IF NOT EXISTS messages_event_idx ON messages (event_id);
CREATE INDEX IF NOT EXISTS loyalty_tx_customer_idx ON loyalty_transactions (customer_id);

CREATE TABLE IF NOT EXISTS notifications (
  id          BIGSERIAL PRIMARY KEY,
  event_id    TEXT,
  channel     TEXT NOT NULL,       -- email | push | ops_alert
  template    TEXT NOT NULL,
  scheduled_for TIMESTAMPTZ,
  sent_at     TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  payload     JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notifications_pending_idx
  ON notifications (scheduled_for) WHERE sent_at IS NULL AND cancelled_at IS NULL;
-- Customer-facing rows are also delivered over WhatsApp (in parallel to email);
-- this stamps the WhatsApp send independently so each channel retries on its own.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS whatsapp_sent_at TIMESTAMPTZ;
-- The WhatsApp sweep scans rows whose EMAIL already sent (sent_at set) but whose
-- WhatsApp is still pending (whatsapp_sent_at IS NULL) — those fail the predicate
-- of notifications_pending_idx above, so this partial index keeps that sweep from
-- seq-scanning the table as it grows. (Defined after the column it references.)
CREATE INDEX IF NOT EXISTS notifications_wa_pending_idx
  ON notifications (scheduled_for) WHERE whatsapp_sent_at IS NULL AND cancelled_at IS NULL;

-- ── Cancellations & refunds ──────────────────────────────────────────────
-- One row per cancelled order. The refund amount is computed on the server
-- from the approved policy (see packages/shared/src/refund.ts) at cancellation
-- time and frozen here, so the customer, the team and the eventual money-out
-- all agree on one number. refund_status: pending → processing → processed /
-- failed. The actual money-out is still the staff-only refund route.
CREATE TABLE IF NOT EXISTS cancellations (
  order_id            TEXT PRIMARY KEY REFERENCES orders(id),
  event_id            TEXT,
  cancelled_by        TEXT NOT NULL DEFAULT 'customer',   -- customer | staff
  reason              TEXT,
  total_paid_fils     INTEGER NOT NULL,
  delivery_fils       INTEGER NOT NULL DEFAULT 0,
  non_refundable_fils INTEGER NOT NULL DEFAULT 0,
  party_value_fils    INTEGER NOT NULL DEFAULT 0,
  refund_percent      INTEGER NOT NULL DEFAULT 0,
  refund_amount_fils  INTEGER NOT NULL DEFAULT 0,
  refund_status       TEXT NOT NULL DEFAULT 'pending',    -- pending|processing|processed|failed|none
  refund_reference    TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at        TIMESTAMPTZ
);

-- Sequences for the human-facing identifiers.
CREATE SEQUENCE IF NOT EXISTS order_ref_seq START 1;
CREATE SEQUENCE IF NOT EXISTS event_ref_seq START 187;

-- ── Consumables inventory ────────────────────────────────────────────────
-- Durable assets (machines, inflatables) live in inventory_assets and are
-- double-booking-protected via inventory_holds. Consumables are single-use
-- counted stock (plates, cups, cutlery, water) drawn down per event.
CREATE TABLE IF NOT EXISTS consumables (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  category       TEXT NOT NULL DEFAULT 'general',   -- plates | cups | cutlery | water | ...
  unit           TEXT NOT NULL DEFAULT 'pcs',
  on_hand        INT NOT NULL DEFAULT 0,
  reorder_level  INT NOT NULL DEFAULT 0,
  per_guest      BOOLEAN NOT NULL DEFAULT FALSE,     -- auto-deduct children_count per booking
  per_event_qty  INT NOT NULL DEFAULT 0,             -- flat auto-deduction per booking
  supplier       TEXT,
  active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every draw-down (auto on booking, or manual) — the audit behind on_hand.
CREATE TABLE IF NOT EXISTS consumable_usage (
  id             BIGSERIAL PRIMARY KEY,
  consumable_id  TEXT NOT NULL REFERENCES consumables(id),
  event_id       TEXT,
  order_id       TEXT,
  quantity       INT NOT NULL,                       -- negative = restock
  reason         TEXT NOT NULL DEFAULT 'event',      -- event | manual | restock
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS consumable_usage_event_idx ON consumable_usage (event_id);

-- Field team reports of missing / to-order items (#29).
CREATE TABLE IF NOT EXISTS missing_items (
  id           BIGSERIAL PRIMARY KEY,
  item         TEXT NOT NULL,
  quantity     INT NOT NULL DEFAULT 1,
  event_id     TEXT,
  supplier     TEXT,
  status       TEXT NOT NULL DEFAULT 'requested',    -- requested | ordered | received | cancelled
  reported_by  TEXT,
  note         TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Owner/manager can hand a missing item to a specific person to sort out; that
-- person then gets the same ordered/received/cancelled actions on it.
ALTER TABLE missing_items ADD COLUMN IF NOT EXISTS assigned_to   TEXT;
ALTER TABLE missing_items ADD COLUMN IF NOT EXISTS assigned_name TEXT;
-- Optional photo (a reference shot of exactly what's needed, or proof once bought).
ALTER TABLE missing_items ADD COLUMN IF NOT EXISTS photo_url     TEXT;
-- Where to buy it (area / emirate) — so the driver's shopping run is organised
-- by supplier + location.
ALTER TABLE missing_items ADD COLUMN IF NOT EXISTS location      TEXT;
-- When the status last changed (received/cancelled/ordered) — the auto low-stock
-- sweep uses this so it doesn't recreate an item that was JUST handled.
ALTER TABLE missing_items ADD COLUMN IF NOT EXISTS actioned_at   TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS missing_items_status_idx ON missing_items (status, created_at);

-- ── Ratings & tips (#30) ─────────────────────────────────────────────────
-- After an event, the customer rates it (1–5 + feedback) and can leave a tip
-- for the whole crew or a specific member. A tip is a real Ziina payment: it
-- rides the normal order→payment→webhook rail as a 'tip'-kind order, and is
-- marked paid only on a provider-confirmed webhook — never optimistically.
CREATE TABLE IF NOT EXISTS event_ratings (
  id          BIGSERIAL PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  customer_id TEXT REFERENCES customers(id),
  stars       INT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  feedback    TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- One rating per event; a re-submit updates it (handled with ON CONFLICT).
CREATE UNIQUE INDEX IF NOT EXISTS event_ratings_event_idx ON event_ratings (event_id);

CREATE TABLE IF NOT EXISTS tips (
  id          BIGSERIAL PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  order_id    TEXT REFERENCES orders(id),          -- the tip's own payment order
  member_id   TEXT REFERENCES team_members(id),    -- NULL = whole team
  amount_fils BIGINT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending',      -- pending | paid | failed
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS tips_event_idx  ON tips (event_id);
CREATE INDEX IF NOT EXISTS tips_member_idx ON tips (member_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS tips_order_idx ON tips (order_id) WHERE order_id IS NOT NULL;

-- ── Expenses & finance (#31) ─────────────────────────────────────────────
-- QuickBooks-style expense log. Owner/CEO dashboards read revenue from paid
-- orders (bookings + add-ons; tips are pass-through to staff, never revenue)
-- and subtract these to show net profit. receipt_url is filled once image
-- storage is wired; the amount and category work without it.
CREATE TABLE IF NOT EXISTS expenses (
  id           BIGSERIAL PRIMARY KEY,
  category     TEXT NOT NULL DEFAULT 'general',  -- inventory | salaries | rent | fuel | marketing | maintenance | supplies | utilities | other
  description  TEXT NOT NULL,
  amount_fils  BIGINT NOT NULL CHECK (amount_fils >= 0),
  vendor       TEXT,
  event_id     TEXT REFERENCES events(id) ON DELETE SET NULL,  -- optional: cost tied to a job
  spent_on     DATE NOT NULL DEFAULT current_date,
  receipt_url  TEXT,
  recorded_by  TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- How the expense was paid (cash | card | bank_transfer | cheque | other).
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS payment_method TEXT;
-- Optional free-text note the approver adds (saved with the expense/receipt).
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS note TEXT;
-- Provenance. 'manual' (owner via Add Expense) counts toward the live profit
-- picture; 'quickbooks' rows are pulled from the QB ledger for their receipt
-- images + itemised history — they are ALREADY inside the imported P&L
-- aggregate (finance_years), so they are EXCLUDED from live sums to avoid
-- double-counting. qb_id is the QuickBooks Purchase id, used to sync
-- idempotently (re-running the sync updates rather than duplicates).
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS qb_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS expenses_qb_id_idx ON expenses (qb_id) WHERE qb_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS expenses_spent_idx ON expenses (spent_on);
CREATE INDEX IF NOT EXISTS expenses_category_idx ON expenses (category, spent_on);

-- ── Bank Inbox (#16) ─────────────────────────────────────────────────────────
-- Every bank movement (purchase / withdrawal / transfer) parsed from a RAKBANK
-- alert lands here as a PENDING row. Marsha attaches the receipt and approves →
-- it posts to `expenses` (source='bank'). Ignoring a row is OWNER-ONLY. raw_text
-- is always kept (nothing dropped) even if parsing is partial. dedupe_key stops
-- a re-forwarded alert from creating a duplicate.
CREATE TABLE IF NOT EXISTS bank_transactions (
  id           BIGSERIAL PRIMARY KEY,
  posted_on    DATE,                              -- transaction date (from the alert)
  amount_fils  BIGINT NOT NULL DEFAULT 0,
  direction    TEXT NOT NULL DEFAULT 'debit',     -- debit | credit
  kind         TEXT NOT NULL DEFAULT 'purchase',  -- purchase | withdrawal | transfer | other
  merchant     TEXT,                              -- merchant / description
  card_mask    TEXT,                              -- e.g. 546750******4008
  raw_text     TEXT,                              -- full alert body, for review
  source       TEXT NOT NULL DEFAULT 'rakbank_email',
  dedupe_key   TEXT UNIQUE,                       -- hash of the alert, blocks re-forward dupes
  status       TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | ignored
  expense_id   BIGINT REFERENCES expenses(id) ON DELETE SET NULL,
  receipt_url  TEXT,
  decided_by   TEXT,
  decided_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bank_tx_status_idx ON bank_transactions (status, created_at DESC);

-- ── Staff scheduling: days off & birthdays (#28) ─────────────────────────
-- Birthdays live on the member; the team sees whose is coming up. Days off
-- are date ranges the calendar layers on top of events so nobody is rostered
-- while away. Managers approve; the crew can request.
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS birthday DATE;
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS phone TEXT;

CREATE TABLE IF NOT EXISTS staff_days_off (
  id         BIGSERIAL PRIMARY KEY,
  member_id  TEXT NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date   DATE NOT NULL,
  reason     TEXT,
  status     TEXT NOT NULL DEFAULT 'approved',  -- requested | approved | denied
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS days_off_member_idx ON staff_days_off (member_id, start_date);
CREATE INDEX IF NOT EXISTS days_off_range_idx ON staff_days_off (start_date, end_date);

-- ── Annual Leave (entitlement, accrual, requests & approval) ──────────────────
-- Each member accrues paid annual leave pro-rata from their employment start
-- date (rate = annual entitlement ÷ 12, so ~2.5 days per completed month for a
-- 30-day entitlement). The entitlement and rate live in settings
-- (leave.annualEntitlementDays / leave.accrualPerMonth) so the owner can change
-- them without a deploy. Balance is computed LIVE: accrued − approved − pending,
-- so a request can never be deducted twice and nothing is deducted before
-- approval. An approved request also drops a linked staff_days_off row, which
-- is what makes the person Unavailable on the calendar and in auto-staffing.
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS employment_start_date DATE;
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS employment_end_date DATE;   -- contract end; caps accrual
-- Leave already taken BEFORE this system existed (e.g. a long-serving member
-- who used their annual leave every year off-system). Counted as "used" so the
-- live balance isn't an inflated cumulative pile. One-off backfill, owner-set.
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS leave_opening_used_days NUMERIC NOT NULL DEFAULT 0;
-- Free-text HR note on the member's employment history (breaks, non-renewals,
-- transfers). Documentation only; shown to owner/manager on the Team screen.
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS employment_note TEXT;
-- The member's recurring WEEKLY day off (rest day), 0=Sunday … 6=Saturday
-- (matches JS getUTCDay). NULL = none set. The auto-staffing engine keeps them
-- free on this weekday and it shows on their profile.
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS weekly_day_off SMALLINT;
-- Salary increment note shown on the member's profile (free text — e.g. the new
-- salary / effective date). NULL = none recorded.
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS salary_increment_note TEXT;
ALTER TABLE staff_days_off ADD COLUMN IF NOT EXISTS leave_request_id BIGINT;  -- set when the day-off came from an approved leave

CREATE TABLE IF NOT EXISTS leave_requests (
  id            BIGSERIAL PRIMARY KEY,
  member_id     TEXT NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  start_date    DATE NOT NULL,
  end_date      DATE NOT NULL,
  days          INT  NOT NULL CHECK (days > 0),   -- inclusive calendar days requested
  reason        TEXT,
  status        TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | rejected | cancelled
  submitted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_by    TEXT,                             -- name of the owner/manager who decided
  decided_at    TIMESTAMPTZ,
  decision_note TEXT,
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS leave_requests_member_idx ON leave_requests (member_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS leave_requests_status_idx ON leave_requests (status);

-- A member's request to CHANGE their recurring weekly rest day. The day itself
-- is normally set by managers on the Team screen; this is the self-service
-- "please move my day off" flow that goes to the owner or Marsha for approval.
-- On approval the new day is written to team_members.weekly_day_off.
CREATE TABLE IF NOT EXISTS day_off_change_requests (
  id            BIGSERIAL PRIMARY KEY,
  member_id     TEXT NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  requested_day SMALLINT NOT NULL CHECK (requested_day BETWEEN 0 AND 6),  -- 0=Sun … 6=Sat
  reason        TEXT,
  status        TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | rejected | cancelled
  submitted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_by    TEXT,
  decided_at    TIMESTAMPTZ,
  decision_note TEXT
);
CREATE INDEX IF NOT EXISTS dayoff_change_member_idx ON day_off_change_requests (member_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS dayoff_change_status_idx ON day_off_change_requests (status);

-- Performance feedback history — every note a manager/owner writes for a member
-- is kept (not just the latest), and shown on the member's profile newest-first.
CREATE TABLE IF NOT EXISTS staff_feedback (
  id         BIGSERIAL PRIMARY KEY,
  member_id  TEXT NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  ftype      TEXT,                     -- praise | improvement | general
  body       TEXT NOT NULL,
  event_id   TEXT,                     -- optional related event
  created_by TEXT,                     -- who wrote it
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_feedback_member_idx ON staff_feedback (member_id, created_at DESC);

-- Disciplinary warnings (إنذار). A warning wipes that month's competition
-- points (and therefore the points-based bonus) for the member. Tips and
-- commissions are separate and are NOT affected. `ym` is the 'YYYY-MM' the
-- warning applies to.
CREATE TABLE IF NOT EXISTS staff_warnings (
  id             BIGSERIAL PRIMARY KEY,
  member_id      TEXT NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  ym             TEXT NOT NULL,                -- 'YYYY-MM' the warning is logged against
  reason         TEXT,
  -- When TRUE the warning wipes that month's competition points. When FALSE it
  -- is recorded on the member's file but does NOT touch their points (an owner
  -- exception — "documented, but don't penalise this month").
  affects_points BOOLEAN NOT NULL DEFAULT TRUE,
  created_by     TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member_id, ym)
);
-- Richer HR fields on a warning: its level/type, the date it was issued, and how
-- long it stays valid on the member's record.
ALTER TABLE staff_warnings ADD COLUMN IF NOT EXISTS wtype       TEXT;  -- documented|first|second|final
ALTER TABLE staff_warnings ADD COLUMN IF NOT EXISTS issued_date DATE;  -- when the warning was issued
ALTER TABLE staff_warnings ADD COLUMN IF NOT EXISTS valid_until DATE;  -- record validity end (NULL = no expiry)
-- Salary deduction that came with the warning (percent of the month's salary).
-- 0 = none. Standard ladder: 1st 0%, 2nd 10%, Final 16%. This is the disciplinary
-- salary penalty and is separate from the competition-points effect.
ALTER TABLE staff_warnings ADD COLUMN IF NOT EXISTS salary_deduction_pct INT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS staff_warnings_ym_idx ON staff_warnings (ym);

-- ── Email marketing (#26) ────────────────────────────────────────────────
-- Customers opt out here; campaigns send only to opted-in addresses. A
-- campaign can be sent now or scheduled (a boot sweep sends due ones).
ALTER TABLE customers ADD COLUMN IF NOT EXISTS email_opt_out BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS email_campaigns (
  id            BIGSERIAL PRIMARY KEY,
  subject       TEXT NOT NULL,
  body_html     TEXT NOT NULL,
  audience      TEXT NOT NULL DEFAULT 'all',   -- all | past_customers | no_recent_booking
  status        TEXT NOT NULL DEFAULT 'draft', -- draft | scheduled | sending | sent | failed
  scheduled_for TIMESTAMPTZ,
  sent_at       TIMESTAMPTZ,
  recipient_count INT NOT NULL DEFAULT 0,
  sent_count    INT NOT NULL DEFAULT 0,
  created_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_campaigns_status_idx ON email_campaigns (status, scheduled_for);
-- Approval workflow: a campaign must be approved (Manager/CEO) before it sends.
-- status also allows: pending_approval | approved | rejected.
ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS approved_by TEXT;
ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
-- Smart-marketing suggestions (e.g. event anniversary) are stored as normal
-- campaigns; this marks the source and its target so we never suggest twice.
ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS source TEXT;         -- manual | anniversary
ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS dedupe_key TEXT;     -- unique-ish suggestion key
CREATE UNIQUE INDEX IF NOT EXISTS email_campaigns_dedupe_idx ON email_campaigns (dedupe_key) WHERE dedupe_key IS NOT NULL;
-- Engagement counters for a campaign, updated from Resend delivery webhooks.
ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS delivered_count INT NOT NULL DEFAULT 0;
ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS opened_count    INT NOT NULL DEFAULT 0;
ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS clicked_count   INT NOT NULL DEFAULT 0;
ALTER TABLE email_campaigns ADD COLUMN IF NOT EXISTS bounced_count   INT NOT NULL DEFAULT 0;

-- Never email these again (hard bounce / spam complaint), from Resend webhooks.
CREATE TABLE IF NOT EXISTS email_suppression (
  email      TEXT PRIMARY KEY,
  reason     TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- One row per marketing send — powers the frequency cap + per-campaign attribution.
CREATE TABLE IF NOT EXISTS email_send_log (
  id          BIGSERIAL PRIMARY KEY,
  campaign_id BIGINT,
  email       TEXT NOT NULL,
  kind        TEXT,            -- customer | corporate
  sent_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_send_log_email_idx ON email_send_log (lower(email), sent_at);
CREATE INDEX IF NOT EXISTS email_send_log_campaign_idx ON email_send_log (campaign_id);

-- ── Corporate / B2B leads (schools, universities, hospitals, clinics, banks,
-- government, companies, new shops) — a directory the team can email for event
-- bookings. Auto-grown weekly from Google Places + team imports; auto-categorised.
CREATE TABLE IF NOT EXISTS corporate_leads (
  id            BIGSERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  category      TEXT NOT NULL DEFAULT 'other', -- school|nursery|university|hospital|clinic|bank|government|company|new_shop|other
  email         TEXT,
  contact_name  TEXT,
  phone         TEXT,
  emirate       TEXT,
  website       TEXT,
  notes         TEXT,
  status        TEXT NOT NULL DEFAULT 'new',   -- new|contacted|interested|booked|not_interested
  email_opt_out BOOLEAN NOT NULL DEFAULT FALSE,
  source        TEXT,                          -- places|import|manual|curated
  external_id   TEXT,                          -- Google Place id (dedupe key for auto-collect)
  enriched_at   TIMESTAMPTZ,                   -- when we last tried to pull an email from the website
  added_by      TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE corporate_leads ADD COLUMN IF NOT EXISTS procurement_checked BOOLEAN NOT NULL DEFAULT FALSE;
-- Outreach sequence tracking (B2B follow-up): when we first emailed a company,
-- when we sent the 2-week reminder, and when they replied. Drives the automatic
-- follow-up and the "interested" detection.
ALTER TABLE corporate_leads ADD COLUMN IF NOT EXISTS first_contacted_at TIMESTAMPTZ;
ALTER TABLE corporate_leads ADD COLUMN IF NOT EXISTS reminded_at TIMESTAMPTZ;
ALTER TABLE corporate_leads ADD COLUMN IF NOT EXISTS replied_at TIMESTAMPTZ;
ALTER TABLE corporate_leads ADD COLUMN IF NOT EXISTS reply_snippet TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS corporate_leads_ext_idx ON corporate_leads (external_id) WHERE external_id IS NOT NULL;

-- Tiny key→timestamp store for periodic-job guards (e.g. daily corp collect).
CREATE TABLE IF NOT EXISTS app_kv (k TEXT PRIMARY KEY, v TIMESTAMPTZ NOT NULL DEFAULT now());
-- Text key/value store for small server-side secrets/tokens (e.g. the Zoho
-- refresh token). Separate from app_kv, whose value column is a timestamp.
CREATE TABLE IF NOT EXISTS app_secrets (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS corporate_leads_email_idx ON corporate_leads (lower(email)) WHERE email IS NOT NULL AND email <> '';
CREATE INDEX IF NOT EXISTS corporate_leads_cat_idx ON corporate_leads (category, status);

-- Owner-authored overrides for a marketing occasion: the suggested services the
-- email lists, an optional custom intro, and a customer-only offer line. Saved so
-- every future year's auto-draft reuses them.
CREATE TABLE IF NOT EXISTS occasion_settings (
  slug        TEXT PRIMARY KEY,
  services    TEXT,   -- one service per line; overrides the built-in list
  intro       TEXT,   -- optional custom intro paragraph
  offer       TEXT,   -- optional offer/discount line shown to CUSTOMERS only
  custom_body_consumer TEXT, -- learned from owner edits: full customer email body
  custom_body_corp     TEXT, -- learned from owner edits: full company email body
  updated_by  TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE occasion_settings ADD COLUMN IF NOT EXISTS custom_body_consumer TEXT;
ALTER TABLE occasion_settings ADD COLUMN IF NOT EXISTS custom_body_corp TEXT;

-- ── Push notifications (#20) ─────────────────────────────────────────────
-- Device tokens for FCM. owner_type is 'staff' or 'customer'; a token is
-- unique (re-registration upserts). Sends go through Firebase HTTP v1.
CREATE TABLE IF NOT EXISTS device_tokens (
  id          BIGSERIAL PRIMARY KEY,
  owner_type  TEXT NOT NULL,                 -- staff | customer
  owner_id    TEXT NOT NULL,
  token       TEXT NOT NULL,
  platform    TEXT NOT NULL DEFAULT 'ios',   -- ios | android | web
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS device_tokens_token_idx ON device_tokens (token);
CREATE INDEX IF NOT EXISTS device_tokens_owner_idx ON device_tokens (owner_type, owner_id);

-- Web Push (VAPID) subscriptions for browser/PWA notifications (staff phones).
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id          BIGSERIAL PRIMARY KEY,
  owner_type  TEXT NOT NULL,                 -- staff | customer
  owner_id    TEXT NOT NULL,
  endpoint    TEXT NOT NULL,
  p256dh      TEXT NOT NULL,                 -- client public key (base64url)
  auth        TEXT NOT NULL,                 -- client auth secret (base64url)
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_endpoint_idx ON push_subscriptions (endpoint);
CREATE INDEX IF NOT EXISTS push_subscriptions_owner_idx ON push_subscriptions (owner_type, owner_id);

-- Story Studio: a library of daily-story images + captions with a schedule, so a
-- story can be prepared once and posted (to Instagram / WhatsApp) each day.
CREATE TABLE IF NOT EXISTS marketing_stories (
  id             BIGSERIAL PRIMARY KEY,
  image_url      TEXT NOT NULL,
  caption_en     TEXT,
  caption_ar     TEXT,
  link_url       TEXT,                          -- optional swipe-up / booking link
  scheduled_date DATE,                          -- the day it should go out (NULL = unscheduled queue)
  posted_at      TIMESTAMPTZ,                   -- set when it's been posted
  posted_to      TEXT,                          -- e.g. 'instagram', 'whatsapp', 'both'
  created_by     TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_stories_sched_idx ON marketing_stories (scheduled_date);
CREATE INDEX IF NOT EXISTS marketing_stories_posted_idx ON marketing_stories (posted_at);

-- Dedupe the once-a-day "today's story is ready to post" reminder (one per Dubai day).
CREATE TABLE IF NOT EXISTS story_reminders (
  ymd     DATE PRIMARY KEY,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Monthly finance report (#31) ─────────────────────────────────────────
-- Managers can receive a monthly finance summary by email. Staff emails let
-- owner/manager members receive it; finance_reports dedupes the auto-send so
-- the sweep mails each month exactly once.
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS email TEXT;

CREATE TABLE IF NOT EXISTS finance_reports (
  month      TEXT PRIMARY KEY,            -- YYYY-MM
  sent_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  recipients INT NOT NULL DEFAULT 0
);

-- ── WhatsApp leads (#32) ─────────────────────────────────────────────────
-- Every enquiry that arrives on WhatsApp, keyed by the customer's number.
--
-- This is the record Eventana has never had: the ads buy conversations, but
-- until now nothing wrote down who asked, for WHICH DATE, and whether it
-- turned into a booking. `ctwa_clid` is the click id Meta attaches to a
-- click-to-WhatsApp message, so a lead here can be traced to the exact ad —
-- and joined to `orders` once the same number pays.
--
-- One row per phone number: a customer who asks again about a second party
-- updates their row rather than creating a duplicate lead.
CREATE TABLE IF NOT EXISTS whatsapp_leads (
  id               BIGSERIAL PRIMARY KEY,
  phone            TEXT NOT NULL UNIQUE,     -- digits only, with country code
  name             TEXT,                     -- WhatsApp profile name
  event_date       DATE,                     -- the party date, once known
  emirate          TEXT,
  -- new: just messaged · quoted: given a price · confirmed: said yes on
  -- WhatsApp · booked: an order was paid · lost: went quiet or declined
  status           TEXT NOT NULL DEFAULT 'new',
  ctwa_clid        TEXT,                     -- Meta click-to-WhatsApp click id
  source_ad_id     TEXT,                     -- the ad that produced the click
  source_headline  TEXT,
  notes            TEXT,
  message_count    INT NOT NULL DEFAULT 0,
  first_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_at     TIMESTAMPTZ,
  -- Set when this number later completes a paid order, which is what turns
  -- "cost per conversation" into "cost per booking".
  order_id         TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS whatsapp_leads_status_idx ON whatsapp_leads (status, last_message_at DESC);
CREATE INDEX IF NOT EXISTS whatsapp_leads_event_date_idx ON whatsapp_leads (event_date);
CREATE INDEX IF NOT EXISTS whatsapp_leads_ad_idx ON whatsapp_leads (source_ad_id);
-- A booking recorded only as a sales receipt (no order behind it) links its lead here.
ALTER TABLE whatsapp_leads ADD COLUMN IF NOT EXISTS receipt_id BIGINT;
CREATE INDEX IF NOT EXISTS whatsapp_leads_phone9_idx ON whatsapp_leads (right(phone, 9));

-- Every Purchase reported to Meta's Conversions API, one row per booking. The
-- primary key is what keeps a booking from ever being reported twice, whichever
-- path (payment webhook, Ops receipt, converted event) gets there first.
-- booking_key = the order id, or 'receipt-<id>' for a receipt with no order.
CREATE TABLE IF NOT EXISTS meta_purchase_reports (
  booking_key     TEXT PRIMARY KEY,
  order_id        TEXT,
  receipt_id      BIGINT,
  lead_id         BIGINT,          -- the whatsapp_leads row it was linked to, if any
  ctwa_clid       TEXT,
  source_ad_id    TEXT,
  waba_id         TEXT,
  value_fils      BIGINT NOT NULL,
  currency        TEXT NOT NULL DEFAULT 'AED',
  action_source   TEXT,            -- business_messaging | chat | website
  status          TEXT NOT NULL,   -- sending | sent | failed
  attempts        INT NOT NULL DEFAULT 1,
  events_received INT,
  error           TEXT,
  sent_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every inbound/outbound WhatsApp message, so a lead's history survives even
-- though the chat itself lives in Meta's app. Append-only.
CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id           BIGSERIAL PRIMARY KEY,
  phone        TEXT NOT NULL,
  wa_message_id TEXT UNIQUE,              -- Meta's id; makes replays a no-op
  direction    TEXT NOT NULL,             -- in | out
  body         TEXT,
  -- 'agent' when this app sent it automatically, 'staff' when a human did.
  sent_by      TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Which of our numbers the message belongs to: '0777' (main number, via 360dialog) or NULL (4077, Meta API). Owner, 29 Nov.
ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS line TEXT;


CREATE INDEX IF NOT EXISTS whatsapp_messages_phone_idx ON whatsapp_messages (phone, created_at);
-- WhatsApp's receipt for messages we sent (sent/delivered/read/failed) and the failure reason.
-- Night sweep 8 Dec: declared here so the webhooks no longer ALTER the table at runtime.
ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS delivery_status TEXT;
ALTER TABLE whatsapp_messages ADD COLUMN IF NOT EXISTS delivery_error TEXT;
-- Night sweep 8 Dec: nearly every lookup matches a number by its last 9 digits (right(phone, 9)),
-- which the (phone, created_at) index can't serve: ~30k sequential scans had read 1.6 billion rows.
CREATE INDEX IF NOT EXISTS whatsapp_messages_p9_idx ON whatsapp_messages (right(phone, 9), created_at);

-- ── Historical financials from QuickBooks (#3) ───────────────────────────────
-- QuickBooks is the single source of truth for the business's real financial
-- history: every sale to date was taken on WhatsApp and booked in QuickBooks,
-- so the live app (which only knows bookings placed THROUGH the app, 2026+)
-- cannot show true revenue/expenses/profit on its own. We import the
-- QuickBooks Profit & Loss here — one row per period (a whole year, or a single
-- month) — with the income total, cost of sales, total expenses, the derived
-- gross/net, and the full income/expense category breakdowns as JSONB. The CEO
-- dashboard reads THIS for the money picture (revenue, expenses, profit, YoY)
-- and keeps the app's own data for operational metrics only (bookings, emirate,
-- event type, funnel) so nothing is ever double-counted.
--
-- Money is fils (1 AED = 100 fils), consistent with the rest of the schema.
CREATE TABLE IF NOT EXISTS historical_financials (
  period            TEXT PRIMARY KEY,               -- 'YYYY' (annual) or 'YYYY-MM'
  period_kind       TEXT NOT NULL DEFAULT 'year',   -- year | month
  income_fils       BIGINT NOT NULL DEFAULT 0,
  cogs_fils         BIGINT NOT NULL DEFAULT 0,
  expenses_fils     BIGINT NOT NULL DEFAULT 0,
  gross_profit_fils BIGINT NOT NULL DEFAULT 0,
  net_income_fils   BIGINT NOT NULL DEFAULT 0,
  income_breakdown  JSONB,                           -- [{ "label": ..., "fils": ... }]
  expense_breakdown JSONB,                           -- [{ "label": ..., "fils": ... }]
  source            TEXT NOT NULL DEFAULT 'quickbooks',
  note              TEXT,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Historical customers (from QuickBooks) ──────────────────────────────────
-- The business's real customer book (≈595 contacts) lived only in QuickBooks —
-- every party was sold on WhatsApp. We migrate it here (name, phone(s), email,
-- emirate) so the CRM and marketing (anniversary/past-customer campaigns) can
-- reach them, WITHOUT polluting the live `customers` table that drives accounts,
-- loyalty and bookings. Deduped by phone where present, else by lower(name).
-- Data is piped straight from the owner's QuickBooks browser into this table via
-- the import endpoint; it never passes through a third party.
CREATE TABLE IF NOT EXISTS historical_customers (
  id           BIGSERIAL PRIMARY KEY,
  full_name    TEXT NOT NULL,
  phone        TEXT,
  phone_alt    TEXT,
  email        TEXT,
  emirate      TEXT,
  bill_address TEXT,
  ship_address TEXT,
  dedupe_key   TEXT NOT NULL,          -- lower(phone digits) or lower(name)
  source       TEXT NOT NULL DEFAULT 'quickbooks',
  imported_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS historical_customers_dedupe_idx ON historical_customers (dedupe_key);
CREATE INDEX IF NOT EXISTS historical_customers_emirate_idx ON historical_customers (emirate);

-- ── Historical orders / invoices (from QuickBooks) ───────────────────────────
-- Every invoice the business raised (all WhatsApp sales) lived only in
-- QuickBooks. We migrate them here so the dashboard can show real order history,
-- reconstruct revenue per year, and reconcile discounts against what was charged
-- — kept separate from live `orders` (which drive live payments/production).
-- Amounts are fils. dedupe_key is the QuickBooks document number (or a synthetic
-- key) so re-running the import updates rather than duplicates.
CREATE TABLE IF NOT EXISTS historical_orders (
  id            BIGSERIAL PRIMARY KEY,
  doc_number    TEXT,                    -- QuickBooks invoice/sales-receipt no.
  txn_type      TEXT,                    -- Invoice | Sales Receipt | Payment | ...
  customer_name TEXT,
  txn_date      DATE,
  product       TEXT,                    -- product/service (e.g. package name)
  memo          TEXT,
  subtotal_fils BIGINT NOT NULL DEFAULT 0,
  discount_fils BIGINT NOT NULL DEFAULT 0,
  tax_fils      BIGINT NOT NULL DEFAULT 0,
  total_fils    BIGINT NOT NULL DEFAULT 0,
  status        TEXT,                    -- Paid | Open | Overdue | ...
  dedupe_key    TEXT NOT NULL,
  source        TEXT NOT NULL DEFAULT 'quickbooks',
  imported_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS historical_orders_dedupe_idx ON historical_orders (dedupe_key);
CREATE INDEX IF NOT EXISTS historical_orders_date_idx ON historical_orders (txn_date);

-- Theme backfill: the team fills the party theme for past sales (QuickBooks
-- history never recorded it). sale_key = 'qb:'||doc_number or 'app:'||event_id.
-- Fed into the CEO "top themes" so the whole year is covered, not just app-era.
CREATE TABLE IF NOT EXISTS sale_themes (
  sale_key   TEXT PRIMARY KEY,
  theme      TEXT NOT NULL,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Finance module (a simple QuickBooks-style set inside the dashboard) ──────
-- Two documents drive Sales & Get Paid:
--   * finance_invoices  — billed, not yet paid → Accounts Receivable.
--   * finance_receipts  — a paid sale → Cash on hand.
-- Both carry their line items as JSONB ([{name, qty, priceFils, amountFils}]),
-- a discount and shipping amount, and a derived total. Numbers come from one
-- shared sequence so invoice/receipt numbers never collide (continuing past the
-- imported QuickBooks history). Customers reference the migrated book.
CREATE SEQUENCE IF NOT EXISTS finance_doc_seq START 1700;
-- Separate running numbers for invoices vs sales receipts (QuickBooks keeps two
-- independent sequences). Aligned to the real max on boot (alignFinanceSequences)
-- so a new document never duplicates a migrated QuickBooks number.
CREATE SEQUENCE IF NOT EXISTS finance_invoice_seq START 1;
CREATE SEQUENCE IF NOT EXISTS finance_receipt_seq START 1;

CREATE TABLE IF NOT EXISTS finance_invoices (
  id            BIGSERIAL PRIMARY KEY,
  number        TEXT NOT NULL UNIQUE,
  customer_id   BIGINT REFERENCES historical_customers(id),
  customer_name TEXT NOT NULL,
  issue_date    DATE NOT NULL DEFAULT current_date,
  due_date      DATE,
  line_items    JSONB NOT NULL DEFAULT '[]',
  subtotal_fils BIGINT NOT NULL DEFAULT 0,
  discount_fils BIGINT NOT NULL DEFAULT 0,
  shipping_fils BIGINT NOT NULL DEFAULT 0,
  total_fils    BIGINT NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'draft',   -- draft | sent | viewed | paid | overdue
  message       TEXT,
  paid_at       TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS finance_invoices_status_idx ON finance_invoices (status, due_date);
-- Sales commission: who brought this corporate/events invoice (e.g. Marsha).
-- Marsha earns 2% of her tagged docs worth ≥ AED 20,000 (events-based only).
-- Set only on MANUAL invoices/receipts the owner approves — never website orders.
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS commission_rep TEXT;
-- Marks invoices carried over from the QuickBooks migration, so (like receipts)
-- they are not double-counted against the Cash-on-hand opening balance.
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS source TEXT;
-- Partial payments: how much the customer has paid so far. Balance due =
-- total_fils - amount_paid_fils. status 'partial' means 0 < paid < total.
-- Accounts Receivable counts the BALANCE, not the whole invoice.
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS amount_paid_fils BIGINT NOT NULL DEFAULT 0;
-- Backfill: an invoice already marked 'paid' has been paid in full, so Cash on
-- hand doesn't drop when the partial-payment column is introduced. ONE-TIME
-- (app_kv marker) — it must not rewrite amount_paid_fils on every boot.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app_kv WHERE k = 'schema_once_invoice_amount_paid_backfill') THEN
    UPDATE finance_invoices SET amount_paid_fils = total_fils WHERE status = 'paid' AND amount_paid_fils = 0;
    INSERT INTO app_kv (k) VALUES ('schema_once_invoice_amount_paid_backfill') ON CONFLICT (k) DO NOTHING;
  END IF;
END
$$;
-- When true, a daily balance reminder (email + WhatsApp, with a pay link) is
-- sent to the customer until the invoice is fully paid. Off by default — the
-- owner turns it on per invoice, so no customer is ever dunned by accident.
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS remind_daily BOOLEAN NOT NULL DEFAULT FALSE;
-- Timestamp of the last balance reminder sent, so the daily sweep fires at most
-- once per day per invoice.
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS last_reminded_at TIMESTAMPTZ;
-- A reusable "pay this balance" checkout link (the same customer checkout page),
-- generated once per invoice and re-used in every reminder.
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS pay_url TEXT;

-- One row per order that paid (part of) an invoice — makes applying a balance
-- payment to its invoice strictly idempotent even if the payment webhook replays.
CREATE TABLE IF NOT EXISTS invoice_payments (
  order_id    TEXT PRIMARY KEY,
  invoice_id  BIGINT NOT NULL,
  amount_fils BIGINT NOT NULL,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Finance documents the owner deliberately DELETED. The QuickBooks history
-- re-import (reconcileInvoicesFromHistory / importReceiptsFromHistory) runs on
-- every boot and would otherwise re-create them from the source data. It skips
-- any (number, doc_type) listed here, so a deleted invoice/receipt stays gone.
CREATE TABLE IF NOT EXISTS finance_deleted_docs (
  number     TEXT NOT NULL,
  doc_type   TEXT NOT NULL,           -- 'invoice' | 'receipt'
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (number, doc_type)
);
-- Party details echoed on the invoice (mirrors finance_receipts).
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS event_for TEXT;
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS theme TEXT;
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS age TEXT;
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS event_time TEXT;
-- Free-text delivery address (villa / building / place name) the team works from.
ALTER TABLE finance_invoices ADD COLUMN IF NOT EXISTS location_note TEXT;

CREATE TABLE IF NOT EXISTS finance_receipts (
  id            BIGSERIAL PRIMARY KEY,
  number        TEXT NOT NULL UNIQUE,
  customer_id   BIGINT REFERENCES historical_customers(id),
  customer_name TEXT NOT NULL,
  date          DATE NOT NULL DEFAULT current_date,
  line_items    JSONB NOT NULL DEFAULT '[]',
  subtotal_fils BIGINT NOT NULL DEFAULT 0,
  discount_fils BIGINT NOT NULL DEFAULT 0,
  shipping_fils BIGINT NOT NULL DEFAULT 0,
  total_fils    BIGINT NOT NULL DEFAULT 0,
  paid_with     TEXT NOT NULL DEFAULT 'Cash',
  message       TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS finance_receipts_date_idx ON finance_receipts (date DESC);
-- 'quickbooks' rows are the migrated history — already baked into the Cash on
-- hand opening balance, so they populate the list but must NOT move the balance
-- again. 'dashboard' rows are new sales made here and DO move Cash on hand.
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'dashboard';
-- The party details a receipt should echo (QuickBooks never had these): the
-- guest-of-honour / baby name and the chosen theme.
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS event_for TEXT;
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS theme TEXT;
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS age TEXT;
-- The party START TIME the receipt should show (the "date" column already holds
-- the event/sale date). Stored as "HH:MM" 24h text, like events.start_time.
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS event_time TEXT;
-- Free-text delivery address (villa / building / place name) the team works from;
-- flows through to the event's location_note when the receipt becomes an event.
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS location_note TEXT;
-- The customer hasn't chosen an event date yet: show "TBD" instead of the
-- placeholder date, on the receipt and in the app.
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS date_tbd BOOLEAN NOT NULL DEFAULT FALSE;
-- When an upcoming sale is turned into an operational event, we link it here so
-- it is never converted twice.
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS event_id TEXT;
-- Link back to the source order so every paid order (web / app / shop / manual
-- pay-link) auto-appears here as a sale exactly once. Partial-unique so manual
-- dashboard receipts (no order) are unaffected.
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS order_id TEXT;
-- Sales commission on a MANUAL sale the owner approves (e.g. Marsha's corporate deal).
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS commission_rep TEXT;
-- The celebration type chosen for a manual sales receipt (id from CELEBRATION_TYPES,
-- e.g. 'kids' / 'graduation' / 'baby'). Carried onto the event so a manual booking
-- is not always a kids birthday. Defaults to 'kids' at INSERT time.
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS celebration_type TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS finance_receipts_order_idx
  ON finance_receipts (order_id) WHERE order_id IS NOT NULL;
-- Refund reflection: when a specific item (or amount) is refunded, the receipt
-- carries the running refunded total + the list of refunded items, so the
-- (re-)emailed receipt and the dashboard show what was returned and the net.
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS refunded_fils BIGINT NOT NULL DEFAULT 0;
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS refunded_items JSONB NOT NULL DEFAULT '[]';
-- BOOKING date (the day the customer actually booked / paid) — DISTINCT from `date`,
-- which for a live sale holds the EVENT (party) date. booked_on is the money-in date
-- and is the basis for all financial + ad calculations; `date` stays the event date
-- that drives the calendar/operations. Backfill once: a reconciled historical row's
-- `date` already is its sale date; every other row's booking day is its creation day.
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS booked_on DATE;
-- (The one-time booked_on backfill UPDATE was removed 2026-11-10: it re-ran on every
-- boot and overwrote receipts whose booking date was deliberately left blank.)
CREATE INDEX IF NOT EXISTS finance_receipts_booked_on_idx ON finance_receipts (booked_on DESC);

-- Manual-order "offers": the team picks the products/package/add-ons only, and
-- the customer opens a unique link, fills in ALL their own details on the normal
-- checkout, and pays. The offer just carries the chosen items + price; a booking
-- is a normal order created by the customer (source 'manual'). One offer yields
-- at most one confirmed booking (status flips to 'used' on payment).
CREATE TABLE IF NOT EXISTS manual_offers (
  token            TEXT PRIMARY KEY,
  celebration_type TEXT NOT NULL,
  package_id       TEXT,
  services         JSONB NOT NULL DEFAULT '[]',   -- [{serviceId, quantity}]
  theme_id         TEXT,
  subtotal_fils    BIGINT NOT NULL DEFAULT 0,      -- items only (delivery added at checkout)
  status           TEXT NOT NULL DEFAULT 'open',   -- open | used
  order_id         TEXT,                           -- the confirmed booking, once paid
  created_by       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Manual price overrides the team can set on an offer: a discount, a fixed
-- delivery value (overrides the emirate-based calc when set), and a manual
-- custom-theme charge. NULL delivery = use the normal automatic delivery.
ALTER TABLE manual_offers ADD COLUMN IF NOT EXISTS discount_fils     BIGINT NOT NULL DEFAULT 0;
ALTER TABLE manual_offers ADD COLUMN IF NOT EXISTS delivery_fils     BIGINT;
ALTER TABLE manual_offers ADD COLUMN IF NOT EXISTS custom_theme_fils BIGINT NOT NULL DEFAULT 0;
-- Ad-hoc products the team typed in that aren't in the catalogue: [{name, priceFils, qty}].
ALTER TABLE manual_offers ADD COLUMN IF NOT EXISTS custom_items JSONB NOT NULL DEFAULT '[]';
-- Reference images the team attached, carried onto the booking so the design
-- team sees them on the event/task: [url, …].
ALTER TABLE manual_offers ADD COLUMN IF NOT EXISTS ref_images JSONB NOT NULL DEFAULT '[]';

-- Extra fields on the existing expense log to match the QuickBooks expense form.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS ref_no TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS tax_fils BIGINT NOT NULL DEFAULT 0;

-- Cash on hand opening balance (the QuickBooks figure at migration time). The
-- live balance = this + receipts + collected invoices − expenses.
INSERT INTO settings (key, value) VALUES ('finance.cashOpeningFils', '13690395'::jsonb)
  ON CONFLICT (key) DO NOTHING;

-- Total expenses per year, summed from a QuickBooks expense report on import.
-- Kept apart from the invoice income so the dashboard can compute real profit
-- per year = (revenue from invoices) − (expenses here), for every year we have.
CREATE TABLE IF NOT EXISTS expense_years (
  year          INT PRIMARY KEY,
  expenses_fils BIGINT NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed: FY2026 year-to-date (Jan 1 – Aug 26 2026), taken straight from the
-- owner's QuickBooks "Profit and Loss by Month" report. ON CONFLICT DO NOTHING
-- so a later dashboard edit (or a full-year restate) is never clobbered on boot.
INSERT INTO historical_financials
  (period, period_kind, income_fils, cogs_fils, expenses_fils, gross_profit_fils, net_income_fils, income_breakdown, expense_breakdown, source, note)
VALUES (
  '2026', 'year',
  47562070, 2419132, 21695279, 45142938, 23447659,
  '[{"label":"Service/Fee Income","fils":42168100},{"label":"Services","fils":9953400},{"label":"Shipping & delivery income","fils":1409970},{"label":"Kids events packages","fils":399900},{"label":"Revenue - general","fils":110000},{"label":"Uncategorised income","fils":30000},{"label":"Discounts given","fils":-6509300}]'::jsonb,
  '[{"label":"Purchase (stock/materials)","fils":8992160},{"label":"Supplies","fils":5357808},{"label":"Stationery & printing","fils":2997200},{"label":"Advertising","fils":1764180},{"label":"Other general & admin","fils":906972},{"label":"Meals & entertainment","fils":601009},{"label":"Payroll","fils":504500},{"label":"Repairs & maintenance","fils":150745},{"label":"Dues & subscriptions","fils":129705},{"label":"Equipment rental","fils":105000},{"label":"Office expenses","fils":100000},{"label":"Travel","fils":86000}]'::jsonb,
  'quickbooks',
  'FY2026 year-to-date (Jan 1 – Aug 26 2026), from QuickBooks Profit & Loss.'
) ON CONFLICT (period) DO NOTHING;

-- ── Smart staff assignment ──────────────────────────────────────────────────
-- Which skills each internal staff member holds (see the staffing rules memo).
CREATE TABLE IF NOT EXISTS staff_skills (
  member_id TEXT NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  skill     TEXT NOT NULL,   -- face_painting | clown | helper | balloon_artist | balloon_twisting | design | leader
  PRIMARY KEY (member_id, skill)
);

-- One staffing slot per required role on an event. The auto-assign engine fills
-- assignee_id from internal staff first; a slot with no internal fit becomes
-- 'part_time_required' until the manager enters part_time_name.
CREATE TABLE IF NOT EXISTS event_staff (
  id             BIGSERIAL PRIMARY KEY,
  event_id       TEXT NOT NULL,
  role           TEXT NOT NULL,        -- skill/role for this slot
  slot           INT  NOT NULL DEFAULT 1,
  assignee_id    TEXT,                 -- internal team_member id, when assigned
  part_time_name TEXT,                 -- entered by owner/manager for a part-timer
  is_leader      BOOLEAN NOT NULL DEFAULT FALSE,
  status         TEXT NOT NULL DEFAULT 'to_confirm', -- to_confirm | assigned | part_time_required | confirmed
  reason         TEXT,
  source         TEXT,                 -- which service/package created this slot
  needs_design   BOOLEAN NOT NULL DEFAULT FALSE,     -- Marsha design step
  start_min      INT,                  -- optional operational window (minutes from midnight)
  end_min        INT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS event_staff_event_idx ON event_staff (event_id);
CREATE INDEX IF NOT EXISTS event_staff_assignee_idx ON event_staff (assignee_id);

-- Manual staffing requirements the owner/manager adds for an event the engine
-- can't read automatically — e.g. a custom "AED 2,900 Offer" that needs
-- 1 balloon artist + 2 clowns. Read on top of the derived requirements.
CREATE TABLE IF NOT EXISTS event_manual_staff (
  event_id  TEXT NOT NULL,
  role      TEXT NOT NULL,
  count     INT  NOT NULL DEFAULT 1,
  PRIMARY KEY (event_id, role)
);

-- Auto-planned staffing slots the owner chose to SUPPRESS for an event — e.g. an
-- optional "Helper" the engine added that this party doesn't need. `n` = how many
-- of that role to remove from the plan (auto + manual). Restorable (row cleared).
CREATE TABLE IF NOT EXISTS event_removed_staff (
  event_id  TEXT NOT NULL,
  role      TEXT NOT NULL,
  n         INT  NOT NULL DEFAULT 1,
  PRIMARY KEY (event_id, role)
);

-- Pre-event preparation tasks (INTERNAL ONLY — never shown to the customer).
-- Auto-generated from a confirmed order's package/services/theme, fair-assigned
-- to qualified staff. Design tasks (Marsha) gate the physical prep that follows.
CREATE TABLE IF NOT EXISTS prep_tasks (
  id            BIGSERIAL PRIMARY KEY,
  event_id      TEXT NOT NULL,
  key           TEXT NOT NULL,             -- template key, unique per event
  title         TEXT NOT NULL,
  category      TEXT NOT NULL DEFAULT 'physical', -- design | physical
  skill         TEXT,                      -- prep-skill the assignee must have
  people_needed INT  NOT NULL DEFAULT 1,
  depends_on_key TEXT,                      -- design task this waits on (dependency)
  due_date      DATE,
  status        TEXT NOT NULL DEFAULT 'not_started', -- not_started | in_progress | waiting_design | ready | completed | issue
  notes         TEXT,
  checklist     JSONB,                     -- [{ label, done }]
  photo_url     TEXT,                      -- proof of preparation
  completed_by  TEXT,
  completed_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, key)
);
CREATE INDEX IF NOT EXISTS prep_tasks_event_idx ON prep_tasks (event_id);
CREATE INDEX IF NOT EXISTS prep_tasks_status_idx ON prep_tasks (status);
-- Manual tasks (owner/manager assigns a to-do to a staff member, no event):
-- event_id is NULL, category='manual'. Relax the NOT NULL so they can exist.
ALTER TABLE prep_tasks ALTER COLUMN event_id DROP NOT NULL;

-- Who is assigned to each prep task (many, for two-person tasks).
CREATE TABLE IF NOT EXISTS prep_task_staff (
  task_id   BIGINT NOT NULL,
  member_id TEXT NOT NULL,
  PRIMARY KEY (task_id, member_id)
);
CREATE INDEX IF NOT EXISTS prep_task_staff_member_idx ON prep_task_staff (member_id);

-- Shop order fulfilment (printed / digital goods, no party): Marsha designs it,
-- the owner approves, then it's emailed to the customer. INTERNAL until sent.
CREATE TABLE IF NOT EXISTS shop_designs (
  order_id    TEXT PRIMARY KEY,
  image_url   TEXT,
  status      TEXT NOT NULL DEFAULT 'awaiting_design', -- awaiting_design | design_ready | sent
  uploaded_by TEXT,
  uploaded_at TIMESTAMPTZ,
  sent_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Activity log for prep-task changes (assignment overrides, completion, issues).
CREATE TABLE IF NOT EXISTS prep_task_log (
  id         BIGSERIAL PRIMARY KEY,
  task_id    BIGINT,
  event_id   TEXT,
  action     TEXT NOT NULL,
  detail     TEXT,
  actor      TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Refunds (tracked, and decoupled from cancellation) ──────────────────────
-- A refund is NOT always a cancellation: a completed event can be partially
-- refunded for a quality issue or a missing item without cancelling anything.
-- Every money-out is logged here with a structured reason so the business can
-- see how many refunds are the customer's choice vs. our own service problems.
CREATE TABLE IF NOT EXISTS refunds (
  id                 BIGSERIAL PRIMARY KEY,
  order_id           TEXT NOT NULL,
  event_id           TEXT,
  customer_id        TEXT,
  amount_fils        BIGINT NOT NULL,
  reason_category    TEXT NOT NULL DEFAULT 'other',  -- customer_cancellation | quality_issue | missing_item | other
  reason_note        TEXT,
  event_cancelled    BOOLEAN NOT NULL DEFAULT FALSE,
  provider_reference TEXT,
  created_by         TEXT,                            -- staff name | 'customer' | 'system'
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS refunds_order_idx  ON refunds (order_id);
CREATE INDEX IF NOT EXISTS refunds_reason_idx ON refunds (reason_category, created_at);
-- The specific event item this refund was for (when the owner refunds a single
-- ordered item rather than a free amount). NULL for whole-amount refunds.
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS item_label TEXT;

-- ── Staff rewards (Achievements) ────────────────────────────────────────────
-- A recorded reward a staff member earned — most importantly the "good customer
-- feedback" reward. Recorded (not just computed) so the employee can see each
-- one with its event, date, amount and the feedback that earned it, and so the
-- amount is frozen at the settings value at the time it was earned. The UNIQUE
-- key makes a re-submitted / refreshed feedback idempotent (never paid twice).
CREATE TABLE IF NOT EXISTS staff_rewards (
  id          BIGSERIAL PRIMARY KEY,
  member_id   TEXT NOT NULL,
  event_id    TEXT,
  kind        TEXT NOT NULL,            -- good_feedback | glam_doll | event_incentive
  amount_fils BIGINT NOT NULL DEFAULT 0,
  note        TEXT,                      -- e.g. the feedback text / context
  source_ref  TEXT,                      -- e.g. rating id — the dedupe anchor
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, source_ref, member_id)
);
CREATE INDEX IF NOT EXISTS staff_rewards_member_idx ON staff_rewards (member_id, created_at DESC);

-- ── Personal focus tasks (the owner's / a manager's daily to-do) ────────────
-- The owner is deliberately kept to a handful of priorities a day. This is her
-- OWN list (scoped by member_id) — not the auto-generated event prep tasks. She
-- adds items, orders them by priority (sort_order, lower = higher), and checks
-- them off. The dashboard home surfaces the top undone items as "today's focus".
CREATE TABLE IF NOT EXISTS focus_tasks (
  id          BIGSERIAL PRIMARY KEY,
  member_id   TEXT NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  done        BOOLEAN NOT NULL DEFAULT FALSE,
  done_at     TIMESTAMPTZ,
  sort_order  INT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS focus_tasks_member_idx ON focus_tasks (member_id, done, sort_order);
-- Paired tasks (same job assigned to several people): completing one closes the
-- others with the same link_key. Also dedupes auto-created tasks.
ALTER TABLE focus_tasks ADD COLUMN IF NOT EXISTS link_key TEXT;
CREATE INDEX IF NOT EXISTS focus_tasks_link_idx ON focus_tasks (link_key) WHERE link_key IS NOT NULL;

-- ── Staff referral codes ────────────────────────────────────────────────────
-- A personal code a crew member gives to a client they bring in. The customer
-- enters it at checkout (in the promo field). It gives the CUSTOMER no discount
-- — it credits the STAFF member `percent`% of the event value (excluding
-- delivery) once the booking is paid, recorded in staff_rewards (kind
-- 'referral', source_ref = order id, so it can never double-pay). Events only,
-- never standalone shop purchases.
CREATE TABLE IF NOT EXISTS staff_referral_codes (
  code        TEXT PRIMARY KEY,
  member_id   TEXT NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  percent     INT  NOT NULL DEFAULT 5 CHECK (percent >= 0 AND percent <= 100),
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_referral_codes_member_idx ON staff_referral_codes (member_id);

-- Events a crew member brought in (their referral code was used at checkout).
-- Drives their VALUE-BASED points: event value excl. delivery × 0.5 (a 4,000
-- AED event = 2,000 points), which count toward the monthly target and, above
-- it, convert to money like any other points. One row per (order, member);
-- recorded when the booking is paid.
CREATE TABLE IF NOT EXISTS staff_referral_events (
  id               BIGSERIAL PRIMARY KEY,
  order_id         TEXT NOT NULL,
  event_id         TEXT,
  member_id        TEXT NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  event_value_fils BIGINT NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (order_id, member_id)
);
CREATE INDEX IF NOT EXISTS staff_referral_events_member_idx ON staff_referral_events (member_id, created_at);

-- ── Audit log (critical actions) ────────────────────────────────────────────
-- An append-only trail of sensitive actions (refunds, cancellations, customer
-- edits, config/incentive changes, reconciliation runs) — who did what, when,
-- to which record. The foundation for the security review; logins join it once
-- the email/password system lands.
CREATE TABLE IF NOT EXISTS audit_log (
  id         BIGSERIAL PRIMARY KEY,
  actor      TEXT NOT NULL,            -- staff name / 'owner' / 'system'
  role       TEXT,
  action     TEXT NOT NULL,            -- refund | cancel_event | customer_update | incentive_rules | reconcile | ...
  target     TEXT,                     -- order/event/customer id
  detail     JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_created_idx ON audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_action_idx  ON audit_log (action, created_at DESC);

-- ── Staff email/password login (additive to the token system) ───────────────
-- Staff sign in with email + password; the personal access_token and the master
-- owner token keep working as a fallback until the owner disables them, so no
-- one is ever locked out during the switch.
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS password_hash TEXT;
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS must_set_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
-- Case-insensitive unique email so login is unambiguous (only when set).
CREATE UNIQUE INDEX IF NOT EXISTS team_members_email_idx ON team_members (lower(email)) WHERE email IS NOT NULL AND email <> '';

-- ── Asset issue reports (field → manager/owner) ─────────────────────────────
-- Any staff member can report a durable asset as broken / damaged / needing
-- maintenance from the Inventory list. The report surfaces to the manager and
-- owner (Updates + notification bell) so they can act, then mark it resolved.
CREATE TABLE IF NOT EXISTS asset_issues (
  id          BIGSERIAL PRIMARY KEY,
  asset_code  TEXT NOT NULL,
  asset_name  TEXT,
  kind        TEXT NOT NULL,             -- broken | damaged | maintenance | other
  note        TEXT,
  status      TEXT NOT NULL DEFAULT 'open',   -- open | in_progress | resolved
  reported_by TEXT,
  resolved_by TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS asset_issues_status_idx ON asset_issues (status, created_at DESC);

-- ── Staff profile (self-service personal details + manager feedback) ─────────
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS job_title TEXT;
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS passport_name TEXT;      -- full name as on passport
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS passport_number TEXT;
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS emirates_id TEXT;
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS performance_feedback TEXT;   -- latest note from the manager
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS performance_by TEXT;
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS performance_at TIMESTAMPTZ;

-- Seed canonical job titles (only where not already set, so manager edits win).
-- ONE-TIME (app_kv marker): a title the manager later clears stays cleared.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app_kv WHERE k = 'schema_once_seed_job_titles') THEN
    UPDATE team_members SET job_title = 'Operations & Sales Coordinator' WHERE lower(name) = 'marsha' AND job_title IS NULL;
    UPDATE team_members SET job_title = 'Senior Balloon Artist'          WHERE lower(name) = 'dindo'  AND job_title IS NULL;
    UPDATE team_members SET job_title = 'Senior Balloon Artist'          WHERE lower(name) = 'jane'   AND job_title IS NULL;
    UPDATE team_members SET job_title = 'Junior Event Coordinator'       WHERE lower(name) = 'gloria' AND job_title IS NULL;
    UPDATE team_members SET job_title = 'Junior Event Coordinator'       WHERE lower(name) = 'diana'  AND job_title IS NULL;
    UPDATE team_members SET job_title = 'CEO'                            WHERE lower(name) = 'sheem'  AND job_title IS NULL;
    UPDATE team_members SET job_title = 'Driver & Event Support'         WHERE lower(name) = 'shan'   AND job_title IS NULL;
    INSERT INTO app_kv (k) VALUES ('schema_once_seed_job_titles') ON CONFLICT (k) DO NOTHING;
  END IF;
END
$$;

-- ── Finance custom products/services (added on the fly from a receipt/invoice) ─
-- Reusable line items the team creates while billing, beyond the catalogue
-- packages/services. Saved so they appear in the item picker next time.
CREATE TABLE IF NOT EXISTS finance_items (
  id         BIGSERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  price_fils BIGINT NOT NULL DEFAULT 0,
  created_by TEXT,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE finance_items ADD COLUMN IF NOT EXISTS description TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS finance_items_name_idx ON finance_items (lower(name));

-- QuickBooks Online OAuth connection (single row: id=1). Tokens are stored so
-- the server can call the QuickBooks API on the company's behalf and refresh
-- without re-consent. Only the owner ever triggers connect/disconnect.
CREATE TABLE IF NOT EXISTS quickbooks_connection (
  id            INT PRIMARY KEY DEFAULT 1,
  realm_id      TEXT NOT NULL,            -- the connected company id
  access_token  TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  expires_at    TIMESTAMPTZ NOT NULL,     -- access-token expiry
  refresh_expires_at TIMESTAMPTZ,         -- refresh-token expiry (~100 days)
  environment   TEXT NOT NULL DEFAULT 'sandbox',
  connected_by  TEXT,
  connected_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT quickbooks_connection_singleton CHECK (id = 1)
);

-- Suppliers directory: who we buy from, how to reach them, and what they supply.
CREATE TABLE IF NOT EXISTS suppliers (
  id         BIGSERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  contact    TEXT,
  phone      TEXT,
  email      TEXT,
  supplies   TEXT,
  note       TEXT,
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Where the supplier is (emirate / area), so a missing item knows where to buy.
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS location TEXT;

-- Receipt OCR results (one row per expense whose receipt image was read by AI
-- vision). Powers: correct categorisation, the supplier catalogue (item →
-- supplier → phone → location), the item list under each expense, and average
-- unit prices. Keyed by expense_id so the reader is resumable (skip done ones).
CREATE TABLE IF NOT EXISTS receipt_ocr (
  expense_id        BIGINT PRIMARY KEY REFERENCES expenses(id) ON DELETE CASCADE,
  supplier_name     TEXT,
  supplier_phone    TEXT,
  supplier_location TEXT,
  currency          TEXT,
  total_fils        BIGINT,
  category_guess    TEXT,
  items             JSONB,       -- [{name, qty, unit_price}]
  raw               TEXT,        -- the model's raw reply (for debugging)
  status            TEXT NOT NULL DEFAULT 'ok',   -- ok | no_json | failed
  model             TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS receipt_ocr_supplier_idx ON receipt_ocr (lower(supplier_name));
ALTER TABLE receipt_ocr ADD COLUMN IF NOT EXISTS tax_fils BIGINT;
ALTER TABLE receipt_ocr ADD COLUMN IF NOT EXISTS invoice_number TEXT;
-- Bank-transfer receipts (money we SENT, e.g. ADIB app) are not purchases:
-- payment_type='transfer' and recipient = the beneficiary (part-timer/driver),
-- which decides the real category.
ALTER TABLE receipt_ocr ADD COLUMN IF NOT EXISTS payment_type TEXT;
ALTER TABLE receipt_ocr ADD COLUMN IF NOT EXISTS recipient TEXT;

-- Supplier "memory": what we buy from each supplier and the average unit price,
-- learned from the receipts. Powers the future Supplier Dashboard (type an item
-- → it knows the supplier and the average cost). Rebuilt from receipt_ocr.
CREATE TABLE IF NOT EXISTS supplier_items (
  id            BIGSERIAL PRIMARY KEY,
  supplier_name TEXT NOT NULL,
  item_name     TEXT NOT NULL,
  times_bought  INT NOT NULL DEFAULT 0,
  avg_price_fils BIGINT,
  last_price_fils BIGINT,
  min_price_fils BIGINT,
  max_price_fils BIGINT,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS supplier_items_uq ON supplier_items (lower(supplier_name), lower(item_name));

-- Google Business Profile OAuth connection (single row: id=1). Same singleton
-- shape as quickbooks_connection. Google only returns a refresh_token on the
-- first consent, so it is preserved across refreshes. location_name pins which
-- listing (accounts/{a}/locations/{l}) we manage when GOOGLE_BUSINESS_LOCATION
-- isn't set in the environment.
CREATE TABLE IF NOT EXISTS google_oauth_connection (
  id             INT PRIMARY KEY DEFAULT 1,
  access_token   TEXT NOT NULL,
  refresh_token  TEXT NOT NULL,
  expires_at     TIMESTAMPTZ NOT NULL,       -- access-token expiry
  scope          TEXT,
  location_name  TEXT,                        -- accounts/{a}/locations/{l}
  connected_by   TEXT,
  connected_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_polled_at TIMESTAMPTZ,
  CONSTRAINT google_oauth_connection_singleton CHECK (id = 1)
);

-- Every Google review we've seen + how we handled it. review_id is Google's
-- review resource name (accounts/../locations/../reviews/..), so it dedupes
-- across polls and a review is only ever acted on once.
--   status: new | auto_posted | draft_pending | posted | skipped | failed | already_replied
-- Positive (4–5★) reviews are auto_posted; negative (1–3★) become draft_pending
-- until the owner approves them in the dashboard, then posted.
CREATE TABLE IF NOT EXISTS google_reviews (
  review_id         TEXT PRIMARY KEY,
  reviewer_name     TEXT,
  rating            INT,                       -- 1..5
  comment           TEXT,
  lang              TEXT,                       -- 'ar' | 'en'
  review_created_at TIMESTAMPTZ,
  review_updated_at TIMESTAMPTZ,
  reply_text        TEXT,
  status            TEXT NOT NULL DEFAULT 'new',
  reply_posted_at   TIMESTAMPTZ,
  notified_at       TIMESTAMPTZ,                -- owner emailed about a draft
  seen_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS google_reviews_status_idx ON google_reviews (status);

-- Owner's rule (Nov 2026): every purchase expense lists what was bought, one
-- item per row: [{name, qty, unitFils}]. Required for purchase accounts on new
-- expenses (see expenseNeedsItems in @eventana/shared); old rows stay as they are.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS line_items JSONB NOT NULL DEFAULT '[]';
-- The rest of the receipt besides the items: {vatFils, deliveryFils, discountFils,
-- otherFils}, so items + VAT + delivery + other − discount = the expense amount.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS extra_charges JSONB NOT NULL DEFAULT '{}';

-- Root fix (owner, Nov 2026): an event marked "Event Completed" (by the auto-complete
-- sweep on its old date) that is then moved to a later date / time, or set to
-- "date not decided" (TBD), must come back to the live list instead of staying in
-- "Past events". Done in the database so EVERY path that moves an event (receipt
-- edit, reschedule, one-shots, future code) gets it — including a change made on
-- the event day itself. Only fires when the date/time/TBD actually changes.
CREATE OR REPLACE FUNCTION events_reopen_on_redate() RETURNS trigger AS $$
BEGIN
  IF NEW.phase = 'Event Completed' AND NEW.cancelled_at IS NULL
     AND (NEW.event_date IS DISTINCT FROM OLD.event_date
          OR NEW.date_tbd IS DISTINCT FROM OLD.date_tbd
          OR NEW.start_time IS DISTINCT FROM OLD.start_time
          OR NEW.base_end_time IS DISTINCT FROM OLD.base_end_time)
     AND (COALESCE(NEW.date_tbd, false)
          OR NEW.event_date > (now() AT TIME ZONE 'Asia/Dubai')::date
          OR (NEW.base_end_time ~ '^([01][0-9]|2[0-4]):[0-5][0-9]$'
              AND ((NEW.event_date + NEW.base_end_time::time) AT TIME ZONE 'Asia/Dubai') > now()))
  THEN
    NEW.phase := 'Booking Confirmed';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
-- CREATE OR REPLACE TRIGGER (Postgres 14+): no DROP window where the trigger is missing.
CREATE OR REPLACE TRIGGER events_reopen_on_redate BEFORE UPDATE ON events
  FOR EACH ROW EXECUTE FUNCTION events_reopen_on_redate();

-- Cross-feed duplicate flag on pending bank rows. Set at ingest when the same
-- amount (±1%) already exists as another bank row / an expense within ±3 days,
-- or when a debit matches a customer refund payout. A short description of the
-- match (e.g. 'bank #123 (zoho, 2026-11-01)'); NULL = no match. Display only —
-- nothing is auto-approved or auto-ignored because of it.
ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS possible_dup_of TEXT;

-- Staff pay: person_name is now the normalised match key (trim, collapsed
-- spaces, lowercase); the name as typed is kept in display_name. Older rows
-- keep their original person_name — the report normalises (and sums) at read
-- time, so they still match.
ALTER TABLE staff_payments ADD COLUMN IF NOT EXISTS display_name TEXT;
-- ONE-TIME backfill (app_kv marker), not an every-boot rewrite.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app_kv WHERE k = 'schema_once_staff_payments_display_name') THEN
    UPDATE staff_payments SET display_name = person_name WHERE display_name IS NULL;
    INSERT INTO app_kv (k) VALUES ('schema_once_staff_payments_display_name') ON CONFLICT (k) DO NOTHING;
  END IF;
END
$$;

-- Missing hot-path indexes (sweep, Nov 2026).
CREATE INDEX IF NOT EXISTS events_order_idx ON events (order_id);
CREATE INDEX IF NOT EXISTS events_event_date_idx ON events (event_date);
CREATE INDEX IF NOT EXISTS events_customer_idx ON events (customer_id);
CREATE INDEX IF NOT EXISTS finance_receipts_event_idx ON finance_receipts (event_id) WHERE event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS finance_receipts_customer_idx ON finance_receipts (customer_id);
CREATE INDEX IF NOT EXISTS notifications_event_template_idx ON notifications (event_id, template);
CREATE INDEX IF NOT EXISTS orders_customer_idx ON orders (customer_id);

-- Owner rule (final, Nov 2026): every dirham is reported on the day it ENTERED the
-- system. An add-on paid later on an existing event is still MERGED into that
-- event's sales receipt (one receipt per event — confirm.ts applyAddonOrder grows
-- its line_items / subtotal / total), but its money must count on the ADD-ON's own
-- day, not the receipt's original booked_on. Each merged add-on leaves one row here
-- (the add-on order id, the Dubai day it was paid, the amount merged). Deleting the
-- receipt deletes its add-on slices with it.
CREATE TABLE IF NOT EXISTS receipt_addon_money (
  id          BIGSERIAL PRIMARY KEY,
  receipt_id  BIGINT NOT NULL REFERENCES finance_receipts(id) ON DELETE CASCADE,
  order_id    TEXT NOT NULL UNIQUE,
  booked_on   DATE NOT NULL,
  amount_fils BIGINT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS receipt_addon_money_booked_on_idx ON receipt_addon_money (booked_on);
CREATE INDEX IF NOT EXISTS receipt_addon_money_receipt_idx ON receipt_addon_money (receipt_id);

-- Money-in by day: one row per slice of a receipt's money. The 'base' slice is the
-- receipt total MINUS its merged add-ons, on the receipt's booking day; each 'addon'
-- slice is on the add-on's own day. SUM(amount_fils) over every slice of a receipt
-- = its total_fils, so totals never change — only the day the money lands on.
--   receipt_id      finance_receipts.id
--   slice           'base' | 'addon' — COUNT bookings with FILTER (WHERE slice='base')
--                   (an add-on is never a new booking)
--   slice_order_id  the receipt's order_id (base) / the add-on order id (addon)
--   slice_booked_on raw booking date of the slice (may be NULL for a base slice)
--   money_day       the day reports group by: COALESCE(booked_on, date) for a base
--                   slice (same fallback the reports always used), the add-on day
--   amount_fils     the money in this slice (gross; refunds stay in `refunds`)
CREATE OR REPLACE VIEW receipt_money_by_day AS
  SELECT r.id AS receipt_id,
         -- A sale whose party was CANCELLED is not a booking: its base slice is
         -- labelled 'cancelled', so every "bookings" count (slice = 'base') skips
         -- it while the money (paid − refunds = the cancellation charge) still counts.
         (CASE WHEN EXISTS (
                 SELECT 1 FROM events e
                  WHERE (e.id = r.event_id OR (r.order_id IS NOT NULL AND e.order_id = r.order_id))
                    AND (e.phase = 'Cancelled' OR e.cancelled_at IS NOT NULL))
               THEN 'cancelled' ELSE 'base' END)::text AS slice,
         r.order_id AS slice_order_id,
         r.booked_on AS slice_booked_on,
         COALESCE(r.booked_on, r.date) AS money_day,
         (r.total_fils - COALESCE(a.addon_fils, 0))::bigint AS amount_fils
    FROM finance_receipts r
    LEFT JOIN (SELECT receipt_id, SUM(amount_fils) AS addon_fils
                 FROM receipt_addon_money GROUP BY receipt_id) a ON a.receipt_id = r.id
  UNION ALL
  SELECT m.receipt_id,
         'addon'::text,
         m.order_id,
         m.booked_on,
         m.booked_on,
         m.amount_fils::bigint
    FROM receipt_addon_money m;

-- Daily System Audit (owner, Nov 2026): one row per audit run — ~45 independent
-- read-only checks (money, bookings, events, inventory, staff, notifications,
-- expenses, bank, system health) + context totals. The 10:00 Dubai run emails the
-- owner; an on-demand RUN_DAILY_AUDIT run only logs. results holds each check's
-- count + up to 10 sample rows (ids / numbers / dates / amounts — never phone or
-- email). See apps/api/src/domain/dailyAudit.ts.
CREATE TABLE IF NOT EXISTS daily_audit_runs (
  id        BIGSERIAL PRIMARY KEY,
  ran_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  run_day   DATE,
  issues    INT NOT NULL DEFAULT 0,
  critical  INT NOT NULL DEFAULT 0,
  results   JSONB NOT NULL DEFAULT '{}',
  summary   TEXT
);
CREATE INDEX IF NOT EXISTS daily_audit_runs_ran_at_idx ON daily_audit_runs (ran_at DESC);

-- Receipts show WHICH discount the customer got (e.g. "15% Build Your Own discount"),
-- not just "Discount". Filled at sale time from the order's quote; back-filled once
-- per receipt here (cheap: only discounted app receipts still missing a label).
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS discount_label TEXT;
UPDATE finance_receipts r
   SET discount_label = d.lbl
  FROM (SELECT o.id, string_agg(l->>'label', ' + ') AS lbl
          FROM orders o, jsonb_array_elements(CASE WHEN jsonb_typeof(o.quote->'lines') = 'array' THEN o.quote->'lines' ELSE '[]'::jsonb END) l
         WHERE l->>'kind' = 'discount' AND COALESCE(l->>'label','') <> ''
         GROUP BY o.id) d
 WHERE r.order_id = d.id AND r.discount_label IS NULL AND r.discount_fils > 0;

-- Whole-party cancellation: the charge the business keeps (refund + charge = what
-- was paid), so the receipt and the customer's email show both amounts.
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS cancellation_charge_fils BIGINT;
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS cancellation_charge_fils BIGINT;

-- Owner voice-overs for the ad videos, recorded at /rec.html on the customer
-- site. One row per upload; the newest row per ad is the take in use.
CREATE TABLE IF NOT EXISTS ad_voice_takes (
  id          BIGSERIAL PRIMARY KEY,
  ad          TEXT NOT NULL,
  url         TEXT NOT NULL,
  mime        TEXT,
  bytes       INT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ad_voice_takes_ad_idx ON ad_voice_takes (ad, created_at DESC);

-- Audit trail for the support assistant's data access (/api/ops/rw-query):
-- every dry run and committed change, with a copy of rows before an UPDATE or
-- DELETE so any change can be put back.
CREATE TABLE IF NOT EXISTS ops_sql_audit (
  id           BIGSERIAL PRIMARY KEY,
  at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  sql          TEXT NOT NULL,
  params       JSONB,
  kind         TEXT NOT NULL,
  committed    BOOLEAN NOT NULL,
  row_count    INT,
  before_rows  JSONB,
  note         TEXT
);
CREATE INDEX IF NOT EXISTS ops_sql_audit_at_idx ON ops_sql_audit (at DESC);

-- WhatsApp work messages the AI team sent to one staff member (POST /api/team/notify).
-- Kept only to enforce the daily cap and to audit who was messaged.
CREATE TABLE IF NOT EXISTS ai_team_notify_log (
  id          BIGSERIAL PRIMARY KEY,
  to_name     TEXT NOT NULL,
  headline    TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Things Marsha asked/told Sheikha that the AI team must act on or answer.
CREATE TABLE IF NOT EXISTS ai_team_requests (
  id          BIGSERIAL PRIMARY KEY,
  source      TEXT NOT NULL DEFAULT 'marsha',
  text        TEXT NOT NULL,
  marsha_said TEXT,
  status      TEXT NOT NULL DEFAULT 'open',   -- open | done
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  done_at     TIMESTAMPTZ
);

-- Reminders Sheikha sends Marsha on WhatsApp (asked for by Marsha or the team).
CREATE TABLE IF NOT EXISTS ai_reminders (
  id         BIGSERIAL PRIMARY KEY,
  text       TEXT NOT NULL,
  due_at     TIMESTAMPTZ NOT NULL,
  sent_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Suppliers Sheikha contacted on WhatsApp (template supplier_inquiry).
CREATE TABLE IF NOT EXISTS ai_suppliers (
  phone        TEXT PRIMARY KEY,
  name         TEXT,
  need         TEXT,
  last_sent_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Owner, 7 Dec: Marsha's photos for a supplier wait here until the supplier replies (WhatsApp
-- only allows photos inside the 24-hour window), then go out and are cleared.
ALTER TABLE ai_suppliers ADD COLUMN IF NOT EXISTS pending_photos JSONB NOT NULL DEFAULT '[]';
-- Supplier messages scheduled for later (Marsha's time, quiet hours, or over the 10-a-day limit).
CREATE TABLE IF NOT EXISTS ai_supplier_queue (
  id          BIGSERIAL PRIMARY KEY,
  phone       TEXT NOT NULL,
  name        TEXT,
  need        TEXT NOT NULL,
  photos      JSONB NOT NULL DEFAULT '[]',
  due_at      TIMESTAMPTZ NOT NULL,
  tries       INT NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'pending',
  last_error  TEXT,
  sent_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_supplier_queue_due ON ai_supplier_queue (status, due_at);

-- Owner rule (28 Nov): the AI team always works from the LATEST rules and updates.
-- One row holds the current team rules (raw/RULES.md, synced by the team); Sheikha and
-- Shamma read it on every reply, so a new decision reaches them at once.
CREATE TABLE IF NOT EXISTS ai_team_rules (
  id         INT PRIMARY KEY DEFAULT 1,
  text       TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Owner, 29 Nov: Sheikha sees photos. Photos/files Marsha (or anyone) sends on WhatsApp
-- are downloaded, hosted, and kept here so they can be attached to a receipt.
CREATE TABLE IF NOT EXISTS wa_media (
  id            BIGSERIAL UNIQUE,
  wa_message_id TEXT PRIMARY KEY,
  phone         TEXT NOT NULL,
  line          TEXT,                 -- 'meta' | '0777'
  kind          TEXT NOT NULL,        -- image | document | video | audio | sticker
  media_id      TEXT NOT NULL,
  mime          TEXT,
  caption       TEXT,
  url           TEXT,                 -- hosted copy (Cloudinary); null if the download failed
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wa_media_phone_idx ON wa_media (right(phone, 9), created_at DESC);
-- Photos attached to a sales receipt (payment screenshots etc.): [url, …].
ALTER TABLE finance_receipts ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]';

-- Owner, 29 Nov: voice notes transcribed (Azure Speech) so the assistants understand them.
ALTER TABLE wa_media ADD COLUMN IF NOT EXISTS transcript TEXT;

-- Owner, 29 Nov: «اذا لا تقول ان الوقت متاخر بطرش باكر … وتحط سكاجول». Customer messages
-- Sheikha could not send now (late at night, or WhatsApp refused) wait here and go out later.
CREATE TABLE IF NOT EXISTS ai_customer_queue (
  id          BIGSERIAL PRIMARY KEY,
  phone       TEXT NOT NULL,
  name        TEXT,
  text        TEXT NOT NULL,
  due_at      TIMESTAMPTZ NOT NULL,
  tries       INT NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'pending',
  last_error  TEXT,
  sent_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_customer_queue_due ON ai_customer_queue (status, due_at);
ALTER TABLE ai_customer_queue ADD COLUMN IF NOT EXISTS template BOOLEAN NOT NULL DEFAULT false;
-- Review 12 Dec: the text as queued, kept when the sweep turns it into a template, so the same message is never queued twice.
ALTER TABLE ai_customer_queue ADD COLUMN IF NOT EXISTS orig_text TEXT;

-- Owner, 29 Nov: everyone who messaged 0777 and didn't book gets the offer message 3 days later, once.
CREATE TABLE IF NOT EXISTS ai_followup_offers (
  phone9   TEXT PRIMARY KEY,
  phone    TEXT NOT NULL,
  lang     TEXT,
  ok       BOOLEAN NOT NULL DEFAULT false,
  error    TEXT,
  sent_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Owner, 29 Nov: one-time offer to everyone who ever messaged us and didn't book (customers only).
CREATE TABLE IF NOT EXISTS ai_offer_blast (
  phone9    TEXT PRIMARY KEY,
  phone     TEXT NOT NULL,
  name      TEXT,
  lang      TEXT NOT NULL DEFAULT 'en',
  status    TEXT NOT NULL DEFAULT 'pending',
  reason    TEXT,
  error     TEXT,
  sent_at   TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Owner-approved move of daily jobs to fresh sessions (30 Nov): they can read git but not push,
-- so their logs and working files are saved here through the team API.
CREATE TABLE IF NOT EXISTS ai_office_files (
  path        TEXT PRIMARY KEY,
  content     TEXT NOT NULL DEFAULT '',
  updated_by  TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Owner, 30 Nov: «مريم», Talent Acquisition & Recruitment Manager. Vacancies, candidates and every
-- contact with them. Candidate data is personal: team-key access only; rejected candidates are
-- purged after 6 months unless they consented to stay on file.
CREATE TABLE IF NOT EXISTS hr_vacancies (
  id           BIGSERIAL PRIMARY KEY,
  title        TEXT NOT NULL,
  department   TEXT,
  status       TEXT NOT NULL DEFAULT 'draft',   -- draft | approved | advertised | on_hold | closed
  salary_min   INT,
  salary_max   INT,
  headcount    INT NOT NULL DEFAULT 1,
  brief        TEXT,
  channels     JSONB NOT NULL DEFAULT '[]',
  approved_at  TIMESTAMPTZ,
  closed_at    TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS hr_candidates (
  id             BIGSERIAL PRIMARY KEY,
  vacancy_id     BIGINT REFERENCES hr_vacancies(id),
  name           TEXT NOT NULL,
  phone          TEXT,
  email          TEXT,
  source         TEXT,
  stage          TEXT NOT NULL DEFAULT 'applied',
  next_action    TEXT,
  owner          TEXT NOT NULL DEFAULT 'مريم',
  follow_up_at   TIMESTAMPTZ,
  salary_expect  INT,
  notice         TEXT,
  location       TEXT,
  work_auth      TEXT,
  cv_url         TEXT,
  scores         JSONB NOT NULL DEFAULT '{}',
  notes          TEXT,
  keep_on_file   BOOLEAN NOT NULL DEFAULT false,
  rejected_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hr_candidates_vac ON hr_candidates (vacancy_id, stage);
CREATE TABLE IF NOT EXISTS hr_events (
  id            BIGSERIAL PRIMARY KEY,
  candidate_id  BIGINT REFERENCES hr_candidates(id) ON DELETE CASCADE,
  vacancy_id    BIGINT REFERENCES hr_vacancies(id),
  kind          TEXT NOT NULL,           -- note | email_out | email_in | wa_out | wa_in | stage | interview | assessment
  body          TEXT,
  at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE hr_candidates ALTER COLUMN owner SET DEFAULT 'مريم';

-- Contact kinds (supplier / staff / customer…) for WhatsApp numbers. Code created
-- it lazily on first use, so a fresh database (tests, a restore) had no table and
-- /api/admin/marsha-kpis answered 500. Same definition as the lazy CREATEs.
CREATE TABLE IF NOT EXISTS ai_contact_kind (phone9 TEXT PRIMARY KEY, kind TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());

-- Owner, 9 Dec: an offer with a discount (free delivery, package offer) is paid in full by card / Apple Pay (Ziina), never Tabby or Tamara.
ALTER TABLE manual_offers ADD COLUMN IF NOT EXISTS full_payment_only BOOLEAN NOT NULL DEFAULT false;

-- Owner, 11 Dec: Sheikha reads expense receipts sent on WhatsApp. The category Marsha confirms for a new
-- supplier is kept as its default; receipts still waiting for an answer (amount, invoice no., category)
-- are kept as drafts until she answers (the expense itself is in `expenses`).
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS default_category TEXT;
CREATE TABLE IF NOT EXISTS sheikha_expense_drafts (
  id          BIGSERIAL PRIMARY KEY,
  data        JSONB NOT NULL,
  asked       TEXT,
  status      TEXT NOT NULL DEFAULT 'open',   -- open | saved | duplicate | dropped
  expense_id  BIGINT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Owner, 12 Dec: a big project named on a receipt («Dubai TV») that has no event of its own.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS project TEXT;
-- Review 3: the invoice date of a receipt read by Sheikha (a receipt on a bank row is booked on the bank date).
ALTER TABLE receipt_ocr ADD COLUMN IF NOT EXISTS invoice_date DATE;
