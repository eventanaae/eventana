# Recruitment research for «عائشة» (Talent Acquisition & Recruitment Manager) — 30 Nov 2026

Prepared for the new recruitment skill (`.claude/skills/eventana-recruitment/SKILL.md`, branch `hr-skill` of `eventanaae/eventana`).
Method: web search on 30 Nov 2026 (search snippets; direct page fetches were blocked by the session network, so
every figure below is as reported by the cited page, not re-read on the page itself), plus Eventana's own
read-only DB. No number here is invented. Where sources disagree, the range is shown and the disagreement noted.
Currency: AED per month unless stated. USD converted at the fixed peg 1 USD = 3.6725 AED (own calculation).

> Salary data is sensitive. This file shows roles and ranges only. No names are placed next to any pay figure.

---

## 1. Eventana's own baseline (read-only DB, 30 Nov 2026)

| What | Figure | Source (SQL, 30 Nov) |
|---|---|---|
| Active salaried team (excl. CEO) | 5 roles: 2 Senior Balloon Artist, 2 Junior Balloon Artist (job title Junior Event Coordinator), 1 Operations Manager (job title Operations & Sales Coordinator). One inactive "Crew / Driver & Event Support". | `team_members` (role, job_title, active) |
| Salaries expense, Nov 2026 | 6 payments, total AED 17,900; single payments from AED 1,200 to AED 5,000 | `expenses` category `Salaries`, by month |
| Salaries expense, last 12 months | AED 12,400 – 20,900 a month; single payments AED 1,000 – 5,000 (ignoring a 0 and a 1-fils placeholder) | same |
| Part-timer pay recorded in `staff_payments` | Sep–Oct 2026: AED 200 – 1,800 per person per month (median 300–600) | `staff_payments` person_kind `part_timer` |
| Driver pay recorded in `staff_payments` | Sep–Nov 2026: AED 200 – 4,500 per person per month (median 350–625) | `staff_payments` person_kind `driver` |
| Party roles staffed (all time) | clown 117, leader 66, balloon_artist 65, driver 62, helper 17, face_painting 17, brides_corner 3, mascot 2 | `event_staff` role counts |
| Pool | 6 active part-timers; drivers: 3 van + 2 own-car active | `part_timers`, `drivers` |

Caveat (from `eventana-finance` SKILL, 30 Nov): the Salaries category was flagged as possibly incomplete for
Sep–Nov; the figures above are what is recorded, not a verified payroll. `staff_payments` only covers Sep–Nov 2026.

---

## 2. UAE market salary ranges per role

