# Release 011 (Nile P1): production release pack

**Status:** built and tested locally (`npm test`: 5 suites). **Not run on staging or production.** Waiting for owner approval.
**Prerequisite:** release 010 is live (011 adds an index on the 010 table `idempotency_keys`). If 011 is run on a database without 010 it stops with `no such table: main.idempotency_keys` and changes nothing (checked locally).
**Staging first:** `ops/staging-011.ps1` (checks only by default; `-Execute` releases to staging). It is rehearsed locally by `node test/staging-dryrun.mjs`.
Order (unchanged): backup → dry run → database migration → verification → Worker → Shopify app.
Run every command from `delivery-api/`.

## 0. Exact files
| File | SHA-256 |
|---|---|
| `migrations/011_nile_p1_holidays_approvals.sql` (71 lines) | `019b687b32bcf7528125e37d05b1c9001735be92f6177ccb0945b1ddf818dec8` |
| `ops/rollback-011.sql` (21 lines) | `c39b7bbce5068755c33923820f37f66cca15d913b4acea1653eab5101c280ede` |

```powershell
Get-FileHash migrations\011_nile_p1_holidays_approvals.sql, ops\rollback-011.sql -Algorithm SHA256
```

**Migration** (no DROP or DELETE; one approved UPDATE):
- corrects the Retention role label to «الاحتفاظ بالعملاء» (owner decision; 010 is not edited);
- creates `ops_holidays` and `approval_requests` (empty);
- adds a unique index on `idempotency_keys (shop_domain, COALESCE(employee_id, 0), idem_key)`;
- adds an index on `activity_logs (actor_employee_id, action, created_at)`.

Re-running the file is safe. It adds no role, permission or grant.

**Rollback:** drops the two new tables and the two new indexes, restores the old label exactly, and deletes the `d1_migrations` row. It does not touch roles, grants, employees, orders or `activity_logs`.

**Worker** (`src/index.js`, `src/engine.js`):
- holiday-aware SLA clock;
- new endpoints: `/api/settings/holidays`, `/api/settings/changes`, `/api/approvals`, `/api/board`;
- My Work `summary`;
- order status, journey source and delay indicators (indicators only: no tickets, nothing queued);
- confirmation exceptions;
- Idempotency-Key support;
- refusal logging: deduplicated, and now also covers `engine.js` and handler checks.

Existing responses keep every field they had; new fields are added.

**Environment guards** (`src/env-guards.js`):
- **Client ID:** the Worker reads `SHOPIFY_CLIENT_ID` from its environment for the session-token audience and the token exchange.
  - It no longer uses a constant in the code.
  - Production sets the same value (`460e572f…`) in `wrangler.jsonc` and falls back to it, so production behaviour does not change.
  - On staging (`APP_ENV=staging`), the production client ID is refused.
- **Scheduled job:** it does nothing on staging. Staging also has no cron trigger.

**Shopify app:** the **existing** app (`shopify.app.toml`, client ID `460e572f…`). This adds:
- the page `/board` and one sidebar link;
- My Work tiles and approvals;
- holidays and the change log in Settings;
- the exception flow and journey on the order page.

No change to scopes, webhooks, URLs or checkout extensions.

## 1. Before starting
1. `npx wrangler deployments status`: write down the live version. It is the rollback target.
2. `npm test`: it must print 5 PASS lines.
3. Confirm 010 is applied and **011 is the only pending migration**:
   ```powershell
   npx wrangler d1 migrations list alreyada-delivery-db --remote
   npx wrangler d1 execute alreyada-delivery-db --remote --command "SELECT name FROM d1_migrations WHERE name='010_nile_roles_permissions.sql'"
   ```
   **Stop** if anything other than `011_nile_p1_holidays_approvals.sql` is listed. For example, `alreyada-fulfillment-migration-001.sql` would be pending if it was never recorded. `migrations apply` runs every pending file.

## 2. Backup (read-only)
```powershell
$stamp = Get-Date -Format "yyyy-MM-dd-HHmm"
npx wrangler d1 export alreyada-delivery-db --remote --output "backup-full-before-011-$stamp.sql"
Copy-Item "backup-full-before-011-$stamp.sql" "$env:USERPROFILE\Documents\Alreyada-Backups\"
npx wrangler d1 time-travel info alreyada-delivery-db      # write down the bookmark
```

## 3. Dry run on a local copy of that backup
```powershell
cd test
$W = "..\node_modules\wrangler\bin\wrangler.js"
$A = @('d1', 'execute', 'localtest-db', '--local', '--config', 'wrangler.test.jsonc', '--persist-to', '..\.state\dry011')
node $W @A --file "..\backup-full-before-011-$stamp.sql" -y
node $W @A --file ..\migrations\011_nile_p1_holidays_approvals.sql -y
node $W @A --file ..\migrations\011_nile_p1_holidays_approvals.sql -y   # must succeed again
node $W @A --file ..\ops\rollback-011.sql -y
node $W @A --file ..\migrations\011_nile_p1_holidays_approvals.sql -y
cd ..; Remove-Item -Recurse -Force .state\dry011
```
Run the §5 queries after each step:
- after 011, the counts equal the "before" numbers;
- the duplicate check returns no rows.

If the duplicate check finds rows, stop. It would mean `idempotency_keys` holds duplicates, and the unique index would fail. It is empty in production today, because nothing wrote to it before P1.

