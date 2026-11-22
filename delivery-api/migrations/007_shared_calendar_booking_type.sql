-- Alreyada: final three-method model (POS Branch Pickup, Local GDL, Express)
-- Migration 007: make shared-calendar bookings distinguishable by workflow type.
--
-- SAFETY: purely additive. One nullable column; no table rebuild, no data change.
-- The booking validity/capacity triggers are untouched: GDL and Express share the
-- same route-slot capacity, exactly as the existing triggers count it.

ALTER TABLE delivery_bookings ADD COLUMN booking_type TEXT
  CHECK (booking_type IS NULL OR booking_type IN ('gdl', 'express'));

CREATE INDEX IF NOT EXISTS idx_delivery_bookings_type_date
  ON delivery_bookings (shop_domain, booking_type, delivery_date);
