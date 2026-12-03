// Mock Shopify Admin GraphQL API for local Worker tests. Fake data only.
import http from "node:http";

const LOC = {
  main: "gid://shopify/Location/1",
  abbas: "gid://shopify/Location/11",
  damietta: "gid://shopify/Location/12",
  alexandria: "gid://shopify/Location/13",
  mokattam: "gid://shopify/Location/14",
};
let LOCATIONS = [
  { id: LOC.main, name: "Main Warehouse", isActive: true },
  { id: LOC.abbas, name: "Abbas", isActive: true },
  { id: LOC.damietta, name: "Damietta", isActive: true },
  { id: LOC.alexandria, name: "Alexandria", isActive: true },
  { id: LOC.mokattam, name: "Mokattam", isActive: true },
];
// available units per location for the single test product
const STOCK = { [LOC.main]: 20, [LOC.abbas]: 2, [LOC.damietta]: 0, [LOC.alexandria]: 3, [LOC.mokattam]: 0 };

const RATES = {
  gdl: { title: "Local Delivery — Powered by Alreyada Store", code: "GDL", deliveryCategory: "local", methodType: "LOCAL" },
  express: { title: "Express Delivery", code: "EXPRESS", deliveryCategory: "shipping", methodType: "SHIPPING" },
  pos: { title: "POS — Branch Pickup", code: "POS", deliveryCategory: "pick-up", methodType: "PICK_UP" },
};

function makeOrder(n, rate, opts = {}) {
  const r = RATES[rate];
  return {
    id: `gid://shopify/Order/${n}`, name: `#${n}`,
    createdAt: opts.createdAt || "2026-11-22T08:00:00Z", updatedAt: "2026-11-22T08:00:00Z",
    note: "Please call before arrival", tags: opts.tags || ["instagram"],
    email: "test@example.com", phone: "+20100000000", cancelledAt: null, sourceName: opts.sourceName || "web",
    displayFinancialStatus: opts.paid === false ? "PENDING" : "PAID",
    displayFulfillmentStatus: "UNFULFILLED",
    totalPriceSet: { shopMoney: { amount: opts.total || "1500.00", currencyCode: "EGP" } },
    shippingAddress: { name: opts.customer || "Test Customer", address1: "14 Test St, سموحة", address2: null, city: "Alexandria", province: "Alexandria", provinceCode: "ALX", zip: null, phone: "+20100000000" },
    shippingLines: { nodes: [{ title: r.title, code: r.code, source: "shopify", carrierIdentifier: null, deliveryCategory: r.deliveryCategory }] },
    lineItems: { nodes: [{ id: `gid://shopify/LineItem/${n}1`, title: "Sofa", quantity: opts.qty || 1, sku: "SB-1", variant: { id: "gid://shopify/ProductVariant/1", inventoryItem: { id: "gid://shopify/InventoryItem/1" } } }] },
    fulfillments: [],
    fulfillmentOrders: [{ id: `gid://shopify/FulfillmentOrder/${n}`, status: "OPEN", deliveryMethod: { methodType: r.methodType }, assignedLocation: { location: { id: opts.location || LOC.main, name: "x" } }, lineItems: { nodes: [{ id: `gid://shopify/FulfillmentOrderLineItem/${n}`, remainingQuantity: opts.qty || 1, totalQuantity: opts.qty || 1 }] } }],
  };
}

const orders = new Map();
for (const [n, rate, opts] of [
  [3001, "gdl", { customer: "منى حسن" }],
  [3002, "gdl", { customer: "عمر عادل" }],
  [3003, "express", { customer: "ياسمين فتحي" }],
  [3004, "pos", { paid: false, location: LOC.alexandria, customer: "كريم نبيل" }], // customer picked Alexandria at checkout (stock committed there)
  [3005, "pos", { location: LOC.main, customer: "هالة سمير" }],                    // pickup order still at the main warehouse
  [3006, "gdl", { customer: "أحمد رامي" }],
  [3007, "express", { customer: "سارة مجدي" }],
  [3008, "gdl", { customer: "محمود جلال" }],
]) orders.set(`gid://shopify/Order/${n}`, makeOrder(n, rate, opts));

export const calls = [];
let failNextTagsAdd = 0;
let fulfillMode = "ok"; // ok | error | userError | timeout (applies once to the next delivery fulfillment)

