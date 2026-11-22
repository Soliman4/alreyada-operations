# Alreyada Sales & Delivery Operations — Project Status

Audit date: 2026-11-22. This is a read-only audit; no production code, data, or deployments were changed.

## 1. Architecture

| Layer | Location | Notes |
|---|---|---|
| Shopify app config | `shopify.app.toml` | Embedded app, client id `460e572f…`, API `2026-07`, `direct_api_mode = "online"` |
| Admin UI (App Home extension) | `extensions/app-home/src/` | Preact + Polaris web components (`s-*`). Entry `AppHome.jsx` → routes `/` `HomePage.jsx`, `/delivery` `DeliveryPage.jsx`, `/employees` `EmployeePage.jsx`, `/settings` `SettingsPage.jsx` (placeholder) |
| Backend | `delivery-api/src/index.js` (3,543 lines) | Cloudflare Worker `alreyada-delivery-api`. **Lines 1–1011 are commented-out legacy copies**; active code is lines 1012–3543 |
| Database | Cloudflare D1 `alreyada-delivery-db` (`566ccefc-…`), binding `DB` | |
| Worker config | `delivery-api/wrangler.jsonc` | Var `SHOPIFY_CLIENT_ID`; secrets `SHOPIFY_API_SECRET`, `TOKEN_ENCRYPTION_KEY` (Cloudflare) |
| Other extensions (not part of this system) | `extensions/checkout-ui`, `cart-checkout-validation`, `discount-function`, `valu-price-transform`, `app-tools` | Pre-existing checkout/pricing extensions — leave untouched |

The UI calls the Worker at `https://alreyada-delivery-api.alreadydeliveryeg.workers.dev` with `Authorization: Bearer <shopify.auth.idToken()>`.

**The orders dashboard source is `HomePage.jsx`.** `DeliveryPage.jsx` is the Local Delivery admin workspace.

## 2. Authentication flow

1. The UI gets a Shopify ID token through `shopify.auth.idToken()`.
2. `verifyShopifyToken` checks the HS256 signature with `SHOPIFY_API_SECRET`, plus `exp`/`nbf`, `aud == client id`, `iss`/`dest` on the same `*.myshopify.com` host, and the presence of `sub`.
3. `getEmployee` auto-registers unknown users as `pending` (`INSERT OR IGNORE`), loads the role, and updates `last_seen_at`.
4. Authorization helpers:
   - `requireActiveEmployee`: any active employee.
   - `requirePermission(code)`: active employee whose role has `code` (`role_permissions`).
5. Token exchange: `POST /api/auth/token-exchange` swaps the ID token for an **expiring offline token**. The token is encrypted with AES-256-GCM and stored in `shopify_tokens`. `refreshShopifyOfflineToken` refreshes with a 5-minute margin and uses compare-and-swap to stay safe under concurrency. Token values are never returned or logged.

## 3. API endpoints (active)

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | none | Health check |
| POST | `/api/auth/token-exchange` | valid ID token | Store encrypted offline token |
| GET | `/api/me` | valid ID token | Employee profile + permissions |
| GET | `/api/admin/shopify-connection-test` | `employees.manage` | **Temporary** test endpoint (code comment says remove) |
| GET | `/api/orders` | `orders.view` | Shopify orders (GraphQL via offline token) + D1 assignment info |
| GET | `/api/orders/workflow?orderId=` | active employee | Read `sales_order_workflows` row |
| POST | `/api/orders/workflow` | active employee | Save manual stock check (upsert) |
| POST | `/api/orders/claim` | `orders.claim` | Claim unassigned order (`ON CONFLICT DO NOTHING`, returns 409 if already reserved) |
| POST | `/api/orders/assign` | `orders.reassign` | Assign/reassign to an active **sales** employee |
| GET | `/api/orders/assignees` | `orders.reassign` | Active sales employees |
| GET/POST | `/api/admin/employees` | `employees.manage` | List / activate / suspend / set_role (guards the last admin) |
| GET/POST | `/api/admin/routes` | `delivery.booking.manage` | List/create routes (creates the 7 weekday rows) |
| GET/PUT | `/api/admin/routes/:id` | `delivery.booking.manage` | Route detail / update |
| PUT | `/api/admin/routes/:id/areas` | `delivery.booking.manage` | Replace route-area assignments |
| PUT | `/api/admin/routes/:id/schedule` | `delivery.schedule.manage` | Days/slots; deactivates rather than deletes, and blocks time changes on slots with bookings |
| GET/POST | `/api/admin/areas` | `delivery.booking.manage` | List/create areas |
| GET | `/api/governorates` | active employee | Governorates |
| GET/POST | `/api/schedule`, `/api/admin/schedule` | active / `delivery.schedule.manage` | **Legacy** governorate-level schedule (`delivery_days`/`delivery_slots`) |

