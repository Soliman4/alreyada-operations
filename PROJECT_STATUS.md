# Alreyada Operations — Project Status and Handover

Updated: 2026-11-22. Source of truth: Plan Version 4 (the "Alreyada Operations Design" artifact): three checkout methods on one shared Delivery Management calendar. Earlier states are in git history.

## Nile App (in progress)

Nile App is built **inside this existing Shopify app**. Plan and status: `docs/NILE_APP_AUDIT.md` and `docs/NILE_P1_PLAN.md`.

| Release | Branch | Status |
|---|---|---|
| 010: roles, permissions, refused-action log (P0) | `nile-p0` (PR #1) | Staging verified; **waiting for owner approval** (`delivery-api/ops/release-010.md`) |
| 011: holidays, SLA, approvals, manager board, My Work counts (P1) | `nile-p1-impl` | Built and tested locally (`npm test`, 5 suites); **not on staging or production** (`delivery-api/ops/release-011.md`) |

## 1. Checklist

| Stage | Status | Notes |
|---|---|---|
| Assignment display, Phase 1–2 | Completed | Names captured at sign-in, admin can rename, fallbacks everywhere |
| Three-method model (POS, Local GDL, Express) | Completed, deployed | Bosta / VIP stay isolated (data kept, not selectable) |
| Warehouse gate before the calendar | Completed, deployed | Enforced by the Worker |
| Shared calendar for GDL and Express | Completed, deployed | Existing tables and triggers; migration 007 adds `booking_type` |
| POS: branch, stock at Location, reservation, scan, fulfill | Completed, deployed (preview) | Shopify writes need the permission approval and live switch |
| Shopify note and tag sync | Completed, deployed (preview) | Preview until the Shipday check |
| UI in Shopify Admin | **In progress** | v21 rendered unstyled in Admin: App Home only lays out Polaris `s-*` components, not custom HTML/CSS. Rebuilt on Polaris only (same APIs, workflows and screens). Rendered locally with Shopify's real Polaris library at 1440 / 834 / 390 px, Arabic and English: no errors, 0 px overflow. **Not yet deployed (v22) or checked inside Admin.** |
| Acceptance tests (3 workflows) | Completed (local only) | 59/59 local checks against a mock Shopify API |
| Shopify permission approval | Completed | Stored token (2026-11-22 13:20 UTC): `read_inventory, read_locations, write_cart_transforms, write_discounts, write_merchant_managed_fulfillment_orders, write_orders, write_products` |
| Checkout shows exactly three methods | **Owner action** | Shopify shipping settings (no shipping scope requested) |
| Branch Locations, rate mapping | **Owner action** | Production `branch_settings` and `shipping_rate_mappings` are empty |
| Shipday inspection, live sync | **Blocked: owner** | Needs Shipday dashboard; all sync modes stay in preview |
| Production test orders (one per method) | Not started | Needs the items above |

**The project is not complete** until the Admin UI, Shopify sync, inventory behaviour and Shipday are verified in production (section 11).

## 2. Architecture

```
Shopify (system of record) ── App Home extension (Preact, own design system)
                                   │ session token
                                   ▼
                     Cloudflare Worker alreyada-delivery-api
                       index.js  auth, employees, orders, workflow, route admin
                       engine.js fulfillment engine, shared calendar, sync, My Work, settings
                       cron */5  retries live Shopify sync
                                   │
                                   ▼
                     D1 alreyada-delivery-db
Shipday: imports orders itself, owns drivers (GDL, Express). Never called by the app.
Bosta: isolated, unchanged. Odoo: out of scope.
```

UI (`extensions/app-home/src`):
- `ui/kit.jsx`: thin wrappers over Polaris web components (`s-page`, `s-section`, `s-stack`, `s-grid` with container queries, `s-table`, `s-modal`, `s-banner`, fields). Plain HTML elements and CSS are not rendered by App Home; do not add them. Toasts use `shopify.toast`.
- `ui/DeliveryPicker.jsx`: the shared calendar.
- `pages/`: My Work, Orders, Order Workspace, Delivery, Team, Settings.
- `lib/`: the API client, plus Arabic/English text and direction isolation.

## 3. Workflows

- **POS — Branch Pickup** (`pickup_branch_pending → pickup_preparing → pickup_ready → pickup_collected`)
  1. Branch: preselected from the checkout pickup location when the scope allows.
  2. Branch staff of that branch, the warehouse or a supervisor press "In stock — reserve and notify". The Worker checks availability at the Location (refuses if short), moves the fulfillment order to the branch (commit), and Shopify sends "ready for pickup".
  3. Scan: the order is fulfilled from the branch. The collection notice is off by default; it is a switch in Settings.
  4. Unpaid orders are blocked; supervisor override needs a reason.
- **Local GDL** (`gdl_booking_pending → gdl_booked → gdl_delivered | gdl_failed`)
  1. Warehouse confirms stock (no claim needed). The checkout type is applied from the rate mapping.
  2. "Confirm Delivery Date": Sales see the area's dates and slots with capacity, and book the customer's choice. This records the Phase 2 confirmed contact and syncs the `fulfillment_gdl`, `delivery_date_*` and `route_*` tags.
  3. Shipday delivers. The Shipping Team records the outcome.
- **Express** (`express_pending → express_scheduled → express_ready → express_delivered | express_failed`)
  1. Same warehouse gate and the same calendar and capacity.
  2. The Shipping Team reviews the order and assigns a Shipday driver (blocked until any "add to Shipday" task is confirmed).
  3. Delivered or returned is recorded.
- **Shared rules:**
  - Reschedule updates the one booking row, so the old slot is released and the new one reserved, and history is kept.
  - Cancel or method change frees capacity.
  - Late customer cancellation releases the booking and removes the managed tags.

## 4. Permissions (Worker-enforced)

| Action | Who |
|---|---|
| Confirm stock (GDL/Express) | warehouse (`orders.inventory_update` without `pickup.manage`), owning sales, supervisors |
| Choose/change method | owning sales, supervisors; warehouse/branch can only apply the first (checkout) method |
| Book / reschedule / cancel slot | `delivery.booking.manage`: owner, supervisor, Shipping Team |
| POS confirm and reserve | branch staff of that branch, warehouse, supervisors |
| POS handover | branch staff of that branch, supervisors (unpaid override: supervisors only, with reason) |
| Express driver assignment, delivered/failed | Shipping Team (`dispatch.manage`), supervisors for outcomes |
| Settings | `integrations.manage` (admin) |

## 5. API changes

- **Changed:**
  - `POST /api/orders/fulfillment/type`: only pickup, gdl or express. It no longer requires prior contact, and warehouse/branch staff may apply the first type.
  - `POST /api/orders/workflow`: the warehouse may confirm without claiming, and a confirmation applies the checkout type.
  - `GET /api/delivery/availability`: returns 409 until stock is confirmed. Slots now carry `status` (available / full / started).
  - `POST /api/orders/fulfillment/action book`: GDL or Express, requires confirmed stock, records the contact, and sets `booking_type`.
  - New action `assign_shipday`.
  - `mark_ready` (POS) now verifies stock at the Location and commits the inventory.
  - `GET /api/my-work`: new queues (warehouse, delivery date, unclaimed, branch, Express review, out today and tomorrow, delayed) and `counts`.
  - Orders views: `stock`, `date`, `dispatch`, plus the type views.
- **New setting:** `pickup.notify_on_collect` (default off).

## 6. Database

- **Migration 007 (applied):** `delivery_bookings.booking_type` (nullable, gdl or express) plus an index. Purely additive.
- **Backups (gitignored, `delivery-api/`):** `backup-full-before-007.sql` and the earlier ones. Time Travel bookmark before 007: `00000104-00000000-0000512b-025e95162f7d78bd1a2198b25da1dacc`.

## 7. Deployment (current)

| Component | Version |
|---|---|
| Worker | `0697b800-5e00-4d31-967b-7dc84e98803d` (previous `5422ae64`) |
| Shopify app | `alreyada-checkout-app-21` (broken UI in Admin; v22 with the Polaris UI awaits `shopify app deploy`) |
| D1 | migrations 001–007 |

**Order:** migration → Worker → Shopify app. **Rollback:**
- Worker: `wrangler rollback 4c00f0e1-7cd1-4e49-a530-31bbcff35fe1`.
- Database: Time Travel restore to the bookmark above.
- Shopify: release version 20 from the Partner Dashboard.

**Tooling notes:**
- Use a complete wrangler install (`npm i -D wrangler` in `delivery-api`). The cached `npx` copy lacks the Windows binaries.
- `shopify app deploy` occasionally times out on this network; rerunning it works.

## 8. Testing

- **Acceptance:** 59/59 on a fresh local database with a mock Shopify Admin API (POS, GDL, Express, Phase 2 regression, permissions, capacity, tags, no payment writes, no shipping email).
- **UI (local):** 11 screens rendered with Shopify's Polaris library (`cdn.shopify.com/shopifycloud/polaris.js`) against the local Worker: no page errors, 0 px overflow. This is not a substitute for checking inside Shopify Admin.
- **Known Admin limitation:** page direction follows the Shopify Admin language. With the app in Arabic and Admin in English, Arabic text is right-aligned per line but the page frame stays left-to-right.

## 9. Owner actions

1. Open the app as the store owner and approve the new permissions.
2. Shopify Settings › Shipping and delivery: one local-pickup option per branch (Abbas, Damietta, Alexandria, Mokattam), one local-delivery rate "Local Delivery — Powered by Alreyada Store", and one "Express Delivery" rate. Remove others.
3. App Settings: Refresh locations → enable the 4 branches; Refresh from orders → map the rates; set Shipday import categories.
4. Team: assign each branch employee to their branch.
5. Shipday check plus a safe test order, then switch tags, note and pickup to live.
6. One real pickup test: confirm the Shopify notifications, then decide on the collection-notice switch.

## 10. Limitations

- Shipday status isn't visible to the app. Outcomes are recorded manually, or read from a Shopify fulfillment if Shipday writes one.
- Changing the method in the app doesn't change Shopify's checkout delivery method. A Shipday task covers that.
- Pickup notices exist only for orders placed with Shopify local pickup.
- Orders older than 60 days need `read_all_orders`.
- Bosta and VIP stay isolated until decided.

## 11. Production acceptance checklist

### A. Owner actions in Shopify
1. Deploy v22: `npx shopify app deploy` from the repo root, then open the app in Admin.
2. Check My Work, Orders, an order, Delivery, Team and Settings in Admin, in العربية and English (the language button is in the title bar menu). Take screenshots at desktop and phone widths.
3. **Settings › Shipping and delivery:**
   - Local pickup: enable only the Abbas, Damietta, Alexandria and Mokattam locations.
   - Local delivery: one rate, "Local Delivery — Powered by Alreyada Store".
   - Shipping: one rate, "Express Delivery".
   - Remove or disable every other rate, including Bosta (its data in the app stays untouched).
4. **App › Settings:**
   - Refresh locations, enable the 4 branches and confirm the slugs.
   - Place the test orders (step 6), press "Refresh from orders" and map the three rates.
5. **Team:** set each branch employee's branch.
6. **Test orders:** place one real controlled order per method (low value, a staff customer). Do not mark them paid unless real payment is taken.
7. **Shipday:** confirm in the Shipday dashboard which test orders it imported, and whether it shows the tags, note and delivery date. Report what you see; do not change Shipday settings.

### B. What Claude can verify technically (read-only, from the Worker and D1)
- Stored scopes (done, section 1); branch Locations and their Shopify ids after the refresh; rate titles and delivery categories on the test orders.
- For each test order, from the workflow, booking, sync jobs and activity log:
  - which method was applied;
  - the booking row and its capacity;
  - the tags and note the app *would* write (preview);
  - for POS, the fulfillment order's assigned location before and after "reserve", and the fulfillment created at collection.
- After a switch to live (only with the owner's approval, one channel at a time): that `tagsAdd`/`tagsRemove` touched only the four managed tag families, and that the note write raised no conflict.

### C. Inventory: how branch stock is reserved and committed
- **At checkout,** Shopify commits the ordered quantity at the location assigned to the fulfillment order. For a local-pickup order, that location is the branch the customer chose; otherwise Shopify's routing decides.
- **"In stock — reserve and notify"** (`mark_ready`):
  1. The Worker reads `available` at the branch Location for each line item and refuses if it is short. It skips this check when the fulfillment order is already at that branch, because the quantity is already committed there.
  2. If the fulfillment order is at another location, `fulfillmentOrderMove` moves it to the branch. The commitment moves with it, so the branch's `available` drops and the old location's rises.
  3. `fulfillmentOrderLineItemsPreparedForPickup` marks it ready. Shopify sends its own "Ready for pickup" email, but only for orders placed with local pickup.
- **Scan and "Collected"** (`handover`): `fulfillmentCreate` on the branch's fulfillment order. Shopify deducts `on_hand` at the branch, and the commitment is released. `notifyCustomer` stays false unless `pickup.notify_on_collect` is enabled.
- **Not yet verified on the live store:** all of the above has only run against the mock. It must be confirmed on test order 1 by comparing the branch's available / committed / on hand before reserve, after reserve and after collection (Shopify Admin › Products › Inventory, or ask Claude to read it).
- **Payment:** the app never writes payment status. Unpaid pickup handover needs a supervisor override with a reason, which is recorded only in the app.

### D. Blocked or not started
| Item | Blocked by |
|---|---|
| Admin UI verification (v22) | Owner runs the deploy (Claude's deploy was refused by the session's permission guard) |
| Checkout offers exactly 3 methods | Shipping settings (A3) |
| Branch Locations / rate mapping in production | A4 |
| Inventory behaviour on the live store | Test order 1 (POS) |
| Shipday import, tags, notes, dates, duplicate prevention | Shipday dashboard check (A7). The app never calls Shipday, so it cannot create duplicates; whether Shipday imports twice depends on Shipday's own Shopify connector. |
| Live tag / note / pickup sync | The Shipday check passing. Switch on per channel in Settings, with confirmation. |

## 12. Delivery Management enhancements (local only, awaiting approval)

Implemented and tested locally. **Not deployed; migration 008 not applied to production.**

### Migration 008 (`delivery-api/migrations/008_locations_sync_and_delivery_fulfillment.sql`)
Additive only, three nullable columns; no table rebuilt, no row changed:
- `branch_settings.shopify_status`: active / inactive / missing.
- `branch_settings.last_synced_at`.
- `order_sync_jobs.lock_until`: a short lease that blocks two simultaneous Delivered presses.

### Routes and areas
- `DELETE /api/admin/routes/:id` and `DELETE /api/admin/areas/:id`. Permission: `delivery.schedule.manage` (Admin, Shipping Team), enforced in the Worker.
- **Route:**
  - Deleted permanently only if no booking (any status) and no call log uses it. The deletion is one transaction removing its days, slots and area links.
  - Otherwise `active = 0`: the existing triggers and the availability and calendar queries already exclude inactive routes.
- **Area:**
  - Deleted permanently only if no booking, route link or child area uses it.
  - Otherwise `active = 0`: bookings keep their `area_id` and name.
  - Areas have no shop column, so the Worker refuses if another shop uses the area.
- Listings now return usage counts. `GET /api/admin/areas?include_inactive=1` adds inactive areas for the admin list.
- Every operation is written to `activity_logs` (`delivery.route.delete|deactivate`, `delivery.area.delete|deactivate`).

### Shopify Locations sync
- `POST /api/settings/branches/refresh` reads `locations(includeInactive: true, includeLegacy: false)` with paging (`read_locations`).
- It matches by Location GID:
  - new locations are imported **disabled**;
  - existing enable/disable choices and tag slugs are kept;
  - names are refreshed for display only;
  - locations Shopify no longer returns are marked `missing` and kept.
- Nothing is written to Shopify.
- A branch is *operational* only if it is enabled and active in Shopify. This is enforced for: choosing the POS branch, the suggested checkout branch, branch stock checks, reserve-and-notify, and assigning an employee to a branch. A non-active location cannot be enabled.
- `GET /api/branches` returns `operational`, `shopify_status` and `last_synced_at`.

### Delivered fulfills the Shopify order (Local GDL, Express)
- New setting `sync.delivery.mode`, default **preview**:
  - **Live:**
    1. The Worker reads the order (refuses if it is cancelled, or closed with items still open) and its fulfillment orders.
    2. It fulfills only the `remainingQuantity` of `OPEN`/`IN_PROGRESS` fulfillment orders with `fulfillmentCreate`. It refuses when the remaining items are `ON_HOLD` or `SCHEDULED`.
    3. `notifyCustomer` is false.
    4. Only after Shopify returns a fulfillment does the order become Delivered, with the `shopify_fulfillment_id` stored.
  - **Already fully fulfilled in Shopify:** no new fulfillment is created.
  - **Failure or timeout:** the order is not Delivered, the error is shown, and the failure is logged (`fulfillment.delivery_sync_failed`). Retrying means pressing Delivered again: the Worker re-reads Shopify first, so it never fulfills twice. The cron never retries deliveries.
  - **Preview:** the delivery is recorded in the app only, with the planned fulfillment shown. Switching to live does not fulfill earlier preview deliveries.
- The job reuses the `shopify_fulfillment` channel with `{"kind":"delivery"}`, so the table didn't need a rebuild. Switching pickup sync to live leaves delivery jobs alone.
- POS is unchanged: pickup orders cannot use this path, and they keep the branch handover fulfillment.
- No payment, shipping-rate or Shipday calls.
- Scopes needed: `write_orders` and `write_merchant_managed_fulfillment_orders`, both already granted. Fulfillment orders assigned to a third-party fulfillment service would need `write_third_party_fulfillment_orders`, which is not requested.

### Tests (local Worker and mock Shopify)
- Existing regression suite: **59/59**.
- New suite: **69/69**:
  - 23 routes/areas;
  - 21 locations;
  - 25 fulfillment, including outage, userErrors, timeout-then-retry, already fulfilled, partial, cancelled, a simultaneous double press, the cron, preview, permissions and POS separation.

### Owner actions / limitations
- Approve, then: back up D1, apply migration 008, deploy the Worker, then deploy the app.
- After the deploy, press "Sync Shopify Locations" and enable the branches.
- Keep `sync.delivery.mode` in preview until a real GDL test order confirms Shipday's behaviour after Shopify marks the order fulfilled (for example, whether Shipday closes or updates its task).
- Supervisors cannot delete or deactivate routes and areas because their role lacks `delivery.schedule.manage`. Only Admin and Shipping Team can. Not changed without approval.
- Deactivated areas and routes can be reactivated: routes from the route editor's Active switch; areas only directly in the database (no UI, as not requested).

### Migration tracking (found during the pre-rollout review)
- Production `d1_migrations` lists only 001–003. Migrations 004–007 were applied with `d1 execute --file`, so a future `wrangler d1 migrations apply --remote` would try to re-run 004–008. This was reproduced on a local copy of production.
- **Rollout fix:** after applying 008, record 004–008 in `d1_migrations` (`INSERT ... WHERE name NOT IN (...)`, idempotent). On the production copy, `migrations list` and `migrations apply` then both report "No migrations to apply" and change nothing.
- **Backup:** `delivery-api/backup-full-before-008-2026-11-22.sql`, with a copy in `C:\Users\ASUS\Documents\Alreyada-Backups\`. SHA-256 `b62724fc…caaf`. Restored twice locally without errors.
- **Rollback target:** Worker `5422ae64-868e-4806-acac-67bdf53d5e79`, currently active at 100%. Its source (git HEAD `delivery-api/src`) passed all 59 checks on a database with migration 008, and read every endpoint on the migrated production copy.
- **Operational SQL** lives in `delivery-api/ops/`, outside `migrations/`, so Wrangler never picks it up as a migration:
  - `record-migrations-004-008.sql`: idempotent tracking insert.
  - `rollback-008.sql`: drops the three columns, then deletes only the 008 tracking row.
- **Full cycle tested on a local copy of production:**
  1. Restored: 004–008 pending.
  2. Applied 008 and recorded tracking: nothing pending, names exact and free of backslashes.
  3. Rolled back: only 008 pending, rows 001–007 kept, schema identical to the backup, data counts unchanged.
  4. `migrations apply` re-applied only 008: nothing pending again.

### Production rollout (2026-11-22, approved by the owner)
| Step | Result |
|---|---|
| Time Travel bookmark before 008 | `0000013a-00000000-0000512b-46dc7c3a97895694871b0be8e415fbaa` |
| Migration 008 | Applied. 3 new columns; routes 3, areas 4, bookings 1, branches 2, jobs 5, workflows 4, logs 55, all unchanged |
| Tracking | `d1_migrations` ids 1–8; `migrations list --remote`: "No migrations to apply!" |
| Worker | `0697b800-5e00-4d31-967b-7dc84e98803d` at 100% (previous `5422ae64-868e-4806-acac-67bdf53d5e79`) |
| Checks | Preflight allows `DELETE`; `/health` connected; a `DELETE` without a session token returns 401; `sync.delivery.mode` has no row, so it stays **preview** |

Rollback: `wrangler rollback 5422ae64-868e-4806-acac-67bdf53d5e79`, then (only if needed) `d1 execute --remote --file ops/rollback-008.sql`.

**Next owner actions:**
- Settings › "Sync Shopify Locations", then enable the branches.
- Keep Delivered fulfillment in Preview until a GDL test order confirms how Shipday behaves.

## 13. Next: Order & Delivery Operations System (architecture approved)

Full plan: [docs/OPERATIONS_SYSTEM_PLAN.md](docs/OPERATIONS_SYSTEM_PLAN.md). It was built from SOP Part 3 v1.0, read from `Alreyada_Store_Operations_SOPs.zip`. Read-only audit; nothing implemented or deployed.

**Main findings**
- The live system already covers ownership, Phase 2 contact, the warehouse gate, the shared calendar with capacity and rescheduling history, POS pickup, Delivered → fulfillment (preview), tag/note sync (live), audit logs and route/branch management.
- **Missing versus the SOP:**
  - an order-confirmation step and checklist;
  - supplier delay / alternatives / warehouse preparation;
  - out for delivery, courier support, ETA, returned and re-dispatch;
  - tickets (18 types), SLA and escalations;
  - shift dashboard and handover;
  - KPIs, review/feedback and system-update status.
- **Conflicts to decide:**
  - the SOP confirms before the stock check, while V4 runs the warehouse first;
  - `customer_cancelled` cancels immediately today, while the SOP requires a Retention handoff;
  - failed delivery is a dead end today;
  - the SOP's tickets live in Odoo, which is out of scope, so they would be built in the app.

**Roadmap**
1. Phase 1: order confirmation.
2. Phase 2: stock and warehouse preparation.
3. Phase 3: delivery control, courier support and re-dispatch.
4. Phase 4: tickets, SLA, escalations and shift handover.
5. Phase 5: KPIs and automation.

Every phase uses additive migrations (009–013), a backup, a dry run on a production copy, a tested rollback and owner approval.

**Owner decisions D1–D10: accepted as recommended (2026-11-22).**
- **D1:** confirmation and the stock check run in parallel; scheduling requires confirmed + available + prepared.
- **D2:** stage tickets (types 1, 3, 8, 17) are opened and closed automatically.
- **D3:** a limited department-agent role.
- **D4:** one role per employee, plus desks.
- **D5:** Shopify webhooks, with polling as a fallback.
- **D6:** no Shopify address write-back for now.
- **D7:** fulfillment stays at Delivered.
- **D8:** Shipday and Mega are discovery only.
- **D9:** SLA working hours 10:00–22:00 Cairo.
- **D10:** value segments at 25k / 50k EGP; VIP/B2B from Shopify customer tags. The tag names are still open; default VIP and B2B, editable in Settings.

Phase 0 exit still needs the outstanding work committed.

## 14. Operations Phase 1: order confirmation (implemented locally, awaiting approval)

Not deployed; migration 009 not applied to production. The app config change (webhooks) is not deployed.

### What it does
- **Order intake.**
  - Shopify `orders/create`, `orders/updated` and `orders/cancelled` webhooks reach `POST /webhooks/shopify`. The Worker verifies the HMAC with the app secret, compares it in constant time, accepts only installed shops, and ignores repeated webhook ids.
  - A 5-minute cron poll (`created_at >= cursor`, first run looks back 24 h) catches missed webhooks.
  - A new order gets a workflow row: SOP stage `created`, confirmation `pending`, Shopify creation time, total, value segment and source.
  - VIP/B2B come from Shopify order and customer tags. The tag names are in Settings (default VIP / B2B).
  - Customer data from the webhook is not stored.
- **Confirmation desk** (`POST /api/orders/confirmation`, permission `orders.confirm`: admin, supervisor, sales):
  - **confirmed:** requires the 9-item checklist. Records who, when, the checklist and the source.
  - **not_reached:** the call → message → second-call sequence with the next contact time. The 3rd attempt, or 24 h after the order, marks it "not reached" for the shift manager.
  - **data_missing:** records which fields are missing.
  - **callback.**
  - **changed_mind:** becomes a cancellation risk.
  - Every attempt is logged with channel, purpose, step and employee.
- **D1 gate:** booking a delivery date now requires a confirmed order. The stock check stays independent: confirmation and warehouse run in parallel.
- **Cancellation risk (SOP: never cancel directly).**
  - Both "changed mind" and the existing "customer cancelled" contact outcome now raise a risk. The order is not cancelled and the booking and tags stay.
  - A supervisor records the Retention outcome (`POST /api/orders/cancel-risk`), with notes required:
    - *retained*: the order continues;
    - *cancel approved*: the order is cancelled in the app, the slot released and the app tags removed.
  - The Shopify order is never cancelled or refunded by the app.
- **SOP stage.**
  - `ops_stage` is derived in one place from the existing columns, and every change goes to `order_stage_events`.
  - Shopify payment and fulfillment statuses are shown separately and never changed.
- **SLA (D9).**
  - Working hours are 10:00–22:00 Cairo with Friday closed, editable in Settings.
  - First action is due within 30 working minutes, the target is the end of the same working day, and escalation comes after 2 working hours.
  - High-value orders (above 50k, VIP, B2B) are P1.
- **Screens:**
  - **My Work:** confirm-new, data-missing, cancellation-risk, not-reached and escalated queues, with SLA and value badges.
  - **Orders:** new views (awaiting confirmation, not reached, cancellation risk, high value) and a Stage column.
  - **Order workspace:** confirmation card (checklist, outcomes, sequence step, next contact, copyable SOP Arabic templates), cancellation-risk card, 6-step SOP journey, stage badges.
  - **Settings:** working hours and VIP/B2B tags.

### Changed behaviour (intended)
- Booking needs a confirmed order. Rows created before 009 count as confirmed if Phase 2 already recorded `customer_confirmed` or the order is booked or completed. No data is migrated.
- "Customer cancelled" no longer cancels immediately; it waits for the supervisor's Retention decision.

### Migration 009 (`delivery-api/migrations/009_order_confirmation.sql`)
- Additive only:
  - 21 nullable columns on `sales_order_workflows` (`cancel_risk` is NOT NULL DEFAULT 0);
  - 4 on `sales_contact_logs`;
  - tables `order_stage_events` and `webhook_events`, plus 3 indexes;
  - permission `orders.confirm` granted to admin, supervisor and sales.
- Rollback: `delivery-api/ops/rollback-009.sql`. It drops only 009's indexes, columns and tables, removes the permission, the poll cursor and the 009 tracking row. Run it after the Worker rollback.

### Tests (local Worker + mock Shopify)
| Suite | Result |
|---|---|
| Original 3-method checks (a confirmation step added before each booking; no check removed) | 59/59 |
| Delivery-management enhancements | 69/69 |
| **New Phase 1** (intake 12, confirmation 20, cancellation risk 13, SLA 5, views 5) | **55/55** |
| Production copy: apply 009 → no rows changed, new columns NULL → rollback → schema identical → re-apply via `migrations apply` | passed |
| Current production Worker (pre-Phase 1) on a database with 009 | 59/59 + 69/69 |
| Polaris screenshots (My Work, order confirmation, cancellation risk, Orders view, Settings; desktop/tablet/phone; AR/EN) | no errors, 0 px overflow |

### Rollout (after approval)
1. Fresh backup and bookmark.
2. `d1 execute --file migrations/009_order_confirmation.sql`.
3. Verify the counts.
4. Insert the `009_order_confirmation.sql` tracking row, then `migrations list`: nothing pending.
5. Deploy the Worker.
6. `shopify app deploy`. This adds the order webhooks and the Phase 1 screens.

Rollback: Worker → `0697b800`, app → previous version, then `ops/rollback-009.sql` only if needed.

### Open points
- **Webhook acceptance:** Shopify may require protected-customer-data access for `orders/*` webhooks. If the deploy refuses the subscriptions, the cron poll still discovers new orders within 5 minutes.
- **First poll:** its first run creates rows for open orders from the last 24 hours, and they appear in the confirmation queue.
- **POS walk-in orders** that are already fulfilled are marked `not_required`. Pickup orders show the confirmation card, but it does not block them in Phase 1.

### Phase 1 production rollout (2026-11-22, approved by the owner)
| Step | Result |
|---|---|
| Backup | `delivery-api/backup-full-before-009-2026-11-22.sql`, copied to `Documents\Alreyada-Backups`. SHA-256 `447a3eb4…36f5`. Restored locally (538 statements) and 009 dry-run on it with counts unchanged. |
| Time Travel bookmark before 009 | `0000014f-00000000-0000512b-1d60a6feafb4fbdc2cdf2f0c4deec60e` |
| Migration 009 | Applied. Workflows 6, contacts 5, bookings 2, routes 2, branches 2, jobs 7, logs 87, all unchanged. Permissions +1 and role grants +3 (`orders.confirm` → admin, sales, supervisor). |
| Tracking | `d1_migrations` ids 1–9; `migrations list --remote`: "No migrations to apply!" |
| Worker | `9b995cef-d159-4fed-ba85-1803f45d08fd` at 100% (previous `0697b800-5e00-4d31-967b-7dc84e98803d`) |
| Live checks | `/health` connected. Unsigned and bad-HMAC webhooks → 401. Confirmation API without a session → 401. |
| Shopify app | `alreyada-checkout-app-24` released: Phase 1 screens plus `orders/create`, `orders/updated`, `orders/cancelled` webhooks, accepted by Shopify |

Rollback: `wrangler rollback 0697b800-5e00-4d31-967b-7dc84e98803d`, release the previous app version, then (only if needed) `d1 execute --remote --file ops/rollback-009.sql`.

## 15. Nile App (handoff v0.5.0): audit done, P0 built locally

Audit and implementation matrix: [docs/NILE_APP_AUDIT.md](docs/NILE_APP_AUDIT.md).
- **Prototype tests:** 15/15 groups and 21/21 tour steps reproduced.
- **Feature state:** order intake, confirmation, roles, My Work, delivery calendar, cancellation and settings exist, but with parts missing. The manager board, tickets, returns and refunds, Express booking and trips, and the knowledge base are new work. All other integrations are unverified.
- **Design limit:** Polaris-only App Home cannot use the navy theme, the Cairo font or a custom sidebar.
- **Test harness:** restored into `delivery-api/test/`. Run it with `npm test` in `delivery-api`.
- **Decisions:** the owner decided C1–C16 on 2 Dec 2026 (audit §4).

### P0 result (2 Dec 2026, local and staging only, not in production)
- **Tests:** 235/235 pass, in four suites: acceptance 59, enhancements 69, phase1 55, nile010 52.
- **Staging:** Worker `alreyada-delivery-api-staging` (version 9e126a17) and D1 `alreyada-delivery-db-staging`, with schema 001–009. A staging Shopify app on a development store is still needed for its secrets.
- **Account pin:** the Cloudflare account ID is pinned in `delivery-api/wrangler.jsonc`, so no command can reach another account.
- **Migration 010** (`migrations/010_nile_roles_permissions.sql`):
  - 5 new roles and 19 permission keys, granted per Nile docs/04;
  - only Finance can record refunds;
  - empty `idempotency_keys` and `outbox` tables.
- **Rollback and runbook:** `ops/rollback-010.sql` and `ops/release-010.md`. A dry run on a production backup copy matched expectations, and the rollback restored the exact counts.
- **Worker:** refused permission checks are logged as `permission.rejected`. Transition refusals inside `engine.js` are not logged yet (P1).
- **Cleanup:** the stray 0-byte files were removed.
- **Production is unchanged:** Worker 9b995cef, migrations 001–009. Release 010 needs owner approval.

### Staging verification of 010 (2 Dec 2026)

The full results are in [docs/STAGING_REPORT_010.md](docs/STAGING_REPORT_010.md), and the production release pack is `delivery-api/ops/release-010.md`.

- **Staging run:** 010 was applied, rolled back and re-applied on staging, with the matching Worker deploys.
- **Results:** 18/18 before, 29/29 after, 18/18 after the rollback, 29/29 after re-applying.
- **Direction (owner, 2 Dec 2026):** Nile App is built inside the existing Alreyada Operations app; there is no staging Shopify app. Local Preview (`delivery-api/test/preview/server.mjs`) runs the real app bundle against the staging Worker with synthetic data.
- **Local Preview checks:** the role picker lists 12 roles, saving Finance works, a Finance user is refused Team (UI message, and the server returns 403 and logs it), and My Work, Delivery and Settings load in English and Arabic.
- **Waiting:** release 010 to the existing app needs owner approval.
- **Production:** unchanged.
