-- Rollback for migration 011 (Nile P1). Run ONLY after the Worker has been rolled
-- back to the 010 version (the 011 Worker reads ops_holidays and approval_requests).
--
-- This DROPS the holidays and approval-request tables. Export them first
-- (ops/release-011.md §8) if anything was entered after the release.
-- Roles, permissions, employees, orders and activity_logs rows are untouched.

DROP INDEX IF EXISTS idx_activity_logs_actor_action_created;
DROP INDEX IF EXISTS uq_idempotency_keys_actor;
DROP INDEX IF EXISTS idx_approval_requests_status;
DROP INDEX IF EXISTS uq_approval_requests_open;
DROP TABLE IF EXISTS approval_requests;
DROP INDEX IF EXISTS idx_ops_holidays_shop_dates;
DROP TABLE IF EXISTS ops_holidays;

-- Restore the exact pre-011 label so the database matches the 010 Worker and the
-- 010 verification queries. (The label is wrong; re-apply 011 to fix it again.)
UPDATE roles SET name_ar = 'مرهم العملاء'
WHERE code = 'retention' AND name_ar = 'الاحتفاظ بالعملاء';

DELETE FROM d1_migrations WHERE name = '011_nile_p1_holidays_approvals.sql';
