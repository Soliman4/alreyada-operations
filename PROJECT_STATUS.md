# Alreyada Operations — Project Status and Handover

Updated: 2026-11-22. Source of truth: Plan Version 3 (Claude design artifact "Alreyada Operations Design"). The earlier read-only audit is in git history (commit `0212006`).

## 1. Progress checklist

| Stage | Status | Notes |
|---|---|---|
| Repository and production audit | Completed | Baseline committed to git (`0212006`) |
| Employee assignment display fix | Completed | Names captured at sign-in; admin can set names; fallbacks everywhere |
| Phase 1 stock check, Phase 2 contact (regression) | Completed | Owner's Shopify test data confirmed in D1; the 90-test suite re-verified both phases |
| Fulfillment engine backend (5 workflows) | Completed | `delivery-api/src/engine.js`, migration 006 |
| Shopify note and tag sync | Completed, **preview mode** | Writing to Shopify waits for the Shipday check and the scope approval |
| Branch Pickup Shopify fulfillment | Completed, **preview mode** | Same gates |
| Arabic-first UI (My Work, Orders, Workspace, Delivery, Team, Settings) | Completed, deployed | Shopify app version `alreyada-checkout-app-20` |
| Production deployment | Completed | D1 migration 006; Worker `4c00f0e1`; Shopify version 20 |
| Shopify scope approval (reauthorization) | **Blocked: owner action** | Approve the permission prompt when opening the app |
| Shipday behaviour check (notes, tags, delivery types) | **Blocked: owner action** | Needs the Shipday dashboard and a safe test order |
| Bosta integration check | **Blocked: owner action** | Settings › Refresh produces an aggregate report I can read |
| Live sync switch-on | Not started | Only after the two checks above |
| End-to-end verification in Shopify Admin | **Blocked: owner action** | Needs a staff session; steps in §10 |

## 2. Architecture

```
Shopify (system of record: orders, payment, note, tags, fulfillment, locations)
  └─ App Home extension (Preact + Polaris) ── session token ──► Cloudflare Worker alreyada-delivery-api
                                                                 ├─ index.js  (auth, employees, orders, workflow, routes/areas)
                                                                 ├─ engine.js (fulfillment engine, sync, My Work, settings)
                                                                 └─ cron */5  (retries live sync jobs)
                                                                        │
                                                                        ▼
                                                                 D1 alreyada-delivery-db
Shipday: imports Shopify orders itself; owns drivers (GDL, Express, VIP). Never called by the app.
Bosta:   its own integration creates shipments; the app only reads tracking from Shopify fulfillments.
Odoo:    out of scope. Sync is per channel, so a future channel needs no redesign.
```

UI source: `extensions/app-home/src/`
- `AppHome.jsx`: navigation and routes
- `pages/`: `MyWorkPage`, `OrdersPage`, `OrderWorkspace`, `DeliveryPage`, `EmployeePage` (Team), `SettingsPage`
- `components/`: `common`, `DeliveryCalendar`
- `lib/`: `api` (Worker client), `i18n` (Arabic/English labels and formatting)

## 3. Workflows

All orders share the sales front: **Claim → Stock check → Customer contact → Choose fulfillment** (stage `awaiting_shipping_method` → `in_fulfillment` → `completed` / `cancelled`).

| Type | Statuses (`fulfillment_status`) | Who | Shopify effect |
|---|---|---|---|
| Branch Pickup | `pickup_branch_pending → pickup_preparing → pickup_ready → pickup_collected` | Sales picks the branch (stock checked at that location); branch staff of **that** branch mark ready and hand over with the scanner | Live mode: the fulfillment order moves to the branch (reservation); "ready" sends Shopify's pickup notice for pickup orders; handover creates a fulfillment with `notifyCustomer:false`. Unpaid is blocked; supervisor override needs a reason. |
| Bosta | `bosta_address_pending → bosta_ready_to_ship → bosta_shipped → bosta_delivered / bosta_returned` | Sales confirms the address; warehouse packs; the Bosta integration ships | Tag only. Tracking is read from Shopify fulfillments; "shipped" requires tracking (no duplicate shipments). |
| GDL Local | `gdl_booking_pending → gdl_booked → gdl_delivered / gdl_failed` | Sales offers dates and books; the Shipping Team records the outcome | Tags `fulfillment_gdl`, `route_<slug>`, `delivery_date_…`. Uses the existing capacity and validity triggers. |
| Express | `express_pending → express_scheduled → express_packed → express_ready → express_delivered / express_failed` | Shipping Team sets the window and hands to a Shipday driver; warehouse packs | Tags `fulfillment_express`, `delivery_date_…` |
| VIP Express | `vip_approved → vip_scheduled → vip_packed → vip_ready → vip_delivered / vip_failed` | Shipping Team; separate VIP queue, always first | Tags `fulfillment_vip_express`, `delivery_date_…`. No SLA (none approved). |

