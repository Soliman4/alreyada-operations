# Alreyada Operations — Order & Delivery Operations System Plan

Status: **architecture approved by the owner (2026-11-22). Decisions D1–D10 accepted as recommended.** Nothing is implemented, deployed or migrated yet.
Source: *GetDollars / Al Reyada Store — SOP Part 3: Order & Delivery Operations, v1.0* (19 sections), read together with *Odoo Ticket Team Structure v1.1* for team names and working hours.
Basis: the production system as of 2026-11-22 (Worker `0697b800`, D1 migrations 001–008, App Home on Polaris web components).

---

## 1. Current architecture audit

### 1.1 Components
| Layer | What exists today | State |
|---|---|---|
| Shopify App Home (`extensions/app-home`) | Preact + Polaris web components only. Five sidebar entries: My Work, Orders, Delivery, Team, Settings. Arabic-first with English, direction-isolated values. | Live. Responsive locally (1440/834/390 px), not yet screenshot-verified inside Admin. |
| Worker `alreyada-delivery-api` | `index.js`: auth (session token, token exchange), employees, orders list, Phase 2 contact, route/area admin. `engine.js`: fulfillment engine, shared calendar, sync jobs, My Work, settings. Cron every 5 minutes. | Live, version `0697b800`. |
| D1 `alreyada-delivery-db` | 29 tables (section 1.3). `d1_migrations` tracks 001–008. | Live |
| Shopify | System of record. Scopes: `write_orders`, `write_merchant_managed_fulfillment_orders`, `read_inventory`, `read_locations`, `write_products`, `write_discounts`, `write_cart_transforms`. | Approved |
| Shipday | Imports orders from Shopify itself and owns drivers. **The app never calls Shipday.** No API key, webhook or courier data exists in the app. | External |
| Bosta / VIP | Legacy, isolated, not selectable; code paths kept. 0 rows in production. | Frozen |
| Odoo, Mega, Respond.io | Not integrated. | — |

### 1.2 Existing workflows (all live)
- **Phase 2 customer contact:** outcomes `customer_confirmed`, `no_answer`, `callback`, `needs_modification`, `customer_cancelled`. Each is stored in `sales_contact_logs` with the employee, time, callback time and stage before/after. Callbacks and overdue callbacks have queues.
- **Ownership:** claim, assign and reassign (`order_assignments`), with names shown everywhere.
- **POS Branch Pickup:** branch choice, stock check at the Shopify Location, reserve with `fulfillmentOrderMove` plus "ready for pickup", barcode scan handover, unpaid block with supervisor override, branch fulfillment. Pickup sync is **live**.
- **Local GDL / Express:**
  1. The warehouse confirms stock *before* Sales can book.
  2. Shared calendar (routes, areas, days, slots, capacity triggers). One booking row per order; rescheduling moves that row and keeps `delivery_booking_events`.
  3. Express: Shipday driver assignment confirmation.
  4. Delivered / Failed (failed requires a reason).
  5. Delivered → Shopify `fulfillmentCreate` is **preview**.
- **Shopify sync:** managed tags (4 families) and the order note are **live**, with conflict detection and retries.
- **Routes/areas:** delete when unused, otherwise deactivate. Shopify Locations sync matched by GID.
- **Audit:** `activity_logs` for every important action, and an order timeline in the workspace.

### 1.3 D1 tables (production)
`activity_logs, app_settings, branch_settings, d1_migrations, delivery_areas, delivery_booking_events, delivery_bookings, delivery_call_logs, delivery_days, delivery_dispatches, delivery_route_areas, delivery_route_days, delivery_route_slots, delivery_routes, delivery_slots, employees, governorate_aliases, governorates, order_assignments, order_note_revisions, order_sync_jobs, permissions, role_permissions, roles, sales_contact_logs, sales_order_workflows, shipping_rate_mappings, shopify_tokens`

- `sales_order_workflows` is the one per-order operational row: stock, contact, stage, method and status, pickup, Shipday action and tracking.
- `delivery_call_logs` and `delivery_dispatches` (from migration 003) are unused. They will be **kept untouched, not repurposed**.

### 1.4 Roles and permissions (production)
| Role | Permissions |
|---|---|
| admin | all 19 |
| supervisor | employees.view, orders.view/reassign/sales_update/inventory_update, transfers.manage, pickup.manage, delivery.schedule.view, delivery.booking.manage, dispatch.manage, activity_logs.view |
| sales | orders.view/claim/sales_update, delivery.schedule.view, delivery.booking.manage |
| warehouse | orders.view/inventory_update, transfers.manage |
| branch_staff | orders.view/inventory_update, pickup.manage, transfers.manage |
| delivery_manager ("Shipping Team") | orders.view, delivery.schedule.view/manage, delivery.booking.manage, dispatch.manage |
| driver | driver.jobs.view/update (unused: drivers work in Shipday) |

