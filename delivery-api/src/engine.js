// -----------------------------------------------------------------------------
// Alreyada Fulfillment Engine (Plan Version 3)
//
// Responsibilities:
//  - Five fulfillment workflows (pickup, bosta, gdl, express, vip_express)
//  - GDL booking on the existing route/slot/capacity tables and triggers
//  - Shopify synchronization of the order note and the four approved tag
//    families, with preview/live modes and retry-safe desired-state jobs
//  - Branch Pickup completion in Shopify (move fulfillment order, fulfill
//    without customer email) - never touches payment status
//  - My Work queues, order workspace detail, settings, sync health
//
// Never: create Shipday or Bosta orders, assign drivers, change payment
// status, or touch Odoo (out of scope).
// -----------------------------------------------------------------------------

export const SHOPIFY_API_VERSION = "2026-07";

// All values the database accepts (kept for existing data and isolated legacy flows).
export const FULFILLMENT_TYPES = ["pickup", "bosta", "gdl", "express", "vip_express"];

// Final business model: exactly three methods can be chosen.
// Bosta and VIP Express remain in the schema/code, isolated and not selectable.
export const ACTIVE_TYPES = ["pickup", "gdl", "express"];

// Types booked on the shared Delivery Management calendar.
export const CALENDAR_TYPES = new Set(["gdl", "express"]);

const TYPE_START = {
  pickup: "pickup_branch_pending",
  bosta: "bosta_address_pending",
  gdl: "gdl_booking_pending",
  express: "express_pending",
  vip_express: "vip_approved",
};

// Statuses after which Sales can no longer change the type (supervisors can).
const HANDOFF_STATUSES = new Set([
  "pickup_ready", "pickup_collected",
  "bosta_ready_to_ship", "bosta_shipped", "bosta_delivered", "bosta_returned",
  "gdl_booked", "gdl_delivered", "gdl_failed",
  "express_scheduled", "express_ready", "express_delivered", "express_failed",
  "vip_ready", "vip_delivered", "vip_failed",
]);

const FINAL_STATUSES = new Set([
  "pickup_collected", "bosta_delivered", "gdl_delivered", "express_delivered", "vip_delivered",
]);

// Types whose drivers are managed in Shipday.
const SHIPDAY_TYPES = new Set(["gdl", "express", "vip_express"]);

const PAID_STATUSES = new Set(["PAID", "PARTIALLY_REFUNDED", "REFUNDED"]);

const MANAGED_TAG_RE = /^(fulfillment_(pickup|bosta|gdl|express|vip_express)|delivery_date_\d{4}-\d{2}-\d{2}|route_[a-z0-9_]+|pickup_branch_[a-z0-9_]+)$/;

// SQL equivalent of the engine's confirmationOf() for queues and views
// (pre-009 rows derive their confirmation from the contact columns).
const CONF_SQL = `(CASE WHEN w.confirmation_status IS NOT NULL THEN w.confirmation_status
  WHEN w.contact_status = 'customer_confirmed' OR w.stage IN ('in_fulfillment', 'completed') THEN 'confirmed'
  ELSE 'pending' END)`;

const SETTINGS_DEFAULTS = {
  "sync.tags.mode": "preview",
  "sync.note.mode": "preview",
  "sync.pickup.mode": "preview",
  // Local GDL / Express "Delivered" -> Shopify fulfillmentCreate. Preview records
  // the outcome in the app only and shows the planned fulfillment.
  "sync.delivery.mode": "preview",
  // Shopify delivery categories Shipday is assumed to import. Unverified until
  // the Shipday check; admins can change it in Settings.
  "shipday.import_categories": ["local"],
  // Pickup collection notice. Shopify does not document which template the API
  // sends for PICK_UP fulfillments, so this stays off until a test order shows
  // the "Picked up by customer" notice (not the shipping email). When on, it is
  // applied only to Shopify local-pickup fulfillment orders.
  "pickup.notify_on_collect": false,
  // Operations (SOP Part 3): customer tags that mark VIP / B2B orders (D10)
  // and the SLA working hours, Cairo time (D9). Friday = 5.
  "ops.value_tags": { vip: "VIP", b2b: "B2B" },
  "ops.hours": { start: "10:00", end: "22:00", closed_days: [5] },
  // Nile P1 (owner decision): delays are shown as indicators only. No delay
  // tickets are created and no ticket workflow runs until Phase 2 is activated.
  // Not settable from the API.
  "tickets.delay.mode": "indicators",
};

const ORDER_GID = /^gid:\/\/shopify\/Order\/\d+$/;
const LOCATION_GID = /^gid:\/\/shopify\/Location\/\d+$/;

// Local testing only: route Admin API calls to a mock on 127.0.0.1.
// Requires both variables; production defines neither.
export function testMockBase(env) {
  const base = String(env?.TEST_SHOPIFY_MOCK_URL || "");
  return env?.ALLOW_TEST_MOCK === "1" && /^http:\/\/127\.0\.0\.1:\d+$/.test(base) ? base : null;
}

export function slugify(value) {
  return String(value || "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 30);
}

export function cairoDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
}

export function cairoTime(date = new Date()) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(date);
}

function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function weekdayOf(isoDate) {
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay();
}

function validIsoDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function cleanText(value, max = 2000) {
  if (value == null) return null;
  const text = String(value).trim().slice(0, max);
  return text || null;
}

function nowIso() {
  return new Date().toISOString();
}

export function desiredManagedTags(workflow, booking, branchSlug) {
  const tags = [];
  if (!workflow || !workflow.fulfillment_type || workflow.stage === "cancelled") return tags;
  tags.push(`fulfillment_${workflow.fulfillment_type}`);
  // GDL and Express both book on the shared calendar: date + route tags.
  if (CALENDAR_TYPES.has(workflow.fulfillment_type) && booking && booking.status !== "cancelled") {
    tags.push(`delivery_date_${booking.delivery_date}`);
    if (booking.route_code) tags.push(`route_${slugify(booking.route_code)}`);
  }
  // Legacy VIP Express (isolated): manually agreed date.
  if (workflow.fulfillment_type === "vip_express" && workflow.scheduled_date) {
    tags.push(`delivery_date_${workflow.scheduled_date}`);
  }
  if (workflow.fulfillment_type === "pickup" && branchSlug) {
    tags.push(`pickup_branch_${branchSlug}`);
  }
  return tags.filter(tag => MANAGED_TAG_RE.test(tag));
}

// Pure diff used by the tag sync: only removes managed tags the app applied itself.
export function diffManagedTags(currentTags, desired, applied) {
  const current = new Set(currentTags);
  const want = new Set(desired);
  const add = desired.filter(tag => !current.has(tag));
  const remove = (applied || []).filter(tag =>
    MANAGED_TAG_RE.test(tag) && !want.has(tag) && current.has(tag)
  );
  return { add, remove };
}

