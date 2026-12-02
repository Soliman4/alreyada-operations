// Verifies the DEPLOYED staging Worker + staging D1 (never production).
//   node test/staging-verify.mjs <pre010|post010>
// Needs STAGING_SIGNING_KEY_FILE: the staging-only test signing key (never committed).
// Uses only the synthetic fixtures in test/schema/staging-fixtures.sql (fake shop, fake staff).
import crypto from "node:crypto";
import fs from "node:fs";
import { stagingSql } from "./staging-sql.mjs";

const BASE = "https://alreyada-delivery-api-staging.alreadydeliveryeg.workers.dev";
const SHOP = "nile-staging-fixture.myshopify.com";
const AUD = "460e572f3a8fa90fd5a5885e4077c2f5"; // staging var SHOPIFY_CLIENT_ID (placeholder until the staging app exists)
const MODE = process.argv[2];
if (!["pre010", "post010"].includes(MODE)) { console.error("mode: pre010 | post010"); process.exit(2); }
const KEY = fs.readFileSync(process.env.STAGING_SIGNING_KEY_FILE, "utf8").trim();
const U = { admin: "9001", supervisor: "9002", sales: "9003", warehouse: "9004", branch: "9005", shipping: "9006", driver: "9007", suspended: "9008", roletest: "9009" };

const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(sub) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ iss: `https://${SHOP}/admin`, dest: `https://${SHOP}`, aud: AUD, sub, exp: now + 300, nbf: now - 5 });
  return `${h}.${p}.${crypto.createHmac("sha256", KEY).update(`${h}.${p}`).digest("base64url")}`;
}
async function api(sub, method, path, body) {
  const headers = { "Content-Type": "application/json" };
  if (sub) headers.Authorization = `Bearer ${token(sub)}`;
  const r = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, body: json };
}
let pass = 0, fail = 0;
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, JSON.stringify(extra)?.slice(0, 500)); }
};
const me = async u => (await api(u, "GET", "/api/me")).body?.permissions || [];

// ---- Existing behaviour (both modes) ------------------------------------------------
const OLD = {
  admin: ["employees.manage", "roles.manage", "integrations.manage", "orders.confirm", "activity_logs.view", "orders.view"],
  supervisor: ["employees.view", "orders.view", "orders.reassign", "orders.sales_update", "orders.inventory_update", "transfers.manage",
    "pickup.manage", "delivery.schedule.view", "delivery.booking.manage", "dispatch.manage", "activity_logs.view", "orders.confirm"],
  sales: ["orders.view", "orders.claim", "orders.sales_update", "delivery.schedule.view", "delivery.booking.manage", "orders.confirm"],
  warehouse: ["orders.view", "orders.inventory_update", "transfers.manage"],
  branch: ["orders.view", "orders.inventory_update", "pickup.manage", "transfers.manage"],
  shipping: ["orders.view", "delivery.schedule.view", "delivery.schedule.manage", "delivery.booking.manage", "dispatch.manage"],
  driver: ["driver.jobs.view", "driver.jobs.update"],
};
let r = await fetch(BASE + "/health"); const health = await r.json().catch(() => null);
check("Health: database connected", r.ok && health?.database === "connected", health);
r = await fetch(BASE + "/api/me");
check("No session token: 401", r.status === 401);
r = await fetch(BASE + "/webhooks/shopify", { method: "POST", body: "{}", headers: { "X-Shopify-Topic": "orders/create" } });
check("Unsigned webhook: 401", r.status === 401);
for (const [who, keys] of Object.entries(OLD)) {
  const perms = await me(U[who]);
  check(`Existing ${who} permissions intact`, keys.every(k => perms.includes(k)), keys.filter(k => !perms.includes(k)));
}
r = await api(U.suspended, "GET", "/api/me");
check("Suspended employee gets no permissions", r.status === 200 && r.body.permissions.length === 0, r.body);
r = await api(U.suspended, "GET", "/api/admin/employees");
check("Suspended employee is refused (403)", r.status === 403, r.status);
r = await api(U.admin, "GET", "/api/admin/employees");
check("Admin lists employees", r.status === 200 && JSON.stringify(r.body).includes("Fixture Role Test"), r.status);
r = await api(U.admin, "POST", "/api/admin/employees", { employeeId: Number(stagingSql(`SELECT id FROM employees WHERE shopify_user_id='9009'`)[0].id), action: "set_name", displayName: "Fixture Role Test" });
check("Admin can still edit an employee name", r.status === 200 && r.body?.success, r);
r = await api(U.shipping, "GET", "/api/admin/routes");
check("Shipping team lists routes (FIX-1)", r.status === 200 && JSON.stringify(r.body).includes("FIX-1"), r.status);
r = await api(U.supervisor, "GET", "/api/orders/assignees");
check("Supervisor lists assignees", r.status === 200, r.status);
const rows = stagingSql(`SELECT (SELECT COUNT(*) FROM sales_order_workflows WHERE shop_domain='${SHOP}') w,
  (SELECT status || '|' || delivery_date || '|' || booking_type FROM delivery_bookings WHERE shop_domain='${SHOP}') b,
  (SELECT COUNT(*) FROM order_stage_events WHERE shop_domain='${SHOP}') ev,
  (SELECT COUNT(*) FROM activity_logs WHERE action='fixture.created') fx,
  (SELECT group_concat(ops_stage || ':' || IFNULL(fulfillment_status,'-')) FROM sales_order_workflows WHERE shop_domain='${SHOP}') st`)[0];