- Model: **one role per employee** (`employees.role_id`), plus an optional branch.
- In production only `admin` and `sales` are assigned today (2 employees).

### 1.5 API surface (production)
- **Engine:** `/api/orders/detail|lookup|note`, `/api/orders/fulfillment/type|action|stock`, `/api/delivery/availability|calendar|bookings`, `/api/branches`, `/api/my-work`, `/api/settings`, `/api/settings/rates(/refresh)`, `/api/settings/branches(/refresh)`, `/api/sync/retry`.
- **index.js:** `/api/me`, `/api/auth/token-exchange`, `/api/orders`, `/api/orders/claim|assign|assignees`, `/api/orders/workflow(/contact)`, `/api/admin/employees|routes|areas|schedule`, `/api/governorates`.

### 1.6 Housekeeping before any new work
- Everything since commit `86cfdd2` is **uncommitted**: the Polaris UI, the 008 work and the ops scripts. Commit it before Phase 1.
- Owner actions still open:
  - check the UI inside Admin;
  - sync locations and enable branches;
  - map checkout rates;
  - place the test orders;
  - run the Shipday check.

---

## 2. SOP-to-system gap analysis

Legend: ✅ exists · 🟡 partial · ❌ missing · ⛔ out of scope / owner decision

### 2.1 Order flow (SOP §6)
| SOP stage | Today | Gap |
|---|---|---|
| 1 Order created | Orders listed from Shopify on demand; the warehouse queue queries Shopify. | ❌ No "new order" event and no creation-time SLA clock. Orders are only discovered when someone opens a list. |
| 2 Order confirmation | 🟡 Phase 2 outcomes and attempt history exist, but confirmation is recorded at *booking time*, after the warehouse. | ❌ Missing: a confirmation step before stock, a confirmation checklist (phone, address, products, qty, payment method, notes), the "Order data missing" outcome, "changed mind → Retention", the multi-step contact sequence (call → message → second call), and the 24 h "not reached". |
| 3 Stock & availability | 🟡 Warehouse available / unavailable plus notes. Branch stock reads Shopify. | ❌ Missing: supplier delay, ETA, alternative product, mismatch versus the system, and structured stock issues with owners. |
| 4 Warehouse preparation | ❌ | ❌ "Prepared / ready for dispatch" and "warehouse preparation issue" do not exist. |
| 5 Delivery scheduling | ✅ Shared calendar, capacity, reschedule with history, cancel booking. | 🟡 Missing: recipient/access notes, the "customer not responding (scheduling)" outcome, and a scheduling contact sequence. |
| 6 Out for delivery | ❌ (Express has "with driver") | ❌ Missing for GDL and Express: out-for-delivery, ETA/delay updates, courier support requests, and "customer not responding at door". |
| 7 Delivery result closure | 🟡 Delivered / Failed (reason required); Delivered → Shopify fulfillment (preview). | ❌ Missing: returned-to-warehouse, re-dispatch (a failed order is final today), a failure-reason catalogue, attempt history, system-update status (Shopify / Mega / tickets), and close reasons. |
| 8 Review & feedback | ❌ | ❌ Missing: review-request eligibility and log, and courier feedback. |

### 2.2 Other SOP sections
| SOP section | Today | Gap |
|---|---|---|
| §3 Internal desks | Roles exist only for sales, warehouse, branch, shipping and supervisor. | ❌ No desks for Order Confirmation, Pre-Shipping, Delivery Coordination, Courier Support or System Update Owner. |
| §7 18 ticket types | ❌ | ❌ No ticket entity, priorities, SLA, routing, escalation or close reasons. |
| §8 SLA matrix | ❌ (callback overdue only) | ❌ |
| §9 Contact sequences | 🟡 attempts counter | ❌ No sequence steps or next-contact reminders per scenario. |
| §10 Immediate transfers | ❌ | ❌ No transfers to Retention, Purchasing, Warehouse, Finance, After-Sales or Head of CX & Sales. |
| §11 Courier support | ❌ | ❌ No courier request log or response-time measurement. |
| §12 System update rules | 🟡 Shopify tags/note/fulfillment sync status per order | ❌ No Mega / ticket update status and no "updated before shift end" check. |
| §13 Review rules | ❌ | ❌ |
| §14 Arabic templates | ❌ | ❌ Copyable templates only; nothing sent automatically. |
| §15 Daily routine / start of shift | 🟡 My Work queues | ❌ No shift dashboard or pre-shift-end checklist. |
| §16 Shift handover | ❌ | ❌ |
| §17 Required fields | 🟡 order number, customer, method, date/window, owner | ❌ Missing: value segment, order source, current SOP stage, courier, failure reason catalogue, next action + deadline, escalation level, system update status, feedback, close reason. |
| §18 KPIs (13) | ❌ | ❌ No KPI store or definitions. |
| §19 Closing rule | 🟡 | ❌ Unclear endings are still possible: a failed order is a dead end, and a cancelled order has no Retention outcome. |

