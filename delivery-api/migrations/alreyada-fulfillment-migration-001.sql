-- Alreyada Fulfillment App
-- Migration 001: employee identity, roles, permissions, and activity log
-- Target: existing Cloudflare D1 database (dev store)
--
-- SAFETY:
-- 1) This migration does NOT drop, rename, or recreate any existing delivery tables.
-- 2) It does NOT modify governorates, governorate_aliases, delivery_days, or delivery_slots.
-- 3) Run only after taking a D1 backup and confirming the target database is the DEV database.
-- 4) The known Admin bootstrap identity below is scoped to the dev shop domain.

PRAGMA foreign_keys = ON;


CREATE TABLE IF NOT EXISTS roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    is_system INTEGER NOT NULL DEFAULT 1 CHECK (is_system IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS permissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    description TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS role_permissions (
    role_id INTEGER NOT NULL,
    permission_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (role_id, permission_id),
    FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
    FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    shop_domain TEXT NOT NULL,
    shopify_user_id TEXT NOT NULL,
    display_name TEXT,
    email TEXT,
    role_id INTEGER,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'suspended')),
    branch_location_id TEXT,
    invited_by INTEGER,
    activated_by INTEGER,
    activated_at TEXT,
    last_seen_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (shop_domain, shopify_user_id),
    FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE RESTRICT,
    FOREIGN KEY (invited_by) REFERENCES employees(id) ON DELETE SET NULL,
    FOREIGN KEY (activated_by) REFERENCES employees(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    shop_domain TEXT NOT NULL,
    actor_employee_id INTEGER,
    action TEXT NOT NULL,
    entity_type TEXT,
    entity_id TEXT,
    before_json TEXT,
    after_json TEXT,
    metadata_json TEXT,
    ip_address TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (actor_employee_id) REFERENCES employees(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_employees_shop_status
    ON employees (shop_domain, status);

CREATE INDEX IF NOT EXISTS idx_employees_shop_role
    ON employees (shop_domain, role_id);

CREATE INDEX IF NOT EXISTS idx_activity_logs_shop_created
    ON activity_logs (shop_domain, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_activity_logs_actor_created
    ON activity_logs (actor_employee_id, created_at DESC);

-- Seed the app's standard roles. Existing rows are left unchanged.
INSERT OR IGNORE INTO roles (code, name_ar, name_en) VALUES
    ('admin', 'مدير النظام', 'Admin'),
    ('supervisor', 'مشرف', 'Supervisor'),
    ('sales', 'المبيعات', 'Sales'),
    ('warehouse', 'المخزن', 'Warehouse'),
    ('branch_staff', 'موظف فرع', 'Branch Staff'),
    ('delivery_manager', 'مدير التوصيل', 'Delivery Manager'),
    ('driver', 'سائق', 'Driver');

-- Seed permissions. These are application permissions, not Shopify API scopes.
INSERT OR IGNORE INTO permissions (code, name_ar, name_en, description) VALUES
    ('employees.view', 'عرض الموظفين', 'View employees', 'View employee accounts and statuses'),
    ('employees.manage', 'إدارة الموظفين', 'Manage employees', 'Activate, suspend, and assign roles to employees'),
    ('roles.manage', 'إدارة الأدوار', 'Manage roles', 'Manage role and permission assignments'),
    ('orders.view', 'عرض الطلبات', 'View orders', 'View Shopify orders in the fulfillment app'),
    ('orders.claim', 'استلام متابعة الطلب', 'Claim sales order', 'Claim an unassigned order for sales follow-up'),
    ('orders.reassign', 'إعادة تعيين الطلب', 'Reassign orders', 'Reassign an order to another employee'),
    ('orders.sales_update', 'تحديث متابعة المبيعات', 'Update sales stage', 'Update sales follow-up and confirmation status'),
    ('orders.inventory_update', 'تحديث حالة التجهيز', 'Update inventory stage', 'Update warehouse preparation status'),
    ('transfers.manage', 'إدارة التحويلات', 'Manage transfers', 'Create, dispatch, and receive stock transfers'),
    ('pickup.manage', 'إدارة الاستلام من الفرع', 'Manage pickup', 'Prepare and mark branch pickup orders ready'),
    ('delivery.schedule.view', 'عرض جدول التوصيل', 'View delivery schedule', 'View governorate delivery schedules'),
    ('delivery.schedule.manage', 'إدارة جدول التوصيل', 'Manage delivery schedule', 'Create and edit delivery days and time slots'),
    ('delivery.booking.manage', 'إدارة حجوزات التوصيل', 'Manage delivery bookings', 'Book and reschedule delivery slots'),
    ('dispatch.manage', 'إدارة التوزيع', 'Manage dispatch', 'Create routes and assign drivers'),
    ('driver.jobs.view', 'عرض مهام السائق', 'View driver jobs', 'View delivery jobs assigned to the driver'),
    ('driver.jobs.update', 'تحديث حالة التوصيل', 'Update delivery job', 'Update delivery attempt and completion status'),
    ('activity_logs.view', 'عرض سجل النشاط', 'View activity logs', 'View employee activity history');

-- Admin receives every permission.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r CROSS JOIN permissions p
WHERE r.code = 'admin';

-- Supervisor: operational oversight and reassignment, but not employee/role administration.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'employees.view',
    'orders.view',
    'orders.reassign',
    'orders.sales_update',
    'orders.inventory_update',
    'transfers.manage',
    'pickup.manage',
    'delivery.schedule.view',
    'delivery.booking.manage',
    'dispatch.manage',
    'activity_logs.view'
)
WHERE r.code = 'supervisor';

-- Sales.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'orders.view',
    'orders.claim',
    'orders.sales_update',
    'delivery.schedule.view',
    'delivery.booking.manage'
)
WHERE r.code = 'sales';

-- Warehouse.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'orders.view',
    'orders.inventory_update',
    'transfers.manage'
)
WHERE r.code = 'warehouse';

-- Branch staff.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'orders.view',
    'orders.inventory_update',
    'pickup.manage',
    'transfers.manage'
)
WHERE r.code = 'branch_staff';

-- Delivery manager.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'orders.view',
    'delivery.schedule.view',
    'delivery.schedule.manage',
    'delivery.booking.manage',
    'dispatch.manage'
)
WHERE r.code = 'delivery_manager';

-- Driver.
INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'driver.jobs.view',
    'driver.jobs.update'
)
WHERE r.code = 'driver';

-- Bootstrap the first Admin for the DEV store only.
-- The Worker must still verify the Shopify session token and match BOTH shop + sub.
INSERT OR IGNORE INTO employees (
    shop_domain,
    shopify_user_id,
    display_name,
    role_id,
    status,
    activated_at
)
SELECT
    'alreyada-checkout-test.myshopify.com',
    '107628200166',
    'Initial Admin',
    r.id,
    'active',
    CURRENT_TIMESTAMP
FROM roles r
WHERE r.code = 'admin';


-- Verification queries (run separately after the migration):
-- SELECT code, name_en FROM roles ORDER BY id;
-- SELECT code, COUNT(*) AS permission_count
-- FROM role_permissions rp
-- JOIN roles r ON r.id = rp.role_id
-- GROUP BY r.code ORDER BY r.code;
-- SELECT shop_domain, shopify_user_id, status, role_id
-- FROM employees;
