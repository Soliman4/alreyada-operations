# Alreyada Operations — Project Status and Handover

Updated: 2026-11-22. Source of truth: Plan Version 4 (the "Alreyada Operations Design" artifact): three checkout methods on one shared Delivery Management calendar. Earlier states are in git history.

## 1. Checklist

| Stage | Status | Notes |
|---|---|---|
| Assignment display, Phase 1–2 | Completed | Names captured at sign-in, admin can rename, fallbacks everywhere |
| Three-method model (POS, Local GDL, Express) | Completed, deployed | Bosta / VIP stay isolated (data kept, not selectable) |
| Warehouse gate before the calendar | Completed, deployed | Enforced by the Worker |
| Shared calendar for GDL and Express | Completed, deployed | Existing tables and triggers; migration 007 adds `booking_type` |
| POS: branch, stock at Location, reservation, scan, fulfill | Completed, deployed (preview) | Shopify writes need the permission approval and live switch |
| Shopify note and tag sync | Completed, deployed (preview) | Preview until the Shipday check |
| Responsive Arabic-first redesign | Completed, deployed | Verified at 1440 / 834 / 390 px, Arabic and English, 0 px overflow |
| Acceptance tests (3 workflows) | Completed | 59/59 local checks |
| Shopify permission approval | **Blocked: owner** | Token still has old scopes |
| Checkout shows exactly three methods | **Owner action** | Shopify shipping settings (no shipping scope requested) |
| Shipday / Bosta checks, live sync, live end-to-end | **Blocked: owner** | Needs Shipday dashboard and the approval above |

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
- `ui/styles.js` and `ui/kit.jsx`: design system and components, including the responsive shell, confirm dialogs and toasts.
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
| Worker | `5422ae64-868e-4806-acac-67bdf53d5e79` (previous `4c00f0e1`) |
| Shopify app | `alreyada-checkout-app-21` |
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
- **UI:** 13 screenshots of the real app (desktop, tablet, phone; Arabic and English). 0 px horizontal overflow and no page errors.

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
