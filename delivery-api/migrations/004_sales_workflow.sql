-- Alreyada Sales Workflow
-- Adds one operational record per Shopify order. Existing tables/data are untouched.
CREATE TABLE IF NOT EXISTS sales_order_workflows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_domain TEXT NOT NULL,
  shopify_order_id TEXT NOT NULL,
  stock_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (stock_status IN ('pending', 'available', 'unavailable')),
  stock_notes TEXT,
  stock_checked_by_employee_id INTEGER,
  stock_checked_at TEXT,
  contact_status TEXT NOT NULL DEFAULT 'not_contacted'
    CHECK (contact_status IN ('not_contacted', 'answered', 'no_answer', 'busy', 'wrong_number', 'customer_confirmed', 'customer_declined')),
  contact_notes TEXT,
  shipping_method TEXT
    CHECK (shipping_method IS NULL OR shipping_method IN ('standard_free', 'local_route')),
  stage TEXT NOT NULL DEFAULT 'stock_check'
    CHECK (stage IN ('stock_check', 'ready_to_contact', 'customer_contacted', 'awaiting_customer_date', 'delivery_scheduled')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (shop_domain, shopify_order_id),
  FOREIGN KEY (stock_checked_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_sales_order_workflows_shop_stage
  ON sales_order_workflows (shop_domain, stage, updated_at DESC);