**Type changes:**
- Sales can change the type until hand-off; after that, only a supervisor. A reason is logged.
- Leaving GDL cancels the booking and frees the capacity.
- A change that crosses the Shipday boundary creates a manual **"Shipday action needed"** task for the Shipping Team.
- **Late cancellation:** "Customer cancelled" after fulfillment has started releases the booking and removes the managed tags.

## 4. Shopify synchronization

- **Managed tags:** only `fulfillment_*`, `delivery_date_YYYY-MM-DD`, `route_<slug>` and `pickup_branch_<slug>`.
  - The app stores the desired state per order. Each sync reads the live tags, adds what is missing, and removes only tags the app itself applied earlier.
  - Unrelated tags, and manually added look-alikes, are never removed.
  - Retries are idempotent.
- **Note:**
  - The editor loads the live note.
  - On save, the Worker re-reads it. If it changed meanwhile, nothing is written and both versions are shown.
  - Clearing needs confirmation.
  - The history is in `order_note_revisions`.
- **Modes:** a preview/live switch per channel (tags, note, pickup fulfillment) in Settings. All three are **preview** now. Switching to live re-queues pending changes.
- **Failures:**
  - Backoff of 5 min → 6 h, up to 10 attempts, driven by the cron.
  - A missing Shopify permission shows as `blocked`.
  - Problems are listed in Settings, with a retry button.
- **Payment:** never written. No payment mutation exists in the code.

## 5. Permissions (enforced in the Worker)

| Action | Permission |
|---|---|
| View orders, My Work | `orders.view` |
| Claim | `orders.claim` |
| Assign / reassign; override ownership; change type after hand-off; unpaid pickup override | `orders.reassign` (admin, supervisor) |
| Stock check, contact, choose type, set branch, confirm Bosta address, edit note | `orders.sales_update`, own orders only (or `orders.reassign`) |
| GDL book / reschedule / cancel | `delivery.booking.manage` (own order, or Shipping Team) |
| Express/VIP window, ready for driver, delivered/failed, Shipday action | `dispatch.manage` (Shipping Team = `delivery_manager`) |
| Pack (Bosta / Express / VIP) | `orders.inventory_update` or `dispatch.manage` |
| Pickup ready / handover | `pickup.manage`, at the employee's own branch (`employees.branch_location_id`) |
| Settings (sync switches, rates, branches) | `integrations.manage` (new, admin only) |
| Employees | `employees.manage` |

Drivers have no app access; Shipday is their tool.

## 6. API (Worker)

- **Existing:**
  - `/health`, `/api/auth/token-exchange` (now also captures the staff name/email via online token exchange; that token is never stored), `/api/me`
  - `/api/orders` (new: `view=` and `workflow` enrichment), `/api/orders/workflow` (GET/POST), `/api/orders/workflow/contact`
  - `/api/orders/claim`, `/api/orders/assign`, `/api/orders/assignees`
  - `/api/admin/employees` (new actions `set_name`, `set_branch`), `/api/admin/routes*`, `/api/admin/areas`, `/api/governorates`, `/api/schedule`, `/api/admin/schedule`
- **New:**
  - `GET /api/orders/detail?orderId=`
  - `POST /api/orders/fulfillment/type` `{orderId, type, reason?}`
  - `POST /api/orders/fulfillment/action` `{orderId, action, …}`. Actions: `set_branch`, `mark_ready`, `handover`, `confirm_address`, `mark_shipped`, `refresh_tracking`, `mark_returned`, `book`, `cancel_booking`, `set_window`, `mark_packed`, `mark_ready_for_driver`, `mark_delivered`, `mark_failed`, `shipday_done`
  - `GET /api/orders/fulfillment/stock`, `GET /api/orders/lookup?name=`
  - `GET/POST /api/orders/note`
  - `GET /api/delivery/availability | calendar | bookings`, `GET /api/branches`, `GET /api/my-work`
  - `GET/POST /api/settings`, `POST /api/settings/rates/refresh`, `POST /api/settings/rates`, `POST /api/settings/branches/refresh`, `POST /api/settings/branches`, `POST /api/sync/retry`
- **Removed:** the temporary `/api/admin/shopify-connection-test`.

## 7. Database (D1 `alreyada-delivery-db`)

- **Migration 006** (applied 2026-11-22):
  - Rebuilt `sales_order_workflows` with superset constraints. All rows and values were preserved.
  - Added fulfillment type/status, pickup, override, schedule window, tracking, Shipday action and `order_name` columns.
  - New tables: `order_sync_jobs`, `order_note_revisions`, `shipping_rate_mappings`, `branch_settings`, `app_settings`.
  - New permission `integrations.manage` (admin).
  - A tracked `order_assignments` definition.
