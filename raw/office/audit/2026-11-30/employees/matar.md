# Employee audit: «مطر» (Matar), B2B, corporate accounts and Tabby
Master audit 30 Nov 2026, group 3. See also `../finance_growth.md` ([FG]) and `../website_tech.md` ([WT]).

## A. Profile
- **Role today (owner, 29 Nov 19:11):** «نخليه موقف، ونرد على الشركات اللي تكلمنا هي، مثل ENBD. وقبل المواسم الكبيرة، مثل رمضان ورجعة المدارس، نطرش حملة وحدة توافقين عليها … كل مايجهز حمله يطرش لي واتساب». And at 19:17: «الحملات لازم تتجهز قبل الايفنت بشهر، ولازم … يعطيني ريكومنديشن». He also owns Tabby/Tamara (owner, 27 Nov).
- **Skill:** `eventana-b2b` (36 lines before this audit) still describes outreach.
- **Compared with a full-time B2B account manager:** keeps an account list of the companies that already buy (with next occasion, open invoices, contacts), a quote-to-contract kit, a campaign calendar planned a season ahead with measured open/reply rates, and owns the payment-partner relationship end to end. Matar has none of these in place.
- **Prompt:** `trig_01Ku6vHpxyCBnjzgTxfsBbyy` "مطر: الشركات وتابي الأسبوعي", Mondays 12:27 Dubai (first run today, 30 Nov), old chat. Already updated to "outreach OFF" (`updates/2026-11-29.md:49`).
- **Execution history:** `ai_runs`: 0. Owner tasks: none assigned to مطر. Logs: no «matar» block in `updates/2026-11-26…30.md` (grep), and no Tabby line at all. **No deliverable exists.**
- **Data he owns:** `corporate_leads` (751 rows: 715 contacted, 36 new, 0 replies recorded), `email_campaigns` (16 rows), the Tabby status.
- **Cost:** none recorded.

## B. Error register (real count: 13)
Coverage: skill, prompt, `ai_runs`, owner tasks, daily logs, `corporate_leads`, `email_campaigns`, `email_send_log`, `finance_invoices`/`finance_receipts` (corporate client), `/health`, `sultan_laptop_orders.md`, transcript (owner messages 27–29 Nov).

