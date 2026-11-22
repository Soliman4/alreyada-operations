
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS governorates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS governorate_aliases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    governorate_id INTEGER NOT NULL,
    alias TEXT NOT NULL COLLATE NOCASE UNIQUE,
    FOREIGN KEY (governorate_id)
        REFERENCES governorates(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS delivery_days (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    governorate_id INTEGER NOT NULL,
    weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
    enabled INTEGER NOT NULL DEFAULT 1,
    FOREIGN KEY (governorate_id)
        REFERENCES governorates(id) ON DELETE CASCADE,
    UNIQUE(governorate_id, weekday)
);

CREATE TABLE IF NOT EXISTS delivery_slots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    delivery_day_id INTEGER NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    FOREIGN KEY (delivery_day_id)
        REFERENCES delivery_days(id) ON DELETE CASCADE,
    UNIQUE(delivery_day_id, start_time, end_time),
    CHECK(start_time < end_time)
);

INSERT OR IGNORE INTO governorates (code, name_ar, name_en)
VALUES
('cairo', 'القاهرة', 'Cairo'),
('alexandria', 'الإسكندرية', 'Alexandria'),
('port-said', 'بورسعيد', 'Port Said'),
('suez', 'السويس', 'Suez'),
('damietta', 'دمياط', 'Damietta'),
('dakahlia', 'الدقهلية', 'Dakahlia'),
('sharqia', 'الشرقية', 'Sharqia'),
('qalyubia', 'القليوبية', 'Qalyubia'),
('kafr-el-sheikh', 'كفر الشيخ', 'Kafr El Sheikh'),
('gharbia', 'الغربية', 'Gharbia'),
('monufia', 'المنوفية', 'Monufia'),
('beheira', 'البحيرة', 'Beheira'),
('ismailia', 'الإسماعيلية', 'Ismailia'),
('giza', 'الجيزة', 'Giza'),
('beni-suef', 'بني سويف', 'Beni Suef'),
('fayoum', 'الفيوم', 'Fayoum'),
('minya', 'المنيا', 'Minya'),
('assiut', 'أسيوط', 'Assiut'),
('sohag', 'سوهاج', 'Sohag'),
('qena', 'قنا', 'Qena'),
('aswan', 'أسوان', 'Aswan'),
('luxor', 'الأقصر', 'Luxor'),
('red-sea', 'البحر الأحمر', 'Red Sea'),
('new-valley', 'الوادي الجديد', 'New Valley'),
('matrouh', 'مطروح', 'Matrouh'),
('north-sinai', 'شمال سيناء', 'North Sinai'),
('south-sinai', 'جنوب سيناء', 'South Sinai');
