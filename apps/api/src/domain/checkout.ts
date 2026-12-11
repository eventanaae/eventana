/**
 * The checkout sequence (spec §4).
 *
 *   1. revalidate the cart server-side
 *   2. re-check availability across the FULL operational window
 *   3. create the inventory hold transactionally, TTL from settings
 *   4. create the Order with the server-computed total
 *   5. create the provider session
 *   6. hand the hosted checkout URL back to the app
 *   7. …and then wait for the webhook. Nothing here confirms anything.
 */
import {
  effectiveEventHours,
  eventEndHour,
  formatAed,
  isCancelled,
  quote as computeQuote,
  quoteAddons,
  quoteShop,
  SHOP_READY_DAYS,
  SHOP_DIGITAL_READY_DAYS,
  SHOP_DRAWING_IDS,
  holdMinutesFor,
  type AddonRequest,
  type CartInput,
  type Quote,
  type ShopItem,
  extraHoursAllowed,
  quoteAddons as quoteAddonsForLink,
} from '@eventana/shared';
import { randomBytes, randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { pool, withTransaction } from '../db/pool.js';
import { getProvider } from '../payments/index.js';
import { ConflictError, acquireHolds, releaseHolds, unavailableAssets } from './inventory.js';
import { createOrder, createPayment, nextOrderId, orderViewToken, recordPaymentEvent } from './orders.js';
import { loadConfig, toPricingContext, type LoadedConfig } from './settings.js';
import { offerIsOpen, getOfferAdjustments, applyOfferToQuote, offerMatchesCart, offerHasDiscount } from './offers.js';
import { computeDiscounts, makeReferralCode, personalCodeOwnerByEmail, type DiscountInput } from './discounts.js';
import { resolveStaffCode } from './staffReferral.js';
import { toValidCustomerPhone, titleCaseName } from './maintenance.js';

export interface CheckoutRequest {
  cart: CartInput & {
    address?: Record<string, unknown>;
    mapPin?: { lat: number; lng: number } | null;
  };
  /** Signed-in customer, or null for a guest checkout (see `guest`). */
  customerId: string | null;
  /** Guest contact details, used to mint a lightweight customer when not signed in. */
  guest?: { name: string; phone: string; backupPhone?: string; email: string };
  provider: string;
  lang?: 'en' | 'ar';
  idempotencyKey?: string;
  termsAccepted?: boolean;
  discounts?: DiscountInput;
  /** Ad-click parameters the app captured on landing (see metaCapi.ts). */
  attribution?: unknown;
  /** Set when the customer arrived from a manual-order link: the offer token.
   *  Marks the resulting booking source 'manual' and consumes the offer on
   *  payment so one link can only ever produce one booking. */
  offerToken?: string | null;
}

/**
 * Provider return URLs, each carrying the unguessable order-view token.
 *
 * These point at the app ROOT (with the order in the query) rather than a
 * /pay/* deep path: the static host does not rewrite deep paths to index.html,
 * so a /pay/return URL 404s ("Not Found") after payment. The app reads the
 * `order` param on any path and then polls the SERVER for the real status
 * (paid / failed / cancelled), so one root URL serves all three outcomes.
 */
function payReturnUrls(orderId: string): { successUrl: string; cancelUrl: string; failureUrl: string } {
  const t = orderViewToken(orderId);
  const base = config.publicAppUrl;
  const ret = `${base}/?order=${orderId}&t=${t}`;
  // `r` lets the customer page tell a cancelled/failed return from a success.
  return { successUrl: ret, cancelUrl: `${ret}&r=cancel`, failureUrl: `${ret}&r=failure` };
}

export class CheckoutError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'CheckoutError';
  }
}

/**
 * Every physical asset a cart needs: the package's own items plus each
 * chosen service, with the bouncy castle resolved to the colour the
 * customer picked.
 */
export function resolveRequiredAssets(cart: CartInput, cfg: LoadedConfig): string[] {
  const assets = new Set<string>();

  const pkg = cart.packageId ? cfg.packages.get(cart.packageId) : null;
  if (pkg) for (const item of pkg.items) for (const a of item.assets) assets.add(a);

  for (const line of cart.services) {
    const svc = cfg.services.get(line.serviceId);
    if (!svc) continue;
    for (const a of svc.requiresAssets) assets.add(a);
  }

  // The castle is one asset per colour; swap the catalogue's default for
  // the chosen variant so two customers can hold different colours at the
  // same time but never the same one.
  if (cart.castleVariant && [...assets].some((a) => a.startsWith('castle-'))) {
    for (const a of [...assets]) if (a.startsWith('castle-')) assets.delete(a);
    assets.add(cart.castleVariant);
  }

  return [...assets];
}

/** Tabby / Tamara are Buy-Now-Pay-Later: they charge Eventana a provider fee, so
 *  the automatic 15% Build-Your-Own discount is not given on those payments. */
export const PROMO_FULL_PAYMENT_ONLY =
  'Discount codes work with full payment only (Apple Pay or card). They do not work with Tabby, Tamara or any instalment plan.';
export const PROMO_OFFER_HAS_DISCOUNT =
  'This code is not valid here: your booking link already includes a special discount.';
export function isBnplProvider(provider?: string | null): boolean {
  const p = String(provider ?? '').toLowerCase();
  return p === 'tabby' || p === 'tamara';
}

/** Read-only quote for the app's live total. Never creates anything. */
export async function previewQuote(cart: CartInput, requestedOfferToken?: string | null, provider?: string | null): Promise<Quote & { unavailable: string[] }> {
  const cfg = await loadConfig();
  // Same rule as startCheckout: an offer's manual pieces only apply while the
  // cart still holds the offer's package + services; otherwise price normally.
  const offerToken = requestedOfferToken && (await offerMatchesCart(requestedOfferToken, cart)) ? requestedOfferToken : null;
  let taken = new Set<string>();

  if (cart.eventDate && cart.startTime) {
    const assets = resolveRequiredAssets(cart, cfg);
    taken = await unavailableAssets(
      pool,
      assets,
      cart.eventDate,
      cart.startTime,
      eventEndHour(cart.startTime, cfg.rules, 0, effectiveEventHours(cart, cfg.rules, cfg.services)),
    );
  }

  const result = computeQuote(cart, { ...toPricingContext(cfg, taken), nowMs: Date.now(), noByoDiscount: !!offerToken || isBnplProvider(provider) });
  // Same manual offer pieces as the final checkout, so the live total the
  // customer sees on a manual-order link matches exactly what they will pay.
  if (offerToken) {
    const adj = await getOfferAdjustments(offerToken);
    if (adj) applyOfferToQuote(result, adj);
  }
  return { ...result, unavailable: [...taken] };
}

/**
 * Layer promo / store credit / points onto a server quote (mutating it), with
 * the no-stacking rule: when stacking is off only the single biggest discount
 * (BYO 15% included) applies. Shared by startCheckout (what is CHARGED) and
 * previewCheckoutTotal (what the checkout screen SHOWS), so they cannot drift.
 */
async function applyCheckoutDiscounts(
  serverQuote: Quote,
  args: {
    customerId: string;
    input: DiscountInput;
    allowStacking: boolean;
    byoDiscountFils: number;
    /** The same cart re-priced WITHOUT the BYO discount. When stacking is off,
     *  a reward that replaces the BYO 15% must be computed on (and the rush fee
     *  charged on) the pre-BYO base — not on a base the dropped discount shrank. */
    noByoQuote?: () => Quote;
  },
) {
  const byoDiscountFils = args.byoDiscountFils;
  const preByo =
    !args.allowStacking && byoDiscountFils > 0 && args.noByoQuote ? args.noByoQuote() : null;
  const base = preByo ?? serverQuote;
  const rushSurchargeFils = base.lines
    .filter((l) => l.kind === 'surcharge')
    .reduce((sum, l) => sum + l.amountFils, 0);
  const percentBaseFils = Math.max(0, base.totalFils - base.deliveryFils - rushSurchargeFils);
  const applied = await computeDiscounts(pool, {
    customerId: args.customerId,
    subtotalFils: base.totalFils,
    input: args.input,
    deliveryFils: base.deliveryFils,
    percentBaseFils,
    allowStacking: args.allowStacking,
    byoDiscountFils,
  });
  // No stacking + a reward out-valued the BYO 15%: the quote becomes the pre-BYO
  // one (no BYO line, rush fee recomputed on the undiscounted party value) and
  // the reward computed on it applies alone.
  if (applied.droppedByo && byoDiscountFils > 0 && preByo) {
    serverQuote.lines = preByo.lines;
    serverQuote.eligibleSubtotalFils = preByo.eligibleSubtotalFils;
    serverQuote.discountUnlocked = false;
    serverQuote.discountFils = preByo.discountFils;
    serverQuote.customThemeFeeFils = preByo.customThemeFeeFils;
    serverQuote.deliveryFils = preByo.deliveryFils;
    serverQuote.totalFils = preByo.totalFils;
  } else if (applied.droppedByo && byoDiscountFils > 0) {
    // Fallback (no re-quote supplied): remove the BYO discount line. Done BEFORE
    // the reward lines are pushed, while it is the only null-ref discount.
    const i = serverQuote.lines.findIndex(
      (l) => l.kind === 'discount' && l.refId === null && l.amountFils === -byoDiscountFils,
    );
    if (i >= 0) {
      serverQuote.lines.splice(i, 1);
      serverQuote.totalFils += byoDiscountFils;
      serverQuote.discountFils -= byoDiscountFils;
      serverQuote.discountUnlocked = false;
    }
  }
  if (applied.totalFils > 0) {
    serverQuote.lines.push(...applied.lines);
    serverQuote.discountFils += applied.totalFils;
    serverQuote.totalFils -= applied.totalFils;
  }
  return applied;
}