| # | Error | Evidence | Root cause | Impact | Sev | Fix | Owner | Status | Verify | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Skill still says "finds companies … drafts first-touch outreach" | `eventana-b2b/SKILL.md` description + "Missing" section vs owner 29 Nov 19:11 and team skill "B2B outreach is OFF" | skill not updated | risk of outreach against her decision | high | outreach-OFF section at the top of the upgrade | مطر | fix-in-PR #197 | skill text | done |
| 2 | `raw/RULES.md` CURRENT STATE still says "B2B outreach … ON" | RULES line "B2B outreach (owner, 28 Nov): ON" vs 29 Nov decision | RULES not cleaned | Sheikha/Shamma read RULES last ("wins") | high | Shamma removes/marks the old line (owner rule file; not edited by this audit) | شمّا | needs-approval | RULES text | — |
| 3 | 11 campaigns expired in `pending_approval` (never reached a decision) | `email_campaigns` ids 10, 13, 15, 17–24: status pending_approval, scheduled_for in the past (latest 29 Nov), sent_at null | no one owned the approval queue before PR #181 (29 Nov) | Pink October, Diwali, Flag Day, Children's Day, Men's Day, National Day, Commemoration Day and others missed | high | season calendar check every Monday (skill §2) | مطر | fix-in-PR #197 (method) | no expired drafts | — |
| 4 | Halloween corporate campaign stuck `scheduled` since 21 Oct | campaign 16: scheduled, sent_at null, recipients 0 | no sender check | silent failure | med | include stuck `scheduled` in the Monday check | مطر | fix-in-PR #197 | status list | — |
| 5 | Two corporate campaigns failed with 0 of 649 and 0 of 676 sent; no root cause recorded | campaigns 11, 12 `failed` | nobody investigated | a full send lost | med | Sultan reads the send error; Matar records it | مطر + سلطان | open | cause written | — |
| 6 | The one sent campaign shows 0 opens and 0 clicks out of 171 | campaign 14 sent 6 Oct; opened_count 0, clicked_count 0 | open/click tracking not wired, or deliverability | campaign value unknown | med | check Resend events for campaign 14 | سلطان | open | non-zero metrics or known cause | — |
| 7 | 715 companies contacted, 0 replies recorded | `corporate_leads` replied_at null for all | reply capture not working, or no replies; never analysed | B2B channel judged on nothing | med | reply-capture check (Sultan) before any future outreach | مطر | open | replied_at populated or confirmed 0 | — |
| 8 | Collection still added 36 companies up to 9 Nov | `corporate_leads` status new, max updated_at 9 Nov | CORP_COLLECT state never checked (skill says "check first") | wasted calls, contradicts OFF | low | Sultan confirms CORP_COLLECT is off | سلطان | open | env value | — |
| 9 | The real corporate client is not managed as an account | invoices 1649, 1653, 1655, 1656, 1657 + receipt 2137 = AED 32,455 since Aug; not in `corporate_leads`; 9,900 overdue since 3 Nov | the skill looks only at outreach leads | collections and repeat business at risk | high | inbound account section (skill §1) + FI-09 chase | مطر | fix-in-PR #197 (method); chase open | overdue = 0 | — |
| 10 | Tabby still sandbox, with no progress since the 27 Nov order | `/health` tabby sandbox; laptop order #4 open (`sultan_laptop_orders.md:31-34`); no Tabby line in any log | depends on the laptop; no owner of the hand-off | 6 Tabby bookings (36,934, Nov) taken offline; the website can't offer Tabby | high | one Marsha task via Sheikha (X1 in [WT] §4) | مطر | open | `/health` tabby live | — |
| 11 | Tabby merchant terms (fee %, settlement days) not documented | grep of `raw/` and the repo: no fee rate; [FG] §1.3 | not collected | BNPL fees unbooked, margin overstated | med | get terms with X1 | مطر | open | terms in `raw/library/07 Suppliers` | — |
| 12 | Proposal and contract templates still missing (documented as "Missing" since 26 Nov) | skill "Missing (build as drafts)" | never started | slower corporate quotes | med | build drafts (C-5, C-6) | مطر | open | 2 templates | — |
| 13 | No run record or log output at all since the role was created | `ai_runs` 0; no «matar» block 26–30 Nov | no scheduled run until 30 Nov; nothing done ad hoc | B2B invisible to Rashid | med | today's first weekly run + skill KPIs | مطر | open | run succeeded with evidence | — |

**Count: 13 genuine errors.** The role is narrow since the 29 Nov decision, so 25 do not exist.