| Role | Market range (AED/month) | What the sources say | Eventana internal reference | Confidence |
|---|---|---|---|---|
| Balloon artist / decorator | **2,500 – 4,000** entry/mid; supervisor 8,000 – 15,000 | No published survey average. Job ads: Gogo Village decorator AED 3,000 → 4,000; Party Palette balloon artist AED 3,000 (6 days, irregular hours); kids-play-area decorator AED 2,500–3,000; Prolatexgifts (Sharjah) AED 2,500–3,000; Ribambelle decor supervisor AED 8,000–15,000. Proxy: Indeed cake decorator Dubai avg AED 3,365 (64 salaries). | Salaried payments AED 1,000–5,000 cover these roles | Medium (job ads, not survey) |
| Event operations manager | **~7,000 – 30,000** (very wide) | Indeed event manager Dubai avg AED 7,266 (Feb 2026); Glassdoor event manager Dubai AED 9K–30K, 25th–75th pct 8,579–29,517 (Oct 2026, 50 salaries); Indeed operations manager Dubai AED 3,478–17,541 (Nov 2026); recruiter-guide-based site AED 18,900–35,100 (Aug 2026). | Current Operations Manager role is inside the AED 1,000–5,000 single-payment band | Low–medium (sources disagree; title mismatch) |
| Customer service (Arabic/English) | General **3,000 – 4,000**; bilingual **4,000 – 7,500** | Indeed CSR Dubai avg AED 3,280 (Oct 2026, 1.8k salaries); entry 3,015, senior 4,225. Glassdoor CS Dubai AED 3K–6K. Bilingual ads: hospital Arabic call-centre AED 5,000–6,000; newjobs.ae bilingual CS officer AED 5,000–7,500, Arabic data entry + CS AED 4,000–6,000. | — | Medium |
| Driver (light vehicle) | **2,000 – 4,500** basic; entry 1,800 – 2,500 | Indeed Dubai light-vehicle avg AED 2,585 (May 2026, 5,800+ salaries); agency benchmarks 1,800–2,500 basic excl. accommodation; 2026 guide 2,000–3,200; company driver 3,500–4,200, delivery 4,500–5,000. Benefits often add AED 1,500–3,000. Glassdoor Dubai page internally inconsistent → excluded. | Drivers paid AED 200–4,500/month (part-time/per-job mix) | Medium |
| Barista | **1,900 – 4,400**, avg ~2,900 | Indeed Dubai avg AED 2,914, range 1,913–4,439; UAE avg 2,731 (5 Oct 2026, 1.8k salaries). %Arabica ad AED 2,900–3,000. | — | High (large sample) |
| Marketing / content creator | **3,000 – 8,000**, typical 4,000 – 7,000 | Indeed social media manager UAE avg AED 3,750 (Jul 2026, 562 salaries); Glassdoor social media executive Dubai AED 4K–10K, median ~8,458 (Oct 2026, 101 salaries); job ads content creator & social media exec AED 5,500–8,000; Arabic native social media & content exec AED 8,000. | — | Medium |
| Party host / entertainer | Full-time **4,000 – 5,000** (one ad); freelance per-event pay **not found** | Only one salary found: kids entertainer/animator, JLT, AED 4,000–5,000/month. Client prices (not performer pay): clown 45–60 min AED 750–1,500; single act AED 600–1,800/hour; host + games package AED 2,500–6,000. | Part-timers AED 200–1,800/month; clown is our most-staffed party role (117) | Low |

Recruitment rule from this: Aisha quotes a **range** per vacancy from this table, refreshes it per vacancy (data
older than 6 months is re-checked), and puts the candidate's expectation against it in the CEO pack. She never
proposes a figure; the CEO sets pay.

---

## 3. Job platforms (employer side)

| Platform | Employer price (as reported) | Audience / fit for Eventana | Source date |
|---|---|---|---|
| **Indeed UAE** | Free post available. Sponsored: no published UAE rate; one UAE guide estimates AED 20–100+/day; Indeed is moving to price-per-application (reported USD 15–50/application) — model unclear | Huge volume for blue-collar and hospitality roles (barista, driver, CS). Largest salary datasets. | 2026 guides |
| **LinkedIn** | 1 free open job at a time; promoted = daily budget, LinkedIn example USD 10/day (≈ AED 37) → ≤ USD 300/30 days; US CPC reports USD 1.50–4.50 | Best for operations manager and marketing; weak for drivers, baristas, entertainers | 2026 guides |
| **Bayt.com** | First 3 posts free (30 days). Classic USD 150 (≈ AED 551) / Premium USD 250 (≈ AED 918) per post, 60 days, + 5% VAT. CV search USD 990/month | Strong Arabic-speaking and GCC audience; good for bilingual CS, ops manager, marketing | Bayt pricing page via search; 3rd-party check Nov 2026 |
| **Naukrigulf** | Up to 5 free posts (2 months). Pro USD 48 / 1 post; Premium USD 80 / 1 post; packs to USD 308 | Large South-Asian and Filipino candidate base; drivers, decorators, helpers, CS | Naukrigulf page via search, Nov 2026 |
| **GulfTalent** | No free posting. Monthly plans reported USD 199 / 359 / 599 (Lite 1 post → Team 5 posts) — third-party figures only; another guide says ~AED 18,000/year | Professional/mid-senior; worth it only for ops manager | Third-party, Nov 2026 |
| **Dubizzle Jobs** | Ads from AED 269 + VAT (30 days); CV search AED 449 / 1,099 / 2,099; needs active trade licence. Older sources say AED 199–399 or "free" (not confirmed) | Very strong for local, already-in-UAE, quick-start roles: drivers, balloon decorators, baristas, helpers | Third-party, checked 12 Nov 2026 |
| **Recruitment agencies** | Contingency 10–20% (some 12–22%) of annual salary; flat AED 5,000–15,000 per hire for SMEs; + 5% VAT; employer pays (workers may not be charged, Art. 6(4) Decree-Law 33/2021) | Only for the ops manager or a hard-to-fill senior role | 2026 agency guides (vendor-written) |
| **Communities** | Free | Balloon-artist and event-decor groups, Filipino and Arab community groups, art/hospitality schools, staff referrals (`staff_referral_codes` exists for customers, not staff) | — |

