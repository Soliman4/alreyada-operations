// Operations Phase 1: order intake (webhook + poll), confirmation, SOP stage,
// SLA working hours, cancellation risk -> Retention decision. Local only.
import crypto from "node:crypto";
import { localSql } from "./local-sql.mjs";

const BASE = "http://127.0.0.1:8799";
const MOCK = "http://127.0.0.1:8798";
const SHOP = "alreyada-checkout-test.myshopify.com";
const SECRET = "local-test-secret-only";
const STATE = process.env.STATE;
const USERS = { admin: "107628200166", sales: "2001", salesB: "2003", warehouse: "2004", shipping: "2006", supervisor: "2007" };
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(sub) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ iss: `https://${SHOP}/admin`, dest: `https://${SHOP}`, aud: "460e572f3a8fa90fd5a5885e4077c2f5", sub: USERS[sub], exp: now + 300, nbf: now - 5 });
  return `${h}.${p}.${crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url")}`;
}
async function api(user, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { Authorization: `Bearer ${token(user)}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, body: json };
}
async function webhook(topic, payload, { id = crypto.randomUUID(), shop = SHOP, secret = SECRET, sign = true } = {}) {
  const raw = JSON.stringify(payload);
  const headers = { "Content-Type": "application/json", "X-Shopify-Topic": topic, "X-Shopify-Shop-Domain": shop, "X-Shopify-Webhook-Id": id };
  if (sign) headers["X-Shopify-Hmac-Sha256"] = crypto.createHmac("sha256", secret).update(raw).digest("base64");
  const r = await fetch(`${BASE}/webhooks/shopify`, { method: "POST", headers, body: raw });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, body: json };
}
const mock = async (path, body) => (await fetch(MOCK + path, { method: "POST", body: body ? JSON.stringify(body) : undefined })).json();
const sql = q => localSql(STATE, q);
let pass = 0, fail = 0;
const groups = {};
function check(group, name, cond, extra) {
  groups[group] = groups[group] || [0, 0];
  if (cond) { pass++; groups[group][0]++; console.log("PASS", `[${group}]`, name); }
  else { fail++; groups[group][1]++; console.log("FAIL", `[${group}]`, name, JSON.stringify(extra)?.slice(0, 700)); }
}
const O = n => `gid://shopify/Order/${n}`;
const CHECKLIST = Object.fromEntries(["customer", "phone", "address", "items", "price", "payment", "delivery_expectation", "notes", "ready_to_receive"].map(k => [k, true]));
const confirm = (user, n, body) => api(user, "POST", "/api/orders/confirmation", { orderId: O(n), ...body });
const wf = n => sql(`SELECT * FROM sales_order_workflows WHERE shopify_order_id = '${O(n)}'`)[0];
const detail = async n => (await api("supervisor", "GET", `/api/orders/detail?orderId=${encodeURIComponent(O(n))}`)).body;
const later = min => new Date(Date.now() + min * 60000).toISOString();
const restPayload = (n, extra = {}) => ({
  id: n, admin_graphql_api_id: O(n), name: `#${n}`, created_at: "2026-11-22T08:00:00Z", total_price: "1500.00", currency: "EGP",
  source_name: "web", tags: "", cancelled_at: null, fulfillment_status: null, customer: { tags: "" }, ...extra,
});

// Placeholder installed-shop row (local only; no real token).
sql(`INSERT OR IGNORE INTO shopify_tokens (shop_domain, access_token_ciphertext, access_token_iv, refresh_token_ciphertext, refresh_token_iv, access_token_expires_at, refresh_token_expires_at, scope) VALUES ('${SHOP}', 'x', 'x', 'x', 'x', '2099-01-01', '2099-01-01', 'write_orders')`);

// =====================================================================
// A) Order intake: webhooks + poll
// =====================================================================
let G = "intake";
// Created 10 minutes ago, so the "24 hours = not reached" rule does not fire on the first attempt.
const RECENT = new Date(Math.floor((Date.now() - 10 * 60000) / 1000) * 1000).toISOString();
await mock("/__add_order", { n: 3401, rate: "gdl", opts: { total: "60000.00", customer: "عميل قيمة عالية", createdAt: RECENT } });
let r = await webhook("orders/create", restPayload(3401), { sign: false });
check(G, "Unsigned webhook rejected (401)", r.status === 401, r);
r = await webhook("orders/create", restPayload(3401), { secret: "wrong-secret" });
check(G, "Wrong HMAC rejected (401)", r.status === 401, r);
r = await webhook("orders/create", restPayload(3401), { shop: "unknown-shop.myshopify.com" });
check(G, "Unknown shop rejected", r.status === 404, r);
const hookId = crypto.randomUUID();
r = await webhook("orders/create", restPayload(3401, { created_at: RECENT, total_price: "60000.00", customer: { tags: "VIP, loyal" } }), { id: hookId });
let row = wf(3401);
check(G, "orders/create creates the workflow row", r.status === 200 && r.body.result === "created" && row, r.body);
check(G, "New order: SOP stage 'created', confirmation pending", row?.ops_stage === "created" && row?.confirmation_status === "pending", row);
check(G, "Customer tag VIP sets segment vip (setting-driven)", row?.order_value_segment === "vip", row?.order_value_segment);
check(G, "Source web mapped to website; Shopify created time stored", row?.order_source === "website" && row?.order_created_at === RECENT, row);
r = await webhook("orders/create", restPayload(3401), { id: hookId });
check(G, "Same webhook id twice is ignored (idempotent)", r.body?.duplicate === true && sql(`SELECT COUNT(*) n FROM order_stage_events WHERE shopify_order_id='${O(3401)}'`)[0].n === 1, r.body);
r = await webhook("orders/updated", restPayload(9999));
check(G, "orders/updated for an unknown order is ignored (no row)", r.body?.ignored === true && !wf(9999), r.body);
await mock("/__add_order", { n: 3402, rate: "gdl", opts: { total: "30000.00", createdAt: new Date(Date.now() - 3600e3).toISOString() } });
await fetch(`${BASE}/__scheduled?cron=*/5+*+*+*+*`);
await new Promise(res => setTimeout(res, 2500));
row = wf(3402);
check(G, "Cron poll picks up an order the webhook missed", row?.confirmation_status === "pending" && row?.order_value_segment === "25k_50k", row);
check(G, "Poll cursor stored", Boolean(sql(`SELECT value_json FROM app_settings WHERE key='ops.order_poll_cursor'`)[0]?.value_json));
check(G, "No customer data stored from the webhook", !JSON.stringify(sql(`SELECT * FROM webhook_events`)).includes("loyal"));

// =====================================================================
// B) Confirmation desk
// =====================================================================
G = "confirmation";
r = await api("sales", "GET", "/api/my-work");
let q = r.body.sections.find(s => s.key === "confirm_queue")?.items || [];
let item = q.find(i => i.shopify_order_id === O(3401));
check(G, "Confirmation queue lists the new unclaimed order", Boolean(item), r.body.roleSections);
check(G, "High-value order gets priority P1 and an SLA state", item?.sla?.priority === "P1" && ["on_time", "at_risk", "breached"].includes(item?.sla?.state), item?.sla);
r = await confirm("sales", 3401, { outcome: "confirmed", checklist: CHECKLIST });
check(G, "Cannot confirm before claiming", r.status === 403, r);
await api("sales", "POST", "/api/orders/claim", { orderId: O(3401) });
r = await confirm("sales", 3401, { outcome: "confirmed", checklist: { ...CHECKLIST, address: false } });
check(G, "Confirmation needs every checklist item", r.status === 400 && r.body.code === "checklist_incomplete" && r.body.missing.includes("address"), r.body);
r = await confirm("warehouse", 3401, { outcome: "not_reached", nextContactAt: later(20) });
check(G, "Warehouse cannot record confirmation (orders.confirm)", r.status === 403, r);
r = await confirm("sales", 3401, { outcome: "not_reached" });
check(G, "Not reached needs the next contact time", r.status === 400 && r.body.code === "next_contact_required", r.body);
r = await confirm("sales", 3401, { outcome: "not_reached", channel: "call", nextContactAt: later(15) });
row = wf(3401);
check(G, "Attempt 1/3 recorded: pending with next contact", r.status === 200 && row.confirmation_status === "pending" && row.next_contact_at && row.contact_attempts === 1, { body: r.body, row });
r = await confirm("sales", 3401, { outcome: "not_reached", channel: "whatsapp", nextContactAt: later(120) });
r = await confirm("sales", 3401, { outcome: "not_reached", channel: "call" });
row = wf(3401);
check(G, "Attempt 3/3 without answer flags 'not reached'", r.status === 200 && row.confirmation_status === "not_reached" && !row.next_contact_at, { body: r.body, row });
const logs = sql(`SELECT channel, purpose, sequence_step, employee_id FROM sales_contact_logs WHERE shopify_order_id='${O(3401)}' ORDER BY id`);
check(G, "Attempts history: channel, purpose, step 1-2-3, employee", logs.length === 3 && logs.map(l => l.sequence_step).join() === "1,2,3" && logs.map(l => l.channel).join() === "call,whatsapp,call" && logs.every(l => l.purpose === "confirmation" && l.employee_id), logs);
r = await api("supervisor", "GET", "/api/my-work");
check(G, "Shift manager queue: customers not reached", r.body.sections.some(s => s.key === "confirm_not_reached" && s.items.some(i => i.shopify_order_id === O(3401))), r.body.roleSections);

await mock("/__add_order", { n: 3403, rate: "gdl", opts: {} });
await webhook("orders/create", restPayload(3403));
await api("sales", "POST", "/api/orders/claim", { orderId: O(3403) });
r = await confirm("sales", 3403, { outcome: "data_missing", missingFields: [] });
check(G, "Data missing needs at least one field", r.status === 400, r.body);
r = await confirm("sales", 3403, { outcome: "data_missing", missingFields: ["address", "recipient"], notes: "Building number missing" });
row = wf(3403);
check(G, "Data missing stored with the fields", r.status === 200 && row.confirmation_status === "data_missing" && JSON.parse(row.confirmation_missing_json).join() === "address,recipient", row);
await api("warehouse", "POST", "/api/orders/workflow", { orderId: O(3403), stockStatus: "available" });
const av = await api("sales", "GET", `/api/delivery/availability?orderId=${encodeURIComponent(O(3403))}&days=21`);
const slot = av.body.routes?.[0]?.dates.flatMap(d => d.slots.filter(s => s.status === "available").map(s => ({ date: d.date, slotId: s.slotId }))).at(-1);
r = await api("sales", "POST", "/api/orders/fulfillment/action", { orderId: O(3403), action: "book", areaId: av.body.area?.id, slotId: slot?.slotId, date: slot?.date });
check(G, "Booking refused until the order is confirmed (D1)", r.status === 409 && r.body.code === "not_confirmed", r.body);
r = await confirm("sales", 3403, { outcome: "confirmed", checklist: CHECKLIST, orderSource: "whatsapp" });
row = wf(3403);
check(G, "Confirmed: who, when, checklist and source stored", r.status === 200 && row.confirmation_status === "confirmed" && row.confirmed_by_employee_id && row.confirmed_at && row.order_source === "whatsapp" && JSON.parse(row.confirmation_checklist_json).address === true, row);
check(G, "Confirmed + stock available: SOP stage 'ready'", row.ops_stage === "ready", row.ops_stage);
r = await confirm("sales", 3403, { outcome: "confirmed", checklist: CHECKLIST });
check(G, "Already confirmed cannot be confirmed again", r.status === 409, r.body);
r = await api("sales", "POST", "/api/orders/fulfillment/action", { orderId: O(3403), action: "book", areaId: av.body.area.id, slotId: slot.slotId, date: slot.date });
check(G, "After confirmation the booking works", r.status === 200 && r.body.workflow.fulfillment_status === "gdl_booked", r.body);
const stages = sql(`SELECT to_stage FROM order_stage_events WHERE shopify_order_id='${O(3403)}' ORDER BY id`).map(e => e.to_stage);
check(G, "Stage history created → confirmation → … → scheduled", stages[0] === "created" && stages.includes("confirmation") && stages.at(-1) === "scheduled", stages);
const d = await detail(3403);
check(G, "Workspace returns operations info (stage, confirmation, SLA, events)", d.operations?.opsStage === "scheduled" && d.operations?.confirmation === "confirmed" && d.operations?.stageEvents?.length >= 3, d.operations);
check(G, "Shopify payment / fulfillment untouched", d.order.displayFinancialStatus === "PAID" && d.order.displayFulfillmentStatus === "UNFULFILLED");

// =====================================================================
// C) Cancellation risk -> Retention decision (SOP: never cancel directly)
// =====================================================================
G = "cancel-risk";
await mock("/__add_order", { n: 3404, rate: "gdl", opts: {} });
await webhook("orders/create", restPayload(3404));
await api("sales", "POST", "/api/orders/claim", { orderId: O(3404) });
r = await confirm("sales", 3404, { outcome: "changed_mind" });
check(G, "Changed mind needs the customer's reason", r.status === 400, r.body);
r = await confirm("sales", 3404, { outcome: "changed_mind", notes: "Found it cheaper elsewhere" });
row = wf(3404);
check(G, "Changed mind → cancellation risk, order NOT cancelled", r.status === 200 && row.cancel_risk === 1 && row.stage !== "cancelled" && row.ops_stage === "cancel_risk", row);
r = await api("supervisor", "GET", "/api/my-work");
check(G, "Shift manager sees the cancellation-risk queue", r.body.sections.some(s => s.key === "cancel_risk" && s.items.some(i => i.shopify_order_id === O(3404))), r.body.roleSections);
r = await api("sales", "POST", "/api/orders/cancel-risk", { orderId: O(3404), decision: "cancel_approved", notes: "x" });
check(G, "Sales cannot decide a cancellation risk", r.status === 403, r);
r = await api("supervisor", "POST", "/api/orders/cancel-risk", { orderId: O(3404), decision: "retained" });
check(G, "Decision needs the Retention outcome notes", r.status === 400, r.body);
r = await api("supervisor", "POST", "/api/orders/cancel-risk", { orderId: O(3404), decision: "retained", notes: "Offered free delivery; customer keeps the order" });
row = wf(3404);
check(G, "Retained: risk cleared, outcome stored, order continues", r.status === 200 && row.cancel_risk === 0 && row.cancel_risk_outcome === "retained" && row.stage !== "cancelled" && row.ops_stage !== "cancel_risk", row);

// Late cancellation on a booked order (through the Phase 2 contact endpoint)
const tagsBefore = (await mock("/__orders")).find(o => o.id === O(3403)).tags;
r = await api("sales", "POST", "/api/orders/workflow/contact", { orderId: O(3403), outcome: "customer_cancelled", notes: "Customer wants to cancel at the door" });
row = wf(3403);
const booking = sql(`SELECT status FROM delivery_bookings WHERE shopify_order_id='${O(3403)}'`)[0];
check(G, "'Customer cancelled' on a booked order → risk; booking kept", r.status === 200 && r.body.cancelRisk === true && row.cancel_risk === 1 && row.stage === "in_fulfillment" && booking.status !== "cancelled", { body: r.body, row, booking });
check(G, "Managed tags untouched while the risk is open", JSON.stringify((await mock("/__orders")).find(o => o.id === O(3403)).tags) === JSON.stringify(tagsBefore));
r = await api("sales", "POST", "/api/orders/fulfillment/action", { orderId: O(3403), action: "book", areaId: av.body.area.id, slotId: slot.slotId, date: slot.date });
check(G, "Rescheduling blocked while a cancellation risk is open", r.status === 409, r.body);
r = await api("supervisor", "POST", "/api/orders/cancel-risk", { orderId: O(3403), decision: "cancel_approved", notes: "Customer insists after Retention call" });
row = wf(3403);
const booking2 = sql(`SELECT status FROM delivery_bookings WHERE shopify_order_id='${O(3403)}'`)[0];
const so = (await mock("/__orders")).find(o => o.id === O(3403));
check(G, "Cancel approved → app order cancelled, slot released", r.status === 200 && row.stage === "cancelled" && row.cancel_risk_outcome === "cancel_approved" && booking2.status === "cancelled", { row, booking2 });
check(G, "Managed tags removed, unrelated tags kept", !so.tags.some(t => /^(fulfillment_|delivery_date_|route_)/.test(t)) && so.tags.includes("instagram"), so.tags);
check(G, "Shopify order itself is NOT cancelled by the app", so.cancelledAt === null && !(await mock("/__calls")).some(c => /cancel/i.test(c.op || "")));
const acts = sql(`SELECT action FROM activity_logs WHERE entity_id='${O(3403)}'`).map(a => a.action);
check(G, "Audit log has the risk and the decision", acts.includes("order.cancel_risk") && acts.includes("order.cancel_risk_resolved"), acts);

// =====================================================================
// D) SLA working hours (D9: 10:00-22:00 Cairo, Friday closed)
// =====================================================================
G = "sla";
await mock("/__add_order", { n: 3405, rate: "gdl", opts: { createdAt: "2026-11-20T10:00:00Z" } }); // Friday 12:00 Cairo
await webhook("orders/create", restPayload(3405, { created_at: "2026-11-20T10:00:00Z" }));
let s = (await detail(3405)).operations.sla;
check(G, "Order on Friday (closed): first action due Saturday 10:30 Cairo", s.firstActionDue === "2026-11-21T08:30:00.000Z", s);
check(G, "Same-day target = Saturday 22:00 Cairo; escalation Saturday 12:00", s.targetDue === "2026-11-21T20:00:00.000Z" && s.escalateAt === "2026-11-21T10:00:00.000Z", s);
await mock("/__add_order", { n: 3406, rate: "gdl", opts: { createdAt: "2026-11-22T19:50:00Z" } }); // Sunday 21:50 Cairo
await webhook("orders/create", restPayload(3406, { created_at: "2026-11-22T19:50:00Z" }));
s = (await detail(3406)).operations.sla;
check(G, "Order at 21:50: 10 min tonight + 20 min next morning → Monday 10:20", s.firstActionDue === "2026-11-23T08:20:00.000Z", s);
r = await api("admin", "POST", "/api/settings", { key: "ops.hours", value: { start: "22:00", end: "10:00", closed_days: [] } });
check(G, "Invalid working hours rejected", r.status === 400, r.body);
r = await api("supervisor", "POST", "/api/settings", { key: "ops.hours", value: { start: "09:00", end: "21:00", closed_days: [5] } });
check(G, "Only admins change working hours", r.status === 403, r);

// =====================================================================
// E) Views, legacy rows, separation from Shopify statuses
// =====================================================================
G = "views";
r = await api("supervisor", "GET", "/api/orders?view=cancel_risk");
check(G, "Orders view: cancellation risk", r.status === 200, r.body);
r = await api("supervisor", "GET", "/api/orders?view=not_reached");
check(G, "Orders view: not reached lists 3401", r.body.orders?.some(o => o.id === O(3401)), r.body.orders?.map(o => o.id));
r = await api("supervisor", "GET", "/api/orders?view=high_value");
check(G, "Orders view: high value / VIP lists 3401", r.body.orders?.some(o => o.id === O(3401)), r.body.orders?.map(o => o.id));
r = await api("supervisor", "GET", "/api/orders?view=confirm");
check(G, "Orders view: awaiting confirmation lists the polled order", r.body.orders?.some(o => o.id === O(3402)) && r.body.orders.find(o => o.id === O(3402)).workflow?.ops_stage, r.body.orders?.map(o => o.id));
sql(`INSERT INTO sales_order_workflows (shop_domain, shopify_order_id, order_name, stage, contact_status) VALUES ('${SHOP}', '${O(3407)}', '#3407', 'awaiting_shipping_method', 'customer_confirmed')`);
await mock("/__add_order", { n: 3407, rate: "gdl", opts: {} });
check(G, "Pre-009 row confirmed by Phase 2 contact counts as confirmed (no data migration)", (await detail(3407)).operations.confirmation === "confirmed");

console.log(`\nPHASE 1: ${pass} passed, ${fail} failed`);
console.log(JSON.stringify(groups));
process.exit(fail ? 1 : 0);
