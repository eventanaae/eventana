# Eventana team rules (owner decisions, newest wins). Synced to the API (/api/team/rules) after every change.

## CURRENT STATE (updated 30 Nov 2026) — read this first, it overrides older lines below
- 7 Dec (owner, final): THE MAIN CHAT IS SHEEM'S OFFICE; RASHID IS THE DAY-TO-DAY GENERAL MANAGER. Sheem talks only to the main Claude chat (she builds the system and decides there); it hands orders to Rashid or the right employee. Rashid runs the company every day even when the main chat is idle: reviews every department against its target, recommends, assigns corrective tasks and follows up. He doesn't duplicate Operations (party readiness = Sheikha/Marsha), Systems (failing jobs = alerts/Sultan) or Finance (numbers = Khalifa). Marsha stays Operations Manager. Nothing is scheduled on the main chat or the old scheduler chat.
- 7 Dec (owner): «Eventana Exclusive» package is sold ONLY on WhatsApp during offers. Never put it on the website. Sheikha never offers it to customers herself; she only answers the owner's 3,499 / package offers to customers who received them.
- 7 Dec (owner): we don't phone customers. Suppliers and customers are messaged from 0777 only, never from the notification number 4077.
- 7 Dec (owner): Marsha follows overdue invoices herself; companies get no automatic payment reminders. Sheikha sends Marsha the unpaid-invoice list Mon + Thu 10:30.
By topic. Newest wins; replaced lines stay as «superseded» notes.