**There are no booking endpoints.** Nothing reads available dates, creates bookings, or cancels them yet.

## 4. D1 database (verified live on 2026-11-22)

Tables: `governorates`, `governorate_aliases`, `delivery_days`, `delivery_slots` (legacy), `roles`, `permissions`, `role_permissions`, `employees`, `activity_logs`, `order_assignments`, `shopify_tokens`, `delivery_areas`, `delivery_routes`, `delivery_route_areas`, `delivery_route_days`, `delivery_route_slots`, `delivery_bookings`, `delivery_call_logs`, `delivery_booking_events`, `delivery_dispatches`, `sales_order_workflows`, `d1_migrations`.

Triggers (present live): `trg_delivery_booking_validate_insert/update`, `trg_delivery_booking_capacity_insert/update`.

Row counts: employees 1 (admin, active), roles 7, permissions 17, role_permissions 47, order_assignments 1, sales_order_workflows 2 (both `ready_to_contact`), delivery_routes 2 (`ALEX-20` cap 30, `gharabia` cap 20), delivery_areas 3, route_areas 4, route_slots 4 (Sun and Sat 09:00–12:00), bookings 0, call_logs 0, dispatches 0, activity_logs 17, shopify_tokens 1.

Migration tracking: `d1_migrations` lists 001, 002 and 003 only. **004 was applied manually** (the table exists). `order_assignments` has **no migration file** in the repo; it exists only in the live DB and in `backup-before-production-fix.sql`.

### Schema constraints that affect the roadmap

`sales_order_workflows` (live CHECK constraints):
- `contact_status ∈ {not_contacted, answered, no_answer, busy, wrong_number, customer_confirmed, customer_declined}`. The required outcomes "Call back later" and "Needs modification" are **not allowed**, and "Cancelled" only maps to `customer_declined`.
- `shipping_method ∈ {NULL, standard_free, local_route}`. The handover's names (`standard` / `local_scheduled`) differ.
- `stage ∈ {stock_check, ready_to_contact, customer_contacted, awaiting_customer_date, delivery_scheduled}`. There is no stage for cancelled, awaiting shipping choice, or standard shipping.
- There are no columns for callback time, contacting employee, or contact timestamp.

Other booking constraints:
- `delivery_call_logs.booking_id` is `NOT NULL`, so the table is tied to an existing booking and **cannot hold pre-booking sales calls**.
- `delivery_bookings` has `UNIQUE(shop_domain, shopify_order_id)`, so an order can have only one booking row ever. Rescheduling or re-booking after a cancel must `UPDATE` that row; the update triggers re-check validity and capacity.

## 5. Role permissions (live)

- **admin**: all 17
- **supervisor**: employees.view, orders.view, orders.reassign, orders.sales_update, orders.inventory_update, transfers.manage, pickup.manage, delivery.schedule.view, delivery.booking.manage, dispatch.manage, activity_logs.view
- **sales**: orders.view, orders.claim, orders.sales_update, delivery.schedule.view, delivery.booking.manage
- **delivery_manager**: orders.view, delivery.schedule.view, delivery.schedule.manage, delivery.booking.manage, dispatch.manage
- **warehouse**: orders.view, orders.inventory_update, transfers.manage
- **branch_staff**: orders.view, orders.inventory_update, pickup.manage, transfers.manage
- **driver**: driver.jobs.view, driver.jobs.update

## 6. Deployment state

