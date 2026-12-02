// Acceptance tests: final three-method model (POS, Local GDL, Express) on the local Worker + mock Shopify.
import crypto from "node:crypto";

const BASE = "http://127.0.0.1:8799";
const MOCK = "http://127.0.0.1:8798";
const SHOP = "alreyada-checkout-test.myshopify.com";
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
const mockGet = async path => (await fetch(MOCK + path, { method: "POST" })).json();
const order = async id => (await mockGet("/__orders")).find(o => o.id === id);
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, JSON.stringify(extra)?.slice(0, 700)); } }
const O = n => `gid://shopify/Order/${n}`;
const act = (user, n, action, extra = {}) => api(user, "POST", "/api/orders/fulfillment/action", { orderId: O(n), action, ...extra });
const stock = (user, n, stockStatus) => api(user, "POST", "/api/orders/workflow", { orderId: O(n), stockStatus });
// Phase 1 (D1): an order must be confirmed with the customer before booking.
const CHECKLIST = Object.fromEntries(["customer","phone","address","items","price","payment","delivery_expectation","notes","ready_to_receive"].map(k => [k, true]));
const confirmOrder = (user, n) => api(user, "POST", "/api/orders/confirmation", { orderId: O(n), outcome: "confirmed", checklist: CHECKLIST });

// ---------- Setup (admin) ----------
await api("admin", "POST", "/api/settings/branches/refresh", {});
let r = await api("admin", "GET", "/api/settings");
const BRANCHES = r.body.branches;
const B = name => BRANCHES.find(b => b.location_name === name);
for (const name of ["Abbas", "Damietta", "Alexandria", "Mokattam"]) {
  const res = await api("admin", "POST", "/api/settings/branches", { locationId: B(name).location_id, slug: name.toLowerCase(), pickupEnabled: true });
  check(`branch ${name} enabled for pickup`, res.status === 200, res);
}
await api("admin", "POST", "/api/settings/rates/refresh", {});
r = await api("admin", "GET", "/api/settings");
const rate = t => r.body.rates.find(x => x.rate_title === t).rate_key;
for (const [title, type] of [["Local Delivery — Powered by Alreyada Store", "gdl"], ["Express Delivery", "express"], ["POS — Branch Pickup", "pickup"]]) {
  const res = await api("admin", "POST", "/api/settings/rates", { rateKey: rate(title), fulfillmentType: type });
  check(`map "${title}" → ${type}`, res.status === 200, res);
}
let res = await api("admin", "POST", "/api/settings/rates", { rateKey: rate("Express Delivery"), fulfillmentType: "bosta" });
check("Bosta cannot be mapped (not a checkout method)", res.status === 400, res);
r = await api("admin", "GET", "/api/admin/employees");
const emp = sub => r.body.employees.find(e => e.shopify_user_id === USERS[sub]);
await api("admin", "POST", "/api/admin/employees", { employeeId: emp("branchAlex").id, action: "set_branch", locationId: B("Alexandria").location_id });
await api("admin", "POST", "/api/admin/employees", { employeeId: emp("branchAbbas").id, action: "set_branch", locationId: B("Abbas").location_id });
await api("admin", "POST", "/api/settings", { key: "sync.tags.mode", value: "live" });

// ---------- Warehouse queue ----------
r = await api("warehouse", "GET", "/api/my-work");
const wh = r.body.sections.find(s => s.key === "warehouse_stock")?.items || [];
check("warehouse queue lists new GDL/Express orders", [3001, 3002, 3003, 3006].every(n => wh.some(i => i.shopify_order_id === O(n))), wh.map(i => i.order_name));
check("warehouse queue excludes POS orders (confirmed at branch)", !wh.some(i => [O(3004), O(3005)].includes(i.shopify_order_id)), wh.map(i => i.order_name));

