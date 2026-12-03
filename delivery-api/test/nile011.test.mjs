// Nile P1 · migration 011 and the P1 Worker: Retention label, holidays and the
// holiday-aware SLA clock, settings change log, confirmation-exception approvals
// (never self-approved), idempotency, refused-action log dedupe and engine
// refusals, delay indicators (no tickets), journey source, My Work summary,
// manager board, and the 011 rollback. Local only.
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { localSql, localSqlFile } from "./local-sql.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const MIG = path.join(TEST_DIR, "..", "migrations", "011_nile_p1_holidays_approvals.sql");
const ROLLBACK = path.join(TEST_DIR, "..", "ops", "rollback-011.sql");
const BASE = "http://127.0.0.1:8799";
const MOCK = "http://127.0.0.1:8798";
const SHOP = "alreyada-checkout-test.myshopify.com";
const SECRET = "local-test-secret-only";
const STATE = process.env.STATE;
const USERS = { admin: "107628200166", sales: "2001", salesB: "2003", warehouse: "2004", supervisor: "2007" };
const sql = q => localSql(STATE, q);
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(sub) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ iss: `https://${SHOP}/admin`, dest: `https://${SHOP}`, aud: "460e572f3a8fa90fd5a5885e4077c2f5", sub: USERS[sub], exp: now + 300, nbf: now - 5 });
  return `${h}.${p}.${crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url")}`;
}
async function api(user, method, p, body, headers = {}) {
  const r = await fetch(BASE + p, { method, headers: { Authorization: `Bearer ${token(user)}`, "Content-Type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, body: json, headers: r.headers };
}
async function webhook(topic, payload) {
  const raw = JSON.stringify(payload);
  const headers = { "Content-Type": "application/json", "X-Shopify-Topic": topic, "X-Shopify-Shop-Domain": SHOP, "X-Shopify-Webhook-Id": crypto.randomUUID() };
  headers["X-Shopify-Hmac-Sha256"] = crypto.createHmac("sha256", SECRET).update(raw).digest("base64");
  const r = await fetch(`${BASE}/webhooks/shopify`, { method: "POST", headers, body: raw });
  return r.status;
}
const mock = async (p, body) => (await fetch(MOCK + p, { method: "POST", body: body ? JSON.stringify(body) : undefined })).json();
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, JSON.stringify(extra)?.slice(0, 700)); }
}
const O = n => `gid://shopify/Order/${n}`;
const KEYS = ["customer", "phone", "address", "items", "price", "payment", "delivery_expectation", "notes", "ready_to_receive"];
const FULL = Object.fromEntries(KEYS.map(k => [k, true]));
const empId = u => sql(`SELECT id FROM employees WHERE shopify_user_id='${USERS[u]}'`)[0].id;
const cairo = iso => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
const cairoDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
async function newOrder(n, extra = {}) {
  const created = new Date(Math.floor((Date.now() - 5 * 60000) / 1000) * 1000).toISOString();
  await mock("/__add_order", { n, rate: "gdl", opts: { total: "1500.00", createdAt: created, ...extra } });
  return webhook("orders/create", { id: n, admin_graphql_api_id: O(n), name: `#${n}`, created_at: created, total_price: extra.total || "1500.00", currency: "EGP", source_name: "web", tags: "", cancelled_at: null, fulfillment_status: null, customer: { tags: "" } });
}
const detailOps = async (n, user = "supervisor") => (await api(user, "GET", `/api/orders/detail?orderId=${encodeURIComponent(O(n))}`)).body?.operations;
sql(`INSERT OR IGNORE INTO shopify_tokens (shop_domain, access_token_ciphertext, access_token_iv, refresh_token_ciphertext, refresh_token_iv, access_token_expires_at, refresh_token_expires_at, scope) VALUES ('${SHOP}', 'x', 'x', 'x', 'x', '2099-01-01', '2099-01-01', 'write_orders')`);

