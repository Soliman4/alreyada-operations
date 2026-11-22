-- Alreyada Fulfillment App
-- Migration 003: Local Delivery Routes, Areas, Bookings, Call Logs and Dispatch
--
-- SAFETY:
-- 1) Adds new tables only. Does not alter or delete existing tables/data.
-- 2) Keeps the legacy governorate delivery_days/delivery_slots schedule separate.
-- 3) A route may cover multiple areas; an area may belong to multiple routes.
-- 4) Capacity is shared by all areas on the same route slot and delivery date.
-- 5) Cancelled bookings release capacity. All other booking states consume it.
--
-- Apply to the LOCAL D1 database first. Do not run against --remote yet.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS delivery_areas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    governorate_id INTEGER NOT NULL,
    parent_area_id INTEGER,
    name_ar TEXT NOT NULL,
    name_en TEXT,
    area_type TEXT NOT NULL
        CHECK (area_type IN ('city', 'markaz', 'district', 'village')),
    active INTEGER NOT NULL DEFAULT 1
        CHECK (active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (governorate_id)
        REFERENCES governorates(id) ON DELETE RESTRICT,
    FOREIGN KEY (parent_area_id)
        REFERENCES delivery_areas(id) ON DELETE RESTRICT,
    UNIQUE (governorate_id, parent_area_id, name_ar, area_type)
);

CREATE INDEX IF NOT EXISTS idx_delivery_areas_governorate_active
    ON delivery_areas (governorate_id, active, area_type);

CREATE INDEX IF NOT EXISTS idx_delivery_areas_parent
    ON delivery_areas (parent_area_id, active);