check("Order workflows, booking, stage events and activity history intact",
  rows.w === 3 && rows.b === "scheduled|2030-01-07|gdl" && rows.ev === 1 && rows.fx === 1
  && rows.st === "confirmation:-,scheduled:gdl_booked,preparing:pickup_preparing", rows);

// ---- Mode-specific ----------------------------------------------------------------
const NEW_ROLES = ["retention", "purchasing", "finance", "sales_manager", "after_sales"];
const roleTestId = Number(stagingSql(`SELECT id FROM employees WHERE shopify_user_id='9009'`)[0].id);
if (MODE === "pre010") {
  r = await api(U.admin, "POST", "/api/admin/employees", { employeeId: roleTestId, action: "set_role", roleCode: "finance" });
  check("Before 010: new roles are unknown (400)", r.status === 400, r);
} else {
  const T = ["tickets.create", "tickets.comment", "tickets.manage", "settings.view"];
  const EXPECT = {
    retention: ["orders.view", "orders.confirm", "express.book", "orders.cancel.request", "retention.manage", ...T],
    purchasing: ["orders.view", "purchasing.manage", ...T],
    finance: ["orders.view", "finance.collect", "refunds.record", ...T],
    sales_manager: ["orders.view", "board.view", "discounts.approve", ...T],
    after_sales: ["orders.view", "returns.inspect", ...T],
  };
  for (const role of NEW_ROLES) {
    r = await api(U.admin, "POST", "/api/admin/employees", { employeeId: roleTestId, action: "set_role", roleCode: role });
    const perms = await me(U.roletest);
    check(`Role ${role}: assignable and gets exactly its permissions`, r.status === 200 && JSON.stringify([...perms].sort()) === JSON.stringify([...EXPECT[role]].sort()), { status: r.status, perms });
  }
  // Enforcement on the deployed Worker with the employee now holding Finance.
  r = await api(U.roletest, "GET", "/api/admin/employees");
  check("Finance cannot manage employees (403)", r.status === 403, r.status);
  r = await api(U.roletest, "GET", "/api/admin/routes");
  check("Finance cannot manage routes (403)", r.status === 403, r.status);
  const adminPerms = await me(U.admin);
  check("Admin has no refunds.record / finance.collect", !adminPerms.includes("refunds.record") && !adminPerms.includes("finance.collect"));
  check("Only Finance holds refunds.record", JSON.stringify(stagingSql(`SELECT r.code FROM role_permissions rp JOIN roles r ON r.id=rp.role_id JOIN permissions p ON p.id=rp.permission_id WHERE p.code='refunds.record'`).map(x => x.code)) === '["finance"]');
  // Refused-action logging.
  const before = stagingSql(`SELECT COUNT(*) n FROM activity_logs WHERE action='permission.rejected'`)[0].n;
  r = await api(U.warehouse, "GET", "/api/admin/employees");
  const after = stagingSql(`SELECT COUNT(*) n FROM activity_logs WHERE action='permission.rejected'`)[0].n;
  const last = stagingSql(`SELECT a.entity_id, a.metadata_json, e.shopify_user_id FROM activity_logs a JOIN employees e ON e.id=a.actor_employee_id WHERE a.action='permission.rejected' ORDER BY a.id DESC LIMIT 1`)[0];
  check("Refused action returns 403 and is logged once with actor, permission and path",
    r.status === 403 && after === before + 1 && last.shopify_user_id === "9004" && last.entity_id === "employees.manage" && JSON.parse(last.metadata_json).path === "/api/admin/employees", { status: r.status, before, after, last });
  r = await api(U.admin, "GET", "/api/admin/employees");
  check("Allowed request is not logged", r.status === 200 && stagingSql(`SELECT COUNT(*) n FROM activity_logs WHERE action='permission.rejected'`)[0].n === after);
  check("Outbox and idempotency tables exist and are empty (queues stay disabled)",
    stagingSql(`SELECT (SELECT COUNT(*) FROM outbox) o, (SELECT COUNT(*) FROM idempotency_keys) k`)[0].o === 0);
  // Leave the role-test employee on Finance so the rollback guard can be tested next.
}
console.log(`\nSTAGING ${MODE}: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
