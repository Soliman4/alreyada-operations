-- Migration 008: Shopify Locations sync status + Delivered fulfillment lock.
--
-- SAFETY: purely additive. Adds nullable columns only. No table is dropped,
-- rebuilt or rewritten; no row is deleted or changed. Existing branch
-- preferences (pickup_enabled, slug) are untouched.
--
-- branch_settings.shopify_status
--   'active'   location exists in Shopify and is active
--   'inactive' location exists in Shopify but is deactivated
--   'missing'  location no longer returned by Shopify (record kept for history)
--   NULL       not synced since this migration (treated as active)
ALTER TABLE branch_settings ADD COLUMN shopify_status TEXT
  CHECK (shopify_status IS NULL OR shopify_status IN ('active', 'inactive', 'missing'));
ALTER TABLE branch_settings ADD COLUMN last_synced_at TEXT;

-- Short lease so two "Delivered" presses can never send two fulfillmentCreate
-- requests for the same order at the same time.
ALTER TABLE order_sync_jobs ADD COLUMN lock_until TEXT;