---

## 4. Interview and assessment tools

| Tool | Price (as reported) | Main features | Arabic | Candidate experience | Fit for Eventana |
|---|---|---|---|---|---|
| **HireVue** | Quote only; listing sites show "from USD 35,000" (unclear if monthly or yearly); G2: aimed at 7,500+ employees | Video interviews, assessments, AI scoring, scheduling | Yes: Arabic among 34–40 interview languages (GetApp) | Polished but heavy | **Poor** — enterprise price; AI scoring features we must switch off anyway |
| **TestGorilla** | Free plan: USD 0, 10 credits/month, 5 essential tests; Core from USD 215/month and Plus from USD 520/month billed annually (Oct 2026; another source: Core USD 142/month — likely pre-rise). No monthly billing for new customers | Skills test library, AI résumé scoring, qualifying questions, one-way video questions | Arabic B1 and C1 language tests exist; no evidence of an Arabic interface (12 test languages, Arabic not listed for English C1 versions) | Short, browser-based | **Good, free plan first** — English/Arabic language tests for CS; skip personality tests |
| **Willo** | Lite USD 59 per live role per month (≤5 roles, 5 users, 150 candidates/role); Enterprise from USD 3,799/year (checked 7 Nov 2026 by a third party) | One-way video interviews, scorecards, branding | Yes: Arabic candidate interface (Willo knowledge base, page ~2024; G2 Nov 2026 lists Arabic). RTL and Arabic AI transcription not confirmed | Mobile-friendly, no account needed | **Best fit** — pay only while a role is open; Arabic UI |
| **Spark Hire** | Video product "Meet": USD 249/month annual or USD 299/month monthly (5 jobs, 5 users); Recruit ATS USD 335 / 499 per month, annual only | One-way + live video, ATS options, AI summaries | Arabic transcription supported; AI video review English only; candidate interface in Arabic not confirmed | Good | **Medium** — more than we need at our volume |

AI-use rule (owner brief): no facial, voice, emotion or personality AI scoring on any tool; AI summaries may help
a human read, never decide. Candidates are told in advance and consent before any recorded or AI-assisted interview.

---

## 5. Recommendation per role (channel + tool)

| Role | Channels, in order | Tool | Why |
|---|---|---|---|
| Balloon artist / decorator | Dubizzle (AED 269) → Instagram/Facebook balloon-artist communities → Naukrigulf free post | **Portfolio + paid practical trial** at our store; Willo one-way video only if > 15 applicants | Skill is visible; portfolio + practical beats any test |
| Event operations manager | LinkedIn (free post, then promoted ≤ CEO-approved budget) → Bayt Classic → agency only if no shortlist in 4 weeks | **Structured live interview + scenario case**; TestGorilla free plan for a short skills test | Senior judgement; agency fee 10–20% of annual salary is a last resort |
| Customer service (Arabic/English) | Bayt free posts → Indeed free → LinkedIn free | **TestGorilla free** (Arabic B1/C1 + English test) + Willo one-way video (Arabic UI) | Language quality is the core skill; Willo shows how they sound in Arabic |
| Driver (light vehicle) | Dubizzle → Naukrigulf free → staff referrals | No paid tool. Licence + route/logistics questions + supervised test drive | Licence and safety are checked in person |
| Barista | Indeed free → Dubizzle | No paid tool. Practical prep + hygiene check | Practical skill |
| Marketing / content creator | LinkedIn free → Bayt free → Instagram | **Paid practical assignment** (one reel brief) reviewed blind | Output speaks; matches how كفو/ميثا work |
| Party host / entertainer | Communities + Dubizzle → Naukrigulf free | **Short live audition** (5 min with a scenario) + Willo optional | Stage presence is seen live |