- Wrangler 4.166.0, OAuth-logged-in. The login has access to **3 Cloudflare accounts** and `wrangler.jsonc` has no `account_id`.
- The current production version is **`f8938631-2720-43ce-a183-d7acda27a099`** (2026-11-17 18:32 UTC). It is newer than `312c3aaa…` from the handover.
- Local `src/index.js` was last modified 2026-11-17 18:11 UTC, before that deploy. Unauthenticated probes of every route return 401, and unknown routes return 404. Local source and production appear to match.
- The App Home extension's deployed version was not verified (that needs Shopify CLI `app versions list`).

## 7. Feature status

| Feature | Status |
|---|---|
| Shopify auth, employee identity, pending registration | Implemented; owner-confirmed working |
| Token exchange + encrypted offline tokens | Implemented |
| Orders dashboard (search, filters, pagination, details) | Implemented; owner-confirmed |
| Claim / assign / reassign | Implemented; owner-confirmed UI |
| Employee management page | Implemented |
| Routes / areas / route schedule admin | Implemented (`DeliveryPage.jsx`) |
| Legacy governorate schedule | Implemented (kept for compatibility) |
| Phase 1 manual stock check | Implemented; owner-confirmed (2 workflow rows live) |
| Phase 2 customer contact | **Backend live** (DB + Worker `9525dc29`); UI extension not yet deployed (see §10) |
| Phase 3 shipping method | Not implemented |
| Phase 4 booking (availability, create, cancel) | DB and triggers exist; **no API or UI** |
| Phase 5 Shopify tags/metafields | Not implemented. **Blocked by scopes**: the token has only `read_orders`, and `write_orders` is needed |
| Phase 6 supervisor dashboard | Not implemented |
| Delivery page tabs "Bookings", "Customer calls", "Dispatch" | "Coming soon" placeholders |

## 8. Bugs and risks

1. **Workflow endpoints ignore permissions and ownership.** `GET/POST /api/orders/workflow` require only an active employee. Any role, including driver or warehouse, can save a stock check on any order, including orders assigned to someone else. The handover requires backend ownership enforcement.
2. **The stock-check POST can regress later stages.** Re-saving forces `stage` back to `ready_to_contact`/`stock_check`. This is harmless now but will reset contact and shipping progress once those phases exist.
3. **Workflow `orderId` is not format-validated.** Assignment endpoints require `gid://shopify/Order/<n>`; workflow endpoints accept any string up to 128 characters.
4. **The "Dispatch – Assign deliveries to drivers" tab conflicts with the Shipday rule.** It is only a placeholder; it should be removed or relabelled so nobody builds it.
5. **The temporary `/api/admin/shopify-connection-test` endpoint is still live** (admin-only, read-only).
6. **There is no git history.** The repo has zero commits, so nothing can be rolled back.
7. **`delivery-api/backup-before-production-fix.sql` is a full DB dump** (employee records and encrypted tokens) and **is not in `.gitignore`**. It must not be committed.
8. Stray empty files (`(y)`, `shopify`, `type`, `delivery-api/node`, `npx`, `powershell`, `cloudflared`, `type`) were left by mistyped shell commands. They are harmless and safe to delete later.
9. Migration 004 and `order_assignments` are not tracked in `d1_migrations`, so `wrangler d1 migrations apply` could try to re-run 004. It uses `IF NOT EXISTS`, so this is harmless, but tracking is inconsistent.
10. The Wrangler login has access to 3 accounts and the config pins none. Add `account_id` to avoid deploying to the wrong account.
11. There is only one employee (the admin), so the sales-role flows cannot be tested end to end until a sales employee is activated.
12. CORS is `*`. This is acceptable because every endpoint needs a signed Shopify token, but it is noted.

## 9. Recommended next steps

1. Make an initial git commit, after adding `backup-*.sql` to `.gitignore`.
2. Phase 2 (customer contact) with an additive migration 005. Needs owner approval (see the chat for options).
3. Fix the workflow authorization (permission plus ownership) and the stage regression together with Phase 2.
4. Phase 3 and 4: shipping choice, then booking endpoints (availability, book, cancel/reschedule) that reuse the triggers.
5. Phase 5: add `write_orders` scope (`shopify app deploy` plus merchant re-consent), then tags/metafields with retry logging.
6. Phase 6: supervisor view. Phase 7: multi-role testing.