// =====================================================================
// 2) LOCAL GDL
// =====================================================================
res = await api("sales", "POST", "/api/orders/claim", { orderId: O(3001) });
check("GDL: sales claims order", res.status === 200, res);
res = await api("sales", "GET", `/api/delivery/availability?orderId=${encodeURIComponent(O(3001))}`);
check("GDL: calendar locked before warehouse confirmation", res.status === 409 && res.body.code === "stock_not_confirmed", res);
res = await stock("warehouse", 3001, "available");
check("GDL: warehouse confirms stock without claiming; checkout type applied", res.status === 200 && res.body.appliedType === "gdl" && res.body.workflow.fulfillment_status === "gdl_booking_pending", res.body);
await confirmOrder("sales", 3001);
res = await api("sales", "GET", `/api/delivery/availability?orderId=${encodeURIComponent(O(3001))}&days=14`);
const avail = res.body;
check("GDL: calendar opens with area, route, dates, slots, capacity", res.status === 200 && avail.area?.name_ar === "سموحة" && avail.routes[0].code === "ALEX-20" && avail.routes[0].dates.length > 0 && avail.routes[0].dates[0].slots[0].capacity === 1, avail);
const openSlots = avail.routes[0].dates.flatMap(d => d.slots.filter(s => s.status === "available").map(s => ({ date: d.date, slotId: s.slotId })));
// Pick slots on three different dates so a reschedule visibly changes the date tag.
const byDate = [];
for (const s of openSlots) if (!byDate.some(x => x.date === s.date)) byDate.push(s);
const [slotA, slotB, slotC] = byDate;
res = await act("sales", 3001, "book", { areaId: avail.area.id, slotId: slotA.slotId, date: slotA.date, notes: "Customer chose the first date" });
check("GDL: customer-chosen slot booked; contact recorded as confirmed", res.status === 200 && res.body.workflow.fulfillment_status === "gdl_booked" && res.body.workflow.stage === "in_fulfillment" && res.body.workflow.contact_status === "customer_confirmed", res.body);
let o = await order(O(3001));
check("GDL: Shopify tags fulfillment_gdl + delivery_date + route, unrelated kept", ["fulfillment_gdl", `delivery_date_${slotA.date}`, "route_alex_20", "instagram"].every(t => o.tags.includes(t)), o.tags);
r = await api("sales", "GET", `/api/delivery/bookings?date=${slotA.date}`);
check("GDL: booking stored with type gdl", r.body.bookings.some(b => b.shopify_order_id === O(3001) && b.booking_type === "gdl"), r.body);
r = await api("sales", "GET", `/api/orders/detail?orderId=${encodeURIComponent(O(3001))}`);
check("GDL: Shipday handoff — local checkout is imported by Shipday (no manual task)", r.body.workflow.shipday_action === null, r.body.workflow.shipday_action);
check("GDL: Phase 2 contact history contains the confirmation", r.body.contactLogs.some(l => l.outcome === "customer_confirmed"), r.body.contactLogs);

// capacity: second GDL order on the same slot
await api("salesB", "POST", "/api/orders/claim", { orderId: O(3002) });
await stock("warehouse", 3002, "available");
await confirmOrder("salesB", 3002);
res = await act("salesB", 3002, "book", { areaId: avail.area.id, slotId: slotA.slotId, date: slotA.date });
check("GDL: capacity reserved exactly once (full slot rejected)", res.status === 409 && /full/i.test(res.body.error), res);
// reschedule 3001 → slotB releases slotA
res = await act("sales", 3001, "book", { areaId: avail.area.id, slotId: slotB.slotId, date: slotB.date });
o = await order(O(3001));
check("GDL: reschedule moves the date tag (old removed, new once)", res.status === 200 && !o.tags.includes(`delivery_date_${slotA.date}`) && o.tags.filter(t => t === `delivery_date_${slotB.date}`).length === 1, o.tags);
res = await act("salesB", 3002, "book", { areaId: avail.area.id, slotId: slotA.slotId, date: slotA.date });
check("GDL: released slot can be booked by another order", res.status === 200, res);
r = await api("sales", "GET", `/api/orders/detail?orderId=${encodeURIComponent(O(3001))}`);
check("GDL: booking history preserved (booked + rescheduled)", r.body.timeline.some(t => t.action === "booking.booked") && r.body.timeline.some(t => t.action === "booking.rescheduled"), r.body.timeline.map(t => t.action));
res = await act("sales", 3001, "mark_delivered");
check("GDL: sales cannot record delivery (Shipping Team)", res.status === 403, res);
res = await act("shipping", 3001, "mark_delivered");
check("GDL: Shipping Team records delivery → completed", res.status === 200 && res.body.workflow.stage === "completed", res);

// Phase 2 on a GDL order: no answer / callback before booking
await api("sales", "POST", "/api/orders/claim", { orderId: O(3006) });
await stock("warehouse", 3006, "available");
res = await api("sales", "POST", "/api/orders/workflow/contact", { orderId: O(3006), outcome: "callback", callbackAt: new Date(Date.now() + 3600e3).toISOString() });
check("Phase 2: callback still works for GDL before booking", res.status === 200 && res.body.workflow.stage === "awaiting_callback", res);
await confirmOrder("sales", 3006);
res = await act("sales", 3006, "book", { areaId: avail.area.id, slotId: slotC.slotId, date: slotC.date });
check("Phase 2 → booking after callback confirms the customer", res.status === 200 && res.body.workflow.contact_status === "customer_confirmed", res.body);

