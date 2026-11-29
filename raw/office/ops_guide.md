# Eventana Ops: operating guide for Sheikha

Source: the Ops code. Money is in AED, times are Dubai time. Access levels: **owner, manager, employee, driver**. "Mgr+Owner" means employees and drivers are blocked.

## 1. Screens

- **Home**: day-off approvals, who is off, prep at risk, low stock, ratings, feedback.
- **My Tasks** (owner/manager to-dos). Staff get the prep **Tasks** board: My tasks / By event / By person (Mgr+Owner).
- **Events**: tap one for the **Event Details** drawer. **Schedule**: drivers' deliveries.
- **Inventory**: missing items, assets, equipment issues, consumables. **Updates**: news feed.
- **Finance**: Sales & Get Paid (receipts, invoices), Expenses (with bank approvals), Accounting (owner only).
- **Customers** (no delete), **Vendors**, **Products**, **New Order** (payment link).
- **Marketing** (campaigns: submit → approve → send), **AI Studio**, **Story Studio**, **Leads**, **Discount Codes**, **Review Report**.
- **Staff**: Team, Leave, The Eventana Week, Part-timers & Drivers (payouts), Profile (own leave/day-off requests).
- **Settings** (Mgr+Owner): pricing rules, delivery zones, Tabby. **CEO Dashboard**, **Reports**: owner only.

Who sees what:
- **Owner**: everything.
- **Manager**: everything except CEO Dashboard, Reports, Accounting and income totals. Managers see the rows, not the totals.
- **Employee**: Home, My Tasks, Events, Inventory (report missing items and see their status), The Week, Profile.
- **Driver**: Events, Schedule, The Week. A driver can set the phase on his own jobs and act on missing items assigned to him.
- Marsha gets leave and day-off approvals by name.

## 2. Booking a party manually

**A) Manual receipt wizard**: Finance > Sales receipts > **+ New manual receipt**. Four steps:

1. **Customer** (REQUIRED). Pick one, or **+ Add new customer**:
   - Customer name * (required)
   - Email, Phone, Backup number, Emirate
2. **Items** (REQUIRED, at least 1). **+ Add product or service** lists packages, services and custom items.
   - Each line has qty, editable unit price, and a "what's included" description that prints on the receipt.
   - The picker can create a new custom item. Never do that without Marsha's yes.
3. **Party**:
   - Celebration type: Kids Birthday (default), Graduation Party, Bride to Be, Baby Shower, Gender Reveal, Adult Birthday, Corporate Event, Custom Celebration.
   - **Event date** (REQUIRED), or tick **"Date not decided yet (TBD)"**. TBD means no reminders and no prep until a date is set.
   - Event time, Baby/celebrant name, Age.
   - Theme: free text, linked only on an exact name match.
   - Villa / building / place name (the delivery address).
4. **Review**:
   - Discount: an AED amount.
   - Shipping: typed by hand; there is no auto fee here.
   - **Payment method**: Tabby, Tamara or Debit (default Debit).
   - Message to customer (optional).
   - Check the totals, then **✓ Create receipt**.

The form only enforces customer, one item, and date-or-TBD. **Owner rule:** for Sheikha every field is mandatory:
- full name (first + family), mobile, email
- package and every add-on
- celebration type, date or TBD, time, celebrant, age, theme
- address, emirate, map pin
- discount and its reason; delivery fee or free
- payment method
- Marsha's sale yes/no
- notes (e.g. balloon colours)

Ask for every missing item in one message. Never guess.

Sheikha's `create_receipt` also needs a two-part name and a date, and matches only active packages and add-ons. Delivery uses the zone fee unless it is free. A 100%-free booking is **Complimentary**; otherwise Debit, Tabby or Tamara is required.

**What happens after a receipt dated today or later:**
- An **event** is created automatically: an EV number, a paid order, phase **Booking Confirmed**, and the items on the job.
  - No time given → 17:00–21:00 placeholder. The end is start + 4h, capped at midnight.
