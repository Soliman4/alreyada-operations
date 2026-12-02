-- Nile App P0 · Migration 010: roles, permission keys, idempotency and outbox.
--
-- ADDITIVE ONLY. Nothing is dropped, renamed or updated. Existing roles keep every
-- permission they have today; this file only inserts new rows and creates new tables.
-- Rollback: ops/rollback-010.sql. Procedure: docs/NILE_APP_AUDIT.md §6 (P0).
--
-- Role mapping (owner decision, 2 Dec 2026): ADM=admin, TL=supervisor, CS=sales,
-- WH=warehouse, BR=branch_staff, EXP=delivery_manager. New: RR, BUY, FIN, SM, AS.
-- The "own items only" (○) cells of the matrix are enforced in the Worker, not here.
-- Admin is deliberately NOT given finance.collect or refunds.record: only Finance
-- may record refunds.

-- 1. New roles -------------------------------------------------------------------
INSERT OR IGNORE INTO roles (code, name_ar, name_en) VALUES
  ('retention',     'مرهم العملاء',  'Resolution & Retention'),
  ('purchasing',    'المشتريات',     'Purchasing'),
  ('finance',       'المالية',       'Finance'),
  ('sales_manager', 'مدير المبيعات', 'Sales Manager'),
  ('after_sales',   'ما بعد البيع',  'After-sales');

-- 2. New permission keys (docs/04-permissions.md) ---------------------------------
INSERT OR IGNORE INTO permissions (code, name_ar, name_en, description) VALUES
  ('board.view',            'لوحة المدير',             'Manager board',            'View the manager board'),
  ('approvals.decide',      'البت في الموافقات',        'Decide approvals',         'Approve or reject exceptions and cancellations (never own requests)'),
  ('express.book',          'حجز إكسبريس',             'Book Express',             'Offer and book Express delivery'),
  ('orders.cancel.request', 'طلب إلغاء',               'Request cancellation',     'Submit a cancellation request (nothing is cancelled at request time)'),
  ('retention.manage',      'محاولات الاحتفاظ',        'Manage retention',         'Record retention attempts'),
  ('purchasing.manage',     'المشتريات',               'Manage purchasing',        'Answer shortage tickets'),
  ('returns.receive',       'استلام المرتجع بالمخزن',   'Receive returns',          'Receive a return at the warehouse'),
  ('returns.collect',       'جمع المرتجع من العميل',    'Collect returns',          'Collect a return from the customer'),
  ('returns.inspect',       'فحص المرتجع',             'Inspect returns',          'Inspect a returned item'),
  ('finance.collect',       'تأكيد التحصيل',           'Confirm collection',       'Confirm money received'),
  ('refunds.record',        'تسجيل الاسترداد',          'Record refunds',           'Record a refund (Finance only)'),
  ('discounts.approve',     'اعتماد الخصم',            'Approve discounts',        'Approve a discount above the configured limit'),
  ('tickets.create',        'إنشاء تذكرة',             'Create tickets',           'Create problem, at-risk and carrying tickets'),
  ('tickets.comment',       'التعليق على التذاكر',      'Comment on tickets',       'Comment and attach on any ticket'),
  ('tickets.manage',        'إدارة التذاكر',           'Manage tickets',           'Next step, transfer, resolve, reopen, escalate'),
  ('tickets.prioritize',    'أولوية التذاكر',          'Prioritize tickets',       'Change ticket priority'),
  ('orders.close',          'إغلاق الطلب',             'Close orders',             'Send the survey and close an order'),
  ('settings.view',         'عرض الإعدادات',           'View settings',            'View settings (changing them needs integrations.manage)'),
  ('kb.manage',             'إدارة قاعدة المعرفة',      'Manage knowledge base',    'Edit knowledge base articles');

-- 3. Grants (✓ and ○ cells of the matrix) -----------------------------------------
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON (
     (r.code = 'admin' AND p.code IN ('board.view','approvals.decide','express.book','orders.cancel.request',
        'retention.manage','purchasing.manage','returns.receive','returns.collect','returns.inspect',
        'discounts.approve','tickets.create','tickets.comment','tickets.manage','tickets.prioritize',
        'orders.close','settings.view','kb.manage'))
  OR (r.code = 'supervisor' AND p.code IN ('board.view','approvals.decide','express.book','orders.cancel.request',
        'retention.manage','purchasing.manage','returns.receive','returns.collect','returns.inspect',
        'tickets.create','tickets.comment','tickets.manage','tickets.prioritize','orders.close',
        'settings.view','kb.manage'))
  OR (r.code = 'sales' AND p.code IN ('express.book','orders.cancel.request','tickets.create','tickets.comment',
        'tickets.manage','orders.close','settings.view'))
  OR (r.code = 'retention' AND p.code IN ('orders.view','orders.confirm','express.book','orders.cancel.request',
        'retention.manage','tickets.create','tickets.comment','tickets.manage','settings.view'))
  OR (r.code = 'warehouse' AND p.code IN ('returns.receive','tickets.create','tickets.comment','tickets.manage','settings.view'))
  OR (r.code = 'purchasing' AND p.code IN ('orders.view','purchasing.manage','tickets.create','tickets.comment',
        'tickets.manage','settings.view'))
  OR (r.code = 'finance' AND p.code IN ('orders.view','finance.collect','refunds.record','tickets.create',
        'tickets.comment','tickets.manage','settings.view'))
  OR (r.code = 'sales_manager' AND p.code IN ('orders.view','board.view','discounts.approve','tickets.create',
        'tickets.comment','tickets.manage','settings.view'))
  OR (r.code = 'after_sales' AND p.code IN ('orders.view','returns.inspect','tickets.create','tickets.comment',
        'tickets.manage','settings.view'))
  OR (r.code = 'delivery_manager' AND p.code IN ('returns.collect','tickets.create','tickets.comment',
        'tickets.manage','settings.view'))
  OR (r.code = 'branch_staff' AND p.code IN ('tickets.create','tickets.comment','tickets.manage','settings.view'))
);

-- 4. Idempotency keys: a repeated POST with the same Idempotency-Key returns the
--    stored response instead of acting twice. Rows can be purged after 7 days.
CREATE TABLE IF NOT EXISTS idempotency_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_domain TEXT NOT NULL,
  employee_id INTEGER,
  idem_key TEXT NOT NULL,
  route TEXT NOT NULL,
  request_hash TEXT,
  status_code INTEGER,
  response_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (shop_domain, employee_id, idem_key)
);

-- 5. Outbox: external side effects (Shopify, messages, integrations) are queued
--    here and sent by the cron. Nothing writes to it until a later phase enables a
--    flag; customer messages stay off (owner decision).
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_domain TEXT NOT NULL,
  channel TEXT NOT NULL,
  event_type TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  next_attempt_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  dedupe_key TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_outbox_status_next ON outbox (status, next_attempt_at);

-- 6. Refused actions are written to the existing activity_logs table
--    (action = 'permission.rejected'); this index keeps that audit view fast.
CREATE INDEX IF NOT EXISTS idx_activity_logs_action_created ON activity_logs (action, created_at);