// 1. Migration 011 ------------------------------------------------------------------
// The nile010 suite rolls 010 back and re-applies it (which restores the old label
// and drops idempotency_keys), so 011 is applied again here: it must be re-runnable.
localSqlFile(STATE, MIG);
localSqlFile(STATE, MIG);
check("011 can be applied twice", true);
check("Retention role reads الاحتفاظ بالعملاء", sql(`SELECT name_ar FROM roles WHERE code='retention'`)[0]?.name_ar === "الاحتفاظ بالعملاء");
check("The wrong label is gone everywhere", sql(`SELECT COUNT(*) n FROM roles WHERE name_ar LIKE '%مرهم%'`)[0].n === 0);
check("011 tables exist", sql(`SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name IN ('ops_holidays','approval_requests')`)[0].n === 2);
const grantsBefore = sql(`SELECT COUNT(*) n FROM role_permissions`)[0].n;
check("011 adds no grants and no roles", sql(`SELECT COUNT(*) n FROM roles`)[0].n === 12 && grantsBefore > 0);
let threw = false;
try { sql(`INSERT INTO ops_holidays (shop_domain, name, start_date, end_date) VALUES ('${SHOP}', 'x', '2027-01-05', '2027-01-04')`); } catch { threw = true; }
check("DB refuses a holiday that ends before it starts", threw);
// Idempotency: a NULL employee can no longer store the same key twice (audit finding 1).
sql(`DELETE FROM idempotency_keys`);
sql(`INSERT INTO idempotency_keys (shop_domain, employee_id, idem_key, route) VALUES ('${SHOP}', NULL, 'null-key-1', '/x')`);
threw = false;
try { sql(`INSERT INTO idempotency_keys (shop_domain, employee_id, idem_key, route) VALUES ('${SHOP}', NULL, 'null-key-1', '/x')`); } catch { threw = true; }
check("Idempotency key with no employee is unique (NULL no longer slips through)", threw);
sql(`DELETE FROM idempotency_keys`);

// 2. Holidays and the settings change log ---------------------------------------------
const today = cairoDay();
let r = await api("sales", "POST", "/api/settings/holidays", { action: "create", name: "Eid", startDate: today, endDate: addDays(today, 4) });
check("Sales cannot add holidays (403)", r.status === 403, r);
r = await api("admin", "POST", "/api/settings/holidays", { action: "create", name: "", startDate: today });
check("Holiday needs a name", r.status === 400 && r.body.code === "name_required", r.body);
r = await api("admin", "POST", "/api/settings/holidays", { action: "create", name: "Bad", startDate: "2027-02-30" });
check("Holiday refuses an impossible date", r.status === 400 && r.body.code === "invalid_date", r.body);
r = await api("admin", "POST", "/api/settings/holidays", { action: "create", name: "Bad", startDate: "2027-03-05", endDate: "2027-03-01" });
check("Holiday refuses end before start", r.status === 400 && r.body.code === "end_before_start", r.body);
r = await api("admin", "POST", "/api/settings/holidays", { action: "create", name: "Too long", startDate: "2027-03-01", endDate: "2027-04-15" });
check("Holiday longer than 31 days refused", r.status === 400 && r.body.code === "too_long", r.body);
r = await api("admin", "POST", "/api/settings/holidays", { action: "create", name: "عيد الفطر", startDate: today, endDate: addDays(today, 4) });
const eidId = r.body?.id;
check("Admin adds a 5-day Eid holiday", r.status === 200 && eidId, r.body);
r = await api("admin", "POST", "/api/settings/holidays", { action: "create", name: "Overlap", startDate: addDays(today, 2), endDate: addDays(today, 6) });
check("Overlapping holiday refused (409)", r.status === 409 && r.body.code === "overlap", r.body);
r = await api("supervisor", "GET", "/api/settings/holidays");
check("Supervisor can read holidays; cannot edit", r.status === 200 && r.body.holidays.some(h => h.id === eidId) && r.body.canEdit === false && r.body.timezone === "Africa/Cairo", r.body);
r = await api("admin", "POST", "/api/settings", { key: "ops.hours", value: { start: "10:00", end: "22:00", closed_days: [5] } });
check("Working hours stay editable in Settings", r.status === 200, r.body);
r = await api("admin", "GET", "/api/settings/changes?limit=10");
const ch = r.body?.changes || [];
check("Change log lists the holiday and the hours change, newest first, with the actor",
  r.status === 200 && ch[0]?.action === "settings.update" && ch[0]?.entity_id === "ops.hours" && ch.some(c => c.action === "settings.holiday_create" && c.after?.name === "عيد الفطر") && ch[0].actor, ch.slice(0, 3));
r = await api("warehouse", "GET", "/api/settings/changes");
check("Warehouse can read the change log (settings.view)", r.status === 200, r.status);