## C. Development register (18 feasible; more would be generic for a role that is OFF for outreach)
| # | Current | Proposed | Justification | Value | Tools | Cost | Plan | Owner | Deadline | Success | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Leads table only | Corporate account list from invoices + receipts | key-account management | repeat corporate revenue | finance_invoices | 0 | skill §1 | مطر | 7 Dec | every invoiced company listed | in PR #197 |
| 2 | — | Next-occasion calendar per account (year-end, Ramadan iftar, National Day) | account planning | proactive quotes on inbound accounts | calendar | 0 | Dec | مطر | 15 Dec | dates per account | planned |
| 3 | No chase | Overdue corporate invoice line to Sheikha weekly | credit control | 9,900 collected | notify via Sheikha | 0 | weekly | مطر | 3 Dec | overdue 0 | planned |
| 4 | — | Inbound response SLA (1 business day) | B2B buyer expectation | conversion | 0777 + website | 0 | weekly check | مطر | now | 100% answered | planned |
| 5 | No proposal | Proposal template AR/EN (scope, inclusions, timeline) | standard sales kit | faster quotes | Canva/doc | 0 | draft | مطر | 15 Dec | template approved | planned |
| 6 | No contract | Contract template (deposit, cancellation per refund rules, liability) | risk control | fewer disputes | doc | 0 | draft for the owner | مطر | 15 Dec | owner approves | needs-approval |
| 7 | — | Corporate price tiers from the live catalogue (volume, weekday) | price consistency | margin protection | catalogue | 0 | with Khalifa | مطر | 31 Dec | owner approves | needs-approval |
| 8 | Expired drafts | Season calendar checked Monday (≥ 30 days ahead) | campaign planning | no missed occasions | email_campaigns | 0 | skill §2 | مطر | now | 0 expired | in PR #197 |
| 9 | — | Ramadan 2027 campaign brief by ≈ 8 Jan (starts ≈ 8 Feb) | owner: a month ahead | Ramadan demand | brief | 0 | Dec | مطر | 8 Jan | brief at the owner | planned |
| 10 | No metrics | Open/reply tracking fixed before the next send | measurement | know what works | Resend | 0 | with Sultan | مطر | 31 Dec | non-zero metrics | planned |
| 11 | — | One-line "recommendations we forgot" checklist per campaign (offer, deadline, WhatsApp link, landing page, Arabic + English) | owner 29 Nov 19:17 | better campaigns | checklist | 0 | skill | مطر | now | checklist in each brief | planned |
| 12 | Tabby sandbox | Tabby go-live plan (asked items → code → reply → keys) | payment options | online Tabby sales | Tabby | 0 | X1 | مطر+ذياب | 31 Dec | live | planned |
| 13 | — | Tabby store page inside the Tabby app | partner marketing | new demand | Tabby | 0 | after go-live | مطر | Jan | page live | planned |
| 14 | — | Tamara directory listing + widget | partner marketing | visibility | Tamara | 0 | X2 | مطر | Jan | listed | planned |
| 15 | Terms unknown | BNPL terms file (fee, settlement, refunds) | vendor management | correct margins | file | 0 | with X1 | مطر | 15 Dec | file exists | planned |
| 16 | — | Corporate case-study page from the bank client's events (with permission) | social proof in B2B | inbound enquiries | website | 0 | after permission | مطر+ذياب | Jan | page live | needs-approval |
| 17 | — | Monthly B2B line for Rashid (inbound, quoted, won, invoiced, collected) | pipeline review | visibility | DB | 0 | monthly | مطر | 4 Dec | in Rashid's review | planned |
| 18 | Leads unused | Data hygiene: mark the 715 contacted leads "outreach paused" (no further sends) | compliance with the owner rule | no accidental sends | DB (via Ops) | 0 | Sultan | مطر | 7 Dec | no sends to them | needs-approval |

## D. Work plan
| Cadence | Outcome | KPI (formula · source · baseline · target) |
|---|---|---|
| Weekly (Mon) | inbound enquiries answered; season calendar; Tabby step | inbound answered in 1 business day · 0777/website · unknown · 100%; expired drafts · email_campaigns · 11 · 0 |
| Monthly | B2B line for Rashid; account plans | B2B invoiced · finance_invoices · Nov 25,695 · Dec 30,000; corporate overdue · 9,900 · 0 |
| Quarterly | campaign review (sent, opens, replies, bookings) | campaign → booking · email + receipts · 0 · ≥ 1 per campaign |
| Annual | corporate occasions calendar for the year | campaigns ready ≥ 30 days ahead · 100% |

**Active projects:** Tabby go-live (X1), the festive campaign #25 (12 Dec) reaching the owner, the Ramadan brief, the overdue corporate invoice.

## E. Executed
1. **Skill upgraded** (`eventana-b2b`, PR #197): outreach OFF; inbound account management; season campaign calendar with the expired and stuck campaigns named; Tabby status and terms; KPIs. Older text is kept.
2. **Test on a real assignment:** the Monday check run read-only on 30 Nov.
   - Upcoming: festive draft #25 (12 Dec) pending approval. Ramadan ≈ 8 Feb has no draft, so a brief is due by ≈ 8 Jan.
   - Missed: 11 expired drafts; 1 stuck; 2 failed.
   - Account check: the bank client has 9,900 overdue (invoice 1655) and 11,195 due 1 Dec.
   - **Result:** 3 actions. Brief the Ramadan campaign; have Sheikha raise the overdue invoice with Marsha (one English line, number + amount); confirm #25 reached the owner.
3. Needs approval: B-2 (RULES line, by Shamma), C-6/C-7/C-16/C-18.