## 4. Apply to production (needs owner approval)
Use the official migration workflow. It records 011 in `d1_migrations` by itself.
```powershell
npx wrangler d1 migrations list alreyada-delivery-db --remote     # again: ONLY 011 may be listed
npx wrangler d1 migrations apply alreyada-delivery-db --remote    # answer the prompt yourself
npx wrangler d1 migrations list alreyada-delivery-db --remote     # must say: No migrations to apply
```
Run `apply` only in an interactive terminal. In a non-interactive context, wrangler answers its own "continue?" prompt with yes.

## 5. Verification queries (before and after)
```sql
-- Counts: identical before and after 011
SELECT (SELECT COUNT(*) FROM roles) roles, (SELECT COUNT(*) FROM permissions) perms,
       (SELECT COUNT(*) FROM role_permissions) grants, (SELECT COUNT(*) FROM employees) emps,
       (SELECT COUNT(*) FROM activity_logs) logs, (SELECT COUNT(*) FROM sales_order_workflows) wfs,
       (SELECT COUNT(*) FROM delivery_bookings) bookings, (SELECT COUNT(*) FROM order_stage_events) events;
-- Retention label → الاحتفاظ بالعملاء
SELECT code, name_ar, name_en FROM roles WHERE code = 'retention';
-- New tables exist and are empty → 0, 0
SELECT (SELECT COUNT(*) FROM ops_holidays) holidays, (SELECT COUNT(*) FROM approval_requests) approvals;
-- Duplicate idempotency keys (must be none before creating the index)
SELECT shop_domain, COALESCE(employee_id, 0) emp, idem_key, COUNT(*) n FROM idempotency_keys GROUP BY 1, 2, 3 HAVING n > 1;
-- Indexes present → 4 rows
SELECT name FROM sqlite_master WHERE name IN ('uq_idempotency_keys_actor','idx_activity_logs_actor_action_created','uq_approval_requests_open','idx_ops_holidays_shop_dates');
-- Tracking → last row is 011
SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 2;
```

## 6. Worker, then Shopify app (needs owner approval)
```powershell
npx wrangler deploy
npx wrangler deployments status
curl.exe -s https://alreyada-delivery-api.alreadydeliveryeg.workers.dev/health
```
Then, from the repository root:
```powershell
npx shopify app deploy --config shopify.app.toml --allow-updates
```

**Checks inside Shopify Admin (owner or admin):**
1. **Sidebar:** "لوحة المدير · Manager board" opens and the KPI numbers load. Sales staff see the "for admins, supervisors and the sales manager" notice.
2. **Settings › Holidays:** add a test holiday for next month, then delete it. Both changes appear in the Settings change log with your name.
3. **My Work:** the five summary tiles show.
4. **Exception flow on a real order:**
   - the agent leaves one checklist item unticked and requests an exception;
   - the supervisor sees it in My Work, and has no Decide button on their own requests;
   - after approval, the agent can confirm.
5. **Language:** switch Arabic ↔ English on each new screen. Check a phone width too.
6. **Refused actions:** one refused action adds one `permission.rejected` row, and four quick retries still add one row:
   ```sql
   SELECT id, entity_id, metadata_json FROM activity_logs WHERE action = 'permission.rejected' ORDER BY id DESC LIMIT 5;
   ```

## 7. Rollback (reverse order)
1. **Shopify app:** in the Dev Dashboard, open Versions, choose the previous version and Release it.
2. **Worker:**
   ```powershell
   npx wrangler rollback <version from §1> --message "Rollback 011"
   ```
   The target must carry today's secrets (see release-010 §7).
3. **Keep the data entered since the release:**
   ```powershell
   npx wrangler d1 execute alreyada-delivery-db --remote --command "SELECT * FROM ops_holidays" --json > holidays-before-rollback-011.json
   npx wrangler d1 execute alreyada-delivery-db --remote --command "SELECT * FROM approval_requests" --json > approvals-before-rollback-011.json
   ```
4. **Database:**
   ```powershell
   npx wrangler d1 execute alreyada-delivery-db --remote --file ops/rollback-011.sql
   ```
   Re-run §5. The counts must equal the "before" numbers, and the label is back to the 010 value.
5. **Last resort:**
   ```powershell
   npx wrangler d1 time-travel restore alreyada-delivery-db --bookmark=<bookmark from §2>
   ```

## Known limitations (stay as they are in this release)
- **Delays are indicators only** (owner decision): nothing creates tickets or escalates.
- **The Settings page itself** still needs `integrations.manage` or `orders.reassign` to open (unchanged).
  - Holidays and the change log can be read with `settings.view` through the API.
  - Changing anything still needs `integrations.manage` (admin only).
- **Journey source** is derived from the existing stage history:
  - employee, Shopify (webhook or poll), or system;
  - Odoo and carrier sources come when those integrations are verified (P2/P3).
- **The manager board** reads up to 2,000 open orders. Search narrows it.
- **Return requests** show "—" until Phase 3.
- **Tickets in My Work** show nothing until Phase 2.
- **Staging client ID:** staging uses the placeholder `staging-placeholder-not-a-shopify-app` until a real staging Shopify app client ID exists. That needs a separate Shopify app, which needs an owner decision. Local Preview and `staging-verify` sign their test tokens for this placeholder.
- **Not checked yet in real Polaris inside Shopify Admin.** The local check was a bundle build plus a bilingual label check; this was not rendered. Do it on staging Local Preview or right after release (§6).
