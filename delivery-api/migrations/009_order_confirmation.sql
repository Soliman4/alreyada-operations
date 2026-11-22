-- Migration 009: Order & Delivery Operations, Phase 1 (order confirmation).
--
-- SAFETY: purely additive.
--  * ALTER TABLE ... ADD COLUMN only (nullable, or NOT NULL with a constant default).
--  * New tables use CREATE TABLE IF NOT EXISTS.
--  * Seeds use INSERT OR IGNORE.
--  * No table is rebuilt, no existing column or CHECK constraint changes,
--    and no existing row is updated or deleted.
-- Existing rows get NULL in the new columns; the Worker derives their
-- confirmation state from the existing contact columns.

-- ---------------------------------------------------------------------------
-- Per-order operational fields (SOP Part 3 §6 / §17) on the existing workflow row
-- ---------------------------------------------------------------------------
ALTER TABLE sales_order_workflows ADD COLUMN ops_stage TEXT
  CHECK (ops_stage IS NULL OR ops_stage IN (
    'created', 'confirmation', 'confirmed', 'preparing', 'ready', 'scheduled',
    'out_for_delivery', 'delivered', 'failed', 'returned', 'cancel_risk', 'cancelled', 'closed'
  ));
ALTER TABLE sales_order_workflows ADD COLUMN confirmation_status TEXT
  CHECK (confirmation_status IS NULL OR confirmation_status IN (
    'pending', 'not_reached', 'data_missing', 'confirmed', 'not_required'
  ));
ALTER TABLE sales_order_workflows ADD COLUMN confirmation_checklist_json TEXT;
ALTER TABLE sales_order_workflows ADD COLUMN confirmation_missing_json TEXT;
ALTER TABLE sales_order_workflows ADD COLUMN confirmed_by_employee_id INTEGER;
ALTER TABLE sales_order_workflows ADD COLUMN confirmed_at TEXT;
ALTER TABLE sales_order_workflows ADD COLUMN next_contact_at TEXT;
ALTER TABLE sales_order_workflows ADD COLUMN order_created_at TEXT;
ALTER TABLE sales_order_workflows ADD COLUMN order_total REAL;
ALTER TABLE sales_order_workflows ADD COLUMN order_currency TEXT;
ALTER TABLE sales_order_workflows ADD COLUMN order_value_segment TEXT
  CHECK (order_value_segment IS NULL OR order_value_segment IN ('lt25k', '25k_50k', 'gt50k', 'vip', 'b2b'));
ALTER TABLE sales_order_workflows ADD COLUMN order_source TEXT
  CHECK (order_source IS NULL OR order_source IN ('website', 'pos', 'branch', 'whatsapp', 'hotline', 'sales', 'other'));
ALTER TABLE sales_order_workflows ADD COLUMN shopify_cancelled_at TEXT;
ALTER TABLE sales_order_workflows ADD COLUMN cancel_risk INTEGER NOT NULL DEFAULT 0
  CHECK (cancel_risk IN (0, 1));
ALTER TABLE sales_order_workflows ADD COLUMN cancel_risk_reason TEXT;
ALTER TABLE sales_order_workflows ADD COLUMN cancel_risk_at TEXT;
ALTER TABLE sales_order_workflows ADD COLUMN cancel_risk_by_employee_id INTEGER;
ALTER TABLE sales_order_workflows ADD COLUMN cancel_risk_outcome TEXT
  CHECK (cancel_risk_outcome IS NULL OR cancel_risk_outcome IN ('retained', 'cancel_approved'));
ALTER TABLE sales_order_workflows ADD COLUMN cancel_risk_resolved_at TEXT;
ALTER TABLE sales_order_workflows ADD COLUMN cancel_risk_resolved_by_employee_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_sow_confirmation
  ON sales_order_workflows (shop_domain, confirmation_status, order_created_at);
CREATE INDEX IF NOT EXISTS idx_sow_ops_stage
  ON sales_order_workflows (shop_domain, ops_stage);
CREATE INDEX IF NOT EXISTS idx_sow_cancel_risk
  ON sales_order_workflows (shop_domain, cancel_risk);

-- ---------------------------------------------------------------------------
-- SOP stage history (source for confirmation time and stage KPIs)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_stage_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_domain TEXT NOT NULL,
  shopify_order_id TEXT NOT NULL,
  from_stage TEXT,
  to_stage TEXT NOT NULL,
  employee_id INTEGER,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_order_stage_events_order
  ON order_stage_events (shop_domain, shopify_order_id, created_at);
CREATE INDEX IF NOT EXISTS idx_order_stage_events_stage
  ON order_stage_events (shop_domain, to_stage, created_at);

-- ---------------------------------------------------------------------------
-- Contact sequence details on the existing contact log (SOP §9)
-- ---------------------------------------------------------------------------
ALTER TABLE sales_contact_logs ADD COLUMN channel TEXT
  CHECK (channel IS NULL OR channel IN ('call', 'whatsapp', 'message'));
ALTER TABLE sales_contact_logs ADD COLUMN purpose TEXT
  CHECK (purpose IS NULL OR purpose IN ('confirmation', 'scheduling', 'delivery', 'follow_up'));
ALTER TABLE sales_contact_logs ADD COLUMN sequence_step INTEGER;
ALTER TABLE sales_contact_logs ADD COLUMN next_contact_at TEXT;

-- ---------------------------------------------------------------------------
-- Shopify webhook idempotency (orders/create, orders/updated, orders/cancelled)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS webhook_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_domain TEXT NOT NULL,
  webhook_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  shopify_order_id TEXT,
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (shop_domain, webhook_id)
);

-- ---------------------------------------------------------------------------
-- Permission: record order confirmation outcomes (Order Confirmation Desk)
-- ---------------------------------------------------------------------------
INSERT OR IGNORE INTO permissions (code, name_ar, name_en, description) VALUES
  ('orders.confirm', 'تأكيد الطلبات', 'Confirm orders', 'Record order confirmation outcomes and the customer contact sequence');

INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'orders.confirm'
WHERE r.code IN ('admin', 'supervisor', 'sales');
