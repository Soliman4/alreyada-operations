// Nile P0 · migration 010: new roles, docs/04 permission keys, refused-action log,
// idempotency/outbox tables, and the rollback script. Local only.
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { localSql, localSqlFile } from "./local-sql.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const BASE = "http://127.0.0.1:8799";
const SHOP = "alreyada-checkout-test.myshopify.com";
const SECRET = "local-test-secret-only";
const STATE = process.env.STATE;
const sql = q => localSql(STATE, q);
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(sub) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ iss: `https://${SHOP}/admin`, dest: `https://${SHOP}`, aud: "460e572f3a8fa90fd5a5885e4077c2f5", sub, exp: now + 300, nbf: now - 5 });
  return `${h}.${p}.${crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url")}`;
}
async function api(sub, method, p, body) {
  const r = await fetch(BASE + p, { method, headers: { Authorization: `Bearer ${token(sub)}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, body: json };
}
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, JSON.stringify(extra)?.slice(0, 600)); }
}
const ADMIN = "107628200166";

// The docs/04 matrix, written out independently of the migration (✓ and ○ cells).
const NEW_KEYS = ["board.view", "approvals.decide", "express.book", "orders.cancel.request", "retention.manage",
  "purchasing.manage", "returns.receive", "returns.collect", "returns.inspect", "finance.collect", "refunds.record",
  "discounts.approve", "tickets.create", "tickets.comment", "tickets.manage", "tickets.prioritize", "orders.close",
  "settings.view", "kb.manage"];
const T = ["tickets.create", "tickets.comment", "tickets.manage", "settings.view"];
const EXPECT = {
  admin: ["board.view", "approvals.decide", "express.book", "orders.cancel.request", "retention.manage", "purchasing.manage",
    "returns.receive", "returns.collect", "returns.inspect", "discounts.approve", "tickets.prioritize", "orders.close", "kb.manage", ...T],
  supervisor: ["board.view", "approvals.decide", "express.book", "orders.cancel.request", "retention.manage", "purchasing.manage",
    "returns.receive", "returns.collect", "returns.inspect", "tickets.prioritize", "orders.close", "kb.manage", ...T],
  sales: ["express.book", "orders.cancel.request", "orders.close", ...T],
  retention: ["express.book", "orders.cancel.request", "retention.manage", ...T],
  warehouse: ["returns.receive", ...T],
  purchasing: ["purchasing.manage", ...T],
  finance: ["finance.collect", "refunds.record", ...T],
  sales_manager: ["board.view", "discounts.approve", ...T],
  after_sales: ["returns.inspect", ...T],
  delivery_manager: ["returns.collect", ...T],
  branch_staff: [...T],
  driver: [],
};
const grants = () => {
  const rows = sql(`SELECT r.code AS role, p.code AS perm FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id`);
  const m = {};
  for (const x of rows) (m[x.role] ||= new Set()).add(x.perm);
  return m;
};

// 1. Roles and keys exist ---------------------------------------------------------
const roles = sql(`SELECT code FROM roles`).map(r => r.code);
for (const r of ["retention", "purchasing", "finance", "sales_manager", "after_sales"]) check(`Role ${r} exists`, roles.includes(r), roles);
const perms = sql(`SELECT code FROM permissions`).map(r => r.code);
check("All 19 new permission keys exist", NEW_KEYS.every(k => perms.includes(k)), NEW_KEYS.filter(k => !perms.includes(k)));

// 2. Each role's new keys match the matrix exactly ----------------------------------
const g = grants();
for (const [role, keys] of Object.entries(EXPECT)) {
  const have = NEW_KEYS.filter(k => g[role]?.has(k)).sort();
  check(`Matrix: ${role} new keys`, JSON.stringify(have) === JSON.stringify([...keys].sort()), { have, want: [...keys].sort() });
}
check("New roles can view orders", ["retention", "purchasing", "finance", "sales_manager", "after_sales"].every(r => g[r]?.has("orders.view")));
check("Retention can confirm (own orders, enforced later in the Worker)", g.retention?.has("orders.confirm"));
const refunders = Object.keys(g).filter(r => g[r].has("refunds.record"));
check("Finance is the only role that can record refunds", JSON.stringify(refunders) === '["finance"]', refunders);
check("Finance is the only role that can confirm collection", JSON.stringify(Object.keys(g).filter(r => g[r].has("finance.collect"))) === '["finance"]');
check("Only admin changes settings (integrations.manage)", JSON.stringify(Object.keys(g).filter(r => g[r].has("integrations.manage"))) === '["admin"]');

// 3. Existing grants are untouched (additive) ---------------------------------------
const OLD = {
  supervisor: ["employees.view", "orders.view", "orders.reassign", "orders.sales_update", "orders.inventory_update", "transfers.manage",
    "pickup.manage", "delivery.schedule.view", "delivery.booking.manage", "dispatch.manage", "activity_logs.view", "orders.confirm"],
  sales: ["orders.view", "orders.claim", "orders.sales_update", "delivery.schedule.view", "delivery.booking.manage", "orders.confirm"],
  warehouse: ["orders.view", "orders.inventory_update", "transfers.manage"],
  branch_staff: ["orders.view", "orders.inventory_update", "pickup.manage", "transfers.manage"],
  delivery_manager: ["orders.view", "delivery.schedule.view", "delivery.schedule.manage", "delivery.booking.manage", "dispatch.manage"],
  driver: ["driver.jobs.view", "driver.jobs.update"],
  admin: ["employees.manage", "roles.manage", "integrations.manage", "orders.confirm", "activity_logs.view"],
};
for (const [role, keys] of Object.entries(OLD)) check(`Existing ${role} grants kept`, keys.every(k => g[role]?.has(k)), keys.filter(k => !g[role]?.has(k)));

// 4. /api/me reflects new grants; set_role accepts new roles -------------------------
sql(`INSERT INTO employees (shop_domain, shopify_user_id, display_name, role_id, status) SELECT '${SHOP}','2101','Finance F',id,'active' FROM roles WHERE code='sales'`);
const empId = sql(`SELECT id FROM employees WHERE shopify_user_id='2101'`)[0].id;
let r = await api(ADMIN, "POST", "/api/admin/employees", { employeeId: empId, action: "set_role", roleCode: "finance" });
check("Admin can assign the new Finance role", r.status === 200 && r.body?.success, r);
r = await api("2101", "GET", "/api/me");
check("/api/me: Finance has refunds.record and finance.collect", r.body?.permissions?.includes("refunds.record") && r.body.permissions.includes("finance.collect"), r.body?.permissions);
check("/api/me: Finance has no orders.confirm", !r.body?.permissions?.includes("orders.confirm"));
r = await api(ADMIN, "GET", "/api/me");
check("/api/me: admin has no refunds.record", r.status === 200 && !r.body.permissions.includes("refunds.record"), r.body?.permissions);
r = await api(ADMIN, "POST", "/api/admin/employees", { employeeId: empId, action: "set_role", roleCode: "no_such_role" });
check("Unknown role still refused", r.status === 400, r);

// 5. Refused actions are logged with the actor (server rule 8) ----------------------
const before = sql(`SELECT COUNT(*) AS n FROM activity_logs WHERE action='permission.rejected'`)[0].n;
r = await api("2101", "GET", "/api/orders/assignees");
check("Finance cannot list assignees (403)", r.status === 403, r);
r = await api("2004", "GET", "/api/admin/employees");
check("Warehouse cannot manage employees (403)", r.status === 403, r);
const logged = sql(`SELECT a.actor_employee_id, a.entity_id, a.metadata_json, e.shopify_user_id FROM activity_logs a JOIN employees e ON e.id = a.actor_employee_id WHERE a.action='permission.rejected' ORDER BY a.id DESC LIMIT 2`);
check("Two rejected events logged", sql(`SELECT COUNT(*) AS n FROM activity_logs WHERE action='permission.rejected'`)[0].n === before + 2);
check("Rejected event names actor, permission and path",
  logged[1]?.shopify_user_id === "2101" && logged[1]?.entity_id === "orders.reassign" && JSON.parse(logged[1].metadata_json).path === "/api/orders/assignees"
  && logged[0]?.shopify_user_id === "2004" && logged[0]?.entity_id === "employees.manage", logged);
r = await fetch(BASE + "/api/orders/assignees");
check("No session still 401 (not logged as an employee action)", r.status === 401 && sql(`SELECT COUNT(*) AS n FROM activity_logs WHERE action='permission.rejected'`)[0].n === before + 2);
r = await api(ADMIN, "GET", "/api/orders/assignees");
check("Allowed request is not logged as rejected", r.status === 200 && sql(`SELECT COUNT(*) AS n FROM activity_logs WHERE action='permission.rejected'`)[0].n === before + 2, r.status);

// 6. Idempotency and outbox tables --------------------------------------------------
sql(`INSERT INTO idempotency_keys (shop_domain, employee_id, idem_key, route) VALUES ('${SHOP}', ${empId}, 'k-1', '/api/x')`);
let dup = false; try { sql(`INSERT INTO idempotency_keys (shop_domain, employee_id, idem_key, route) VALUES ('${SHOP}', ${empId}, 'k-1', '/api/x')`); } catch { dup = true; }
check("Idempotency key is unique per shop and employee", dup);
sql(`INSERT INTO outbox (shop_domain, channel, event_type, dedupe_key) VALUES ('${SHOP}', 'shopify', 'test', 'd-1')`);
check("Outbox row defaults to pending", sql(`SELECT status, attempts FROM outbox WHERE dedupe_key='d-1'`)[0]?.status === "pending");
let bad = false; try { sql(`INSERT INTO outbox (shop_domain, channel, event_type, status) VALUES ('${SHOP}', 'x', 'y', 'bogus')`); } catch { bad = true; }
check("Outbox refuses an unknown status", bad);
check("Nothing in the app writes to the outbox yet", sql(`SELECT COUNT(*) AS n FROM outbox WHERE event_type <> 'test'`)[0].n === 0);

// 7. Rollback, then re-apply (both must work) ----------------------------------------
sql(`DELETE FROM idempotency_keys`); sql(`DELETE FROM outbox`);
let blocked = false; try { sql(`CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TEXT)`); localSqlFile(STATE, path.join(TEST_DIR, "..", "ops", "rollback-010.sql")); } catch { blocked = true; }
check("Rollback stops while an employee holds a new role", blocked && sql(`SELECT COUNT(*) AS n FROM roles WHERE code='finance'`)[0].n === 1);
check("Stopped rollback changed nothing (tables and grants still there)",
  sql(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('outbox','idempotency_keys')`)[0].n === 2
  && sql(`SELECT COUNT(*) AS n FROM permissions WHERE code='refunds.record'`)[0].n === 1);
sql(`UPDATE employees SET role_id = (SELECT id FROM roles WHERE code='sales') WHERE id = ${empId}`);
const counts = () => sql(`SELECT (SELECT COUNT(*) FROM employees) AS e, (SELECT COUNT(*) FROM activity_logs) AS a, (SELECT COUNT(*) FROM sales_order_workflows) AS w`)[0];
const keep = counts();
localSqlFile(STATE, path.join(TEST_DIR, "..", "ops", "rollback-010.sql"));
const tables = sql(`SELECT name FROM sqlite_master WHERE type='table' AND name IN ('outbox','idempotency_keys')`);
check("Rollback removes 010 tables", tables.length === 0, tables);
check("Rollback removes new roles and keys", sql(`SELECT COUNT(*) AS n FROM roles WHERE code IN ('retention','purchasing','finance','sales_manager','after_sales')`)[0].n === 0
  && sql(`SELECT COUNT(*) AS n FROM permissions WHERE code IN (${NEW_KEYS.map(k => `'${k}'`).join(",")})`)[0].n === 0);
const g2 = grants();
check("Rollback keeps every pre-010 grant", Object.entries(OLD).every(([role, keys]) => keys.every(k => g2[role]?.has(k))));
check("Rollback keeps employees, activity log and workflows", JSON.stringify(counts()) === JSON.stringify(keep), { keep, now: counts() });
localSqlFile(STATE, path.join(TEST_DIR, "..", "migrations", "010_nile_roles_permissions.sql"));
localSqlFile(STATE, path.join(TEST_DIR, "..", "migrations", "010_nile_roles_permissions.sql"));
const g3 = grants();
check("Re-applying 010 twice gives the same matrix", Object.entries(EXPECT).every(([role, keys]) =>
  JSON.stringify(NEW_KEYS.filter(k => g3[role]?.has(k)).sort()) === JSON.stringify([...keys].sort())));

console.log(`\nNILE 010: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
