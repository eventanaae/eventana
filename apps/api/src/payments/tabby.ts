/**
 * Tabby — Buy Now, Pay Later.
 *
 * Implements "Eventana — Payment Integration Specification, Part 1 of 3".
 *
 * IMPLEMENTATION NOTE (carried over from the spec, and it matters):
 * endpoint paths, payload field names and status spellings below reflect
 * Tabby's published integration model as of 12 August 2026. Verify each
 * field against the current official API reference and your Postman
 * collection before going live — providers revise payload details. The
 * architecture, the state machine, the idempotency rules and the failure
 * handling do not change when they do.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { providerAmount, type PaymentStatus } from '@eventana/shared';
import type { ProviderConfig } from '../config.js';
import {
  providerFetch,
  type CreateSessionInput,
  type CreateSessionResult,
  type PaymentProvider,
  type RetrieveResult,
  type WebhookParseResult,
} from './provider.js';

/** Tabby status -> Eventana payment status (spec §3). */
export function mapTabbyStatus(providerStatus: string): PaymentStatus {
  switch (providerStatus.toUpperCase()) {
    case 'CREATED':
      return 'processing';
    case 'AUTHORIZED':
      // Sufficient to confirm the booking. CLOSED is the finance signal.
      return 'paid';
    case 'CLOSED':
      return 'captured';
    case 'REJECTED':
      return 'failed';
    case 'EXPIRED':
      return 'cancelled';
    case 'REFUNDED':
      return 'refunded';
    default:
      // An unrecognised status must never silently confirm a booking.
      return 'needs_review';
  }
}

function toFils(amount: unknown): number {
  const n = typeof amount === 'string' ? Number(amount) : typeof amount === 'number' ? amount : 0;
  return Math.round((Number.isFinite(n) ? n : 0) * 100);
}

/** The header Tabby echoes on every webhook (registered by us). */
export const TABBY_SIGNATURE_HEADER = 'X-Eventana-Signature';

/**
 * The X-Eventana-Signature value from a header map, whatever its casing, trimmed.
 * Node lower-cases incoming header names, but tests and proxies may not.
 */
export function findTabbySignatureHeader(
  headers: Record<string, string | string[] | undefined>,
): string | undefined {
  const want = TABBY_SIGNATURE_HEADER.toLowerCase();
  for (const [k, v] of Object.entries(headers ?? {})) {
    if (k.toLowerCase() !== want) continue;
    const raw = Array.isArray(v) ? v[0] : v;
    if (typeof raw !== 'string') return undefined;
    const trimmed = raw.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  return undefined;
}

/**
 * Constant-time equality of a received header value and our secret. Both sides
 * are trimmed and hashed first, so the comparison never leaks length by timing.
 */
export function tabbyHeaderMatches(sent: string | undefined | null, secret: string | undefined | null): boolean {
  const a = typeof sent === 'string' ? sent.trim() : '';
  const b = typeof secret === 'string' ? secret.trim() : '';
  const ha = createHash('sha256').update(a, 'utf8').digest();
  const hb = createHash('sha256').update(b, 'utf8').digest();
  const equal = timingSafeEqual(ha, hb);
  return equal && a !== '' && b !== '';
}

/** First 8 hex chars of sha256(value): safe to show, enough to tell two values apart. */
export function secretFingerprint(value: string | undefined | null): string | null {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v) return null;
  return createHash('sha256').update(v, 'utf8').digest('hex').slice(0, 8);
}

export class TabbyProvider implements PaymentProvider {
  readonly name = 'tabby' as const;
  readonly label = 'tabby';
  readonly tagline = '4 interest-free payments';

  constructor(private readonly cfg: ProviderConfig) {}

  get mode() {
    return this.cfg.mode;
  }

  private auth() {
    return { authorization: `Bearer ${this.cfg.secretKey}` };
  }

  async createSession(input: CreateSessionInput): Promise<CreateSessionResult> {
    const body = {
      payment: {
        amount: providerAmount(input.amountFils),
        currency: input.currency,
        buyer: {
          phone: input.customer.phone,
          email: input.customer.email ?? '',
          name: input.customer.name,
        },
        buyer_history: {
          registered_since: input.customer.registeredSince,
          loyalty_level: input.customer.loyaltyLevel,
          wishlist_count: 0,
          is_social_networks_connected: false,
        },
        order: {
          reference_id: input.orderId,
          items: input.items.map((i) => ({
            title: i.title,
            quantity: i.quantity,
            unit_price: providerAmount(i.unitPriceFils),
            category: i.category,
            reference_id: i.referenceId,
          })),
          shipping_amount: providerAmount(input.shippingFils),
          discount_amount: providerAmount(input.discountFils),
          tax_amount: '0.00',
        },
        order_history: input.orderHistory.map((o) => ({
          purchased_at: o.purchasedAt,
          amount: providerAmount(o.amountFils),
          status: o.status,
        })),
        shipping_address: {
          city: input.city,
          address: input.address,
          zip: '00000',
        },
        meta: { order_id: input.orderId, customer: input.customer.id },
      },
      lang: input.lang,
      merchant_code: this.cfg.merchantCode,
      merchant_urls: {
        success: input.successUrl,
        cancel: input.cancelUrl,
        failure: input.failureUrl,
      },
    };

    const res = await providerFetch('tabby', `${this.cfg.baseUrl}/v2/checkout`, {
      method: 'POST',
      headers: this.auth(),
      body,
    });

    // A `created` status means the customer passed Tabby's assessment.
    // Anything else means hide Tabby and offer another method (§7).
    const status = String(res?.status ?? '').toLowerCase();
    const eligible = status === 'created';

    // The hosted checkout URL sits under the available installment
    // product's web_url.
    const checkoutUrl =
      res?.configuration?.available_products?.installments?.[0]?.web_url ??
      res?.web_url ??
      null;

    return {
      providerPaymentId: String(res?.payment?.id ?? res?.id ?? ''),
      checkoutUrl: eligible ? checkoutUrl : null,
      eligible,
      raw: res,
    };
  }

