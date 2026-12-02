-- Nile App P1 · Migration 011: Retention label, holidays, approval requests,
-- idempotency fix.
--
-- ADDITIVE. New tables and indexes only, plus one approved label correction
-- (owner decision: الاحتفاظ بالعملاء replaces the wrong «مرهم العملاء»; 010 is not edited).
-- No existing column, row or grant is removed. Re-running this file is safe.
-- Rollback: ops/rollback-011.sql. Release steps: ops/release-011.md.

-- 1. Retention role label (approved correction) ------------------------------------
UPDATE roles SET name_ar = 'الاحتفاظ بالعملاء'
WHERE code = 'retention' AND name_ar = 'مرهم العملاء';

-- 2. Holidays (owner decision: entered by hand in Settings; multi-day such as Eid).
--    Dates are Cairo calendar dates (YYYY-MM-DD), both ends inclusive. The SLA
--    clock skips every day inside a holiday.
CREATE TABLE IF NOT EXISTS ops_holidays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_domain TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  start_date TEXT NOT NULL CHECK (start_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  end_date TEXT NOT NULL CHECK (end_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_by_employee_id INTEGER,
  updated_by_employee_id INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (end_date >= start_date),
  FOREIGN KEY (created_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL,
  FOREIGN KEY (updated_by_employee_id) REFERENCES employees(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_ops_holidays_shop_dates ON ops_holidays (shop_domain, start_date, end_date);

-- 3. Approval requests. P1 uses kind 'confirmation_exception' (confirm an order
--    with checklist items missing, after a team leader approves). The requester
--    can never decide their own request: enforced in the Worker AND here.
CREATE TABLE IF NOT EXISTS approval_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_domain TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('confirmation_exception')),
  shopify_order_id TEXT NOT NULL,
  order_name TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 1000),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'used', 'withdrawn')),
  requested_by_employee_id INTEGER NOT NULL,
  decided_by_employee_id INTEGER,
  decision_note TEXT,
  decided_at TEXT,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (decided_by_employee_id IS NULL OR decided_by_employee_id <> requested_by_employee_id),
  CHECK ((status = 'pending') = (decided_by_employee_id IS NULL) OR status = 'withdrawn'),
  FOREIGN KEY (requested_by_employee_id) REFERENCES employees(id) ON DELETE RESTRICT,
  FOREIGN KEY (decided_by_employee_id) REFERENCES employees(id) ON DELETE RESTRICT
);
-- At most one open (pending or approved-unused) request per order and kind.
CREATE UNIQUE INDEX IF NOT EXISTS uq_approval_requests_open
  ON approval_requests (shop_domain, shopify_order_id, kind) WHERE status IN ('pending', 'approved');
CREATE INDEX IF NOT EXISTS idx_approval_requests_status ON approval_requests (shop_domain, status, created_at);

-- 4. Idempotency (P0 audit finding 1). The 010 constraint
--    UNIQUE (shop_domain, employee_id, idem_key) lets duplicates through when
--    employee_id is NULL, because SQL treats NULLs as distinct. This index treats
--    "no employee" as one value, so the same key can be stored only once.
CREATE UNIQUE INDEX IF NOT EXISTS uq_idempotency_keys_actor
  ON idempotency_keys (shop_domain, COALESCE(employee_id, 0), idem_key);

-- 5. Refused-action dedupe (P0 audit finding 2) reads recent rows by actor.
CREATE INDEX IF NOT EXISTS idx_activity_logs_actor_action_created
  ON activity_logs (actor_employee_id, action, created_at);
