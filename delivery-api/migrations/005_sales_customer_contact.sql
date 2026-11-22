-- Alreyada Sales Workflow
-- Migration 005: Phase 2 customer contact (+ columns reserved for Phase 3 shipping choice)
--
-- WHY A REBUILD: SQLite cannot alter CHECK constraints. The live CHECKs on
-- sales_order_workflows reject 'callback', 'needs_modification' and the new
-- stages. The table is rebuilt with SUPERSET constraints: every value allowed
-- before is still allowed, so every existing row copies across unchanged.
--
-- SAFETY:
-- 1) Before applying remotely, export the table:
--      npx wrangler d1 export alreyada-delivery-db --remote --table sales_order_workflows --output backup-sales_order_workflows-<date>.sql
--    D1 Time Travel can also restore the database to a point before this migration.
-- 2) No other table references sales_order_workflows, so the drop/rename does not
--    affect foreign keys elsewhere. Rows, ids and timestamps are preserved.
-- 3) The new columns are nullable or have defaults, so the currently deployed Worker
--    keeps working against the new table. Apply this migration BEFORE deploying
--    the Worker that uses the new columns.
-- 4) Verify after applying: row count must match the count before applying.

PRAGMA defer_foreign_keys = true;

CREATE TABLE sales_order_workflows_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_domain TEXT NOT NULL,
  shopify_order_id TEXT NOT NULL,

  -- Phase 1: manual stock check (unchanged)
  stock_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (stock_status IN ('pending', 'available', 'unavailable')),
  stock_notes TEXT,
  stock_checked_by_employee_id INTEGER,
  stock_checked_at TEXT,

  -- Phase 2: customer contact (old values kept; callback, customer_cancelled, needs_modification added)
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

  -- Phase 3: shipping method (values unchanged; who/when added)
  shipping_method TEXT
    CHECK (shipping_method IS NULL OR shipping_method IN ('standard_free', 'local_route')),
  shipping_method_set_by_employee_id INTEGER,
  shipping_method_set_at TEXT,

  -- Old stages kept; new stages added for Phases 2-3
  stage TEXT NOT NULL DEFAULT 'stock_check'
    CHECK (stage IN (
      'stock_check', 'ready_to_contact', 'customer_contacted',
      'awaiting_customer_date', 'delivery_scheduled',
      'awaiting_callback', 'needs_modification', 'awaiting_shipping_method',
      'standard_shipping', 'cancelled'
    )),

  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (shop_domain, shopify_order_id),
  FOREIGN KEY (stock_checked_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL,
  FOREIGN KEY (last_contacted_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL,
  FOREIGN KEY (shipping_method_set_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL
);

INSERT INTO sales_order_workflows_new (
  id, shop_domain, shopify_order_id,
  stock_status, stock_notes, stock_checked_by_employee_id, stock_checked_at,
  contact_status, contact_notes, shipping_method, stage,
  created_at, updated_at
)
SELECT
  id, shop_domain, shopify_order_id,
  stock_status, stock_notes, stock_checked_by_employee_id, stock_checked_at,
  contact_status, contact_notes, shipping_method, stage,
  created_at, updated_at
FROM sales_order_workflows;

DROP TABLE sales_order_workflows;

ALTER TABLE sales_order_workflows_new RENAME TO sales_order_workflows;

CREATE INDEX IF NOT EXISTS idx_sales_order_workflows_shop_stage
  ON sales_order_workflows (shop_domain, stage, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_sales_order_workflows_shop_callback
  ON sales_order_workflows (shop_domain, callback_at)
  WHERE callback_at IS NOT NULL;

-- Sales customer-contact history. delivery_call_logs cannot be reused because its
-- booking_id is NOT NULL (it records calls about an existing delivery booking).
CREATE TABLE IF NOT EXISTS sales_contact_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_domain TEXT NOT NULL,
  shopify_order_id TEXT NOT NULL,
  employee_id INTEGER,
  outcome TEXT NOT NULL
    CHECK (outcome IN (
      'customer_confirmed', 'no_answer', 'callback',
      'customer_cancelled', 'needs_modification'
    )),
  notes TEXT,
  callback_at TEXT,
  stage_before TEXT,
  stage_after TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_sales_contact_logs_order
  ON sales_contact_logs (shop_domain, shopify_order_id, created_at DESC);
