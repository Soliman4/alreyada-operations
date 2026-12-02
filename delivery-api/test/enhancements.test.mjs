// Delivery Management enhancements: routes/areas delete-or-deactivate, Shopify
// Locations sync, and Delivered -> Shopify fulfillment. Runs after acceptance-test.mjs
// on the same local Worker + mock Shopify (fake data only, never production).
import crypto from "node:crypto";
import { localSql } from "./local-sql.mjs";

const BASE = "http://127.0.0.1:8799";
const MOCK = "http://127.0.0.1:8798";
const SHOP = "alreyada-checkout-test.myshopify.com";
const STATE = process.env.STATE; // local D1 state folder (for activity-log checks)
const USERS = { admin: "107628200166", sales: "2001", salesB: "2003", warehouse: "2004", branchAlex: "2005", shipping: "2006", supervisor: "2007", branchAbbas: "2008" };
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(sub) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ iss: `https://${SHOP}/admin`, dest: `https://${SHOP}`, aud: "460e572f3a8fa90fd5a5885e4077c2f5", sub: USERS[sub], exp: now + 300, nbf: now - 5 });
  return `${h}.${p}.${crypto.createHmac("sha256", "local-test-secret-only").update(`${h}.${p}`).digest("base64url")}`;
}
async function api(user, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { Authorization: `Bearer ${token(user)}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, body: json };
}
const mock = async (path, body) => (await fetch(MOCK + path, { method: "POST", body: body ? JSON.stringify(body) : undefined })).json();
const shopifyOrder = async id => (await mock("/__orders")).find(o => o.id === id);
const calls = async op => (await mock("/__calls")).filter(c => c.op === op);
const sql = q => localSql(STATE, q);
let pass = 0, fail = 0;
const results = [];
function check(group, name, cond, extra) {
  results.push({ group, name, ok: Boolean(cond) });
  if (cond) { pass++; console.log("PASS", `[${group}]`, name); } else { fail++; console.log("FAIL", `[${group}]`, name, JSON.stringify(extra)?.slice(0, 600)); }
}
const O = n => `gid://shopify/Order/${n}`;
const act = (user, n, action, extra = {}) => api(user, "POST", "/api/orders/fulfillment/action", { orderId: O(n), action, ...extra });

// Bring an order to "booked" (GDL) or "with driver" (Express) through the real API.
async function prepare(n, rate, opts = {}, { areaId = null, routeId = null } = {}) {
  await mock("/__add_order", { n, rate, opts });
  await api("sales", "POST", "/api/orders/claim", { orderId: O(n) });
  const st = await api("warehouse", "POST", "/api/orders/workflow", { orderId: O(n), stockStatus: "available" });
  await api("sales", "POST", "/api/orders/confirmation", { orderId: O(n), outcome: "confirmed", checklist: Object.fromEntries(["customer","phone","address","items","price","payment","delivery_expectation","notes","ready_to_receive"].map(k => [k, true])) });
  const q = `/api/delivery/availability?orderId=${encodeURIComponent(O(n))}&days=28${areaId ? `&areaId=${areaId}` : ""}`;
  const av = await api("sales", "GET", q);
  const routes = (av.body?.routes || []).filter(r => !routeId || r.id === routeId);
  const slot = routes.flatMap(r => r.dates.flatMap(d => d.slots.filter(s => s.status === "available").map(s => ({ date: d.date, slotId: s.slotId })))).at(-1);
  if (!slot) return { error: "no slot", st: st.body, av: av.body };
  const booked = await act("sales", n, "book", { areaId: av.body.area.id, slotId: slot.slotId, date: slot.date });
  if (rate === "express") {
    await act("shipping", n, "shipday_done");
    await act("shipping", n, "assign_shipday");
  }
  return { booked: booked.body, slot, areaId: av.body.area.id };
}

// =====================================================================
// 1) Routes and areas
// =====================================================================
const G = "routes/areas";
const govs = (await api("admin", "GET", "/api/governorates")).body.governorates;
const alex = govs.find(g => /alex/i.test(`${g.name_en} ${g.code}`));

// Unused route -> permanent delete
let res = await api("admin", "POST", "/api/admin/routes", { code: "T-UNUSED", name_ar: "خط تجريبي", default_capacity: 5 });
const unusedRoute = res.body.route.id;
res = await api("sales", "DELETE", `/api/admin/routes/${unusedRoute}`);
check(G, "Sales cannot delete a route (delivery.schedule.manage required)", res.status === 403, res);
res = await api("supervisor", "DELETE", `/api/admin/routes/${unusedRoute}`);
check(G, "Supervisor role cannot delete a route (has no delivery.schedule.manage)", res.status === 403, res);
res = await api("admin", "DELETE", `/api/admin/routes/${unusedRoute}`);
check(G, "Delete an unused route: permanently deleted", res.status === 200 && res.body.result === "deleted", res);
res = await api("admin", "GET", "/api/admin/routes");
check(G, "Deleted route no longer listed", !res.body.routes.some(r => r.id === unusedRoute), res.body.routes.map(r => r.code));
check(G, "Route rows really removed (days, slots, route)", sql(`SELECT (SELECT COUNT(*) FROM delivery_routes WHERE id=${unusedRoute}) + (SELECT COUNT(*) FROM delivery_route_days WHERE route_id=${unusedRoute}) AS n`)[0].n === 0);
res = await api("admin", "DELETE", "/api/admin/routes/999999");
check(G, "Unknown / other-shop route id returns 404", res.status === 404, res);

// A route + area with history
res = await api("admin", "POST", "/api/admin/areas", { governorate_id: alex.id, name_ar: "حي الاختبار", name_en: "Test District", area_type: "district" });
const histArea = res.body.area.id;
res = await api("admin", "POST", "/api/admin/routes", { code: "T-HIST", name_ar: "خط له سجل", default_capacity: 5 });
const histRoute = res.body.route.id;
await api("admin", "PUT", `/api/admin/routes/${histRoute}/areas`, { areas: [{ area_id: histArea, stop_order: 1 }] });
await api("admin", "PUT", `/api/admin/routes/${histRoute}/schedule`, { days: [0, 1, 2, 3, 4, 5, 6].map(weekday => ({ weekday, enabled: true, slots: [{ start_time: "18:00", end_time: "21:00", capacity_override: 5, active: true }] })) });
const h1 = await prepare(3201, "gdl", { customer: "اختبار سجل" }, { areaId: histArea, routeId: histRoute });
check(G, "Setup: order booked on the test route", h1.booked?.workflow?.fulfillment_status === "gdl_booked", h1);

res = await api("admin", "DELETE", `/api/admin/routes/${histRoute}`);
check(G, "Route with a booking is deactivated, not deleted", res.status === 200 && res.body.result === "deactivated" && res.body.usage.bookings === 1, res);
res = await api("admin", "GET", "/api/admin/routes");
check(G, "Deactivated route still listed as inactive", res.body.routes.some(r => r.id === histRoute && Number(r.active) === 0), res.body.routes);
res = await api("sales", "GET", `/api/orders/detail?orderId=${encodeURIComponent(O(3201))}`);
check(G, "Historical booking still readable with its route", res.body.booking?.route_code === "T-HIST" && res.body.booking?.area_name_ar === "حي الاختبار", res.body.booking);

await mock("/__add_order", { n: 3202, rate: "gdl", opts: {} });
await api("sales", "POST", "/api/orders/claim", { orderId: O(3202) });
await api("warehouse", "POST", "/api/orders/workflow", { orderId: O(3202), stockStatus: "available" });
await api("sales", "POST", "/api/orders/confirmation", { orderId: O(3202), outcome: "confirmed", checklist: Object.fromEntries(["customer","phone","address","items","price","payment","delivery_expectation","notes","ready_to_receive"].map(k => [k, true])) });
res = await api("sales", "GET", `/api/delivery/availability?orderId=${encodeURIComponent(O(3202))}&areaId=${histArea}`);
check(G, "Inactive route is not offered for new bookings", res.status === 200 && !res.body.routes.some(r => r.id === histRoute), res.body);
res = await act("sales", 3202, "book", { areaId: histArea, slotId: h1.slot.slotId, date: h1.slot.date });
check(G, "Booking an inactive route's slot is refused", res.status >= 400, res);
res = await api("sales", "GET", "/api/delivery/calendar?days=7");
check(G, "Inactive route hidden from the capacity calendar", !res.body.routes.some(r => r.id === histRoute), res.body.routes.map(r => r.code));

res = await api("admin", "DELETE", `/api/admin/areas/${histArea}`);
check(G, "Area referenced by a booking is deactivated, not deleted", res.status === 200 && res.body.result === "deactivated" && res.body.usage.bookings === 1, res);
res = await api("sales", "GET", `/api/orders/detail?orderId=${encodeURIComponent(O(3201))}`);
check(G, "Booking keeps its original area name after deactivation", res.body.booking?.area_name_ar === "حي الاختبار" && Number(res.body.booking?.area_id) === histArea, res.body.booking);
res = await api("sales", "GET", `/api/delivery/availability?orderId=${encodeURIComponent(O(3202))}&areaId=${histArea}`);
check(G, "Inactive area cannot be used for new bookings", res.status === 404, res);
res = await api("admin", "GET", `/api/admin/areas?governorate_id=${alex.id}`);
check(G, "Default area list (used for route setup) hides inactive areas", !res.body.areas.some(a => a.id === histArea), res.body.areas.map(a => a.id));
res = await api("admin", "GET", `/api/admin/areas?governorate_id=${alex.id}&include_inactive=1`);
check(G, "Admin area list shows the inactive area with its status", res.body.areas.some(a => a.id === histArea && Number(a.active) === 0), res.body.areas.map(a => [a.id, a.active]));

res = await api("admin", "POST", "/api/admin/areas", { governorate_id: alex.id, name_ar: "منطقة غير مستخدمة", area_type: "district" });
const unusedArea = res.body.area.id;
res = await api("admin", "DELETE", `/api/admin/areas/${unusedArea}`);
check(G, "Delete an unused area: permanently deleted", res.status === 200 && res.body.result === "deleted", res);
check(G, "Unused area row removed", sql(`SELECT COUNT(*) AS n FROM delivery_areas WHERE id=${unusedArea}`)[0].n === 0);
res = await api("admin", "DELETE", "/api/admin/areas/999999");
check(G, "Unknown area id returns 404", res.status === 404, res);

const logs = sql(`SELECT action FROM activity_logs WHERE action IN ('delivery.route.delete','delivery.route.deactivate','delivery.area.delete','delivery.area.deactivate')`).map(r => r.action);
check(G, "All four operations written to the activity log", ["delivery.route.delete", "delivery.route.deactivate", "delivery.area.delete", "delivery.area.deactivate"].every(a => logs.includes(a)), logs);
check(G, "No booking, call log or booking event was deleted", sql(`SELECT COUNT(*) AS n FROM delivery_bookings WHERE shopify_order_id='${O(3201)}'`)[0].n === 1);

// =====================================================================
// 2) Shopify Locations sync
// =====================================================================
const L = "locations";
const before = (await api("admin", "GET", "/api/settings")).body.branches;
const byId = (list, id) => list.find(b => b.location_id === id);
const LOC = n => `gid://shopify/Location/${n}`;
await mock("/__locations", [
  { id: LOC(1), name: "Main Warehouse", isActive: true },
  { id: LOC(11), name: "Abbas Branch", isActive: true },          // renamed in Shopify
  { id: LOC(12), name: "Damietta", isActive: false },             // deactivated in Shopify
  { id: LOC(13), name: "Alexandria", isActive: true },
  // Mokattam (14) removed from Shopify
  { id: LOC(15), name: "Giza Warehouse", isActive: true },        // new
  { id: LOC(16), name: "Alexandria", isActive: true },            // new, same name as 13
]);
res = await api("admin", "POST", "/api/settings/branches/refresh", {});
check(L, "Fetch locations from Shopify (sync succeeds)", res.status === 200 && res.body.summary.found === 6, res.body);
check(L, "Sync summary: 2 new, 1 missing", res.body.summary.added === 2 && res.body.summary.missing === 1, res.body.summary);
const s1 = (await api("admin", "GET", "/api/settings")).body.branches;
res = await api("admin", "POST", "/api/settings/branches/refresh", {});
const s2 = (await api("admin", "GET", "/api/settings")).body.branches;
check(L, "Syncing twice creates no duplicates", s1.length === s2.length && res.body.summary.added === 0 && new Set(s2.map(b => b.location_id)).size === s2.length, { s1: s1.length, s2: s2.length });
check(L, "New locations are imported disabled", !byId(s2, LOC(15)).pickup_enabled && !byId(s2, LOC(16)).pickup_enabled, s2);
check(L, "Existing enabled choice preserved (Abbas)", Number(byId(s2, LOC(11)).pickup_enabled) === 1 && byId(s2, LOC(11)).slug === byId(before, LOC(11)).slug, byId(s2, LOC(11)));
check(L, "Existing disabled choice preserved (Main Warehouse)", Number(byId(s2, LOC(1)).pickup_enabled) === 0, byId(s2, LOC(1)));
check(L, "Exact Shopify name shown after rename", byId(s2, LOC(11)).location_name === "Abbas Branch", byId(s2, LOC(11)));
check(L, "Matched by Location ID, not name (two 'Alexandria' rows kept apart)", s2.filter(b => b.location_name === "Alexandria").length === 2 && Number(byId(s2, LOC(13)).pickup_enabled) === 1 && Number(byId(s2, LOC(16)).pickup_enabled) === 0, s2.filter(b => b.location_name === "Alexandria"));
check(L, "Removed location kept and marked missing", byId(s2, LOC(14))?.shopify_status === "missing", byId(s2, LOC(14)));
check(L, "Inactive location marked inactive", byId(s2, LOC(12))?.shopify_status === "inactive", byId(s2, LOC(12)));
check(L, "Last sync time recorded", Boolean(byId(s2, LOC(11)).last_synced_at), byId(s2, LOC(11)));
res = await api("sales", "GET", "/api/branches");
const ops = res.body.branches.filter(b => b.operational).map(b => b.location_id).sort();
check(L, "Only enabled + active locations are operational", JSON.stringify(ops) === JSON.stringify([LOC(11), LOC(13)]), ops);

const pickupHist = sql(`SELECT pickup_location_id FROM sales_order_workflows WHERE shopify_order_id IN ('${O(3004)}','${O(3005)}')`).map(r => r.pickup_location_id);
check(L, "Historical branch references on orders unchanged", pickupHist.every(Boolean), pickupHist);
res = await api("admin", "POST", "/api/settings/branches", { locationId: LOC(14), slug: "mokattam", pickupEnabled: true });
check(L, "A missing location cannot be (re-)enabled", res.status === 409, res);
await mock("/__add_order", { n: 3203, rate: "pos", opts: { location: LOC(1) } });
await api("sales", "POST", "/api/orders/claim", { orderId: O(3203) });
await api("warehouse", "POST", "/api/orders/workflow", { orderId: O(3203), stockStatus: "available" }).catch(() => {});
res = await api("sales", "POST", "/api/orders/fulfillment/type", { orderId: O(3203), type: "pickup" });
res = await act("sales", 3203, "set_branch", { locationId: LOC(15) });
check(L, "Disabled location cannot be chosen for POS pickup", res.status === 400, res);
res = await act("sales", 3203, "set_branch", { locationId: LOC(14) });
check(L, "Missing location cannot be chosen even though it was enabled", res.status === 400, res);
res = await act("sales", 3203, "set_branch", { locationId: LOC(12) });
check(L, "Inactive-in-Shopify location cannot be chosen", res.status === 400, res);
res = await api("sales", "GET", `/api/orders/fulfillment/stock?orderId=${encodeURIComponent(O(3203))}&locationId=${encodeURIComponent(LOC(15))}`);
check(L, "Branch stock check refused for a disabled location", res.status === 409, res);
res = await act("sales", 3203, "set_branch", { locationId: LOC(13) });
check(L, "Enabled active branch can still be chosen", res.status === 200, res);
const emps = (await api("admin", "GET", "/api/admin/employees")).body.employees;
const salesB = emps.find(e => e.shopify_user_id === USERS.salesB);
res = await api("admin", "POST", "/api/admin/employees", { employeeId: salesB.id, action: "set_branch", locationId: LOC(15) });
check(L, "Team: cannot assign an employee to a disabled branch", res.status === 400, res);
check(L, "Sync never wrote to Shopify locations", !(await mock("/__calls")).some(c => /location(Add|Edit|Activate|Deactivate|Delete)/i.test(c.op || "")));
// restore the original locations for later steps
await mock("/__locations", [
  { id: LOC(1), name: "Main Warehouse", isActive: true }, { id: LOC(11), name: "Abbas", isActive: true },
  { id: LOC(12), name: "Damietta", isActive: true }, { id: LOC(13), name: "Alexandria", isActive: true }, { id: LOC(14), name: "Mokattam", isActive: true },
]);

// =====================================================================
// 3) Delivered -> Shopify fulfillment
// =====================================================================
const F = "fulfillment";
await api("admin", "POST", "/api/settings", { key: "sync.delivery.mode", value: "live" });
const fulfillCalls = async n => (await calls("AlreyadaDeliveryFulfill")).filter(c => JSON.stringify(c.variables).includes(`FulfillmentOrder/${n}"`));
const wf = async n => (await api("sales", "GET", `/api/orders/detail?orderId=${encodeURIComponent(O(n))}`)).body;

// GDL success
let p = await prepare(3301, "gdl");
let payBefore = (await shopifyOrder(O(3301))).displayFinancialStatus;
res = await act("shipping", 3301, "mark_delivered");
let so = await shopifyOrder(O(3301));
check(F, "GDL: Delivered fulfills the Shopify order", res.status === 200 && so.displayFulfillmentStatus === "FULFILLED" && so.fulfillments.length === 1, { res: res.body, so: so.displayFulfillmentStatus });
check(F, "GDL: app shows delivered only with Shopify's fulfillment id", res.body.workflow?.fulfillment_status === "gdl_delivered" && (await wf(3301)).workflow.shopify_fulfillment_id === so.fulfillments[0].id, res.body.workflow);
check(F, "GDL: actual Shopify status returned", res.body.result?.fulfillment?.shopifyStatus === "FULFILLED", res.body.result);
check(F, "GDL: no customer notification sent (notifyCustomer false)", (await fulfillCalls(3301)).every(c => c.variables.fulfillment.notifyCustomer === false));
check(F, "GDL: payment status untouched", so.displayFinancialStatus === payBefore);

// Express success
p = await prepare(3302, "express");
res = await act("shipping", 3302, "mark_delivered");
so = await shopifyOrder(O(3302));
check(F, "Express: Delivered fulfills the Shopify order", res.status === 200 && res.body.workflow?.fulfillment_status === "express_delivered" && so.displayFulfillmentStatus === "FULFILLED", { p, res: res.body });

// API failure -> not delivered; background retry never fulfills; manual retry succeeds once
p = await prepare(3303, "gdl");
await mock("/__fulfill_mode", { mode: "error" });
res = await act("shipping", 3303, "mark_delivered");
so = await shopifyOrder(O(3303));
check(F, "Shopify failure: app does not mark Delivered", res.status === 502 && (await wf(3303)).workflow.fulfillment_status === "gdl_booked", res);
check(F, "Shopify failure: clear error message", /Shopify fulfillment was not completed/.test(res.body?.error || ""), res.body);
check(F, "Shopify failure: logged in the activity log", sql(`SELECT COUNT(*) AS n FROM activity_logs WHERE action='fulfillment.delivery_sync_failed' AND entity_id='${O(3303)}'`)[0].n >= 1);
await fetch(`${BASE}/__scheduled?cron=*/5+*+*+*+*`).catch(() => {});
await new Promise(r => setTimeout(r, 1500));
check(F, "Shopify failure: background cron does not fulfill on its own", (await shopifyOrder(O(3303))).fulfillments.length === 0 && (await wf(3303)).workflow.fulfillment_status === "gdl_booked");
await mock("/__fulfill_mode", { mode: "userError" });
res = await act("shipping", 3303, "mark_delivered");
check(F, "Shopify userErrors: not delivered, error shown", res.status === 502 && /Shopify refused/.test(res.body?.error || "") && (await wf(3303)).workflow.fulfillment_status === "gdl_booked", res.body);
res = await act("shipping", 3303, "mark_delivered");
so = await shopifyOrder(O(3303));
check(F, "Retry after failure succeeds with exactly one fulfillment", res.status === 200 && so.fulfillments.length === 1, { res: res.body, n: so.fulfillments.length });

// Success but response lost (timeout) -> retry must not fulfill twice
p = await prepare(3304, "gdl");
await mock("/__fulfill_mode", { mode: "timeout" });
res = await act("shipping", 3304, "mark_delivered");
check(F, "Timeout: app not marked Delivered", res.status === 502 && (await wf(3304)).workflow.fulfillment_status === "gdl_booked", res.body);
res = await act("shipping", 3304, "mark_delivered");
so = await shopifyOrder(O(3304));
check(F, "Timeout retry: no duplicate fulfillment", res.status === 200 && res.body.result?.fulfillment?.alreadyFulfilled === true && so.fulfillments.length === 1 && (await fulfillCalls(3304)).length === 1, { res: res.body, f: so.fulfillments.length });

// Already fully fulfilled in Shopify
p = await prepare(3305, "gdl", { fulfilledQty: 1 });
res = await act("shipping", 3305, "mark_delivered");
so = await shopifyOrder(O(3305));
check(F, "Already fulfilled order is not fulfilled again", res.status === 200 && (await fulfillCalls(3305)).length === 0 && so.fulfillments.length === 1, { res: res.body, p });

// Partially fulfilled: only the remaining quantity
p = await prepare(3306, "gdl", { qty: 3, fulfilledQty: 2 });
res = await act("shipping", 3306, "mark_delivered");
const pc = await fulfillCalls(3306);
so = await shopifyOrder(O(3306));
check(F, "Partial: fulfills only the remaining quantity (1 of 3)", res.status === 200 && pc.length === 1 && pc[0].variables.fulfillment.lineItemsByFulfillmentOrder[0].fulfillmentOrderLineItems[0].quantity === 1 && so.displayFulfillmentStatus === "FULFILLED", { res: res.body, pc });

// Cancelled in Shopify
p = await prepare(3307, "gdl");
await mock("/__cancel_order", { id: O(3307) });
res = await act("shipping", 3307, "mark_delivered");
check(F, "Cancelled order cannot be fulfilled or marked Delivered", res.status === 409 && (await fulfillCalls(3307)).length === 0 && (await wf(3307)).workflow.fulfillment_status === "gdl_booked", res.body);

// Double press at the same time -> one fulfillment
p = await prepare(3308, "gdl");
const [a1, a2] = await Promise.all([act("shipping", 3308, "mark_delivered"), act("shipping", 3308, "mark_delivered")]);
so = await shopifyOrder(O(3308));
check(F, "Two simultaneous presses create one fulfillment", so.fulfillments.length === 1 && [a1.status, a2.status].includes(200), { a1: a1.status, a2: a2.status, n: so.fulfillments.length });

// Permissions and POS separation
p = await prepare(3309, "gdl");
res = await act("sales", 3309, "mark_delivered");
check(F, "Sales cannot record Delivered (Worker-enforced)", res.status === 403 && (await fulfillCalls(3309)).length === 0, res);
res = await act("shipping", 3004, "mark_delivered");
check(F, "POS order cannot use the delivery fulfillment path", res.status === 409, res);
check(F, "POS handover still uses its own branch fulfillment job", sql(`SELECT desired_json FROM order_sync_jobs WHERE channel='shopify_fulfillment' AND shopify_order_id='${O(3004)}'`).every(r => !String(r.desired_json).includes('"kind":"delivery"')));

// Preview mode: app only, no Shopify write; pickup-mode switch must not requeue it
await api("admin", "POST", "/api/settings", { key: "sync.delivery.mode", value: "preview" });
res = await act("shipping", 3309, "mark_delivered");
check(F, "Preview mode: recorded in app, Shopify not fulfilled", res.status === 200 && (await fulfillCalls(3309)).length === 0 && (await shopifyOrder(O(3309))).fulfillments.length === 0 && /NOT fulfilled/.test(res.body.result?.notice || ""), res.body);
await api("admin", "POST", "/api/settings", { key: "sync.pickup.mode", value: "preview" });
await api("admin", "POST", "/api/settings", { key: "sync.pickup.mode", value: "live" });
const job = sql(`SELECT status, mode FROM order_sync_jobs WHERE channel='shopify_fulfillment' AND shopify_order_id='${O(3309)}'`)[0];
check(F, "Switching pickup sync to live does not requeue delivery previews", job.status === "preview" && job.mode === "preview", job);
const paid = (await mock("/__calls")).filter(c => /markAsPaid|transaction|Paid/i.test(c.op || ""));
check(F, "No payment mutation was ever sent", paid.length === 0, paid.map(c => c.op));
const methodWrites = (await mock("/__calls")).filter(c => /shippingLine|orderEdit|deliveryMethod/i.test(c.op || ""));
check(F, "Delivery method / shipping rate never changed", methodWrites.length === 0, methodWrites.map(c => c.op));

console.log(`\nENHANCEMENTS: ${pass} passed, ${fail} failed`);
console.log(JSON.stringify(Object.entries(results.reduce((m, r) => { m[r.group] = m[r.group] || [0, 0]; m[r.group][r.ok ? 0 : 1]++; return m; }, {}))));
process.exit(fail ? 1 : 0);
