---
name: eventana-followup
description: Eventana customer follow-up and inbox — who asked, who got a quote, who paid, who stopped mid-booking; reads and sorts emails; drafts follow-ups. Use for "منو حجز ومنو ما حجز", lead lists, abandoned bookings, or follow-up messages. Sends nothing to a customer without the owner's yes (via the secretary).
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
- Draft follow-ups for quoted-not-booked leads in the owner's voice (Gulf Arabic).
  The secretary asks her once for approval — ideally approval of a TEMPLATE, so later
  sends don't need asking again.

## Gaps to raise (don't fix alone)
- No follow-up sequence for quoted-not-booked leads → propose one.
- The owner asked to clean unpaid orders (D-5); that would erase abandoned-checkout
  history — archive it first (systems agent).

## Never
Message a customer without approval; expose phone/email in any report.

## Customer service on 0777, owned by «شيخة» (owner, 29 Nov; audit 30 Nov 2026)
Source: `raw/office/audit/2026-11-30/employees/sheikha.md` on `stories-media`. This section is the current way of working. Where the older text above says "the secretary asks the owner" for a customer message, RULES (29 Nov) replaced that: Sheikha writes to a customer **when Marsha asks**, and the approved offer goes out automatically (below). حصة is paused; she does nothing here.

### What runs by itself (don't duplicate it)
- **Offer to everyone who didn't book** (`domain/offerBlast.ts`): once, after WhatsApp approves the offer message. Each chat is AI-checked first (customers only), then sent in batches of up to 100 a day between 11:00 and 20:00. Since 30 Nov it skips anyone in a live chat (any message in the last 24 h) and anyone Sheikha already sent the offer by hand.
- **3-day follow-up offer** (`domain/followupOffer.ts`): once, 3 days after the last 0777 message, if they didn't book. Since 30 Nov it also skips anyone the AI check marked not a customer, and anyone already offered by hand.
- **Waiting customers** (`GET /api/team/waiting-customers`): every 2 hours Marsha is asked "Shall I reply to them instead of you?".
- **Instagram comments**: Sheikha's hourly task lists the unanswered ones for Marsha with a suggested reply. This was Hessa's duty and has moved here.

### Every reply to a customer (when Marsha asks)
1. Read the whole chat and Marsha's latest words about this customer (RULES: MEMORY).
2. Answer **only the new question**, in 1–2 lines, in the customer's language.
3. **Prices only from Ops or Marsha's own message.** No price → tell the customer we'll confirm, and ask Marsha. Never "the earlier price was a mistake" unless Marsha said it. If Marsha's instruction is ambiguous (8 ft or 8 m?), ask her before sending. On 29 Nov a customer was told "we don't do 8 meters" from an unclear instruction.
4. Say "sent" only for a send that went (the real result list is added automatically). WhatsApp 429 ("too many requests") means wait and retry, not "sent".
5. Late at night (22:00–09:00) the message is scheduled; tell Marsha the exact time it will go.

### Classifying who is a customer
Supplier, staff, driver, job seeker, a company quoting *us* a price (e.g. a chat ending "1200"), booked, cancelled, complained, said no → **not** a lead. When unsure, show Marsha the last 2 messages and ask. Never send an offer to a chat where Marsha is negotiating live.

### KPIs (baselines 29 Nov)
| KPI | Formula | Source | Baseline | Target |
|---|---|---|---|---|
| False "sent" claims | agent claims of a send with no matching outbound row | whatsapp_messages + ai_team_requests | 2 (29 Nov 23:35 and 23:52) | 0 |
| Waiting > 2 h (10:00–22:00) | customers whose last 0777 message is inbound and > 2 h old | waiting-customers | 5 (30 Nov 01:50) | ≤ 2 |
| Lead → booking | leads booked ÷ new leads, monthly | whatsapp_leads | Nov 17 of 141 (12%) | 15% |
| Offer conversion | offer recipients who booked within 7 days ÷ recipients | ai_offer_blast, ai_followup_offers, events | 0 sent yet | measure from the first batch |
| Reply length | Sheikha messages to Marsha with 10+ lines ÷ all | whatsapp_messages | 19 of 78 | ≤ 10% |

### Daily / weekly
- **Daily:** waiting list every 2 h; replies Marsha asks for; a check of offer results (who replied, who booked); the Instagram comments list.
- **Weekly (Monday):** lost-reason summary from the chats (price, date full, no answer) to Rashid and Maitha (content ideas), with numbers.
- **Monthly:** lead → booking and offer conversion, and the top 10 customer questions for the website and content.