/**
 * The amount checkout will actually charge for this cart + discount choices,
 * computed with exactly the same pricing and discount rules as startCheckout
 * (no order, hold or payment is created). Lets the checkout screen show the
 * real total instead of stacking discounts locally.
 */
export async function previewCheckoutTotal(args: {
  cart: CartInput;
  provider?: string | null;
  offerToken?: string | null;
  customerId: string | null;
  discounts: DiscountInput;
}) {
  const cfg = await loadConfig();
  const offerToken =
    args.offerToken && (await offerMatchesCart(args.offerToken, args.cart)) ? args.offerToken : null;
  if (offerToken && args.discounts?.promoCode && (await offerHasDiscount(offerToken))) {
    args = { ...args, discounts: { ...args.discounts, promoCode: null } };
  }
  const q = computeQuote(args.cart, { ...toPricingContext(cfg), nowMs: Date.now(), noByoDiscount: !!offerToken || isBnplProvider(args.provider) });
  const byoDiscountFils = q.discountUnlocked ? q.discountFils : 0;
  if (offerToken) {
    const adj = await getOfferAdjustments(offerToken);
    if (adj) applyOfferToQuote(q, adj);
  }
  const subtotalFils = q.totalFils;
  // The bases checkout's promo check really uses: with stacking off a reward is
  // judged on the pre-BYO price (min spend) and party value (percent codes).
  const baseQ = !cfg.rules.allowDiscountStacking && byoDiscountFils > 0
    ? computeQuote(args.cart, { ...toPricingContext(cfg), nowMs: Date.now(), noByoDiscount: true })
    : q;
  const rushFils = baseQ.lines.filter((l) => l.kind === 'surcharge').reduce((sum, l) => sum + l.amountFils, 0);
  const minSpendBaseFils = baseQ.totalFils;
  const percentBaseFils = Math.max(0, baseQ.totalFils - baseQ.deliveryFils - rushFils);
  const applied = await applyCheckoutDiscounts(q, {
    customerId: args.customerId ?? '',
    input: args.discounts,
    allowStacking: cfg.rules.allowDiscountStacking,
    byoDiscountFils,
    noByoQuote: () => computeQuote(args.cart, { ...toPricingContext(cfg), nowMs: Date.now(), noByoDiscount: true }),
  });
  const promoFils = applied.promo?.amountFils ?? 0;
  const creditFils = applied.creditFils;
  const pointsFils = applied.points?.amountFils ?? 0;
  return {
    subtotalFils,
    totalFils: q.totalFils,
    promoFils,
    freeDeliveryFils: Math.max(0, applied.totalFils - promoFils - creditFils - pointsFils),
    creditFils,
    pointsFils,
    byoDiscountFils,
    droppedByo: applied.droppedByo && byoDiscountFils > 0,
    allowStacking: cfg.rules.allowDiscountStacking,
    minSpendBaseFils,
    percentBaseFils,
  };
}

export interface CheckoutResult {
  orderId: string;
  /** The order-view token, so the app can poll status even in the in-app
   *  (embedded) flow where there is no provider return URL to carry it. */
  orderToken: string;
  paymentId: string;
  provider: string;
  checkoutUrl: string | null;
  /** In-app iframe widget URL (Ziina); null when only a hosted redirect exists. */
  embeddedUrl?: string | null;
  /** Stripe embedded-checkout client secret; the app mounts Stripe.js with it. */
  clientSecret?: string | null;
  /** Stripe publishable key so the app can init Stripe.js. */
  publishableKey?: string | null;
  eligible: boolean;
  totalFils: number;
  holdExpiresAt: string;
  quote: Quote;
}