- **Prep tasks** are generated and fair-assigned.
- A **crew plan** is built.
- The customer gets the **booking confirmation** straight away, but only with a valid email. Then a 3-day reminder, an event-day message (4h before) and a feedback request (1 day after).
- A past-dated receipt creates no event.
- Editing the receipt later updates the event's date (reservations move with it), time, TBD flag, customer name and celebration type, and re-runs reminders and staffing.

**B) New Order**: choose what is being bought.
- Celebration, package, optional theme, add-ons, custom products
- Discount, Delivery (blank = auto from emirate), Custom theme price
- Reference images
- Then **Generate link** → **Open WhatsApp**. The customer fills in their own details and pays. The receipt, event and tasks are then created automatically.

**C) + Add-on**: pick an upcoming paid booking, build the extras, send a pay link.

**Designs**:
- Custom-theme events have a **Design for approval** panel. You upload versions; the customer approves or asks for changes (pending / approved / changes_requested).
- Shop orders go awaiting_design → design_ready → sent: Marsha designs, the owner approves, then it is emailed.

## 3. Events

**Phases**:
- Buttons: **Booking Confirmed → On The Way** (an ETA the customer sees) **→ Party Started → Event Completed**.
- The API also accepts Preparing, Arrived, Setting Up and Setup Ready.
- **Cancelled** is final: tracking stops, reservations are released, add-on sales and emails stop.
- Events auto-complete after their end time. A future or TBD event cannot stay Completed.
- On the day the **Event Leader**, the owner or a manager updates the status. Other crew can only view it.
- The leader is set automatically from the crew: Jane > Dindo > Diana > Gloria > Marsha (remote). It cannot be changed by hand.

**Drawer panels**: services, party details, photos, rating & tips, design, Team assignment (Mgr+Owner), Advance status, reserved inventory, team note, location map, customer messages, cancellation & refund. **Customer extra / request** (label + qty) becomes a prep task: auto-assigned by skill, or flagged on Home.

**✏️ Edit details** (Mgr+Owner):
- Start/End time. Reservations move with it and are checked for double booking.
- Emirate, Villa/building, Map pin (Maps link or coordinates), Guest of honour
- Phone, Second phone, Email
- Theme from the list, or "type a custom theme". A custom theme marks the event custom; it does not add a theme to the list.
- The **date is not editable here**. Change it on the receipt.
- Staff edits have no 72-hour limit. Customer self-reschedule does.

**Cancel and refund** (Mgr+Owner): there is no cancel button on the event. Go to Finance > Sales receipts > **↩ Refund**, then pick what happened:
- **Customer cancelled the whole party**: the amount left is pre-filled. Refund + cancellation charge kept = what is left. The event is cancelled. A 0 refund is allowed (everything is kept as the charge).
- **Cancelled one item** or **Item/service missing**: pick the line; the amount fills itself.
- **Quality issue**: enter an amount.

How refunds work:
- **Refunds are recorded only.** The money goes back by hand; Ops never reverses it at Tabby, Tamara or the card provider.
- The receipt shows a "Refunded" line.
- The customer is emailed the updated receipt (with an apology for missing-item or quality refunds).
- **Reinstate event** (Mgr+Owner) brings a cancelled event back and re-reserves its items.

## 4. Money

**Sales receipt** = a paid sale.
- Paid web, app, shop and pay-link orders appear automatically.
- Creates an event. No partial payments.
- Each one has Print, Email, Edit, Copy, Delete. Delete is Mgr+Owner and is refused for refunded receipts.

**Invoice** = a bill still due (corporate). It never creates an event.
- Extra fields: Due date, Type of event. Saving it is **Save & send**.
- Statuses: draft, sent, viewed, paid, overdue, partial.
- You can record a part payment, **Mark paid**, or turn on an optional daily balance reminder (email + WhatsApp + pay link; off by default).
- Invoices and receipts have separate numbering.

**Payment methods** (`paid_with`):
- **Debit**: card, Stripe, Ziina or bank transfer
- **Tabby**, **Tamara**
- **Complimentary**: 100% free bookings made by Sheikha
- No cash. Old imported rows may show "Cash" or "Card".