  async retrievePayment(providerPaymentId: string): Promise<RetrieveResult> {
    const res = await providerFetch(
      'tabby',
      `${this.cfg.baseUrl}/v2/payments/${encodeURIComponent(providerPaymentId)}`,
      { method: 'GET', headers: this.auth() },
    );
    const providerStatus = String(res?.status ?? 'UNKNOWN');
    const captured = Array.isArray(res?.captures)
      ? res.captures.reduce((sum: number, c: any) => sum + toFils(c?.amount), 0)
      : 0;
    const refunded = Array.isArray(res?.refunds)
      ? res.refunds.reduce((sum: number, r: any) => sum + toFils(r?.amount), 0)
      : 0;

    return {
      providerPaymentId,
      providerStatus,
      status: mapTabbyStatus(providerStatus),
      amountFils: toFils(res?.amount),
      capturedFils: captured,
      refundedFils: refunded,
      raw: res,
    };
  }

  async capture(providerPaymentId: string, amountFils: number): Promise<RetrieveResult> {
    await providerFetch(
      'tabby',
      `${this.cfg.baseUrl}/v2/payments/${encodeURIComponent(providerPaymentId)}/captures`,
      {
        method: 'POST',
        headers: this.auth(),
        body: {
          amount: providerAmount(amountFils),
          // Required by the current API: an idempotency key so a retried
          // capture of the same amount can never double-charge.
          reference_id: `${providerPaymentId}-cap-${amountFils}`,
        },
      },
    );
    return this.retrievePayment(providerPaymentId);
  }

  async refund(
    providerPaymentId: string,
    amountFils: number,
    reason: string,
    alreadyRefundedFils?: number,
  ): Promise<RetrieveResult> {
    // Include the refunded total so far: two EQUAL partial refunds must carry
    // different reference_ids, or Tabby dedupes the second and it never moves.
    const already = alreadyRefundedFils ?? (await this.retrievePayment(providerPaymentId)).refundedFils;
    await providerFetch(
      'tabby',
      `${this.cfg.baseUrl}/v2/payments/${encodeURIComponent(providerPaymentId)}/refunds`,
      {
        method: 'POST',
        headers: this.auth(),
        body: {
          amount: providerAmount(amountFils),
          reason,
          // Required idempotency key (current Tabby API reference).
          reference_id: `${providerPaymentId}-ref-${already}-${amountFils}`,
        },
      },
    );
    return this.retrievePayment(providerPaymentId);
  }

  /**
   * Tabby echoes back the exact header value Eventana registered (a static
   * secret, NOT a signature over the body). Compare it in constant time and
   * reject anything that does not match (§6.1). The header name is matched
   * case-insensitively and the value trimmed, so a proxy that re-cases the
   * header or adds whitespace cannot break verification.
   */
  verifyWebhook(headers: Record<string, string | string[] | undefined>): boolean {
    return tabbyHeaderMatches(findTabbySignatureHeader(headers), this.cfg.webhookSecret);
  }

  parseWebhook(body: any): WebhookParseResult | null {
    const id = body?.id ?? body?.payment?.id;
    const providerStatus = body?.status ?? body?.payment?.status;
    if (!id || !providerStatus) return null;
    return {
      providerPaymentId: String(id),
      providerStatus: String(providerStatus),
      status: mapTabbyStatus(String(providerStatus)),
    };
  }

  /** One-time registration, run from `npm run register:webhooks`. */
  async registerWebhook(url: string, isTest: boolean): Promise<unknown> {
    return providerFetch('tabby', `${this.cfg.baseUrl}/v1/webhooks`, {
      method: 'POST',
      headers: { ...this.auth(), 'x-merchant-code': this.cfg.merchantCode ?? '' },
      body: {
        url,
        is_test: isTest,
        header: { title: TABBY_SIGNATURE_HEADER, value: this.cfg.webhookSecret },
      },
    });
  }

  /** List the webhooks Tabby has registered for us (includes their header config). */
  async listWebhooks(): Promise<unknown> {
    return providerFetch('tabby', `${this.cfg.baseUrl}/v1/webhooks`, {
      method: 'GET',
      headers: { ...this.auth(), 'x-merchant-code': this.cfg.merchantCode ?? '' },
    });
  }

  /** Delete a webhook by id (to recreate it with our current secret). */
  async deleteWebhook(id: string): Promise<unknown> {
    return providerFetch('tabby', `${this.cfg.baseUrl}/v1/webhooks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { ...this.auth(), 'x-merchant-code': this.cfg.merchantCode ?? '' },
    });
  }
}
