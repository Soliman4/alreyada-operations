// Verifies the DEPLOYED staging Worker + staging D1 (never production).
//   node test/staging-verify.mjs <pre010|post010|post011>
// Needs STAGING_SIGNING_KEY_FILE: the staging-only test signing key (never committed).
// Uses only the synthetic fixtures in test/schema/staging-fixtures.sql (fake shop, fake
// staff). post011 adds one synthetic order (#F9, gid …/990009) and removes everything it
// creates when it ends (activity_logs history is kept).
//
// The Shopify audience (AUD) is the staging SHOPIFY_CLIENT_ID from wrangler.jsonc, and
// stagingConfig() refuses to run if it, or the staging database ID, equals production.
//
// Dry run: test/staging-dryrun.mjs runs this file against a LOCAL Worker configured like
// staging (STAGING_DRYRUN_STATE + STAGING_VERIFY_BASE=http://127.0.0.1:…).
import crypto from "node:crypto";
import fs from "node:fs";
import { stagingSql, stagingConfig } from "./staging-sql.mjs";

const CFG = stagingConfig();
const DRY_BASE = process.env.STAGING_VERIFY_BASE || "";
if (DRY_BASE && !(process.env.STAGING_DRYRUN_STATE && /^http:\/\/127\.0\.0\.1:\d+$/.test(DRY_BASE))) {
  console.error("STAGING_VERIFY_BASE is only for the local dry run"); process.exit(2);
}
const BASE = DRY_BASE || "https://alreyada-delivery-api-staging.alreadydeliveryeg.workers.dev";
const SHOP = "nile-staging-fixture.myshopify.com";
const AUD = CFG.stagingClientId;
const MODE = process.argv[2];
if (!["pre010", "post010", "post011"].includes(MODE)) { console.error("mode: pre010 | post010 | post011"); process.exit(2); }
const KEY = fs.readFileSync(process.env.STAGING_SIGNING_KEY_FILE, "utf8").trim();
const U = { admin: "9001", supervisor: "9002", sales: "9003", warehouse: "9004", branch: "9005", shipping: "9006", driver: "9007", suspended: "9008", roletest: "9009" };

const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(sub) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ iss: `https://${SHOP}/admin`, dest: `https://${SHOP}`, aud: AUD, sub, exp: now + 300, nbf: now - 5 });
  return `${h}.${p}.${crypto.createHmac("sha256", KEY).update(`${h}.${p}`).digest("base64url")}`;
}
async function api(sub, method, path, body, headers = {}) {
  const hdrs = { "Content-Type": "application/json", ...headers };
  if (sub) hdrs.Authorization = `Bearer ${token(sub)}`;
  const r = await fetch(BASE + path, { method, headers: hdrs, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, body: json, headers: r.headers };
}
let pass = 0, fail = 0;
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, JSON.stringify(extra)?.slice(0, 500)); }
};
const me = async u => (await api(u, "GET", "/api/me")).body?.permissions || [];
const roleOf = u => stagingSql(`SELECT r.code FROM employees e JOIN roles r ON r.id=e.role_id WHERE e.shop_domain='${SHOP}' AND e.shopify_user_id='${u}'`)[0]?.code;
const queues = () => stagingSql(`SELECT (SELECT COUNT(*) FROM outbox) o, (SELECT COUNT(*) FROM idempotency_keys) k`)[0];
const F9 = "gid://shopify/Order/990009";

// post011 cleans up a previous interrupted run before the shared checks.
function cleanupP1() {
  stagingSql(`DELETE FROM approval_requests WHERE shop_domain='${SHOP}'`);
  stagingSql(`DELETE FROM ops_holidays WHERE shop_domain='${SHOP}' AND name LIKE 'STAGING-VERIFY%'`);
  stagingSql(`DELETE FROM order_stage_events WHERE shop_domain='${SHOP}' AND shopify_order_id='${F9}'`);
  stagingSql(`DELETE FROM sales_order_workflows WHERE shop_domain='${SHOP}' AND shopify_order_id='${F9}'`);
  stagingSql(`DELETE FROM idempotency_keys WHERE shop_domain='${SHOP}'`);
}
if (MODE === "post011") cleanupP1();

// ---- Existing behaviour (every mode) ----------------------------------------------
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
check("Health: success and database connected", r.ok && health?.success === true && health?.database === "connected", health);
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