### 2.3 Conflicts between the SOP and the current approved model
1. **Order of steps (owner decision D1).**
   - SOP: confirm with the customer **first**, then check stock.
   - Plan V4 (live): the warehouse confirms stock **before** Sales see the calendar, and the customer contact is recorded at booking.
   - *Proposal:* run order confirmation and the stock check **in parallel**. Delivery scheduling unlocks only when **confirmed + stock available + warehouse prepared**. This keeps the V4 warehouse gate and adds the SOP confirmation gate.
2. **Cancellation (mandatory change).**
   - Today `customer_cancelled` stops the order immediately (Phase 2).
   - SOP: *"Do not cancel directly"*. Cancellation risk goes to Retention, and cancellation happens only after Retention's outcome.
   - *Proposal:* `customer_cancelled` becomes **Cancel risk → Retention ticket**. The order is "cancelled" only after the Retention outcome *Cancel approved*. The Shopify order is never cancelled by the app.
3. **Odoo.** The SOP assumes Odoo tickets; Odoo is out of scope. Tickets are built in the app, using the same fields as SOP §17.
4. **Failed delivery is final today.** The SOP requires re-dispatch, returns and recovery. A failed delivery becomes a *result* with a mandatory next action, not an end state.

---

## 3. Navigation and UI structure

Polaris web components only: `s-page`, `s-section`, `s-table`, `s-badge`, `s-banner`, `s-modal`, `s-query-container` grids, `s-choice-list`, `s-date-field`. Arabic-first, English toggle. Every list becomes stacked cards on phones (`s-table` list mode).

### 3.1 Admin sidebar (`s-app-nav`), from 5 entries to 7
| # | Entry | Purpose |
|---|---|---|
| 1 | **My Work** (مهامي) | Role-specific queues plus "Start of shift" for managers |
| 2 | **Orders** (الطلبات) | Search/filter all orders by SOP stage; open the order workspace |
| 3 | **Tickets** (التذاكر) | Team queues, SLA, escalations |
| 4 | **Delivery** (التوصيل) | Today board, calendar, bookings, re-dispatch, setup |
| 5 | **Shift** (الوردية) | Start-of-shift dashboard, handover create/accept, history |
| 6 | **Reports** (التقارير) | KPIs and SLA |
| 7 | **Team / Settings** | Team, roles, desks; settings (sync, SLA hours, templates, reasons) |

Team and Settings are merged into one entry with tabs so the sidebar stays short; they can stay separate if preferred.

### 3.2 Screens
- **My Work.** One queue per desk the employee belongs to, ordered by SLA risk. Each row shows the order/ticket, SOP stage badge, SLA countdown (on time / at risk / breached), next action and owner.
  - Confirmation desk: new orders, data missing, not reached, callbacks due.
  - Pre-shipping: stock issues, supplier ETA due, alternatives.
  - Warehouse: to prepare, preparation issues, returns to check.
  - Delivery coordination: ready to schedule, reschedules, not responding, re-dispatch.
  - Courier support: out for delivery today, open courier requests, delays.
  - System update owner: results without system updates.
  - Shift manager: everything breached or escalated, plus workload.