export async function startCheckout(req: CheckoutRequest): Promise<CheckoutResult> {
  const cfg = await loadConfig(pool, { fresh: true });
  const cart = req.cart;

  // The customer must accept the Terms & Conditions to book (enforced server-
  // side, not just in the UI).
  if (req.termsAccepted !== true) {
    throw new CheckoutError('Please accept the Terms & Conditions to continue.', 'terms_required');
  }

  // A manual-order link: the offer must still be open. Once its booking is paid
  // the offer flips to 'used' (in confirmBooking), so re-opening a used link can
  // never create a second booking.
  if (req.offerToken) {
    if (!(await offerIsOpen(req.offerToken))) {
      throw new CheckoutError('This link has already been used for a booking.', 'unavailable');
    }
  }
  // The offer's fixed discount / delivery / custom items are tied to the items
  // it was built for. If the customer changed the package or dropped services,
  // the offer is not applied (nor consumed) and the cart is priced normally.
  const offerToken =
    req.offerToken && (await offerMatchesCart(req.offerToken, cart)) ? req.offerToken : null;
  // One discount only: a code is never added on top of a link's team discount.
  if (offerToken && req.discounts?.promoCode && (await offerHasDiscount(offerToken))) {
    req.discounts = { ...req.discounts, promoCode: null };
  }

  // Resolve the customer: a signed-in id, or a lightweight guest customer minted
  // from the checkout contact details. A prior guest with the same email is reused
  // (never duplicated); a registered account must sign in (createGuestCustomer
  // guards that). Everything downstream keys off this id exactly as a registered
  // customer would.
  //
  // Exception: a guest booking with the email a PERSONAL code (win-back / reward)
  // was sent to may use it without signing in, even when that email has an
  // account. The booking attaches to that customer WITHOUT touching their
  // profile, and only the code applies, never their points or store credit.
  const codeOwner = !req.customerId && req.guest
    ? await personalCodeOwnerByEmail(pool, req.discounts?.promoCode, req.guest.email)
    : null;
  if (codeOwner) req.discounts = { ...req.discounts, useCredit: false, redeemPoints: false };
  const customerId =
    req.customerId ?? codeOwner ?? (req.guest ? await createGuestCustomer(req.guest, { reuseRegistered: false }) : null);
  if (!customerId) {
    throw new CheckoutError('Please sign in or enter your details to continue.', 'auth_required');
  }

  // Idempotency: a resubmit carrying the same client key must never mint a second
  // order (and so can never double-charge). The orders.idempotency_key UNIQUE index
  // is the hard guard for the concurrent race (handled in the transaction .catch
  // below); this is the fast, graceful path for a plain resubmit — point the caller
  // back at the existing order to poll/resume instead of charging again.
  if (req.idempotencyKey) {
    // Only a still-live order blocks a resubmit. A previous attempt that FAILED
    // (session-creation error → status 'failed', holds already released) must not
    // trap a genuine retry on the same key at a dead order — skip terminal ones so
    // the customer can rebook.
    const dupe = await pool.query<{ id: string; status: string }>(
      `SELECT id, status FROM orders WHERE idempotency_key = $1 AND status NOT IN ('failed','cancelled','refunded')`,
      [req.idempotencyKey],
    );
    if (dupe.rows[0]) {
      // Hand back what the customer needs to carry on paying the SAME order
      // (the lost answer of the first submit): the card form secret or the
      // provider page — so a resume never lands on a dead "waiting" screen.
      const pay = dupe.rows[0].status === 'awaiting_payment'
        ? (await pool.query<{ provider: string; checkout_url: string | null; cs: string | null }>(
            `SELECT provider, checkout_url, raw->>'client_secret' AS cs FROM payments
              WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1`, [dupe.rows[0].id],
          )).rows[0]
        : undefined;
      const stripeKey = pay?.provider === 'stripe' ? ((config.providers as any).stripe?.publicKey ?? null) : null;
      throw new CheckoutError('This checkout was already submitted.', 'duplicate_request', {
        orderId: dupe.rows[0].id,
        orderToken: orderViewToken(dupe.rows[0].id),
        checkoutUrl: pay?.checkout_url ?? null,
        clientSecret: pay?.cs ?? null,
        publishableKey: pay?.cs ? stripeKey : null,
      });
    }
  }

  // (1) The server recomputes everything. A total submitted by the
  // device is not read at all — it is not even a parameter here.
  const serverQuote = computeQuote(cart, { ...toPricingContext(cfg), nowMs: Date.now(), noByoDiscount: !!offerToken || isBnplProvider(req.provider) });

  // The automatic Build-Your-Own 15% the engine just applied, captured BEFORE any
  // offer/reward layering — so the no-stacking rule can weigh it against promo /
  // points / credit (only one discount may apply when stacking is off).
  const byoDiscountFils = serverQuote.discountUnlocked ? serverQuote.discountFils : 0;

  // A manual-order link layers the team's manual pieces (custom products, a
  // discount, a fixed delivery, a custom-theme charge) on top of the engine
  // price — identically to the live quote, so the charge matches what was shown.
  // Reference images ride onto the booking so the design team sees them.
  if (offerToken && isBnplProvider(req.provider) && await (await import('./offers.js')).offerFullPaymentOnly(offerToken)) {
    throw new CheckoutError('This offer is for full payment only (card or Apple Pay). It does not work with Tabby or Tamara.', 'full_payment_only');
  }
  if (offerToken) {
    const adj = await getOfferAdjustments(offerToken);
    if (adj) {
      applyOfferToQuote(serverQuote, adj);
      // Merge the team's manual-order reference images WITH any the customer
      // uploaded themselves (carried on the cart), so neither set is lost.
      if (adj.refImages?.length) {
        const c = cart as unknown as Record<string, unknown>;
        const existing = Array.isArray(c.referenceImages) ? (c.referenceImages as string[]) : [];
        c.referenceImages = [...existing, ...adj.refImages].filter(Boolean).slice(0, 12);
      }
    }
  }

  // The map pin is required to complete a booking (spec item 7) — UNLESS the
  // customer ticked "I'll pin the exact location later" (locationTbd). Then the
  // booking proceeds on the emirate + written address, and the team collects the
  // exact pin afterwards. Delivery is priced by emirate, so nothing money-related
  // depends on the pin.
  const locationTbd = Boolean((cart as { locationTbd?: boolean }).locationTbd);
  if (!locationTbd && (!cart.mapPin || typeof cart.mapPin.lat !== 'number' || typeof cart.mapPin.lng !== 'number')) {
    serverQuote.problems.push({
      code: 'missing_map_pin',
      message: 'Drop the map pin for your exact event location to continue.',
    });
    serverQuote.bookable = false;
  }
  if (!cart.eventDate) {
    serverQuote.problems.push({ code: 'missing_time', message: 'Choose your event date.' });
    serverQuote.bookable = false;
  }

  if (!serverQuote.bookable) {
    throw new CheckoutError('This booking cannot be completed yet.', 'not_bookable', {
      problems: serverQuote.problems,
    });
  }

  // Owner rule (19 Nov 2026): discount codes (WELCOME10, personal / win-back
  // codes, every promo) apply to FULL payment only — never with Tabby, Tamara or
  // any instalment plan. A crew referral code gives no discount, so it stays allowed.
  if (req.discounts?.promoCode?.trim() && isBnplProvider(req.provider)) {
    const staff = await resolveStaffCode(pool, req.discounts.promoCode).catch(() => null);
    if (!staff) throw new CheckoutError(PROMO_FULL_PAYMENT_ONLY, 'promo_invalid');
  }

  // Apply promo / store credit / point redemption, server-validated. Recorded
  // on the cart so confirmation can consume them once (and only once) the
  // payment actually lands. A PERCENT promo is computed on the PARTY value only
  // (total less delivery and the urgent/rush surcharge), matching the BYO
  // discount; and the no-stacking rule is enforced here (see computeDiscounts).
  const applied = await applyCheckoutDiscounts(serverQuote, {
    customerId,
    input: req.discounts ?? {},
    allowStacking: cfg.rules.allowDiscountStacking,
    byoDiscountFils,
    noByoQuote: () => computeQuote(cart, { ...toPricingContext(cfg), nowMs: Date.now(), noByoDiscount: true }),
  });
  // A code the customer entered that turns out invalid at pay time must not be
  // dropped silently (she would be charged more than the screen showed): stop and
  // tell her why. Losing to a bigger discount (no stacking) is not a rejection.
  if (req.discounts?.promoCode && applied.promoRejected) {
    throw new CheckoutError(applied.promoRejected, 'promo_invalid');
  }
  if (applied.totalFils > 0) {
    (cart as unknown as Record<string, unknown>).appliedDiscounts = applied;
  }

  // A crew member's referral code (entered in the promo field) gives the
  // customer no discount — it credits that crew member 5% of the event when it
  // is paid (see confirm.ts). Recorded on the cart; never blocks checkout.
  try {
    const staffRef = await resolveStaffCode(pool, req.discounts?.promoCode);
    if (staffRef) (cart as unknown as Record<string, unknown>).staffReferral = staffRef;
  } catch { /* attribution is best-effort — never fail a booking over it */ }

  // A method that is disabled (not production-ready) is never charged.
  if (config.providers[req.provider as keyof typeof config.providers]?.mode === 'disabled') {
    throw new CheckoutError('This payment method is not currently available.', 'unavailable');
  }
  const provider = getProvider(req.provider);
  const endHour = eventEndHour(cart.startTime!, cfg.rules, 0, effectiveEventHours(cart, cfg.rules, cfg.services));
  const requiredAssets = resolveRequiredAssets(cart, cfg);
  // A card session stays payable ~31 min, so its hold must outlive that.
  const holdMinutes = holdMinutesFor(provider.name, cfg.rules);

  // The same customer starting a NEW checkout for the same party (they backed out
  // of the card form to change method or details) must not be blocked by their
  // own earlier, unpaid attempt's holds: retire those attempts first. A payment
  // that still lands on one later re-takes its holds or is flagged (webhooks.ts).
  if (customerId && cart.eventDate) {
    const mine = await pool.query<{ id: string }>(
      `SELECT o.id FROM orders o
        WHERE o.customer_id = $1 AND o.kind = 'booking' AND o.status = 'awaiting_payment'
          AND o.cart->>'eventDate' = $2 AND o.created_at > now() - interval '2 hours'
          AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id
                           AND p.status IN ('paid','captured','processing'))`,
      [customerId, cart.eventDate],
    ).catch(() => ({ rows: [] as { id: string }[] }));
    for (const r of mine.rows) {
      await abandonCheckoutOrder(r.id, 'superseded by a new checkout from the same customer')
        .catch((e) => console.error('[checkout] retire earlier attempt failed:', (e as Error).message));
    }
  }

  // (2)(3)(4) availability, hold and order in ONE transaction.
  const { orderId } = await withTransaction(async (db) => {
    const id = await nextOrderId(db);

    // The order row first — inventory_holds references it. Both writes
    // are in this one transaction, so a hold conflict below still rolls
    // the order back with it and nothing is left half-created.
    // A manual-order link produces a normal booking, just tagged 'manual' and
    // carrying its offer token so confirmation can consume the offer.
    if (offerToken) (cart as unknown as Record<string, unknown>).offerToken = offerToken;
    await createOrder(db, {
      id,
      kind: 'booking',
      customerId,
      totalFils: serverQuote.totalFils,
      cart,
      quote: serverQuote,
      idempotencyKey: req.idempotencyKey ?? null,
      attribution: req.attribution ?? null,
      source: offerToken ? 'manual' : null,
    });

    await acquireHolds(db, {
      orderId: id,
      assetCodes: requiredAssets,
      eventDate: cart.eventDate!,
      startTime: cart.startTime!,
      endHour,
      holdMinutes,
    });

    // Reserve a promo/win-back code NOW (atomically, in this same transaction) so
    // a second checkout by the same customer can't spend a single-use code twice
    // before the first one is paid. The UNIQUE(code, customer_id) makes this the
    // hard gate: we take over a still-UNPAID prior reservation (a legit retry
    // after an abandoned cart), but block if the code was already redeemed on a
    // PAID order. Abandoned reservations are freed by the reconcile sweep, so a
    // customer who never pays isn't locked out of their own code. uses++ still
    // happens once, at confirm, so this reservation never inflates the counter.
    if (applied.promo) {
      // Enforce the code's GLOBAL usage cap atomically, so a limited code can't be
      // over-redeemed by many customers all checking out before any of them pays
      // (max_uses was previously only read-checked at validate, and uses++ happens
      // at confirm). Lock the code row FIRST — this serialises concurrent checkouts
      // of the same code — then count how many redemptions are already held against
      // it: committed, or reserved by a still-open order (abandoned reservations are
      // swept after 2h). This customer's own reservation is excluded so a legit
      // retry after an abandoned cart doesn't count twice.
      const capRow = await db.query<{ max_uses: number | null }>(
        `SELECT max_uses FROM promo_codes WHERE code = $1 FOR UPDATE`,
        [applied.promo.code],
      );
      const maxUses = capRow.rows[0]?.max_uses ?? null;
      if (maxUses != null) {
        const held = await db.query<{ n: number }>(
          `SELECT count(*)::int AS n
             FROM promo_redemptions pr
             LEFT JOIN orders o ON o.id = pr.order_id
            WHERE pr.code = $1
              AND pr.customer_id <> $2
              AND COALESCE(o.status, 'paid') NOT IN ('failed', 'cancelled', 'expired')`,
          [applied.promo.code, customerId],
        );
        if ((held.rows[0]?.n ?? 0) >= maxUses) {
          throw new CheckoutError('This code has been fully redeemed.', 'promo_exhausted');
        }
      }
      const r = await db.query(
        `INSERT INTO promo_redemptions (code, customer_id, order_id, amount_fils)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (code, customer_id) DO UPDATE
           SET order_id = EXCLUDED.order_id, amount_fils = EXCLUDED.amount_fils, created_at = now()
           WHERE COALESCE((SELECT o2.status FROM orders o2 WHERE o2.id = promo_redemptions.order_id), 'gone') <> 'paid'
         RETURNING id`,
        [applied.promo.code, customerId, id, applied.promo.amountFils],
      );
      if (!r.rowCount) throw new CheckoutError('You’ve already used this code.', 'promo_used');
    }

    // Reserve loyalty points / store credit NOW (conditional atomic decrement), so
    // two concurrent unpaid orders by the same customer can't each spend the same
    // balance in full. The order's total already bakes in this discount; the
    // decrement here is the consumption (confirm no longer decrements). If the
    // order is abandoned, the reconcile sweep refunds it (discounts_reversed_at).
    if (applied.points && applied.points.used > 0) {
      const r = await db.query(
        `UPDATE customers SET loyalty_points = loyalty_points - $2 WHERE id = $1 AND loyalty_points >= $2 RETURNING id`,
        [customerId, applied.points.used],
      );
      if (!r.rowCount) throw new CheckoutError('Those loyalty points are no longer available.', 'points_unavailable');
    }
    if (applied.creditFils > 0) {
      const r = await db.query(
        `UPDATE customers SET referral_credit_fils = referral_credit_fils - $2 WHERE id = $1 AND referral_credit_fils >= $2 RETURNING id`,
        [customerId, applied.creditFils],
      );
      if (!r.rowCount) throw new CheckoutError('Your store credit is no longer available.', 'credit_unavailable');
    }

    return { orderId: id };
  }).catch((err) => {
    if (err instanceof ConflictError) {
      throw new CheckoutError(err.message, 'unavailable', { assets: err.assets });
    }
    // Concurrent duplicate submit: the orders.idempotency_key UNIQUE index fired,
    // so another request already created this exact order. Surface it as an
    // idempotent duplicate rather than a 500 — no second order, no second charge.
    if (req.idempotencyKey && (err as { code?: string })?.code === '23505') {
      throw new CheckoutError('This checkout was already submitted.', 'duplicate_request');
    }
    throw err;
  });

  // (5) The provider session. Outside the transaction because it is a
  // network call — but a failure here must not strand the hold.
  const customer = await loadCustomer(customerId);
  const paymentId = randomUUID();

  try {
    const session = await provider.createSession({
      orderId,
      amountFils: serverQuote.totalFils,
      currency: 'AED',
      customer,
      items: serverQuote.lines
        .filter((l) => l.kind !== 'discount' && l.kind !== 'delivery')
        .map((l) => ({
          title: l.label,
          quantity: l.quantity,
          unitPriceFils: l.unitFils,
          referenceId: l.refId,
          category: 'events',
        })),
      shippingFils: serverQuote.deliveryFils,
      discountFils: serverQuote.discountFils,
      city: String(cart.emirate ?? ''),
      address: [cart.address?.area, cart.address?.street, cart.address?.villa]
        .filter(Boolean)
        .join(', '),
      lang: req.lang ?? 'en',
      ...payReturnUrls(orderId),
      orderHistory: await loadOrderHistory(customerId),
    });

    await createPayment(pool, {
      id: paymentId,
      orderId,
      provider: provider.name,
      amountFils: serverQuote.totalFils,
      providerPaymentId: session.providerPaymentId || null,
      checkoutUrl: session.checkoutUrl,
      raw: session.raw,
    });

    await recordPaymentEvent(pool, {
      paymentId,
      orderId,
      provider: provider.name,
      newStatus: session.eligible ? 'created' : 'failed',
      source: 'api',
      note: session.eligible
        ? 'Checkout session created'
        : 'Provider declined this customer at session creation — offer another method',
    });

    if (!session.eligible) {
      // Provider declined: there is no payable session on this order, so free
      // everything it reserved NOW. Otherwise a re-tap (or another method) finds
      // the customer blocked by their own holds, promo reservation and spent
      // points/credit until the 2h sweep. The re-try mints a fresh order.
      await abandonCheckoutOrder(orderId, 'provider declined at session creation');
      return {
        orderId,
        orderToken: orderViewToken(orderId),
        paymentId,
        provider: provider.name,
        checkoutUrl: null,
        eligible: false,
        totalFils: serverQuote.totalFils,
        holdExpiresAt: new Date().toISOString(),
        quote: serverQuote,
      };
    }

    return {
      orderId,
      orderToken: orderViewToken(orderId),
      paymentId,
      provider: provider.name,
      checkoutUrl: session.checkoutUrl,
      embeddedUrl: session.embeddedUrl ?? null,
      clientSecret: session.clientSecret ?? null,
      publishableKey: session.publishableKey ?? null,
      eligible: true,
      totalFils: serverQuote.totalFils,
      holdExpiresAt: new Date(Date.now() + holdMinutes * 60_000).toISOString(),
      quote: serverQuote,
    };
  } catch (err) {
    // The provider never got a usable session — free the assets, promo
    // reservation and reserved points/credit now rather than making the
    // customer (or another customer) wait out the TTL / 2h sweep.
    await abandonCheckoutOrder(orderId, 'session creation failed');
    await recordPaymentEvent(pool, {
      orderId,
      provider: provider.name,
      newStatus: 'failed',
      source: 'api',
      note: `Session creation failed: ${(err as Error).message}`,
    });
    throw new CheckoutError(
      'We could not start the payment. Please try again or choose another method.',
      'session_failed',
    );
  }
}