## 10. Phase 2 — Customer contact (2026-11-22, local only)

Owner decisions: rebuild `sales_order_workflows` with superset CHECKs; enforce ownership (owner or `orders.reassign`).

**Files changed**
- `delivery-api/migrations/005_sales_customer_contact.sql` (new). Rebuilds `sales_order_workflows`. Every old value is still valid and rows, ids and timestamps are preserved. Adds `contact_attempts`, `last_contacted_by_employee_id`, `last_contacted_at`, `callback_at`, `shipping_method_set_by_employee_id`, `shipping_method_set_at`. Adds the new stages `awaiting_callback`, `needs_modification`, `awaiting_shipping_method`, `standard_shipping`, `cancelled`. Creates the `sales_contact_logs` history table.
- `delivery-api/src/index.js`: the workflow routes moved into `handleSalesWorkflow`. New endpoint `POST /api/orders/workflow/contact`.
- `extensions/app-home/src/pages/HomePage.jsx`: new Customer contact section (bilingual labels), callback picker, contact history and stage badge. The UI now hides stock and contact actions when the employee cannot work the order. Also fixes the display of D1 UTC timestamps, which were shown as local time.

**API**
- `GET /api/orders/workflow?orderId=gid` now requires `orders.view` and returns `{ workflow, contactLogs }`.
- `POST /api/orders/workflow` (stock check) now requires `orders.sales_update` plus ownership, validates the gid format, no longer regresses later stages, and is locked once shipping is chosen or the order is cancelled.
- `POST /api/orders/workflow/contact` takes `{ orderId, outcome, notes?, callbackAt? }`:

| outcome | next stage | rules |
|---|---|---|
| `customer_confirmed` | `awaiting_shipping_method` | clears callback |
| `no_answer` | `awaiting_callback` | callback optional |
| `callback` | `awaiting_callback` | callback required, future, ≤ 60 days |
| `needs_modification` | `needs_modification` | notes required, callback optional |
| `customer_cancelled` | `cancelled` | notes required; the Shopify order is not changed |

Contact is allowed only when stock is `available` and the stage is in {ready_to_contact, customer_contacted, awaiting_callback, needs_modification, awaiting_shipping_method, cancelled}. An optimistic-concurrency guard returns 409 if two people save at once. Each save writes `activity_logs` (`sales.contact`).

**Tests (local D1 plus a local Worker with a throwaway secret):** the migration preserved rows, old values stay valid, invalid values are rejected, FK check is clean, and 004 stays idempotent. All 22 endpoint tests passed (ownership, validation, transitions, history, no stage regression, Phase 1 unchanged). The stale-update guard was also verified.

**Not yet done:** the production D1 migration, the Worker deploy and the Shopify extension deploy, all pending owner approval. Then a manual UI test in Shopify Admin.

**Production rollout (2026-11-22):**
- Time Travel bookmark taken before the change: `00000084-00000000-0000512b-a0f94d5cff054ed0099f893843b9bc3d`.
- Backups: `delivery-api/backup-sales_order_workflows-2026-11-22.sql` and `delivery-api/backup-full-before-005-2026-11-22.sql` (gitignored).
- Migration 005 applied remotely. 2 rows (ids 1 and 4) preserved, FK check clean, booking triggers intact.
- Worker deployed as version `9525dc29-767e-4802-95eb-511c38e5dbb1`; the previous version was `f8938631`.
- Rollback: `wrangler rollback f8938631-2720-43ce-a183-d7acda27a099`. The old Worker still runs against the new schema.
- Remaining: `npm run deploy` (Shopify app deploy) to publish the HomePage UI, then a manual test in Shopify Admin.
- Tooling note: the cached `npx wrangler` lacks the Windows `workerd`/esbuild binaries, so `--file` and `deploy` crash with it. Install wrangler as a devDependency in `delivery-api`.
