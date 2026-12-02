# Release 010 (Nile P0): production release pack

**Status:** verified on the staging Worker, the staging D1 and Local Preview on 2 Dec 2026 (docs/STAGING_REPORT_010.md). **Waiting for owner approval. Nothing here has been run on production.**
Order (unchanged): backup → database migration → verification → Worker → Shopify app.
Run every command from `delivery-api/`. The Cloudflare account is pinned in `wrangler.jsonc`.

## 0. Exact files in this release
| File | SHA-256 |
|---|---|
| `migrations/010_nile_roles_permissions.sql` (migration, 111 lines, additive only) | `7113a6b8854af6a47b2f1b2a62a97bdd98481a38e7e4d2cc64b0bee21a157276` |
| `ops/rollback-010.sql` (rollback, 35 lines) | `fa75a1f367ee690c861a2424726cdb61cd0dcb59ccf52ecf5637ad9a66b6ee2d` |

Check that the hashes match before running anything:
```powershell
Get-FileHash migrations\010_nile_roles_permissions.sql, ops\rollback-010.sql -Algorithm SHA256
```

**Migration** (no DROP, UPDATE or DELETE):
- adds roles: retention, purchasing, finance, sales_manager, after_sales;
- adds 19 permission keys and grants them per Nile docs/04;
- creates empty `idempotency_keys` and `outbox` tables;
- adds one index on `activity_logs`.

**Rollback:**
- a guard first refuses, with no change, while any employee holds a new role;
- then it removes only what 010 added and deletes the `d1_migrations` row for 010.

**Worker** (`src/index.js`): a refused permission check (403) writes `permission.rejected` to `activity_logs`. Responses are unchanged.

**Shopify app**: the **existing** Alreyada Operations app (`shopify.app.toml`, client ID `460e572f…`). The only change is the five new role labels in the role picker (`extensions/app-home/src/lib/i18n.js`). No new app, and no change to the app's identity, scopes, webhooks or URLs.

## 1. Before starting
1. **Record the live Worker version**, the rollback target, which is `9b995cef-d159-4fed-ba85-1803f45d08fd` today:
   ```powershell
   npx wrangler deployments status
   ```
2. **Run the regression suite.** It must print 4 PASS lines (235 checks):
   ```powershell
   npm test
   ```

## 2. Fresh production backup (read-only)
```powershell
$stamp = Get-Date -Format "yyyy-MM-dd-HHmm"
npx wrangler d1 export alreyada-delivery-db --remote --output "backup-full-before-010-$stamp.sql"
Copy-Item "backup-full-before-010-$stamp.sql" "$env:USERPROFILE\Documents\Alreyada-Backups\"
npx wrangler d1 time-travel info alreyada-delivery-db
```
- Write down the Time Travel bookmark.
- The backup contains customer data. `backup-*.sql` is git-ignored: never commit it.

## 3. Dry run on a local copy of that backup
```powershell
cd test
$W = "..\node_modules\wrangler\bin\wrangler.js"
$A = @('d1', 'execute', 'localtest-db', '--local', '--config', 'wrangler.test.jsonc', '--persist-to', '..\.state\dry010')
node $W @A --file "..\backup-full-before-010-$stamp.sql" -y
node $W @A --file ..\migrations\010_nile_roles_permissions.sql -y
node $W @A --file ..\ops\rollback-010.sql -y
node $W @A --file ..\migrations\010_nile_roles_permissions.sql -y
# counts: node $W @A --command "<count query from §5>"
cd ..; Remove-Item -Recurse -Force .state\dry010
```
Run the count query from §5 after each step:
- after 010: +5 roles, +19 permissions, +89 grants, everything else equal;
- after the rollback: the exact starting counts.

## 4. Apply to production (needs owner approval)
```powershell
npx wrangler d1 execute alreyada-delivery-db --remote --file migrations/010_nile_roles_permissions.sql
npx wrangler d1 execute alreyada-delivery-db --remote --command "INSERT INTO d1_migrations (name) SELECT '010_nile_roles_permissions.sql' WHERE NOT EXISTS (SELECT 1 FROM d1_migrations WHERE name = '010_nile_roles_permissions.sql')"
npx wrangler d1 migrations list alreyada-delivery-db --remote     # must say: No migrations to apply
```