/**
 * A checkout order that never got a payable session: release its holds, mark it
 * failed, free its idempotency key (so a genuine retry on the same key can mint
 * a new order past the UNIQUE index), delete its promo reservation and give back
 * the points/credit reserved at checkout — exactly what the 2h reconcile sweep
 * does for abandoned orders, done at once and only for this order. The
 * discounts_reversed_at stamp makes the refund once-only (and tells confirm to
 * re-consume should a payment ever land on it).
 */
async function abandonCheckoutOrder(orderId: string, reason: string): Promise<void> {
  await withTransaction(async (db) => {
    await releaseHolds(db, orderId, reason);
    await db.query(
      `UPDATE orders SET status = 'failed', idempotency_key = NULL, updated_at = now()
        WHERE id = $1 AND status IN ('awaiting_payment','processing')`,
      [orderId],
    );
    await db.query(
      `DELETE FROM promo_redemptions pr USING orders o
        WHERE pr.order_id = o.id AND o.id = $1 AND o.status = 'failed'`,
      [orderId],
    );
    await db.query(
      `WITH claimed AS (
         UPDATE orders SET discounts_reversed_at = now()
          WHERE id = $1 AND status = 'failed' AND discounts_reversed_at IS NULL
          RETURNING customer_id,
                    COALESCE((cart->'appliedDiscounts'->'points'->>'used')::int, 0) AS pts,
                    COALESCE((cart->'appliedDiscounts'->>'creditFils')::bigint, 0) AS cr
       )
       UPDATE customers c
          SET loyalty_points = loyalty_points + claimed.pts,
              referral_credit_fils = referral_credit_fils + claimed.cr
         FROM claimed WHERE c.id = claimed.customer_id`,
      [orderId],
    );
  });
}

/* ------------------------------------------------------------------ */
/* Standalone shop (custom printed & digital goods, no party)          */
/* ------------------------------------------------------------------ */

export interface ShopCheckoutRequest {
  items: ShopItem[];
  emirate: string | null;
  address?: { area?: string; street?: string; villa?: string; details?: string } | null;
  /** The guest's drawing(s) to print, or the request that we draw one. */
  customization?: { refImages?: string[]; wantDraw?: boolean } | null;
  customerId: string | null;
  guest?: { name: string; phone: string; backupPhone?: string; email: string };
  provider: string;
  lang?: 'en' | 'ar';
  termsAccepted?: boolean;
  /** Ad-click parameters the app captured on landing (see metaCapi.ts). */
  attribution?: unknown;
}

export interface ShopCheckoutResult {
  orderId: string;
  /** Order-view token so the app can poll status without a provider return URL. */
  orderToken: string;
  /** Stripe embedded-checkout client secret; the app mounts Stripe.js with it. */
  clientSecret?: string | null;
  /** Stripe publishable key so the app can init Stripe.js. */
  publishableKey?: string | null;
  checkoutUrl: string | null;
  embeddedUrl?: string | null;
  eligible: boolean;
  totalFils: number;
  /** ISO estimated delivery date (printed ~2 weeks, digital ~3 days); null if neither. */
  readyBy: string | null;
}

/**
 * Checkout for a standalone shop order — no event, no inventory holds, no crew.
 * Digital goods are emailed; printed goods ship after ~2 weeks. On payment the
 * webhook marks it paid and notifies the team (see confirm.ts `shop` branch).
 */