- **Reused unchanged:** `delivery_bookings` and its four triggers, routes, areas, slots, `activity_logs`, `sales_contact_logs`, `order_assignments`.
- **Backups (gitignored, in `delivery-api/`):** `backup-full-before-006.sql`, `backup-sales_order_workflows-before-006.sql`. Time Travel bookmark before 006: `00000091-00000000-0000512b-83a888b329f40444fbad92fb7edffd4c`. The 005 backups are also kept.

## 8. Deployment

| Component | How | Current |
|---|---|---|
| D1 migrations | Back up (`wrangler d1 export`), then `wrangler d1 execute alreyada-delivery-db --remote --file migrations/00X.sql` | 001–006 applied (004–006 via `execute`, so `d1_migrations` lists only 001–003) |
| Worker | `cd delivery-api && wrangler deploy` | `4c00f0e1-7cd1-4e49-a530-31bbcff35fe1` (previous `9525dc29`), cron `*/5 * * * *` |
| Shopify app (all extensions + scopes) | `npm run deploy` (project root) | `alreyada-checkout-app-20` |

- **Order:** migration → Worker → Shopify app. Each step is backward compatible.
- **Rollback:**
  - Worker: `wrangler rollback 9525dc29-767e-4802-95eb-511c38e5dbb1`.
  - Database: `wrangler d1 time-travel restore alreyada-delivery-db --bookmark=<above>`. This loses data written since the bookmark.
  - Shopify: release the previous version in the Partner Dashboard.
- **Tooling note:** the cached global `npx` wrangler and the project's esbuild lack their Windows native binaries. Local D1, `--file` and `deploy` need a complete install, so run `npm i -D wrangler` in `delivery-api`.

## 9. Testing done

- **Local end-to-end** (D1 with migrations 001–006, a mock Shopify Admin API, 8 employees across all roles): **90/90 passed**, plus the cron-retry test. Coverage:
  - Assignment names and claim conflict; Phase 2 regression
  - GDL capacity, reschedule, cancel; tag add/replace/preserve; preview vs live; failure → retry
  - Bosta no-duplicate rule; Express/VIP role gates and queues; Shipday tasks
  - Pickup stock at branch, scanner, unpaid block and supervisor override, fulfillment move, `notifyCustomer:false`, idempotent retry, no payment mutations
  - Note preview/live/conflict/clear/history; late cancellation; views; My Work per role; timeline
- **Production checks:**
  - Migration verified (rows, triggers, FK).
  - Worker routes smoke-tested (401 for protected routes, 404 for the removed endpoint).
  - Shopify version 20 released (app-home 35 KB compressed).
- **Not yet done:** an authenticated end-to-end run in Shopify Admin (§10).

## 10. Owner actions to finish

1. **Approve the new permissions.** Open the app in Shopify Admin and approve the update prompt: `write_orders` plus read/write merchant-managed fulfillment orders. Reload once. The stored token then carries the new scopes.
2. **Settings:**
   1. Refresh locations, then enable the pickup branches and check their slugs.
   2. Refresh rates from recent orders, then map each real rate to a type. This also saves an aggregate integration report (fulfillment services, tracking companies, delivery categories, top tags) in D1, which I can analyse.
   3. Set the Shipday import categories once they are known.
3. **Team:** set display names, roles and branches. Branch staff need a branch.
4. **Shipday check:**
   - In the Shipday dashboard, check: imported delivery types, whether the note goes to the driver, and any write-backs to Shopify.
   - Run a safe test order (unpaid draft with the note "TEST ORDER, DO NOT DELIVER"). Add `fulfillment_gdl` and edit the note in Shopify, observe Shipday, then cancel the order.
5. **Bosta check:** is a Bosta app installed, which orders does it pick up, and does tracking come back to the Shopify fulfillment?
6. **Turn on live sync** per channel in Settings, only after steps 4–5. Then walk one test order through each of the five workflows.

## 11. Known limitations

- **Shipday:** the app does not see Shipday delivery status. The Shipping Team records delivered/failed, or the app picks it up from a Shopify fulfillment if Shipday writes one back.
- **Order type and Shipday:** changing the type cannot change Shopify's checkout delivery method. Shipday follow-up is a manual task until Shipday is verified.
- **Pickup "ready" email:** Shopify only sends it for orders placed with Shopify local pickup. Otherwise staff call the customer, and the UI says so.
- **Bosta:** the app never creates Bosta shipments. Automatic creation depends on the existing Bosta integration (to verify).
- **Old orders:** orders older than 60 days need `read_all_orders` (not requested).
- **Area matching:** uses the city and address text. Sales chooses the area when it is unclear.
- **Legacy data:** the governorate schedule API is kept for compatibility. Its UI tab is unused.