// ---- 010 checks (post010 and post011) ------------------------------------------------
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
  // The loop ends on after_sales: assign Finance explicitly and confirm it before the Finance checks.
  r = await api(U.admin, "POST", "/api/admin/employees", { employeeId: roleTestId, action: "set_role", roleCode: "finance" });
  const finPerms = await me(U.roletest);
  check("Role-test employee now holds Finance (verified before the Finance checks)",
    r.status === 200 && roleOf(U.roletest) === "finance" && finPerms.includes("refunds.record"), { status: r.status, role: roleOf(U.roletest) });
  r = await api(U.roletest, "GET", "/api/admin/employees");
  check("Finance cannot manage employees (403)", r.status === 403, r.status);
  r = await api(U.roletest, "GET", "/api/admin/routes");
  check("Finance cannot manage routes (403)", r.status === 403, r.status);
  const adminPerms = await me(U.admin);
  check("Admin has no refunds.record / finance.collect", !adminPerms.includes("refunds.record") && !adminPerms.includes("finance.collect"));
  check("Only Finance holds refunds.record", JSON.stringify(stagingSql(`SELECT r.code FROM role_permissions rp JOIN roles r ON r.id=rp.role_id JOIN permissions p ON p.id=rp.permission_id WHERE p.code='refunds.record'`).map(x => x.code)) === '["finance"]');
  // Refused-action logging. From 011 an identical refusal within 60 s increments
  // "repeats" on the same row instead of adding one, so either outcome is one log entry.
  const lastRow = () => stagingSql(`SELECT a.id, a.entity_id, a.metadata_json, e.shopify_user_id FROM activity_logs a JOIN employees e ON e.id=a.actor_employee_id WHERE a.action='permission.rejected' ORDER BY a.id DESC LIMIT 1`)[0];
  const count = () => stagingSql(`SELECT COUNT(*) n FROM activity_logs WHERE action='permission.rejected'`)[0].n;
  const before = count(); const prev = lastRow();
  r = await api(U.warehouse, "GET", "/api/admin/employees");
  const after = count(); const last = lastRow();
  const reps = x => Number(JSON.parse(x?.metadata_json || "{}").repeats || 0);
  const once = after === before + 1 || (after === before && prev && last.id === prev.id && reps(last) === reps(prev) + 1);
  check("Refused action returns 403 and is logged once with actor, permission and path",
    r.status === 403 && once && last.shopify_user_id === "9004" && last.entity_id === "employees.manage" && JSON.parse(last.metadata_json).path === "/api/admin/employees", { status: r.status, before, after, last });
  r = await api(U.admin, "GET", "/api/admin/employees");
  check("Allowed request is not logged", r.status === 200 && count() === after);
  const q0 = queues();
  check("Outbox and idempotency_keys are both empty (queues stay disabled)", q0.o === 0 && q0.k === 0, q0);
  // The role-test employee stays on Finance so the 010 rollback guard can be tested.
}