// =====================================================================
// 3) EXPRESS
// =====================================================================
await api("sales", "POST", "/api/orders/claim", { orderId: O(3003) });
res = await act("sales", 3003, "book", { areaId: avail.area.id, slotId: slotC.slotId, date: slotC.date });
check("Express: booking blocked before warehouse confirmation", res.status === 409, res);
res = await stock("warehouse", 3003, "available");
await confirmOrder("sales", 3003);
check("Express: warehouse confirms; checkout type express; Shipday task raised", res.body.appliedType === "express" && res.body.workflow.fulfillment_status === "express_pending" && res.body.workflow.shipday_action === "add", res.body.workflow);
res = await act("sales", 3003, "book", { areaId: avail.area.id, slotId: slotC.slotId, date: slotC.date });
check("Express: shares GDL capacity on the same calendar (slot taken by a GDL order)", res.status === 409, res);
const avail2 = (await api("sales", "GET", `/api/delivery/availability?orderId=${encodeURIComponent(O(3003))}&days=14`)).body;
const freeSlot = avail2.routes[0].dates.flatMap(d => d.slots.filter(s => s.status === "available").map(s => ({ date: d.date, slotId: s.slotId })))[0];
res = await act("sales", 3003, "book", { areaId: avail2.area.id, slotId: freeSlot.slotId, date: freeSlot.date, notes: "Express confirmed" });
check("Express: booked on the shared calendar → awaiting Shipping Team", res.status === 200 && res.body.workflow.fulfillment_status === "express_scheduled", res.body.workflow);
r = await api("sales", "GET", `/api/delivery/bookings?date=${freeSlot.date}`);
check("Express: booking stored with type express (distinguishable)", r.body.bookings.some(b => b.shopify_order_id === O(3003) && b.booking_type === "express"), r.body);
o = await order(O(3003));
check("Express: tags present in Shopify", ["fulfillment_express", `delivery_date_${freeSlot.date}`, "route_alex_20"].every(t => o.tags.includes(t)), o.tags);
r = await api("shipping", "GET", "/api/my-work");
check("Express: separate Shipping Team review queue", r.body.sections.some(s => s.key === "shipping_express_review" && s.items.some(i => i.shopify_order_id === O(3003))), r.body.roleSections);
res = await act("sales", 3003, "assign_shipday");
check("Express: Sales cannot assign the driver", res.status === 403, res);
res = await act("shipping", 3003, "assign_shipday");
check("Express: assignment blocked until the Shipday task is confirmed", res.status === 409 && res.body.code === "shipday_pending", res);
await act("shipping", 3003, "shipday_done");
res = await act("shipping", 3003, "assign_shipday");
check("Express: Shipping Team assigns in Shipday → tracking", res.status === 200 && res.body.workflow.fulfillment_status === "express_ready", res.body.workflow);
res = await act("shipping", 3003, "mark_failed", { reason: "Customer not home; returned" });
check("Express: return recorded", res.status === 200 && res.body.workflow.fulfillment_status === "express_failed", res);