export async function startShopCheckout(req: ShopCheckoutRequest): Promise<ShopCheckoutResult> {
  if (req.termsAccepted !== true) {
    throw new CheckoutError('Please accept the terms to continue.', 'terms_required');
  }

  const cfg = await loadConfig();
  const q = quoteShop(req.items ?? [], req.emirate, cfg.services);
  if (!q.bookable) {
    throw new CheckoutError('This order cannot be completed yet.', 'not_bookable', { problems: q.problems });
  }

  // Server-side enforcement (never trust the client gate): drawing-based items
  // need either an uploaded reference or the "draw one for us" request, and any
  // printed order needs a real delivery address — otherwise the team has
  // nothing to make or nowhere to ship.
  const needsDrawing = (req.items ?? []).some((i) => SHOP_DRAWING_IDS.has(i.serviceId));
  if (needsDrawing) {
    const c = req.customization;
    const hasArt = (c?.refImages?.length ?? 0) > 0 || c?.wantDraw === true;
    if (!hasArt) {
      throw new CheckoutError(
        'Attach the guest’s drawing, or ask us to create one, to continue.',
        'customization_required',
      );
    }
  }
  if (q.hasPrinted && !req.address?.area?.trim()) {
    throw new CheckoutError('Add a delivery address for your printed items.', 'address_required');
  }

  // A standalone shop order grants no account access and spends nothing, so a
  // registered email may check out as a guest — the order attaches to that
  // account without modifying it (no sign-in dead-end for a simple purchase).
  const customerId =
    req.customerId ?? (req.guest ? await createGuestCustomer(req.guest, { reuseRegistered: true }) : null);
  if (!customerId) {
    throw new CheckoutError('Please sign in or enter your details to continue.', 'auth_required');
  }

  if (config.providers[req.provider as keyof typeof config.providers]?.mode === 'disabled') {
    throw new CheckoutError('This payment method is not currently available.', 'unavailable');
  }
  const provider = getProvider(req.provider);

  // Estimated ready/delivery date — printed goods take longer than digital ones.
  // Both now carry an estimate so the customer always sees a delivery date.
  const leadDays = q.hasPrinted ? SHOP_READY_DAYS : SHOP_DIGITAL_READY_DAYS;
  const readyBy =
    q.hasPrinted || q.hasDigital
      ? new Date(Date.now() + leadDays * 86_400_000).toISOString().slice(0, 10)
      : null;
  const cart = {
    kind: 'shop',
    items: q.lines.map((l) => ({ serviceId: l.serviceId, quantity: l.quantity })),
    emirate: req.emirate,
    address: req.address ?? null,
    customization: req.customization ?? null,
    readyBy,
  };

  const orderId = await withTransaction(async (db) => {
    const id = await nextOrderId(db);
    await createOrder(db, {
      id,
      kind: 'shop',
      customerId,
      totalFils: q.totalFils,
      cart,
      quote: q as unknown as Quote,
      attribution: req.attribution ?? null,
    });
    return id;
  });

  const customer = await loadCustomer(customerId);
  const paymentId = randomUUID();

  try {
    const session = await provider.createSession({
      orderId,
      amountFils: q.totalFils,
      currency: 'AED',
      customer,
      items: q.lines.map((l) => ({
        title: l.name,
        quantity: l.quantity,
        unitPriceFils: l.unitFils,
        referenceId: l.serviceId,
        category: 'events',
      })),
      shippingFils: q.deliveryFils,
      discountFils: 0,
      city: String(req.emirate ?? ''),
      address: [req.address?.area, req.address?.street, req.address?.villa].filter(Boolean).join(', '),
      lang: req.lang ?? 'en',
      ...payReturnUrls(orderId),
      orderHistory: await loadOrderHistory(customerId),
    });

    await createPayment(pool, {
      id: paymentId,
      orderId,
      provider: provider.name,
      amountFils: q.totalFils,
      providerPaymentId: session.providerPaymentId || null,
      checkoutUrl: session.checkoutUrl,
      raw: session.raw,
    });
    await recordPaymentEvent(pool, {
      paymentId,
      orderId,
      provider: provider.name,
      newStatus: session.eligible ? 'created' : 'failed',
      source: 'api',
      note: session.eligible ? 'Shop checkout session created' : 'Provider declined at session creation',
    });

    return {
      orderId,
      orderToken: orderViewToken(orderId),
      checkoutUrl: session.eligible ? session.checkoutUrl : null,
      embeddedUrl: session.embeddedUrl ?? null,
      clientSecret: session.clientSecret ?? null,
      publishableKey: session.publishableKey ?? null,
      eligible: session.eligible,
      totalFils: q.totalFils,
      readyBy,
    };
  } catch (err) {
    console.error(
      '[shop-checkout] session creation failed:',
      (err as Error).message,
      'status=', (err as any).status,
      'body=', JSON.stringify((err as any).body ?? null).slice(0, 500),
    );
    await pool.query(`UPDATE orders SET status = 'failed', updated_at = now() WHERE id = $1`, [orderId]);
    throw new CheckoutError(
      'We could not start the payment. Please try again or choose another method.',
      'session_failed',
    );
  }
}

/* ------------------------------------------------------------------ */
/* Post-booking add-ons                                                */
/* ------------------------------------------------------------------ */

export async function startAddonCheckout(args: {
  eventId: string;
  request: AddonRequest;
  provider: string;
  customerId: string;
  lang?: 'en' | 'ar';
}): Promise<CheckoutResult> {
  const cfg = await loadConfig(pool, { fresh: true });

  const { rows } = await pool.query(
    `SELECT * FROM events WHERE id = $1 AND customer_id = $2`,
    [args.eventId, args.customerId],
  );
  const event = rows[0];
  if (!event) throw new CheckoutError('Event not found.', 'not_found');

  // A cancelled event sells nothing. Checked here as well as in the route
  // so no future caller can reach the payment path around it.
  if (isCancelled(event.phase)) {
    throw new CheckoutError(
      'This event has been cancelled. Additional purchases are no longer available — please contact the Eventana team.',
      'event_cancelled',
    );
  }

  if (Number(args.request.additionalHours) > 0 && !extraHoursAllowed(event)) {
    throw new CheckoutError('Additional hours are only available on kids birthday packages.', 'not_bookable');
  }

  const addonQuote = quoteAddons(args.request, {
    rules: cfg.rules,
    services: cfg.services,
    startTime: event.start_time,
    hoursAlreadyPurchased: event.extra_hours,
    baseEndTime: event.base_end_time,
  });

  if (!addonQuote.bookable) {
    throw new CheckoutError('These extras cannot be added.', 'not_bookable', {
      problems: addonQuote.problems,
    });
  }

  if (config.providers[args.provider as keyof typeof config.providers]?.mode === 'disabled') {
    throw new CheckoutError('This payment method is not currently available.', 'unavailable');
  }
  const provider = getProvider(args.provider);
  const orderId = await withTransaction(async (db) => {
    const id = await nextOrderId(db);
    await createOrder(db, {
      id,
      kind: 'addon',
      customerId: args.customerId,
      eventId: args.eventId,
      totalFils: addonQuote.totalFils,
      cart: { eventId: args.eventId, request: args.request },
      quote: addonQuote,
    });
    return id;
  });

  const customer = await loadCustomer(args.customerId);
  const paymentId = randomUUID();

  // If the provider call throws, the order was already committed above — mark it
  // failed (and release any holds) so it isn't stranded in awaiting_payment with
  // no payment row (reconcile's chase needs a provider_payment_id). Mirrors
  // startCheckout / startShopCheckout.
  let session: Awaited<ReturnType<typeof provider.createSession>>;
  try {
    session = await provider.createSession({
      orderId,
      amountFils: addonQuote.totalFils,
      currency: 'AED',
      customer,
      items: addonQuote.lines.map((l) => ({
        title: l.label,
        quantity: l.quantity,
        unitPriceFils: l.unitFils,
        referenceId: l.refId,
        category: 'events',
      })),
      shippingFils: 0,
      discountFils: 0,
      city: event.emirate,
      address: String((event.address as any)?.area ?? ''),
      lang: args.lang ?? 'en',
      ...payReturnUrls(orderId),
      orderHistory: await loadOrderHistory(args.customerId),
    });

    await createPayment(pool, {
      id: paymentId,
      orderId,
      provider: provider.name,
      amountFils: addonQuote.totalFils,
      providerPaymentId: session.providerPaymentId || null,
      checkoutUrl: session.checkoutUrl,
      raw: session.raw,
    });
  } catch (err) {
    await releaseHolds(pool, orderId, 'addon session creation failed').catch(() => {});
    await pool.query(`UPDATE orders SET status = 'failed', updated_at = now() WHERE id = $1`, [orderId]).catch(() => {});
    if (err instanceof CheckoutError) throw err;
    throw new CheckoutError('We could not start the payment. Please try again.', 'unavailable');
  }

  return {
    orderId,
    orderToken: orderViewToken(orderId),
    paymentId,
    provider: provider.name,
    checkoutUrl: session.checkoutUrl,
    embeddedUrl: session.embeddedUrl ?? null,
    clientSecret: session.clientSecret ?? null,
    publishableKey: session.publishableKey ?? null,
    eligible: session.eligible,
    totalFils: addonQuote.totalFils,
    holdExpiresAt: new Date(Date.now() + cfg.rules.inventoryHoldMinutes * 60_000).toISOString(),
    quote: addonQuote as unknown as Quote,
  };
}