// 3. Holiday-aware SLA ------------------------------------------------------------------
await newOrder(5101);
let ops = await detailOps(5101);
const due = ops?.sla?.firstActionDue;
const dueDay = due ? cairo(due).slice(0, 10) : null;
check("During a 5-day holiday the SLA clock starts after it ends", dueDay > addDays(today, 4), { due, local: due && cairo(due) });
check("…at opening time + 30 working minutes (10:30 Cairo)", due && cairo(due).endsWith("10:30"), due && cairo(due));
check("…and never on a Friday", due && new Date(`${dueDay}T12:00:00Z`).getUTCDay() !== 5, dueDay);
r = await api("admin", "POST", "/api/settings/holidays", { action: "update", id: eidId, name: "عيد الفطر", startDate: today, endDate: addDays(today, 30) });
check("Holiday extended to 31 days", r.status === 200, r.body);
ops = await detailOps(5101);
const due31 = ops?.sla?.firstActionDue;
check("A 31-day holiday still yields a deadline after it (long-holiday guard)", due31 && cairo(due31).slice(0, 10) > addDays(today, 30), due31 && cairo(due31));
r = await api("admin", "POST", "/api/settings/holidays", { action: "delete", id: eidId });
check("Holiday deleted", r.status === 200, r.body);
ops = await detailOps(5101);
check("Without the holiday the deadline comes back earlier", ops?.sla?.firstActionDue < due, { before: due, after: ops?.sla?.firstActionDue });
r = await api("admin", "GET", "/api/settings/changes?limit=5");
check("Delete and update are in the change log with before values", r.body.changes.some(c => c.action === "settings.holiday_delete" && c.before?.name) && r.body.changes.some(c => c.action === "settings.holiday_update" && c.before?.end_date === addDays(today, 4)), r.body.changes.map(c => c.action));

// 4. Journey source, order status, delay indicators (no tickets) ---------------------------
check("Journey: the created stage comes from Shopify", ops?.stageEvents?.[0]?.to_stage === "created" && ops.stageEvents[0].source === "shopify", ops?.stageEvents);
check("Overall order status is open", ops?.orderStatus === "open", ops?.orderStatus);
check("Delay indicator is present and indicators-only", ops?.delay && ops.delay.mode === "indicators" && Array.isArray(ops.delay.reasons), ops?.delay);
// An order created 3 working days ago with no first action is breached -> delayed.
const old = new Date(Date.now() - 4 * 864e5).toISOString().replace(/\.\d+Z$/, "Z");
await newOrder(5102);
sql(`UPDATE sales_order_workflows SET order_created_at='${old}' WHERE shopify_order_id='${O(5102)}'`);
ops = await detailOps(5102);
check("A breached confirmation SLA shows as delayed (confirmation_sla)", ops?.delay?.delayed === true && ops.delay.reasons.includes("confirmation_sla"), ops?.delay);
check("No ticket table and nothing queued: indicators only", sql(`SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE '%ticket%'`)[0].n === 0 && sql(`SELECT COUNT(*) n FROM outbox`)[0].n === 0);

