-- Record migrations 004-008 as applied in Wrangler's tracking table.
-- 004-007 were applied manually (d1 execute --file) and 008 is applied the same
-- way, so without these rows `wrangler d1 migrations apply` would re-run them.
-- Idempotent: rows that already exist are skipped. Names must match the files in
-- delivery-api/migrations exactly (no paths, no escaping).
INSERT INTO d1_migrations (name)
SELECT v FROM (
  SELECT '004_sales_workflow.sql' AS v
  UNION ALL SELECT '005_sales_customer_contact.sql'
  UNION ALL SELECT '006_fulfillment_engine.sql'
  UNION ALL SELECT '007_shared_calendar_booking_type.sql'
  UNION ALL SELECT '008_locations_sync_and_delivery_fulfillment.sql'
)
WHERE v NOT IN (SELECT name FROM d1_migrations);
