// Demo data for the LOCAL DEMO preview. Fake shop, fake staff, fake customers.
// Dates are relative to "today" in Cairo, so the screens always look current.
// Nothing here is real data and nothing is ever sent anywhere.

export const DEMO_SHOP = "nile-local-demo.myshopify.com";
export const DEMO_CLIENT_ID = "nile-local-demo";

// Shopify user ids (fake) → who you can preview as (?as=…)
export const DEMO_USERS = {
  admin: "8001", supervisor: "8002", sales: "8003", sales2: "8004", warehouse: "8005", branch: "8006",
  shipping: "8007", finance: "8008", retention: "8009", salesmanager: "8010", pending: "8011",
};

const STAFF = [
  ["8001", "منى حسن · Mona Hassan", "admin", null],
  ["8002", "كريم عادل · Karim Adel", "supervisor", null],
  ["8003", "سارة محمود · Sara Mahmoud", "sales", null],
  ["8004", "عمر فتحي · Omar Fathy", "sales", null],
  ["8005", "هاني سعيد · Hany Saeed", "warehouse", null],
  ["8006", "نور علي · Nour Ali", "branch_staff", "gid://shopify/Location/11"],
  ["8007", "طارق نبيل · Tarek Nabil", "delivery_manager", null],
  ["8008", "دينا سمير · Dina Samir", "finance", null],
  ["8009", "ياسمين فؤاد · Yasmin Fouad", "retention", null],
  ["8010", "أحمد كمال · Ahmed Kamal", "sales_manager", null],
];

const q = v => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const cairoDate = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ago = min => new Date(Date.now() - min * 60000).toISOString();
const dbTs = iso => iso.replace("T", " ").slice(0, 19); // CURRENT_TIMESTAMP format

// Orders: number, Shopify mock rate, total, customer, minutes ago, workflow fields.
export function demoOrders() {
  const today = cairoDate();
  return [
    { n: 7001, rate: "gdl", total: "18500.00", customer: "محمد إبراهيم", age: 20, w: { stage: "stock_check", ops_stage: "created", confirmation_status: "pending", order_source: "website", order_value_segment: "lt25k" } },
    { n: 7002, rate: "gdl", total: "62000.00", customer: "هبة مصطفى", age: 4320, owner: "8003", w: { stage: "stock_check", ops_stage: "confirmation", confirmation_status: "pending", contact_status: "no_answer", contact_attempts: 1, order_source: "website", order_value_segment: "gt50k" } },
    { n: 7003, rate: "express", total: "27400.00", customer: "علي حسين", age: 95, owner: "8004", w: { stage: "needs_modification", ops_stage: "confirmation", confirmation_status: "data_missing", contact_status: "needs_modification", contact_attempts: 1, confirmation_missing_json: '["address"]', order_source: "whatsapp", order_value_segment: "25k_50k" } },
    { n: 7004, rate: "gdl", total: "15990.00", customer: "ريم خالد", age: 45, owner: "8003", w: { stage: "stock_check", ops_stage: "confirmation", confirmation_status: "pending", contact_status: "answered", contact_attempts: 1, order_source: "hotline", order_value_segment: "lt25k" } },
    { n: 7005, rate: "gdl", total: "34900.00", customer: "شريف عادل", age: 300, owner: "8003", w: { stage: "stock_check", ops_stage: "cancel_risk", confirmation_status: "pending", cancel_risk: 1, cancel_risk_reason: "العميل لقى سعر أقل · Found a lower price", cancel_risk_at: ago(60), order_source: "website", order_value_segment: "25k_50k" } },
    { n: 7006, rate: "gdl", total: "21999.00", customer: "نهى فؤاد", age: 1500, owner: "8004", w: { stage: "ready_to_contact", ops_stage: "confirmed", confirmation_status: "confirmed", contact_status: "customer_confirmed", confirmed_at: ago(1400), fulfillment_type: "gdl", fulfillment_type_source: "checkout", fulfillment_status: "gdl_booking_pending", order_source: "website", order_value_segment: "lt25k" } },
    { n: 7007, rate: "gdl", total: "45600.00", customer: "يوسف حسن", age: 2900, owner: "8003", booking: { date: today, type: "gdl" }, w: { stage: "delivery_scheduled", ops_stage: "scheduled", confirmation_status: "confirmed", contact_status: "customer_confirmed", stock_status: "available", fulfillment_type: "gdl", fulfillment_status: "gdl_booked", order_source: "website", order_value_segment: "25k_50k" } },
    { n: 7008, rate: "express", total: "38999.00", customer: "منة الله طارق", age: 1300, owner: "8004", booking: { date: addDays(today, 1), type: "express" }, w: { stage: "delivery_scheduled", ops_stage: "scheduled", confirmation_status: "confirmed", contact_status: "customer_confirmed", stock_status: "available", fulfillment_type: "express", fulfillment_status: "express_scheduled", order_source: "website", order_value_segment: "25k_50k" } },
    { n: 7009, rate: "pos", total: "8999.00", customer: "هالة مصطفى", age: 600, owner: "8003", w: { stage: "in_fulfillment", ops_stage: "preparing", confirmation_status: "confirmed", contact_status: "customer_confirmed", fulfillment_type: "pickup", fulfillment_status: "pickup_preparing", pickup_location_id: "gid://shopify/Location/11", order_source: "pos", order_value_segment: "lt25k" } },
    { n: 7010, rate: "pos", total: "2199.00", customer: "محمد فتحي", age: 900, owner: "8004", w: { stage: "in_fulfillment", ops_stage: "ready", confirmation_status: "confirmed", contact_status: "customer_confirmed", stock_status: "available", fulfillment_type: "pickup", fulfillment_status: "pickup_ready", pickup_location_id: "gid://shopify/Location/11", order_source: "branch", order_value_segment: "lt25k" } },
    { n: 7011, rate: "gdl", total: "12499.00", customer: "كريم عبد الله", age: 4300, owner: "8003", booking: { date: today, type: "gdl", status: "delivered" }, w: { stage: "completed", ops_stage: "delivered", confirmation_status: "confirmed", contact_status: "customer_confirmed", stock_status: "available", fulfillment_type: "gdl", fulfillment_status: "gdl_delivered", order_source: "website", order_value_segment: "lt25k" }, deliveredToday: true },
    { n: 7012, rate: "gdl", total: "29999.00", customer: "سامي فؤاد", age: 5800, owner: "8004", booking: { date: addDays(today, -1), type: "gdl" }, w: { stage: "delivery_scheduled", ops_stage: "scheduled", confirmation_status: "confirmed", contact_status: "customer_confirmed", stock_status: "available", fulfillment_type: "gdl", fulfillment_status: "gdl_booked", order_source: "website", order_value_segment: "25k_50k" } },
  ];
}