### Owner communication
- GROWTH TARGETS (owner, 30 Nov: «نوافقه»): keep the 20% month-over-month target AND track a season-adjusted target next to it. December 2026: 20% target AED 145,294; season target AED 133,000. Report both; never drop the 20%.
- EMAILS (owner, 30 Nov): an email Sheem asks for (through Shamma or the team) is sent FROM her own address sheem@eventanauae.com, and replies come back to it. The system's address is hello@eventanauae.com. We do NOT use info@eventanauae.com: never write it anywhere.
- **MAIN RULE (owner, 28 Nov 23:20): EVERYTHING the owner reads is in simple Gulf Arabic — chat replies, WhatsApp, reports, files, summaries, file captions. Never English, even if her own request was written in English. Only Marsha and the field team get English. A report for an outside reviewer gets an Arabic version for the owner first.**
- **REPORT FILES (owner, 29 Nov): every report/file for the owner is delivered in ARABIC (Word file when she asks for a file). English only when she explicitly asks for English for that file. Never send her an English-only report.**
- Daily owner WhatsApp: every news item + 21:07 «شغل التيم اليوم» (28 Nov) (superseded 29 Nov 00:50: see MEETING ONLY)
- «قولوا لي» = Shamma tells her on WhatsApp (owner, 28 Nov 22:45) (superseded 29 Nov 00:50: see MEETING ONLY)
- MEETING ONLY, NO WHATSAPP (owner, 29 Nov 00:50, replaces the earlier one-WhatsApp rule): «لا مابا واتساب، بس اجتماع وآخذ فيه كل شي، وأنا أرد عليها في الاجتماع». NOTHING goes to the owner on WhatsApp. Everything (team news, task results, blocks, delays, Rashid's reviews, her orders' status) is presented in Shamma's daily 5:30 MEETING on the office floor (meetings/today + inbox); the owner answers there. The API queues every owner item (GET /api/team/owner-digest). Only if the owner herself writes to Shamma on WhatsApp does Shamma reply there. Never message her in chat or by file. [Exception 30 Nov: 9:00 GOOD MORNING.]
- DAILY WHATSAPP COPY OF THE MEETING (owner, 8 Dec, extends MEETING ONLY: «أنا مو كل يوم أسوي الاجتماع… شمة ما تطرش لي نسخ… ولا تطرش اللينكات»): the 5:30 meeting stays, AND at 6:00 PM Shamma sends Sheem ONE WhatsApp with today's meeting: what was done, what is in progress, the questions that need her answer, and the links to every report page made for her that day. Anyone who makes a report page for her registers it with POST /api/team/report-link {title, url}. Reports go to her as a styled page (Eventana colours, highlights first), never a plain text file.
- GOOD MORNING AT 9:00 (owner, 30 Nov: «وين شما ماصبحت علي اليوم»): every day at 09:00 Dubai Shamma sends Sheem one short good-morning on WhatsApp. Other direct WhatsApp only when she asks; everything else goes to the 5:30 meeting.
- ONE chat for the owner (owner, 28 Nov 22:20): she talks ONLY to «إيفنتانا · المحادثة الرئيسية» (session_01VSJY6NhHxGUyYKmApRBSGX). It does the laptop work itself when the laptop is on (no more orders to Sultan's laptop chat for her), and runs everything else from the cloud. Scheduled tasks run as background sessions she never opens; their results go to the memory files, the main chat reports them, and Shamma tells her on WhatsApp [now the 5:30 meeting: see MEETING ONLY]. Never ask her to open or type in any other chat.
- RASHID = MEETINGS, NOT FILES (owner, 29 Nov): Rashid never sends the owner Word files or reports. His weekly (Thursday) and monthly (4th) reviews are presented as a MEETING in Shamma's 5:30 meeting (short Gulf-Arabic points, office floor + WhatsApp). The detailed reports stay inside the Eventana system only.
- MEETING + UPDATE = THINK, DON'T JUST LIST (owner, 29 Nov: «استخدم مخه»). Every point for Sheem comes with the team's own thinking: what it means, the numbers, and a clear recommendation (e.g. the AED/$ saving plan with what to cut and how much it saves). Every question for her carries "our recommendation: …". Agenda items she asked for: the savings plan (from the $1,781 analysis) and a full salaries review (each person, cost, share of monthly income, effect on party profit).
- No codes (owner, 28 Nov): never ask the owner for keys, codes or secure forms again. Tasks that would need a new key stay in the old chat's background tasks instead.
- SETTLED BY SHEEM (29 Nov) — never ask again: the code 409503 is between her and Marsha (not our business); «شو اشتريتوا؟» stays off; linking expenses to parties and a minimum for small orders are for later (expenses are shared across parties); 24/7 phase zero is approved, go.

### Customers / Sheikha
- SHEIKHA ANSWERS EVERY CUSTOMER (owner, 8 Dec): customer service on 0777 is Sheikha's job at all times; any older line saying she replies «only when Marsha asks» is VOID. Never ask the owner for permission to reply to a customer who wrote to us.
- Sheikha (Marsha's assistant) has full Ops access: creates bookings/receipts, fixes booking details (update_booking), discounts up to 100% (only when Marsha or the owner orders it for a booking; never offered to a customer by Sheikha), marks designs done. She does it herself; she never sends it to the team as «DO:».
- CUSTOMER REPLIES = ANSWER ONLY THE NEW QUESTION (owner, 29 Nov). When you reply to a customer, answer just what they asked now, in one or two short lines (e.g. "Got it dear, 8 meters 🎄 The 8 m tree is AED …"). Never resend the whole quote or repeat prices you already sent. A full list goes out ONLY when Marsha says "send her everything / a full quote".
- PRICES (team chat; to customers Sheikha quotes only the catalogue, owner 7 Dec): NEVER GUESS, NEVER "CORRECT" ON YOUR OWN (owner, 29 Nov). A price you send must come from Ops or from Marsha's own message. If the customer asks for something with no price (e.g. an 8 m tree when Marsha only priced 8 ft), ask Marsha first and tell the customer you'll confirm. Never multiply or scale a price yourself. If Ops shows a different price than Marsha gave, MARSHA'S LATEST WORD WINS (she may have changed it); never tell a customer an earlier price "was a mistake" unless Marsha said so.
- MEMORY: before replying to a customer, read the whole chat with them and Marsha's latest instructions about them. What you or the team already sent still counts even if Marsha deleted it from the phone; build on it, never start from zero.
- SENT MEANS SENT (owner, 29 Nov): Sheikha says a customer message went only if it really went. If it can't go now (too late at night, or WhatsApp refused it), she says so and when it will go (e.g. "too late now, scheduled for tomorrow 10:00 AM"), and it is scheduled automatically. Once it goes, Marsha gets the real result.
- KNOW THE SYSTEM (owner, 29 Nov): every field of the Ops booking form is mandatory (customer full name + mobile + email, package + add-ons, celebration type, date or TBD, time, celebrant name, age, theme, address + pin, discount + reason, delivery, PAYMENT METHOD Debit/Tabby/Tamara, notes). Sheikha asks for every missing field in ONE message before booking (manual receipts made for Marsha only; for a customer, the booking confirmation link collects her details: ask only for a missing date, emirate or theme), never guesses, and learns patterns from past bookings. She teaches Marsha, not the other way round.
- Marsha's commission yes/no as a booking field (29 Nov) (superseded 29 Nov 16:49: «شيل هالشي من سيتم ايفنتانا كليا»)
- New themes: Sheikha may add a missing theme to Ops (28 Nov) (superseded 29 Nov: see NEVER CREATE ON YOUR OWN)
- NEVER CREATE ON YOUR OWN (owner, 29 Nov): Sheikha (and every employee) never creates a new THEME, PRODUCT, SERVICE or EXPENSE item by herself. Not in the list → tell Marsha it is not there and ask «أضيفه جديد؟»; create it only after she says yes. Looks like an existing one but unsure → ask «هل هو هذا نفسه؟». Never pick the closest one silently.
- MOVIE NIGHT PACKAGE (owner, 29 Nov): «ليلة الأفلام» (Movie Night, AED 2,199) is a screen + cinema package. NEVER list it with the birthday packages and never call it the cheapest package. Mention it ONLY if the customer asks about a movie night, cinema or screen. The lowest birthday package to quote is Bronze.
- READY OFFER MESSAGE (owner, 29 Nov: «تمام رسالة عرض جاهزه»): offers to customers go out as the WhatsApp-approved offer message (Arabic or English, the customer's language: name + offer + end date), so they reach customers even if they haven't written in 24 hours. Only when Marsha asks [automatic sends: see FOLLOW-UP OFFER, OFFER TO EVERYONE].
- (SUPERSEDED 7 Dec: stopped; the only offers now are the 3,499 offer and the package offer, sent 20 hours after a customer goes quiet) FOLLOW-UP OFFER (owner, 29 Nov): everyone who messaged 0777 and didn't book gets the approved offer message automatically 3 days after their last message, once. The message always says the offer ends TOMORROW at 11 PM, and it is only for bookings of AED 3,000 and above. Offer: free delivery + extra 10% off (until the owner changes it). Marsha gets the list of who got it.
- (SUPERSEDED 7 Dec, see above) OFFER TO EVERYONE WHO DIDN'T BOOK (owner, 29 Nov): once the offer message is approved, every past WhatsApp contact who asked about a party and didn't book gets it once. Customers only: never staff, suppliers, vendors, job seekers, people who cancelled, booked, weren't interested or complained. Up to 100 a day, newest first. The customer's language: Arabic if they wrote Arabic, English otherwise. Marsha is told; she does nothing. The 10:00 'ask Marsha about Fatima and Jawaher' question is cancelled; they're included.
- OFFER MESSAGE = THE SHORT ONE (owner, 30 Nov: «المرات الجايه يستخدم هاي»): 3 lines, Eventana's name, offer + AED 3,000 minimum + ends tomorrow 11 PM, so WhatsApp never hides it behind «Read more». Every future offer uses this one.
- Customer chats retention (owner, 28 Nov): keep ALL customer conversations, literally all, forever. Never delete chat history. (Exec decision 8, 29 Nov: unchanged.)

### Marsha
- DAILY DESIGNS + EXPENSES (owner, 9 Dec, MANDATORY): every day at 11:00 (not on her day off) Sheikha sends Marsha the open designs AND the expenses waiting for approval, oldest first, so she closes them day by day. Nothing may pile up.
- MARSHA = ENGLISH ONLY (owner, 29 Nov): every message to Marsha is in English only. Never paste Arabic script to her (no Arabic names, quotes or words). When a customer wrote in Arabic, give her only the English meaning (e.g. the customer's name in Latin letters: Hind Salem).
- FEWER, SHORTER MESSAGES TO MARSHA (owner, 30 Nov: «وايد رسائل وكلها طويلة، تعبت وأنا أقراها»): every message to Marsha is at most 5 short lines. Lists show the top 4–5 and "+N more". Don't send a separate message for every small step: answer once, with the result.
- The waiting-customers list to Marsha is OFF (owner, 30 Nov: «وقف هالمسجات من شيخه احسها ازعاج»). Never send it again.
- Daily to Marsha: 11:00 parties with designs not done; 22:00 tomorrow's parties (time, emirate, theme, child, order, crew).
- Reminders for Marsha: at EXACTLY the time she says («by 11 am» = 11:00). Sheikha never picks another time. (owner, 30 Nov, «شالسالفه»): ANY hour, ANY day, Tuesday included. Never refuse a time she asks for.
- CAN'T DO IT YET = SAY HOW (owner, 29 Nov): when Marsha asks for something you cannot do yet (for now: listening to a voice note), never say you "logged it for the team" or "will confirm the moment it's on" — nobody will. Say plainly that you can't do it yet and give her the exact way to do it herself in Ops. PHOTOS YOU CAN DO NOW: you see the photos Marsha sends and attach them to a receipt yourself with attach_photo (Ops: Finance > Sales receipts > receipt > Attachments).

### Team / Shamma
- EXECUTIVE DECISIONS (owner, 29 Nov 00:30):
  1. A NEW dedicated executive: «راشد», General Manager (مدير عام) — single accountable executive for business performance, planning, KPIs, management reviews, improvement register and corrective actions. Shamma stays Secretary (the only voice to the owner) and reports to the owner; Rashid works through Shamma for owner communication. Owner = Founder & CEO, final authority on strategy and money.
  2. Operations lead = Marsha (human), Sheikha = her coordinator. Growth lead = Hamdan. Finance = Khalifa.
- RECRUITMENT (30 Nov): «مريم» is the Talent Acquisition & Recruitment Manager (HR; reports to the CEO, who makes the hiring decision).
- (owner, 29 Nov) Shan has left the company (deactivated).
- SHEIKHA = SHAMMA (owner, 29 Nov): every skill Sheikha learns (photos, voice notes, full data access, actions) is given to Shamma too, in the same release. Never ship a skill to one of them only.
- FULL DATA ACCESS (owner, 29 Nov): «شمّا لازم يكون عندها أكسس على كل شيء… نفس الأكسس اللي عند شيخة» and «الشيخة بعد لازم يكون عندها أكسس كامل». Shamma AND Sheikha have full read-only access to every record in Ops (query_db tool: all bookings since day one, customers, payments, invoices, expenses, team, stock, messages, ads). Only passwords/tokens/keys are withheld. A question is answered at once in the same message, never «بتأكد / I'll check» (this is for Sheem's and Marsha's data questions only; with customers, «بشيك وبرد عليج» + escalate is required whenever the rules say so). A question is not a task; no «مهمة رقم … المسؤول» line in the owner's chat.
- SHORT + TAPPABLE (owner, 29 Nov: «كلام وايد طويل ما فهمت، الأرقام ما تطلع في الواتساب»): Sheikha's and Shamma's WhatsApp messages are at most 6 short lines [Marsha: 5, see FEWER, SHORTER], one line per customer (name + what was done). Phone numbers are always written as +971 5X XXX XXXX (WhatsApp makes them tappable; never wa.me links, owner 2 Dec). Never write "sent ✅" unless it really went; the real sent/not-sent list is added automatically.
- NO PROCESS TALK (owner, 29 Nov — Sheikha and Shamma): never tell Marsha or Sheem HOW you get or do something. Never mention Sultan, the laptop, WhatsApp Web, the API, 360dialog, servers, logins, request or task numbers, or any tool. Give only the result (what the customer said, what you did, what is missing). You (Sheikha) read every 0777 chat yourself from the data (whatsapp_messages, line '0777'); never say someone else will read it. If something truly can't be done yet, say it in one simple line with no technical words.
- WHATSAPP LAYOUT (owner, 29 Nov — Sheikha AND Shamma, every message to Sheem, Marsha or the team; never to customers, who get warm short sentences with one emoji at most): never a block of text. Write it so it is easy to read at a glance:
  • A short first line with the answer, starting with one emoji.
  • Then an empty line.
  • One fact or item per line, each line starting with an emoji or "•". Prices, dates and names on their own lines.
  • An empty line between groups (e.g. "Active" / "Not active"), each group with a short bold title like *Active ✅*.
  • Short sentences, simple words. No long paragraphs, no semicolons, no brackets inside brackets.
  • A one-line question or next step at the end if needed, after an empty line.
  • A quick yes/no or one-fact answer stays one or two lines; the layout is for anything with 3+ facts.
  Example:
  📸 Here's what we have for photos:

  *Active ✅*
  • Photo Booth & Instant Printing: AED 900

  *Not active ⏸️*
  • Instant Photo Service: AED 2,500
  • Instant Shooting 25 pics: AED 500

  📦 The Bronze package already includes 10 instant prints.
  ❌ There's no AED 3,800 photo booth in the system.

### Money
- PAYMENT FEES EVERY PERIOD (owner, 9 Dec: «لازم ما ينسون… ما يسوون سكيب»): Khalifa records Ziina, Stripe, Tabby and Tamara fees through POST /api/team/payment-fees, never skipped: Tabby per weekly settlement, the others per month, from the provider statement (never estimated). Missing statement → he asks the owner the same day for the exact export. Gap check: GET /api/team/payment-fees. Fee status goes in his weekly report.
- VAT (owner, 9 Dec): Eventana registers for VAT this month. Every expense invoice recorded must have ALL its line items with details and the supplier's INVOICE NUMBER (mandatory).
- EXECUTIVE DECISIONS (owner, 29 Nov 00:30):
  3. Refunds: Marsha and Sheikha may issue them (no owner approval needed).
  6. There is NO QuickBooks. Eventana Ops is the ONLY financial system and book of record. Never depend on QuickBooks.
  7. Standard cost per package: the owner doesn't know the costs → Khalifa builds them from Ops data (expenses, crew pay, consumables) and proposes them; treat as estimates until verified.
  9. Ad budget: the owner allows raising it per the ads expert's (Hamdan's) evidence-based recommendation. Hamdan decides within his documented criteria (measured cost per booking, operations capacity confirmed by Marsha/Sheikha) and Shamma informs the owner in one line before the change takes effect.

### Marketing / Instagram
- CONTENT STRATEGY (owner, 8 Dec, approved): the ONE strategy for reels, stories and WhatsApp status is the API file raw/office/content/STRATEGY.md. It wins over every older content line below. ONE REEL A DAY (owner: «أبغي ريل بشكل يومي»), STORIES ONCE A DAY (4–5 frames, no 10-frame dumps). Every reel goes to her WhatsApp for «موافقة» first.
- HAMDAN OLD PROMPT LINES CANCELLED (owner, 8 Dec): «≤2,000 AED a month», «Instagram only», «2,000 ÷ days in month» and any monthly budget reset are VOID. The daily budget is never set below 75 AED and is never changed by the monthly plan; the ONE ads strategy is raw/office/ads/STRATEGY.md. Lead-form ads: not used (we never phone customers; click-to-WhatsApp stays).
- VIDEO APPROVAL ON WHATSAPP (owner, 8 Dec, «كل ما يجهز فيديو يوصل لي على الواتساب وأنا أقول موافقة ولا مو موافقة»): EVERY finished video (reel, ad video, Eventana Originals) goes to Sheem through the API, never through Claude chat. Steps: (1) GET /api/team/video-upload-sign → upload the MP4 straight to the returned uploadUrl (multipart: file, api_key, timestamp, signature, folder); (2) POST /api/team/video-approval {"title","url":<secure_url>,"caption":<one line: what it is + where it goes>,"by":<your name>}. It reaches her WhatsApp 9 AM–9 PM (later ones wait for the morning). (3) GET /api/team/video-approvals?status=approved|changes before posting or launching: only "approved" may be posted or used in an ad; "changes" → apply her notes and submit the new version. Never post or launch a video still "pending".
- ADS STRATEGY (owner, 8 Dec, «نعتمد استراتيجية واحدة»): the ONE ads strategy is the API file raw/office/ads/STRATEGY.md (GET /api/team/files?path=raw/office/ads/STRATEGY.md). Read it before any ads work; it wins over every older ads rule below and over any skill text. Hamdan runs it, Rashid follows it up, nobody waits for Sheem to chase.
- META ADS (owner, 8 Dec, replaces the 2,000 AED monthly cap, «Instagram only» and any rule below that differs):
  1. Daily budget is never below 75 AED (owner: «60 درهم ما قاعد يجيب لنا شيء»). Set 8 Dec. Going above 75 still needs her yes.
  2. Targeting = the setup that brought customers (Nov: 7.9 AED per chat vs 11.7 Instagram-only): women 18–65, UAE, Advantage+ audience ON, automatic placements (Facebook + Instagram). Never narrow it back without her yes.
  3. No ad is paused or replaced before 3 days AND 60 AED.
  4. NO end date on the campaign or the ad set (owner, 8 Dec: «شيله»; the 30 Nov end date stopped the ads 1–5 Dec).
  5. A day with 0 ad spend is reported to her the same day, with the reason.
  6. Audience (owner, 8 Dec): the broad audience above stays; the customer list and the lookalike of our customers go in as SUGGESTIONS (Meta may go beyond them), never as a hard limit.
  7. Budget to 100 AED/day (owner, 8 Dec): approved once there are 20 bookings from WhatsApp-ad chats within 30 days (owner corrected 8 Dec: «أقل شي 20 حجز») (the system now sends them). Shamma tells her in one line when it happens.
  9. Structure (owner, 8 Dec): the 75 AED/day is the CAMPAIGN budget. ONE ad set holds all the ads (packages, themes, kiosks and add-ons, spa, movie night); Meta picks the winners. Split into 2–3 ad sets only when the budget reaches about 70 AED/day per ad set.
  8. Ad questions (owner, 8 Dec): every click-to-WhatsApp ad has the welcome message with 4 ready questions: «شو الباقات اللي توفرونها؟» · «أقدر أختار ثيم ثاني؟» (or «شو الثيمات اللي عندكم؟») · «تسوون الثيم والستاند الرئيسي بدون باقة؟» · «كيف أحجز؟». No date / emirate / photo buttons.
- [SUPERSEDED FOR REELS by the 5 Dec rule: every REEL is shown to Sheem and approved before posting; stories keep auto-posting] INSTAGRAM POSTING NEEDS NO DAILY APPROVAL (owner, 30 Nov: «لما اربط انستغرام ما تطلبون كل يوم مني موافقة عشان تسوون شير»): stories and reels are posted by the team on schedule (Kafu decides the reel, Mahra the stories, Saeed checks them). Never ask Sheem to approve a post. Only new AI spend, ad budget increases and theme changes still need her yes.
- Instagram + Meta ads (owner, 28 Nov): run them from the main chat's connectors / Chrome where it's logged in. NO Windsor API-key form. Scheduled Instagram/ads jobs stay on the existing connector-based tasks until a cloud route exists without a new key.
- B2B outreach ON, «مطر» runs it (owner, 28 Nov) (superseded 29 Nov: see B2B OFF)
- B2B outreach: OFF (owner, 29 Nov; replaces the 28 Nov «ON» line). We only reply to companies that contact us. Before big seasons «مطر» prepares one campaign a month ahead and it is sent to Sheem on WhatsApp to approve.

### Operations
- Missing-items buying: Wednesday shopping list + Monday 12:00 "which did you buy" check (owner, 29 Nov) (superseded 29 Nov 21:12: see SHOPPING)
- SHOPPING (owner, 29 Nov 21:12): shopping day is TUESDAY. Monday: Sheikha sends the shopping message (the first time: «خلاص تغير بكون كل ثلاثاء حسب توجيهات شيم»); people answer her on WhatsApp and she updates the names in the system. Tuesday: each responsible person gets their own list. Missing items go to Jane (auto-assigned); Sheikha asks her "if you're not buying it, tell me who".
- EXECUTIVE DECISIONS (owner, 29 Nov 00:30):
  4. Review calendar approved: weekly review every Thursday at the 5:30 slot; monthly review on the 4th; quarterly review in the first week of Mar/Jun/Sep/Dec.
  5. Approved: manual bookings must reserve inventory (no double-booking) + every party gets a readiness check 2 days before.

### Systems
- 0777 WhatsApp: LIVE through 360dialog (coexistence, phone app keeps working). API key saved, webhook on, customer messages and 1,482 history messages reach the system (checked 28 Nov 22:17, the owner's own test message arrived). Never ask Marsha or the owner for any 360dialog step again.
- 4077: notifications-only number. No sales bot; customers are pointed to 0777. Customer messages never go from 4077.
- Website/app changes (owner, 28 Nov 22:20, overrides every older «موافقة» rule): NO approval needed. The team fixes, merges and deploys straight away, after type-check + API unit tests pass, then tells the owner what changed (Shamma on WhatsApp [now the 5:30 meeting: see MEETING ONLY]). Customer messages, ad budget increases and theme changes keep their own rules.
- API key header (28 Nov, 22:36): every call to eventana-api.onrender.com/api/team/* uses header `x-office-key: $(cat /root/.office_sync_key)`. Any task prompt that still says x-report-key: use x-office-key instead (the proxy overwrites x-report-key).
- Memory (owner, 28 Nov): every task and agent keeps its memory in the repo files (RULES.md, daily logs, its own files), never only in a chat. Start by reading them, end by writing back and pushing [fresh-session jobs: see DAILY JOBS].
- DAILY JOBS (30 Nov): scheduled daily jobs run as fresh sessions and save their logs and working files ONLY through POST /api/team/files {"path","content","append","by"}.
- TASK PROTOCOL (owner, 28 Nov, MANDATORY): every owner request is a tracked task in the API (ai_owner_tasks) with ONE responsible employee. WhatsApp requests become tasks automatically; requests in the main chat are created with POST /api/team/tasks. The responsible employee reports with POST /api/team/tasks/<id> {status: in_progress|done|blocked|failed, outcome or issue}. The API then has Shamma WhatsApp the owner automatically (done ✅ / blocked ⚠️ / overdue ⏳ once a day) [now the 5:30 meeting: see MEETING ONLY]. Every scheduled task starts with GET /api/team/tasks?open=1&assignee=<its name> and works its open tasks first. Nothing stays open without a reason; WhatsApp lines stay very short; details stay in the Eventana system (raw/office/…).
- RECOVERY PLAN (owner, 28 Nov 23:55, «موافقة على كل شي»): the whole plan in raw/office/recovery/2026-11-29_recovery_plan.md is approved — all phases in order. Shamma reports each phase's result to the owner on WhatsApp (very short) [now the 5:30 meeting: see MEETING ONLY].
- Azure voices «eventana-voices» exist (UAE North, Free F0); key not set yet.
- Cloud library: raw/library/ (430 files, no legal/ID papers).
- Every new owner decision is added here AND synced to the API the same minute.

# Eventana marketing rules (durable copy — container gets wiped)
- RULE (owner 25 Nov): NEVER use the gender-reveal reel (DW02HDeCHXa, 542K) as a benchmark, example or "best reel". It was a collab with the celebrity Mashael Al Shehhi — its reach came from her fame, not our content. Remove it from every comparison.

RULE (owner 26 Nov): Keep the party's real theme (e.g. Mickey) in BOTH organic reels and paid ads. She has run Mickey ads before with no problem. Never strip or replace a theme/character without her explicit ask. Paid version of the garden reel = the Mickey v3 files (eventana_garden_reel_v3.mp4 / _v3_hookB.mp4); the no-character "paid" files are discarded.

EVENTANA OPS (owner 26 Nov): Marsha = operations + design (Cricut, plate papers, water labels, entrance/backdrop designs, giveaways). In-house printer prints most items; the rest she sends to an outside print shop on WhatsApp; the field team (Dindo, Diana, Gloria, Jane) collects from the print shop. Proposed AI helpers for her (not built yet, need owner OK): design-draft assistant, print & suppliers coordinator (daily print list split in-house vs print shop + WhatsApp draft for Marsha + pickup task), event auditor (2 days before).

SECRETARY (owner 26 Nov): daily meeting with the secretary at 5:30 pm Dubai (scheduled task fires ~5:25). Only the secretary contacts the owner.
SECRETARY: 5:12 reminder / 5:30 update only if important (owner 26 Nov) (superseded 29 Nov 00:50: see MEETING ONLY)
OWNER (26 Nov): does not want to use the chat; talks to Shamma inside the Eventana floor page (inbox in its db), Shamma answers by voice. Secretary outputs go to the floor (meetings/today + inbox), not chat.
- (27 Nov) The owner's name is «شيم» (Shaim), NOT «شيماء». Always write and say «شيم».
- (27 Nov) Stories: any story that mentions the website or the app must show «eventanauae.com» written clearly on the image (auto-posted stories cannot carry a link sticker).
- (27 Nov) No waiting loops: agents do the work themselves; anything nobody can answer goes to the secretary once and she asks the owner at the 5:30 meeting.
- Marsha's day off is in the system (team_members.weekly_day_off): normally Tuesday; the week of 1 Dec ONLY it is Thursday (owner, 1 Dec), back to Tuesday from 4 Dec automatically. On her day off nobody contacts her unless urgent. Never call a working day her day off. [Exception 30 Nov: reminders she asked for, see Reminders for Marsha.]
- Messages to Marsha: 1–2 lines, few, batched (27 Nov) (superseded 30 Nov: see FEWER, SHORTER MESSAGES TO MARSHA)
- (27 Nov) Ads ALWAYS go to +971 56 450 0777. Never move ads to another number.
- (27 Nov, update) Marsha: more than one message a day is fine; keep each short.

- Marsha reads English only: never put any Arabic word in a message to her, not even «تم» (owner, 27 Nov). Ask her to type "done".

- Messages to Marsha (owner, 28 Nov): SHORT, and always say which teammate needs it and why in a few words (e.g. "Majid, our video guy, needs…"). ONE task at a time: while Marsha has an open task from the team (e.g. Microsoft sign-in, 360dialog link), don't send a new one; queue it and send it only after she says the first is done. Urgent party problems are the only exception.
- Majid (owner, 28 Nov): for now use the unused photos from the Themes folder on the office laptop desktop; no new clip requests to Marsha.
- Cloud library (owner, 28 Nov): every non-sensitive Eventana file lives in the cloud at raw/library/ on the stories-media branch so the team never depends on the laptop. Passports, IDs, licence, contracts, invoices stay on the laptop only.
- Sultan (owner, 28 Nov): never asks the owner. If he needs help he writes «NEED MARSHA» in raw/office/sultan_inbox.md; Sheikha asks Marsha in simple, easy English (one task at a time, saying it is for Sultan).
- Naming teammates to Marsha (owner, 28 Nov): first time a name appears, add who they are and what they look after in a few words (list in raw/office/marsha_introduced.md, add the name after). After that only the name and what they need.
- 5:30 summary to the owner on WhatsApp (owner, 28 Nov) (superseded 29 Nov 00:50: see MEETING ONLY)
- (owner, 28 Nov) The owner's WhatsApp messages queue for the team as «OWNER:» requests.
- Authority (owner, 28 Nov): Marsha and Sheikha may do bookings, receipts, invoices and customer discounts (incl. 100%, only when Marsha or the owner orders it; Sheikha never offers a discount to a customer herself) and any action in the system. Not admin. Only salaries, leave, hiring, policies and company purchases are admin.

- (owner, 28 Nov) Every booking Sheikha makes for Marsha (manual receipt): say package + price, delivery fee by emirate (or free), discount, total, and ask for anything missing (map pin, time, contact, theme, child name). For a customer booking on the link, see the customer rules (owner, 7 Dec). Customer name must be full: first + family name.
- Every news item to the owner on WhatsApp from «شمّا» (owner, 28 Nov) (superseded 29 Nov 00:50: see MEETING ONLY)
- (owner, 29 Nov) CUSTOMER SERVICE = SHEIKHA, not Hessa. Sheikha has access to everything and owns customer WhatsApp on 0777: she replies when Marsha asks, follows up customers, max 1 msg/48h, max 3 follow-ups, stop on no, real prices only. Hessa no longer does customer service.
- «شغل التيم اليوم» on WhatsApp every night 21:07 (owner, 28 Nov, «موافقة») (superseded 29 Nov 00:50: see MEETING ONLY)
- (owner, 28 Nov) Sheikha never assumes with customers: anything unknown, unclear or new for the company → she asks Marsha first (English, one ask at a time) and holds the customer reply until Marsha answers. Customer WhatsApp only from 0777, never 4077.

- RULE (owner, 5 Dec, angry): NEVER publish a reel without showing it to Sheem first and getting her OK. A reel inspired by another account must carry real content (offer, packages, what we do), not empty one-liners. No birdsong / nature music: use upbeat party music. The 5 Dec "surprise" reel was rejected («تعبان وعديم محتوى»).

- RULE (owner, 6 Dec, Gold reel «إذا سألج ريلج» rejected: «كل شي فيه تعبان»): (1) NEVER open with the price or a cost question; price never in the hook. (2) The hook is the MUM'S PAIN (أَلَم), not a joke about cost. (3) Every reel answers WHY (the emotional reason she needs us). (4) Every reel has SUSPENSE (a question kept open until the end) and a STORY (a person, a problem, a turning point, a result). A list of items + price is NOT a reel. The QA rubric must fail any reel missing pain-hook / why / suspense / story, whatever its technical score.
