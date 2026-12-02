-- Rollback for migration 010 (Nile P0). Run ONLY after the Worker has been rolled back
-- to the pre-010 version. Removes only what 010 added; existing roles, permissions,
-- employees and activity_logs rows are untouched.
-- Stops at the guard below, before changing anything, if any employee holds a new role: reassign first.
--   SELECT e.id, r.code FROM employees e JOIN roles r ON r.id = e.role_id
--   WHERE r.code IN ('retention','purchasing','finance','sales_manager','after_sales');

-- Guard: fails here, before any change, if an employee still holds a new role.
CREATE TABLE IF NOT EXISTS _rollback_010_guard (n INTEGER CHECK (n = 0));
INSERT INTO _rollback_010_guard SELECT COUNT(*) FROM employees e JOIN roles r ON r.id = e.role_id
  WHERE r.code IN ('retention','purchasing','finance','sales_manager','after_sales');
DROP TABLE _rollback_010_guard;

DROP INDEX IF EXISTS idx_activity_logs_action_created;
DROP INDEX IF EXISTS idx_outbox_status_next;
DROP TABLE IF EXISTS outbox;
DROP TABLE IF EXISTS idempotency_keys;

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN (
  'board.view','approvals.decide','express.book','orders.cancel.request','retention.manage',
  'purchasing.manage','returns.receive','returns.collect','returns.inspect','finance.collect',
  'refunds.record','discounts.approve','tickets.create','tickets.comment','tickets.manage',
  'tickets.prioritize','orders.close','settings.view','kb.manage'));
DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE code IN
  ('retention','purchasing','finance','sales_manager','after_sales'));
DELETE FROM permissions WHERE code IN (
  'board.view','approvals.decide','express.book','orders.cancel.request','retention.manage',
  'purchasing.manage','returns.receive','returns.collect','returns.inspect','finance.collect',
  'refunds.record','discounts.approve','tickets.create','tickets.comment','tickets.manage',
  'tickets.prioritize','orders.close','settings.view','kb.manage');
-- employees.role_id REFERENCES roles ON DELETE RESTRICT, so this fails (and the
-- rollback stops) if an employee still holds one of the new roles.
DELETE FROM roles WHERE code IN ('retention','purchasing','finance','sales_manager','after_sales');

DELETE FROM d1_migrations WHERE name = '010_nile_roles_permissions.sql';
