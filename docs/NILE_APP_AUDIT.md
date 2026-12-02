# Nile App — Technical Audit and Implementation Matrix

Date: 2 Dec 2026. Inputs: `Nile-App-Developer-Handoff-v0.5.0.zip` (prototype 0.5.0, docs 01–08, spec, tests), the Owner Report & How-To, and the live repository (`fb5592f`, production: app v24, Worker `9b995cef`, D1 migrations 001–009).

**Status:** audit complete. Owner decisions recorded 2 Dec 2026 (§4). P0 built and tested locally (235/235). Release 010 is waiting for approval; see delivery-api/ops/release-010.md. Nothing was changed in production.

## 1. What was checked

| Item | Result |
|---|---|
| Prototype tests (`tests/`, jsdom) | **15/15 groups (114 checks) pass; tour 21/21 steps**, data restored, 0 errors, reproduced on this machine |
| Prototype ops view (`?mode=ops&role=…`) | Reviewed: board, order page and Express trips; sidebar, kanban, KPIs |
| Repository: app config, `extensions/app-home`, Worker `index.js`/`engine.js`, migrations 001–009, `ops/` rollbacks | Reviewed (this codebase was built in the previous phases; see PROJECT_STATUS.md) |
| Existing local test harness (mock Shopify, 59 + 69 + 55 = 183 checks, local wrangler) | **Restored in P0** to `delivery-api/test/` (`npm test`). It now has a fourth suite, nile010, for 235 checks in all. |
| Stray 0-byte files `delivery-api/{node,npx,powershell,type,cloudflared}` | Created 4–17 Nov by mistyped shell commands, before this work. Removed in P0. |

## 2. Feature matrix

Classification: **Working** = in production and tested · **Incomplete** = in production, parts missing · **Prototype only** = exists only in the HTML prototype · **Missing** · **External unverified**.

| Feature | Existing production state | Prototype requirement | Class | Required action (phase) |
|---|---|---|---|---|
| Shopify order intake | Webhooks `orders/create|updated|cancelled` (HMAC, deduped) + 5-min poll; value segment, source, created time | Same + order items cache, payment state, `refunds/create`, `fulfillments/*` | Incomplete | Add items cache + payment read (P1); extra webhooks after protected-data check (P6) |
| Order confirmation | 9-point checklist, call→message→second call, not reached, data missing, callback; SLA 30 min first action / same day / 2 h escalation | 5 items + written exception approved by TL; SLA 1 working hour; breach ticket; follow-up moves to Retention and back | Incomplete | Keep 9 (make list configurable); add exception → approval; SLA per decision **C4** (P1) |
| Employee management | Team page: activate, suspend, role, branch, name; one role per employee | Same + 11 roles; distribution engine (spec only) | Incomplete | New roles additively (P0); distribution engine later (spec only) |
| Role permissions | 7 roles, ~20 permission keys, enforced in the Worker | 11 roles, ~20 new keys (`board.view`, `approvals.decide`, `refunds.record`, …), approver ≠ requester, refused actions logged | Incomplete | Migration 010: new keys + roles, mapping in **C9**; log refusals (P0) |
| Manager dashboard | My Work supervisor queues + Sales workload table; no board | KPIs, 6 stage columns, search, method + Retention filters, cancellations/returns, CS load | Missing | Build on Polaris grid (P1) |
| My Work | Role queues (confirmation, warehouse, branch, shipping, supervisor), SLA badges | KPIs late / due soon / queue / tickets; two lists by due time | Incomplete | Add KPIs, unify sort by due time, ticket list (P1, P2) |
| Order journey | `ops_stage` (13 values) + `order_stage_events`; 6-step journey bar; Shopify statuses separate | Stages new→confirm→stock→prep→(transfer→ready)|booked→out→done→inst→survey→closed with source per stage; order status open/closed/cancelled/returning | Incomplete | Extend stage map + source per stage + order status (P1); Odoo-driven stages stay manual until Odoo is verified |
| Delivery management | Routes, areas, days, slots, capacity triggers; GDL/Express booking; reschedule keeps history; route/area delete-or-deactivate | Express calendar: 6 days × 6 slots, technician capacity, closed days, holidays | Working (GDL); Incomplete (Express) | Reuse the existing calendar; add holidays + technician capacity (P4), decision **C7** |
| Appointments | Delivery › Capacity grid + bookings list | المواعيد: held / confirmed / fulfilled / failed / released with ids | Incomplete | Booking states + holds on existing `delivery_bookings` (P4) |
| Express | Calendar booking + Shipping Team confirms the Shipday driver; delivered/failed | 5-step booking (installation option, readiness, floors/elevator, slots, fees, hold timer, payment split), eligibility by brand, holds, trips with attempts, ETA, proof, installation proof, manual vehicles | Prototype only | P4, after decision **C7** (Shipday vs manual vehicles) |
| Tickets | None (planned Phase 4 of the SOP plan: 18 SOP types) | 15 categories, list + filters, ticket page (comments, attachments, next step, transfer, escalate, resolve, reopen), typed tickets close only by their action, delay tickets auto-close | Prototype only | P2; merge SOP Part 3 types with Nile categories (**C12**) |
| Cancellation and retention | Cancellation request → cancellation risk → supervisor records Retained / Cancel approved; booking released; Shopify order never cancelled | Case → Retention attempts (channel, offer, outcome) → TL approval (approver ≠ requester) → execution by stage (pre / in transit / after delivery) | Incomplete | P3, decision **C8** |
| Returns and refunds | None | Stop in transit / collect / receive / inspect; Finance-only refunds (partial, pending, succeeded, failed); app records only | Prototype only | P3; needs attachments (**C14**) |
| Settings | Sync modes, rates, branches, working hours, VIP/B2B tags, pickup notice | 7 groups (hours & holidays, SLAs, escalation & distribution, Express & prices, carrying & classes, approvals, templates), validation, change log | Incomplete | Holidays + change log (P1, needed by SLA); rest P5 |
| Knowledge base | None | Searchable articles, owner, version, effective date, draft/review/approved | Prototype only | P5 |
| Branch pickup | Stock check at Location, reserve + "ready for pickup", barcode scan, unpaid blocked unless supervisor override | Order-number match, unpaid always refused, 3 reminders, return to stock + cancel after 3–5 days | Working; conflicts | Keep; decisions **C5**, **C6** |
| Survey and close | None | Survey, then close only when delivered (+installed), Finance confirmed collection, 14 days passed, no open tickets | Prototype only | P3 (close rules) / P6 (survey sending) |
| Integrations | Shopify live (tags, note, pickup fulfillment; Delivered fulfillment in **preview**); Shipday: none, it imports from Shopify on its own; Odoo, Respond, GDL, Bosta, payments: none | Odoo push/pull, Respond templates, carrier status, payment split, email alerts | External unverified | P6, each behind a flag, off by default, after access is confirmed |