export function createEngine(deps) {
  const {
    json, logActivity, getShopifyAccessToken, hasPermission, getOrderAssignment,
    findGovernorate, loadSalesWorkflow, loadContactLogs,
  } = deps;

  // ---------------------------------------------------------------------------
  // Shared helpers
  // ---------------------------------------------------------------------------

  async function permissionSet(db, employeeId) {
    const result = await db.prepare(`
      SELECT p.code FROM employees e
      JOIN role_permissions rp ON rp.role_id = e.role_id
      JOIN permissions p ON p.id = rp.permission_id
      WHERE e.id = ? AND e.status = 'active'
    `).bind(employeeId).all();
    return new Set((result.results || []).map(row => row.code));
  }

  function forbidden(message = "Forbidden: insufficient permission") {
    return json({ success: false, error: message }, 403);
  }

  async function shopifyGraphQL(env, shop, query, variables = {}) {
    const mock = testMockBase(env);
    const token = mock ? "local-test" : await getShopifyAccessToken(shop, env);
    const response = await fetch(`${mock || `https://${shop}`}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query, variables }),
    });
    const payload = await response.json().catch(() => ({}));
    const errors = payload.errors || [];
    if (!response.ok || errors.length) {
      const accessDenied = response.status === 403 || errors.some(e =>
        e?.extensions?.code === "ACCESS_DENIED" || /access denied|required access/i.test(String(e?.message || ""))
      );
      const error = new Error(accessDenied
        ? "Shopify permission missing for this action (app reauthorization pending)"
        : `Shopify request failed (${response.status})`);
      error.code = accessDenied ? "scope_missing" : "shopify_error";
      error.details = errors.slice(0, 3).map(e => String(e?.message || "").slice(0, 200));
      console.error("Shopify GraphQL error", { shop, status: response.status, code: error.code, details: error.details });
      throw error;
    }
    return payload.data;
  }

  function userErrorsOf(result) {
    return (result?.userErrors || []).map(e => e.message).filter(Boolean);
  }

  async function getSetting(db, shop, key) {
    const row = await db.prepare(`SELECT value_json FROM app_settings WHERE shop_domain = ? AND key = ?`)
      .bind(shop, key).first();
    if (!row) return SETTINGS_DEFAULTS[key] ?? null;
    try { return JSON.parse(row.value_json); } catch { return SETTINGS_DEFAULTS[key] ?? null; }
  }

  async function setSetting(db, shop, key, value, employeeId) {
    await db.prepare(`
      INSERT INTO app_settings (shop_domain, key, value_json, updated_by_employee_id, updated_at)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(shop_domain, key) DO UPDATE SET
        value_json = excluded.value_json,
        updated_by_employee_id = excluded.updated_by_employee_id,
        updated_at = CURRENT_TIMESTAMP
    `).bind(shop, key, JSON.stringify(value), employeeId).run();
  }

  // SLA working hours (Settings › ops.hours) plus the manual holidays that can
  // still affect an open order (ended at most 60 days ago).
  async function loadSlaHours(db, shop) {
    const hours = await getSetting(db, shop, "ops.hours") || SETTINGS_DEFAULTS["ops.hours"];
    let holidays = [];
    try {
      const rows = await db.prepare(`
        SELECT start_date, end_date FROM ops_holidays WHERE shop_domain = ? AND end_date >= ? ORDER BY start_date
      `).bind(shop, addDays(cairoDate(), -60)).all();
      holidays = rows.results || [];
    } catch { /* table missing before migration 011: no holidays */ }
    return { ...hours, holidays };
  }

  // Idempotency (P0 audit finding 1). With an Idempotency-Key header, a repeated
  // POST returns the stored response instead of acting twice; the same key with a
  // different body is refused. The key is scoped to the shop and the employee,
  // and the 011 index makes "no employee" one value, so NULLs cannot slip by.
  async function idempotent(env, auth, request, route, body, run) {
    const key = String(request.headers.get("Idempotency-Key") || "").trim();
    if (!key) return await run();
    if (!/^[A-Za-z0-9._:-]{8,100}$/.test(key)) return json({ success: false, error: "Invalid Idempotency-Key" }, 400);
    const shop = auth.employee.shop_domain;
    const actor = auth.employee.id ?? null;
    const hashBuf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${route}\n${JSON.stringify(body || {})}`));
    const hash = Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, "0")).join("");
    const find = () => env.DB.prepare(`
      SELECT route, request_hash, status_code, response_json FROM idempotency_keys
      WHERE shop_domain = ? AND COALESCE(employee_id, 0) = COALESCE(?, 0) AND idem_key = ?
    `).bind(shop, actor, key).first();
    let claimed = false;
    try {
      const ins = await env.DB.prepare(`
        INSERT INTO idempotency_keys (shop_domain, employee_id, idem_key, route, request_hash) VALUES (?, ?, ?, ?, ?)
      `).bind(shop, actor, key, route, hash).run();
      claimed = Number(ins.meta?.changes || 0) === 1;
    } catch { claimed = false; /* unique violation: the key exists */ }
    if (!claimed) {
      const row = await find();
      if (!row || row.route !== route || row.request_hash !== hash) {
        return json({ success: false, error: "This Idempotency-Key was already used for a different request", code: "idempotency_conflict" }, 409);
      }
      if (row.status_code == null) return json({ success: false, error: "The same request is still being processed", code: "idempotency_in_progress" }, 409);
      return new Response(row.response_json, { status: row.status_code, headers: { ...Object.fromEntries(json({}).headers), "Idempotent-Replay": "true" } });
    }
    const response = await run();
    const text = await response.clone().text();
    if (response.status >= 500) {
      // Server errors are not stored, so the client can retry with the same key.
      await env.DB.prepare(`DELETE FROM idempotency_keys WHERE shop_domain = ? AND COALESCE(employee_id, 0) = COALESCE(?, 0) AND idem_key = ?`).bind(shop, actor, key).run();
    } else {
      await env.DB.prepare(`
        UPDATE idempotency_keys SET status_code = ?, response_json = ? WHERE shop_domain = ? AND COALESCE(employee_id, 0) = COALESCE(?, 0) AND idem_key = ?
      `).bind(response.status, text.slice(0, 20000), shop, actor, key).run();
    }
    return response;
  }

  async function grantedScopes(db, shop) {
    const row = await db.prepare(`SELECT scope FROM shopify_tokens WHERE shop_domain = ?`).bind(shop).first();
    return new Set(String(row?.scope || "").split(",").map(s => s.trim()).filter(Boolean));
  }

  async function loadBooking(db, shop, orderId) {
    return await db.prepare(`
      SELECT b.*, r.code AS route_code, r.name_ar AS route_name_ar, r.name_en AS route_name_en,
             s.start_time, s.end_time, a.name_ar AS area_name_ar, a.name_en AS area_name_en
      FROM delivery_bookings b
      JOIN delivery_routes r ON r.id = b.route_id
      JOIN delivery_route_slots s ON s.id = b.route_slot_id
      JOIN delivery_areas a ON a.id = b.area_id
      WHERE b.shop_domain = ? AND b.shopify_order_id = ?
      LIMIT 1
    `).bind(shop, orderId).first();
  }

  // A branch can be used for new operations only when the owner enabled it AND
  // Shopify still reports the location as active (NULL = not re-synced yet).
  function isOperational(branch) {
    return Boolean(branch && Number(branch.pickup_enabled) === 1 && (branch.shopify_status == null || branch.shopify_status === "active"));
  }

  async function loadBranch(db, shop, locationId) {
    if (!locationId) return null;
    return await db.prepare(`SELECT * FROM branch_settings WHERE shop_domain = ? AND location_id = ?`)
      .bind(shop, locationId).first();
  }

  // Who may work an order: owner, or holders of orders.reassign.
  async function ownsOrReassign(env, auth, perms, orderId) {
    if (perms.has("orders.reassign")) return null;
    const assignment = await getOrderAssignment(env.DB, auth.employee.shop_domain, orderId);
    if (!assignment) return forbidden("Claim this order before working on it");
    if (Number(assignment.assigned_employee_id) !== Number(auth.employee.id)) {
      return forbidden(`This order is reserved by ${assignment.employee_name || "another employee"}`);
    }
    return null;
  }

  // Warehouse staff: inventory permission without the branch (pickup) permission.
  // Branch staff also hold orders.inventory_update, so pickup.manage decides scope.
  function isCentralStaff(perms) {
    return perms.has("orders.reassign") || (perms.has("orders.inventory_update") && !perms.has("pickup.manage"));
  }

  // Branch staff may act only on their own branch (admins/supervisors on any).
  function branchAllowed(auth, perms, locationId) {
    if (perms.has("orders.reassign")) return true;
    return Boolean(locationId) && String(auth.employee.branch_location_id || "") === String(locationId);
  }

  async function updateWorkflow(db, workflow, fields, extraWhere = "") {
    const keys = Object.keys(fields);
    const sets = keys.map(key => `${key} = ?`).join(", ");
    const result = await db.prepare(`
      UPDATE sales_order_workflows
      SET ${sets}, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND updated_at = ? ${extraWhere}
    `).bind(...keys.map(key => fields[key]), workflow.id, workflow.updated_at).run();
    return Number(result.meta?.changes || 0) === 1;
  }

  function conflict() {
    return json({ success: false, error: "This order was updated by someone else. Reload and try again." }, 409);
  }

  // ---------------------------------------------------------------------------
  // Shopify order reads
  // ---------------------------------------------------------------------------

  const ORDER_DETAIL_QUERY = `#graphql
    query AlreyadaOrderDetail($id: ID!) {
      order(id: $id) {
        id name createdAt updatedAt note tags email phone cancelledAt closed sourceName
        displayFinancialStatus displayFulfillmentStatus
        totalPriceSet { shopMoney { amount currencyCode } }
        shippingAddress { name address1 address2 city province provinceCode zip phone }
        shippingLines(first: 5) { nodes { title code source carrierIdentifier deliveryCategory } }
        lineItems(first: 50) { nodes { id title quantity sku variant { id inventoryItem { id } } } }
        fulfillments(first: 10) { id status displayStatus createdAt trackingInfo(first: 3) { company number url } }
      }
    }
  `;

  const FULFILLMENT_ORDERS_QUERY = `#graphql
    query AlreyadaFulfillmentOrders($id: ID!) {
      order(id: $id) {
        fulfillmentOrders(first: 10) {
          nodes {
            id status
            deliveryMethod { methodType }
            assignedLocation { location { id name } }
            lineItems(first: 50) { nodes { id remainingQuantity totalQuantity } }
          }
        }
      }
    }
  `;

  async function fetchOrder(env, shop, orderId) {
    const data = await shopifyGraphQL(env, shop, ORDER_DETAIL_QUERY, { id: orderId });
    return data?.order || null;
  }

  async function fetchFulfillmentOrders(env, shop, orderId) {
    const data = await shopifyGraphQL(env, shop, FULFILLMENT_ORDERS_QUERY, { id: orderId });
    return data?.order?.fulfillmentOrders?.nodes || [];
  }

  function rateKeyOf(line) {
    return [line?.title, line?.code, line?.source].map(v => String(v || "").trim().toLowerCase()).join("|");
  }

  async function suggestedTypeFor(db, shop, order) {
    const line = order?.shippingLines?.nodes?.[0];
    if (!line) return null;
    const row = await db.prepare(`
      SELECT fulfillment_type FROM shipping_rate_mappings WHERE shop_domain = ? AND rate_key = ?
    `).bind(shop, rateKeyOf(line)).first();
    return row?.fulfillment_type || null;
  }

  function trackingFromOrder(order) {
    for (const fulfillment of order?.fulfillments || []) {
      for (const info of fulfillment.trackingInfo || []) {
        if (info?.number || info?.company) {
          return { company: info.company || null, number: info.number || null, url: info.url || null, fulfillment };
        }
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Synchronization (tags, note, pickup fulfillment)
  // ---------------------------------------------------------------------------

  async function computeDesiredTags(db, shop, orderId) {
    const workflow = await db.prepare(`SELECT * FROM sales_order_workflows WHERE shop_domain = ? AND shopify_order_id = ?`)
      .bind(shop, orderId).first();
    const booking = CALENDAR_TYPES.has(workflow?.fulfillment_type) ? await loadBooking(db, shop, orderId) : null;
    const branch = workflow?.fulfillment_type === "pickup" ? await loadBranch(db, shop, workflow.pickup_location_id) : null;
    return desiredManagedTags(workflow, booking, branch?.slug || null);
  }

  async function upsertJob(db, shop, orderId, channel, desired, mode) {
    await db.prepare(`
      INSERT INTO order_sync_jobs (shop_domain, shopify_order_id, channel, desired_json, mode, status, attempts, next_attempt_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'pending', 0, NULL, CURRENT_TIMESTAMP)
      ON CONFLICT(shop_domain, shopify_order_id, channel) DO UPDATE SET
        desired_json = excluded.desired_json,
        mode = excluded.mode,
        status = 'pending',
        attempts = 0,
        last_error = NULL,
        next_attempt_at = NULL,
        updated_at = CURRENT_TIMESTAMP
    `).bind(shop, orderId, channel, JSON.stringify(desired), mode).run();
    return await db.prepare(`SELECT * FROM order_sync_jobs WHERE shop_domain = ? AND shopify_order_id = ? AND channel = ?`)
      .bind(shop, orderId, channel).first();
  }

  async function finishJob(db, job, fields) {
    const keys = Object.keys(fields);
    await db.prepare(`
      UPDATE order_sync_jobs SET ${keys.map(k => `${k} = ?`).join(", ")}, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(...keys.map(k => fields[k]), job.id).run();
  }

  function backoffIso(attempts) {
    const minutes = Math.min(5 * 2 ** Math.max(0, attempts - 1), 360);
    return new Date(Date.now() + minutes * 60000).toISOString();
  }

  async function failJob(db, job, error) {
    const attempts = Number(job.attempts || 0) + 1;
    const blocked = error?.code === "scope_missing";
    await finishJob(db, job, {
      status: blocked ? "blocked" : "failed",
      attempts,
      last_error: String(error?.message || error).slice(0, 500),
      next_attempt_at: blocked || attempts >= 10 ? null : backoffIso(attempts),
    });
  }

  async function processTagJob(env, job) {
    const shop = job.shop_domain;
    const desired = JSON.parse(job.desired_json || "[]");
    const applied = JSON.parse(job.applied_json || "[]");
    const data = await shopifyGraphQL(env, shop, `#graphql
      query AlreyadaTags($id: ID!) { order(id: $id) { id tags } }
    `, { id: job.shopify_order_id });
    const current = data?.order?.tags || [];
    const { add, remove } = diffManagedTags(current, desired, applied);

    if (job.mode !== "live") {
      await finishJob(env.DB, job, { status: "preview", preview_json: JSON.stringify({ add, remove, current_managed: current.filter(t => MANAGED_TAG_RE.test(t)) }), last_error: null });
      return { mode: "preview", add, remove };
    }

    if (remove.length) {
      const res = await shopifyGraphQL(env, shop, `#graphql
        mutation AlreyadaTagsRemove($id: ID!, $tags: [String!]!) {
          tagsRemove(id: $id, tags: $tags) { node { id } userErrors { field message } }
        }
      `, { id: job.shopify_order_id, tags: remove });
      const errs = userErrorsOf(res?.tagsRemove);
      if (errs.length) throw new Error(errs.join("; "));
    }
    if (add.length) {
      const res = await shopifyGraphQL(env, shop, `#graphql
        mutation AlreyadaTagsAdd($id: ID!, $tags: [String!]!) {
          tagsAdd(id: $id, tags: $tags) { node { id } userErrors { field message } }
        }
      `, { id: job.shopify_order_id, tags: add });
      const errs = userErrorsOf(res?.tagsAdd);
      if (errs.length) throw new Error(errs.join("; "));
    }
    await finishJob(env.DB, job, {
      status: "synced", applied_json: JSON.stringify(desired), preview_json: JSON.stringify({ add, remove }),
      last_error: null, next_attempt_at: null, last_synced_at: nowIso(),
    });
    return { mode: "live", add, remove };
  }

  async function processNoteJob(env, job) {
    const shop = job.shop_domain;
    const desired = JSON.parse(job.desired_json || "{}");
    const data = await shopifyGraphQL(env, shop, `#graphql
      query AlreyadaNote($id: ID!) { order(id: $id) { id note } }
    `, { id: job.shopify_order_id });
    const current = data?.order?.note || "";
    const base = desired.base ?? "";
    const target = desired.note ?? "";

    if (current === target) {
      await finishJob(env.DB, job, { status: "synced", applied_json: JSON.stringify({ note: target }), last_error: null, next_attempt_at: null, last_synced_at: nowIso() });
      if (desired.revisionId) await env.DB.prepare(`UPDATE order_note_revisions SET status = 'synced', synced_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(desired.revisionId).run();
      return { mode: job.mode, status: "synced" };
    }
    if (current !== base) {
      await finishJob(env.DB, job, { status: "conflict", last_error: "The Shopify note changed after the editor was opened", next_attempt_at: null, preview_json: JSON.stringify({ current }) });
      if (desired.revisionId) await env.DB.prepare(`UPDATE order_note_revisions SET status = 'conflict', error = 'changed in Shopify' WHERE id = ?`).bind(desired.revisionId).run();
      return { mode: job.mode, status: "conflict", current };
    }
    if (job.mode !== "live") {
      await finishJob(env.DB, job, { status: "preview", preview_json: JSON.stringify({ from: current, to: target }), last_error: null });
      if (desired.revisionId) await env.DB.prepare(`UPDATE order_note_revisions SET status = 'preview' WHERE id = ?`).bind(desired.revisionId).run();
      return { mode: "preview", status: "preview" };
    }
    const res = await shopifyGraphQL(env, shop, `#graphql
      mutation AlreyadaNoteUpdate($input: OrderInput!) {
        orderUpdate(input: $input) { order { id note } userErrors { field message } }
      }
    `, { input: { id: job.shopify_order_id, note: target } });
    const errs = userErrorsOf(res?.orderUpdate);
    if (errs.length) throw new Error(errs.join("; "));
    await finishJob(env.DB, job, { status: "synced", applied_json: JSON.stringify({ note: target }), last_error: null, next_attempt_at: null, last_synced_at: nowIso() });
    if (desired.revisionId) await env.DB.prepare(`UPDATE order_note_revisions SET status = 'synced', synced_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(desired.revisionId).run();
    return { mode: "live", status: "synced" };
  }

  // Branch Pickup completion in Shopify. Idempotent: reuses an existing fulfillment.
  async function processFulfillmentJob(env, job) {
    const shop = job.shop_domain;
    const desired = JSON.parse(job.desired_json || "{}");
    if (job.mode !== "live") {
      await finishJob(env.DB, job, { status: "preview", preview_json: JSON.stringify({ action: "fulfill_at_branch", locationId: desired.locationId, notifyCustomer: false }), last_error: null });
      return { mode: "preview" };
    }
    const fulfillmentOrders = await fetchFulfillmentOrders(env, shop, job.shopify_order_id);
    let open = fulfillmentOrders.filter(fo => ["OPEN", "IN_PROGRESS", "SCHEDULED"].includes(fo.status) &&
      (fo.lineItems?.nodes || []).some(li => Number(li.remainingQuantity) > 0));

    if (!open.length) {
      const order = await fetchOrder(env, shop, job.shopify_order_id);
      const existing = (order?.fulfillments || []).find(f => f.status === "SUCCESS");
      await finishJob(env.DB, job, { status: "synced", applied_json: JSON.stringify({ fulfillmentId: existing?.id || null, reused: true }), last_error: null, next_attempt_at: null, last_synced_at: nowIso() });
      if (existing?.id) {
        await env.DB.prepare(`UPDATE sales_order_workflows SET shopify_fulfillment_id = ? WHERE shop_domain = ? AND shopify_order_id = ?`)
          .bind(existing.id, shop, job.shopify_order_id).run();
      }
      return { mode: "live", reused: true };
    }

    // Move fulfillment orders to the branch so inventory leaves the right location.
    const moved = [];
    for (const fo of open) {
      if (fo.assignedLocation?.location?.id === desired.locationId) { moved.push(fo.id); continue; }
      const res = await shopifyGraphQL(env, shop, `#graphql
        mutation AlreyadaFoMove($id: ID!, $newLocationId: ID!) {
          fulfillmentOrderMove(id: $id, newLocationId: $newLocationId) {
            movedFulfillmentOrder { id assignedLocation { location { id } } }
            userErrors { field message }
          }
        }
      `, { id: fo.id, newLocationId: desired.locationId });
      const errs = userErrorsOf(res?.fulfillmentOrderMove);
      if (errs.length) throw new Error(`Could not move the order to the branch: ${errs.join("; ")}`);
      moved.push(res.fulfillmentOrderMove.movedFulfillmentOrder?.id || fo.id);
    }

    const res = await shopifyGraphQL(env, shop, `#graphql
      mutation AlreyadaFulfill($fulfillment: FulfillmentInput!) {
        fulfillmentCreate(fulfillment: $fulfillment) {
          fulfillment { id status }
          userErrors { field message }
        }
      }
    `, { fulfillment: {
      // Pickup notice only for local-pickup fulfillment orders and only when enabled.
      notifyCustomer: Boolean(desired.notifyOnCollect) && open.every(fo => fo.deliveryMethod?.methodType === "PICK_UP"),
      lineItemsByFulfillmentOrder: moved.map(id => ({ fulfillmentOrderId: id })),
    } });
    const errs = userErrorsOf(res?.fulfillmentCreate);
    if (errs.length) throw new Error(errs.join("; "));
    const fulfillmentId = res?.fulfillmentCreate?.fulfillment?.id || null;
    await env.DB.prepare(`UPDATE sales_order_workflows SET shopify_fulfillment_id = ? WHERE shop_domain = ? AND shopify_order_id = ?`)
      .bind(fulfillmentId, shop, job.shopify_order_id).run();
    await finishJob(env.DB, job, { status: "synced", applied_json: JSON.stringify({ fulfillmentId }), last_error: null, next_attempt_at: null, last_synced_at: nowIso() });
    return { mode: "live", fulfillmentId };
  }

  // ---------------------------------------------------------------------------
  // Local GDL / Express "Delivered": fulfill the Shopify order first.
  // Shopify's own fulfillment orders are the source of truth, so a retry after a
  // timeout re-reads them and never fulfills the same quantity twice.
  // ---------------------------------------------------------------------------

  const FULFILLABLE_FO = new Set(["OPEN", "IN_PROGRESS"]);
  const BLOCKING_FO = { ON_HOLD: "on hold in Shopify", SCHEDULED: "scheduled for later in Shopify" };

  function deliveryError(message, code, retryable = true) {
    const error = new Error(message);
    error.code = code;
    error.retryable = retryable;
    return error;
  }

  // Works out what is still fulfillable. Pure read: no Shopify writes.
  async function planDeliveryFulfillment(env, shop, orderId) {
    const order = await fetchOrder(env, shop, orderId);
    if (!order) throw deliveryError("The order was not found in Shopify", "order_not_found", false);
    if (order.cancelledAt) throw deliveryError("The order is cancelled in Shopify, so it cannot be fulfilled", "order_cancelled", false);
    const fos = await fetchFulfillmentOrders(env, shop, orderId);
    const blocking = fos.filter(fo => BLOCKING_FO[fo.status] && (fo.lineItems?.nodes || []).some(li => Number(li.remainingQuantity) > 0));
    const lineItemsByFulfillmentOrder = [];
    for (const fo of fos) {
      if (!FULFILLABLE_FO.has(fo.status)) continue;
      const items = (fo.lineItems?.nodes || [])
        .filter(li => Number(li.remainingQuantity) > 0)
        .map(li => ({ id: li.id, quantity: Number(li.remainingQuantity) }));
      if (items.length) lineItemsByFulfillmentOrder.push({ fulfillmentOrderId: fo.id, fulfillmentOrderLineItems: items });
    }
    const existing = (order.fulfillments || []).filter(f => f.status === "SUCCESS");
    if (!lineItemsByFulfillmentOrder.length && blocking.length) {
      throw deliveryError(`Shopify cannot fulfill this order now: it is ${BLOCKING_FO[blocking[0].status]}. Release it in Shopify, then press Delivered again.`, "fulfillment_order_blocked");
    }
    if (order.closed && lineItemsByFulfillmentOrder.length) {
      throw deliveryError("The order is closed (archived) in Shopify. Reopen it in Shopify before fulfilling.", "order_closed", false);
    }
    if (!lineItemsByFulfillmentOrder.length && !existing.length) {
      throw deliveryError("Shopify has no fulfillable items on this order", "nothing_to_fulfill", false);
    }
    return {
      order,
      lineItemsByFulfillmentOrder,
      alreadyFulfilled: lineItemsByFulfillmentOrder.length === 0,
      existingFulfillmentId: existing[existing.length - 1]?.id || null,
      partial: lineItemsByFulfillmentOrder.length > 0 && existing.length > 0,
    };
  }

  // Returns { fulfillmentId, alreadyFulfilled, partial, shopifyStatus } or throws.
  async function fulfillDelivery(env, shop, orderId, job) {
    // Lease: refuse a second concurrent attempt for the same order.
    const lease = await env.DB.prepare(`
      UPDATE order_sync_jobs SET lock_until = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND (lock_until IS NULL OR lock_until < ?)
    `).bind(new Date(Date.now() + 90000).toISOString(), job.id, nowIso()).run();
    if (Number(lease.meta?.changes || 0) !== 1) {
      throw deliveryError("Shopify fulfillment for this order is already in progress. Wait a moment and reload.", "in_progress");
    }
    try {
      const plan = await planDeliveryFulfillment(env, shop, orderId);
      let fulfillmentId = plan.existingFulfillmentId;
      if (!plan.alreadyFulfilled) {
        let res;
        try {
          res = await shopifyGraphQL(env, shop, `#graphql
            mutation AlreyadaDeliveryFulfill($fulfillment: FulfillmentInput!) {
              fulfillmentCreate(fulfillment: $fulfillment) {
                fulfillment { id status }
                userErrors { field message }
              }
            }
          `, { fulfillment: {
            // The app sends no customer message for deliveries (Shipday and the
            // store's own notifications are unchanged).
            notifyCustomer: false,
            lineItemsByFulfillmentOrder: plan.lineItemsByFulfillmentOrder,
          } });
        } catch (error) {
          // No confirmation: the request may or may not have succeeded. The next
          // attempt re-reads Shopify's remaining quantities before writing again.
          throw deliveryError(`Shopify did not confirm the fulfillment (${String(error?.message || error)}). Press Delivered again: the app checks Shopify first and will not fulfill twice.`, error?.code === "scope_missing" ? "scope_missing" : "shopify_unconfirmed");
        }
        const errs = userErrorsOf(res?.fulfillmentCreate);
        if (errs.length) throw deliveryError(`Shopify refused the fulfillment: ${errs.join("; ")}`, "shopify_user_error");
        fulfillmentId = res?.fulfillmentCreate?.fulfillment?.id || null;
        if (!fulfillmentId) throw deliveryError("Shopify did not return a fulfillment. Press Delivered again to re-check.", "shopify_unconfirmed");
      }
      const after = await fetchOrder(env, shop, orderId);
      const result = { fulfillmentId, alreadyFulfilled: plan.alreadyFulfilled, partial: plan.partial, shopifyStatus: after?.displayFulfillmentStatus || null, notifyCustomer: false };
      await finishJob(env.DB, job, { status: "synced", applied_json: JSON.stringify(result), last_error: null, next_attempt_at: null, last_synced_at: nowIso(), lock_until: null });
      return result;
    } catch (error) {
      await finishJob(env.DB, job, {
        status: error?.code === "scope_missing" ? "blocked" : "failed",
        attempts: Number(job.attempts || 0) + 1,
        last_error: String(error?.message || error).slice(0, 500),
        next_attempt_at: null, // retried by pressing Delivered again, never in the background
        lock_until: null,
      });
      throw error;
    }
  }

  async function processJob(env, job) {
    try {
      if (job.channel === "shopify_tags") return await processTagJob(env, job);
      if (job.channel === "shopify_note") return await processNoteJob(env, job);
      if (job.channel === "shopify_fulfillment") return await processFulfillmentJob(env, job);
      return null;
    } catch (error) {
      await failJob(env.DB, job, error);
      return { error: String(error?.message || error), code: error?.code || null };
    }
  }

  async function syncTags(env, shop, orderId) {
    const desired = await computeDesiredTags(env.DB, shop, orderId);
    const mode = (await getSetting(env.DB, shop, "sync.tags.mode")) === "live" ? "live" : "preview";
    const job = await upsertJob(env.DB, shop, orderId, "shopify_tags", desired, mode);
    return { desired, result: await processJob(env, job) };
  }

  async function runScheduled(env) {
    const due = await env.DB.prepare(`
      SELECT * FROM order_sync_jobs
      WHERE mode = 'live' AND status IN ('pending', 'failed')
        AND COALESCE(desired_json, '') NOT LIKE '%"kind":"delivery"%'
        AND attempts < 10
        AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
      ORDER BY updated_at ASC
      LIMIT 20
    `).bind(nowIso()).all();
    let processed = 0;
    for (const job of due.results || []) {
      await processJob(env, job);
      processed++;
    }
    try { await pollNewOrders(env); } catch (error) { console.error("Order poll error", String(error?.message || error).slice(0, 120)); }
    return processed;
  }

  // ---------------------------------------------------------------------------
  // Order workspace detail + timeline
  // ---------------------------------------------------------------------------

  async function buildTimeline(db, shop, orderId, bookingId) {
    const [activity, notes, bookingEvents] = await Promise.all([
      db.prepare(`
        SELECT l.id, l.action, l.before_json, l.after_json, l.metadata_json, l.created_at,
               COALESCE(NULLIF(TRIM(e.display_name), ''), e.email, 'Employee #' || e.id) AS actor_name
        FROM activity_logs l LEFT JOIN employees e ON e.id = l.actor_employee_id
        WHERE l.shop_domain = ? AND l.entity_type = 'shopify_order' AND l.entity_id = ?
        ORDER BY l.created_at DESC, l.id DESC LIMIT 100
      `).bind(shop, orderId).all(),
      db.prepare(`
        SELECT r.id, r.status, r.created_at, COALESCE(NULLIF(TRIM(e.display_name), ''), e.email, 'Employee #' || e.id) AS actor_name
        FROM order_note_revisions r LEFT JOIN employees e ON e.id = r.employee_id
        WHERE r.shop_domain = ? AND r.shopify_order_id = ?
        ORDER BY r.created_at DESC LIMIT 20
      `).bind(shop, orderId).all(),
      bookingId ? db.prepare(`
        SELECT ev.id, ev.event_type, ev.after_json, ev.created_at, COALESCE(NULLIF(TRIM(e.display_name), ''), e.email, 'Employee #' || e.id) AS actor_name
        FROM delivery_booking_events ev LEFT JOIN employees e ON e.id = ev.actor_employee_id
        WHERE ev.booking_id = ? ORDER BY ev.created_at DESC LIMIT 30
      `).bind(bookingId).all() : Promise.resolve({ results: [] }),
    ]);
    const parse = text => { try { return text ? JSON.parse(text) : null; } catch { return null; } };
    const items = [
      ...(activity.results || []).map(row => ({
        kind: "activity", action: row.action, at: row.created_at, actor: row.actor_name || null,
        after: parse(row.after_json), metadata: parse(row.metadata_json),
      })),
      ...(notes.results || []).map(row => ({ kind: "note", action: `note.${row.status}`, at: row.created_at, actor: row.actor_name || null })),
      ...(bookingEvents.results || []).map(row => ({ kind: "booking", action: `booking.${row.event_type}`, at: row.created_at, actor: row.actor_name || null, after: parse(row.after_json) })),
    ];
    items.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return items.slice(0, 120);
  }

  async function syncState(db, shop, orderId) {
    const rows = await db.prepare(`
      SELECT channel, mode, status, desired_json, applied_json, preview_json, attempts, last_error, last_synced_at, updated_at
      FROM order_sync_jobs WHERE shop_domain = ? AND shopify_order_id = ?
    `).bind(shop, orderId).all();
    const out = {};
    for (const row of rows.results || []) {
      out[row.channel] = {
        mode: row.mode, status: row.status, attempts: row.attempts, lastError: row.last_error,
        lastSyncedAt: row.last_synced_at, updatedAt: row.updated_at,
        desired: safeParse(row.desired_json), applied: safeParse(row.applied_json), preview: safeParse(row.preview_json),
      };
    }
    return out;
  }

  function safeParse(text) { try { return text ? JSON.parse(text) : null; } catch { return null; } }

  async function handleDetail(env, auth, perms, url) {
    const shop = auth.employee.shop_domain;
    const orderId = String(url.searchParams.get("orderId") || "");
    if (!ORDER_GID.test(orderId)) return json({ success: false, error: "A valid Shopify orderId is required" }, 400);

    const order = await fetchOrder(env, shop, orderId);
    if (!order) return json({ success: false, error: "Order not found in Shopify" }, 404);

    // Keep the order name on the workflow row for D1-driven queues.
    await env.DB.prepare(`
      UPDATE sales_order_workflows SET order_name = ? WHERE shop_domain = ? AND shopify_order_id = ? AND (order_name IS NULL OR order_name <> ?)
    `).bind(order.name, shop, orderId, order.name).run();
    // Fill order facts (created time, value segment, source) on known rows only.
    if (await loadWorkflowRow(env.DB, shop, orderId)) await upsertNewOrder(env, shop, factsFromGraphql(order));

    const [workflow, contactLogs, assignment, booking, suggestedType, sync, scopes, modes] = await Promise.all([
      loadSalesWorkflow(env.DB, shop, orderId),
      loadContactLogs(env.DB, shop, orderId),
      getOrderAssignment(env.DB, shop, orderId),
      loadBooking(env.DB, shop, orderId),
      suggestedTypeFor(env.DB, shop, order),
      syncState(env.DB, shop, orderId),
      grantedScopes(env.DB, shop),
      Promise.all(["sync.tags.mode", "sync.note.mode", "sync.pickup.mode"].map(k => getSetting(env.DB, shop, k))),
    ]);
    const branch = workflow?.pickup_location_id ? await loadBranch(env.DB, shop, workflow.pickup_location_id) : null;
    const timeline = await buildTimeline(env.DB, shop, orderId, booking?.id || null);
    const desiredTags = desiredManagedTags(workflow, booking, branch?.slug || null);
    const isMine = assignment && Number(assignment.assigned_employee_id) === Number(auth.employee.id);

    // For checkout local-pickup orders Shopify already knows the chosen location:
    // offer it as the suggested branch (needs the fulfillment-order scope).
    let suggestedBranchId = null;
    try {
      const fos = await fetchFulfillmentOrders(env, shop, orderId);
      const pickupFo = fos.find(f => f.deliveryMethod?.methodType === "PICK_UP" && f.assignedLocation?.location?.id);
      const candidate = pickupFo?.assignedLocation?.location?.id || null;
      suggestedBranchId = candidate && isOperational(await loadBranch(env.DB, shop, candidate)) ? candidate : null;
    } catch { /* scope not granted yet */ }

    return json({
      success: true,
      order,
      workflow: workflow || null,
      assignment: assignment ? { ...assignment, isAssignedToMe: Boolean(isMine) } : null,
      contactLogs,
      booking: booking || null,
      branch: branch || null,
      suggestedType,
      suggestedBranchId,
      operations: await operationsInfo(env, shop, orderId, workflow),
      activeTypes: ACTIVE_TYPES,
      tracking: trackingFromOrder(order),
      tags: {
        current: order.tags || [],
        managedCurrent: (order.tags || []).filter(t => MANAGED_TAG_RE.test(t)),
        desired: desiredTags,
      },
      sync,
      modes: { tags: modes[0], note: modes[1], pickup: modes[2] },
      scopes: {
        writeOrders: scopes.has("write_orders"),
        fulfillmentOrders: scopes.has("write_merchant_managed_fulfillment_orders"),
      },
      timeline,
      permissions: Array.from(perms),
      me: { id: auth.employee.id, branchLocationId: auth.employee.branch_location_id || null },
    });
  }

  // ---------------------------------------------------------------------------
  // Fulfillment type + per-type actions
  // ---------------------------------------------------------------------------

  async function loadWorkflowRow(db, shop, orderId) {
    return await db.prepare(`SELECT * FROM sales_order_workflows WHERE shop_domain = ? AND shopify_order_id = ?`)
      .bind(shop, orderId).first();
  }

  function shipdayActionFor(type, checkoutCategory, importCategories) {
    const imported = Boolean(checkoutCategory) && importCategories.includes(String(checkoutCategory).toLowerCase());
    const needs = SHIPDAY_TYPES.has(type);
    if (needs && !imported) return "add";
    if (!needs && imported) return "remove";
    return null;
  }

  async function cancelActiveBooking(env, auth, booking, reason) {
    if (!booking || booking.status === "cancelled") return;
    await env.DB.prepare(`UPDATE delivery_bookings SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
      .bind(booking.id).run();
    await env.DB.prepare(`
      INSERT INTO delivery_booking_events (booking_id, actor_employee_id, event_type, before_json, after_json, metadata_json)
      VALUES (?, ?, 'cancelled', ?, ?, ?)
    `).bind(booking.id, auth.employee.id, JSON.stringify({ status: booking.status }), JSON.stringify({ status: "cancelled" }), JSON.stringify({ reason })).run();
  }

  // Creates the operational record for an order that nobody has touched yet.
  async function ensureWorkflowRow(db, shop, orderId, orderName) {
    await db.prepare(`
      INSERT OR IGNORE INTO sales_order_workflows (shop_domain, shopify_order_id, order_name, stage)
      VALUES (?, ?, ?, 'stock_check')
    `).bind(shop, orderId, orderName || null).run();
    return await loadWorkflowRow(db, shop, orderId);
  }

  // Sales stage a calendar order returns to when its type is (re)chosen.
  function calendarStageFor(workflow) {
    if (workflow.stock_status !== "available") return "stock_check";
    if (["ready_to_contact", "customer_contacted", "awaiting_callback", "needs_modification", "awaiting_shipping_method"].includes(workflow.stage)) return workflow.stage;
    return workflow.contact_status === "customer_confirmed" ? "awaiting_shipping_method" : "ready_to_contact";
  }

  async function handleSetType(env, auth, perms, body) {
    const shop = auth.employee.shop_domain;
    const orderId = String(body.orderId || "");
    const type = String(body.type || "");
    const reason = cleanText(body.reason, 500);
    if (!ORDER_GID.test(orderId)) return json({ success: false, error: "A valid Shopify orderId is required" }, 400);
    if (!ACTIVE_TYPES.includes(type)) return json({ success: false, error: "Choose POS Branch Pickup, Local GDL or Express" }, 400);

    const order = await fetchOrder(env, shop, orderId);
    if (!order) return json({ success: false, error: "Order not found in Shopify" }, 404);
    let workflow = await loadWorkflowRow(env.DB, shop, orderId);

    // Sales/supervisors (owner rule) may set or change the type. Warehouse and
    // branch staff may only apply the first type, e.g. the one from checkout.
    const salesAllowed = perms.has("orders.sales_update") && !(await ownsOrReassign(env, auth, perms, orderId));
    const initialAllowed = (perms.has("orders.inventory_update") || perms.has("pickup.manage")) && !workflow?.fulfillment_type;
    if (!salesAllowed && !initialAllowed) {
      return perms.has("orders.sales_update")
        ? await ownsOrReassign(env, auth, perms, orderId)
        : forbidden();
    }

    workflow = workflow || await ensureWorkflowRow(env.DB, shop, orderId, order.name);
    if (["completed", "cancelled"].includes(workflow.stage)) {
      return json({ success: false, error: "This order is already closed" }, 409);
    }
    if (workflow.fulfillment_type === type) return json({ success: false, error: "This fulfillment type is already selected" }, 409);
    if (workflow.fulfillment_status && FINAL_STATUSES.has(workflow.fulfillment_status)) {
      return json({ success: false, error: "This order is already completed" }, 409);
    }
    if (workflow.fulfillment_status && HANDOFF_STATUSES.has(workflow.fulfillment_status) && !perms.has("orders.reassign")) {
      return forbidden("Only a supervisor can change the type after hand-off");
    }
    if (workflow.fulfillment_type && !reason) {
      return json({ success: false, error: "A reason is required when changing the fulfillment type" }, 400);
    }

    const checkoutCategory = order?.shippingLines?.nodes?.[0]?.deliveryCategory || null;
    const importCategories = await getSetting(env.DB, shop, "shipday.import_categories") || [];
    const suggested = await suggestedTypeFor(env.DB, shop, order);
    const shipdayAction = shipdayActionFor(type, checkoutCategory, importCategories);

    // Leaving a calendar type releases its slot (capacity freed by the trigger rules).
    const booking = await loadBooking(env.DB, shop, orderId);
    if (CALENDAR_TYPES.has(workflow.fulfillment_type) && booking && booking.status !== "cancelled") {
      await cancelActiveBooking(env, auth, booking, `type changed to ${type}`);
    }

    const ok = await updateWorkflow(env.DB, workflow, {
      order_name: order?.name || workflow.order_name,
      fulfillment_type: type,
      fulfillment_type_source: suggested === type && !workflow.fulfillment_type ? "checkout" : "sales",
      fulfillment_status: TYPE_START[type],
      fulfillment_updated_by_employee_id: auth.employee.id,
      fulfillment_updated_at: nowIso(),
      // POS goes straight to the branch flow; GDL/Express keep the sales stage
      // until the delivery date is confirmed on the calendar.
      stage: type === "pickup" ? "in_fulfillment" : calendarStageFor(workflow),
      pickup_location_id: type === "pickup" ? workflow.pickup_location_id : null,
      scheduled_date: null,
      scheduled_window: null,
      shipday_action: shipdayAction,
      shipday_action_reason: shipdayAction ? `type ${workflow.fulfillment_type || "none"} → ${type}; checkout category ${checkoutCategory || "unknown"}` : null,
      shipday_action_done_by_employee_id: null,
      shipday_action_done_at: null,
    });
    if (!ok) return conflict();

    await logActivity(env.DB, {
      shop, actorId: auth.employee.id, action: workflow.fulfillment_type ? "fulfillment.type_change" : "fulfillment.type_set",
      entityType: "shopify_order", entityId: orderId,
      before: { type: workflow.fulfillment_type, status: workflow.fulfillment_status },
      after: { type, status: TYPE_START[type], shipday_action: shipdayAction },
      metadata: { reason, suggested },
    });
    const sync = await syncTags(env, shop, orderId);
    await refreshOpsStage(env, shop, orderId, auth.employee.id, "fulfillment.type");
    return json({ success: true, message: "Fulfillment type saved", workflow: await loadSalesWorkflow(env.DB, shop, orderId), sync });
  }

  // Transition table: action -> { types, from, to, permission(s), owner?, branch? }
  const ACTIONS = {
    // POS Branch Pickup
    set_branch: { types: ["pickup"], from: ["pickup_branch_pending", "pickup_preparing"], to: "pickup_preparing", perms: ["orders.sales_update", "orders.reassign", "pickup.manage", "orders.inventory_update"] },
    // Verify stock at the branch, reserve it there, notify "ready for pickup".
    mark_ready: { types: ["pickup"], from: ["pickup_preparing"], to: "pickup_ready", perms: ["pickup.manage", "orders.inventory_update", "orders.reassign"], branch: true },
    handover: { types: ["pickup"], from: ["pickup_ready"], to: "pickup_collected", perms: ["pickup.manage", "orders.reassign"], branch: true },
    // Bosta
    confirm_address: { types: ["bosta"], from: ["bosta_address_pending"], to: "bosta_ready_to_ship", perms: ["orders.sales_update", "orders.reassign"], owner: true },
    mark_shipped: { types: ["bosta"], from: ["bosta_ready_to_ship"], to: "bosta_shipped", perms: ["orders.inventory_update", "dispatch.manage"] },
    mark_returned: { types: ["bosta"], from: ["bosta_shipped", "bosta_ready_to_ship"], to: "bosta_returned", perms: ["orders.inventory_update", "dispatch.manage"], reason: true },
    // Shared calendar (Local GDL + Express): book / reschedule / cancel
    book: { types: ["gdl", "express"], from: ["gdl_booking_pending", "gdl_booked", "express_pending", "express_scheduled"], to: null, perms: ["delivery.booking.manage"], owner: true },
    cancel_booking: { types: ["gdl", "express"], from: ["gdl_booked", "express_scheduled"], to: null, perms: ["delivery.booking.manage"], owner: true, reason: true },
    // Express: Shipping Team reviews and assigns the driver in Shipday
    assign_shipday: { types: ["express"], from: ["express_scheduled"], to: "express_ready", perms: ["dispatch.manage"] },
    // Legacy VIP Express (isolated, not selectable)
    set_window: { types: ["vip_express"], from: ["vip_approved", "vip_scheduled"], to: null, perms: ["dispatch.manage"] },
    mark_packed: { types: ["vip_express"], from: ["vip_scheduled"], to: null, perms: ["dispatch.manage", "orders.inventory_update"] },
    mark_ready_for_driver: { types: ["vip_express"], from: ["vip_packed"], to: null, perms: ["dispatch.manage"] },
    // Delivery outcome (Shipday executes) - recorded by the Shipping Team
    mark_delivered: { types: ["gdl", "express", "vip_express", "bosta"], from: ["gdl_booked", "express_ready", "vip_ready", "bosta_shipped"], to: null, perms: ["dispatch.manage", "orders.reassign"] },
    mark_failed: { types: ["gdl", "express", "vip_express"], from: ["gdl_booked", "express_scheduled", "express_ready", "vip_ready"], to: null, perms: ["dispatch.manage", "orders.reassign"], reason: true },
    // Shipday follow-up confirmation
    shipday_done: { types: FULFILLMENT_TYPES, from: null, to: undefined, perms: ["dispatch.manage", "orders.reassign"] },
    // Read tracking from Shopify fulfillments (Bosta etc.)
    refresh_tracking: { types: FULFILLMENT_TYPES, from: null, to: undefined, perms: ["orders.view"] },
  };

  function typedStatus(type, base) {
    const prefix = type === "vip_express" ? "vip" : type;
    return `${prefix}_${base}`;
  }

  async function handleAction(env, auth, perms, body) {
    const shop = auth.employee.shop_domain;
    const orderId = String(body.orderId || "");
    const action = String(body.action || "");
    const spec = ACTIONS[action];
    if (!ORDER_GID.test(orderId)) return json({ success: false, error: "A valid Shopify orderId is required" }, 400);
    if (!spec) return json({ success: false, error: "Unknown action" }, 400);
    if (!spec.perms.some(code => perms.has(code))) return forbidden();

    const workflow = await loadWorkflowRow(env.DB, shop, orderId);
    if (!workflow || workflow.stage === "cancelled") return json({ success: false, error: "This order has no active fulfillment" }, 409);
    if (!spec.types.includes(workflow.fulfillment_type)) return json({ success: false, error: "This action does not apply to the order's fulfillment type" }, 409);
    if (spec.from && !spec.from.includes(workflow.fulfillment_status)) {
      return json({ success: false, error: `This action is not available at status ${workflow.fulfillment_status}` }, 409);
    }
    if (spec.owner && !perms.has("orders.reassign")) {
      const denied = await ownsOrReassign(env, auth, perms, orderId);
      if (denied && !(action === "book" || action === "cancel_booking") ) return denied;
      // Shipping Team (dispatch.manage) may also manage GDL bookings without owning the order.
      if (denied && !perms.has("dispatch.manage")) return denied;
    }
    const reason = cleanText(body.reason, 500);
    if (spec.reason && !reason) return json({ success: false, error: "A reason is required" }, 400);

    const fields = {};
    let message = "Saved";
    let extra = {};
    let nextStatus = spec.to;

    switch (action) {
      case "set_branch": {
        const locationId = String(body.locationId || "");
        if (!LOCATION_GID.test(locationId)) return json({ success: false, error: "Choose a branch" }, 400);
        const branch = await loadBranch(env.DB, shop, locationId);
        if (!isOperational(branch)) return json({ success: false, error: "This location is not enabled as a branch in Settings, or Shopify no longer lists it as active" }, 400);
        // Sales choose for their own orders; branch/warehouse staff and supervisors for any.
        if (!perms.has("orders.reassign") && !perms.has("pickup.manage") && !perms.has("orders.inventory_update")) {
          const denied = await ownsOrReassign(env, auth, perms, orderId);
          if (denied) return denied;
        }
        fields.pickup_location_id = locationId;
        message = "Branch saved. The branch now confirms stock.";
        break;
      }
      case "mark_ready": {
        // Branch staff (pickup.manage) act only at their own branch; warehouse
        // staff (no pickup.manage) and supervisors may confirm for any branch.
        if (!isCentralStaff(perms) && !branchAllowed(auth, perms, workflow.pickup_location_id)) {
          return forbidden("This order belongs to another branch");
        }
        if (!isOperational(await loadBranch(env.DB, shop, workflow.pickup_location_id))) {
          return json({ success: false, error: "This branch is disabled in Settings or no longer active in Shopify. Choose another branch.", code: "branch_disabled" }, 409);
        }
        // 1) Verify availability at the selected Shopify Location (never assumed).
        // If Shopify already assigned the order to this branch, its units are already
        // committed there (and excluded from "available"), so no extra stock is needed.
        let alreadyCommittedHere = false;
        try {
          const fos = await fetchFulfillmentOrders(env, shop, orderId);
          const open = fos.filter(f => ["OPEN", "SCHEDULED", "IN_PROGRESS"].includes(f.status));
          alreadyCommittedHere = open.length > 0 && open.every(f => f.assignedLocation?.location?.id === workflow.pickup_location_id);
        } catch {
          alreadyCommittedHere = false; // fulfillment-order scope not granted yet: check stock normally
        }
        const order = await fetchOrder(env, shop, orderId);
        const shortages = [];
        for (const line of alreadyCommittedHere ? [] : (order?.lineItems?.nodes || [])) {
          const itemId = line.variant?.inventoryItem?.id;
          if (!itemId) continue;
          const data = await shopifyGraphQL(env, shop, `#graphql
            query AlreyadaStock($id: ID!, $loc: ID!) {
              inventoryItem(id: $id) { inventoryLevel(locationId: $loc) { quantities(names: ["available"]) { name quantity } } }
            }
          `, { id: itemId, loc: workflow.pickup_location_id });
          const available = Number(data?.inventoryItem?.inventoryLevel?.quantities?.find(q => q.name === "available")?.quantity ?? 0);
          if (available < Number(line.quantity)) shortages.push({ title: line.title, needed: line.quantity, available });
        }
        extra.stockCheck = alreadyCommittedHere ? "already_committed_at_branch" : "verified_available";
        if (shortages.length) {
          return json({ success: false, error: "Not enough stock at this branch. Transfer stock or choose another branch.", code: "insufficient_stock", shortages }, 409);
        }
        fields.stock_status = "available";
        fields.stock_checked_by_employee_id = auth.employee.id;
        fields.stock_checked_at = nowIso();
        fields.pickup_ready_at = nowIso();
        message = "Stock confirmed and reserved at the branch. The order is ready for pickup.";
        if ((await getSetting(env.DB, shop, "sync.pickup.mode")) === "live") {
          // 2) Commit the inventory at this branch: assign the fulfillment order to it.
          try {
            const fos = await fetchFulfillmentOrders(env, shop, orderId);
            for (const fo of fos.filter(f => ["OPEN", "SCHEDULED"].includes(f.status))) {
              if (fo.assignedLocation?.location?.id === workflow.pickup_location_id) continue;
              const res = await shopifyGraphQL(env, shop, `#graphql
                mutation AlreyadaFoMove($id: ID!, $newLocationId: ID!) {
                  fulfillmentOrderMove(id: $id, newLocationId: $newLocationId) {
                    movedFulfillmentOrder { id } userErrors { field message }
                  }
                }
              `, { id: fo.id, newLocationId: workflow.pickup_location_id });
              const errs = userErrorsOf(res?.fulfillmentOrderMove);
              if (errs.length) throw new Error(errs.join("; "));
            }
            extra.reservation = "committed";
          } catch (error) {
            return json({ success: false, error: `Shopify could not reserve the stock at this branch: ${String(error?.message || error)}`, code: "reservation_failed" }, 409);
          }
          // 3) Ready-for-pickup notice (Shopify sends it for local-pickup orders).
          try {
            const fos = await fetchFulfillmentOrders(env, shop, orderId);
            const pickupFos = fos.filter(f => f.deliveryMethod?.methodType === "PICK_UP" && ["OPEN", "IN_PROGRESS"].includes(f.status));
            if (pickupFos.length) {
              const res = await shopifyGraphQL(env, shop, `#graphql
                mutation AlreyadaReady($input: FulfillmentOrderLineItemsPreparedForPickupInput!) {
                  fulfillmentOrderLineItemsPreparedForPickup(input: $input) { userErrors { field message } }
                }
              `, { input: { lineItemsByFulfillmentOrder: pickupFos.map(f => ({ fulfillmentOrderId: f.id })) } });
              const errs = userErrorsOf(res?.fulfillmentOrderLineItemsPreparedForPickup);
              if (errs.length) throw new Error(errs.join("; "));
              extra.customerNotified = "shopify";
            } else {
              extra.customerNotified = "manual";
              extra.notice = "The order was not placed as a Shopify pickup order, so Shopify cannot send the 'ready for pickup' message. Call the customer.";
            }
          } catch (error) {
            extra.customerNotified = "failed";
            extra.notice = `Shopify could not mark the order ready: ${String(error?.message || error)}. Call the customer.`;
          }
        } else {
          extra.reservation = "preview";
          extra.customerNotified = "preview";
          extra.notice = "Preview mode: stock was verified but not reserved in Shopify, and no message was sent. Call the customer.";
        }
        break;
      }
      case "handover": {
        if (!branchAllowed(auth, perms, workflow.pickup_location_id)) return forbidden("This order belongs to another branch");
        const order = await fetchOrder(env, shop, orderId);
        const scanned = String(body.scannedName || "").trim().replace(/^#/, "");
        if (!scanned || scanned !== String(order?.name || "").replace(/^#/, "")) {
          return json({ success: false, error: "The scanned order number does not match this order" }, 400);
        }
        const paid = PAID_STATUSES.has(order?.displayFinancialStatus);
        if (!paid) {
          const overrideReason = cleanText(body.overrideReason, 500);
          if (!overrideReason) {
            return json({ success: false, error: "Payment is not confirmed in Shopify. Collect payment first, or a supervisor must override with a reason.", code: "unpaid" }, 409);
          }
          if (!perms.has("orders.reassign")) return forbidden("Only a supervisor can override an unpaid pickup");
          fields.payment_override_by_employee_id = auth.employee.id;
          fields.payment_override_reason = overrideReason;
          extra.paymentOverride = true;
        }
        fields.collected_by_employee_id = auth.employee.id;
        fields.collected_at = nowIso();
        fields.stage = "completed";
        message = "Collection recorded";
        break;
      }
      case "confirm_address":
        message = "Address confirmed. Ready for packing and Bosta.";
        break;
      case "mark_shipped":
      case "refresh_tracking": {
        const order = await fetchOrder(env, shop, orderId);
        const tracking = trackingFromOrder(order);
        fields.tracking_checked_at = nowIso();
        if (tracking) {
          fields.tracking_company = tracking.company;
          fields.tracking_number = tracking.number;
          fields.tracking_url = tracking.url;
          const display = String(tracking.fulfillment?.displayStatus || "");
          if (workflow.fulfillment_type === "bosta" && workflow.fulfillment_status === "bosta_ready_to_ship") nextStatus = "bosta_shipped";
          if (display === "DELIVERED" && !FINAL_STATUSES.has(workflow.fulfillment_status)) {
            nextStatus = workflow.fulfillment_type === "bosta" ? "bosta_delivered" : typedStatus(workflow.fulfillment_type, "delivered");
            fields.stage = "completed";
          }
        } else if (action === "mark_shipped") {
          return json({ success: false, error: "No tracking found on the Shopify order yet. The Bosta integration adds it when the shipment is created." }, 409);
        }
        message = tracking ? "Tracking updated from Shopify" : "No tracking on the Shopify order yet";
        extra.tracking = tracking ? { company: tracking.company, number: tracking.number, url: tracking.url } : null;
        break;
      }
      case "mark_returned":
        message = "Marked as returned";
        break;
      case "book":
        return await handleBook(env, auth, workflow, body);
      case "cancel_booking": {
        const booking = await loadBooking(env.DB, shop, orderId);
        await cancelActiveBooking(env, auth, booking, reason);
        nextStatus = TYPE_START[workflow.fulfillment_type];
        fields.stage = "awaiting_shipping_method";
        message = "Booking cancelled and capacity released";
        break;
      }
      case "assign_shipday": {
        if (workflow.shipday_action === "add" && !workflow.shipday_action_done_at) {
          return json({ success: false, error: "This order may be missing in Shipday. Add it in Shipday and confirm that first.", code: "shipday_pending" }, 409);
        }
        message = "Assigned to a driver in Shipday";
        break;
      }
      case "set_window": {
        const date = String(body.date || "");
        const window = cleanText(body.window, 40);
        const today = cairoDate();
        if (!validIsoDate(date) || date < today || date > addDays(today, 60)) return json({ success: false, error: "Choose a delivery date from today up to 60 days ahead" }, 400);
        if (!window || !/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(window)) return json({ success: false, error: "Choose a delivery window like 14:00-17:00" }, 400);
        fields.scheduled_date = date;
        fields.scheduled_window = window;
        nextStatus = typedStatus(workflow.fulfillment_type, "scheduled");
        message = "Delivery window saved";
        break;
      }
      case "mark_packed":
        nextStatus = typedStatus(workflow.fulfillment_type, "packed");
        message = "Marked as packed";
        break;
      case "mark_ready_for_driver":
        nextStatus = typedStatus(workflow.fulfillment_type, "ready");
        message = workflow.shipday_action === "add" && !workflow.shipday_action_done_at
          ? "Ready for driver. This order may be missing in Shipday: add it there and confirm."
          : "Ready for driver. Assign the driver in Shipday.";
        break;
      case "mark_delivered": {
        if (CALENDAR_TYPES.has(workflow.fulfillment_type)) {
          // Local GDL / Express: Shopify is fulfilled first; the app shows Delivered
          // only after Shopify confirms. POS never reaches this path (handover).
          const live = (await getSetting(env.DB, shop, "sync.delivery.mode")) === "live";
          const job = await upsertJob(env.DB, shop, orderId, "shopify_fulfillment", { kind: "delivery", type: workflow.fulfillment_type }, live ? "live" : "preview");
          if (live) {
            try {
              extra.fulfillment = await fulfillDelivery(env, shop, orderId, job);
            } catch (error) {
              await logActivity(env.DB, {
                shop, actorId: auth.employee.id, action: "fulfillment.delivery_sync_failed",
                entityType: "shopify_order", entityId: orderId,
                before: { status: workflow.fulfillment_status },
                metadata: { code: error?.code || null, error: String(error?.message || error).slice(0, 500) },
              });
              return json({
                success: false,
                error: `Shopify fulfillment was not completed, so the order is not marked Delivered. ${String(error?.message || error)}`,
                code: error?.code || "shopify_error", retryable: error?.retryable !== false,
              }, error?.retryable === false ? 409 : 502);
            }
            fields.shopify_fulfillment_id = extra.fulfillment.fulfillmentId;
            message = extra.fulfillment.alreadyFulfilled
              ? "Delivered. Shopify already showed the order as fulfilled, so no new fulfillment was created."
              : "Delivered and fulfilled in Shopify";
          } else {
            // Preview: read-only plan. Refuse only when Shopify could never fulfill it.
            let plan = null;
            try {
              plan = await planDeliveryFulfillment(env, shop, orderId);
            } catch (error) {
              if (error?.retryable === false) return json({ success: false, error: String(error.message), code: error.code }, 409);
            }
            await finishJob(env.DB, job, { status: "preview", preview_json: JSON.stringify({ action: "fulfillmentCreate", notifyCustomer: false, lineItemsByFulfillmentOrder: plan?.lineItemsByFulfillmentOrder || null, alreadyFulfilled: plan?.alreadyFulfilled ?? null }), last_error: null });
            extra.fulfillment = { mode: "preview" };
            extra.notice = "Preview mode: the delivery is recorded in the app only. The Shopify order was NOT fulfilled.";
            message = "Marked as delivered (app only, preview)";
          }
        } else {
          message = "Marked as delivered";
        }
        nextStatus = workflow.fulfillment_type === "bosta" ? "bosta_delivered" : typedStatus(workflow.fulfillment_type, "delivered");
        fields.stage = "completed";
        break;
      }
      case "mark_failed":
        nextStatus = typedStatus(workflow.fulfillment_type, "failed");
        message = "Marked as failed delivery";
        break;
      case "shipday_done":
        if (!workflow.shipday_action) return json({ success: false, error: "No Shipday action is pending" }, 409);
        fields.shipday_action_done_by_employee_id = auth.employee.id;
        fields.shipday_action_done_at = nowIso();
        message = "Shipday action confirmed";
        break;
      default:
        return json({ success: false, error: "Unknown action" }, 400);
    }

    if (nextStatus) fields.fulfillment_status = nextStatus;
    fields.fulfillment_updated_by_employee_id = auth.employee.id;
    fields.fulfillment_updated_at = nowIso();
    const ok = await updateWorkflow(env.DB, workflow, fields);
    if (!ok) return conflict();

    await logActivity(env.DB, {
      shop, actorId: auth.employee.id, action: `fulfillment.${action}`,
      entityType: "shopify_order", entityId: orderId,
      before: { status: workflow.fulfillment_status },
      after: { status: nextStatus || workflow.fulfillment_status, ...pick(fields, ["pickup_location_id", "scheduled_date", "scheduled_window", "tracking_number", "payment_override_reason"]) },
      metadata: { reason, ...extra },
    });

    // Pickup completion in Shopify (preview or live), retry-safe.
    if (action === "handover") {
      const mode = (await getSetting(env.DB, shop, "sync.pickup.mode")) === "live" ? "live" : "preview";
      // Collection notice only when enabled AND only for Shopify local-pickup
      // fulfillment orders (checked again when the job runs); never a shipping email.
      const notifyOnCollect = (await getSetting(env.DB, shop, "pickup.notify_on_collect")) === true;
      const job = await upsertJob(env.DB, shop, orderId, "shopify_fulfillment", { locationId: workflow.pickup_location_id, notifyOnCollect }, mode);
      extra.fulfillment = await processJob(env, job);
    }

    const tagAffecting = ["set_branch", "cancel_booking", "set_window", "handover", "mark_delivered"].includes(action);
    const sync = tagAffecting ? await syncTags(env, shop, orderId) : null;
    await refreshOpsStage(env, shop, orderId, auth.employee.id, `fulfillment.${action}`);
    return json({ success: true, message, workflow: await loadSalesWorkflow(env.DB, shop, orderId), result: extra, sync });
  }

  function pick(obj, keys) {
    const out = {};
    for (const key of keys) if (obj[key] !== undefined) out[key] = obj[key];
    return out;
  }

  // ---------------------------------------------------------------------------
  // GDL: availability, booking, calendar
  // ---------------------------------------------------------------------------

  async function slotCounts(db, routeIds, fromDate, toDate) {
    if (!routeIds.length) return new Map();
    const placeholders = routeIds.map(() => "?").join(",");
    const rows = await db.prepare(`
      SELECT route_id, route_slot_id, delivery_date, COUNT(*) AS booked
      FROM delivery_bookings
      WHERE route_id IN (${placeholders}) AND delivery_date BETWEEN ? AND ? AND status <> 'cancelled'
      GROUP BY route_id, route_slot_id, delivery_date
    `).bind(...routeIds, fromDate, toDate).all();
    return new Map((rows.results || []).map(r => [`${r.route_id}|${r.route_slot_id}|${r.delivery_date}`, Number(r.booked)]));
  }

  async function routeSchedules(db, shop, routeIds) {
    if (!routeIds.length) return [];
    const placeholders = routeIds.map(() => "?").join(",");
    const rows = await db.prepare(`
      SELECT r.id AS route_id, r.code, r.name_ar, r.name_en, r.default_capacity,
             d.weekday, s.id AS slot_id, s.start_time, s.end_time, s.capacity_override
      FROM delivery_routes r
      JOIN delivery_route_days d ON d.route_id = r.id AND d.enabled = 1
      JOIN delivery_route_slots s ON s.route_day_id = d.id AND s.active = 1
      WHERE r.shop_domain = ? AND r.active = 1 AND r.id IN (${placeholders})
      ORDER BY r.code, d.weekday, s.start_time
    `).bind(shop, ...routeIds).all();
    const routes = new Map();
    for (const row of rows.results || []) {
      if (!routes.has(row.route_id)) {
        routes.set(row.route_id, { id: row.route_id, code: row.code, name_ar: row.name_ar, name_en: row.name_en, default_capacity: row.default_capacity, slots: [] });
      }
      routes.get(row.route_id).slots.push({
        id: row.slot_id, weekday: Number(row.weekday), start_time: row.start_time, end_time: row.end_time,
        capacity: Number(row.capacity_override ?? row.default_capacity),
      });
    }
    return Array.from(routes.values());
  }

  // One shared calculation for every calendar view: configured active slots for
  // the date's weekday, capacity (override or route default) minus non-cancelled
  // bookings (the same rule the database triggers enforce).
  function expandDates(routes, counts, fromDate, days) {
    const today = cairoDate();
    const now = cairoTime();
    return routes.map(route => {
      const dates = [];
      for (let i = 0; i < days; i++) {
        const date = addDays(fromDate, i);
        const weekday = weekdayOf(date);
        const slots = route.slots.filter(s => s.weekday === weekday).map(s => {
          const booked = counts.get(`${route.id}|${s.id}|${date}`) || 0;
          const remaining = Math.max(0, s.capacity - booked);
          const started = date < today || (date === today && s.start_time <= now);
          const status = started ? "started" : remaining <= 0 ? "full" : "available";
          return { slotId: s.id, start: s.start_time, end: s.end_time, capacity: s.capacity, booked, remaining, status };
        });
        if (slots.length) dates.push({ date, weekday, slots });
      }
      return { id: route.id, code: route.code, name_ar: route.name_ar, name_en: route.name_en, dates };
    });
  }

  async function matchAreas(db, order) {
    const address = order?.shippingAddress || {};
    const governorate = await findGovernorate(db, address.provinceCode) || await findGovernorate(db, address.province);
    if (!governorate) return { governorate: null, areas: [], matched: [] };
    const areasResult = await db.prepare(`
      SELECT a.id, a.name_ar, a.name_en, a.area_type, a.parent_area_id
      FROM delivery_areas a WHERE a.governorate_id = ? AND a.active = 1 ORDER BY a.name_ar
    `).bind(governorate.id).all();
    const areas = areasResult.results || [];
    const haystack = [address.city, address.address1, address.address2].filter(Boolean).join(" ").toLowerCase();
    const matched = areas.filter(a =>
      (a.name_ar && haystack.includes(String(a.name_ar).toLowerCase())) ||
      (a.name_en && haystack.includes(String(a.name_en).toLowerCase()))
    );
    return { governorate, areas, matched };
  }

  async function routesForArea(db, shop, areaId) {
    const rows = await db.prepare(`
      SELECT r.id FROM delivery_route_areas ra
      JOIN delivery_routes r ON r.id = ra.route_id
      WHERE ra.area_id = ? AND ra.active = 1 AND r.active = 1 AND r.shop_domain = ?
    `).bind(areaId, shop).all();
    return (rows.results || []).map(r => Number(r.id));
  }

  async function handleAvailability(env, auth, perms, url) {
    if (!perms.has("delivery.schedule.view") && !perms.has("delivery.booking.manage")) return forbidden();
    const shop = auth.employee.shop_domain;
    const orderId = String(url.searchParams.get("orderId") || "");
    const days = Math.min(Math.max(Number(url.searchParams.get("days") || 21), 1), 60);
    let areaId = Number(url.searchParams.get("areaId") || 0) || null;
    let match = { governorate: null, areas: [], matched: [] };
    if (ORDER_GID.test(orderId)) {
      // Sales only get the calendar after the warehouse confirmed stock.
      const workflow = await loadWorkflowRow(env.DB, shop, orderId);
      if (workflow?.stock_status !== "available") {
        return json({ success: false, error: "The warehouse must confirm stock before the delivery calendar opens", code: "stock_not_confirmed" }, 409);
      }
      const order = await fetchOrder(env, shop, orderId);
      match = await matchAreas(env.DB, order);
      if (!areaId && match.matched.length === 1) areaId = Number(match.matched[0].id);
    }
    if (!areaId) {
      return json({ success: true, needsArea: true, governorate: match.governorate, areas: match.areas, matched: match.matched, routes: [] });
    }
    const area = await env.DB.prepare(`SELECT a.*, g.name_ar AS governorate_name_ar FROM delivery_areas a JOIN governorates g ON g.id = a.governorate_id WHERE a.id = ? AND a.active = 1`).bind(areaId).first();
    if (!area) return json({ success: false, error: "Area not found" }, 404);
    const routeIds = await routesForArea(env.DB, shop, areaId);
    const from = cairoDate();
    const routes = await routeSchedules(env.DB, shop, routeIds);
    const counts = await slotCounts(env.DB, routeIds, from, addDays(from, days));
    return json({ success: true, needsArea: false, from, days, governorate: match.governorate, areas: match.areas, matched: match.matched, area, routes: expandDates(routes, counts, from, days) });
  }

  async function handleBook(env, auth, workflow, body) {
    const shop = auth.employee.shop_domain;
    const orderId = workflow.shopify_order_id;
    const areaId = Number(body.areaId);
    const slotId = Number(body.slotId);
    const date = String(body.date || "");
    const today = cairoDate();
    if (workflow.stock_status !== "available") {
      return json({ success: false, error: "The warehouse must confirm stock before a delivery date can be booked", code: "stock_not_confirmed" }, 409);
    }
    if (!isConfirmed(workflow)) {
      return json({ success: false, error: "Confirm the order with the customer before booking a delivery date", code: "not_confirmed" }, 409);
    }
    if (Number(workflow.cancel_risk) === 1) {
      return json({ success: false, error: "A cancellation risk is waiting for a supervisor decision", code: "cancel_risk" }, 409);
    }
    if (!Number.isInteger(areaId) || !Number.isInteger(slotId)) return json({ success: false, error: "Choose an area and a time slot" }, 400);
    if (!validIsoDate(date) || date < today || date > addDays(today, 60)) return json({ success: false, error: "Choose a date from today up to 60 days ahead" }, 400);

    const slot = await env.DB.prepare(`
      SELECT s.id, s.route_id, s.start_time, d.weekday, r.code FROM delivery_route_slots s
      JOIN delivery_route_days d ON d.id = s.route_day_id
      JOIN delivery_routes r ON r.id = s.route_id
      WHERE s.id = ? AND r.shop_domain = ?
    `).bind(slotId, shop).first();
    if (!slot) return json({ success: false, error: "Time slot not found" }, 404);
    if (Number(slot.weekday) !== weekdayOf(date)) return json({ success: false, error: "This slot does not run on the chosen date" }, 400);
    if (date === today && String(slot.start_time || "") <= cairoTime()) {
      return json({ success: false, error: "This slot has already started today. Choose a later slot." }, 400);
    }
    const bookingType = workflow.fulfillment_type; // gdl | express (shared capacity, distinguishable rows)

    const order = await fetchOrder(env, shop, orderId);
    const address = order?.shippingAddress || {};
    const snapshot = JSON.stringify({
      address1: address.address1 || null, address2: address.address2 || null,
      city: address.city || null, province: address.province || null,
    });
    const existing = await loadBooking(env.DB, shop, orderId);
    const isReschedule = existing && existing.status !== "cancelled";
    try {
      if (existing) {
        await env.DB.prepare(`
          UPDATE delivery_bookings
          SET route_id = ?, route_slot_id = ?, area_id = ?, delivery_date = ?, status = 'scheduled',
              customer_name = ?, customer_phone = ?, address_snapshot = ?, booking_type = ?,
              confirmed_by_employee_id = ?, confirmed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).bind(slot.route_id, slotId, areaId, date, address.name || null, address.phone || order?.phone || null, snapshot, bookingType, auth.employee.id, existing.id).run();
      } else {
        await env.DB.prepare(`
          INSERT INTO delivery_bookings
            (shop_domain, shopify_order_id, route_id, route_slot_id, area_id, delivery_date,
             customer_name, customer_phone, address_snapshot, status, booking_type,
             confirmed_by_employee_id, confirmed_at, created_by_employee_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, CURRENT_TIMESTAMP, ?)
        `).bind(shop, orderId, slot.route_id, slotId, areaId, date, address.name || null, address.phone || order?.phone || null, snapshot, bookingType, auth.employee.id, auth.employee.id).run();
      }
    } catch (error) {
      const message = String(error?.message || error);
      if (message.includes("DELIVERY_ROUTE_CAPACITY_REACHED")) return json({ success: false, error: "This slot is full. Choose another date or slot." }, 409);
      if (message.includes("DELIVERY_ROUTE_OR_AREA_NOT_AVAILABLE")) return json({ success: false, error: "This route, slot or area is not available" }, 409);
      throw error;
    }
    const booking = await loadBooking(env.DB, shop, orderId);
    await env.DB.prepare(`
      INSERT INTO delivery_booking_events (booking_id, actor_employee_id, event_type, before_json, after_json)
      VALUES (?, ?, ?, ?, ?)
    `).bind(booking.id, auth.employee.id, isReschedule ? "rescheduled" : "booked",
      existing ? JSON.stringify({ date: existing.delivery_date, slot: existing.route_slot_id, status: existing.status }) : null,
      JSON.stringify({ date, slot: slotId, route: slot.code })).run();

    // Booking the customer's chosen slot is the customer's confirmation: record it
    // as a confirmed contact (Phase 2 history) unless already confirmed.
    const confirmsContact = workflow.contact_status !== "customer_confirmed";
    const fields = {
      fulfillment_status: bookingType === "express" ? "express_scheduled" : "gdl_booked",
      fulfillment_updated_by_employee_id: auth.employee.id,
      fulfillment_updated_at: nowIso(),
      stage: "in_fulfillment",
    };
    if (confirmsContact) {
      Object.assign(fields, {
        contact_status: "customer_confirmed",
        contact_notes: cleanText(body.notes, 2000),
        contact_attempts: Number(workflow.contact_attempts || 0) + 1,
        last_contacted_by_employee_id: auth.employee.id,
        last_contacted_at: nowIso(),
        callback_at: null,
      });
    }
    const ok = await updateWorkflow(env.DB, workflow, fields);
    if (!ok) return conflict();
    if (confirmsContact) {
      await env.DB.prepare(`
        INSERT INTO sales_contact_logs (shop_domain, shopify_order_id, employee_id, outcome, notes, stage_before, stage_after)
        VALUES (?, ?, ?, 'customer_confirmed', ?, ?, 'in_fulfillment')
      `).bind(shop, orderId, auth.employee.id, cleanText(body.notes, 2000), workflow.stage).run();
    }
    await logActivity(env.DB, {
      shop, actorId: auth.employee.id, action: isReschedule ? "fulfillment.reschedule" : "fulfillment.book",
      entityType: "shopify_order", entityId: orderId,
      before: existing ? { date: existing.delivery_date, route: existing.route_code } : null,
      after: { date, route: slot.code, slot: slotId, area: areaId, type: bookingType },
    });
    const sync = await syncTags(env, shop, orderId);
    await refreshOpsStage(env, shop, orderId, auth.employee.id, isReschedule ? "fulfillment.reschedule" : "fulfillment.book");
    return json({ success: true, message: isReschedule ? "Delivery rescheduled" : "Delivery booked", workflow: await loadSalesWorkflow(env.DB, shop, orderId), booking, sync });
  }

  async function handleCalendar(env, auth, perms, url) {
    if (!perms.has("delivery.schedule.view") && !perms.has("delivery.booking.manage")) return forbidden();
    const shop = auth.employee.shop_domain;
    const from = validIsoDate(url.searchParams.get("from")) ? url.searchParams.get("from") : cairoDate();
    const days = Math.min(Math.max(Number(url.searchParams.get("days") || 7), 1), 31);
    const routeRows = await env.DB.prepare(`SELECT id FROM delivery_routes WHERE shop_domain = ? AND active = 1`).bind(shop).all();
    const routeIds = (routeRows.results || []).map(r => Number(r.id));
    const routes = await routeSchedules(env.DB, shop, routeIds);
    const counts = await slotCounts(env.DB, routeIds, from, addDays(from, days - 1));
    return json({ success: true, from, days, routes: expandDates(routes, counts, from, days) });
  }

  async function handleBookings(env, auth, perms, url) {
    if (!perms.has("delivery.schedule.view") && !perms.has("delivery.booking.manage")) return forbidden();
    const shop = auth.employee.shop_domain;
    const params = [shop];
    let where = "b.shop_domain = ?";
    const date = url.searchParams.get("date");
    const routeId = Number(url.searchParams.get("routeId") || 0);
    const status = url.searchParams.get("status");
    if (validIsoDate(date)) { where += " AND b.delivery_date = ?"; params.push(date); }
    else { where += " AND b.delivery_date >= ?"; params.push(cairoDate()); }
    if (routeId) { where += " AND b.route_id = ?"; params.push(routeId); }
    if (status) { where += " AND b.status = ?"; params.push(status); }
    else where += " AND b.status <> 'cancelled'";
    const rows = await env.DB.prepare(`
      SELECT b.id, b.shopify_order_id, b.delivery_date, b.status, b.booking_type, b.customer_name, b.address_snapshot,
             r.code AS route_code, s.start_time, s.end_time, a.name_ar AS area_name_ar,
             w.order_name, w.fulfillment_status
      FROM delivery_bookings b
      JOIN delivery_routes r ON r.id = b.route_id
      JOIN delivery_route_slots s ON s.id = b.route_slot_id
      JOIN delivery_areas a ON a.id = b.area_id
      LEFT JOIN sales_order_workflows w ON w.shop_domain = b.shop_domain AND w.shopify_order_id = b.shopify_order_id
      WHERE ${where}
      ORDER BY b.delivery_date, s.start_time, r.code
      LIMIT 300
    `).bind(...params).all();
    return json({ success: true, bookings: rows.results || [] });
  }

  // ---------------------------------------------------------------------------
  // Pickup helpers: stock at branch, scan lookup, branch list
  // ---------------------------------------------------------------------------

  async function handleBranchStock(env, auth, perms, url) {
    if (!perms.has("orders.view")) return forbidden();
    const shop = auth.employee.shop_domain;
    const orderId = String(url.searchParams.get("orderId") || "");
    const locationId = String(url.searchParams.get("locationId") || "");
    if (!ORDER_GID.test(orderId) || !LOCATION_GID.test(locationId)) return json({ success: false, error: "orderId and locationId are required" }, 400);
    if (!isOperational(await loadBranch(env.DB, shop, locationId))) return json({ success: false, error: "This location is not an enabled branch", code: "branch_disabled" }, 409);
    const order = await fetchOrder(env, shop, orderId);
    const items = [];
    for (const line of order?.lineItems?.nodes || []) {
      const inventoryItemId = line.variant?.inventoryItem?.id;
      let available = null;
      if (inventoryItemId) {
        const data = await shopifyGraphQL(env, shop, `#graphql
          query AlreyadaStock($id: ID!, $loc: ID!) {
            inventoryItem(id: $id) { inventoryLevel(locationId: $loc) { quantities(names: ["available"]) { name quantity } } }
          }
        `, { id: inventoryItemId, loc: locationId });
        const q = data?.inventoryItem?.inventoryLevel?.quantities?.find(x => x.name === "available");
        available = q ? Number(q.quantity) : 0;
      }
      items.push({ title: line.title, sku: line.sku, quantity: line.quantity, available, enough: available == null ? null : available >= Number(line.quantity) });
    }
    return json({ success: true, locationId, items, allAvailable: items.every(i => i.enough !== false) });
  }

  async function handleLookup(env, auth, perms, url) {
    if (!perms.has("orders.view")) return forbidden();
    const shop = auth.employee.shop_domain;
    const raw = String(url.searchParams.get("name") || "").trim().replace(/^#/, "");
    if (!/^[A-Za-z0-9-]{1,30}$/.test(raw)) return json({ success: false, error: "Scan or type a valid order number" }, 400);
    const data = await shopifyGraphQL(env, shop, `#graphql
      query AlreyadaLookup($q: String!) { orders(first: 1, query: $q) { nodes { id name } } }
    `, { q: `name:${raw}` });
    const node = data?.orders?.nodes?.[0];
    if (!node) return json({ success: false, error: "No order with this number" }, 404);
    return json({ success: true, orderId: node.id, name: node.name });
  }

  async function handleBranches(env, auth, perms) {
    if (!perms.has("orders.view")) return forbidden();
    const rows = await env.DB.prepare(`SELECT location_id, location_name, slug, pickup_enabled, shopify_status, last_synced_at FROM branch_settings WHERE shop_domain = ? ORDER BY location_name`)
      .bind(auth.employee.shop_domain).all();
    return json({ success: true, branches: (rows.results || []).map(b => ({ ...b, operational: isOperational(b) })) });
  }

  // ---------------------------------------------------------------------------
  // Order note
  // ---------------------------------------------------------------------------

  async function handleNoteGet(env, auth, perms, url) {
    if (!perms.has("orders.view")) return forbidden();
    const orderId = String(url.searchParams.get("orderId") || "");
    if (!ORDER_GID.test(orderId)) return json({ success: false, error: "A valid Shopify orderId is required" }, 400);
    const data = await shopifyGraphQL(env, auth.employee.shop_domain, `#graphql
      query AlreyadaNote($id: ID!) { order(id: $id) { id note updatedAt } }
    `, { id: orderId });
    const revisions = await env.DB.prepare(`
      SELECT r.id, r.status, r.new_note, r.created_at, COALESCE(NULLIF(TRIM(e.display_name), ''), e.email, 'Employee #' || e.id) AS employee_name
      FROM order_note_revisions r LEFT JOIN employees e ON e.id = r.employee_id
      WHERE r.shop_domain = ? AND r.shopify_order_id = ? ORDER BY r.created_at DESC, r.id DESC LIMIT 20
    `).bind(auth.employee.shop_domain, orderId).all();
    return json({ success: true, note: data?.order?.note || "", revisions: revisions.results || [] });
  }

  async function canEditNote(env, auth, perms, orderId) {
    if (perms.has("orders.reassign") || perms.has("dispatch.manage")) return null;
    if (perms.has("pickup.manage")) {
      const w = await loadWorkflowRow(env.DB, auth.employee.shop_domain, orderId);
      if (w?.pickup_location_id && branchAllowed(auth, perms, w.pickup_location_id)) return null;
    }
    if (perms.has("orders.sales_update")) return await ownsOrReassign(env, auth, perms, orderId);
    return forbidden();
  }

  async function handleNoteSave(env, auth, perms, body) {
    const shop = auth.employee.shop_domain;
    const orderId = String(body.orderId || "");
    if (!ORDER_GID.test(orderId)) return json({ success: false, error: "A valid Shopify orderId is required" }, 400);
    const denied = await canEditNote(env, auth, perms, orderId);
    if (denied) return denied;
    const base = typeof body.baseNote === "string" ? body.baseNote : null;
    const note = typeof body.note === "string" ? body.note.slice(0, 5000) : null;
    if (base === null || note === null) return json({ success: false, error: "baseNote and note are required" }, 400);
    if (!note.trim() && base.trim() && body.confirmClear !== true) {
      return json({ success: false, error: "Confirm that you want to clear the note", code: "confirm_clear" }, 400);
    }
    if (note === base) return json({ success: false, error: "The note has not changed" }, 400);

    const mode = (await getSetting(env.DB, shop, "sync.note.mode")) === "live" ? "live" : "preview";
    const inserted = await env.DB.prepare(`
      INSERT INTO order_note_revisions (shop_domain, shopify_order_id, employee_id, base_note, new_note, status)
      VALUES (?, ?, ?, ?, ?, 'pending')
    `).bind(shop, orderId, auth.employee.id, base, note).run();
    const revisionId = Number(inserted.meta?.last_row_id);
    const job = await upsertJob(env.DB, shop, orderId, "shopify_note", { base, note, revisionId }, mode);
    const result = await processJob(env, job);
    await logActivity(env.DB, {
      shop, actorId: auth.employee.id, action: "order.note_edit", entityType: "shopify_order", entityId: orderId,
      after: { revisionId, mode, result: result?.status || result?.mode || (result?.error ? "failed" : null) },
    });
    if (result?.status === "conflict") {
      return json({ success: false, error: "The note was changed in Shopify after you opened it. Review both versions.", code: "conflict", current: result.current }, 409);
    }
    return json({ success: true, message: mode === "live" ? "Note saved to Shopify" : "Note saved (preview: not yet written to Shopify)", result, mode });
  }

  // ---------------------------------------------------------------------------
  // My Work (role-aware queues from D1)
  // ---------------------------------------------------------------------------

  async function queue(db, sql, params) {
    return (await db.prepare(sql).bind(...params).all()).results || [];
  }

  async function handleMyWork(env, auth, perms) {
    if (!perms.has("orders.view")) return forbidden();
    const shop = auth.employee.shop_domain;
    const me = auth.employee.id;
    const now = nowIso();
    const base = `
      SELECT w.shopify_order_id, w.order_name, w.stage, w.contact_status, w.callback_at, w.fulfillment_type,
             w.fulfillment_status, w.stock_status, w.pickup_location_id, w.shipday_action,
             w.shipday_action_done_at, w.updated_at, oa.assigned_employee_id,
             w.confirmation_status, w.contact_attempts, w.order_created_at, w.created_at, w.order_value_segment, w.order_source,
             w.next_contact_at, w.cancel_risk, w.cancel_risk_reason, w.ops_stage,
             (SELECT MIN(l.created_at) FROM sales_contact_logs l WHERE l.shop_domain = w.shop_domain AND l.shopify_order_id = w.shopify_order_id AND l.purpose = 'confirmation') AS first_confirmation_at,
             COALESCE(NULLIF(TRIM(e.display_name), ''), e.email, 'Employee #' || e.id) AS owner_name,
             b.delivery_date, s.start_time AS slot_start, s.end_time AS slot_end, r.code AS route_code,
             bs.location_name AS branch_name
      FROM sales_order_workflows w
      LEFT JOIN order_assignments oa ON oa.shop_domain = w.shop_domain AND oa.shopify_order_id = w.shopify_order_id
      LEFT JOIN employees e ON e.id = oa.assigned_employee_id
      LEFT JOIN delivery_bookings b ON b.shop_domain = w.shop_domain AND b.shopify_order_id = w.shopify_order_id AND b.status <> 'cancelled'
      LEFT JOIN delivery_route_slots s ON s.id = b.route_slot_id
      LEFT JOIN delivery_routes r ON r.id = b.route_id
      LEFT JOIN branch_settings bs ON bs.shop_domain = w.shop_domain AND bs.location_id = w.pickup_location_id
      WHERE w.shop_domain = ?`;
    const sections = [];
    const today = cairoDate();
    const isSupervisor = perms.has("orders.reassign");

    // Order Confirmation Desk (SOP §6 stage 2): my orders and unclaimed ones,
    // oldest first; data-missing orders separately.
    const openConf = `AND w.stage NOT IN ('cancelled','completed') AND w.shopify_cancelled_at IS NULL AND w.cancel_risk = 0`;
    if (perms.has("orders.confirm")) {
      sections.push({ key: "confirm_queue", items: await withSla(env, shop, await queue(env.DB, `${base} AND (oa.assigned_employee_id = ? OR oa.assigned_employee_id IS NULL) AND ${CONF_SQL} = 'pending' ${openConf} ORDER BY COALESCE(w.next_contact_at, w.order_created_at, w.created_at)`, [shop, me])) });
      sections.push({ key: "confirm_data_missing", items: await withSla(env, shop, await queue(env.DB, `${base} AND (oa.assigned_employee_id = ? OR oa.assigned_employee_id IS NULL) AND ${CONF_SQL} = 'data_missing' ${openConf} ORDER BY w.updated_at`, [shop, me])) });
    }
    if (isSupervisor) {
      sections.push({ key: "cancel_risk", items: await withSla(env, shop, await queue(env.DB, `${base} AND w.cancel_risk = 1 AND w.stage <> 'cancelled' ORDER BY w.cancel_risk_at`, [shop])) });
      sections.push({ key: "confirm_not_reached", items: await withSla(env, shop, await queue(env.DB, `${base} AND ${CONF_SQL} = 'not_reached' ${openConf} ORDER BY w.updated_at`, [shop])) });
      const pendingAll = await withSla(env, shop, await queue(env.DB, `${base} AND ${CONF_SQL} IN ('pending','data_missing') ${openConf} ORDER BY COALESCE(w.order_created_at, w.created_at)`, [shop]));
      sections.push({ key: "confirm_escalated", items: pendingAll.filter(i => i.sla?.escalated) });
    }
    // Warehouse: new Shopify orders (GDL/Express) waiting for stock confirmation.
    // These may not have a workflow row yet, so they come from Shopify.
    if (perms.has("orders.inventory_update") || isSupervisor) {
      sections.push({ key: "warehouse_stock", items: await awaitingWarehouse(env, shop) });
    }
    if (perms.has("orders.sales_update") && perms.has("orders.claim")) {
      sections.push({ key: "sales_date", items: await queue(env.DB, `${base} AND oa.assigned_employee_id = ? AND w.stock_status = 'available' AND w.fulfillment_status IN ('gdl_booking_pending','express_pending') AND w.stage NOT IN ('awaiting_callback','cancelled','completed') ORDER BY w.updated_at`, [shop, me]) });
      sections.push({ key: "sales_callbacks", items: await queue(env.DB, `${base} AND oa.assigned_employee_id = ? AND w.stage = 'awaiting_callback' ORDER BY w.callback_at IS NULL, w.callback_at`, [shop, me]) });
      sections.push({ key: "sales_unclaimed", items: await queue(env.DB, `${base} AND oa.assigned_employee_id IS NULL AND w.stock_status = 'available' AND w.fulfillment_status IN ('gdl_booking_pending','express_pending') AND w.stage NOT IN ('cancelled','completed') ORDER BY w.updated_at`, [shop]) });
      sections.push({ key: "sales_branch", items: await queue(env.DB, `${base} AND (oa.assigned_employee_id = ? OR oa.assigned_employee_id IS NULL) AND w.fulfillment_status = 'pickup_branch_pending' AND w.stage <> 'cancelled' ORDER BY w.updated_at`, [shop, me]) });
    }
    if (perms.has("pickup.manage") || perms.has("orders.inventory_update")) {
      const scoped = !isCentralStaff(perms);
      const where = scoped ? " AND w.pickup_location_id = ?" : "";
      const params = scoped ? [shop, auth.employee.branch_location_id || ""] : [shop];
      sections.push({ key: "branch_confirm", items: await queue(env.DB, `${base} AND w.fulfillment_status = 'pickup_preparing'${where} ORDER BY w.updated_at`, params) });
      if (perms.has("pickup.manage")) {
        sections.push({ key: "branch_ready", items: await queue(env.DB, `${base} AND w.fulfillment_status = 'pickup_ready'${where} ORDER BY w.updated_at`, params) });
      }
    }
    if (perms.has("dispatch.manage")) {
      sections.push({ key: "shipping_express_review", items: await queue(env.DB, `${base} AND w.fulfillment_status = 'express_scheduled' ORDER BY b.delivery_date, s.start_time`, [shop]) });
      sections.push({ key: "shipping_shipday", items: await queue(env.DB, `${base} AND w.shipday_action IS NOT NULL AND w.shipday_action_done_at IS NULL AND w.stage NOT IN ('cancelled','completed') ORDER BY w.updated_at`, [shop]) });
      sections.push({ key: "shipping_out", items: await queue(env.DB, `${base} AND w.fulfillment_status IN ('gdl_booked','express_ready') AND b.delivery_date BETWEEN ? AND ? ORDER BY b.delivery_date, s.start_time`, [shop, today, addDays(today, 1)]) });
    }
    if (perms.has("dispatch.manage") || isSupervisor) {
      // Delayed = the booked delivery date has passed without a recorded outcome.
      sections.push({ key: "delayed", items: await queue(env.DB, `${base} AND w.fulfillment_status IN ('gdl_booked','express_scheduled','express_ready') AND b.delivery_date < ? ORDER BY b.delivery_date`, [shop, today]) });
    }
    if (isSupervisor) {
      sections.push({ key: "supervisor_overdue", items: await queue(env.DB, `${base} AND w.stage = 'awaiting_callback' AND w.callback_at IS NOT NULL AND w.callback_at < ? ORDER BY w.callback_at`, [shop, now]) });
      sections.push({ key: "supervisor_failed", items: await queue(env.DB, `${base} AND w.fulfillment_status IN ('gdl_failed','express_failed') ORDER BY w.updated_at DESC`, [shop]) });
      const workload = await env.DB.prepare(`
        SELECT e.id, COALESCE(NULLIF(TRIM(e.display_name), ''), e.email, 'Employee #' || e.id) AS display_name, r.code AS role_code, COUNT(w.id) AS open_orders
        FROM employees e JOIN roles r ON r.id = e.role_id
        LEFT JOIN order_assignments oa ON oa.assigned_employee_id = e.id AND oa.shop_domain = e.shop_domain
        LEFT JOIN sales_order_workflows w ON w.shop_domain = oa.shop_domain AND w.shopify_order_id = oa.shopify_order_id AND w.stage NOT IN ('completed','cancelled')
        WHERE e.shop_domain = ? AND e.status = 'active' AND r.code = 'sales'
        GROUP BY e.id ORDER BY open_orders DESC
      `).bind(shop).all();
      sections.push({ key: "supervisor_workload", rows: workload.results || [] });
    }
    if (perms.has("integrations.manage") || perms.has("orders.reassign")) {
      const sync = await env.DB.prepare(`
        SELECT channel, status, COUNT(*) AS total FROM order_sync_jobs WHERE shop_domain = ? GROUP BY channel, status
      `).bind(shop).all();
      sections.push({ key: "sync_health", rows: sync.results || [] });
    }
    const counts = Object.fromEntries(sections.filter(s => s.items).map(s => [s.key, s.items.length]));
    const summary = await myWorkSummary(env, auth, perms, base);
    // Hide empty item sections except summary rows.
    return json({ success: true, sections: sections.filter(s => s.rows || (s.items && s.items.length)), roleSections: sections.map(s => s.key), counts, summary, now });
  }

  // Open, unfulfilled Shopify orders whose stock the warehouse has not confirmed yet
  // (Local GDL / Express / not yet typed). POS orders are confirmed at the branch.
  async function awaitingWarehouse(env, shop) {
    let orders = [];
    try {
      const data = await shopifyGraphQL(env, shop, `#graphql
        query AlreyadaAwaitingStock($q: String!) {
          orders(first: 50, sortKey: CREATED_AT, reverse: true, query: $q) {
            nodes { id name createdAt shippingLines(first: 1) { nodes { title code source } } }
          }
        }
      `, { q: "status:open fulfillment_status:unshipped" });
      orders = data?.orders?.nodes || [];
    } catch (error) {
      console.error("Warehouse queue unavailable", String(error?.message || error).slice(0, 120));
      return [];
    }
    if (!orders.length) return [];
    const ids = orders.map(o => o.id);
    const rows = await env.DB.prepare(`
      SELECT shopify_order_id, stock_status, stage, fulfillment_type FROM sales_order_workflows
      WHERE shop_domain = ? AND shopify_order_id IN (${ids.map(() => "?").join(",")})
    `).bind(shop, ...ids).all();
    const byId = new Map((rows.results || []).map(r => [r.shopify_order_id, r]));
    const mappings = await env.DB.prepare(`SELECT rate_key, fulfillment_type FROM shipping_rate_mappings WHERE shop_domain = ?`).bind(shop).all();
    const typeByRate = new Map((mappings.results || []).map(m => [m.rate_key, m.fulfillment_type]));
    const items = [];
    for (const order of orders) {
      const w = byId.get(order.id);
      const suggested = typeByRate.get(rateKeyOf(order.shippingLines?.nodes?.[0])) || null;
      const type = w?.fulfillment_type || suggested;
      if (w && (w.stock_status === "available" || ["cancelled", "completed"].includes(w.stage))) continue;
      if (type === "pickup" || type === "bosta" || type === "vip_express") continue;
      items.push({
        shopify_order_id: order.id, order_name: order.name, stage: w?.stage || null,
        stock_status: w?.stock_status || "pending", fulfillment_type: type, suggested_type: suggested,
        updated_at: order.createdAt,
      });
    }
    return items;
  }

  // ---------------------------------------------------------------------------
  // Settings, rate mapping, branches, integration report, sync health
  // ---------------------------------------------------------------------------

  const SETTABLE = {
    "sync.tags.mode": v => ["preview", "live"].includes(v),
    "sync.note.mode": v => ["preview", "live"].includes(v),
    "sync.pickup.mode": v => ["preview", "live"].includes(v),
    "sync.delivery.mode": v => ["preview", "live"].includes(v),
    "shipday.import_categories": v => Array.isArray(v) && v.every(x => typeof x === "string" && x.length < 30),
    "pickup.notify_on_collect": v => typeof v === "boolean",
    "ops.value_tags": v => v && typeof v === "object" && ["vip", "b2b"].every(k => typeof v[k] === "string" && v[k].length <= 40),
    "ops.hours": v => v && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.start) && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.end) && v.start < v.end
      && Array.isArray(v.closed_days) && v.closed_days.every(d => Number.isInteger(d) && d >= 0 && d <= 6) && v.closed_days.length < 7,
  };

  async function handleSettingsGet(env, auth, perms) {
    if (!perms.has("integrations.manage") && !perms.has("orders.reassign")) return forbidden();
    const shop = auth.employee.shop_domain;
    const settings = {};
    for (const key of Object.keys(SETTABLE)) settings[key] = await getSetting(env.DB, shop, key);
    const [rates, branches, health, report, scopes] = await Promise.all([
      env.DB.prepare(`SELECT rate_key, rate_title, rate_code, rate_source, delivery_category, order_count, last_seen_at, fulfillment_type FROM shipping_rate_mappings WHERE shop_domain = ? ORDER BY fulfillment_type IS NOT NULL, order_count DESC`).bind(shop).all(),
      env.DB.prepare(`SELECT location_id, location_name, slug, pickup_enabled, shopify_status, last_synced_at FROM branch_settings WHERE shop_domain = ? ORDER BY location_name`).bind(shop).all(),
      env.DB.prepare(`SELECT j.channel, j.status, j.attempts, j.last_error, j.updated_at, j.shopify_order_id, w.order_name FROM order_sync_jobs j LEFT JOIN sales_order_workflows w ON w.shop_domain = j.shop_domain AND w.shopify_order_id = j.shopify_order_id WHERE j.shop_domain = ? AND j.status IN ('failed','blocked','conflict') ORDER BY j.updated_at DESC LIMIT 50`).bind(shop).all(),
      getSetting(env.DB, shop, "integration.report"),
      grantedScopes(env.DB, shop),
    ]);
    const counts = await env.DB.prepare(`SELECT channel, status, COUNT(*) AS total FROM order_sync_jobs WHERE shop_domain = ? GROUP BY channel, status`).bind(shop).all();
    return json({
      success: true, settings, rates: rates.results || [], branches: branches.results || [],
      syncProblems: health.results || [], syncCounts: counts.results || [], report,
      scopes: Array.from(scopes),
      canEdit: perms.has("integrations.manage"),
    });
  }

  async function handleSettingsSave(env, auth, perms, body) {
    if (!perms.has("integrations.manage")) return forbidden();
    const shop = auth.employee.shop_domain;
    const key = String(body.key || "");
    if (!SETTABLE[key] || !SETTABLE[key](body.value)) return json({ success: false, error: "Invalid setting" }, 400);
    const before = await getSetting(env.DB, shop, key);
    await setSetting(env.DB, shop, key, body.value, auth.employee.id);
    // Switching a channel to live re-queues its preview jobs so they apply.
    const channel = { "sync.tags.mode": "shopify_tags", "sync.note.mode": "shopify_note", "sync.pickup.mode": "shopify_fulfillment" }[key];
    let requeued = 0;
    if (channel) {
      const res = await env.DB.prepare(`
        UPDATE order_sync_jobs SET mode = ?, status = CASE WHEN status IN ('preview','failed','blocked') THEN 'pending' ELSE status END,
          attempts = 0, next_attempt_at = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE shop_domain = ? AND channel = ? AND status IN ('preview','failed','blocked','pending')
          AND COALESCE(desired_json, '') NOT LIKE '%"kind":"delivery"%'
      `).bind(body.value, shop, channel).run();
      requeued = Number(res.meta?.changes || 0);
    }
    await logActivity(env.DB, { shop, actorId: auth.employee.id, action: "settings.update", entityType: "setting", entityId: key, before: { value: before }, after: { value: body.value, requeued } });
    return json({ success: true, message: "Setting saved", requeued });
  }

  const RECENT_ORDERS_QUERY = `#graphql
    query AlreyadaRecent($first: Int!) {
      orders(first: $first, sortKey: CREATED_AT, reverse: true) {
        nodes {
          id sourceName note tags displayFulfillmentStatus
          shippingLines(first: 3) { nodes { title code source carrierIdentifier deliveryCategory } }
          fulfillments(first: 5) { status displayStatus service { serviceName } trackingInfo(first: 2) { company } }
        }
      }
    }
  `;

  async function handleRatesRefresh(env, auth, perms) {
    if (!perms.has("integrations.manage")) return forbidden();
    const shop = auth.employee.shop_domain;
    const data = await shopifyGraphQL(env, shop, RECENT_ORDERS_QUERY, { first: 100 });
    const orders = data?.orders?.nodes || [];
    const rates = new Map();
    for (const order of orders) {
      for (const line of order.shippingLines?.nodes || []) {
        const key = rateKeyOf(line);
        if (!rates.has(key)) rates.set(key, { line, count: 0 });
        rates.get(key).count++;
      }
    }
    for (const [key, { line, count }] of rates) {
      await env.DB.prepare(`
        INSERT INTO shipping_rate_mappings (shop_domain, rate_key, rate_title, rate_code, rate_source, delivery_category, order_count, last_seen_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON CONFLICT(shop_domain, rate_key) DO UPDATE SET
          order_count = excluded.order_count, delivery_category = excluded.delivery_category,
          last_seen_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      `).bind(shop, key, String(line.title || "(no title)").slice(0, 200), line.code || null, line.source || null, line.deliveryCategory || null, count).run();
    }

    // Integration footprint report (aggregate only, no customer data).
    const trackingCompanies = {};
    const fulfillmentServices = {};
    const fulfillmentDisplay = {};
    const sources = {};
    const categories = {};
    const tagCounts = {};
    let withNote = 0;
    let fulfilled = 0;
    for (const order of orders) {
      sources[order.sourceName || "unknown"] = (sources[order.sourceName || "unknown"] || 0) + 1;
      if (order.note) withNote++;
      if (order.displayFulfillmentStatus === "FULFILLED") fulfilled++;
      for (const line of order.shippingLines?.nodes || []) {
        const c = line.deliveryCategory || "unknown";
        categories[c] = (categories[c] || 0) + 1;
      }
      for (const f of order.fulfillments || []) {
        const service = f.service?.serviceName || "(none)";
        fulfillmentServices[service] = (fulfillmentServices[service] || 0) + 1;
        const display = f.displayStatus || "(none)";
        fulfillmentDisplay[display] = (fulfillmentDisplay[display] || 0) + 1;
        for (const t of f.trackingInfo || []) {
          const company = t.company || "(none)";
          trackingCompanies[company] = (trackingCompanies[company] || 0) + 1;
        }
      }
      for (const tag of order.tags || []) tagCounts[tag] = (tagCounts[tag] || 0) + 1;
    }
    const topTags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 40);
    const report = {
      generatedAt: nowIso(), ordersScanned: orders.length, withNote, fulfilled,
      sources, deliveryCategories: categories, trackingCompanies, fulfillmentServices, fulfillmentDisplay, topTags,
      rates: Array.from(rates.values()).map(({ line, count }) => ({ title: line.title, code: line.code, source: line.source, carrier: line.carrierIdentifier, deliveryCategory: line.deliveryCategory, count })),
    };
    await setSetting(env.DB, shop, "integration.report", report, auth.employee.id);
    await logActivity(env.DB, { shop, actorId: auth.employee.id, action: "settings.rates_refresh", entityType: "setting", entityId: "shipping_rate_mappings", after: { rates: rates.size, orders: orders.length } });
    return json({ success: true, message: "Rates and integration report refreshed", report });
  }

  async function handleRateSave(env, auth, perms, body) {
    if (!perms.has("integrations.manage")) return forbidden();
    const shop = auth.employee.shop_domain;
    const type = body.fulfillmentType == null || body.fulfillmentType === "" ? null : String(body.fulfillmentType);
    if (type !== null && !ACTIVE_TYPES.includes(type)) return json({ success: false, error: "Map rates only to POS Branch Pickup, Local GDL or Express" }, 400);
    const res = await env.DB.prepare(`
      UPDATE shipping_rate_mappings SET fulfillment_type = ?, updated_by_employee_id = ?, updated_at = CURRENT_TIMESTAMP
      WHERE shop_domain = ? AND rate_key = ?
    `).bind(type, auth.employee.id, shop, String(body.rateKey || "")).run();
    if (!Number(res.meta?.changes || 0)) return json({ success: false, error: "Rate not found" }, 404);
    await logActivity(env.DB, { shop, actorId: auth.employee.id, action: "settings.rate_map", entityType: "shipping_rate", entityId: String(body.rateKey || "").slice(0, 120), after: { fulfillment_type: type } });
    return json({ success: true, message: "Mapping saved" });
  }

  // Sync Shopify Locations into branch_settings (idempotent, matched by Location GID).
  // Never enables anything: new locations arrive disabled, existing choices are kept,
  // and locations Shopify no longer returns are marked 'missing', never deleted.
  async function handleBranchesRefresh(env, auth, perms) {
    if (!perms.has("integrations.manage")) return forbidden();
    const shop = auth.employee.shop_domain;
    const locations = [];
    let after = null;
    for (let page = 0; page < 10; page++) {
      const data = await shopifyGraphQL(env, shop, `#graphql
        query AlreyadaLocations($after: String) {
          locations(first: 100, after: $after, includeInactive: true, includeLegacy: false) {
            nodes { id name isActive }
            pageInfo { hasNextPage endCursor }
          }
        }
      `, { after });
      for (const loc of data?.locations?.nodes || []) if (LOCATION_GID.test(String(loc?.id || ""))) locations.push(loc);
      if (!data?.locations?.pageInfo?.hasNextPage) break;
      after = data.locations.pageInfo.endCursor;
    }
    const existing = new Map(((await env.DB.prepare(`SELECT location_id, slug FROM branch_settings WHERE shop_domain = ?`).bind(shop).all()).results || []).map(r => [r.location_id, r]));
    const used = new Set(Array.from(existing.values()).map(r => r.slug));
    const now = nowIso();
    const seen = new Set();
    const summary = { found: locations.length, added: 0, updated: 0, missing: 0 };
    for (const loc of locations) {
      seen.add(loc.id);
      const status = loc.isActive ? "active" : "inactive";
      if (existing.has(loc.id)) {
        // The GID is the identity; the name is display only. pickup_enabled and slug are kept.
        await env.DB.prepare(`UPDATE branch_settings SET location_name = ?, shopify_status = ?, last_synced_at = ? WHERE shop_domain = ? AND location_id = ?`)
          .bind(loc.name, status, now, shop, loc.id).run();
        summary.updated++;
        continue;
      }
      const numeric = loc.id.split("/").pop();
      let slug = slugify(loc.name) || `branch_${numeric}`;
      while (used.has(slug)) slug = `${slug}_${numeric}`.slice(0, 30);
      used.add(slug);
      await env.DB.prepare(`INSERT INTO branch_settings (shop_domain, location_id, location_name, slug, pickup_enabled, updated_by_employee_id, shopify_status, last_synced_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)`)
        .bind(shop, loc.id, loc.name, slug, auth.employee.id, status, now).run();
      summary.added++;
    }
    for (const id of existing.keys()) {
      if (seen.has(id)) continue;
      await env.DB.prepare(`UPDATE branch_settings SET shopify_status = 'missing', last_synced_at = ? WHERE shop_domain = ? AND location_id = ?`)
        .bind(now, shop, id).run();
      summary.missing++;
    }
    await logActivity(env.DB, { shop, actorId: auth.employee.id, action: "settings.locations_sync", entityType: "location", entityId: null, after: summary });
    return json({ success: true, message: `Shopify locations synced: ${summary.found} found, ${summary.added} new (disabled), ${summary.missing} no longer in Shopify`, summary });
  }

  async function handleBranchSave(env, auth, perms, body) {
    if (!perms.has("integrations.manage")) return forbidden();
    const shop = auth.employee.shop_domain;
    const locationId = String(body.locationId || "");
    const slug = slugify(body.slug);
    if (!LOCATION_GID.test(locationId) || !slug) return json({ success: false, error: "A location and a slug (letters, numbers, _) are required" }, 400);
    const current = await loadBranch(env.DB, shop, locationId);
    if (!current) return json({ success: false, error: "Location not found. Sync Shopify locations first." }, 404);
    if (body.pickupEnabled && current.shopify_status && current.shopify_status !== "active") {
      return json({ success: false, error: "This location is not active in Shopify, so it cannot be enabled" }, 409);
    }
    try {
      const res = await env.DB.prepare(`
        UPDATE branch_settings SET slug = ?, pickup_enabled = ?, updated_by_employee_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE shop_domain = ? AND location_id = ?
      `).bind(slug, body.pickupEnabled ? 1 : 0, auth.employee.id, shop, locationId).run();
      if (!Number(res.meta?.changes || 0)) return json({ success: false, error: "Location not found. Refresh locations first." }, 404);
    } catch (error) {
      if (/UNIQUE/i.test(String(error?.message))) return json({ success: false, error: "Another branch already uses this slug" }, 409);
      throw error;
    }
    await logActivity(env.DB, { shop, actorId: auth.employee.id, action: "settings.branch", entityType: "location", entityId: locationId, after: { slug, pickup_enabled: Boolean(body.pickupEnabled) } });
    return json({ success: true, message: "Branch saved" });
  }

  async function handleSyncRetry(env, auth, perms, body) {
    if (!perms.has("integrations.manage") && !perms.has("orders.reassign")) return forbidden();
    const shop = auth.employee.shop_domain;
    const orderId = String(body.orderId || "");
    const channel = String(body.channel || "");
    if (!ORDER_GID.test(orderId) || !["shopify_tags", "shopify_note", "shopify_fulfillment"].includes(channel)) {
      return json({ success: false, error: "orderId and channel are required" }, 400);
    }
    if (channel === "shopify_tags") {
      const sync = await syncTags(env, shop, orderId);
      return json({ success: true, message: "Tag sync re-run", sync });
    }
    const job = await env.DB.prepare(`SELECT * FROM order_sync_jobs WHERE shop_domain = ? AND shopify_order_id = ? AND channel = ?`).bind(shop, orderId, channel).first();
    if (!job) return json({ success: false, error: "Nothing to retry" }, 404);
    if (job.status === "conflict") return json({ success: false, error: "Resolve the note conflict from the order instead" }, 409);
    if (String(job.desired_json || "").includes('"kind":"delivery"')) {
      return json({ success: false, error: "Retry a delivery from the order: press Delivered again (the app checks Shopify first)" }, 409);
    }
    await env.DB.prepare(`UPDATE order_sync_jobs SET status = 'pending', attempts = 0, next_attempt_at = NULL WHERE id = ?`).bind(job.id).run();
    const result = await processJob(env, { ...job, status: "pending", attempts: 0 });
    return json({ success: true, message: "Retried", result });
  }

  // D1-driven order views for the Orders page.
  const VIEWS = {
    mine: { where: "oa.assigned_employee_id = ? AND w.stage NOT IN ('completed','cancelled')", me: true },
    stock: { where: "w.stock_status <> 'available' AND w.stage NOT IN ('completed','cancelled') AND COALESCE(w.fulfillment_type, '') <> 'pickup'" },
    date: { where: "w.stock_status = 'available' AND w.fulfillment_status IN ('gdl_booking_pending','express_pending') AND w.stage NOT IN ('completed','cancelled')" },
    callbacks: { where: "w.stage = 'awaiting_callback'", order: "w.callback_at IS NULL, w.callback_at" },
    pickup: { where: "w.fulfillment_type = 'pickup' AND w.stage NOT IN ('completed','cancelled')" },
    gdl: { where: "w.fulfillment_type = 'gdl' AND w.stage NOT IN ('completed','cancelled')" },
    express: { where: "w.fulfillment_type = 'express' AND w.stage NOT IN ('completed','cancelled')" },
    dispatch: { where: "w.fulfillment_status IN ('gdl_booked','express_scheduled','express_ready')" },
    shipday: { where: "w.shipday_action IS NOT NULL AND w.shipday_action_done_at IS NULL AND w.stage NOT IN ('cancelled','completed')" },
    // Operations Phase 1
    confirm: { where: `${CONF_SQL} IN ('pending','data_missing') AND w.stage NOT IN ('completed','cancelled') AND w.shopify_cancelled_at IS NULL AND w.cancel_risk = 0`, order: "COALESCE(w.order_created_at, w.created_at)" },
    not_reached: { where: `${CONF_SQL} = 'not_reached' AND w.stage NOT IN ('completed','cancelled')` },
    cancel_risk: { where: "w.cancel_risk = 1 AND w.stage <> 'cancelled'", order: "w.cancel_risk_at" },
    high_value: { where: "w.order_value_segment IN ('gt50k','vip','b2b') AND w.stage NOT IN ('completed','cancelled')" },
    // Isolated legacy flows (not selectable for new orders)
    contact: { where: "w.stage IN ('ready_to_contact','needs_modification')" },
    fulfillment: { where: "w.stage = 'awaiting_shipping_method'" },
    bosta: { where: "w.fulfillment_type = 'bosta' AND w.stage = 'in_fulfillment'" },
    vip: { where: "w.fulfillment_type = 'vip_express' AND w.stage = 'in_fulfillment'" },
    completed: { where: "w.stage = 'completed'" },
    cancelled: { where: "w.stage = 'cancelled'" },
  };

  async function viewOrderIds(env, auth, view, page) {
    const spec = VIEWS[view];
    if (!spec) return null;
    const shop = auth.employee.shop_domain;
    const params = [shop];
    if (spec.me) params.push(auth.employee.id);
    const rows = await env.DB.prepare(`
      SELECT w.shopify_order_id FROM sales_order_workflows w
      LEFT JOIN order_assignments oa ON oa.shop_domain = w.shop_domain AND oa.shopify_order_id = w.shopify_order_id
      WHERE w.shop_domain = ? AND ${spec.where}
      ORDER BY ${spec.order || "w.updated_at DESC"}
      LIMIT 26 OFFSET ?
    `).bind(...params, page * 25).all();
    const ids = (rows.results || []).map(r => r.shopify_order_id);
    return { ids: ids.slice(0, 25), hasNextPage: ids.length > 25 };
  }

  async function workflowSummaries(db, shop, orderIds) {
    if (!orderIds.length) return new Map();
    const placeholders = orderIds.map(() => "?").join(",");
    const rows = await db.prepare(`
      SELECT shopify_order_id, stage, stock_status, contact_status, callback_at, fulfillment_type, fulfillment_status, pickup_location_id,
             scheduled_date, scheduled_window, shipday_action, shipday_action_done_at, contact_attempts,
             confirmation_status, ops_stage, cancel_risk, order_value_segment, order_source, order_created_at, created_at, next_contact_at,
             (SELECT MIN(l.created_at) FROM sales_contact_logs l WHERE l.shop_domain = w.shop_domain AND l.shopify_order_id = w.shopify_order_id AND l.purpose = 'confirmation') AS first_confirmation_at
      FROM sales_order_workflows w WHERE shop_domain = ? AND shopify_order_id IN (${placeholders})
    `).bind(shop, ...orderIds).all();
    const syncRows = await db.prepare(`
      SELECT shopify_order_id, channel, status, mode FROM order_sync_jobs WHERE shop_domain = ? AND shopify_order_id IN (${placeholders})
    `).bind(shop, ...orderIds).all();
    const sync = new Map();
    for (const row of syncRows.results || []) {
      if (!sync.has(row.shopify_order_id)) sync.set(row.shopify_order_id, []);
      sync.get(row.shopify_order_id).push({ channel: row.channel, status: row.status, mode: row.mode });
    }
    const hours = await loadSlaHours(db, shop);
    return new Map((rows.results || []).map(r => [r.shopify_order_id, {
      ...r, sync: sync.get(r.shopify_order_id) || [],
      confirmation: confirmationOf(r), ops_stage: r.ops_stage || deriveOpsStage(r), sla: confirmationSla(r, hours),
      order_status: orderStatusOf(r), delay: delayOf(r, confirmationSla(r, hours)),
    }]));
  }

  // ---------------------------------------------------------------------------
  // Operations Phase 1: order intake, confirmation, SOP stage, SLA, cancel risk
  // (SOP Part 3 §6 stages 1-2, §8 SLA, §9 contact sequence, §10 Retention rule)
  // ---------------------------------------------------------------------------

  const CHECKLIST_KEYS = ["customer", "phone", "address", "items", "price", "payment", "delivery_expectation", "notes", "ready_to_receive"];
  const MISSING_FIELDS = ["phone", "address", "product", "recipient", "payment_note"];
  const ORDER_SOURCES = ["website", "pos", "branch", "whatsapp", "hotline", "sales", "other"];
  const CONFIRM_OUTCOMES = {
    confirmed: { log: "customer_confirmed", contact: "customer_confirmed" },
    not_reached: { log: "no_answer", contact: "no_answer" },
    data_missing: { log: "needs_modification", contact: "needs_modification" },
    callback: { log: "callback", contact: "callback" },
    changed_mind: { log: "customer_cancelled", contact: null },
  };

  // Existing (pre-009) rows have no confirmation_status: derive it from the
  // contact columns so no data migration is needed.
  function confirmationOf(w) {
    if (!w) return "pending";
    if (w.confirmation_status) return w.confirmation_status;
    if (w.contact_status === "customer_confirmed" || ["in_fulfillment", "completed"].includes(w.stage)) return "confirmed";
    return "pending";
  }
  const isConfirmed = w => ["confirmed", "not_required"].includes(confirmationOf(w));

  // One place that maps the existing workflow columns to the SOP stage.
  function deriveOpsStage(w) {
    if (!w) return "created";
    if (w.stage === "cancelled") return "cancelled";
    if (Number(w.cancel_risk) === 1) return "cancel_risk";
    const st = String(w.fulfillment_status || "");
    if (/_delivered$/.test(st) || st === "pickup_collected") return "delivered";
    if (/_failed$/.test(st)) return "failed";
    if (st === "bosta_returned") return "returned";
    if (w.stage === "completed") return "closed";
    if (["gdl_booked", "express_scheduled", "express_ready", "bosta_shipped", "vip_scheduled", "vip_packed", "vip_ready"].includes(st)) return "scheduled";
    if (st === "pickup_ready") return "ready";
    if (!isConfirmed(w)) {
      return Number(w.contact_attempts || 0) > 0 || confirmationOf(w) !== "pending" ? "confirmation" : "created";
    }
    if (w.fulfillment_type === "pickup") return st === "pickup_preparing" ? "preparing" : "confirmed";
    return w.stock_status === "available" ? "ready" : "confirmed";
  }

  async function refreshOpsStage(env, shop, orderId, actorId = null, reason = null) {
    const w = await loadWorkflowRow(env.DB, shop, orderId);
    if (!w) return null;
    const next = deriveOpsStage(w);
    if (w.ops_stage === next) return next;
    const res = await env.DB.prepare(`
      UPDATE sales_order_workflows SET ops_stage = ? WHERE id = ? AND COALESCE(ops_stage, '') = COALESCE(?, '')
    `).bind(next, w.id, w.ops_stage).run();
    if (Number(res.meta?.changes || 0) === 1) {
      await env.DB.prepare(`
        INSERT INTO order_stage_events (shop_domain, shopify_order_id, from_stage, to_stage, employee_id, reason)
        VALUES (?, ?, ?, ?, ?, ?)
      `).bind(shop, orderId, w.ops_stage || null, next, actorId, reason ? String(reason).slice(0, 200) : null).run();
    }
    return next;
  }

  // ---- Working-hours SLA clock (decision D9: 10:00-22:00 Cairo) -------------
  const toMinutes = hhmm => { const [h, m] = String(hhmm || "0:0").split(":").map(Number); return h * 60 + m; };
  function cairoOffsetMinutes(date) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: "Africa/Cairo", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(date).map(x => [x.type, x.value]));
    const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
    return Math.round((asUtc - date.getTime()) / 60000);
  }
  function cairoLocal(ms) {
    const off = cairoOffsetMinutes(new Date(ms));
    const d = new Date(ms + off * 60000);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
  }
  function cairoToUtc(y, m, d, minutes) {
    const naive = Date.UTC(y, m, d, 0, minutes);
    const off = cairoOffsetMinutes(new Date(naive - 120 * 60000));
    return naive - off * 60000;
  }
  // Nile P1: a Cairo date inside any holiday (both ends inclusive) is closed.
  const localIso = L => `${L.y}-${String(L.m + 1).padStart(2, "0")}-${String(L.d).padStart(2, "0")}`;
  function isHoliday(L, hours) {
    const day = localIso(L);
    return (hours.holidays || []).some(h => day >= h.start_date && day <= h.end_date);
  }
  function workingDeadline(startMs, minutes, hours) {
    const s = toMinutes(hours.start), e = toMinutes(hours.end);
    const closed = new Set(hours.closed_days || []);
    let t = startMs;
    let remaining = minutes;
    // 400 iterations covers more than a year of closed days (long Eid breaks
    // plus weekly closed days); the old limit of 40 ended inside long holidays.
    for (let guard = 0; guard < 400; guard++) {
      const L = cairoLocal(t);
      if (closed.has(L.dow) || isHoliday(L, hours) || L.min >= e) { t = cairoToUtc(L.y, L.m, L.d + 1, s); continue; }
      if (L.min < s) { t = cairoToUtc(L.y, L.m, L.d, s); continue; }
      const available = e - L.min;
      if (remaining <= available) return t + remaining * 60000;
      remaining -= available;
      t = cairoToUtc(L.y, L.m, L.d + 1, s);
    }
    return t;
  }
  // "Same day" = end of the working day in which the clock starts.
  function endOfWorkingDay(startMs, hours) {
    const open = workingDeadline(startMs, 0, hours);
    const L = cairoLocal(open);
    return cairoToUtc(L.y, L.m, L.d, toMinutes(hours.end));
  }
  const dbTime = v => (v ? Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v) ? `${v.replace(" ", "T")}Z` : v) : NaN);

  // Order Confirmation SLA (SOP §8): first action 30 min, target same day,
  // Shift Manager after 2 hours without confirmation, "not reached" after 24 hours.
  function confirmationSla(row, hours, nowMs = Date.now()) {
    const created = dbTime(row.order_created_at) || dbTime(row.created_at);
    if (!Number.isFinite(created)) return null;
    const conf = confirmationOf(row);
    const firstActionDue = workingDeadline(created, 30, hours);
    const targetDue = endOfWorkingDay(created, hours);
    const escalateAt = workingDeadline(created, 120, hours);
    const firstActionAt = dbTime(row.first_confirmation_at);
    const priority = ["gt50k", "vip", "b2b"].includes(row.order_value_segment) ? "P1" : "P2";
    let state;
    if (["confirmed", "not_required"].includes(conf)) state = "done";
    else if (!Number.isFinite(firstActionAt)) state = nowMs > firstActionDue ? "breached" : nowMs > firstActionDue - 10 * 60000 ? "at_risk" : "on_time";
    else state = nowMs > targetDue ? "breached" : nowMs > targetDue - 60 * 60000 ? "at_risk" : "on_time";
    const iso = v => (Number.isFinite(v) ? new Date(v).toISOString() : null);
    return {
      priority, state,
      escalated: !["confirmed", "not_required"].includes(conf) && nowMs > escalateAt,
      notReachedDue: iso(created + 24 * 3600000),
      firstActionDue: iso(firstActionDue), firstActionAt: iso(firstActionAt), targetDue: iso(targetDue), escalateAt: iso(escalateAt),
    };
  }

  // ---- Order facts: value segment and source (decision D10) -----------------
  function valueSegment(total, tags, valueTags) {
    const set = new Set((tags || []).map(t => String(t).trim().toLowerCase()));
    if (valueTags?.vip && set.has(String(valueTags.vip).toLowerCase())) return "vip";
    if (valueTags?.b2b && set.has(String(valueTags.b2b).toLowerCase())) return "b2b";
    const n = Number(total);
    if (!Number.isFinite(n)) return null;
    return n > 50000 ? "gt50k" : n >= 25000 ? "25k_50k" : "lt25k";
  }
  function sourceOf(sourceName) {
    const s = String(sourceName || "").toLowerCase();
    if (s === "web" || s === "shopify") return "website";
    if (s === "pos") return "pos";
    if (s === "shopify_draft_order") return "sales";
    return s ? "other" : null;
  }

  // Creates the workflow row for a new Shopify order (webhook or poll), or
  // refreshes its facts. Never overrides what an employee already set.
  async function upsertNewOrder(env, shop, o) {
    if (!ORDER_GID.test(String(o.id || ""))) return null;
    const valueTags = await getSetting(env.DB, shop, "ops.value_tags");
    const segment = valueSegment(o.total, o.tags, valueTags);
    const source = sourceOf(o.sourceName);
    const cancelledAt = o.cancelledAt || null;
    const createdIso = o.createdAt ? new Date(o.createdAt).toISOString() : null;
    if (!cancelledAt) {
      const confirmation = source === "pos" && o.fulfilled ? "not_required" : "pending";
      const ins = await env.DB.prepare(`
        INSERT OR IGNORE INTO sales_order_workflows
          (shop_domain, shopify_order_id, order_name, stage, ops_stage, confirmation_status,
           order_created_at, order_total, order_currency, order_value_segment, order_source)
        VALUES (?, ?, ?, 'stock_check', 'created', ?, ?, ?, ?, ?, ?)
      `).bind(shop, o.id, o.name || null, confirmation, createdIso, Number.isFinite(Number(o.total)) ? Number(o.total) : null, o.currency || null, segment, source).run();
      if (Number(ins.meta?.changes || 0) === 1) {
        await env.DB.prepare(`
          INSERT INTO order_stage_events (shop_domain, shopify_order_id, from_stage, to_stage, reason) VALUES (?, ?, NULL, 'created', 'shopify_order_created')
        `).bind(shop, o.id).run();
        return "created";
      }
    }
    const before = await loadWorkflowRow(env.DB, shop, o.id);
    if (!before) return null;
    await env.DB.prepare(`
      UPDATE sales_order_workflows SET
        order_name = COALESCE(order_name, ?),
        order_created_at = COALESCE(order_created_at, ?),
        order_total = COALESCE(?, order_total),
        order_currency = COALESCE(?, order_currency),
        order_value_segment = COALESCE(?, order_value_segment),
        order_source = COALESCE(order_source, ?),
        shopify_cancelled_at = COALESCE(?, shopify_cancelled_at)
      WHERE id = ?
    `).bind(o.name || null, createdIso, Number.isFinite(Number(o.total)) ? Number(o.total) : null, o.currency || null, segment, source, cancelledAt, before.id).run();
    if (cancelledAt && !before.shopify_cancelled_at) {
      await logActivity(env.DB, { shop, actorId: null, action: "order.shopify_cancelled", entityType: "shopify_order", entityId: o.id, after: { cancelled_at: cancelledAt } });
    }
    return "updated";
  }

  function factsFromGraphql(order) {
    return {
      id: order.id, name: order.name, createdAt: order.createdAt,
      total: order.totalPriceSet?.shopMoney?.amount, currency: order.totalPriceSet?.shopMoney?.currencyCode,
      sourceName: order.sourceName, tags: order.tags || [], cancelledAt: order.cancelledAt || null,
      fulfilled: order.displayFulfillmentStatus === "FULFILLED",
    };
  }

  // REST webhook payload -> the same facts. Customer data is not stored.
  function factsFromWebhook(p) {
    const tags = [...String(p.tags || "").split(","), ...String(p.customer?.tags || "").split(",")].map(t => t.trim()).filter(Boolean);
    return {
      id: p.admin_graphql_api_id || (p.id ? `gid://shopify/Order/${p.id}` : null),
      name: p.name, createdAt: p.created_at, total: p.current_total_price ?? p.total_price, currency: p.currency,
      sourceName: p.source_name, tags, cancelledAt: p.cancelled_at || null, fulfilled: p.fulfillment_status === "fulfilled",
    };
  }

  // Shopify orders/create, orders/updated, orders/cancelled (HMAC verified by index.js).
  async function handleOrderWebhook(env, shop, topic, webhookId, payload) {
    if (!["orders/create", "orders/updated", "orders/cancelled"].includes(topic)) return json({ success: true, ignored: true });
    const facts = factsFromWebhook(payload || {});
    if (!facts.id) return json({ success: false, error: "No order id" }, 400);
    if (webhookId) {
      const seen = await env.DB.prepare(`
        INSERT OR IGNORE INTO webhook_events (shop_domain, webhook_id, topic, shopify_order_id) VALUES (?, ?, ?, ?)
      `).bind(shop, String(webhookId).slice(0, 120), topic, facts.id).run();
      if (Number(seen.meta?.changes || 0) === 0) return json({ success: true, duplicate: true });
    }
    // orders/updated only refreshes rows the app already knows about.
    if (topic === "orders/updated" && !(await loadWorkflowRow(env.DB, shop, facts.id))) return json({ success: true, ignored: true });
    const result = await upsertNewOrder(env, shop, facts);
    if (result) await refreshOpsStage(env, shop, facts.id, null, topic);
    return json({ success: true, result });
  }

  // Safety net for missed webhooks (decision D5): every cron run reads orders
  // created since the last cursor. The first run looks back 24 hours.
  async function pollNewOrders(env) {
    const shops = await env.DB.prepare(`SELECT shop_domain FROM shopify_tokens`).all();
    let found = 0;
    for (const { shop_domain: shop } of shops.results || []) {
      try {
        const cursor = (await getSetting(env.DB, shop, "ops.order_poll_cursor")) || new Date(Date.now() - 24 * 3600000).toISOString();
        const data = await shopifyGraphQL(env, shop, `#graphql
          query AlreyadaNewOrders($q: String!) {
            orders(first: 50, sortKey: CREATED_AT, query: $q) {
              nodes { id name createdAt sourceName cancelledAt displayFulfillmentStatus tags totalPriceSet { shopMoney { amount currencyCode } } }
            }
          }
        `, { q: `created_at:>='${cursor}'` });
        let latest = cursor;
        for (const order of data?.orders?.nodes || []) {
          const r = await upsertNewOrder(env, shop, factsFromGraphql(order));
          if (r === "created") { found++; await refreshOpsStage(env, shop, order.id, null, "poll"); }
          if (order.createdAt > latest) latest = order.createdAt;
        }
        await setSetting(env.DB, shop, "ops.order_poll_cursor", latest, null);
      } catch (error) {
        console.error("Order poll failed", String(error?.message || error).slice(0, 160));
      }
    }
    return found;
  }

  // ---- Confirmation endpoint (Order Confirmation Desk) ----------------------
  async function handleConfirmation(env, auth, perms, body) {
    if (!perms.has("orders.confirm")) return forbidden();
    const shop = auth.employee.shop_domain;
    const orderId = String(body.orderId || "");
    const outcome = String(body.outcome || "");
    const rule = CONFIRM_OUTCOMES[outcome];
    if (!ORDER_GID.test(orderId)) return json({ success: false, error: "A valid Shopify orderId is required" }, 400);
    if (!rule) return json({ success: false, error: "outcome must be confirmed, not_reached, data_missing, callback or changed_mind" }, 400);
    const denied = perms.has("orders.reassign") ? null : await ownsOrReassign(env, auth, perms, orderId);
    if (denied) return denied;

    const order = await fetchOrder(env, shop, orderId);
    if (!order) return json({ success: false, error: "Order not found in Shopify" }, 404);
    if (order.cancelledAt) return json({ success: false, error: "This order is cancelled in Shopify" }, 409);
    await ensureWorkflowRow(env.DB, shop, orderId, order.name);
    await upsertNewOrder(env, shop, factsFromGraphql(order));
    const w = await loadWorkflowRow(env.DB, shop, orderId);
    if (w.stage === "cancelled") return json({ success: false, error: "This order is cancelled" }, 409);
    if (Number(w.cancel_risk) === 1) return json({ success: false, error: "A cancellation risk is waiting for a supervisor decision", code: "cancel_risk" }, 409);
    if (isConfirmed(w) && outcome !== "changed_mind") return json({ success: false, error: "This order is already confirmed", code: "already_confirmed" }, 409);

    const channel = ["call", "whatsapp", "message"].includes(body.channel) ? body.channel : "call";
    const notes = cleanText(body.notes, 1000);
    const source = body.orderSource == null || body.orderSource === "" ? null : String(body.orderSource);
    if (source && !ORDER_SOURCES.includes(source)) return json({ success: false, error: "Unknown order source" }, 400);
    let nextContactAt = null;
    if (body.nextContactAt) {
      const t = Date.parse(String(body.nextContactAt));
      if (!Number.isFinite(t) || t < Date.now() - 5 * 60000 || t > Date.now() + 7 * 24 * 3600000) {
        return json({ success: false, error: "The next contact time must be in the future and within 7 days" }, 400);
      }
      nextContactAt = new Date(t).toISOString();
    }

    const fields = {};
    const prior = await env.DB.prepare(`
      SELECT COUNT(*) AS n FROM sales_contact_logs WHERE shop_domain = ? AND shopify_order_id = ? AND purpose = 'confirmation' AND outcome = 'no_answer'
    `).bind(shop, orderId).first();
    let step = null;
    let message = "Saved";
    let exceptionUsed = null;
    const createdMs = dbTime(w.order_created_at) || dbTime(order.createdAt);

    switch (outcome) {
      case "confirmed": {
        const checklist = body.checklist && typeof body.checklist === "object" ? body.checklist : {};
        const missing = CHECKLIST_KEYS.filter(k => checklist[k] !== true);
        if (missing.length) {
          // Nile P1: an approved confirmation exception that covers exactly these
          // missing items lets the order be confirmed once (then it is "used").
          const exception = await approvedException(env.DB, shop, orderId);
          const covered = exception && missing.every(k => (exception.items || []).includes(k));
          if (!covered) {
            return json({ success: false, error: "Complete every checklist item before confirming", code: "checklist_incomplete", missing,
              exception: exception ? { id: exception.id, items: exception.items } : null }, 400);
          }
          const used = await env.DB.prepare(`
            UPDATE approval_requests SET status = 'used', used_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = 'approved'
          `).bind(exception.id).run();
          if (Number(used.meta?.changes || 0) !== 1) return conflict();
          fields.confirmation_checklist_json = JSON.stringify(Object.fromEntries(CHECKLIST_KEYS.map(k => [k, checklist[k] === true])));
          fields.confirmation_missing_json = JSON.stringify({ exception_id: exception.id, items: missing });
          exceptionUsed = exception.id;
        } else {
          fields.confirmation_checklist_json = JSON.stringify(Object.fromEntries(CHECKLIST_KEYS.map(k => [k, true])));
          fields.confirmation_missing_json = null;
        }
        fields.confirmation_status = "confirmed";
        fields.confirmed_by_employee_id = auth.employee.id;
        fields.confirmed_at = nowIso();
        fields.next_contact_at = null;
        message = "Order confirmed";
        break;
      }
      case "not_reached": {
        step = Math.min(3, Number(prior?.n || 0) + 1);
        const overdue = Number.isFinite(createdMs) && Date.now() - createdMs >= 24 * 3600000;
        if (step >= 3 || overdue) {
          fields.confirmation_status = "not_reached";
          fields.next_contact_at = null;
          message = "Contact sequence completed without an answer. The order is flagged as not reached for the shift manager.";
        } else {
          if (!nextContactAt) return json({ success: false, error: "Set the next contact time", code: "next_contact_required" }, 400);
          fields.confirmation_status = "pending";
          fields.next_contact_at = nextContactAt;
          message = `Attempt ${step} of 3 recorded. Next contact scheduled.`;
        }
        break;
      }
      case "data_missing": {
        const list = Array.isArray(body.missingFields) ? body.missingFields.filter(f => MISSING_FIELDS.includes(f)) : [];
        if (!list.length) return json({ success: false, error: "Choose which customer data is missing" }, 400);
        fields.confirmation_status = "data_missing";
        fields.confirmation_missing_json = JSON.stringify(list);
        fields.next_contact_at = nextContactAt;
        message = "Missing data recorded";
        break;
      }
      case "callback":
        if (!nextContactAt) return json({ success: false, error: "Set the callback time", code: "next_contact_required" }, 400);
        fields.confirmation_status = "pending";
        fields.next_contact_at = nextContactAt;
        message = "Callback scheduled";
        break;
      case "changed_mind":
        if (!notes) return json({ success: false, error: "Write the customer's reason" }, 400);
        break;
      default:
        return json({ success: false, error: "Unknown outcome" }, 400);
    }
    if (source) fields.order_source = source;
    if (rule.contact) fields.contact_status = rule.contact;
    fields.contact_attempts = Number(w.contact_attempts || 0) + 1;
    fields.last_contacted_by_employee_id = auth.employee.id;
    fields.last_contacted_at = nowIso();
    if (outcome !== "changed_mind" || Object.keys(fields).length) {
      const ok = await updateWorkflow(env.DB, w, fields);
      if (!ok) return conflict();
    }
    await env.DB.prepare(`
      INSERT INTO sales_contact_logs (shop_domain, shopify_order_id, employee_id, outcome, notes, callback_at, stage_before, stage_after, channel, purpose, sequence_step, next_contact_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmation', ?, ?)
    `).bind(shop, orderId, auth.employee.id, rule.log, notes || null, nextContactAt, w.stage, w.stage, channel, step, nextContactAt).run();
    await logActivity(env.DB, {
      shop, actorId: auth.employee.id, action: "order.confirmation", entityType: "shopify_order", entityId: orderId,
      before: { confirmation: confirmationOf(w) },
      after: { outcome, confirmation: fields.confirmation_status || confirmationOf(w), step, channel, order_source: source },
      metadata: { missing: fields.confirmation_missing_json ? JSON.parse(fields.confirmation_missing_json) : undefined, notes: notes || undefined, exception_id: exceptionUsed || undefined },
    });
    if (outcome === "changed_mind") {
      await raiseCancelRisk(env, shop, orderId, auth.employee.id, notes, "confirmation");
      message = "Cancellation risk recorded and sent to the shift manager (Retention). The order is not cancelled.";
    }
    await refreshOpsStage(env, shop, orderId, auth.employee.id, `confirmation:${outcome}`);
    return json({ success: true, message, workflow: await loadSalesWorkflow(env.DB, shop, orderId) });
  }

  // ---- Cancellation risk (SOP §9/§10: never cancel directly) ----------------
  async function raiseCancelRisk(env, shop, orderId, actorId, reason, source) {
    const w = await ensureWorkflowRow(env.DB, shop, orderId, null);
    await env.DB.prepare(`
      UPDATE sales_order_workflows SET cancel_risk = 1, cancel_risk_reason = ?, cancel_risk_at = ?, cancel_risk_by_employee_id = ?,
        cancel_risk_outcome = NULL, cancel_risk_resolved_at = NULL, cancel_risk_resolved_by_employee_id = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(reason ? String(reason).slice(0, 1000) : null, nowIso(), actorId, w.id).run();
    await logActivity(env.DB, {
      shop, actorId, action: "order.cancel_risk", entityType: "shopify_order", entityId: orderId,
      before: { stage: w.stage, status: w.fulfillment_status }, after: { cancel_risk: 1 }, metadata: { reason, source },
    });
    await refreshOpsStage(env, shop, orderId, actorId, `cancel_risk:${source}`);
  }

  // Used by the Phase 2 contact endpoint (index.js) for "customer cancelled".
  async function raiseCancelRiskFromContact(env, auth, orderId, notes) {
    const shop = auth.employee.shop_domain;
    const w = await ensureWorkflowRow(env.DB, shop, orderId, null);
    if (w.stage === "cancelled") return { error: "This order is already cancelled" };
    await env.DB.prepare(`
      INSERT INTO sales_contact_logs (shop_domain, shopify_order_id, employee_id, outcome, notes, stage_before, stage_after, purpose)
      VALUES (?, ?, ?, 'customer_cancelled', ?, ?, ?, 'follow_up')
    `).bind(shop, orderId, auth.employee.id, notes, w.stage, w.stage).run();
    await raiseCancelRisk(env, shop, orderId, auth.employee.id, notes, "contact");
    return { ok: true };
  }

  // Supervisor (Retention handoff until Phase 4 tickets) records the outcome.
  async function handleCancelRisk(env, auth, perms, body) {
    if (!perms.has("orders.reassign")) return forbidden("Only a supervisor can decide a cancellation risk");
    const shop = auth.employee.shop_domain;
    const orderId = String(body.orderId || "");
    const decision = String(body.decision || "");
    const notes = cleanText(body.notes, 1000);
    if (!ORDER_GID.test(orderId)) return json({ success: false, error: "A valid Shopify orderId is required" }, 400);
    if (!["retained", "cancel_approved"].includes(decision)) return json({ success: false, error: "decision must be retained or cancel_approved" }, 400);
    if (!notes) return json({ success: false, error: "Write the outcome of the Retention conversation" }, 400);
    const w = await loadWorkflowRow(env.DB, shop, orderId);
    if (!w || Number(w.cancel_risk) !== 1) return json({ success: false, error: "There is no open cancellation risk on this order" }, 409);

    const fields = {
      cancel_risk: 0, cancel_risk_outcome: decision, cancel_risk_resolved_at: nowIso(), cancel_risk_resolved_by_employee_id: auth.employee.id,
    };
    let sync = null;
    if (decision === "cancel_approved") {
      fields.stage = "cancelled";
      fields.contact_status = "customer_cancelled";
      fields.contact_notes = notes;
    }
    const ok = await updateWorkflow(env.DB, w, fields);
    if (!ok) return conflict();
    if (decision === "cancel_approved") {
      const booking = await env.DB.prepare(`SELECT id, status FROM delivery_bookings WHERE shop_domain = ? AND shopify_order_id = ? AND status <> 'cancelled'`).bind(shop, orderId).first();
      if (booking) {
        await env.DB.prepare(`UPDATE delivery_bookings SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(booking.id).run();
        await env.DB.prepare(`
          INSERT INTO delivery_booking_events (booking_id, actor_employee_id, event_type, before_json, after_json, metadata_json)
          VALUES (?, ?, 'cancelled', ?, ?, ?)
        `).bind(booking.id, auth.employee.id, JSON.stringify({ status: booking.status }), JSON.stringify({ status: "cancelled" }), JSON.stringify({ reason: "cancellation approved after Retention" })).run();
      }
      if (w.fulfillment_type) {
        try { sync = await syncTags(env, shop, orderId); } catch (error) { sync = { error: String(error?.message || error) }; }
      }
    }
    await logActivity(env.DB, {
      shop, actorId: auth.employee.id, action: "order.cancel_risk_resolved", entityType: "shopify_order", entityId: orderId,
      before: { cancel_risk: 1, stage: w.stage }, after: { decision, stage: fields.stage || w.stage }, metadata: { notes },
    });
    await refreshOpsStage(env, shop, orderId, auth.employee.id, `retention:${decision}`);
    return json({
      success: true,
      message: decision === "retained"
        ? "Customer retained. The order continues."
        : "Cancellation approved in the app. Cancel or refund the order in Shopify Admin if needed: the app never cancels Shopify orders.",
      workflow: await loadSalesWorkflow(env.DB, shop, orderId),
      sync,
    });
  }

  // Summary for the order workspace.
  async function operationsInfo(env, shop, orderId, w) {
    const hours = await loadSlaHours(env.DB, shop);
    const first = await env.DB.prepare(`
      SELECT MIN(created_at) AS first_confirmation_at FROM sales_contact_logs WHERE shop_domain = ? AND shopify_order_id = ? AND purpose = 'confirmation'
    `).bind(shop, orderId).first();
    const events = await env.DB.prepare(`
      SELECT e.from_stage, e.to_stage, e.reason, e.created_at, e.employee_id,
             COALESCE(NULLIF(TRIM(emp.display_name), ''), emp.email, CASE WHEN emp.id IS NOT NULL THEN 'Employee #' || emp.id END) AS actor
      FROM order_stage_events e LEFT JOIN employees emp ON emp.id = e.employee_id
      WHERE e.shop_domain = ? AND e.shopify_order_id = ? ORDER BY e.created_at, e.id
    `).bind(shop, orderId).all();
    const safe = t => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
    const row = w ? { ...w, first_confirmation_at: first?.first_confirmation_at } : null;
    return {
      opsStage: w ? (w.ops_stage || deriveOpsStage(w)) : "created",
      confirmation: confirmationOf(w),
      checklist: safe(w?.confirmation_checklist_json),
      missing: safe(w?.confirmation_missing_json),
      nextContactAt: w?.next_contact_at || null,
      confirmedAt: w?.confirmed_at || null,
      orderSource: w?.order_source || null,
      segment: w?.order_value_segment || null,
      sla: row ? confirmationSla(row, hours) : null,
      cancelRisk: w ? { open: Number(w.cancel_risk) === 1, reason: w.cancel_risk_reason, at: w.cancel_risk_at, outcome: w.cancel_risk_outcome, resolvedAt: w.cancel_risk_resolved_at } : null,
      shopifyCancelledAt: w?.shopify_cancelled_at || null,
      stageEvents: (events.results || []).map(e => ({ ...e, source: eventSource(e) })),
      orderStatus: orderStatusOf(w),
      delay: row ? delayOf(row, confirmationSla(row, hours)) : null,
      exception: w ? await openException(env.DB, shop, orderId) : null,
      checklistKeys: CHECKLIST_KEYS, missingFields: MISSING_FIELDS, sources: ORDER_SOURCES,
    };
  }

  async function withSla(env, shop, items) {
    const hours = await loadSlaHours(env.DB, shop);
    return items.map(i => {
      const sla = confirmationSla(i, hours);
      return { ...i, confirmation: confirmationOf(i), sla, order_status: orderStatusOf(i), delay: delayOf(i, sla) };
    });
  }

  // ---------------------------------------------------------------------------
  // Nile P1: order status, journey source, delay indicators, holidays, settings
  // change log, confirmation-exception approvals, My Work summary, manager board
  // ---------------------------------------------------------------------------

  const BOOKED_STATUSES = ["gdl_booked", "express_scheduled", "express_ready"];

  // Overall order status (Nile spec): open / closed / cancelled / returning.
  // Derived from existing columns, so no data migration is needed.
  function orderStatusOf(w) {
    if (!w) return "open";
    if (w.stage === "cancelled" || w.shopify_cancelled_at) return "cancelled";
    if (w.fulfillment_status === "bosta_returned" || w.ops_stage === "returned") return "returning";
    if (w.stage === "completed") return "closed";
    return "open";
  }

  // Who moved the order into a stage: an employee, Shopify (webhook or poll),
  // or the system (cron, automatic rules). Derived from order_stage_events.
  function eventSource(e) {
    if (e.employee_id) return "employee";
    const r = String(e.reason || "");
    if (r === "shopify_order_created" || r === "poll" || r.startsWith("orders/")) return "shopify";
    return "system";
  }

  // Delay indicators only (owner decision): nothing is created or escalated.
  function delayOf(w, sla, today = cairoDate()) {
    if (!w || ["cancelled", "closed"].includes(orderStatusOf(w))) return { delayed: false, reasons: [], mode: "indicators" };
    const reasons = [];
    if (sla && sla.state === "breached") reasons.push("confirmation_sla");
    if (BOOKED_STATUSES.includes(w.fulfillment_status) && w.delivery_date && w.delivery_date < today) reasons.push("delivery_date_passed");
    if (w.stage === "awaiting_callback" && w.callback_at && Date.parse(w.callback_at) < Date.now()) reasons.push("callback_overdue");
    return { delayed: reasons.length > 0, reasons, mode: "indicators" };
  }

  // ---- Holidays (Settings) --------------------------------------------------
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const realDate = d => DATE_RE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
  const canViewSettings = perms => perms.has("settings.view") || perms.has("integrations.manage") || perms.has("orders.reassign");

  async function handleHolidaysGet(env, auth, perms) {
    if (!canViewSettings(perms)) return forbidden();
    const shop = auth.employee.shop_domain;
    const rows = await env.DB.prepare(`
      SELECT id, name, start_date, end_date, updated_at FROM ops_holidays WHERE shop_domain = ? ORDER BY start_date DESC
    `).bind(shop).all();
    return json({ success: true, holidays: rows.results || [], hours: await getSetting(env.DB, shop, "ops.hours"), timezone: "Africa/Cairo", canEdit: perms.has("integrations.manage") });
  }

  async function handleHolidaySave(env, auth, perms, body) {
    if (!perms.has("integrations.manage")) return forbidden();
    const shop = auth.employee.shop_domain;
    const action = String(body.action || "");
    const id = Number(body.id);
    const load = () => env.DB.prepare(`SELECT id, name, start_date, end_date FROM ops_holidays WHERE id = ? AND shop_domain = ?`).bind(id, shop).first();
    if (action === "delete") {
      const before = await load();
      if (!before) return json({ success: false, error: "Holiday not found" }, 404);
      await env.DB.prepare(`DELETE FROM ops_holidays WHERE id = ? AND shop_domain = ?`).bind(id, shop).run();
      await logActivity(env.DB, { shop, actorId: auth.employee.id, action: "settings.holiday_delete", entityType: "holiday", entityId: id, before });
      return json({ success: true, message: "Holiday deleted" });
    }
    if (!["create", "update"].includes(action)) return json({ success: false, error: "action must be create, update or delete" }, 400);
    const name = cleanText(body.name, 120);
    const start = String(body.startDate || "");
    const end = String(body.endDate || body.startDate || "");
    if (!name) return json({ success: false, error: "Holiday name is required", code: "name_required" }, 400);
    if (!realDate(start) || !realDate(end)) return json({ success: false, error: "Dates must be valid YYYY-MM-DD", code: "invalid_date" }, 400);
    if (end < start) return json({ success: false, error: "The end date is before the start date", code: "end_before_start" }, 400);
    if (addDays(start, 30) < end) return json({ success: false, error: "A holiday can be at most 31 days", code: "too_long" }, 400);
    const overlap = await env.DB.prepare(`
      SELECT id, name FROM ops_holidays WHERE shop_domain = ? AND start_date <= ? AND end_date >= ? AND id <> ? LIMIT 1
    `).bind(shop, end, start, action === "update" ? id : -1).first();
    if (overlap) return json({ success: false, error: `Overlaps the holiday "${overlap.name}"`, code: "overlap" }, 409);
    if (action === "create") {
      const res = await env.DB.prepare(`
        INSERT INTO ops_holidays (shop_domain, name, start_date, end_date, created_by_employee_id, updated_by_employee_id) VALUES (?, ?, ?, ?, ?, ?)
      `).bind(shop, name, start, end, auth.employee.id, auth.employee.id).run();
      const newId = res.meta?.last_row_id;
      await logActivity(env.DB, { shop, actorId: auth.employee.id, action: "settings.holiday_create", entityType: "holiday", entityId: newId, after: { name, start_date: start, end_date: end } });
      return json({ success: true, message: "Holiday added", id: newId });
    }
    const before = await load();
    if (!before) return json({ success: false, error: "Holiday not found" }, 404);
    await env.DB.prepare(`
      UPDATE ops_holidays SET name = ?, start_date = ?, end_date = ?, updated_by_employee_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND shop_domain = ?
    `).bind(name, start, end, auth.employee.id, id, shop).run();
    await logActivity(env.DB, { shop, actorId: auth.employee.id, action: "settings.holiday_update", entityType: "holiday", entityId: id, before, after: { name, start_date: start, end_date: end } });
    return json({ success: true, message: "Holiday updated" });
  }

  // ---- Settings change log (reads the existing activity_logs) ---------------
  async function handleSettingsChanges(env, auth, perms, url) {
    if (!canViewSettings(perms)) return forbidden();
    const shop = auth.employee.shop_domain;
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 50));
    const before = Number(url.searchParams.get("before")) || null;
    const rows = await env.DB.prepare(`
      SELECT a.id, a.action, a.entity_type, a.entity_id, a.before_json, a.after_json, a.created_at,
             COALESCE(NULLIF(TRIM(e.display_name), ''), e.email, CASE WHEN e.id IS NOT NULL THEN 'Employee #' || e.id END) AS actor
      FROM activity_logs a LEFT JOIN employees e ON e.id = a.actor_employee_id
      WHERE a.shop_domain = ? AND a.action LIKE 'settings.%' ${before ? "AND a.id < ?" : ""}
      ORDER BY a.id DESC LIMIT ?
    `).bind(...(before ? [shop, before, limit] : [shop, limit])).all();
    const safe = t => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
    const changes = (rows.results || []).map(r => ({ ...r, before: safe(r.before_json), after: safe(r.after_json), before_json: undefined, after_json: undefined }));
    return json({ success: true, changes, nextBefore: changes.length === limit ? changes[changes.length - 1].id : null });
  }

  // ---- Approvals: confirmation exceptions ----------------------------------
  const parseItems = t => { try { return JSON.parse(t || "{}").items || []; } catch { return []; } };
  async function approvedException(db, shop, orderId) {
    const row = await db.prepare(`
      SELECT id, details_json FROM approval_requests WHERE shop_domain = ? AND shopify_order_id = ? AND kind = 'confirmation_exception' AND status = 'approved'
    `).bind(shop, orderId).first();
    return row ? { id: row.id, items: parseItems(row.details_json) } : null;
  }
  async function openException(db, shop, orderId) {
    try {
      const row = await db.prepare(`
        SELECT a.id, a.status, a.reason, a.details_json, a.requested_by_employee_id, a.decision_note, a.created_at, a.decided_at,
               COALESCE(NULLIF(TRIM(r.display_name), ''), r.email) AS requested_by
        FROM approval_requests a LEFT JOIN employees r ON r.id = a.requested_by_employee_id
        WHERE a.shop_domain = ? AND a.shopify_order_id = ? AND a.kind = 'confirmation_exception'
        ORDER BY a.id DESC LIMIT 1
      `).bind(shop, orderId).first();
      return row ? { ...row, items: parseItems(row.details_json), details_json: undefined } : null;
    } catch { return null; }
  }

  async function handleApprovalsGet(env, auth, perms, url) {
    if (!perms.has("approvals.decide") && !perms.has("orders.confirm")) return forbidden();
    const shop = auth.employee.shop_domain;
    const status = String(url.searchParams.get("status") || "pending");
    if (!["pending", "approved", "rejected", "used", "withdrawn", "all"].includes(status)) return json({ success: false, error: "Unknown status" }, 400);
    const deciders = perms.has("approvals.decide");
    const where = [`a.shop_domain = ?`];
    const params = [shop];
    if (status !== "all") { where.push(`a.status = ?`); params.push(status); }
    if (!deciders) { where.push(`a.requested_by_employee_id = ?`); params.push(auth.employee.id); }
    const rows = await env.DB.prepare(`
      SELECT a.id, a.kind, a.shopify_order_id, a.order_name, a.details_json, a.reason, a.status, a.decision_note,
             a.requested_by_employee_id, a.decided_by_employee_id, a.created_at, a.decided_at, a.used_at,
             COALESCE(NULLIF(TRIM(r.display_name), ''), r.email, 'Employee #' || r.id) AS requested_by,
             COALESCE(NULLIF(TRIM(d.display_name), ''), d.email, CASE WHEN d.id IS NOT NULL THEN 'Employee #' || d.id END) AS decided_by
      FROM approval_requests a
      LEFT JOIN employees r ON r.id = a.requested_by_employee_id
      LEFT JOIN employees d ON d.id = a.decided_by_employee_id
      WHERE ${where.join(" AND ")} ORDER BY a.created_at, a.id LIMIT 100
    `).bind(...params).all();
    const me = auth.employee.id;
    return json({
      success: true,
      approvals: (rows.results || []).map(r => ({ ...r, items: parseItems(r.details_json), details_json: undefined,
        canDecide: deciders && r.status === "pending" && r.requested_by_employee_id !== me })),
    });
  }

  async function handleApprovalSave(env, auth, perms, body) {
    const shop = auth.employee.shop_domain;
    const me = auth.employee.id;
    const action = String(body.action || "");
    if (action === "request") {
      if (!perms.has("orders.confirm")) return forbidden();
      const orderId = String(body.orderId || "");
      if (!ORDER_GID.test(orderId)) return json({ success: false, error: "A valid Shopify orderId is required" }, 400);
      const denied = perms.has("orders.reassign") ? null : await ownsOrReassign(env, auth, perms, orderId);
      if (denied) return denied;
      const items = Array.isArray(body.items) ? [...new Set(body.items.map(String))] : [];
      if (!items.length || !items.every(k => CHECKLIST_KEYS.includes(k))) {
        return json({ success: false, error: "Choose the checklist items the exception covers", code: "items_required", checklistKeys: CHECKLIST_KEYS }, 400);
      }
      const reason = cleanText(body.reason, 1000);
      if (!reason || reason.length < 3) return json({ success: false, error: "Write the reason for the exception", code: "reason_required" }, 400);
      const w = await loadWorkflowRow(env.DB, shop, orderId);
      if (!w) return json({ success: false, error: "Open the order first", code: "no_workflow" }, 409);
      if (w.stage === "cancelled" || w.shopify_cancelled_at) return json({ success: false, error: "This order is cancelled" }, 409);
      if (isConfirmed(w)) return json({ success: false, error: "This order is already confirmed", code: "already_confirmed" }, 409);
      try {
        const res = await env.DB.prepare(`
          INSERT INTO approval_requests (shop_domain, kind, shopify_order_id, order_name, details_json, reason, requested_by_employee_id)
          VALUES (?, 'confirmation_exception', ?, ?, ?, ?, ?)
        `).bind(shop, orderId, w.order_name || null, JSON.stringify({ items }), reason, me).run();
        const id = res.meta?.last_row_id;
        await logActivity(env.DB, { shop, actorId: me, action: "approval.request", entityType: "approval_request", entityId: id, after: { kind: "confirmation_exception", orderId, items }, metadata: { reason } });
        return json({ success: true, message: "Exception sent for approval", id });
      } catch (error) {
        if (/UNIQUE/i.test(String(error?.message))) return json({ success: false, error: "This order already has an open exception request", code: "exception_open" }, 409);
        throw error;
      }
    }
    const id = Number(body.id);
    const row = Number.isInteger(id) ? await env.DB.prepare(`SELECT * FROM approval_requests WHERE id = ? AND shop_domain = ?`).bind(id, shop).first() : null;
    if (!row) return json({ success: false, error: "Approval request not found" }, 404);
    if (action === "withdraw") {
      if (row.requested_by_employee_id !== me) return forbidden("Only the requester can withdraw this request");
      if (row.status !== "pending") return json({ success: false, error: "Only a pending request can be withdrawn" }, 409);
      await env.DB.prepare(`UPDATE approval_requests SET status = 'withdrawn', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'`).bind(id).run();
      await logActivity(env.DB, { shop, actorId: me, action: "approval.withdraw", entityType: "approval_request", entityId: id });
      return json({ success: true, message: "Request withdrawn" });
    }
    if (action !== "decide") return json({ success: false, error: "action must be request, decide or withdraw" }, 400);
    if (!perms.has("approvals.decide")) return forbidden();
    // Server rule: the approver is never the requester (also a CHECK in 011).
    if (row.requested_by_employee_id === me) return forbidden("You cannot decide your own request");
    const decision = String(body.decision || "");
    if (!["approved", "rejected"].includes(decision)) return json({ success: false, error: "decision must be approved or rejected" }, 400);
    const note = cleanText(body.note, 500);
    if (decision === "rejected" && !note) return json({ success: false, error: "Write why the request is rejected", code: "note_required" }, 400);
    const res = await env.DB.prepare(`
      UPDATE approval_requests SET status = ?, decided_by_employee_id = ?, decision_note = ?, decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = 'pending'
    `).bind(decision, me, note || null, id).run();
    if (Number(res.meta?.changes || 0) !== 1) return json({ success: false, error: "This request was already decided", code: "already_decided" }, 409);
    await logActivity(env.DB, { shop, actorId: me, action: `approval.${decision}`, entityType: "approval_request", entityId: id,
      before: { status: "pending" }, after: { status: decision }, metadata: { orderId: row.shopify_order_id, note: note || undefined } });
    return json({ success: true, message: decision === "approved" ? "Exception approved" : "Exception rejected" });
  }

  // ---- My Work summary counts ----------------------------------------------
  async function myWorkSummary(env, auth, perms, base) {
    const shop = auth.employee.shop_domain;
    const me = auth.employee.id;
    const mine = await withSla(env, shop, await queue(env.DB, `${base} AND oa.assigned_employee_id = ? AND w.stage NOT IN ('cancelled','completed') AND w.shopify_cancelled_at IS NULL`, [shop, me]));
    let pendingApprovals = 0;
    try {
      const q = perms.has("approvals.decide")
        ? env.DB.prepare(`SELECT COUNT(*) AS n FROM approval_requests WHERE shop_domain = ? AND status = 'pending' AND requested_by_employee_id <> ?`).bind(shop, me)
        : env.DB.prepare(`SELECT COUNT(*) AS n FROM approval_requests WHERE shop_domain = ? AND status = 'pending' AND requested_by_employee_id = ?`).bind(shop, me);
      pendingApprovals = Number((await q.first())?.n || 0);
    } catch { pendingApprovals = 0; }
    return {
      assigned: mine.length,
      overdue: mine.filter(i => i.delay?.delayed).length,
      dueSoon: mine.filter(i => !i.delay?.delayed && i.sla?.state === "at_risk").length,
      highPriority: mine.filter(i => i.sla?.priority === "P1").length,
      pendingApprovals,
      pendingApprovalsScope: perms.has("approvals.decide") ? "to_decide" : "mine",
      tickets: null, // Tickets arrive in Phase 2.
    };
  }

  // ---- Manager board ----------------------------------------------------------
  const BOARD_COLUMNS = ["created", "confirmation", "confirmed", "preparing", "ready", "scheduled", "delivered", "failed", "cancel_risk"];
  async function handleBoard(env, auth, perms, url) {
    if (!perms.has("board.view")) return forbidden();
    const shop = auth.employee.shop_domain;
    const today = cairoDate();
    const q = cleanText(url.searchParams.get("q"), 80);
    const method = String(url.searchParams.get("method") || "");
    if (method && !["pickup", "gdl", "express"].includes(method)) return json({ success: false, error: "Unknown method" }, 400);
    const where = [`w.shop_domain = ?`];
    const params = [shop];
    if (method) { where.push(`w.fulfillment_type = ?`); params.push(method); }
    if (q) {
      // Order number or the customer phone/name the confirmation desk recorded.
      where.push(`(w.order_name LIKE ? OR w.shopify_order_id LIKE ?)`);
      params.push(`%${q.replace(/^#/, "")}%`, `%${q}%`);
    }
    const rows = (await env.DB.prepare(`
      SELECT w.shopify_order_id, w.order_name, w.stage, w.contact_status, w.callback_at, w.fulfillment_type, w.fulfillment_status,
             w.stock_status, w.confirmation_status, w.contact_attempts, w.order_created_at, w.created_at, w.order_value_segment,
             w.order_source, w.ops_stage, w.cancel_risk, w.shopify_cancelled_at, w.order_total, w.order_currency, w.updated_at,
             oa.assigned_employee_id,
             COALESCE(NULLIF(TRIM(e.display_name), ''), e.email, CASE WHEN e.id IS NOT NULL THEN 'Employee #' || e.id END) AS owner_name,
             b.delivery_date,
             (SELECT MIN(l.created_at) FROM sales_contact_logs l WHERE l.shop_domain = w.shop_domain AND l.shopify_order_id = w.shopify_order_id AND l.purpose = 'confirmation') AS first_confirmation_at
      FROM sales_order_workflows w
      LEFT JOIN order_assignments oa ON oa.shop_domain = w.shop_domain AND oa.shopify_order_id = w.shopify_order_id
      LEFT JOIN employees e ON e.id = oa.assigned_employee_id
      LEFT JOIN delivery_bookings b ON b.shop_domain = w.shop_domain AND b.shopify_order_id = w.shopify_order_id AND b.status <> 'cancelled'
      WHERE ${where.join(" AND ")} AND w.stage NOT IN ('cancelled','completed') AND w.shopify_cancelled_at IS NULL
      ORDER BY COALESCE(w.order_created_at, w.created_at) LIMIT 2000
    `).bind(...params).all()).results || [];
    const items = await withSla(env, shop, rows);
    for (const i of items) i.ops_stage = i.ops_stage || deriveOpsStage(i);
    const by = stage => items.filter(i => i.ops_stage === stage);
    const awaitingConfirmation = items.filter(i => ["pending", "data_missing", "not_reached"].includes(i.confirmation) && Number(i.cancel_risk) !== 1);
    // Today in Cairo, as UTC bounds, for "delivered today".
    const [y, m, d] = today.split("-").map(Number);
    const fromUtc = new Date(cairoToUtc(y, m - 1, d, 0)).toISOString().replace("T", " ").slice(0, 19);
    const toUtc = new Date(cairoToUtc(y, m - 1, d + 1, 0)).toISOString().replace("T", " ").slice(0, 19);
    const deliveredToday = await env.DB.prepare(`
      SELECT COUNT(DISTINCT shopify_order_id) AS n FROM order_stage_events WHERE shop_domain = ? AND to_stage = 'delivered' AND created_at >= ? AND created_at < ?
    `).bind(shop, fromUtc, toUtc).first();
    const deliveryToday = await env.DB.prepare(`
      SELECT COUNT(*) AS n FROM delivery_bookings WHERE shop_domain = ? AND delivery_date = ? AND status <> 'cancelled'
    `).bind(shop, today).first();
    const workload = (await env.DB.prepare(`
      SELECT e.id, COALESCE(NULLIF(TRIM(e.display_name), ''), e.email, 'Employee #' || e.id) AS display_name, r.code AS role_code
      FROM employees e JOIN roles r ON r.id = e.role_id WHERE e.shop_domain = ? AND e.status = 'active' ORDER BY display_name
    `).bind(shop).all()).results || [];
    const load = new Map(workload.map(w => [w.id, { ...w, open: 0, delayed: 0 }]));
    for (const i of items) {
      const row = load.get(i.assigned_employee_id);
      if (row) { row.open++; if (i.delay?.delayed) row.delayed++; }
    }
    const slaCount = state => awaitingConfirmation.filter(i => i.sla?.state === state).length;
    const brief = i => ({
      shopify_order_id: i.shopify_order_id, order_name: i.order_name, fulfillment_type: i.fulfillment_type,
      owner_name: i.owner_name, delivery_date: i.delivery_date, confirmation: i.confirmation,
      sla: i.sla ? { state: i.sla.state, priority: i.sla.priority } : null, delay: i.delay, order_total: i.order_total, order_currency: i.order_currency,
    });
    return json({
      success: true, today, filters: { q, method: method || null },
      kpis: {
        open: items.length,
        awaitingConfirmation: awaitingConfirmation.length,
        awaitingStock: by("confirmed").length,
        awaitingPreparation: by("preparing").length,
        delayed: items.filter(i => i.delay?.delayed).length,
        deliveryToday: Number(deliveryToday?.n || 0),
        deliveredToday: Number(deliveredToday?.n || 0),
        cancellationRequests: items.filter(i => Number(i.cancel_risk) === 1).length,
        returnRequests: null, // Returns arrive in Phase 3.
      },
      sla: { onTime: slaCount("on_time"), atRisk: slaCount("at_risk"), breached: slaCount("breached") },
      columns: BOARD_COLUMNS.map(key => { const list = by(key); return { key, count: list.length, items: list.slice(0, 25).map(brief) }; }),
      workload: Array.from(load.values()).filter(w => w.open > 0 || ["sales", "retention", "supervisor"].includes(w.role_code)),
      truncated: rows.length === 2000,
      delayMode: "indicators",
    });
  }

  // ---------------------------------------------------------------------------
  // Router
  // ---------------------------------------------------------------------------

  async function handle(request, env, auth, path, url) {
    const perms = await permissionSet(env.DB, auth.employee.id);
    const method = request.method;
    const body = method === "POST" ? await request.json().catch(() => null) : null;
    if (method === "POST" && (!body || typeof body !== "object")) {
      return json({ success: false, error: "A valid JSON body is required" }, 400);
    }

    if (path === "/api/orders/detail" && method === "GET") return await handleDetail(env, auth, perms, url);
    if (path === "/api/orders/lookup" && method === "GET") return await handleLookup(env, auth, perms, url);
    if (path === "/api/orders/note" && method === "GET") return await handleNoteGet(env, auth, perms, url);
    if (path === "/api/orders/note" && method === "POST") return await handleNoteSave(env, auth, perms, body);
    if (path === "/api/orders/fulfillment/type" && method === "POST") return await handleSetType(env, auth, perms, body);
    if (path === "/api/orders/fulfillment/action" && method === "POST") return await handleAction(env, auth, perms, body);
    if (path === "/api/orders/fulfillment/stock" && method === "GET") return await handleBranchStock(env, auth, perms, url);
    if (path === "/api/delivery/availability" && method === "GET") return await handleAvailability(env, auth, perms, url);
    if (path === "/api/delivery/calendar" && method === "GET") return await handleCalendar(env, auth, perms, url);
    if (path === "/api/delivery/bookings" && method === "GET") return await handleBookings(env, auth, perms, url);
    if (path === "/api/branches" && method === "GET") return await handleBranches(env, auth, perms);
    if (path === "/api/my-work" && method === "GET") return await handleMyWork(env, auth, perms);
    if (path === "/api/settings" && method === "GET") return await handleSettingsGet(env, auth, perms);
    if (path === "/api/settings" && method === "POST") return await handleSettingsSave(env, auth, perms, body);
    if (path === "/api/settings/rates/refresh" && method === "POST") return await handleRatesRefresh(env, auth, perms);
    if (path === "/api/settings/rates" && method === "POST") return await handleRateSave(env, auth, perms, body);
    if (path === "/api/settings/branches/refresh" && method === "POST") return await handleBranchesRefresh(env, auth, perms);
    if (path === "/api/settings/branches" && method === "POST") return await handleBranchSave(env, auth, perms, body);
    if (path === "/api/sync/retry" && method === "POST") return await handleSyncRetry(env, auth, perms, body);
    if (path === "/api/orders/confirmation" && method === "POST") return await idempotent(env, auth, request, path, body, () => handleConfirmation(env, auth, perms, body));
    if (path === "/api/orders/cancel-risk" && method === "POST") return await handleCancelRisk(env, auth, perms, body);
    // Nile P1
    if (path === "/api/settings/holidays" && method === "GET") return await handleHolidaysGet(env, auth, perms);
    if (path === "/api/settings/holidays" && method === "POST") return await idempotent(env, auth, request, path, body, () => handleHolidaySave(env, auth, perms, body));
    if (path === "/api/settings/changes" && method === "GET") return await handleSettingsChanges(env, auth, perms, url);
    if (path === "/api/approvals" && method === "GET") return await handleApprovalsGet(env, auth, perms, url);
    if (path === "/api/approvals" && method === "POST") return await idempotent(env, auth, request, path, body, () => handleApprovalSave(env, auth, perms, body));
    if (path === "/api/board" && method === "GET") return await handleBoard(env, auth, perms, url);
    return json({ success: false, error: "Route not found" }, 404);
  }

  // After the warehouse confirms stock, apply the fulfillment type the customer
  // chose at checkout (via the admin rate mapping) if none is set yet.
  async function applyCheckoutType(env, shop, orderId, employeeId) {
    const workflow = await loadWorkflowRow(env.DB, shop, orderId);
    if (!workflow || workflow.fulfillment_type) return null;
    const order = await fetchOrder(env, shop, orderId);
    const suggested = await suggestedTypeFor(env.DB, shop, order);
    if (!ACTIVE_TYPES.includes(suggested)) return null;
    const checkoutCategory = order?.shippingLines?.nodes?.[0]?.deliveryCategory || null;
    const shipdayAction = shipdayActionFor(suggested, checkoutCategory, await getSetting(env.DB, shop, "shipday.import_categories") || []);
    const ok = await updateWorkflow(env.DB, workflow, {
      order_name: order?.name || workflow.order_name,
      fulfillment_type: suggested,
      fulfillment_type_source: "checkout",
      fulfillment_status: TYPE_START[suggested],
      fulfillment_updated_by_employee_id: employeeId,
      fulfillment_updated_at: nowIso(),
      stage: suggested === "pickup" ? "in_fulfillment" : workflow.stage,
      shipday_action: shipdayAction,
      shipday_action_reason: shipdayAction ? `checkout category ${checkoutCategory || "unknown"}` : null,
    });
    if (!ok) return null;
    await logActivity(env.DB, {
      shop, actorId: employeeId, action: "fulfillment.type_set", entityType: "shopify_order", entityId: orderId,
      after: { type: suggested, status: TYPE_START[suggested] }, metadata: { source: "checkout" },
    });
    await syncTags(env, shop, orderId);
    return suggested;
  }

  return { handle, runScheduled, viewOrderIds, workflowSummaries, syncTags, permissionSet, applyCheckoutType, refreshOpsStage, raiseCancelRiskFromContact, handleOrderWebhook, pollNewOrders };
}

export const ENGINE_PATHS = new Set([
  "/api/orders/detail", "/api/orders/lookup", "/api/orders/note",
  "/api/orders/fulfillment/type", "/api/orders/fulfillment/action", "/api/orders/fulfillment/stock",
  "/api/delivery/availability", "/api/delivery/calendar", "/api/delivery/bookings",
  "/api/branches", "/api/my-work",
  "/api/settings", "/api/settings/rates/refresh", "/api/settings/rates",
  "/api/settings/branches/refresh", "/api/settings/branches", "/api/sync/retry",
  "/api/orders/confirmation", "/api/orders/cancel-risk",
  "/api/settings/holidays", "/api/settings/changes", "/api/approvals", "/api/board",
]);
