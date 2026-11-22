-- Roll back migration 008. Run ONLY after the Worker has been rolled back to a
-- version that does not use these columns (5422ae64-868e-4806-acac-67bdf53d5e79).
-- 1) Drop the three columns added by 008 (no data in other columns is touched).
-- 2) Then remove ONLY the 008 tracking row, so 008 shows as pending again.
--    The 001-007 tracking rows are kept.
ALTER TABLE branch_settings DROP COLUMN shopify_status;
ALTER TABLE branch_settings DROP COLUMN last_synced_at;
ALTER TABLE order_sync_jobs DROP COLUMN lock_until;
DELETE FROM d1_migrations WHERE name = '008_locations_sync_and_delivery_fulfillment.sql';
