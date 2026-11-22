-- Roll back migration 009 (Operations Phase 1). Run ONLY after the Worker has
-- been rolled back to a version that does not use these columns/tables
-- (the version deployed before Phase 1, 0697b800-5e00-4d31-967b-7dc84e98803d).
-- It removes only what 009 added; existing data in other columns is untouched.
-- Data recorded by Phase 1 in these columns/tables (confirmation results, stage
-- history, webhook ids) is lost: export first if it must be kept.

DROP INDEX IF EXISTS idx_sow_confirmation;
DROP INDEX IF EXISTS idx_sow_ops_stage;
DROP INDEX IF EXISTS idx_sow_cancel_risk;

ALTER TABLE sales_order_workflows DROP COLUMN ops_stage;
ALTER TABLE sales_order_workflows DROP COLUMN confirmation_status;
ALTER TABLE sales_order_workflows DROP COLUMN confirmation_checklist_json;
ALTER TABLE sales_order_workflows DROP COLUMN confirmation_missing_json;
ALTER TABLE sales_order_workflows DROP COLUMN confirmed_by_employee_id;
ALTER TABLE sales_order_workflows DROP COLUMN confirmed_at;
ALTER TABLE sales_order_workflows DROP COLUMN next_contact_at;
ALTER TABLE sales_order_workflows DROP COLUMN order_created_at;
ALTER TABLE sales_order_workflows DROP COLUMN order_total;
ALTER TABLE sales_order_workflows DROP COLUMN order_currency;
ALTER TABLE sales_order_workflows DROP COLUMN order_value_segment;
ALTER TABLE sales_order_workflows DROP COLUMN order_source;
ALTER TABLE sales_order_workflows DROP COLUMN shopify_cancelled_at;
ALTER TABLE sales_order_workflows DROP COLUMN cancel_risk;
ALTER TABLE sales_order_workflows DROP COLUMN cancel_risk_reason;
ALTER TABLE sales_order_workflows DROP COLUMN cancel_risk_at;
ALTER TABLE sales_order_workflows DROP COLUMN cancel_risk_by_employee_id;
ALTER TABLE sales_order_workflows DROP COLUMN cancel_risk_outcome;
ALTER TABLE sales_order_workflows DROP COLUMN cancel_risk_resolved_at;
ALTER TABLE sales_order_workflows DROP COLUMN cancel_risk_resolved_by_employee_id;

ALTER TABLE sales_contact_logs DROP COLUMN channel;
ALTER TABLE sales_contact_logs DROP COLUMN purpose;
ALTER TABLE sales_contact_logs DROP COLUMN sequence_step;
ALTER TABLE sales_contact_logs DROP COLUMN next_contact_at;

DROP TABLE IF EXISTS order_stage_events;
DROP TABLE IF EXISTS webhook_events;

DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code = 'orders.confirm');
DELETE FROM permissions WHERE code = 'orders.confirm';
DELETE FROM app_settings WHERE key = 'ops.order_poll_cursor';

DELETE FROM d1_migrations WHERE name = '009_order_confirmation.sql';
