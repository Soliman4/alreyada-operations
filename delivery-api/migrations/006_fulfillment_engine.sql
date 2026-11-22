-- Alreyada Fulfillment Engine (Plan Version 3)
-- Migration 006: fulfillment types/states, Shopify sync state, note history,
-- rate mapping, branch settings, app settings, integrations.manage permission.
--
-- SAFETY (same procedure as 005):
-- 1) Export first:
--      wrangler d1 export alreyada-delivery-db --remote --table sales_order_workflows --output backup-sales_order_workflows-<date>.sql
--    and record a Time Travel bookmark (wrangler d1 time-travel info alreyada-delivery-db).
-- 2) sales_order_workflows is rebuilt with SUPERSET constraints; every existing
--    value stays valid and all rows, ids and timestamps are copied unchanged.
--    No other table references it.
-- 3) All new columns are nullable or defaulted, so the currently deployed Worker
--    keeps working. Apply BEFORE deploying the Worker that uses them.
-- 4) Everything else is additive (CREATE TABLE IF NOT EXISTS / INSERT OR IGNORE).
-- 5) Odoo is out of scope: no Odoo tables, columns or jobs.

PRAGMA defer_foreign_keys = true;

CREATE TABLE sales_order_workflows_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_domain TEXT NOT NULL,
  shopify_order_id TEXT NOT NULL,
  order_name TEXT,

  -- Phase 1: manual stock check
  stock_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (stock_status IN ('pending', 'available', 'unavailable')),
  stock_notes TEXT,
  stock_checked_by_employee_id INTEGER,
  stock_checked_at TEXT,

  -- Phase 2: customer contact
  contact_status TEXT NOT NULL DEFAULT 'not_contacted'
    CHECK (contact_status IN (
      'not_contacted', 'answered', 'no_answer', 'busy', 'wrong_number',
      'customer_confirmed', 'customer_declined',
      'callback', 'customer_cancelled', 'needs_modification'
    )),
  contact_notes TEXT,
  contact_attempts INTEGER NOT NULL DEFAULT 0 CHECK (contact_attempts >= 0),
  last_contacted_by_employee_id INTEGER,
  last_contacted_at TEXT,
  callback_at TEXT,

  -- Legacy (kept, no longer written): superseded by fulfillment_type
  shipping_method TEXT
    CHECK (shipping_method IS NULL OR shipping_method IN ('standard_free', 'local_route')),
  shipping_method_set_by_employee_id INTEGER,
  shipping_method_set_at TEXT,

  -- Sales stage
  stage TEXT NOT NULL DEFAULT 'stock_check'
    CHECK (stage IN (
      'stock_check', 'ready_to_contact', 'customer_contacted',
      'awaiting_customer_date', 'delivery_scheduled',
      'awaiting_callback', 'needs_modification', 'awaiting_shipping_method',
      'standard_shipping', 'cancelled',
      'in_fulfillment', 'completed'
    )),

  -- Fulfillment engine
  fulfillment_type TEXT
    CHECK (fulfillment_type IS NULL OR fulfillment_type IN ('pickup', 'bosta', 'gdl', 'express', 'vip_express')),
  fulfillment_type_source TEXT
    CHECK (fulfillment_type_source IS NULL OR fulfillment_type_source IN ('checkout', 'sales')),
  fulfillment_status TEXT
    CHECK (fulfillment_status IS NULL OR fulfillment_status IN (
      'pickup_branch_pending', 'pickup_preparing', 'pickup_ready', 'pickup_collected',
      'bosta_address_pending', 'bosta_ready_to_ship', 'bosta_shipped', 'bosta_delivered', 'bosta_returned',
      'gdl_booking_pending', 'gdl_booked', 'gdl_delivered', 'gdl_failed',
      'express_pending', 'express_scheduled', 'express_packed', 'express_ready', 'express_delivered', 'express_failed',
      'vip_pending_approval', 'vip_approved', 'vip_scheduled', 'vip_packed', 'vip_ready', 'vip_delivered', 'vip_failed'
    )),
  fulfillment_updated_by_employee_id INTEGER,
  fulfillment_updated_at TEXT,

  -- Branch Pickup
  pickup_location_id TEXT,
  pickup_ready_at TEXT,
  collected_by_employee_id INTEGER,
  collected_at TEXT,
  payment_override_by_employee_id INTEGER,
  payment_override_reason TEXT,
  shopify_fulfillment_id TEXT,

  -- Express / VIP Express
  scheduled_date TEXT CHECK (scheduled_date IS NULL OR date(scheduled_date) = scheduled_date),
  scheduled_window TEXT,
  vip_approved_by_employee_id INTEGER,
  vip_approved_at TEXT,

  -- Tracking read back from Shopify fulfillments (Bosta / others)
  tracking_company TEXT,
  tracking_number TEXT,
  tracking_url TEXT,
  tracking_checked_at TEXT,

  -- Manual Shipday follow-up when a type change crosses the Shipday boundary
  shipday_action TEXT CHECK (shipday_action IS NULL OR shipday_action IN ('add', 'remove')),
  shipday_action_reason TEXT,
  shipday_action_done_by_employee_id INTEGER,
  shipday_action_done_at TEXT,

  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (shop_domain, shopify_order_id),
  FOREIGN KEY (stock_checked_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL,
  FOREIGN KEY (last_contacted_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL,
  FOREIGN KEY (shipping_method_set_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL,
  FOREIGN KEY (fulfillment_updated_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL,
  FOREIGN KEY (collected_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL,
  FOREIGN KEY (payment_override_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL,
  FOREIGN KEY (vip_approved_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL,
  FOREIGN KEY (shipday_action_done_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL
);

INSERT INTO sales_order_workflows_new (
  id, shop_domain, shopify_order_id,
  stock_status, stock_notes, stock_checked_by_employee_id, stock_checked_at,
  contact_status, contact_notes, contact_attempts, last_contacted_by_employee_id,
  last_contacted_at, callback_at,
  shipping_method, shipping_method_set_by_employee_id, shipping_method_set_at,
  stage, created_at, updated_at
)
SELECT
  id, shop_domain, shopify_order_id,
  stock_status, stock_notes, stock_checked_by_employee_id, stock_checked_at,
  contact_status, contact_notes, contact_attempts, last_contacted_by_employee_id,
  last_contacted_at, callback_at,
  shipping_method, shipping_method_set_by_employee_id, shipping_method_set_at,
  stage, created_at, updated_at
FROM sales_order_workflows;

DROP TABLE sales_order_workflows;

ALTER TABLE sales_order_workflows_new RENAME TO sales_order_workflows;

CREATE INDEX IF NOT EXISTS idx_sales_order_workflows_shop_stage
  ON sales_order_workflows (shop_domain, stage, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_sales_order_workflows_shop_callback
  ON sales_order_workflows (shop_domain, callback_at)
  WHERE callback_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sales_order_workflows_fulfillment
  ON sales_order_workflows (shop_domain, fulfillment_type, fulfillment_status);

CREATE INDEX IF NOT EXISTS idx_sales_order_workflows_pickup_location
  ON sales_order_workflows (shop_domain, pickup_location_id, fulfillment_status)
  WHERE pickup_location_id IS NOT NULL;

-- One row per order and outbound channel. Desired state, not deltas, so retries
-- are idempotent. Future channels are new `channel` values, not new tables.
CREATE TABLE IF NOT EXISTS order_sync_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_domain TEXT NOT NULL,
  shopify_order_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('shopify_tags', 'shopify_note', 'shopify_fulfillment')),
  desired_json TEXT,
  applied_json TEXT,
  preview_json TEXT,
  mode TEXT NOT NULL DEFAULT 'preview' CHECK (mode IN ('preview', 'live')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'preview', 'synced', 'failed', 'conflict', 'blocked')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  next_attempt_at TEXT,
  last_synced_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (shop_domain, shopify_order_id, channel)
);

CREATE INDEX IF NOT EXISTS idx_order_sync_jobs_due
  ON order_sync_jobs (status, next_attempt_at);

-- Order note history (who changed the Shopify note, and the result).
CREATE TABLE IF NOT EXISTS order_note_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_domain TEXT NOT NULL,
  shopify_order_id TEXT NOT NULL,
  employee_id INTEGER,
  base_note TEXT,
  new_note TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'preview', 'synced', 'conflict', 'failed')),
  error TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  synced_at TEXT,
  FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_order_note_revisions_order
  ON order_note_revisions (shop_domain, shopify_order_id, created_at DESC);

-- Admin-maintained mapping from checkout shipping rate to fulfillment type.
CREATE TABLE IF NOT EXISTS shipping_rate_mappings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_domain TEXT NOT NULL,
  rate_key TEXT NOT NULL,
  rate_title TEXT NOT NULL,
  rate_code TEXT,
  rate_source TEXT,
  delivery_category TEXT,
  order_count INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT,
  fulfillment_type TEXT
    CHECK (fulfillment_type IS NULL OR fulfillment_type IN ('pickup', 'bosta', 'gdl', 'express', 'vip_express')),
  updated_by_employee_id INTEGER,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (shop_domain, rate_key),
  FOREIGN KEY (updated_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL
);

-- Per Shopify location: tag slug and whether it is a pickup branch.
CREATE TABLE IF NOT EXISTS branch_settings (
  shop_domain TEXT NOT NULL,
  location_id TEXT NOT NULL,
  location_name TEXT NOT NULL,
  slug TEXT NOT NULL,
  pickup_enabled INTEGER NOT NULL DEFAULT 0 CHECK (pickup_enabled IN (0, 1)),
  updated_by_employee_id INTEGER,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (shop_domain, location_id),
  UNIQUE (shop_domain, slug),
  FOREIGN KEY (updated_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL
);

-- Small per-shop settings (sync switches, integration report).
CREATE TABLE IF NOT EXISTS app_settings (
  shop_domain TEXT NOT NULL,
  key TEXT NOT NULL,
  value_json TEXT,
  updated_by_employee_id INTEGER,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (shop_domain, key),
  FOREIGN KEY (updated_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL
);

-- New permission: Settings (rate mapping, branches, sync switches). Admin only.
INSERT OR IGNORE INTO permissions (code, name_ar, name_en, description) VALUES
  ('integrations.manage', 'إدارة التكاملات والإعدادات', 'Manage integrations',
   'Rate mapping, branch settings and Shopify synchronization switches');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'integrations.manage'
WHERE r.code = 'admin';

-- Track the order_assignments table, which exists live but had no migration file.
CREATE TABLE IF NOT EXISTS order_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_domain TEXT NOT NULL,
  shopify_order_id TEXT NOT NULL,
  assigned_employee_id INTEGER NOT NULL,
  assigned_by_employee_id INTEGER NOT NULL,
  assignment_method TEXT NOT NULL DEFAULT 'assigned'
    CHECK (assignment_method IN ('claim', 'assigned', 'reassigned')),
  assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (assigned_employee_id) REFERENCES employees(id),
  FOREIGN KEY (assigned_by_employee_id) REFERENCES employees(id),
  UNIQUE (shop_domain, shopify_order_id)
);