- **Orders list.** Filters: SOP stage, method, owner/desk, value segment, source, date, SLA state, cancel risk, open tickets. Search by number, phone or email.
- **Order workspace** (the existing layout, extended):
  1. Status strip with the 8-stage SOP stepper. Shopify payment and fulfillment are shown as separate badges: operational status stays separate from Shopify's.
  2. **Next action card**, driven by stage and role: confirm, stock, prepare, schedule, out for delivery, result, review.
  3. Confirmation checklist and contact sequence (call → message → second call), with a "copy Arabic template" action.
  4. Delivery attempts (attempt #, date/slot, courier, result, reason, ETA updates).
  5. Linked tickets (open/closed, SLA) with "Open ticket" and "Transfer to …" quick actions.
  6. System update checklist: Shopify (automatic from sync status), Mega (manual tick), tickets (automatic).
  7. Unified timeline: activity, contacts, bookings, attempts and tickets.
- **Tickets:** queue tabs by team; ticket detail with SLA clocks, next action and deadline, escalation level, internal notes, activity, resolution and close reason; create a ticket from an order (type picker pre-filled from SOP §7).
- **Delivery:** a **Today** board (scheduled, out for delivery, delivered, failed, not responding, by route); calendar and capacity (existing); bookings (existing); **Re-dispatch queue**; setup (existing).
- **Shift:** start-of-shift dashboard (SOP §15 counts with drill-down); handover form pre-filled from data in the 8 sections of SOP §16, with free-text notes, submit and accept; history.
- **Reports:** KPI tiles (today / 7 days / 30 days) with drill-down; SLA breaches by ticket type and team.

---

## 4. Database and API change plan

All migrations are **additive**: `CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ADD COLUMN` (nullable or with a default), and `INSERT OR IGNORE` for seed data. No table is rebuilt, no CHECK constraint is changed and nothing is deleted. Each migration:
1. is backed up first (export plus Time Travel bookmark);
2. is dry-run on a restored copy of production;
3. is applied with `d1 execute --file`;
4. is recorded in `d1_migrations` (the 008 procedure).

### 4.1 Per-order operational fields (extend `sales_order_workflows`, migration 009)
New nullable columns; there is no second per-order table.
- `ops_stage`: `created, confirmation, confirmed, preparing, ready, scheduled, out_for_delivery, delivered, failed, returned, cancel_risk, cancelled, closed`. This is the SOP §17 "Current Order Stage". It is computed by one engine function from the existing columns plus the new ones, and stored for queries.
  - The existing `stage` and `fulfillment_status` columns keep their meaning and CHECK constraints.
- Confirmation: `confirmation_status` (pending / confirmed / data_missing / not_reached / cancel_risk), `confirmed_by_employee_id`, `confirmed_at`, `confirmation_checklist_json`.
- Readiness: `readiness_status` (unknown / available / stock_issue / supplier_delay / alternative_needed), `prepared_by_employee_id`, `prepared_at`, `preparation_status` (pending / prepared / issue).
- Segments: `order_value_segment` (`lt25k`, `25k_50k`, `gt50k`, `vip`, `b2b`), `order_source` (website / pos / branch / whatsapp / hotline / sales).
- Next action: `next_action`, `next_action_due_at`, `next_action_owner_employee_id`, `escalation_level`.
- Delivery: `cancel_risk` (0/1), `out_for_delivery_at`, `courier_name`, `current_eta`.
- Closure: `close_reason`, `closed_at`, `mega_updated_at`, `mega_updated_by_employee_id`, `review_status` (not_eligible / pending / requested / skipped), `review_requested_at`, `feedback_state` (positive / neutral / negative).

### 4.2 New tables (migrations 009–012)
| Table | Purpose |
|---|---|
| `order_stage_events` | Every `ops_stage` transition (from, to, employee, at, reason). Source for confirmation time, on-time and cancellation-during-delivery KPIs. |
| `delivery_attempts` | One row per attempt: booking id, attempt #, date, slot, out-for-delivery time, courier name, result (delivered / failed / rescheduled / returned / refused), `failure_reason_code` (required when failed), notes, returned-to-warehouse time. Attempts are kept; capacity stays on the single booking row (existing triggers). |
| `ops_teams` | Teams/desks: order_confirmation, pre_shipping, warehouse, delivery_coordination, courier_support, shipping, system_update, shift_manager, retention, purchasing, finance, after_sales, head_cx. Seeded with `INSERT OR IGNORE`. |
| `employee_teams` | Many-to-many employee ↔ team, with a primary or backup flag. Routes queues without changing the one-role-per-employee model. |
| `ticket_types` | The 18 SOP types (seeded): owner team, default priority and high-value priority, first-action rule, target rule, escalation targets, allowed close reasons. Admin-editable. |
| `tickets` | Fields: type, order id/name, customer name/phone (snapshot), priority P0–P3, team, assignee, status (open / in_progress / waiting_internal / waiting_customer / escalated / resolved / closed), first-action deadline, first-action time, target time, breach flags, escalation level, next action and deadline, transfer source/target team, resolution, close reason, created by/at. Type-specific nullable fields: product/SKU, supplier, supplier ETA, alternative proposal, courier name, failure reason. |
| `ticket_events` | Ticket history: created, assigned, note, status change, transfer, escalation, first response, SLA breach, close. |
| `shift_handovers` | Shift window, author, receiver, the 8 SOP §16 sections as a JSON snapshot plus notes, submitted/accepted times. |
| `kpi_daily` (Phase 5) | Daily KPI snapshot per shop, written by the cron so reports stay cheap. |

`sales_contact_logs` gets new nullable columns:
- `channel` (call / whatsapp / message);
- `purpose` (confirmation / scheduling / delivery / follow_up);
- `sequence_step`;
- `next_contact_at`.

Its CHECK constraint on `outcome` stays. New outcomes such as `data_missing` and `not_reached` are stored as tickets or the new confirmation status, so the existing constraint is never touched.

### 4.3 API changes (Worker conventions: JSON, session token, permissions enforced server-side, shop scoping, activity logs)
| Area | Endpoint |
|---|---|
| Confirmation | `POST /api/orders/confirmation`: checklist, outcome, contact step, next contact |
| Stock coordination | `POST /api/orders/readiness`: available / issue / supplier delay / alternative; opens the matching ticket |
| Warehouse | `POST /api/orders/preparation`: prepared / issue |
| Delivery control | New `fulfillment/action` values: `out_for_delivery`, `eta_update`, `courier_request`, `not_responding`, `returned`, `redispatch` |
| Changed actions | `mark_failed` requires a `reason_code` from the catalogue and returns the required next action. `customer_cancelled` (contact) becomes a cancel-risk transfer when the order is past confirmation. |
| Tickets | `GET /api/tickets` (queue filters); `POST /api/tickets`; `GET /api/tickets/:id`; `POST /api/tickets/:id/action` (assign / note / status / transfer / escalate / resolve / close) |
| Shift | `GET /api/shift/dashboard`, `POST /api/shift/handover`, `POST /api/shift/handover/:id/accept`, `GET /api/shift/handovers` |
| Reports | `GET /api/reports/kpis?from&to`, `GET /api/reports/sla` |
| Webhooks | `POST /webhooks/shopify` (HMAC-verified): `orders/create`, `orders/updated`, `orders/cancelled` (decision D5) |
| Cron (existing `*/5`) | SLA evaluation: flags first-action and target breaches and escalates per the matrix (in-app only). It also polls for new orders if webhooks are not chosen. |

### 4.4 Shopify integration requirements
- **Reads only, by default:** orders, fulfillment orders, inventory, locations. Existing scopes are enough.
- **No new tag families.** The SOP stage is kept in the app. Adding tags would need separate approval.
- **Webhooks (D5):** a new `[webhooks]` section in `shopify.app.toml`, deployed with the app. No new scopes.
- **Address / phone corrections (D6):** optional `orderUpdate(shippingAddress)` behind a preview/live switch (`write_orders`, already granted). Shipday re-import behaviour must be checked first.
- **Cancellation:** the app never cancels or refunds Shopify orders. After Retention approves, staff cancel in Shopify Admin, and the app records it.
- **Fulfillment:** unchanged (Delivered → `fulfillmentCreate`, preview until verified). Out-for-delivery fulfillment events (D7) only after the Shipday check.
- **Notifications:** `notifyCustomer` stays false. The app sends no SMS, WhatsApp or email. Templates are copy-only.

---

## 5. Role and permission matrix

Principle: **reuse the one-role model**.
- A role is a permission bundle, and new roles are added as rows. Existing role codes are kept and only relabelled.
- **Teams/desks** (`employee_teams`) decide which queues someone works.
- A person can belong to several desks; this is the SOP's "one operating team" model.

### 5.1 New permission codes (seeded with `INSERT OR IGNORE`)
`orders.confirm`, `stock.coordinate`, `warehouse.prepare`, `delivery.control`, `systems.update`, `tickets.view`, `tickets.work`, `tickets.manage`, `shift.manage`, `reports.view`, `ops.settings` (SLA hours, reasons, templates).

Reused codes: `orders.view/claim/reassign/sales_update/inventory_update`, `pickup.manage`, `delivery.schedule.view/manage`, `delivery.booking.manage`, `dispatch.manage`, `employees.*`, `integrations.manage`, `activity_logs.view`.

### 5.2 Matrix (✓ = allowed; ◐ = own team or own orders only)
| Capability | Admin | Supervisor / Shift Mgr | Order Confirmation (`sales`) | Pre-Shipping (new `pre_shipping`) | Warehouse | Delivery Coordination (new `delivery_coordinator`) | Shipping Team (`delivery_manager`) | Courier Support (new `courier_support`) | System Update Owner (new `system_update`) | Ops Agent (new, all desks) | Dept. Agent (new: Retention / Purchasing / Finance / After-Sales) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| View orders | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ◐ ticketed orders |
| Claim / own orders | ✓ | ✓ | ✓ | | | ✓ | | | | ✓ | |
| Reassign | ✓ | ✓ | | | | | | | | | |
| Confirm order / contact | ✓ | ✓ | ✓ | | | ✓ | | ✓ (at door) | | ✓ | |
| Stock coordination | ✓ | ✓ | | ✓ | ◐ | | | | | ✓ | ◐ Purchasing |
| Warehouse prepare / returns | ✓ | ✓ | | | ✓ | | | | | | |
| Book / reschedule | ✓ | ✓ | ✓ | | | ✓ | ✓ | ✓ | | ✓ | |
| Out for delivery / ETA / courier request | ✓ | ✓ | | | | ✓ | ✓ | ✓ | | ✓ | |
| Delivered / Failed / Returned / Re-dispatch | ✓ | ✓ | | | ◐ returned | ✓ | ✓ | ✓ | | ✓ | |
| System update status (Mega) | ✓ | ✓ | | | | | | | ✓ | ✓ | |
| Tickets: work own team | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Tickets: assign / escalate / close any | ✓ | ✓ | | | | | ◐ shipping | | | | |
| Retention outcome (approve cancel) | ✓ | ✓ | | | | | | | | | ◐ Retention |
| Shift dashboard / handover | ✓ | ✓ | view | view | view | view | ✓ | view | ✓ | view | |
| Reports / KPIs | ✓ | ✓ | | | | | ◐ delivery | | | | |
| Routes / areas setup | ✓ | | | | | | ✓ | | | | |
| Settings / integrations | ✓ | | | | | | | | | | |
| Team / roles | ✓ | view | | | | | | | | | |

The supervisor role gets `delivery.schedule.manage` only if you want supervisors to delete or deactivate routes (an existing open point).

---

## 6. Phased implementation roadmap

Each phase:
- is delivered as one reviewed change;
- includes local tests (the existing 59 + 69 regression checks plus that phase's new checks) and Polaris screenshots;
- goes through the same safety review → approval → backup → migrate → deploy procedure as migration 008.

### Phase 0 — Audit and decisions (this document)
**Exit:** owner decisions D1–D10 (section 7) answered, and the outstanding work committed.

### Phase 1 — Order management and order confirmation  *(implemented locally 2026-11-22, awaiting rollout approval; see PROJECT_STATUS §14)*
- **Reuse:** `sales_order_workflows`, `sales_contact_logs`, claim/assign, My Work, the order workspace, the activity timeline.
- **UI:**
  - confirmation queue and next-action card (checklist, outcome, contact sequence step, next contact time, copy Arabic template);
  - Orders filters by SOP stage, value segment, source and SLA;
  - SOP stage stepper.
- **Backend:**
  - `ops_stage` engine function and `order_stage_events`;
  - `POST /api/orders/confirmation`;
  - new-order discovery (webhook or poll);
  - value segment from the Shopify total, plus VIP/B2B from customer tags (D10);
  - cancel-risk flag. Until Phase 4 brings tickets, the Retention handoff is recorded as a cancel-risk state with a Supervisor queue.
- **DB:** migration 009 (`sales_order_workflows` columns, `order_stage_events`, `sales_contact_logs` columns), plus new permissions and roles seeded.
- **Shopify:** read only. Webhooks if D5 is approved (app deploy). Optional address write-back (D6) stays off.
- **Acceptance:** see 8.1.

### Phase 2 — Stock coordination and warehouse preparation
- **Reuse:** warehouse stock gate, branch stock reads, `isOperational` branches.
- **UI:** pre-shipping queue (stock issue, supplier ETA, alternative); warehouse "to prepare" list and preparation issue; readiness badge.
- **Backend:** `POST /api/orders/readiness`, `POST /api/orders/preparation`. The scheduling gate becomes confirmed + available + prepared (D1).
- **DB:** migration 010 (readiness/preparation columns if not already in 009).
- **Shopify:** inventory reads only.

### Phase 3 — Delivery coordination and courier support
- **Reuse:** shared calendar, booking/reschedule/cancel (capacity triggers), Express Shipday confirmation, Delivered → fulfillment (preview).
- **UI:** Delivery › Today board; out-for-delivery control; ETA/delay updates; courier request log; not-responding flow; failed result with a reason catalogue; returned; re-dispatch queue; delivery attempts panel; courier name field.
- **Backend:** new delivery-control actions; `delivery_attempts`. Failed becomes a result with a required next action (re-dispatch / Retention / return). Re-dispatch moves the same booking row (history in `delivery_booking_events` and `delivery_attempts`).
- **DB:** migration 011 (`delivery_attempts`, delivery columns).
- **Shipday:** discovery only. Courier names are entered manually. A Shipday API/webhook integration is a separate, approved change, after the owner provides access and the capabilities are verified.

### Phase 4 — Tickets, SLA, escalations and shift handover
- **Reuse:** activity logs, cron, My Work queues, permission model.
- **UI:** Tickets section (queues, detail, create, transfer, escalate, close); SLA badges everywhere; Shift section (start-of-shift dashboard, handover create/accept, history); team/desk membership in Team.
- **Backend:**
  - tickets API;
  - SLA engine on the existing cron, using working hours (D9);
  - routing rules from SOP §7 and §10;
  - stage-driven ticket types 1, 3, 8 and 17 opened and closed automatically (D2);
  - cancel-risk becomes a Retention ticket (P0/P1) with approval;
  - shift handover API.
- **DB:** migration 012 (`ops_teams`, `employee_teams`, `ticket_types` seed, `tickets`, `ticket_events`, `shift_handovers`).

### Phase 5 — Reporting, KPIs and automation
- **UI:** Reports (13 KPIs plus SLA), drill-downs, CSV export (download).
- **Backend:** KPI queries and the `kpi_daily` cron snapshot; review-eligibility rules (SOP §13); system-update accuracy check before shift end (in-app reminder).
- **DB:** migration 013 (`kpi_daily`).
- **KPI definitions:**

| KPI | Definition | Source |
|---|---|---|
| Order confirmation rate | Orders confirmed ÷ orders that entered confirmation | `order_stage_events` |
| Average confirmation time | Mean (first confirmation-related contact − Shopify `createdAt`), working hours | `sales_contact_logs`, order |
| Delivery appointment confirmation rate | Ready orders with a confirmed booking ÷ ready orders | stage events, bookings |
| On-time delivery rate | Delivered within the booked date/slot ÷ delivered | `delivery_attempts` |
| Failed delivery rate | Failed attempts ÷ attempts | `delivery_attempts` |
| Re-dispatch success rate | Re-dispatched orders later delivered ÷ re-dispatched | `delivery_attempts` |
| Cancellation during delivery rate | Cancelled after reaching scheduled/out_for_delivery ÷ scheduled | stage events |
| Courier complaint rate | Delivered orders with negative courier feedback or a type-16 complaint ÷ delivered | tickets, feedback |
| Courier support response time | Median first action on type-11 tickets | `ticket_events` |
| Shopify/Mega update accuracy | Closed results with Shopify synced and Mega ticked before shift end ÷ closed results | sync jobs, `mega_updated_at`, shift |
| SLA breach count | Tickets/orders that breached first-action or target | `tickets` |
| Review request sent rate | Reviews requested ÷ review-eligible deliveries | `review_status` |
| Positive delivery feedback rate | Positive ÷ feedback captured | `feedback_state` |

---

## 7. Risks, dependencies and migration strategy

### 7.1 Owner decisions (all accepted as recommended, 2026-11-22)
| # | Decision | Recommendation |
|---|---|---|
| D1 | Confirmation vs warehouse order | Run in parallel; scheduling requires both, plus preparation |
| D2 | Tickets for routine stages (types 1, 3, 8, 17) | Opened and closed automatically by the system, so the SLA and KPIs are uniform |
| D3 | Do Retention / Purchasing / Finance / After-Sales use the app? | Yes, with a limited `department_agent` role. Otherwise tickets wait on the Supervisor. |
| D4 | One role per employee + desks, or multiple roles | One role + desks (no change to auth) |
| D5 | New-order discovery | Shopify webhooks (app deploy, no new scopes), with cron polling as the safety net |
| D6 | Write corrected address/phone back to Shopify | Off at first; app notes only, then preview/live after the Shipday check |
| D7 | Shopify status at out-for-delivery | Keep fulfillment at Delivered until the Shipday check |
| D8 | Shipday / Mega integration | Discovery tasks only; no build without verified API access |
| D9 | SLA clock | Working hours 10:00–22:00 Cairo, with Friday per channel. "Same day" means 22:00. After hours, the clock starts at the next opening. |
| D10 | Value segments | EGP thresholds 25k / 50k from SOP §17. VIP/B2B from Shopify customer tags, to be named by you. |

### 7.2 Risks
| Risk | Mitigation |
|---|---|
| Changing the cancel behaviour affects live Phase 2 users | Feature flag; Retention handoff tested end-to-end before live |
| Two stage concepts (`stage` vs `ops_stage`) drift apart | One engine function writes `ops_stage`; tests assert the mapping for every path |
| SLA cron load on D1 / Shopify | SLA uses D1 only, with indexed due-time columns; Shopify is not called by SLA |
| No push notifications in App Home | In-app queues, SLA badges and the shift dashboard; Shopify toasts only while the app is open |
| Webhook delivery gaps | HMAC verification, idempotency by order id, and cron poll reconciliation |
| Shipday behaviour unknown (imports, fulfilled orders, courier data) | Shipday check before D6/D7; courier name entered manually |
| Mega has no known API | Manual "Mega updated" tick with person and time; no invented integration |
| Polaris App Home limits (no custom CSS, limited components) | Design uses the verified component set only; screenshots of every screen at 3 widths and in Admin |
| D1 size / query growth (tickets, events) | Indexed by shop, status, due time; KPI daily snapshots |
| Bosta/VIP legacy | Untouched code paths; regression tests keep covering them |

### 7.3 Migration strategy (every phase)
1. Additive SQL only, in `delivery-api/migrations/0NN_*.sql`; seeds use `INSERT OR IGNORE`.
2. Full export backup (copied outside the project) plus a Time Travel bookmark.
3. Dry run on a restored copy of production, with row counts checked before and after.
4. Rollback compatibility: the previous Worker must pass the regression suite on the migrated database, and a tested rollback script goes in `delivery-api/ops/`.
5. Production: `d1 execute --file`, verify, record in `d1_migrations`, `migrations list` must show nothing pending, then deploy the Worker, then deploy the app.
6. New integrations start in preview and are switched to live only by the owner.

---

## 8. Acceptance criteria

### 8.1 Phase 1
- A new Shopify order appears in the confirmation queue within 5 minutes (webhook, or poll as fallback) with its SLA clock started at Shopify `createdAt`.
- Confirmation requires the checklist. Each outcome is stored with the employee, time, channel and sequence step:
  - **confirmed;**
  - **data missing:** records which field is missing;
  - **not reached:** records the sequence step and the next contact time;
  - **changed mind:** becomes cancel risk; the order is *not* cancelled.
- After the 3-step sequence with no answer within 24 h, the order is flagged "not reached" and shown to the Supervisor; high-value orders are flagged as Retention risk.
- The SOP stage stepper and `order_stage_events` reflect every transition. Shopify financial/fulfillment status is shown separately and never changed.
- Regression: all previous checks pass. POS, GDL and Express flows are unchanged except for the approved D1 gate.

### 8.2 Phase 2
- Stock issue, supplier delay (ETA required), alternative (proposal required) and preparation issue are each recorded with an owner and a next action.
- Scheduling is refused (server-side) until confirmed + available + prepared.
- Branch and Location rules unchanged; no inventory writes beyond the existing POS reservation.

### 8.3 Phase 3
- Out for delivery, ETA updates, courier requests (response time stored), not responding and returned are all recorded.
- **Failed requires a reason code**, and every failure ends with a next action. Re-dispatch reuses the booking row: old capacity is released, history is kept, and attempts are numbered.
- Delivered still fulfills Shopify only in live mode, with no duplicate fulfillment (existing tests). POS handover is unchanged.
- No Shipday calls; no customer messages sent.

### 8.4 Phase 4
- All 18 ticket types exist with the SOP owner team, priority (high-value raises it), first-action and target deadlines, escalation path and close conditions.
- Breaches are detected by the cron within 5 minutes and recorded as events; escalation level rises per the SOP §8 table.
- A cancellation request during delivery opens a Retention ticket (P0/P1). The order is cancelled in the app only after the Retention outcome, and never in Shopify by the app.
- Immediate transfers to the six teams work and are logged.
- Shift handover contains all 8 SOP §16 sections, pre-filled from live data; it is accepted by the next manager, and both are logged.

### 8.5 Phase 5
- All 13 KPIs are computed for any date range, with drill-down to the underlying orders and tickets; a reproducibility test checks fixed seed data against known values.
- Review requests are offered only for eligible deliveries (no open complaint, issue or cancel risk) and are logged. Nothing is sent automatically.
- System-update accuracy and the SLA breach count match the ticket and order data.