Default stack: free posts first (Bayt 3, Naukrigulf 5, Indeed, LinkedIn 1) → paid only with CEO approval.
Willo Lite only while a role is live (USD 59 ≈ AED 217 per role-month). TestGorilla Free. HireVue and Spark Hire: not now.

---

## 6. Compliance points found

- UAE Labour Law, Federal Decree-Law No. 33 of 2021: discrimination banned (race, colour, sex, religion, national or
  social origin, disability — secondary source; article number not confirmed); Art. 6(1) no employment without a
  MOHRE work permit; Art. 6(4) worker may not be charged recruitment costs; Art. 9 probation ≤ 6 months, once only,
  employer gives 14 days' written notice; after probation notice 30–90 days. Penalty for no permit: AED 100,000 –
  1,000,000 (Art. 60(1), via guide sites).
- MOHRE offer letter (Arabic + English) is signed before the work permit; the registered contract must match it
  (Ministerial Decree 46 of 2022, via guide sites).
- PDPL, Federal Decree-Law No. 45 of 2021: in force since 2 Jan 2022; most late-2026 sources say the Executive
  Regulations are still not issued (two low-reliability sources say otherwise). Duties in Articles 5–23 apply anyway.
  DIFC/ADGM have their own regimes.

## 7. What could not be verified

1. No official salary survey for balloon artists or kids' party entertainers; freelance per-event performer pay was not found.
2. GulfTalent and Dubizzle prices come from third-party pages, not their own pricing pages.
3. Indeed and LinkedIn publish no UAE/AED rates; Indeed's current billing model (per click vs per application) is unclear.
4. HireVue's price period (monthly vs yearly) is unclear; quote only.
5. TestGorilla: which plan includes the Arabic tests; whether any Arabic interface exists.
6. Willo: whether the Arabic interface is fully right-to-left and whether Arabic AI transcription works.
7. Spark Hire: whether the candidate interface is in Arabic.
8. PDPL Executive Regulations: issued or not (sources conflict); no recruitment-specific PDPL guidance found.
9. The exact article for the anti-discrimination rule in Decree-Law 33/2021.
10. Which emirate / free zone Eventana's licence is in (affects PDPL vs DIFC/ADGM and permit fees) — not in the repo files read.
11. Direct page fetches failed (session network blocks hiringjet.com, thehirehub.ai); figures are from search-result summaries.
12. Name clash: `raw/office/index_all_businesses.html:200` already has an «عائشة» as «مديرة الطلبات» for another project (مطبخي).