function handle(query, variables) {
  const op = (query.match(/(?:query|mutation)\s+(\w+)/) || [])[1];
  calls.push({ op, variables });
  const order = variables?.id ? orders.get(variables.id) : null;
  switch (op) {
    case "AlreyadaOrderDetail": return { order: order ? { ...order, fulfillmentOrders: undefined } : null };
    case "AlreyadaFulfillmentOrders": return { order: { fulfillmentOrders: { nodes: order.fulfillmentOrders } } };
    case "AlreyadaTags": return { order: { id: order.id, tags: order.tags } };
    case "AlreyadaTagsAdd": {
      if (failNextTagsAdd > 0) { failNextTagsAdd--; throw new Error("simulated outage"); }
      for (const t of variables.tags) if (!order.tags.includes(t)) order.tags.push(t);
      return { tagsAdd: { node: { id: order.id }, userErrors: [] } };
    }
    case "AlreyadaTagsRemove": order.tags = order.tags.filter(t => !variables.tags.includes(t)); return { tagsRemove: { node: { id: order.id }, userErrors: [] } };
    case "AlreyadaNote": return { order: { id: order.id, note: order.note, updatedAt: order.updatedAt } };
    case "AlreyadaNoteUpdate": { const o = orders.get(variables.input.id); o.note = variables.input.note; return { orderUpdate: { order: { id: o.id, note: o.note }, userErrors: [] } }; }
    case "AlreyadaFoMove": {
      for (const o of orders.values()) for (const fo of o.fulfillmentOrders) if (fo.id === variables.id) {
        const from = fo.assignedLocation.location.id;
        const qty = fo.lineItems.nodes[0].remainingQuantity;
        STOCK[from] += qty; STOCK[variables.newLocationId] -= qty; // commitment moves with the order
        fo.assignedLocation.location.id = variables.newLocationId;
      }
      return { fulfillmentOrderMove: { movedFulfillmentOrder: { id: variables.id, assignedLocation: { location: { id: variables.newLocationId } } }, userErrors: [] } };
    }
    case "AlreyadaReady": return { fulfillmentOrderLineItemsPreparedForPickup: { userErrors: [] } };
    case "AlreyadaFulfill": {
      const foId = variables.fulfillment.lineItemsByFulfillmentOrder[0].fulfillmentOrderId;
      for (const o of orders.values()) for (const fo of o.fulfillmentOrders) if (fo.id === foId) {
        fo.status = "CLOSED"; fo.lineItems.nodes.forEach(li => { li.remainingQuantity = 0; });
        o.fulfillments.push({ id: `gid://shopify/Fulfillment/${o.name.slice(1)}`, status: "SUCCESS", displayStatus: "FULFILLED", createdAt: "x", trackingInfo: [], location: fo.assignedLocation.location.id });
        o.displayFulfillmentStatus = "FULFILLED";
      }
      return { fulfillmentCreate: { fulfillment: { id: "gid://shopify/Fulfillment/9", status: "SUCCESS" }, userErrors: [] } };
    }
    case "AlreyadaStock": return { inventoryItem: { inventoryLevel: { quantities: [{ name: "available", quantity: STOCK[variables.loc] ?? 0 }] } } };
    case "AlreyadaLookup": { const n = variables.q.replace("name:", ""); const o = orders.get(`gid://shopify/Order/${n}`); return { orders: { nodes: o ? [{ id: o.id, name: o.name }] : [] } }; }
    case "AlreyadaLocations": return { locations: { nodes: LOCATIONS, pageInfo: { hasNextPage: false, endCursor: null } } };
    case "AlreyadaDeliveryFulfill": {
      const mode = fulfillMode; fulfillMode = "ok";
      if (mode === "error") throw new Error("simulated Shopify outage");
      if (mode === "userError") return { fulfillmentCreate: { fulfillment: null, userErrors: [{ field: ["fulfillment"], message: "Simulated: fulfillment order is not fulfillable" }] } };
      let target = null;
      for (const group of variables.fulfillment.lineItemsByFulfillmentOrder) {
        for (const o of orders.values()) for (const fo of o.fulfillmentOrders) if (fo.id === group.fulfillmentOrderId) {
          target = o;
          for (const item of group.fulfillmentOrderLineItems || fo.lineItems.nodes.map(li => ({ id: li.id, quantity: li.remainingQuantity }))) {
            const li = fo.lineItems.nodes.find(x => x.id === item.id);
            if (!li || item.quantity > li.remainingQuantity) return { fulfillmentCreate: { fulfillment: null, userErrors: [{ field: null, message: "quantity exceeds remaining" }] } };
            li.remainingQuantity -= item.quantity;
          }
          if (fo.lineItems.nodes.every(li => li.remainingQuantity === 0)) fo.status = "CLOSED";
        }
      }
      const id = `gid://shopify/Fulfillment/${target.name.slice(1)}${target.fulfillments.length + 1}`;
      target.fulfillments.push({ id, status: "SUCCESS", displayStatus: "FULFILLED", createdAt: "x", trackingInfo: [] });
      target.displayFulfillmentStatus = target.fulfillmentOrders.every(fo => fo.status === "CLOSED") ? "FULFILLED" : "PARTIALLY_FULFILLED";
      if (mode === "timeout") throw new Error("simulated timeout after success");
      return { fulfillmentCreate: { fulfillment: { id, status: "SUCCESS" }, userErrors: [] } };
    }
    case "AlreyadaNewOrders": { const m = /created_at:>='([^']+)'/.exec(variables.q || ""); const since = m ? m[1] : ""; return { orders: { nodes: Array.from(orders.values()).filter(o => o.createdAt >= since).map(o => ({ id: o.id, name: o.name, createdAt: o.createdAt, sourceName: o.sourceName, cancelledAt: o.cancelledAt, displayFulfillmentStatus: o.displayFulfillmentStatus, tags: o.tags, totalPriceSet: o.totalPriceSet })) } }; }
    case "AlreyadaAwaitingStock": return { orders: { nodes: Array.from(orders.values()).filter(o => o.displayFulfillmentStatus !== "FULFILLED").map(o => ({ id: o.id, name: o.name, createdAt: o.createdAt, shippingLines: o.shippingLines })) } };
    case "AlreyadaRecent": return { orders: { nodes: Array.from(orders.values()).map(o => ({ id: o.id, sourceName: o.sourceName, note: o.note, tags: o.tags, displayFulfillmentStatus: o.displayFulfillmentStatus, shippingLines: o.shippingLines, fulfillments: o.fulfillments.map(f => ({ ...f, service: { serviceName: "Manual" } })) })) } };
    case "GetOrders": return { orders: { pageInfo: { hasNextPage: false, hasPreviousPage: false, endCursor: null }, nodes: Array.from(orders.values()) } };
    case "GetOrdersByIds": return { nodes: variables.ids.map(id => orders.get(id) || null) };
    default: throw new Error(`mock: unhandled operation ${op}`);
  }
}