/* ------------------------------------------------------------------ */
/* Tips — a real payment for the crew, on the normal order rail          */
/* ------------------------------------------------------------------ */

export async function startTipCheckout(args: {
  eventId: string;
  amountFils: number;
  memberId?: string | null;
  provider: string;
  customerId: string;
  lang?: 'en' | 'ar';
}): Promise<CheckoutResult> {
  const cfg = await loadConfig(pool, { fresh: true });

  const { rows } = await pool.query(
    `SELECT * FROM events WHERE id = $1 AND customer_id = $2`,
    [args.eventId, args.customerId],
  );
  const event = rows[0];
  if (!event) throw new CheckoutError('Event not found.', 'not_found');

  if (!Number.isInteger(args.amountFils) || args.amountFils < 500) {
    throw new CheckoutError('A tip must be at least AED 5.', 'invalid_amount');
  }

  // Optional: a tip aimed at one crew member must be someone actually on the
  // event, so the money and the KPI credit land on the right person.
  if (args.memberId) {
    const { rows: onCrew } = await pool.query(
      `SELECT 1 FROM event_team WHERE event_id = $1 AND member_id = $2`,
      [args.eventId, args.memberId],
    );
    if (!onCrew[0]) throw new CheckoutError('That team member is not on this event.', 'not_found');
  }

  if (config.providers[args.provider as keyof typeof config.providers]?.mode === 'disabled') {
    throw new CheckoutError('This payment method is not currently available.', 'unavailable');
  }
  const provider = getProvider(args.provider);

  const tipQuote = {
    bookable: true,
    totalFils: args.amountFils,
    lines: [
      { refId: 'crew_tip', label: 'Tip for the Eventana crew', quantity: 1, unitFils: args.amountFils, amountFils: args.amountFils },
    ],
  };

  const orderId = await withTransaction(async (db) => {
    const id = await nextOrderId(db);
    await createOrder(db, {
      id,
      kind: 'tip',
      customerId: args.customerId,
      eventId: args.eventId,
      totalFils: args.amountFils,
      cart: { tip: true, eventId: args.eventId, memberId: args.memberId ?? null },
      quote: tipQuote,
    });
    await db.query(
      `INSERT INTO tips (event_id, order_id, member_id, amount_fils, status)
       VALUES ($1,$2,$3,$4,'pending')`,
      [args.eventId, id, args.memberId ?? null, args.amountFils],
    );
    return id;
  });

  const customer = await loadCustomer(args.customerId);
  const paymentId = randomUUID();
  // Provider call can throw — mark the committed order failed so it isn't
  // stranded in awaiting_payment with no payment row (mirrors startCheckout).
  let session: Awaited<ReturnType<typeof provider.createSession>>;
  try {
    session = await provider.createSession({
      orderId,
      amountFils: args.amountFils,
      currency: 'AED',
      customer,
      items: [
        { title: 'Crew tip', quantity: 1, unitPriceFils: args.amountFils, referenceId: 'crew_tip', category: 'events' },
      ],
      shippingFils: 0,
      discountFils: 0,
      city: event.emirate,
      address: String((event.address as any)?.area ?? ''),
      lang: args.lang ?? 'en',
      ...payReturnUrls(orderId),
      orderHistory: await loadOrderHistory(args.customerId),
    });

    await createPayment(pool, {
      id: paymentId,
      orderId,
      provider: provider.name,
      amountFils: args.amountFils,
      providerPaymentId: session.providerPaymentId || null,
      checkoutUrl: session.checkoutUrl,
      raw: session.raw,
    });
  } catch (err) {
    await pool.query(`UPDATE orders SET status = 'failed', updated_at = now() WHERE id = $1`, [orderId]).catch(() => {});
    if (err instanceof CheckoutError) throw err;
    throw new CheckoutError('We could not start the payment. Please try again.', 'unavailable');
  }

  return {
    orderId,
    orderToken: orderViewToken(orderId),
    paymentId,
    provider: provider.name,
    checkoutUrl: session.checkoutUrl,
    embeddedUrl: session.embeddedUrl ?? null,
    clientSecret: session.clientSecret ?? null,
    publishableKey: session.publishableKey ?? null,
    eligible: session.eligible,
    totalFils: args.amountFils,
    holdExpiresAt: new Date(Date.now() + cfg.rules.inventoryHoldMinutes * 60_000).toISOString(),
    quote: tipQuote as unknown as Quote,
  };
}

/* ------------------------------------------------------------------ */

/**
 * A Manager-created "manual" order (a WhatsApp booking). The manager picks the
 * priced items (package / services / theme) and sets the date, time and
 * emirate; the customer completes the rest (guest of honour, contact, exact
 * location) and pays through a secure link — the session is created lazily when
 * they pay, so the total is fixed and never a stale checkout. No inventory hold
 * is taken until payment (the manager manages availability for these).
 */
export interface ManualOrderInput {
  customer: { name: string; phone: string; backupPhone?: string; email?: string };
  cart: CheckoutRequest['cart'];
  createdBy?: string;
}
export interface ManualOrderResult {
  orderId: string;
  token: string;
  totalFils: number;
  totalDisplay: string;
  payUrl: string;
  quote: Quote;
}

export async function createManualOrder(req: ManualOrderInput): Promise<ManualOrderResult> {
  const cfg = await loadConfig(pool, { fresh: true });
  const cart = req.cart;
  if (!cart.eventDate || !cart.startTime) {
    throw new CheckoutError('Set the event date and time.', 'missing_time');
  }
  if (!cart.emirate) {
    throw new CheckoutError('Choose the emirate — it is needed to price delivery.', 'missing_emirate');
  }
  const customerId = await createGuestCustomer(
    { name: req.customer.name, phone: req.customer.phone, backupPhone: req.customer.backupPhone ?? '', email: req.customer.email ?? '' },
    { reuseRegistered: true },
  );
  const quote = computeQuote(cart, { ...toPricingContext(cfg), nowMs: Date.now() });
  if (!quote.bookable) {
    throw new CheckoutError('This order cannot be priced as entered.', 'not_bookable', { problems: quote.problems });
  }
  const orderId = await withTransaction(async (db) => {
    const id = await nextOrderId(db);
    await createOrder(db, { id, kind: 'booking', customerId, totalFils: quote.totalFils, cart, quote, source: 'manual' });
    return id;
  });
  const token = orderViewToken(orderId);
  const base = (config.publicAppUrl || '').replace(/\/$/, '');
  return {
    orderId,
    token,
    totalFils: quote.totalFils,
    totalDisplay: formatAed(quote.totalFils),
    payUrl: `${base}/?pay=${orderId}&t=${token}`,
    quote,
  };
}

/**
 * A reusable "pay this invoice balance" checkout link — the SAME customer
 * checkout page as any order. The customer taps it and pays the outstanding
 * balance; on payment, confirmBooking's invoice_pay branch settles the invoice
 * (never a new booking or sale). The link is generated once per invoice and
 * cached on it. Returns null when nothing is due.
 */
export async function createInvoicePayLink(
  invoiceId: number,
): Promise<{ payUrl: string; balanceFils: number } | null> {
  const { rows } = await pool.query(
    `SELECT i.id, i.number, i.customer_name, i.total_fils, i.amount_paid_fils, i.pay_url,
            hc.phone, hc.phone_alt, hc.email
       FROM finance_invoices i
       LEFT JOIN historical_customers hc ON hc.id = i.customer_id
      WHERE i.id = $1`,
    [invoiceId],
  );
  const inv = rows[0];
  if (!inv) return null;
  const balance = Math.max(0, Number(inv.total_fils) - Number(inv.amount_paid_fils ?? 0));
  if (balance <= 0) return null;
  if (inv.pay_url) return { payUrl: inv.pay_url, balanceFils: balance }; // reuse

  const phone = String(inv.phone || '').trim();
  if (!phone) throw new CheckoutError('This customer has no phone on file for a pay link.', 'no_phone');
  const customerId = await createGuestCustomer(
    { name: inv.customer_name || 'Customer', phone, backupPhone: String(inv.phone_alt || ''), email: String(inv.email || '') },
    { reuseRegistered: true },
  );
  const orderId = await withTransaction(async (db) => {
    const id = await nextOrderId(db);
    await createOrder(db, {
      id,
      kind: 'invoice_pay',
      customerId,
      totalFils: balance,
      cart: { invoiceId, invoiceNumber: inv.number, label: `Balance for Invoice #${inv.number}` },
      quote: {},
      source: 'manual',
    });
    return id;
  });
  const base = (config.publicAppUrl || '').replace(/\/$/, '');
  const payUrl = `${base}/?pay=${orderId}&t=${orderViewToken(orderId)}`;
  await pool.query(`UPDATE finance_invoices SET pay_url = $2 WHERE id = $1`, [invoiceId, payUrl]);
  return { payUrl, balanceFils: balance };
}