// =====================================================================
// 1) POS — BRANCH PICKUP
// =====================================================================
res = await api("sales", "POST", "/api/orders/fulfillment/type", { orderId: O(3004), type: "bosta" });
check("POS: Bosta is not selectable", res.status === 400, res);
res = await api("sales", "POST", "/api/orders/claim", { orderId: O(3004) });
res = await api("sales", "POST", "/api/orders/fulfillment/type", { orderId: O(3004), type: "pickup" });
check("POS: pickup flow starts without the calendar", res.status === 200 && res.body.workflow.fulfillment_status === "pickup_branch_pending" && res.body.workflow.stage === "in_fulfillment", res.body.workflow);
r = await api("sales", "GET", `/api/orders/detail?orderId=${encodeURIComponent(O(3004))}`);
check("POS: branch chosen at checkout is suggested", r.body.suggestedBranchId === B("Alexandria").location_id, r.body.suggestedBranchId);
res = await api("sales", "GET", `/api/delivery/availability?orderId=${encodeURIComponent(O(3004))}`);
check("POS: no delivery calendar for pickup orders", res.status === 409, res.status);
res = await act("sales", 3004, "set_branch", { locationId: B("Alexandria").location_id });
check("POS: branch selected", res.status === 200 && res.body.workflow.fulfillment_status === "pickup_preparing", res);
res = await act("branchAbbas", 3004, "mark_ready");
check("POS: staff of another branch cannot confirm", res.status === 403, res);
await api("admin", "POST", "/api/settings", { key: "sync.pickup.mode", value: "live" });
res = await act("branchAlex", 3004, "mark_ready");
check("POS: stock confirmed at branch (already committed there), customer notified ready", res.status === 200 && res.body.workflow.fulfillment_status === "pickup_ready" && res.body.result.stockCheck === "already_committed_at_branch" && res.body.result.customerNotified === "shopify", res.body);
let calls = await mockGet("/__calls");
check("POS: Shopify 'ready for pickup' sent (preparedForPickup)", calls.some(c => c.op === "AlreyadaReady"), calls.map(c => c.op).slice(-8));
r = await api("branchAlex", "GET", "/api/orders/lookup?name=3004");
check("POS: barcode/number lookup", r.body.orderId === O(3004), r);
res = await act("branchAlex", 3004, "handover", { scannedName: "#3004" });
check("POS: unpaid collection blocked", res.status === 409 && res.body.code === "unpaid", res);
res = await act("supervisor", 3004, "handover", { scannedName: "3004", overrideReason: "Paid cash at counter; POS receipt 118" });
o = await order(O(3004));
calls = await mockGet("/__calls");
const fulfil = calls.filter(c => c.op === "AlreyadaFulfill").pop();
check("POS: supervisor override with reason → collected", res.status === 200 && res.body.workflow.fulfillment_status === "pickup_collected" && res.body.workflow.payment_override_reason, res.body.workflow);
check("POS: Shopify fulfilled at the Alexandria location", o.fulfillments.length === 1 && o.fulfillments[0].location === B("Alexandria").location_id, o.fulfillments);
check("POS: no shipping email (notifyCustomer false while notice switch is off)", fulfil?.variables?.fulfillment?.notifyCustomer === false, fulfil?.variables);
check("POS: payment status untouched", o.displayFinancialStatus === "PENDING", o.displayFinancialStatus);

// POS order still at the main warehouse: stock check + commitment at the branch
await api("sales", "POST", "/api/orders/claim", { orderId: O(3005) });
await api("sales", "POST", "/api/orders/fulfillment/type", { orderId: O(3005), type: "pickup" });
await act("sales", 3005, "set_branch", { locationId: B("Mokattam").location_id });
res = await act("supervisor", 3005, "mark_ready");
check("POS: insufficient branch stock blocks confirmation", res.status === 409 && res.body.code === "insufficient_stock", res);
res = await act("sales", 3005, "set_branch", { locationId: B("Alexandria").location_id });
const before = (await mockGet("/__stock"))[B("Alexandria").location_id];
await api("admin", "POST", "/api/settings", { key: "pickup.notify_on_collect", value: true });
res = await act("branchAlex", 3005, "mark_ready");
const afterStock = await mockGet("/__stock");
o = await order(O(3005));
check("POS: inventory committed at the branch (order moved there)", res.status === 200 && res.body.result.reservation === "committed" && o.fulfillmentOrders[0].assignedLocation.location.id === B("Alexandria").location_id && afterStock[B("Alexandria").location_id] === before - 1, { r: res.body.result, before, after: afterStock });
res = await act("branchAlex", 3005, "handover", { scannedName: "3005" });
calls = await mockGet("/__calls");
const fulfil2 = calls.filter(c => c.op === "AlreyadaFulfill").pop();
check("POS: paid order collected; pickup notice sent (switch on, local-pickup order)", res.status === 200 && fulfil2?.variables?.fulfillment?.notifyCustomer === true, fulfil2?.variables);
o = await order(O(3005));
check("POS: pickup_branch tag in Shopify", o.tags.includes("pickup_branch_alexandria"), o.tags);
check("No payment mutation ever sent", !calls.some(c => /paid|transaction|capture/i.test(c.op || "")), [...new Set(calls.map(c => c.op))]);

// ---------- Views / dashboard ----------
r = await api("supervisor", "GET", "/api/my-work");
check("Dashboard counts returned", r.body.counts && typeof r.body.counts.warehouse_stock === "number", r.body.counts);
r = await api("sales", "GET", "/api/orders?view=dispatch");
check("Orders view 'dispatch' works", r.status === 200, r.status);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