// 5. Confirmation exceptions -----------------------------------------------------------
await newOrder(5103);
await api("sales", "POST", "/api/orders/claim", { orderId: O(5103) });
r = await api("sales", "POST", "/api/orders/confirmation", { orderId: O(5103), outcome: "confirmed", checklist: { ...FULL, address: false } });
check("Without an exception a missing item blocks confirmation", r.status === 400 && r.body.code === "checklist_incomplete" && r.body.exception === null, r.body);
r = await api("sales", "POST", "/api/approvals", { action: "request", orderId: O(5103), items: ["address"], reason: "" });
check("Exception needs a reason", r.status === 400 && r.body.code === "reason_required", r.body);
r = await api("sales", "POST", "/api/approvals", { action: "request", orderId: O(5103), items: ["nope"], reason: "x y z" });
check("Exception items must be checklist keys", r.status === 400 && r.body.code === "items_required", r.body);
const IK = "exc-5103-key-1";
r = await api("sales", "POST", "/api/approvals", { action: "request", orderId: O(5103), items: ["address"], reason: "Customer will send the building number by WhatsApp" }, { "Idempotency-Key": IK });
const req1 = r.body?.id;
check("Sales requests an exception for the missing address", r.status === 200 && req1, r.body);
r = await api("sales", "POST", "/api/approvals", { action: "request", orderId: O(5103), items: ["address"], reason: "Customer will send the building number by WhatsApp" }, { "Idempotency-Key": IK });
check("Retry with the same Idempotency-Key replays the stored answer", r.status === 200 && r.body.id === req1 && r.headers.get("Idempotent-Replay") === "true", { s: r.status, b: r.body });
check("…and creates no second request", sql(`SELECT COUNT(*) n FROM approval_requests WHERE shopify_order_id='${O(5103)}'`)[0].n === 1);
r = await api("sales", "POST", "/api/approvals", { action: "request", orderId: O(5103), items: ["phone"], reason: "different body" }, { "Idempotency-Key": IK });
check("Same key with a different body is refused (409)", r.status === 409 && r.body.code === "idempotency_conflict", r.body);
r = await api("sales", "POST", "/api/approvals", { action: "request", orderId: O(5103), items: ["address"], reason: "again please" });
check("Only one open exception per order", r.status === 409 && r.body.code === "exception_open", r.body);
r = await api("sales", "POST", "/api/approvals", { action: "decide", id: req1, decision: "approved" });
check("Sales cannot decide approvals (403)", r.status === 403, r);
r = await api("salesB", "GET", "/api/approvals");
check("Another agent does not see someone else's request", r.status === 200 && !r.body.approvals.some(a => a.id === req1), r.body);
r = await api("supervisor", "GET", "/api/approvals");
check("Supervisor sees the pending request and can decide it", r.body.approvals.find(a => a.id === req1)?.canDecide === true, r.body);
r = await api("supervisor", "GET", "/api/my-work");
check("My Work summary counts pending approvals for the approver", r.body.summary?.pendingApprovals >= 1 && r.body.summary.pendingApprovalsScope === "to_decide", r.body.summary);
r = await api("supervisor", "POST", "/api/approvals", { action: "decide", id: req1, decision: "rejected" });
check("Rejecting needs a note", r.status === 400 && r.body.code === "note_required", r.body);
r = await api("supervisor", "POST", "/api/approvals", { action: "decide", id: req1, decision: "approved", note: "OK, confirm by WhatsApp" });
check("Supervisor approves", r.status === 200, r.body);
r = await api("supervisor", "POST", "/api/approvals", { action: "decide", id: req1, decision: "rejected", note: "late" });
check("A decided request cannot be decided again", r.status === 409 && r.body.code === "already_decided", r.body);
r = await api("sales", "POST", "/api/orders/confirmation", { orderId: O(5103), outcome: "confirmed", checklist: { ...FULL, address: false, phone: false } });
check("The exception covers only the approved items", r.status === 400 && r.body.code === "checklist_incomplete", r.body);
r = await api("sales", "POST", "/api/orders/confirmation", { orderId: O(5103), outcome: "confirmed", checklist: { ...FULL, address: false } });
const w5103 = sql(`SELECT confirmation_status, confirmation_missing_json, confirmation_checklist_json FROM sales_order_workflows WHERE shopify_order_id='${O(5103)}'`)[0];
check("Approved exception lets the order be confirmed", r.status === 200 && w5103.confirmation_status === "confirmed", r.body);
check("The confirmation records the exception and the real checklist", JSON.parse(w5103.confirmation_missing_json).exception_id === req1 && JSON.parse(w5103.confirmation_checklist_json).address === false, w5103);
check("The exception is used once", sql(`SELECT status FROM approval_requests WHERE id=${req1}`)[0].status === "used");
check("Audit trail: request, approval and confirmation logged",
  sql(`SELECT COUNT(*) n FROM activity_logs WHERE (action IN ('approval.request','approval.approved') AND entity_id='${req1}') OR (action='order.confirmation' AND entity_id='${O(5103)}' AND metadata_json LIKE '%exception_id%')`)[0].n === 3);
ops = await detailOps(5103);
check("Journey: the confirmation stage is attributed to an employee", ops.stageEvents.some(e => e.reason === "confirmation:confirmed" && e.source === "employee"), ops.stageEvents);

