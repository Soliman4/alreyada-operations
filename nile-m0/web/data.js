// SYNTHETIC data for the M0 spike only. Fake customers, fake orders, no store data.
// [Arabic, English] pairs are picked by the current language.
export const STAGES = [
  ['confirm', ['التأكيد', 'Confirmation']],
  ['warehouse', ['المخزن · Odoo', 'Warehouse · Odoo']],
  ['transit', ['في الطريق / الفرع', 'On the way / branch']],
  ['delivered', ['اتسلّم', 'Delivered']],
  ['survey', ['الاستبيان', 'Survey']],
  ['closed', ['اتقفل', 'Closed']],
];
export const METHODS = {
  express: ['إكسبريس', 'Express'],
  standard: ['عادي', 'Standard'],
  pickup: ['استلام من الفرع', 'Branch pickup'],
  walkin: ['من الفرع مباشرة', 'Walk-in'],
};
export const SOURCES = { app: ['نايل آب', 'Nile App'], shopify: ['شوبيفاي', 'Shopify'], odoo: ['أودو', 'Odoo'], carrier: ['شركة الشحن', 'Carrier'] };
const H = 3600e3, NOW = Date.now();

export const ORDERS = [
  { id: 'N1041', c: ['محمد إبراهيم', 'Mohamed Ibrahim'], area: ['مدينة نصر، القاهرة', 'Nasr City, Cairo'], phone: '010 0000 1041', m: 'express', st: 'confirm', due: NOW - 0.6 * H, owner: ['سارة · مبيعات', 'Sara · Sales'], total: 18500, items: [[['غسالة بوش ٩ كجم', 'Bosch washer 9 kg'], 18500]] },
  { id: 'N1042', c: ['هبة مصطفى', 'Heba Mostafa'], area: ['الشيخ زايد، الجيزة', 'Sheikh Zayed, Giza'], phone: '010 0000 1042', m: 'standard', st: 'confirm', due: NOW + 1.2 * H, owner: ['عمر · مبيعات', 'Omar · Sales'], total: 62000, items: [[['ثلاجة سايد باي سايد', 'Side-by-side fridge'], 54000], [['تركيب', 'Installation'], 8000]] },
  { id: 'N1043', c: ['علي حسين', 'Ali Hussein'], area: ['المنصورة', 'Mansoura'], phone: '010 0000 1043', m: 'standard', st: 'warehouse', due: NOW + 20 * H, owner: ['هاني · مخزن', 'Hany · Warehouse'], total: 27400, items: [[['بوتاجاز ٥ شعلة', '5-burner cooker'], 27400]] },
  { id: 'N1044', c: ['ريم خالد', 'Reem Khaled'], area: ['المعادي، القاهرة', 'Maadi, Cairo'], phone: '010 0000 1044', m: 'pickup', st: 'warehouse', due: NOW - 2 * H, owner: ['نور · فرع', 'Nour · Branch'], total: 15990, ret: true, items: [[['غسالة أطباق', 'Dishwasher'], 15990]] },
  { id: 'N1045', c: ['شريف عادل', 'Sherif Adel'], area: ['الإسكندرية', 'Alexandria'], phone: '010 0000 1045', m: 'standard', st: 'transit', due: NOW + 30 * H, owner: ['طارق · توصيل', 'Tarek · Delivery'], total: 34900, items: [[['شاشة ٦٥ بوصة', '65" TV'], 34900]] },
  { id: 'N1046', c: ['نهى فؤاد', 'Noha Fouad'], area: ['التجمع الخامس', 'New Cairo'], phone: '010 0000 1046', m: 'express', st: 'transit', due: NOW + 3 * H, owner: ['طارق · توصيل', 'Tarek · Delivery'], total: 21999, items: [[['شفاط بيوريتي', 'Purity hood'], 21999]] },
  { id: 'N1047', c: ['يوسف حسن', 'Youssef Hassan'], area: ['الدقي، الجيزة', 'Dokki, Giza'], phone: '010 0000 1047', m: 'walkin', st: 'delivered', due: null, owner: ['نور · فرع', 'Nour · Branch'], total: 8999, items: [[['ميكروويف', 'Microwave'], 8999]] },
  { id: 'N1048', c: ['منة الله طارق', 'Menna Tarek'], area: ['طنطا', 'Tanta'], phone: '010 0000 1048', m: 'standard', st: 'survey', due: NOW + 40 * H, owner: ['ياسمين · احتفاظ', 'Yasmin · Retention'], total: 38999, ret: true, items: [[['فرن مدمج', 'Built-in oven'], 38999]] },
  { id: 'N1049', c: ['هالة مصطفى', 'Hala Mostafa'], area: ['حلوان', 'Helwan'], phone: '010 0000 1049', m: 'pickup', st: 'closed', due: null, owner: ['نور · فرع', 'Nour · Branch'], total: 2199, items: [[['مكواة بخار', 'Steam iron'], 2199]] },
  { id: 'N1050', c: ['كريم عبد الله', 'Karim Abdallah'], area: ['أكتوبر', '6th of October'], phone: '010 0000 1050', m: 'express', st: 'confirm', due: NOW + 0.5 * H, owner: ['سارة · مبيعات', 'Sara · Sales'], total: 12499, items: [[['مكنسة كهربائية', 'Vacuum cleaner'], 12499]] },
];

export const LOG = [
  [['تم إنشاء الطلب من شوبيفاي', 'Order created from Shopify'], 'shopify', 180],
  [['اتسند لسارة', 'Assigned to Sara'], 'app', 170],
  [['محاولة اتصال: مفيش رد', 'Call attempt: no answer'], 'app', 120],
  [['العميل أكّد العنوان', 'Customer confirmed the address'], 'app', 40],
];

export const SETTINGS = [
  [['ساعات العمل', 'Working hours'], [[['من', 'From'], '10:00'], [['إلى', 'To'], '22:00'], [['يوم الإجازة', 'Day off'], ['الجمعة', 'Friday']], [['المنطقة الزمنية', 'Time zone'], 'Africa/Cairo']]],
  [['المهلات', 'SLAs'], [[['تأكيد الطلب', 'Order confirmation'], ['٦٠ دقيقة عمل', '60 working minutes']], [['تجهيز المخزن', 'Warehouse preparation'], ['٢٤ ساعة عمل', '24 working hours']], [['التأخير', 'Delays'], ['مؤشرات فقط (المعاينة)', 'Indicators only (preview)']]]],
  [['الإجازات', 'Holidays'], [[['عيد الفطر', 'Eid al-Fitr'], '2027-03-09 → 2027-03-12'], [['عيد الميلاد', 'Coptic Christmas'], '2027-01-07']]],
  [['الأدوار', 'Roles'], [[['الاحتفاظ بالعملاء', 'Retention'], ['مفعّل', 'Enabled']], [['مشرف', 'Supervisor'], ['مفعّل', 'Enabled']]]],
];
