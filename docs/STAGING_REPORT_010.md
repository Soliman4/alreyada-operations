# Staging report: release 010 (Nile P0)

**Date:** 2 Dec 2026 · **Production:** unchanged (Worker `9b995cef`, migrations 001–009, app not deployed).

## Project direction (owner, 2 Dec 2026)
Nile App is built **inside the existing Alreyada Operations Shopify app**, with the same app identity, installation and production connection. There is no new or staging Shopify app. New work is tested with **Local Preview** against the **staging Worker** and synthetic test data. Releases go to the existing app only, after explicit owner approval.

## Environment
| Item | Value |
|---|---|
| Worker | `alreyada-delivery-api-staging`, version `d1032f9f` (010 code) |
| Database | D1 `alreyada-delivery-db-staging`: migrations 001–010 recorded, nothing pending |
| Data | Synthetic fixtures only (`delivery-api/test/schema/staging-fixtures.sql`). See the details below this table. |
| Signing key | A staging-only test key, generated locally, never printed or committed. It stays in the Local Preview server and never reaches browser code. |
| Local Preview | `delivery-api/test/preview/server.mjs`. See the details below this table. |

**Fixtures:**
- a fake shop;
- 9 fake staff covering every existing role, plus one suspended account;
- a route with 7 days and slots;
- 3 orders;
- 1 GDL booking, 1 stage event and 1 activity row.

**Local Preview:**
- It serves the real built App Home bundle (`npx shopify app build`) with Shopify's Polaris web components.
- Its API is pinned to the staging Worker.
- Launch it with the `local-preview-staging` entry in `.claude/launch.json`.

## Results
| Step | What was run | Result |
|---|---|---|
| Baseline (old code, before 010) | `test/staging-verify.mjs pre010` against the deployed Worker | **18/18** |
| Backup | `d1 export` of staging and a Time Travel bookmark | done |
| Apply 010 | migration file and `d1_migrations` row | roles 7→12, permissions 19→38, grants 51→140; employees, logs, workflows and bookings unchanged |
| New Worker | `wrangler deploy --env staging` | health connected |
| After 010 | `staging-verify.mjs post010` | **29/29**. Covers the five new roles (below), existing roles, the order workflows, the booking, the stage events, the activity history, the suspended account, the 401 responses, and that the outbox is empty. |
| Rollback guard | `rollback-010.sql` while an employee holds a new role | refused with **no change** |
| Rollback | Worker back to the old code, employee reassigned, `rollback-010.sql` | counts back to 7 / 19 / 51; old behaviour **18/18** |
| Re-apply | 010 again and the new Worker again | 12 / 38 / 140; **29/29** |
| Local Preview, role picker | Team page as Admin, then open an employee, change the role to Finance and save | picker lists **12 roles** (7 existing + 5 new); the save is stored on staging (`finance`); the Arabic label shows «المالية» |
| Local Preview, enforcement | open Team as the Finance employee; direct API call with that employee's token | the UI shows "Team management is available to admins only"; the server answers **403** and logs `permission.rejected` with the actor (Fixture Role Test), `employees.manage` and the path |
| Local Preview, existing screens | My Work, Delivery and Settings in English and Arabic (right-to-left) | render without errors. My Work lists the fixture orders; the Delivery calendar shows the fixture route (0/3 booked each day). |
| Local regression | `npm test` | **235/235** |

**What the five new roles were checked for (after 010):**
- each new role can be assigned and gets exactly its matrix permissions;
- Finance gets 403 on employee and route management;
- only Finance holds `refunds.record`; Admin has neither `refunds.record` nor `finance.collect`;
- a refused action is logged once, with the actor, the permission and the path; allowed actions are not logged.

## Finding fixed in the runbook
Cloudflare ties secrets to each Worker version. In the first rollback drill, the target was a version uploaded before the secrets were set, and every authenticated call returned 401. Rolling back to the newer "Secret Change" version of the same old code fixed it.

The production rollback target `9b995cef` already carries the live secrets. The runbook (`delivery-api/ops/release-010.md` §7) says how to pick the right target if a secret changes later.

## Not covered by Local Preview
Local Preview runs the real app code outside Shopify Admin. Three things only Shopify Admin provides are checked on release day, right after approval (runbook §6):
- the Admin sidebar navigation;
- real Shopify session tokens;
- loading inside the Admin frame.

Orders pages that read live Shopify data don't load with the fake shop. They are covered by the local suite against mock Shopify.

## Known limitations (unchanged by this release)
- Refusals inside `engine.js` order-step transitions are not logged yet (P1).
- `outbox` and `idempotency_keys` exist but nothing writes to them. Customer messaging and external-system queues stay disabled.
- The "own items only" matrix rules are enforced when the features that use the new keys ship (P1–P3). No endpoint checks a new key yet.