// Self-approval: the supervisor can request (orders.confirm) but never decide their own.
await newOrder(5104);
r = await api("supervisor", "POST", "/api/approvals", { action: "request", orderId: O(5104), items: ["phone"], reason: "Phone number from the branch invoice" });
const req2 = r.body?.id;
check("Supervisor can request an exception", r.status === 200 && req2, r.body);
const refusalsBefore = sql(`SELECT COUNT(*) n FROM activity_logs WHERE action='permission.rejected'`)[0].n;
r = await api("supervisor", "POST", "/api/approvals", { action: "decide", id: req2, decision: "approved", note: "me" });
check("Requester cannot approve their own exception (403)", r.status === 403 && /own request/.test(r.body.error), r.body);
check("…and the refusal is logged with its reason", sql(`SELECT COUNT(*) n FROM activity_logs WHERE action='permission.rejected' AND entity_id='/api/approvals' AND metadata_json LIKE '%own request%'`)[0].n === 1
  && sql(`SELECT COUNT(*) n FROM activity_logs WHERE action='permission.rejected'`)[0].n === refusalsBefore + 1);
r = await api("supervisor", "GET", "/api/approvals");
check("Own request shows canDecide = false", r.body.approvals.find(a => a.id === req2)?.canDecide === false, r.body.approvals);
threw = false;
try { sql(`UPDATE approval_requests SET status='approved', decided_by_employee_id=requested_by_employee_id WHERE id=${req2}`); } catch { threw = true; }
check("The database itself refuses self-approval (CHECK)", threw && sql(`SELECT status FROM approval_requests WHERE id=${req2}`)[0].status === "pending");
r = await api("admin", "POST", "/api/approvals", { action: "decide", id: req2, decision: "rejected", note: "Get the phone from the customer" });
check("A different approver (admin) can decide it", r.status === 200, r.body);
r = await api("supervisor", "POST", "/api/approvals", { action: "request", orderId: O(5104), items: ["phone"], reason: "Second try after rejection" });
const req3 = r.body?.id;
check("After a rejection a new request can be made", r.status === 200 && req3, r.body);
r = await api("salesB", "POST", "/api/approvals", { action: "withdraw", id: req3 });
check("Only the requester can withdraw", r.status === 403, r);
r = await api("supervisor", "POST", "/api/approvals", { action: "withdraw", id: req3 });
check("Requester withdraws", r.status === 200 && sql(`SELECT status FROM approval_requests WHERE id=${req3}`)[0].status === "withdrawn", r.body);

// 6. Refused-action log: dedupe and engine refusals (audit findings 2 and 3) --------------
const rej = () => sql(`SELECT id, entity_type, entity_id, metadata_json FROM activity_logs WHERE action='permission.rejected' AND actor_employee_id=${empId("sales")} ORDER BY id`);
const n0 = rej().length;
for (let i = 0; i < 4; i++) await api("sales", "GET", "/api/board");
let rows = rej();
const boardRow = rows.filter(x => x.entity_id === "/api/board");
check("Four quick retries of the same refusal make one row", rows.length === n0 + 1 && boardRow.length === 1, rows.slice(n0));
check("…which counts the 3 repeats", JSON.parse(boardRow[0].metadata_json).repeats === 3, boardRow[0]?.metadata_json);
await api("sales", "GET", "/api/approvals?status=bogus"); // 400, not a refusal
await api("sales", "GET", "/api/settings");
rows = rej();
check("A different refusal is a new row", rows.length === n0 + 2 && rows.at(-1).entity_id === "/api/settings", rows.slice(n0));
await newOrder(5105);
r = await api("salesB", "POST", "/api/orders/confirmation", { orderId: O(5105), outcome: "confirmed", checklist: FULL });
check("Engine ownership refusal (not claimed) is 403", r.status === 403, r.body);
check("…and is now logged with its reason (engine.js)", sql(`SELECT COUNT(*) n FROM activity_logs WHERE action='permission.rejected' AND actor_employee_id=${empId("salesB")} AND entity_id='/api/orders/confirmation' AND metadata_json LIKE '%Claim this order%'`)[0].n === 1);
r = await api("warehouse", "POST", "/api/orders/claim", { orderId: O(5105) });
check("Handler-level permission refusal is 403", r.status === 403, r.body);
check("…and logged (requirePermissionFromAuth)", sql(`SELECT COUNT(*) n FROM activity_logs WHERE action='permission.rejected' AND actor_employee_id=${empId("warehouse")} AND entity_id='orders.claim'`)[0].n === 1);
r = await api("admin", "GET", "/api/board");
check("Allowed requests are not logged as refused", r.status === 200 && sql(`SELECT COUNT(*) n FROM activity_logs WHERE action='permission.rejected' AND actor_employee_id=${empId("admin")}`)[0].n === 0);