const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", c => { body += c; });
  req.on("end", () => {
    if (req.url === "/__calls") { res.end(JSON.stringify(calls)); return; }
    if (req.url === "/__orders") { res.end(JSON.stringify(Array.from(orders.values()))); return; }
    if (req.url === "/__stock") { res.end(JSON.stringify(STOCK)); return; }
    if (req.url === "/__locations") { LOCATIONS = JSON.parse(body); res.end("{}"); return; }
    if (req.url === "/__fulfill_mode") { fulfillMode = JSON.parse(body).mode; res.end("{}"); return; }
    if (req.url === "/__add_order") {
      const { n, rate, opts = {} } = JSON.parse(body);
      const o = makeOrder(n, rate, opts);
      const li = o.fulfillmentOrders[0].lineItems.nodes[0];
      if (opts.fulfilledQty) {
        li.remainingQuantity = (opts.qty || 1) - opts.fulfilledQty;
        o.fulfillments.push({ id: `gid://shopify/Fulfillment/${n}0`, status: "SUCCESS", displayStatus: "FULFILLED", createdAt: "x", trackingInfo: [] });
        if (li.remainingQuantity === 0) { o.fulfillmentOrders[0].status = "CLOSED"; o.displayFulfillmentStatus = "FULFILLED"; } else o.displayFulfillmentStatus = "PARTIALLY_FULFILLED";
      }
      orders.set(o.id, o); res.end("{}"); return;
    }
    if (req.url === "/__cancel_order") { orders.get(JSON.parse(body).id).cancelledAt = "2026-11-22T10:00:00Z"; res.end("{}"); return; }
    if (req.url === "/__fail_tags_add") { failNextTagsAdd = 1; res.end("{}"); return; }
    if (req.url === "/__set_note") { const { id, note } = JSON.parse(body); orders.get(id).note = note; res.end("{}"); return; }
    try {
      const { query, variables } = JSON.parse(body);
      const data = handle(query, variables);
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.end(JSON.stringify({ data }));
    } catch (error) {
      res.statusCode = 500;
      res.end(JSON.stringify({ errors: [{ message: String(error.message) }] }));
    }
  });
});
// Local test mock only: keep idle connections open for longer than any pause in the
// suites (they block the event loop with synchronous wrangler calls), so the client never
// reuses a socket this server has just closed ("other side closed").
server.keepAliveTimeout = 120000;
server.listen(8798, "127.0.0.1", () => console.log("shopify mock on 8798"));
