-- Synthetic STAGING fixtures (fake shop, fake staff, fake orders). No production data.
-- Shop 'nile-staging-fixture.myshopify.com' does not exist; Shopify user ids 9001-9009 are fake.
-- Safe to re-run: every insert is INSERT OR IGNORE on a unique key.
INSERT OR IGNORE INTO employees (shop_domain, shopify_user_id, display_name, role_id, status, activated_at) SELECT 'nile-staging-fixture.myshopify.com', '9001', 'Fixture Admin', id, 'active', CURRENT_TIMESTAMP FROM roles WHERE code = 'admin';
INSERT OR IGNORE INTO employees (shop_domain, shopify_user_id, display_name, role_id, status, activated_at) SELECT 'nile-staging-fixture.myshopify.com', '9002', 'Fixture Supervisor', id, 'active', CURRENT_TIMESTAMP FROM roles WHERE code = 'supervisor';
INSERT OR IGNORE INTO employees (shop_domain, shopify_user_id, display_name, role_id, status, activated_at) SELECT 'nile-staging-fixture.myshopify.com', '9003', 'Fixture Sales', id, 'active', CURRENT_TIMESTAMP FROM roles WHERE code = 'sales';
INSERT OR IGNORE INTO employees (shop_domain, shopify_user_id, display_name, role_id, status, activated_at) SELECT 'nile-staging-fixture.myshopify.com', '9004', 'Fixture Warehouse', id, 'active', CURRENT_TIMESTAMP FROM roles WHERE code = 'warehouse';
INSERT OR IGNORE INTO employees (shop_domain, shopify_user_id, display_name, role_id, status, activated_at) SELECT 'nile-staging-fixture.myshopify.com', '9005', 'Fixture Branch', id, 'active', CURRENT_TIMESTAMP FROM roles WHERE code = 'branch_staff';
INSERT OR IGNORE INTO employees (shop_domain, shopify_user_id, display_name, role_id, status, activated_at) SELECT 'nile-staging-fixture.myshopify.com', '9006', 'Fixture Shipping', id, 'active', CURRENT_TIMESTAMP FROM roles WHERE code = 'delivery_manager';
INSERT OR IGNORE INTO employees (shop_domain, shopify_user_id, display_name, role_id, status, activated_at) SELECT 'nile-staging-fixture.myshopify.com', '9007', 'Fixture Driver', id, 'active', CURRENT_TIMESTAMP FROM roles WHERE code = 'driver';
INSERT OR IGNORE INTO employees (shop_domain, shopify_user_id, display_name, role_id, status, activated_at) SELECT 'nile-staging-fixture.myshopify.com', '9008', 'Fixture Suspended', id, 'suspended', CURRENT_TIMESTAMP FROM roles WHERE code = 'sales';
INSERT OR IGNORE INTO employees (shop_domain, shopify_user_id, display_name, role_id, status, activated_at) SELECT 'nile-staging-fixture.myshopify.com', '9009', 'Fixture Role Test', id, 'active', CURRENT_TIMESTAMP FROM roles WHERE code = 'sales';

INSERT OR IGNORE INTO delivery_areas (governorate_id, name_ar, name_en, area_type)
SELECT id, 'منطقة اختبار', 'Fixture Area', 'district' FROM governorates WHERE code = 'alexandria';
INSERT OR IGNORE INTO delivery_routes (shop_domain, code, name_ar, default_capacity, created_by_employee_id)
SELECT 'nile-staging-fixture.myshopify.com', 'FIX-1', 'خط اختبار', 10, id FROM employees WHERE shopify_user_id = '9001';
INSERT OR IGNORE INTO delivery_route_days (route_id, weekday, enabled) SELECT id, 0, 1 FROM delivery_routes WHERE code = 'FIX-1';
INSERT OR IGNORE INTO delivery_route_days (route_id, weekday, enabled) SELECT id, 1, 1 FROM delivery_routes WHERE code = 'FIX-1';
INSERT OR IGNORE INTO delivery_route_days (route_id, weekday, enabled) SELECT id, 2, 1 FROM delivery_routes WHERE code = 'FIX-1';
INSERT OR IGNORE INTO delivery_route_days (route_id, weekday, enabled) SELECT id, 3, 1 FROM delivery_routes WHERE code = 'FIX-1';
INSERT OR IGNORE INTO delivery_route_days (route_id, weekday, enabled) SELECT id, 4, 1 FROM delivery_routes WHERE code = 'FIX-1';
INSERT OR IGNORE INTO delivery_route_days (route_id, weekday, enabled) SELECT id, 5, 1 FROM delivery_routes WHERE code = 'FIX-1';
INSERT OR IGNORE INTO delivery_route_days (route_id, weekday, enabled) SELECT id, 6, 1 FROM delivery_routes WHERE code = 'FIX-1';
INSERT OR IGNORE INTO delivery_route_slots (route_id, route_day_id, start_time, end_time, capacity_override)
SELECT d.route_id, d.id, '10:00', '14:00', 3 FROM delivery_route_days d JOIN delivery_routes r ON r.id = d.route_id WHERE r.code = 'FIX-1';
INSERT OR IGNORE INTO delivery_route_areas (route_id, area_id, stop_order)
SELECT r.id, a.id, 1 FROM delivery_routes r, delivery_areas a WHERE r.code = 'FIX-1' AND a.name_en = 'Fixture Area';

INSERT OR IGNORE INTO sales_order_workflows (shop_domain, shopify_order_id, order_name, stage, contact_status, ops_stage, confirmation_status, fulfillment_type, fulfillment_status)
VALUES ('nile-staging-fixture.myshopify.com', 'gid://shopify/Order/990001', '#F1', 'stock_check', 'not_contacted', 'confirmation', 'pending', NULL, NULL),
       ('nile-staging-fixture.myshopify.com', 'gid://shopify/Order/990002', '#F2', 'delivery_scheduled', 'customer_confirmed', 'scheduled', 'confirmed', 'gdl', 'gdl_booked'),
       ('nile-staging-fixture.myshopify.com', 'gid://shopify/Order/990003', '#F3', 'in_fulfillment', 'customer_confirmed', 'preparing', 'confirmed', 'pickup', 'pickup_preparing');

INSERT OR IGNORE INTO delivery_bookings (shop_domain, shopify_order_id, route_id, route_slot_id, area_id, delivery_date, customer_name, status, booking_type)
SELECT 'nile-staging-fixture.myshopify.com', 'gid://shopify/Order/990002', s.route_id, s.id, a.id, '2030-01-07', 'Fixture Customer', 'scheduled', 'gdl'
FROM delivery_route_slots s JOIN delivery_routes r ON r.id = s.route_id, delivery_areas a
WHERE r.code = 'FIX-1' AND a.name_en = 'Fixture Area' LIMIT 1;

INSERT INTO order_stage_events (shop_domain, shopify_order_id, from_stage, to_stage, reason)
SELECT 'nile-staging-fixture.myshopify.com', 'gid://shopify/Order/990002', 'confirmed', 'scheduled', 'fixture'
WHERE NOT EXISTS (SELECT 1 FROM order_stage_events WHERE shopify_order_id = 'gid://shopify/Order/990002');
INSERT INTO activity_logs (shop_domain, actor_employee_id, action, entity_type, entity_id)
SELECT 'nile-staging-fixture.myshopify.com', id, 'fixture.created', 'order', 'gid://shopify/Order/990001' FROM employees
WHERE shopify_user_id = '9001' AND NOT EXISTS (SELECT 1 FROM activity_logs WHERE action = 'fixture.created');