## Sources (searched 30 Nov 2026)
- Indeed UAE salaries: [barista Dubai](https://ae.indeed.com/career/barista/salaries/Dubai), [CSR Dubai](https://ae.indeed.com/career/customer-service-representative/salaries/Dubai), [event manager Dubai](https://ae.indeed.com/career/event-manager/salaries/Dubai), [operations manager Dubai](https://ae.indeed.com/career/operations-manager/salaries/Dubai), [cake decorator UAE](https://ae.indeed.com/career/cake-decorator/salaries), [social media manager UAE](https://ae.indeed.com/career/social-media-manager/salaries)
- Glassdoor: [event manager Dubai](https://www.glassdoor.com/Salaries/dubai-united-arab-emirates-event-manager-salary-SRCH_IL.0,26_IM954_KO27,40.htm), [customer service Dubai](https://www.glassdoor.com/Salaries/dubai-customer-service-salary-SRCH_IL.0,5_IM954_KO6,22.htm), [social media executive Dubai](https://www.glassdoor.com/Salaries/dubai-united-arab-emirates-social-media-executive-salary-SRCH_IL.0,26_IM954_KO27,49.htm), [artist jobs Dubai](https://www.glassdoor.com/Job/dubai-art-jobs-SRCH_IL.0,5_IM954_KO6,9.htm)
- Job ads: [Jooble balloon decorator Dubai](https://ae.jooble.org/jobs-balloon-decorator/Dubai), [CareerDP balloon jobs](https://ae.careerdp.com/?q=balloon+jobs), [Jooble content creator](https://ae.jooble.org/jdp/7495149464000676291), [newjobs.ae CS officer](https://newjobs.ae/en/Job/customer-service-officer-dubai-uae-364), [Indeed kids party host](https://ae.indeed.com/q-kids-party-host-l-dubai-jobs.html)
- Other salary: [wealthdashboarduae ops manager](https://wealthdashboarduae.com/operations-manager-salary-uae.html), [aegiskrew driver](https://aegiskrew.com/salary/light-vehicle-driver/uae/), [frontlinerecruitment driver](https://frontlinerecruitment.ai/en/salaries/uae/driver), [safedriverservice](https://safedriverservice.ae/dubai-driver-salary/), [coursetakers barista](https://www.coursetakers.ae/blog/how-to-become-a-barista-in-dubai-in-2026--skills--certificates--permits-and-pay), [bella-entertainment prices](https://www.bella-entertainment.com/party-entertainers/)
- Platforms: [Bayt pricing](https://www.bayt.com/en/employers/pricing/job-posting-plans/), [Naukrigulf pricing](https://www.naukrigulf.com/employer-job-posting#pricingPanel), [100hires UAE job sites](https://100hires.com/uae-job-sites.html), [TheHireHub UAE job sites](https://www.thehirehub.ai/blog/job-posting-sites-uae), [HiringJet cost to post](https://www.hiringjet.com/employers/blog/cost-to-post-a-job-and-hire-in-uae), [Pin LinkedIn pricing](https://www.pin.com/blog/linkedin-job-posting-pricing/), [ShiftNow Indeed cost](https://www.shiftnow.com/blog/how-much-does-indeed-cost), [BrandStory Dubizzle guide](https://www.brandstory.ae/blogs/how-to-post-a-job-on-dubizzle-employer-recruitment-guide/)
- Agencies: [Gulf Workforce fees](https://www.gulfworkforce.com/blogs/recruitment-agency-fees-uae), [Element MEA fees](https://www.elementmea.com/post/recruitment-agency-fees-in-dubai-the-2026-pricing-breakdown)
- Tools: [Compono TestGorilla pricing](https://www.compono.com/articles/testgorilla-pricing-buyers-guide-2026), [TestGorilla Arabic tests](https://www.testgorilla.com/language-tests/arabic/), [Willo pricing (interviewflowai)](https://interviewflowai.com/compare/willo), [Willo supported languages](https://support.willo.video/article/88-translate-interview), [G2 Willo](https://www.g2.com/products/willo-video-interviewing/reviews), [Spark Hire pricing](https://www.sparkhire.com/pricing/), [Truffle Spark Hire pricing](https://www.hiretruffle.com/blog/spark-hire-pricing), [Spark Hire transcription languages](https://support.sparkhire.com/hc/en-us/articles/19545134215451-Transcriptions-for-One-Way-Video-Interviews), [HireVue on Software Advice](https://www.softwareadvice.com/hr/hirevue-profile/), [GetApp HireVue](https://www.getapp.com/hr-employee-management-software/a/team-build/)
- Law: [DDA copy of Decree-Law 33/2021](https://dda.gov.ae/-/media/218BD60807934D8F888B472B2FDB78E7.pdf), [hyring UAE labour law](https://hyring.com/free-hr-toolkit/hr-glossary/uae-labour-law), [Emirates 24|7 illegal practices](https://www.emirates247.com/uae-guide/7-illegal-workplace-practices-in-the-uae-and-how-to-report-your-employer-to-mohre/5959), [emirae offer letter](https://emirae.pro/documents/offer-letter-uae/), [Trustable PDPL](https://trytrustable.com/uae-pdpl), [EdLaw PDPL](https://edlaw.eduverse.com/docs/jurisdiction/nat/ae/pdpl/README.md), [Business Dubai PDPL 2026](https://www.businessdubai.ae/blogs/uae-pdpl-data-protection)

## سطر للمالكة
- عائشة جاهزة تبدأ التوظيف. توصيتنا: نبدأ بالإعلانات المجانية، وأي مصروف إعلان أو أداة يحتاج موافقتج أول.