CREATE TABLE IF NOT EXISTS delivery_routes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    shop_domain TEXT NOT NULL,
    code TEXT NOT NULL,
    name_ar TEXT NOT NULL,
    name_en TEXT,
    default_capacity INTEGER NOT NULL DEFAULT 30
        CHECK (default_capacity BETWEEN 1 AND 10000),
    active INTEGER NOT NULL DEFAULT 1
        CHECK (active IN (0, 1)),
    notes TEXT,
    created_by_employee_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (shop_domain, code),
    UNIQUE (id, shop_domain),
    FOREIGN KEY (created_by_employee_id)
        REFERENCES employees(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_delivery_routes_shop_active
    ON delivery_routes (shop_domain, active, code);

CREATE TABLE IF NOT EXISTS delivery_route_areas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    route_id INTEGER NOT NULL,
    area_id INTEGER NOT NULL,
    stop_order INTEGER NOT NULL DEFAULT 1
        CHECK (stop_order >= 1),
    active INTEGER NOT NULL DEFAULT 1
        CHECK (active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (route_id)
        REFERENCES delivery_routes(id) ON DELETE RESTRICT,
    FOREIGN KEY (area_id)
        REFERENCES delivery_areas(id) ON DELETE RESTRICT,
    UNIQUE (route_id, area_id),
    UNIQUE (route_id, stop_order)
);

CREATE INDEX IF NOT EXISTS idx_delivery_route_areas_area
    ON delivery_route_areas (area_id, active);

CREATE TABLE IF NOT EXISTS delivery_route_days (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    route_id INTEGER NOT NULL,
    weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
    enabled INTEGER NOT NULL DEFAULT 0
        CHECK (enabled IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (route_id)
        REFERENCES delivery_routes(id) ON DELETE RESTRICT,
    UNIQUE (route_id, weekday),
    UNIQUE (id, route_id)
);

CREATE TABLE IF NOT EXISTS delivery_route_slots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    route_id INTEGER NOT NULL,
    route_day_id INTEGER NOT NULL,
    start_time TEXT NOT NULL
        CHECK (strftime('%H:%M', start_time) = start_time),
    end_time TEXT NOT NULL
        CHECK (strftime('%H:%M', end_time) = end_time),
    capacity_override INTEGER
        CHECK (capacity_override IS NULL OR capacity_override BETWEEN 1 AND 10000),
    active INTEGER NOT NULL DEFAULT 1
        CHECK (active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (start_time < end_time),
    FOREIGN KEY (route_day_id, route_id)
        REFERENCES delivery_route_days(id, route_id) ON DELETE RESTRICT,
    UNIQUE (route_day_id, start_time, end_time),
    UNIQUE (id, route_id)
);

CREATE INDEX IF NOT EXISTS idx_delivery_route_slots_day_active
    ON delivery_route_slots (route_day_id, active, start_time);

CREATE TABLE IF NOT EXISTS delivery_bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    shop_domain TEXT NOT NULL,
    shopify_order_id TEXT NOT NULL,
    route_id INTEGER NOT NULL,
    route_slot_id INTEGER NOT NULL,
    area_id INTEGER NOT NULL,
    delivery_date TEXT NOT NULL
        CHECK (date(delivery_date) = delivery_date),
    customer_name TEXT,
    customer_phone TEXT,
    address_snapshot TEXT,
    status TEXT NOT NULL DEFAULT 'scheduled'
        CHECK (status IN (
            'scheduled',
            'confirmed',
            'ready_for_driver',
            'driver_picked_up',
            'delivered',
            'failed',
            'cancelled'
        )),
    confirmed_by_employee_id INTEGER,
    confirmed_at TEXT,
    created_by_employee_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (shop_domain, shopify_order_id),
    FOREIGN KEY (route_id)
        REFERENCES delivery_routes(id) ON DELETE RESTRICT,
    FOREIGN KEY (route_slot_id, route_id)
        REFERENCES delivery_route_slots(id, route_id) ON DELETE RESTRICT,
    FOREIGN KEY (area_id)
        REFERENCES delivery_areas(id) ON DELETE RESTRICT,
    FOREIGN KEY (confirmed_by_employee_id)
        REFERENCES employees(id) ON DELETE SET NULL,
    FOREIGN KEY (created_by_employee_id)
        REFERENCES employees(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_delivery_bookings_route_run
    ON delivery_bookings (route_id, route_slot_id, delivery_date, status);

CREATE INDEX IF NOT EXISTS idx_delivery_bookings_shop_date
    ON delivery_bookings (shop_domain, delivery_date, status);

CREATE INDEX IF NOT EXISTS idx_delivery_bookings_area_date
    ON delivery_bookings (area_id, delivery_date);

CREATE TABLE IF NOT EXISTS delivery_call_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id INTEGER NOT NULL,
    employee_id INTEGER,
    call_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    outcome TEXT NOT NULL
        CHECK (outcome IN (
            'answered',
            'no_answer',
            'busy',
            'wrong_number',
            'customer_confirmed',
            'customer_rescheduled',
            'customer_cancelled',
            'other'
        )),
    notes TEXT,
    customer_agreed INTEGER
        CHECK (customer_agreed IS NULL OR customer_agreed IN (0, 1)),
    selected_delivery_date TEXT,
    selected_route_slot_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (booking_id)
        REFERENCES delivery_bookings(id) ON DELETE RESTRICT,
    FOREIGN KEY (employee_id)
        REFERENCES employees(id) ON DELETE SET NULL,
    FOREIGN KEY (selected_route_slot_id)
        REFERENCES delivery_route_slots(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_delivery_call_logs_booking
    ON delivery_call_logs (booking_id, call_at DESC);

CREATE TABLE IF NOT EXISTS delivery_booking_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id INTEGER NOT NULL,
    actor_employee_id INTEGER,
    event_type TEXT NOT NULL,
    before_json TEXT,
    after_json TEXT,
    metadata_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (booking_id)
        REFERENCES delivery_bookings(id) ON DELETE RESTRICT,
    FOREIGN KEY (actor_employee_id)
        REFERENCES employees(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_delivery_booking_events_booking
    ON delivery_booking_events (booking_id, created_at DESC);

CREATE TABLE IF NOT EXISTS delivery_dispatches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id INTEGER NOT NULL,
    driver_employee_id INTEGER NOT NULL,
    assigned_by_employee_id INTEGER,
    status TEXT NOT NULL DEFAULT 'assigned'
        CHECK (status IN (
            'assigned',
            'picked_up',
            'delivered',
            'failed',
            'cancelled'
        )),
    assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    picked_up_at TEXT,
    delivered_at TEXT,
    failure_reason TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (booking_id)
        REFERENCES delivery_bookings(id) ON DELETE RESTRICT,
    FOREIGN KEY (driver_employee_id)
        REFERENCES employees(id) ON DELETE RESTRICT,
    FOREIGN KEY (assigned_by_employee_id)
        REFERENCES employees(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_delivery_dispatches_driver_status
    ON delivery_dispatches (driver_employee_id, status, assigned_at DESC);

CREATE INDEX IF NOT EXISTS idx_delivery_dispatches_booking
    ON delivery_dispatches (booking_id, assigned_at DESC);

-- Prevent bookings against disabled routes, days, slots, or areas not
-- assigned to the selected route.
CREATE TRIGGER IF NOT EXISTS trg_delivery_booking_validate_insert
BEFORE INSERT ON delivery_bookings
BEGIN
    SELECT CASE
        WHEN NOT EXISTS (
            SELECT 1
            FROM delivery_routes r
            JOIN delivery_route_slots s ON s.route_id = r.id
            JOIN delivery_route_days d ON d.id = s.route_day_id
            JOIN delivery_route_areas ra
              ON ra.route_id = r.id
             AND ra.area_id = NEW.area_id
             AND ra.active = 1
            JOIN delivery_areas a
              ON a.id = ra.area_id
             AND a.active = 1
            WHERE r.id = NEW.route_id
              AND r.shop_domain = NEW.shop_domain
              AND r.active = 1
              AND s.id = NEW.route_slot_id
              AND s.active = 1
              AND d.enabled = 1
        )
        THEN RAISE(ABORT, 'DELIVERY_ROUTE_OR_AREA_NOT_AVAILABLE')
    END;
END;

CREATE TRIGGER IF NOT EXISTS trg_delivery_booking_validate_update
BEFORE UPDATE OF shop_domain, route_id, route_slot_id, area_id
ON delivery_bookings
BEGIN
    SELECT CASE
        WHEN NOT EXISTS (
            SELECT 1
            FROM delivery_routes r
            JOIN delivery_route_slots s ON s.route_id = r.id
            JOIN delivery_route_days d ON d.id = s.route_day_id
            JOIN delivery_route_areas ra
              ON ra.route_id = r.id
             AND ra.area_id = NEW.area_id
             AND ra.active = 1
            JOIN delivery_areas a
              ON a.id = ra.area_id
             AND a.active = 1
            WHERE r.id = NEW.route_id
              AND r.shop_domain = NEW.shop_domain
              AND r.active = 1
              AND s.id = NEW.route_slot_id
              AND s.active = 1
              AND d.enabled = 1
        )
        THEN RAISE(ABORT, 'DELIVERY_ROUTE_OR_AREA_NOT_AVAILABLE')
    END;
END;

-- Enforce shared route-slot capacity in the database itself.
-- Every booking except 'cancelled' consumes capacity, including delivered/failed
-- attempts because those orders used a place on that route run.
CREATE TRIGGER IF NOT EXISTS trg_delivery_booking_capacity_insert
BEFORE INSERT ON delivery_bookings
WHEN NEW.status <> 'cancelled'
BEGIN
    SELECT CASE
        WHEN (
            SELECT COUNT(*)
            FROM delivery_bookings b
            WHERE b.route_id = NEW.route_id
              AND b.route_slot_id = NEW.route_slot_id
              AND b.delivery_date = NEW.delivery_date
              AND b.status <> 'cancelled'
        ) >= COALESCE(
            (
                SELECT s.capacity_override
                FROM delivery_route_slots s
                WHERE s.id = NEW.route_slot_id
                  AND s.route_id = NEW.route_id
            ),
            (
                SELECT r.default_capacity
                FROM delivery_routes r
                WHERE r.id = NEW.route_id
            )
        )
        THEN RAISE(ABORT, 'DELIVERY_ROUTE_CAPACITY_REACHED')
    END;
END;

CREATE TRIGGER IF NOT EXISTS trg_delivery_booking_capacity_update
BEFORE UPDATE OF route_id, route_slot_id, delivery_date, status
ON delivery_bookings
WHEN NEW.status <> 'cancelled'
BEGIN
    SELECT CASE
        WHEN (
            SELECT COUNT(*)
            FROM delivery_bookings b
            WHERE b.route_id = NEW.route_id
              AND b.route_slot_id = NEW.route_slot_id
              AND b.delivery_date = NEW.delivery_date
              AND b.status <> 'cancelled'
              AND b.id <> OLD.id
        ) >= COALESCE(
            (
                SELECT s.capacity_override
                FROM delivery_route_slots s
                WHERE s.id = NEW.route_slot_id
                  AND s.route_id = NEW.route_id
            ),
            (
                SELECT r.default_capacity
                FROM delivery_routes r
                WHERE r.id = NEW.route_id
            )
        )
        THEN RAISE(ABORT, 'DELIVERY_ROUTE_CAPACITY_REACHED')
    END;
END;