## 5. Verification queries (before and after; run with `--remote --command`)
```sql
-- Counts: after 010 = before + (5 roles, 19 permissions, 89 grants); every other number equal
SELECT (SELECT COUNT(*) FROM roles) roles, (SELECT COUNT(*) FROM permissions) perms,
       (SELECT COUNT(*) FROM role_permissions) grants, (SELECT COUNT(*) FROM employees) emps,
       (SELECT COUNT(*) FROM activity_logs) logs, (SELECT COUNT(*) FROM sales_order_workflows) wfs,
       (SELECT COUNT(*) FROM delivery_bookings) bookings, (SELECT COUNT(*) FROM order_stage_events) events;
-- Only finance may record refunds or confirm collection → 'finance' only
SELECT p.code, r.code FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
  JOIN permissions p ON p.id = rp.permission_id WHERE p.code IN ('refunds.record', 'finance.collect');
-- New tables exist and are empty → 0, 0
SELECT (SELECT COUNT(*) FROM outbox) outbox, (SELECT COUNT(*) FROM idempotency_keys) idem;
-- Every employee keeps their role → same list as before
SELECT e.id, r.code FROM employees e LEFT JOIN roles r ON r.id = e.role_id ORDER BY e.id;
-- Tracking → last row is 010
SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 2;
```

## 6. Worker, then Shopify app (needs owner approval)
```powershell
npx wrangler deploy
npx wrangler deployments status          # note the new version ID
curl.exe -s https://alreyada-delivery-api.alreadydeliveryeg.workers.dev/health
```
Then, from the repository root:
```powershell
npx shopify app deploy --config shopify.app.toml --allow-updates
```
**Checks after both:**
- the app opens in Admin;
- Team → role picker lists 12 roles;
- one 403 adds exactly one `permission.rejected` row:
  ```sql
  SELECT * FROM activity_logs WHERE action = 'permission.rejected' ORDER BY id DESC LIMIT 3;
  ```

## 7. Rollback (reverse order)
1. **Shopify app:** release the previous app version in the Partner / Dev Dashboard (Versions → previous → Release).
2. **Worker:**
   ```powershell
   npx wrangler rollback 9b995cef-d159-4fed-ba85-1803f45d08fd --message "Rollback 010"
   ```
   **Secrets are tied to versions.** The rollback target must carry today's secrets. Found on staging: rolling back to a version uploaded before a `secret put` gives 401 on every call. If any secret changed after the release, roll back to the newest *Secret Change* version of the old code, using `npx wrangler versions list`.
3. **Reassign new roles:** move anyone who holds a new role back to an old one. This query must return no rows:
   ```sql
   SELECT e.id, r.code FROM employees e JOIN roles r ON r.id = e.role_id
   WHERE r.code IN ('retention','purchasing','finance','sales_manager','after_sales');
   ```
4. **Database:**
   ```powershell
   npx wrangler d1 execute alreyada-delivery-db --remote --file ops/rollback-010.sql
   ```
   Re-run §5: the counts must equal the "before" numbers. The rollback keeps the `permission.rejected` rows; they are history.
5. **Last resort:**
   ```powershell
   npx wrangler d1 time-travel restore alreyada-delivery-db --bookmark=<bookmark from §2>
   ```
   This restores the whole database to that moment and loses anything written since.

## Known limitations (stay as they are in this release)
- Refusals inside `engine.js` order-step transitions are **not** logged yet. That is planned for P1.
- `outbox` and `idempotency_keys` are created but **nothing writes to them**. Customer messaging and external-system queues stay **disabled**.
- The "own items only" (○) rules of the matrix are not enforced yet. They are not needed until the features that use the new keys ship (P1–P3). Today no endpoint checks a new key.
- The unpaid pickup supervisor override is kept (owner decision), although Nile docs/04 says "never".