## 3. Design constraint (must be accepted before P1)

Shopify App Home renders **only Polaris web components**. Their colours, fonts and spacing come from Shopify Admin. The app **cannot**:
- set navy `#031C66` as its theme colour;
- load the Cairo font;
- draw its own side navigation (the Admin sidebar holds the app's menu);
- reproduce the prototype's custom dark cards and coloured chips pixel for pixel.

What the app **can** do:
- use the name Nile App, the taglines and the headline;
- show the wordmark as an image (`s-image`, from the extension's `assets/`);
- follow the prototype's information layout: KPI tiles, a stage-column board (`s-grid` of sections), cards with badges, tabs as button rows, tables that turn into stacked rows on phones, the same screens and states;
- keep the Arabic/English switch, with LTR isolation for numbers and phones.

Page direction follows the Shopify Admin language; this was already noted in the Owner Report.

## 4. Conflicts that need an owner decision

Until each one is decided, **live production behaviour stays** (the master prompt's rule).

| # | Conflict | Live production (kept for now) | Nile docs | Proposed default |
|---|---|---|---|---|
| C1 | Odoo | Out of scope (owner decision, Plan V3) | Odoo owns stock, packing, transfers | Odoo stays out until you re-scope it; warehouse stages are recorded manually in the app |
| C2 | Look and feel | Polaris | Navy, Cairo, custom sidebar | Polaris with Nile name, logo image and layouts (§3) |
| C3 | Confirmation checklist | 9 items | 5 items | Keep 9; make the list editable in Settings |
| C4 | Confirmation SLA | 30 min first action, same day, 2 h escalation (SOP Part 3) | 1 working hour; breach ticket; move to Retention and back | Make both editable; keep current values until you choose |
| C5 | Unpaid pickup | Supervisor override with a reason | Never | Keep the supervisor override |
| C6 | Unpaid pickup after 5 days | Nothing automatic | 3 reminders, return to stock, cancel | Reminders only; no automatic cancel |
| C7 | Express delivery | Shipday driver (Shipping Team confirms) | Express officer books vehicles by hand (InDrive, rental, company car); technician capacity; prepaid only; installation | Decide: keep Shipday for Express, or switch Express to manual vehicles |
| C8 | Cancellation approval | Supervisor decides after the Retention talk | Retention records attempts; team leader approves; approver ≠ requester; execution by stage | Adopt Nile flow (it extends the live one), with the supervisor role acting as team leader |
| C9 | Roles | admin, supervisor, sales, warehouse, branch_staff, delivery_manager ("Shipping Team"), driver | 11 roles | Map: TL = supervisor, CS = sales, WH = warehouse, BR = branch_staff, EXP = delivery_manager; add RR, BUY, FIN, SM, AS as new roles. No existing role deleted. |
| C10 | Delivered → Shopify fulfillment | Preview | Not covered | Keep Preview |
| C11 | Standard shipping (GDL/Bosta carriers) | Checkout has exactly 3 methods; Bosta removed | In scope | Do not re-enable Bosta at checkout; carrier status only when an API is verified |
| C12 | Ticket types | SOP Part 3: 18 types (planned) | 15 categories | One list: Nile categories + the SOP types not covered |
| C13 | Customer messages and email alerts | None sent | WhatsApp (Respond) + email | None until the account, templates and provider are verified and approved |
| C14 | Attachments (photos, proofs) | None | Cloudflare R2 bucket, 10 MB, 24 months | Needs a new R2 bucket (new resource, small cost): approve |
| C15 | Staging | None (local + production only) | Separate dev store, Worker and D1 | Create `alreyada-delivery-api-staging` + `alreyada-delivery-db-staging` (approve); you create the dev store |
| C16 | Public repository | Public (your choice) | Docs hold internal business rules | Keep the handoff package out of the public repo unless you say otherwise |

The handoff's own open decisions (08 §2, items 1–18) also apply. Their defaults are accepted unless they collide with a row above.

### Owner decisions (2 Dec 2026)

- **C1 Odoo:** manual for now. Warehouse stages are recorded in the app; the Odoo integration comes only after access is given and verified.
- **C7 Express:** the Nile manual model. The Express officer records vehicle, driver, ETA, proof and installation; Shipday stays for Local GDL.
- **C14 / C15:** approved to create the staging Worker and D1 now, and the R2 bucket when proofs and attachments need it.
- **All other rows:** proposed defaults accepted.

## 5. Implementation plan (adapted to the existing code)

Each phase:
- is built and tested locally (mock Shopify + API tests, the ported N01–N08 / A01–A07 scenarios, Polaris screenshots in Arabic/English at desktop and phone widths);
- ships through the same release steps: backup → dry run on a copy → migration → Worker → app, each with owner approval;
- adds migrations 010+ that are additive, each with a rollback in `delivery-api/ops/` and verification queries.

| Phase | Scope on top of the existing system | Days (±30%) |
|---|---|---|
| P0 | **Restore the test harness into the repo** (mock Shopify, 183 checks, local wrangler); staging (C15); migration 010: new roles and permission keys (C9), refused-action logging, idempotency keys, outbox table; delete stray files | 5–7 |
| P1 | Manager board, My Work KPIs, order page with the full journey + source per stage + order status; holidays and SLA engine in working hours; delay tickets (needs the ticket table, so its minimal version lands here); settings change log; confirmation exception → approval | 8–10 |
| P2 | Tickets: list, filters, ticket page, comments, attachments (C14), next step, transfer, escalate, resolve, reopen, typed tickets | 7–9 |
| P3 | Cancellation cases, Retention attempts, approvals (≠ requester), execution by stage, returns, Finance refunds, close conditions | 8–10 |
| P4 | Express (after C7): booking with holds and technician capacity on the existing calendar, attempts, trips screen, delivery code + proof, installation proof, rebooking | 10–12 |
| P5 | Remaining settings groups with validation, knowledge base, Arabic/English and phone polish, Nile branding within Polaris | 5–6 |
| P6 | Integrations behind flags, after access is verified: Respond, Odoo (if C1 changes), carriers, payments, email; reconciliation jobs | 10–15 |
| P7 | Pilot (one CS agent, team leader, Express officer, one week), then widen | 5 |

The total matches the handoff estimate: **58–74 working days** for one developer, excluding waiting time for approvals and third-party access.

## 6. Next step

Owner answers **C1–C16** (or accepts the proposed defaults). Then P0 starts. The first P0 task is restoring the regression suites into the repository, so every later change is tested against the current production behaviour.