/**
 * Re-price an invoice-balance pay-link order to the invoice's CURRENT balance.
 *
 * The pay link is cached on the invoice and can be opened days later, after
 * other payments (bank transfer, cash) or an edited invoice total. Called when
 * the link is opened and again right before a payment session is created, so
 * the customer is always charged total − amount_paid — never a frozen figure.
 * Only re-prices while no money is in (awaiting / failed / cancelled); refuses
 * when nothing is due. Returns the balance for an invoice_pay order, or null
 * for any other order kind (untouched).
 */
export async function syncInvoicePayBalance(orderId: string): Promise<number | null> {
  return withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT id, kind, status, total_fils, cart FROM orders WHERE id = $1 FOR UPDATE`,
      [orderId],
    );
    const o = rows[0];
    if (!o || o.kind !== 'invoice_pay') return null;
    const invoiceId = Number((o.cart as { invoiceId?: number } | null)?.invoiceId);
    const { rows: invRows } = invoiceId
      ? await db.query(`SELECT total_fils, amount_paid_fils FROM finance_invoices WHERE id = $1`, [invoiceId])
      : { rows: [] as any[] };
    const inv = invRows[0];
    if (!inv) throw new CheckoutError('This invoice could not be found. Please contact us.', 'not_found');
    const balance = Math.max(0, Number(inv.total_fils) - Number(inv.amount_paid_fils ?? 0));
    if (balance <= 0) {
      throw new CheckoutError('This invoice is already fully paid — there is nothing left to pay.', 'nothing_due');
    }
    if (balance !== Number(o.total_fils)) {
      if (!['awaiting_payment', 'failed', 'cancelled'].includes(o.status)) {
        throw new CheckoutError(
          'The balance on this invoice has changed. Please ask us for an updated payment link.',
          'balance_changed',
        );
      }
      await db.query(
        `UPDATE orders SET total_fils = $2, updated_at = now() WHERE id = $1`,
        [orderId, balance],
      );
    }
    return balance;
  });
}

/**
 * Manager-built add-on pay link for an EXISTING booking.
 *
 * The customer already has an order/event — they just asked to add something.
 * This prices the extra products (catalogue + custom items + a manual discount /
 * delivery / custom-theme charge), creates an `addon` order tied to the event,
 * and returns a pay link. On payment the add-on attaches to the same event
 * (applyAddonOrder) and posts to Sales — never a second booking.
 */
export async function createEventAddonLink(req: {
  eventId: string;
  selection: {
    celebrationType?: string;
    packageId?: string | null;
    services?: Array<{ serviceId: string; quantity: number }>;
    customItems?: Array<{ name: string; priceFils: number; qty: number }>;
    discountFils?: number;
    deliveryFils?: number | null;
    customThemeFils?: number;
    refImages?: string[];
    /** Owner, 7 Dec: extra party hours (kids birthday packages only); paying moves the end time. */
    additionalHours?: number;
  };
  createdBy?: string;
}): Promise<{ orderId: string; token: string; totalFils: number; totalDisplay: string; payUrl: string }> {
  const cfg = await loadConfig(pool, { fresh: true });
  const { rows } = await pool.query(
    `SELECT id, customer_id, celebration_type, children_count, package_id, start_time, extra_hours, base_end_time, phase FROM events WHERE id = $1`,
    [req.eventId],
  );
  const ev = rows[0];
  if (!ev) throw new CheckoutError('That booking was not found.', 'not_found');

  const sel = req.selection;
  const base = computeQuote(
    {
      celebrationType: sel.celebrationType ?? ev.celebration_type,
      packageId: sel.packageId ?? null,
      services: (sel.services ?? []).filter((s) => s.quantity > 0),
      themeId: null,
      customTheme: false,
      startTime: '17:00',
      // Use the event's REAL guest count so a per-child activity (e.g. Slime) added
      // to a 30-kid party is billed for 30, not a hardcoded 15 (which the 20-floor
      // silently flattened to 20 — undercharging bigger parties).
      childrenCount: Number(ev.children_count) || 0,
    } as unknown as CheckoutRequest['cart'],
    { ...toPricingContext(cfg), nowMs: Date.now() },
  );
  // Add-on prices only the items — no automatic delivery/urgent (the event
  // already exists). Manual delivery/discount/theme are layered on explicitly.
  const lines = base.lines.filter((l) => l.kind !== 'delivery' && l.kind !== 'discount');
  for (const ci of sel.customItems ?? []) {
    const qty = Number(ci.qty) > 0 ? Number(ci.qty) : 1;
    const unit = Number(ci.priceFils) || 0;
    lines.push({ kind: 'addon', refId: null, label: ci.name || 'Item', quantity: qty, unitFils: unit, amountFils: unit * qty, discountEligible: false });
  }
  const hours = Math.max(0, Math.floor(Number(sel.additionalHours) || 0));
  if (hours > 0) {
    if (isCancelled(ev.phase)) throw new CheckoutError('This booking is cancelled.', 'event_cancelled');
    if (!extraHoursAllowed(ev)) throw new CheckoutError('Additional hours are only available on kids birthday packages.', 'not_bookable');
    const hq = quoteAddonsForLink({ additionalHours: hours, socksPairs: 0, extraServings: {} }, {
      rules: cfg.rules, services: cfg.services, startTime: ev.start_time, hoursAlreadyPurchased: Number(ev.extra_hours) || 0, baseEndTime: ev.base_end_time,
    });
    if (!hq.bookable) throw new CheckoutError('The party cannot run past 12:00 AM.', 'end_after_midnight');
    lines.push(...hq.lines);
  }
  if (Number(sel.customThemeFils) > 0) lines.push({ kind: 'custom_theme', refId: 'custom_theme', label: 'Custom theme', quantity: 1, unitFils: sel.customThemeFils!, amountFils: sel.customThemeFils!, discountEligible: false });
  if (Number(sel.deliveryFils) > 0) lines.push({ kind: 'delivery', refId: 'delivery', label: 'Delivery', quantity: 1, unitFils: sel.deliveryFils!, amountFils: sel.deliveryFils!, discountEligible: false });
  if (Number(sel.discountFils) > 0) lines.push({ kind: 'discount', refId: 'manual_discount', label: 'Discount', quantity: 1, unitFils: -sel.discountFils!, amountFils: -sel.discountFils!, discountEligible: false });

  const totalFils = lines.reduce((s, l) => s + l.amountFils, 0);
  if (totalFils <= 0) throw new CheckoutError('Add at least one item to the add-on.', 'empty_selection');

  const quote: Quote = { ...base, lines, deliveryFils: Number(sel.deliveryFils ?? 0), discountFils: Number(sel.discountFils ?? 0), totalFils, bookable: true, problems: [] };
  const cart: Record<string, unknown> = { addon: true };
  if (sel.refImages?.length) cart.referenceImages = sel.refImages.filter(Boolean).slice(0, 8);

  const orderId = await withTransaction(async (db) => {
    const id = await nextOrderId(db);
    await createOrder(db, { id, kind: 'addon', customerId: ev.customer_id, eventId: req.eventId, totalFils, cart, quote, source: 'manual' });
    return id;
  });
  const token = orderViewToken(orderId);
  const base2 = (config.publicAppUrl || '').replace(/\/$/, '');
  return { orderId, token, totalFils, totalDisplay: formatAed(totalFils), payUrl: `${base2}/?pay=${orderId}&t=${token}` };
}

/**
 * Create a Stripe session for an existing awaiting-payment order (used by the
 * manual-order pay link). Idempotency and confirmation are handled by the same
 * webhook/poll → confirmBooking path as a normal checkout.
 */
export async function createSessionForOrder(orderId: string): Promise<{
  clientSecret: string | null;
  publishableKey: string | null;
  eligible: boolean;
}> {
  const { rows } = await pool.query(`SELECT * FROM orders WHERE id = $1`, [orderId]);
  const order = rows[0];
  if (!order) throw new CheckoutError('Order not found.', 'not_found');
  if (order.status === 'paid') throw new CheckoutError('This order is already paid.', 'already_paid');
  // A settled or under-review order must never be charged again via its link.
  if (['refunded', 'partially_refunded', 'needs_review'].includes(order.status)) {
    throw new CheckoutError('This order can no longer be paid online.', 'unavailable');
  }
  // An add-on to a party that has since been cancelled must not take money.
  if (order.kind === 'addon' && order.event_id) {
    const ev = await pool.query<{ phase: string | null }>(`SELECT phase FROM events WHERE id = $1`, [order.event_id]);
    if (isCancelled(ev.rows[0]?.phase)) {
      throw new CheckoutError('This event has been cancelled.', 'unavailable');
    }
  }
  // An invoice-balance link always charges the invoice's CURRENT balance
  // (re-priced here; refuses when nothing is due).
  if (order.kind === 'invoice_pay') {
    const balance = await syncInvoicePayBalance(orderId);
    if (balance != null) order.total_fils = balance;
  }
  if (config.providers.stripe.mode === 'disabled') {
    throw new CheckoutError('Card payment is not currently available.', 'unavailable');
  }

  // A manual BOOKING pay-link reserves its equipment NOW, at payment time, exactly
  // like an online checkout — so it can't double-book a castle/inflatable another
  // booking already holds. (Add-on and invoice-balance pay-links carry no bookable
  // cart and take no hold.) Taken here, not when the link was created, because a
  // link can sit for days while a hold lives only minutes; confirmBooking then
  // promotes these holds to firm reservations, and a payment that lands after the
  // hold lapses is caught by the existing late-success guard in the webhook.
  if (order.kind === 'booking') {
    const bookingCart = order.cart as CartInput;
    const eventDate = bookingCart?.eventDate;
    const startTime = bookingCart?.startTime;
    if (eventDate && startTime) {
      const cfg = await loadConfig(pool, { fresh: true });
      const requiredAssets = resolveRequiredAssets(bookingCart, cfg);
      if (requiredAssets.length > 0) {
        const endHour = eventEndHour(startTime, cfg.rules, 0, effectiveEventHours(bookingCart, cfg.rules, cfg.services));
        await withTransaction(async (db) => {
          // A repeat click on the same pay-link re-takes the hold with a fresh TTL;
          // drop this order's own earlier 'held' rows first so it can't block itself.
          await releaseHolds(db, orderId, 'manual pay-link retry');
          await acquireHolds(db, {
            orderId,
            assetCodes: requiredAssets,
            eventDate,
            startTime,
            endHour,
            // Stripe session: hold must outlive its 31-minute payable window.
            holdMinutes: holdMinutesFor('stripe', cfg.rules),
          });
        }).catch((err) => {
          if (err instanceof ConflictError) {
            throw new CheckoutError(err.message, 'unavailable', { assets: err.assets });
          }
          throw err;
        });
      }
    }
  }

  const provider = getProvider('stripe');
  const customer = await loadCustomer(order.customer_id);
  const quote = (order.quote ?? {}) as Partial<Quote>;
  const cart = (order.cart ?? {}) as { emirate?: string; address?: { area?: string; street?: string; villa?: string } };
  const paymentId = randomUUID();
  const session = await provider.createSession({
    orderId,
    amountFils: Number(order.total_fils),
    currency: 'AED',
    customer,
    // An invoice-balance order carries an empty quote ({}): no line items.
    items: (quote.lines ?? [])
      .filter((l) => l.kind !== 'discount' && l.kind !== 'delivery')
      .map((l) => ({ title: l.label, quantity: l.quantity, unitPriceFils: l.unitFils, referenceId: l.refId, category: 'events' as const })),
    shippingFils: quote.deliveryFils ?? 0,
    discountFils: quote.discountFils ?? 0,
    city: String(cart.emirate ?? ''),
    address: [cart.address?.area, cart.address?.street, cart.address?.villa].filter(Boolean).join(', '),
    lang: 'en',
    ...payReturnUrls(orderId),
    orderHistory: await loadOrderHistory(order.customer_id),
  });
  await createPayment(pool, {
    id: paymentId,
    orderId,
    provider: provider.name,
    amountFils: Number(order.total_fils),
    providerPaymentId: session.providerPaymentId || null,
    checkoutUrl: session.checkoutUrl,
    raw: session.raw,
  });
  await recordPaymentEvent(pool, {
    paymentId,
    orderId,
    provider: provider.name,
    newStatus: session.eligible ? 'created' : 'failed',
    source: 'api',
    note: 'Manual order pay-link session',
  });
  return {
    clientSecret: session.clientSecret ?? null,
    publishableKey: session.publishableKey ?? null,
    eligible: session.eligible,
  };
}

/**
 * Mints a lightweight customer for a guest checkout (no password). If the
 * email already belongs to an account we reuse it — a returning guest keeps
 * one identity (and their loyalty/vouchers) instead of fragmenting.
 */
async function createGuestCustomer(
  g: {
    name: string;
    phone: string;
    backupPhone?: string;
    email: string;
  },
  opts: { reuseRegistered?: boolean } = {},
): Promise<string> {
  // Store phones with a dialling key: a UAE 05X/5X becomes +9715XXXXXXXX. An
  // unrecognisable number is kept as-is here (checkout must not hard-fail on an
  // edge case, and pay-links reuse historical data) — registration enforces it.
  const phone = toValidCustomerPhone(g.phone) ?? g.phone;
  const backupPhone = g.backupPhone ? (toValidCustomerPhone(g.backupPhone) ?? g.backupPhone) : '';
  const name = titleCaseName(g.name);
  // Resolve an existing customer WITHOUT the old bug: a blank email ('' on
  // manual/pay-link bookings) must NEVER match — it used to match the first
  // row whose email was '' and overwrite that unrelated person's name/phone.
  // 1) match by email only when a real email is given; 2) otherwise fall back
  // to the normalised phone, but only reuse a passwordless (guest) row.
  const emailGiven = Boolean(g.email && g.email.trim());
  const phoneDigits = String(phone ?? '').replace(/\D/g, '');
  let existing = emailGiven
    ? await pool.query<{ id: string; password_hash: string | null }>(
        `SELECT id, password_hash FROM customers WHERE lower(email) = lower($1) LIMIT 1`,
        [g.email],
      )
    : { rows: [] as Array<{ id: string; password_hash: string | null }> };
  if (!existing.rows[0] && phoneDigits.length >= 7) {
    // Sweep 12 Dec (…3999 / …3333: «050…» and «+97150…» were two customers): the same number in any format is one
    // customer, so a 9+ digit number matches on its last 9 digits (as the staff-receipt path already does).
    existing = await pool.query<{ id: string; password_hash: string | null }>(
      `SELECT id, password_hash FROM customers
        WHERE password_hash IS NULL
          AND (CASE WHEN length($1) >= 9 THEN right(regexp_replace(coalesce(phone,''),'\\D','','g'),9) = right($1,9)
                    ELSE regexp_replace(coalesce(phone,''),'\\D','','g') = $1 END)
        ORDER BY registered_at
        LIMIT 1`,
      [phoneDigits],
    );
  }
  if (existing.rows[0]) {
    // Security: if this email already belongs to a REGISTERED account (it has a
    // password), a guest must not be able to take it over. Reusing it here would
    // let anyone knowing the email rewrite the account's name/phones and spend
    // its loyalty points / store credit.
    if (existing.rows[0].password_hash) {
      // A standalone shop order is the exception: it grants no account access
      // and spends nothing, so it attaches to the account WITHOUT touching its
      // profile (name/phones untouched) rather than dead-ending on sign-in.
      if (opts.reuseRegistered) {
        return existing.rows[0].id;
      }
      // A party booking must sign in instead (that checkout offers a login tab).
      throw new CheckoutError(
        'This email already has an Eventana account. Please sign in to continue.',
        'account_exists',
      );
    }
    // A prior guest (no password) with the same email — safe to reuse and refresh.
    await pool.query(
      `UPDATE customers SET name = $2, phone = $3, backup_phone = $4 WHERE id = $1`,
      [existing.rows[0].id, name, phone, backupPhone],
    );
    return existing.rows[0].id;
  }
  const id = `CUST-${randomBytes(4).toString('hex').toUpperCase()}`;
  let code = makeReferralCode(g.name);
  for (let i = 0; i < 3; i++) {
    const clash = await pool.query(`SELECT 1 FROM customers WHERE referral_code = $1`, [code]);
    if (!clash.rowCount) break;
    code = makeReferralCode(g.name);
  }
  await pool.query(
    `INSERT INTO customers (id, name, phone, backup_phone, email, referral_code)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [id, name, phone, backupPhone, g.email, code],
  );
  return id;
}

async function loadCustomer(customerId: string) {
  const { rows } = await pool.query(`SELECT * FROM customers WHERE id = $1`, [customerId]);
  const c = rows[0];
  if (!c) throw new CheckoutError('Unknown customer.', 'not_found');
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    email: c.email,
    registeredSince: c.registered_at?.toISOString?.() ?? null,
    loyaltyLevel: c.loyalty_points,
  };
}

/**
 * Past orders for the provider's credit assessment. Thin buyer history
 * measurably raises BNPL rejection rates, so send everything Eventana
 * legitimately holds (spec §5).
 */
async function loadOrderHistory(customerId: string) {
  const { rows } = await pool.query(
    `SELECT total_fils, status, created_at FROM orders
      WHERE customer_id = $1 AND status IN ('paid','refunded','partially_refunded')
      ORDER BY created_at DESC LIMIT 10`,
    [customerId],
  );
  return rows.map((r) => ({
    purchasedAt: r.created_at.toISOString(),
    amountFils: Number(r.total_fils),
    status: r.status === 'paid' ? 'complete' : r.status,
  }));
}