// 7. Manager board -----------------------------------------------------------------------
const b = r.body;
check("Board returns the KPI set", ["open", "awaitingConfirmation", "awaitingStock", "awaitingPreparation", "delayed", "deliveryToday", "deliveredToday", "cancellationRequests"].every(k => Number.isInteger(b.kpis[k])) && b.kpis.returnRequests === null, b.kpis);
check("Board counts the delayed order", b.kpis.delayed >= 1 && b.columns.some(c => c.items.some(i => i.shopify_order_id === O(5102) && i.delay.delayed)), b.kpis);
check("Board has the 9 stage columns", b.columns.length === 9 && b.columns.every(c => Number.isInteger(c.count)), b.columns.map(c => c.key));
check("Board SLA split adds up to awaiting confirmation", b.sla.onTime + b.sla.atRisk + b.sla.breached === b.kpis.awaitingConfirmation, { sla: b.sla, k: b.kpis.awaitingConfirmation });
check("Board workload lists active staff with open and delayed counts", b.workload.some(w => w.id === empId("sales") && w.open >= 1), b.workload);
check("Board is indicators-only", b.delayMode === "indicators");
r = await api("admin", "GET", "/api/board?q=5103");
check("Board search by order number", r.body.kpis.open === 1 && r.body.columns.some(c => c.items.some(i => i.shopify_order_id === O(5103))), r.body.kpis);
r = await api("admin", "GET", "/api/board?method=bosta");
check("Board refuses an unknown method filter", r.status === 400, r.body);
r = await api("supervisor", "GET", "/api/board");
check("Supervisor has the board (board.view)", r.status === 200);

// 8. My Work summary ----------------------------------------------------------------------
r = await api("sales", "GET", "/api/my-work");
const s = r.body.summary;
check("My Work summary has assigned / overdue / due soon / high priority / approvals", s && ["assigned", "overdue", "dueSoon", "highPriority", "pendingApprovals"].every(k => Number.isInteger(s[k])) && s.tickets === null, s);
check("Sales' own approvals scope is 'mine'", s?.pendingApprovalsScope === "mine");
check("Queue items carry order status and delay", (r.body.sections.find(x => x.items?.length)?.items[0] || {}).delay !== undefined, r.body.sections.map(x => x.key));

// 9. Rollback 011, then re-apply --------------------------------------------------------------
const counts = () => sql(`SELECT (SELECT COUNT(*) FROM employees) e, (SELECT COUNT(*) FROM roles) r, (SELECT COUNT(*) FROM role_permissions) g, (SELECT COUNT(*) FROM sales_order_workflows) w, (SELECT COUNT(*) FROM activity_logs) a`)[0];
const keep = counts();
sql(`CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TEXT)`);
localSqlFile(STATE, ROLLBACK);
check("Rollback removes the 011 tables", sql(`SELECT COUNT(*) n FROM sqlite_master WHERE name IN ('ops_holidays','approval_requests','uq_idempotency_keys_actor','idx_activity_logs_actor_action_created')`)[0].n === 0);
check("Rollback restores the pre-011 label exactly", sql(`SELECT name_ar FROM roles WHERE code='retention'`)[0].name_ar === "مرهم العملاء");
check("Rollback keeps employees, roles, grants, orders and the activity log", JSON.stringify(counts()) === JSON.stringify(keep), { keep, now: counts() });
check("Rollback keeps the 010 tables", sql(`SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name IN ('idempotency_keys','outbox')`)[0].n === 2);
r = await api("admin", "GET", "/api/my-work");
check("My Work still answers with 011 tables missing (degrades, no 500)", r.status === 200 && r.body.summary.pendingApprovals === 0, r.status);
localSqlFile(STATE, MIG);
check("Re-applying 011 restores tables and label", sql(`SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name IN ('ops_holidays','approval_requests')`)[0].n === 2
  && sql(`SELECT name_ar FROM roles WHERE code='retention'`)[0].name_ar === "الاحتفاظ بالعملاء");

console.log(`\nNILE 011: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