export function demoSql() {
  const S = q(DEMO_SHOP);
  const today = cairoDate();
  const out = [];
  out.push(`-- LOCAL DEMO seed (fake data). Generated ${new Date().toISOString()}`);
  for (const [uid, name, role, branch] of STAFF) {
    out.push(`INSERT INTO employees (shop_domain, shopify_user_id, display_name, email, role_id, status, branch_location_id, activated_at) SELECT ${S}, ${q(uid)}, ${q(name)}, ${q(`demo${uid}@example.com`)}, id, 'active', ${q(branch)}, CURRENT_TIMESTAMP FROM roles WHERE code = ${q(role)};`);
  }
  out.push(`INSERT INTO employees (shop_domain, shopify_user_id, display_name, email, status) VALUES (${S}, '8011', 'موظف جديد · New hire', 'demo8011@example.com', 'pending');`);
  // Placeholder token row: only its scope list is read (the Settings page checks scopes). Never decrypted in demo mode.
  out.push(`INSERT INTO shopify_tokens (shop_domain, access_token_ciphertext, access_token_iv, refresh_token_ciphertext, refresh_token_iv, access_token_expires_at, refresh_token_expires_at, scope) VALUES (${S}, 'demo', 'demo', 'demo', 'demo', '2099-01-01', '2099-01-01', 'read_inventory,read_locations,write_orders,write_merchant_managed_fulfillment_orders');`);
  // Branches (match the mock Shopify locations).
  for (const [id, name, slug] of [["11", "فرع عباس العقاد · Abbas", "abbas"], ["12", "فرع دمياط · Damietta", "damietta"], ["13", "فرع الإسكندرية · Alexandria", "alexandria"], ["14", "فرع المقطم · Mokattam", "mokattam"]]) {
    out.push(`INSERT INTO branch_settings (shop_domain, location_id, location_name, slug, pickup_enabled) VALUES (${S}, 'gid://shopify/Location/${id}', ${q(name)}, ${q(slug)}, 1);`);
  }
  // Checkout rates → the three methods.
  for (const [title, code, cat, type, count] of [["Local Delivery — Powered by Alreyada Store", "GDL", "local", "gdl", 41], ["Express Delivery", "EXPRESS", "shipping", "express", 12], ["POS — Branch Pickup", "POS", "pick-up", "pickup", 18]]) {
    out.push(`INSERT INTO shipping_rate_mappings (shop_domain, rate_key, rate_title, rate_code, rate_source, delivery_category, order_count, last_seen_at, fulfillment_type) VALUES (${S}, ${q(`${title.toLowerCase()}|${code.toLowerCase()}|shopify`)}, ${q(title)}, ${q(code)}, 'shopify', ${q(cat)}, ${count}, CURRENT_TIMESTAMP, ${q(type)});`);
  }
  // Delivery: two Cairo areas, one route, every day but Friday, two slots a day.
  out.push(`INSERT INTO delivery_areas (governorate_id, name_ar, name_en, area_type) SELECT id, 'مدينة نصر', 'Nasr City', 'district' FROM governorates WHERE code = 'cairo';`);
  out.push(`INSERT INTO delivery_areas (governorate_id, name_ar, name_en, area_type) SELECT id, 'مصر الجديدة', 'Heliopolis', 'district' FROM governorates WHERE code = 'cairo';`);
  out.push(`INSERT INTO delivery_routes (shop_domain, code, name_ar, name_en, default_capacity, created_by_employee_id) SELECT ${S}, 'CAI-EAST', 'خط شرق القاهرة', 'Cairo East', 12, id FROM employees WHERE shopify_user_id = '8001';`);
  for (let wd = 0; wd < 7; wd++) out.push(`INSERT INTO delivery_route_days (route_id, weekday, enabled) SELECT id, ${wd}, ${wd === 5 ? 0 : 1} FROM delivery_routes WHERE code = 'CAI-EAST';`);
  out.push(`INSERT INTO delivery_route_slots (route_id, route_day_id, start_time, end_time, capacity_override) SELECT route_id, id, '10:00', '14:00', 6 FROM delivery_route_days WHERE route_id = (SELECT id FROM delivery_routes WHERE code = 'CAI-EAST');`);
  out.push(`INSERT INTO delivery_route_slots (route_id, route_day_id, start_time, end_time, capacity_override) SELECT route_id, id, '14:00', '18:00', 6 FROM delivery_route_days WHERE route_id = (SELECT id FROM delivery_routes WHERE code = 'CAI-EAST');`);
  out.push(`INSERT INTO delivery_route_areas (route_id, area_id, stop_order) SELECT r.id, a.id, a.id FROM delivery_routes r, delivery_areas a WHERE r.code = 'CAI-EAST' AND a.name_en IN ('Nasr City', 'Heliopolis');`);

  for (const o of demoOrders()) {
    const gid = `gid://shopify/Order/${o.n}`;
    const created = ago(o.age);
    const w = { stock_status: "pending", contact_status: "not_contacted", ...o.w };
    const cols = { shop_domain: DEMO_SHOP, shopify_order_id: gid, order_name: `#${o.n}`, order_created_at: created, order_total: Number(o.total), order_currency: "EGP", created_at: dbTs(created), ...w };
    out.push(`INSERT INTO sales_order_workflows (${Object.keys(cols).join(", ")}) VALUES (${Object.values(cols).map(q).join(", ")});`);
    if (o.owner) out.push(`INSERT INTO order_assignments (shop_domain, shopify_order_id, assigned_employee_id, assigned_by_employee_id, assignment_method) SELECT ${S}, ${q(gid)}, e.id, e.id, 'claim' FROM employees e WHERE e.shop_domain = ${S} AND e.shopify_user_id = ${q(o.owner)};`);
    // Journey: created by Shopify, then the stages an employee or the system moved it through.
    out.push(`INSERT INTO order_stage_events (shop_domain, shopify_order_id, from_stage, to_stage, reason, created_at) VALUES (${S}, ${q(gid)}, NULL, 'created', 'shopify_order_created', ${q(dbTs(created))});`);
    const steps = { confirmation: ["confirmation"], cancel_risk: ["confirmation", "cancel_risk"], confirmed: ["confirmation", "confirmed"], scheduled: ["confirmation", "confirmed", "ready", "scheduled"], preparing: ["confirmation", "confirmed", "preparing"], ready: ["confirmation", "confirmed", "preparing", "ready"], delivered: ["confirmation", "confirmed", "ready", "scheduled", "delivered"] }[w.ops_stage] || [];
    let prev = "created";
    steps.forEach((st, i) => {
      const last = i === steps.length - 1;
      const at = o.deliveredToday && last ? new Date().toISOString() : ago(Math.max(1, o.age - (i + 1) * Math.floor(o.age / (steps.length + 1))));
      out.push(`INSERT INTO order_stage_events (shop_domain, shopify_order_id, from_stage, to_stage, employee_id, reason, created_at) SELECT ${S}, ${q(gid)}, ${q(prev)}, ${q(st)}, e.id, ${q(st === "cancel_risk" ? "cancel_risk:confirmation" : `demo:${st}`)}, ${q(dbTs(at))} FROM employees e WHERE e.shop_domain = ${S} AND e.shopify_user_id = ${q(o.owner || "8003")};`);
      prev = st;
    });
    if (w.contact_attempts) out.push(`INSERT INTO sales_contact_logs (shop_domain, shopify_order_id, employee_id, outcome, notes, stage_before, stage_after, channel, purpose, sequence_step, created_at) SELECT ${S}, ${q(gid)}, e.id, ${q(w.contact_status === "no_answer" ? "no_answer" : w.contact_status === "needs_modification" ? "needs_modification" : "customer_confirmed")}, 'مكالمة تجريبية · demo call', ${q(w.stage)}, ${q(w.stage)}, 'call', 'confirmation', 1, ${q(dbTs(ago(Math.floor(o.age / 2))))} FROM employees e WHERE e.shop_domain = ${S} AND e.shopify_user_id = ${q(o.owner || "8003")};`);
    if (o.booking) {
      out.push(`INSERT INTO delivery_bookings (shop_domain, shopify_order_id, route_id, route_slot_id, area_id, delivery_date, customer_name, customer_phone, status, booking_type)
        SELECT ${S}, ${q(gid)}, r.id, s.id, a.id, ${q(o.booking.date)}, ${q(o.customer)}, '+201000000000', 'scheduled', ${q(o.booking.type)}
        FROM delivery_routes r JOIN delivery_route_days d ON d.route_id = r.id AND d.weekday = CAST(strftime('%w', ${q(o.booking.date)}) AS INTEGER) AND d.enabled = 1
        JOIN delivery_route_slots s ON s.route_day_id = d.id AND s.start_time = '10:00', delivery_areas a
        WHERE r.code = 'CAI-EAST' AND a.name_en = 'Nasr City' LIMIT 1;`);
      if (o.booking.status) out.push(`UPDATE delivery_bookings SET status = ${q(o.booking.status)} WHERE shop_domain = ${S} AND shopify_order_id = ${q(gid)};`);
    }
  }
  // Holidays (Settings › Holidays) and one exception waiting for a supervisor.
  out.push(`INSERT INTO ops_holidays (shop_domain, name, start_date, end_date, created_by_employee_id, updated_by_employee_id) SELECT ${S}, 'عيد الفطر · Eid al-Fitr', '2027-03-09', '2027-03-12', id, id FROM employees WHERE shopify_user_id = '8001';`);
  out.push(`INSERT INTO ops_holidays (shop_domain, name, start_date, end_date, created_by_employee_id, updated_by_employee_id) SELECT ${S}, 'عيد الشرطة · Police Day', '2027-01-25', '2027-01-25', id, id FROM employees WHERE shopify_user_id = '8001';`);
  out.push(`INSERT INTO approval_requests (shop_domain, kind, shopify_order_id, order_name, details_json, reason, requested_by_employee_id) SELECT ${S}, 'confirmation_exception', 'gid://shopify/Order/7004', '#7004', '{"items":["address"]}', 'العميل هيبعت رقم العمارة على واتساب · Customer will send the building number on WhatsApp', id FROM employees WHERE shopify_user_id = '8003';`);
  out.push(`INSERT INTO app_settings (shop_domain, key, value_json, updated_by_employee_id) SELECT ${S}, 'ops.hours', '{"start":"10:00","end":"22:00","closed_days":[5]}', id FROM employees WHERE shopify_user_id = '8001';`);
  // Settings change history.
  out.push(`INSERT INTO activity_logs (shop_domain, actor_employee_id, action, entity_type, entity_id, before_json, after_json, created_at) SELECT ${S}, id, 'settings.update', 'setting', 'ops.hours', '{"value":{"start":"09:00","end":"21:00","closed_days":[5]}}', '{"value":{"start":"10:00","end":"22:00","closed_days":[5]}}', ${q(dbTs(ago(2880)))} FROM employees WHERE shopify_user_id = '8001';`);
  out.push(`INSERT INTO activity_logs (shop_domain, actor_employee_id, action, entity_type, entity_id, after_json, created_at) SELECT ${S}, e.id, 'settings.holiday_create', 'holiday', CAST(h.id AS TEXT), json_object('name', h.name, 'start_date', h.start_date, 'end_date', h.end_date), ${q(dbTs(ago(1440)))} FROM employees e, ops_holidays h WHERE e.shopify_user_id = '8001' AND h.shop_domain = ${S};`);
  out.push(`-- today in Cairo: ${today}`);
  return out.join("\n");
}