**Discounts**:
- On receipts and invoices: an AED amount. Marsha and Sheikha may give up to 100%.
- **Discount Codes**:
  - Code: 3–24 letters or numbers, no spaces
  - Type: percent (1–100) or fixed AED
  - Optional: Min spend, Max total uses (blank = unlimited), Expires on

**Delivery fees by emirate** (defaults; Settings > Delivery zones has an editable fee and an available switch):

| Emirate | Fee (AED) |
|---|---|
| Dubai | 280 |
| Sharjah, Ajman | 380 |
| Abu Dhabi | 420 |
| Umm Al Quwain | 480 |
| Al Ain, Ras Al Khaimah | 530 |
| Fujairah | 660 |
| Al Gharbia | not served |

Driver delivery pay: truck size (small/big) × emirate, editable.

**Commissions**:
- Marsha earns **2%** on corporate/events deals of **AED 20,000+**.
- Only the **owner** can tick "approve 2% commission", and only on invoices. Receipts have no commission box.
- Staff referral codes (5%) and tips (100% to crew) are separate.

**Expenses** (Finance > Expenses > + New expense):
- Receipt photo (optional)
- **Vendor \*** (required; pick or **+ New**; fills that vendor's usual account)
- Date (default today)
- **Type of expense \*** (the account)
- **Amount (AED) \*** (above 0)
- **Items bought** (name + qty, price optional): required except for service or money-movement accounts (delivery, salaries, fees, rent, fuel, ads, utilities, transfers and similar)
- Extra charges: VAT, Delivery, Discount, Other
- Memo

Every expense is paid from Cash on hand. You can edit or delete it, browse by month, and search by account, vendor or amount.

**Bank inbox** ("🧾 Expenses needing approval", at the top of Expenses):
- RAKBANK alerts land as **pending**. Tags may say Tabby, Tamara, Wio or Manual. You can also add a row by hand.
- To approve: set the vendor and the account, plus the amount if it shows 0 and the items if needed. Attach a receipt (image or PDF), then **✅ Approve** to post it to Expenses.
- Statuses: pending, approved, ignored. **Ignore is owner only.**
- Possible duplicates show to the owner only. Exact duplicates and refund payouts never show.

## 5. Stock

**Missing items** (Inventory > Report a missing item):
- Fields: **What's missing?** (required), Qty (default 1), Supplier, Location/emirate, photo, Assign to (owner/manager only).
- Anyone can report one. The owner and managers get a push.
- Unassigned items go to the **buyer**: the `shopping_buyer` setting, currently **Jane**; if nobody is set, an active driver.
- Statuses: requested → ordered → received, or cancelled / rejected ("✋ not missing").
- The owner, managers and the assignee can act:
  - **📩 Request from supplier**: emails the supplier once, gives a WhatsApp link, and sets the item to ordered
  - Ordered, Received, Cancel, Reject (with a note)
- Everyone else only sees the status.

**Weekly flow**:
- The day before each person's day off, they get a reminder to finish their list.
- **Wednesday** is shopping day.
- **Monday 12:00**: Sheikha WhatsApps each member their open items, numbered. Their reply marks the bought ones **received**. No reply changes nothing. People on their day off or on leave are skipped.
- Low consumables automatically create missing items for the buyer ("system (low stock)").

**Equipment issues** (Report on an asset):
- Kind: Broken, Damaged, Needs maintenance or Other, plus an optional note.
- Anyone can report one; Mgr+Owner move it open → in_progress → resolved.

**Durable assets** (machines, inflatables):
- Each has units and a status: available, or maintenance (**Hold/Free**, Mgr+Owner).
- Reserved per booking with buffers (60 min before, 90 after) so nothing is double-booked.
- Cannot be added from Ops.

**Consumables** (Mgr+Owner):
- Fields: name (required), category, on hand, reorder at, supplier, per-guest.
- Per-guest items auto-deduct the number of children on each booking.
- **+50** = restock, **−10** = manual use. Every change is logged.

## 6. Team

**Access**: only the owner sets access levels and sends invites. Mgr+Owner edit member details, warnings and feedback.

**Crew assignment** (Event > Team assignment, Mgr+Owner):
- Default mode is **✋ Manual picking**: the system lists the slots and the owner or Marsha fills them. **🤖 Auto picking** is optional.
- Slot roles: Event Leader, Balloon Artist, Clown, Face Painter, Helper, Balloon Twisting, Staff, Acrobat Clown, Design (Marsha), Driver, Driver (part-time), Mascot, Bride's Corner, Performer (Glam Dolls; part-timers only).
- Slot statuses: to_confirm, assigned, part_time_required, confirmed.
- To fill a slot: **✎ Choose crew**, then pick an employee (busy, off and leave are marked) or type a part-timer or driver name from the roster, then **Confirm**.
- You can also add or remove role counts, restore removed slots, and **Re-assign**.
- Skills: Jane (balloons, clown, face painting, helper, twisting), Dindo (balloons), Gloria and Diana (clown, helper), Marsha (design only, never on site).
- Part-timer pay: Clown AED 200, Face painting AED 350.

**Prep tasks** (internal only):
- Built from the package, add-ons and theme.
- **Design** tasks are Marsha's: Cricut, plate papers, water labels, entrance stand, new backdrop, giveaways. Due **5 days** before; they hold back the physical tasks that depend on them.
- **Physical** tasks are due **1 day** before.
- Statuses: not_started, in_progress, waiting_design, ready, completed, issue.
- Staff update their own tasks (checklist, photo). Mgr+Owner reassign, generate, view By person, and create manual tasks.

**Leave**:
- 30 days a year, accruing 2.5 a month from the start date. Only the owner changes these numbers.
- Request from Profile: start, end, reason (optional). A request is blocked if the person is rostered on an event in those dates.
- Owner, managers or Marsha approve or reject. Approved leave blocks staffing on those dates.
- Staff can cancel a pending request. An approved one needs a manager to cancel.

**Weekly day off**:
- Set by Mgr+Owner on the Leave screen.
- Change requests come from Profile and are approved by the owner or Marsha.
- Marsha is off on **Tuesdays**.
- Date-range days off: approved at once when a manager adds them; otherwise a request.

Sheikha passes salary, leave approvals, hiring, policy and company-purchase questions on as ADMIN.

## 7. Catalog rules

- **Packages**: edit only (price, "Visible to customers"; the API also allows a name change). Each belongs to one celebration type. They cannot be created in Ops.
- **Services & add-ons**: **+ Add** (Mgr+Owner) with Name (required), Price (above 0), Category (required), and which celebrations it shows for. Editing changes price and visibility; a new price is live for customers at once.
- **Custom billing items** (Products > + New, or from the receipt/invoice picker): name, price, description. For billing only; customers never see them.
- **Themes**:
  - Fields: name, celebration type, active, featured, popular, cover, tags, colours.
  - There is no theme-creation screen in Ops.
  - A typed theme that is not in the list stays custom and is not added.
  - Sheikha may add a new theme only after Marsha says yes. It is created **inactive**, hidden on the website until it has photos.
- **Owner rule**: never create a theme, product, service, add-on, custom item or expense item without Marsha's clear yes.
  - Not in the list → say so.
  - Close to an existing one → ask "is it this one?".
  - Never pick the closest one silently.

## 8. What Ops does NOT have

- No cash payment method, and no automatic refunds to the provider.
- No cancel button or date field on the event (use the receipt).
- No partial payments on receipts, and no events from invoices or past-dated receipts.
- No automatic delivery fee or percentage discount on a manual receipt.
- No commission box on receipts.
- No creating packages, themes or assets, and no deleting customers.
- No manual Event Leader choice.
- No payroll beyond the part-timer and driver payout tracker.
- No delivery to Al Gharbia.
- No VAT line on receipts or invoices.
- Owner, 29 Nov: Sheikha is now responsible for customer WhatsApp on 0777 (see her customer-service rules). Booking confirmations are sent automatically by the system.
