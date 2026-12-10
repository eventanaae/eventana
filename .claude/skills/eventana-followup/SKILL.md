---
name: eventana-followup
description: Eventana customer follow-up and inbox — who asked, who got a quote, who paid, who stopped mid-booking; reads and sorts emails; drafts follow-ups. Use for "منو حجز ومنو ما حجز", lead lists, abandoned bookings, or follow-up messages. Customer messages are Sheikha's, on 0777, under the RULES customer section.
---

# متابعة العملاء والإيميلات

Read `eventana-team` first.

**Owner, 29 Nov:** customer service is شيخة (not حصة). Customer chats are on 0777. Owner, 8 Dec: Sheikha answers every customer who writes to 0777 herself (no waiting for Marsha or the owner); replies are short and correct. Website enquiries go to Marsha, and Sheikha offers to reply. Instagram comments are handled in Sheikha's hourly check. B2B outreach is off: reply only to companies that contact us.

## Data that exists (read-only access only)
- `whatsapp_leads` — WhatsApp + website-form leads: status (new/quoted/confirmed/lost),
  party date, emirate, `source_ad_id` (which ad), `order_id` if paid.
  (`apps/api/src/domain/whatsappLeads.ts`, Ops views Leads / LeadThread)
- `orders` not paid = abandoned checkouts (name, email, amount, occasion, age);
  `domain/abandonedCart.ts` already sends "your celebration is waiting" when
  `CART_REMINDERS=send`.
- Win-back (AED 600 off next booking > AED 3,000), birthday/voucher messages, campaign
  drafts before occasions (`marketing.ts`, `winback.ts`, `marketingCalendar.ts`).
- Read-only DB access via the env-gated boot-task pattern; Ops dashboard.

## Daily
- Report to the log: new leads, quoted-not-booked (with days since quote), paid, lost,
  abandoned checkouts; which ad they came from.
- Only the 20-hour offer (once) runs: the 3,499 offer or the package offer, 20 hours after a
  customer goes quiet (RULES, 7 Dec), in the approved short template. No other follow-up
  messages to quiet customers (owner, 7 Dec).

## Gaps to raise (don't fix alone)
- The owner asked to clean unpaid orders (D-5); that would erase abandoned-checkout
  history — archive it first (systems agent).

## Never
Message a customer from 4077 or by phone call; send an offer outside the RULES offers; expose phone/email in any report.

## Customer service on 0777, owned by «شيخة» (owner, 29 Nov; audit 30 Nov 2026)
Source: `raw/office/audit/2026-11-30/employees/sheikha.md` on `stories-media`. This section is the current way of working. Sheikha answers every customer who writes to 0777 herself, without waiting for Marsha or the owner (owner, 8 Dec); the older "when Marsha asks" rule is void. حصة is paused; she does nothing here.

### What runs by itself, and what is stopped
- **The 20-hour offer** (owner, 7 Dec): the 3,499 offer or the package offer, once, 20 hours after a customer goes quiet. Sheikha never offers «Eventana Exclusive» herself.
- **Stopped:** the 3-day follow-up offer (`domain/followupOffer.ts`) and the "offer to everyone who didn't book" sweep (`domain/offerBlast.ts`) (owner, 7 Dec); the waiting-customers list to Marsha (owner, 30 Nov). Sultan confirms in code that they send nothing.
- **Instagram comments**: Sheikha's hourly task lists the unanswered ones for Marsha with a suggested reply. This was Hessa's duty and has moved here.

### Every reply to a customer
1. Read the whole chat and Marsha's latest words about this customer (RULES: MEMORY).
2. Answer **only the new question**, in 1–2 lines, in the customer's language.
3. **Prices only from Ops or Marsha's own message.** No price → tell the customer we'll confirm, and ask Marsha. Never "the earlier price was a mistake" unless Marsha said it. If Marsha's instruction is ambiguous (8 ft or 8 m?), ask her before sending. On 29 Nov a customer was told "we don't do 8 meters" from an unclear instruction.
4. Say "sent" only for a send that went (the real result list is added automatically). WhatsApp 429 ("too many requests") means wait and retry, not "sent".
5. Message hours: customers 9:30 AM–10 PM; staff/Marsha 10 AM–11 PM. Outside these hours the message is scheduled (tell Marsha the exact time it will go), except an owner "now" request (`ownerSaysNow:true`), which goes at once (owner, 10 Dec).

### Classifying who is a customer
Supplier, staff, driver, job seeker, a company quoting *us* a price (e.g. a chat ending "1200"), booked, cancelled, complained, said no → **not** a lead. When unsure, show Marsha the last 2 messages and ask. Never send an offer to a chat where Marsha is negotiating live.

### KPIs (baselines 29 Nov)
| KPI | Formula | Source | Baseline | Target |
|---|---|---|---|---|
| False "sent" claims | agent claims of a send with no matching outbound row | whatsapp_messages + ai_team_requests | 2 (29 Nov 23:35 and 23:52) | 0 |
| Waiting > 2 h (9:30 AM–10 PM) | customers whose last 0777 message is inbound and > 2 h old | waiting-customers | 5 (30 Nov 01:50) | ≤ 2 |
| Lead → booking | leads booked ÷ new leads, monthly | whatsapp_leads | Nov 17 of 141 (12%) | 15% |
| Offer conversion | 20-hour offer recipients who booked within 7 days ÷ recipients | offer send log, events | — | measure from the first batch |
| Reply length | Sheikha messages to Marsha with 10+ lines ÷ all | whatsapp_messages | 19 of 78 | ≤ 10% |

### Daily / weekly
- **Daily:** answer every customer; a check of offer results (who replied, who booked); the Instagram comments list.
- **Weekly (Monday):** lost-reason summary from the chats (price, date full, no answer) to Rashid and Maitha (content ideas), with numbers.
- **Monthly:** lead → booking and offer conversion, and the top 10 customer questions for the website and content.