// ---- 011 / Phase 1 checks (post011) ---------------------------------------------------
if (MODE === "post011") {
  const cairoDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const cairo = iso => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso)).replace(",", "");
  const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const today = cairoDay();
  try {
    // Migration 011 is recorded and in place.
    const m = stagingSql(`SELECT (SELECT COUNT(*) FROM d1_migrations WHERE name='011_nile_p1_holidays_approvals.sql') rec,
      (SELECT COUNT(*) FROM d1_migrations WHERE name='010_nile_roles_permissions.sql') rec010,
      (SELECT name_ar FROM roles WHERE code='retention') label,
      (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('ops_holidays','approval_requests','uq_idempotency_keys_actor','idx_activity_logs_actor_action_created','uq_approval_requests_open','idx_ops_holidays_shop_dates')) objs`)[0];
    check("011: recorded after 010, 6 tables/indexes present, Retention label corrected",
      m.rec === 1 && m.rec010 === 1 && m.objs === 6 && m.label === "الاحتفاظ بالعملاء", m);

    // Synthetic order #F9: pending confirmation, created 5 minutes ago, unassigned.
    const created = new Date(Date.now() - 5 * 60000).toISOString();
    stagingSql(`INSERT INTO sales_order_workflows (shop_domain, shopify_order_id, order_name, stage, contact_status, ops_stage, confirmation_status, order_created_at)
      VALUES ('${SHOP}', '${F9}', '#F9', 'stock_check', 'not_contacted', 'confirmation', 'pending', '${created}')`);
    const f9 = async (user = U.supervisor) => ((await api(user, "GET", "/api/my-work")).body?.sections || [])
      .flatMap(s => s.items || []).find(i => i.shopify_order_id === F9);

    // Holidays: validation, permissions, multi-day, edit, overlap.
    r = await api(U.sales, "POST", "/api/settings/holidays", { action: "create", name: "STAGING-VERIFY x", startDate: today });
    check("Holidays: sales cannot add (403)", r.status === 403, r.status);
    r = await api(U.admin, "POST", "/api/settings/holidays", { action: "create", name: "STAGING-VERIFY bad", startDate: "2031-03-05", endDate: "2031-03-01" });
    check("Holidays: end before start refused (400)", r.status === 400 && r.body?.code === "end_before_start", r.body);
    const noHoliday = (await f9())?.sla?.firstActionDue;
    r = await api(U.admin, "POST", "/api/settings/holidays", { action: "create", name: "STAGING-VERIFY Eid", startDate: today, endDate: addDays(today, 2) });
    const hid = r.body?.id;
    check("Holidays: admin creates a 3-day holiday", r.status === 200 && hid, r.body);
    r = await api(U.admin, "POST", "/api/settings/holidays", { action: "create", name: "STAGING-VERIFY overlap", startDate: addDays(today, 1), endDate: addDays(today, 4) });
    check("Holidays: overlapping holiday refused (409)", r.status === 409 && r.body?.code === "overlap", r.body);
    r = await api(U.supervisor, "GET", "/api/settings/holidays");
    check("Holidays: supervisor reads them, cannot edit", r.status === 200 && r.body.holidays.some(h => h.id === hid) && r.body.canEdit === false, r.body);

    // Holiday-aware SLA on the deployed Worker.
    let due = (await f9())?.sla?.firstActionDue;
    check("SLA: with the holiday, the first-action deadline falls after it, at 10:30 Cairo",
      due && cairo(due).slice(0, 10) > addDays(today, 2) && cairo(due).endsWith("10:30"), { due, local: due && cairo(due) });
    r = await api(U.admin, "POST", "/api/settings/holidays", { action: "update", id: hid, name: "STAGING-VERIFY Eid", startDate: today, endDate: addDays(today, 5) });
    const due6 = (await f9())?.sla?.firstActionDue;
    check("SLA: extending the holiday to 6 days moves the deadline after the new end", r.status === 200 && due6 && cairo(due6).slice(0, 10) > addDays(today, 5), { status: r.status, due6 });
    r = await api(U.admin, "POST", "/api/settings/holidays", { action: "delete", id: hid });
    due = (await f9())?.sla?.firstActionDue;
    check("SLA: after deleting the holiday the deadline is back to the no-holiday value", r.status === 200 && due === noHoliday, { due, noHoliday });

    // Settings change history.
    r = await api(U.admin, "GET", "/api/settings/changes?limit=20");
    const acts = (r.body?.changes || []).filter(c => c.entity_type === "holiday" && String(c.entity_id) === String(hid));
    check("Settings change log: holiday create, update and delete, by Fixture Admin, with before values",
      r.status === 200 && ["settings.holiday_create", "settings.holiday_update", "settings.holiday_delete"].every(a => acts.some(c => c.action === a && c.actor === "Fixture Admin"))
      && acts.some(c => c.action === "settings.holiday_update" && c.before?.end_date === addDays(today, 2)), acts.map(c => c.action));
    r = await api(U.warehouse, "GET", "/api/settings/changes");
    check("Settings change log: readable with settings.view", r.status === 200, r.status);

    // Confirmation exception: request, idempotent replay, self-approval refused, approval.
    const IK = `staging-verify-${Date.now()}`;
    r = await api(U.supervisor, "POST", "/api/approvals", { action: "request", orderId: F9, items: ["address"], reason: "STAGING-VERIFY building number by WhatsApp" }, { "Idempotency-Key": IK });
    const reqId = r.body?.id;
    check("Exception: supervisor requests one for #F9", r.status === 200 && reqId, r.body);
    r = await api(U.supervisor, "POST", "/api/approvals", { action: "request", orderId: F9, items: ["address"], reason: "STAGING-VERIFY building number by WhatsApp" }, { "Idempotency-Key": IK });
    check("Exception: same Idempotency-Key replays the stored answer, no second row",
      r.status === 200 && r.body?.id === reqId && r.headers.get("Idempotent-Replay") === "true"
      && stagingSql(`SELECT COUNT(*) n FROM approval_requests WHERE shop_domain='${SHOP}' AND shopify_order_id='${F9}'`)[0].n === 1, r.body);
    r = await api(U.admin, "GET", "/api/my-work");
    check("My Work: approver's summary counts the pending approval", r.status === 200 && r.body.summary?.pendingApprovals >= 1 && r.body.summary.pendingApprovalsScope === "to_decide", r.body?.summary);
    r = await api(U.supervisor, "POST", "/api/approvals", { action: "decide", id: reqId, decision: "approved", note: "self" });
    check("Exception: requester cannot approve their own request (403)", r.status === 403 && /own request/.test(r.body?.error || ""), r.body);
    check("Exception: the self-approval refusal is logged with its reason",
      stagingSql(`SELECT COUNT(*) n FROM activity_logs a JOIN employees e ON e.id=a.actor_employee_id WHERE a.action='permission.rejected' AND e.shopify_user_id='9002' AND a.entity_id='/api/approvals' AND a.metadata_json LIKE '%own request%'`)[0].n >= 1);
    r = await api(U.sales, "POST", "/api/approvals", { action: "decide", id: reqId, decision: "approved" });
    check("Exception: sales cannot decide (403)", r.status === 403, r.status);
    r = await api(U.sales, "GET", "/api/approvals");
    check("Exception: sales does not see someone else's request", r.status === 200 && !(r.body.approvals || []).some(a => a.id === reqId), r.body);
    r = await api(U.admin, "POST", "/api/approvals", { action: "decide", id: reqId, decision: "approved", note: "STAGING-VERIFY ok" });
    check("Exception: a different approver (admin) approves", r.status === 200 && stagingSql(`SELECT status FROM approval_requests WHERE id=${reqId}`)[0]?.status === "approved", r.body);

    // Manager board.
    r = await api(U.admin, "GET", "/api/board");
    check("Board: admin gets the KPIs, 9 stage columns, SLA split and workload",
      r.status === 200 && ["open", "awaitingConfirmation", "awaitingStock", "awaitingPreparation", "delayed", "deliveryToday", "deliveredToday", "cancellationRequests"].every(k => Number.isInteger(r.body.kpis?.[k]))
      && r.body.kpis.returnRequests === null && r.body.columns?.length === 9 && Array.isArray(r.body.workload) && r.body.delayMode === "indicators", r.body?.kpis);
    r = await api(U.admin, "GET", "/api/board?q=F9");
    check("Board: search finds #F9", r.status === 200 && r.body.columns.some(c => c.items.some(i => i.shopify_order_id === F9)), r.body?.kpis);
    r = await api(U.supervisor, "GET", "/api/board");
    check("Board: supervisor has access", r.status === 200, r.status);
    r = await api(U.sales, "GET", "/api/board");
    check("Board: sales is refused (403)", r.status === 403, r.status);

    // My Work summary and delay indicators (no tickets).
    r = await api(U.sales, "GET", "/api/my-work");
    const s = r.body?.summary;
    check("My Work: summary fields for sales (tickets null until Phase 2)",
      r.status === 200 && s && ["assigned", "overdue", "dueSoon", "highPriority", "pendingApprovals"].every(k => Number.isInteger(s[k])) && s.tickets === null && s.pendingApprovalsScope === "mine", s);
    stagingSql(`UPDATE sales_order_workflows SET order_created_at='${new Date(Date.now() - 4 * 864e5).toISOString()}' WHERE shop_domain='${SHOP}' AND shopify_order_id='${F9}'`);
    const late = await f9();
    check("Delay: #F9 past its confirmation SLA shows delayed (confirmation_sla), indicators only",
      late?.delay?.delayed === true && late.delay.reasons.includes("confirmation_sla") && late.delay.mode === "indicators", late?.delay);
    check("Delay: no ticket table exists and the outbox is empty",
      stagingSql(`SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name LIKE '%ticket%'`)[0].n === 0 && queues().o === 0);
  } finally {
    cleanupP1();
  }
  const q1 = queues();
  check("After cleanup: outbox and idempotency_keys are both empty again", q1.o === 0 && q1.k === 0, q1);
  check("After cleanup: fixture orders back to the 3 originals",
    stagingSql(`SELECT COUNT(*) n FROM sales_order_workflows WHERE shop_domain='${SHOP}'`)[0].n === 3);
}
console.log(`\nSTAGING ${MODE}: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
