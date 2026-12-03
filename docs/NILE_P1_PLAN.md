# Nile App: Phase 1 plan and status

Branch `nile-p1-impl`, from `nile-p0` (`713c366`, PR #1).

**Updated:** 3 Dec 2026.

**Inputs:**
- the master brief;
- `docs/NILE_APP_AUDIT.md`, whose §5 is the original P1 scope;
- the prototype (Nile App 0.5.0);
- the Owner Report & How-To;
- the live code.

**Not available in this session:**
- the handoff `docs/01–08`, `spec/` and `tests/`. Where they would decide something, the audit's recorded decisions were used, and nothing was invented;
- an earlier `NILE_P1_PLAN.md`. None was supplied, so this file starts the record.

**Production:** unchanged. Release pack: `delivery-api/ops/release-011.md`.

## 1. Decisions applied (approved, from the brief and the audit)
| Decision | How P1 applies it |
|---|---|
| Retention Arabic name is «الاحتفاظ بالعملاء» | Migration 011 UPDATE; migration 010 is not edited; App Home label updated |
| Holidays entered by hand in Settings: name, start, end; multi-day (Eid); Cairo timezone | `ops_holidays` table and the Settings card; the SLA clock skips every holiday day |
| Delay tickets during Preview: indicators only | `delay` object on orders, board and My Work. No ticket table, no queue, no escalation. `tickets.delay.mode` is fixed at `indicators` and cannot be set through the API |
| C3: keep the 9-item checklist | Unchanged. An exception never edits the list; it allows one confirmation with named items missing |
| C4: SLA values stay as live | 30 min / same day / 2 h, unchanged; only the clock became holiday-aware |
| C8 / C9: supervisor acts as team leader; approver ≠ requester | `approvals.decide`, from 010 (admin, supervisor). Self-approval is refused in the Worker **and** by a CHECK in 011 |
| Permission matrix from 010 | Unchanged. 011 adds no roles and no grants |

## 2. P1 items
| # | Item | Status | Where |
|---|---|---|---|
| 1 | Editable SLA working hours | Done. Already editable (`ops.hours`). Now covered by the change log and tests | Settings › Operations |
| 2 | Manual holiday management | Done | `/api/settings/holidays`, Settings › Holidays |
| 3 | Holiday-aware SLA | Done | `workingDeadline` in `engine.js` |
| 4 | Long holidays | Done. The clock's loop limit went from 40 to 400 days; a 31-day holiday is tested | `engine.js` |
| 5 | Settings change log screen | Done. Reads the existing `activity_logs` (`settings.*`) with before / after / who / when | `/api/settings/changes`, Settings |
| 6 | Order journey source tracking | Done (derived): employee / Shopify / system per stage. Odoo and carrier sources wait for P2 / P3 | Order page › Journey |
| 7 | Overall order status | Done (derived): open / closed / cancelled / returning | Order page badge, board, My Work |
| 8 | Delay indicators during Preview | Done, indicators only | Board, My Work, order page |
| 9 | Confirmation exception approvals | Done | `/api/approvals`, order page, My Work |
| 10 | Requester cannot approve own exception | Done. Worker 403 (logged with the reason) + DB CHECK | Tests §5 |
| 11 | My Work summary counts | Done: assigned, overdue, due soon, high priority, approvals. Tickets stay `null` until P2 | My Work |
| 12 | Manager Dashboard | Done: 9 KPIs (returns "—" until P3), 9 stage columns, search, method filter, SLA split, workload | `/board` |

## 3. P0 audit findings
| # | Finding | Resolution |
|---|---|---|
| 1 | `idempotency_keys` lets duplicates through when `employee_id` is NULL | Migration 011: unique index on `COALESCE(employee_id, 0)`. The Worker now uses the table: `Idempotency-Key` on approvals, holidays and confirmation. Same key + same body replays the stored answer; same key + different body → 409; 5xx answers are not stored |
| 2 | Refused-action log volume | The same refusal (actor + target + path + method + reason) within 60 s increments `repeats` on the existing row. Distinct refusals still get their own row |
| 3 | `engine.js` refusals not logged | Every 403 from the engine router is logged with its reason. `requirePermissionFromAuth` (5 handler checks) logs too |
| 4 | Empty root files `(y)`, `shopify`, `type` | Investigated: 0 bytes, present since the baseline import on 22 Nov, referenced by nothing (the npm script `shopify` runs the CLI, not this file). Same pattern as the 5 stray files P0 removed. **Not removed**, per the brief; recommend deleting them in a separate commit once the owner agrees |
| 5 | Retention label | Migration 011 (above) |

## 4. Tests
`cd delivery-api && npm test` runs 5 suites on a fresh local D1, mock Shopify and the real Worker:

| Suite | Checks |
|---|---|
| acceptance | 59 |
| enhancements | 69 |
| phase1 | 55 |
| nile010 | 52 |
| **nile011 (new)** | **87** |

**nile011 covers:**
- the migration: re-runnable, constraints;
- holidays: validation, overlap, 31-day holidays, the SLA clock, permissions;
- the change log;
- the exception lifecycle: request → decide → use;
- refused self-approval, in the Worker and the DB;
- withdrawing a request;
- idempotency: replay and conflict;
- refusal dedupe, and engine and handler refusal logging;
- the board: KPIs, columns, search, filter;
- the My Work summary;
- indicators-only (no tickets, empty outbox);
- rollback-011 and re-apply.

**App Home:**
- an esbuild bundle of the extension (syntax and imports);
- a bilingual check: every Arabic / English label pair in the changed screens is present and in the right language.

**Not done here:**
- rendering in real Polaris inside Shopify Admin at desktop, tablet and phone widths. Do it on staging Local Preview before release (release-011 §6).

## 5. Next (needs owner input)
- **Release 010, then 011:** each needs approval (release packs in `delivery-api/ops/`).
- **Delete the three empty root files:** say yes and it is one commit.
- **The handoff `docs/04-permissions.md` and `spec/order-journey-spec.md`:** needed before P2 widens the journey (Odoo stages) and before any new permission key is used.
- **P2 (stock and warehouse preparation):** stock coordination, supplier ETA, alternatives, preparation, packing and transfers. Odoo stays manual (C1).
