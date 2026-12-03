import { signal } from '@preact/signals';

// Arabic first; English available from the language switch on every page.
function initialLang() {
  try { return localStorage.getItem('alreyada.lang') === 'en' ? 'en' : 'ar'; } catch { return 'ar'; }
}

export const lang = signal(initialLang());

export function applyDirection() {
  try {
    document.documentElement.lang = lang.value;
    document.documentElement.dir = lang.value === 'ar' ? 'rtl' : 'ltr';
  } catch { /* ignore */ }
}

export function setLang(value) {
  lang.value = value === 'en' ? 'en' : 'ar';
  try { localStorage.setItem('alreyada.lang', lang.value); } catch { /* ignore */ }
  applyDirection();
}

// tr('عربي', 'English')
export const tr = (ar, en) => (lang.value === 'en' ? en : ar);

// Isolates left-to-right values (order numbers, phones, times) inside Arabic text
// so they keep their order: "#3001", "+20100…", "09:00–12:00".
export const ltr = value => (value == null || value === '' ? value : `⁦${value}⁩`);

// The three checkout fulfillment methods (final business model).
export const FULFILLMENT_TYPES = [
  { value: 'pickup', ar: 'استلام من الفرع (POS)', en: 'POS — Branch Pickup', short_ar: 'استلام من الفرع', short_en: 'Branch Pickup', hint_ar: 'عباس · دمياط · الإسكندرية · المقطم', hint_en: 'Abbas · Damietta · Alexandria · Mokattam' },
  { value: 'gdl', ar: 'توصيل محلي — بواسطة الريادة', en: 'Local Delivery — Powered by Alreyada Store', short_ar: 'توصيل محلي GDL', short_en: 'Local GDL', hint_ar: 'مجاني على خطوط التوصيل', hint_en: 'Free, on delivery routes' },
  { value: 'express', ar: 'توصيل سريع', en: 'Express Delivery', short_ar: 'سريع', short_en: 'Express', hint_ar: 'موعد من نفس التقويم وسائق Shipday', hint_en: 'Same calendar, Shipday driver' },
];
// Isolated legacy values (not selectable).
const LEGACY_TYPES = { bosta: ['بوسطة (قديم)', 'Bosta (legacy)'], vip_express: ['VIP (قديم)', 'VIP (legacy)'] };

export const typeLabel = value => {
  const t = FULFILLMENT_TYPES.find(x => x.value === value);
  if (t) return tr(t.short_ar, t.short_en);
  if (LEGACY_TYPES[value]) return tr(...LEGACY_TYPES[value]);
  return tr('غير محدد', 'Not set');
};
export const typeLongLabel = value => {
  const t = FULFILLMENT_TYPES.find(x => x.value === value);
  return t ? tr(t.ar, t.en) : typeLabel(value);
};

const STAGES = {
  stock_check: ['فحص المخزون', 'Stock check'],
  ready_to_contact: ['جاهز للتواصل', 'Ready to contact'],
  customer_contacted: ['تم التواصل', 'Customer contacted'],
  awaiting_callback: ['بانتظار معاودة الاتصال', 'Awaiting callback'],
  needs_modification: ['يحتاج تعديل', 'Needs modification'],
  awaiting_shipping_method: ['اختيار طريقة التسليم', 'Choose fulfillment'],
  awaiting_customer_date: ['بانتظار موعد العميل', 'Awaiting customer date'],
  delivery_scheduled: ['تم الجدولة', 'Delivery scheduled'],
  standard_shipping: ['شحن عادي', 'Standard shipping'],
  in_fulfillment: ['قيد التنفيذ', 'In fulfillment'],
  completed: ['مكتمل', 'Completed'],
  cancelled: ['ملغي', 'Cancelled'],
};
export const stageLabel = s => (STAGES[s] ? tr(...STAGES[s]) : (s || tr('جديد', 'New')));

const STATUSES = {
  pickup_branch_pending: ['اختيار الفرع', 'Choose branch'],
  pickup_preparing: ['بانتظار تأكيد المخزون بالفرع', 'Branch to confirm stock'],
  pickup_ready: ['جاهز للاستلام', 'Ready for pickup'],
  pickup_collected: ['تم الاستلام', 'Collected'],
  bosta_address_pending: ['تأكيد العنوان', 'Confirm address'],
  bosta_ready_to_ship: ['جاهز للشحن مع بوسطة', 'Ready to ship (Bosta)'],
  bosta_shipped: ['مع بوسطة', 'With Bosta'],
  bosta_delivered: ['تم التسليم', 'Delivered'],
  bosta_returned: ['مرتجع', 'Returned'],
  gdl_booking_pending: ['تأكيد موعد التوصيل', 'Confirm delivery date'],
  gdl_booked: ['محجوز — مع Shipday', 'Booked — with Shipday'],
  gdl_delivered: ['تم التسليم', 'Delivered'],
  gdl_failed: ['تعذر التسليم', 'Delivery failed'],
  express_pending: ['تأكيد موعد التوصيل', 'Confirm delivery date'],
  express_scheduled: ['بانتظار مراجعة فريق الشحن', 'Awaiting Shipping Team'],
  express_packed: ['تم التغليف', 'Packed'],
  express_ready: ['مع السائق (Shipday)', 'With driver (Shipday)'],
  express_delivered: ['تم التسليم', 'Delivered'],
  express_failed: ['مرتجع / تعذر التسليم', 'Returned / failed'],
  vip_pending_approval: ['بانتظار الموافقة', 'Awaiting approval'],
  vip_approved: ['بانتظار تحديد الموعد', 'Awaiting window'],
  vip_scheduled: ['تم تحديد الموعد', 'Window agreed'],
  vip_packed: ['تم التغليف', 'Packed'],
  vip_ready: ['جاهز للسائق', 'Ready for driver'],
  vip_delivered: ['تم التسليم', 'Delivered'],
  vip_failed: ['تعذر التسليم', 'Delivery failed'],
};
export const statusLabel = s => (STATUSES[s] ? tr(...STATUSES[s]) : (s || '—'));

export function statusTone(s) {
  if (!s) return 'neutral';
  if (/delivered|collected|completed/.test(s)) return 'success';
  if (/failed|returned|cancelled/.test(s)) return 'critical';
  if (/ready|booked|shipped|scheduled|packed/.test(s)) return 'info';
  return 'warning';
}

export const CONTACT_OUTCOMES = [
  { value: 'customer_confirmed', ar: 'تم التأكيد', en: 'Confirmed', tone: 'success' },
  { value: 'no_answer', ar: 'لم يرد', en: 'No answer', tone: 'warning' },
  { value: 'callback', ar: 'معاودة الاتصال لاحقاً', en: 'Call back later', tone: 'warning' },
  { value: 'needs_modification', ar: 'يحتاج تعديل', en: 'Needs modification', tone: 'warning' },
  { value: 'customer_cancelled', ar: 'ألغى العميل', en: 'Cancelled', tone: 'critical' },
];
const OTHER_CONTACT = { not_contacted: ['لم يتم التواصل', 'Not contacted'], answered: ['تم الرد', 'Answered'], busy: ['مشغول', 'Busy'], wrong_number: ['رقم خاطئ', 'Wrong number'], customer_declined: ['رفض العميل', 'Declined'] };
export const outcomeLabel = v => {
  const o = CONTACT_OUTCOMES.find(x => x.value === v);
  if (o) return tr(o.ar, o.en);
  return OTHER_CONTACT[v] ? tr(...OTHER_CONTACT[v]) : (v || '—');
};
export const outcomeTone = v => CONTACT_OUTCOMES.find(x => x.value === v)?.tone || 'neutral';

export const ROLES = [
  { value: 'admin', ar: 'مدير النظام', en: 'Admin' },
  { value: 'supervisor', ar: 'مشرف', en: 'Supervisor' },
  { value: 'sales', ar: 'المبيعات', en: 'Sales' },
  { value: 'warehouse', ar: 'المخزن', en: 'Warehouse' },
  { value: 'branch_staff', ar: 'موظف فرع', en: 'Branch Staff' },
  { value: 'delivery_manager', ar: 'فريق الشحن', en: 'Shipping Team' },
  { value: 'driver', ar: 'سائق (Shipday)', en: 'Driver (Shipday)' },
  { value: 'retention', ar: 'الاحتفاظ بالعملاء', en: 'Resolution & Retention' },
  { value: 'purchasing', ar: 'المشتريات', en: 'Purchasing' },
  { value: 'finance', ar: 'المالية', en: 'Finance' },
  { value: 'sales_manager', ar: 'مدير المبيعات', en: 'Sales Manager' },
  { value: 'after_sales', ar: 'ما بعد البيع', en: 'After-sales' },
];
export const roleLabel = v => {
  const r = ROLES.find(x => x.value === v);
  return r ? tr(r.ar, r.en) : tr('بدون دور', 'No role');
};

const PAYMENTS = {
  PAID: ['مدفوع', 'Paid'], PENDING: ['بانتظار الدفع', 'Payment pending'], AUTHORIZED: ['مصرح', 'Authorized'],
  PARTIALLY_PAID: ['مدفوع جزئياً', 'Partially paid'], PARTIALLY_REFUNDED: ['مسترد جزئياً', 'Partially refunded'],
  REFUNDED: ['مسترد', 'Refunded'], VOIDED: ['ملغي', 'Voided'], EXPIRED: ['منتهي', 'Expired'],
};
export const paymentLabel = s => (PAYMENTS[s] ? tr(...PAYMENTS[s]) : (s || '—'));
export const paymentTone = s => (s === 'PAID' ? 'success' : ['REFUNDED', 'VOIDED', 'EXPIRED'].includes(s) ? 'critical' : 'warning');

const FULFILLMENTS = {
  FULFILLED: ['تم التنفيذ', 'Fulfilled'], UNFULFILLED: ['غير منفذ', 'Unfulfilled'],
  PARTIALLY_FULFILLED: ['منفذ جزئياً', 'Partially fulfilled'], IN_PROGRESS: ['قيد التنفيذ', 'In progress'],
  ON_HOLD: ['معلق', 'On hold'], SCHEDULED: ['مجدول', 'Scheduled'],
};
export const shopifyFulfillmentLabel = s => (FULFILLMENTS[s] ? tr(...FULFILLMENTS[s]) : (s || '—'));

// D1 CURRENT_TIMESTAMP values are UTC without a zone marker.
export function parseDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
    return new Date(`${value.replace(' ', 'T')}Z`);
  }
  return new Date(value);
}

export function formatDate(value, withTime = true) {
  if (!value) return '—';
  const date = parseDate(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(lang.value === 'ar' ? 'ar-EG' : 'en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

export function formatDay(isoDate) {
  if (!isoDate) return '—';
  const date = new Date(`${isoDate}T00:00:00Z`);
  return date.toLocaleDateString(lang.value === 'ar' ? 'ar-EG' : 'en-GB', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' });
}

export function formatMoney(price) {
  if (!price) return '—';
  try {
    return new Intl.NumberFormat(lang.value === 'ar' ? 'ar-EG' : 'en-US', {
      style: 'currency', currency: price.currencyCode || 'EGP', maximumFractionDigits: 2,
    }).format(Number(price.amount || 0));
  } catch {
    return `${price.amount || 0} ${price.currencyCode || 'EGP'}`;
  }
}

export function toDateTimeLocal(value) {
  if (!value) return '';
  const date = parseDate(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// Next action wording for list rows and My Work.
export function nextStep(w) {
  if (!w) return tr('بانتظار تأكيد المخزن', 'Awaiting warehouse');
  if (w.fulfillment_type === 'pickup' && w.stage !== 'completed' && w.stage !== 'cancelled') return statusLabel(w.fulfillment_status);
  if (w.stock_status !== 'available' && !['completed', 'cancelled'].includes(w.stage)) return tr('بانتظار تأكيد المخزن', 'Awaiting warehouse');
  if (['gdl_booking_pending', 'express_pending'].includes(w.fulfillment_status) && w.stage !== 'awaiting_callback') return tr('تأكيد موعد التوصيل', 'Confirm delivery date');
  switch (w.stage) {
    case 'stock_check': return tr('بانتظار تأكيد المخزن', 'Awaiting warehouse');
    case 'ready_to_contact': return tr('التواصل مع العميل', 'Contact customer');
    case 'awaiting_callback': return w.callback_at ? `${tr('معاودة الاتصال', 'Callback')} ${formatDate(w.callback_at)}` : tr('معاودة الاتصال', 'Call back');
    case 'needs_modification': return tr('تعديل الطلب', 'Modify order');
    case 'awaiting_shipping_method': return tr('اختيار طريقة التسليم', 'Choose fulfillment');
    case 'in_fulfillment': return statusLabel(w.fulfillment_status);
    case 'completed': return tr('مكتمل', 'Completed');
    case 'cancelled': return tr('ملغي', 'Cancelled');
    default: return stageLabel(w.stage);
  }
}

export function nextTone(w) {
  if (!w) return 'neutral';
  if (w.stage === 'awaiting_callback' && w.callback_at && parseDate(w.callback_at) < new Date()) return 'critical';
  if (w.stage === 'cancelled') return 'critical';
  if (w.stage === 'completed') return 'success';
  if (w.stage === 'in_fulfillment') return statusTone(w.fulfillment_status);
  return 'warning';
}

export function syncSummary(syncRows) {
  if (!syncRows || !syncRows.length) return { tone: 'neutral', label: '—' };
  if (syncRows.some(s => ['failed', 'blocked', 'conflict'].includes(s.status))) return { tone: 'critical', label: tr('مشكلة مزامنة', 'Sync problem') };
  if (syncRows.some(s => s.status === 'preview')) return { tone: 'warning', label: tr('معاينة', 'Preview') };
  if (syncRows.some(s => s.status === 'pending')) return { tone: 'warning', label: tr('قيد المزامنة', 'Pending') };
  return { tone: 'success', label: tr('متزامن', 'In sync') };
}

// ---------------------------------------------------------------------------
// Operations (SOP Part 3): stages, confirmation, SLA, segments, templates
// ---------------------------------------------------------------------------
const OPS_STAGES = {
  created: ['طلب جديد', 'Order created', 'neutral'],
  confirmation: ['قيد التأكيد', 'In confirmation', 'warning'],
  confirmed: ['تم التأكيد', 'Confirmed', 'info'],
  preparing: ['قيد التجهيز', 'Preparing', 'info'],
  ready: ['جاهز للجدولة', 'Ready to schedule', 'info'],
  scheduled: ['موعد محدد', 'Scheduled', 'info'],
  out_for_delivery: ['خرج للتوصيل', 'Out for delivery', 'info'],
  delivered: ['تم التسليم', 'Delivered', 'success'],
  failed: ['تعذر التسليم', 'Failed delivery', 'critical'],
  returned: ['مرتجع', 'Returned', 'critical'],
  cancel_risk: ['خطر إلغاء', 'Cancellation risk', 'critical'],
  cancelled: ['ملغي', 'Cancelled', 'critical'],
  closed: ['مغلق', 'Closed', 'success'],
};
export const opsStageLabel = s => (OPS_STAGES[s] ? tr(OPS_STAGES[s][0], OPS_STAGES[s][1]) : '—');
export const opsStageTone = s => (OPS_STAGES[s] ? OPS_STAGES[s][2] : 'neutral');

const CONFIRMATION = {
  pending: ['بانتظار التأكيد', 'Awaiting confirmation'],
  not_reached: ['لم يتم الوصول للعميل', 'Customer not reached'],
  data_missing: ['بيانات ناقصة', 'Data missing'],
  confirmed: ['مؤكد', 'Confirmed'],
  not_required: ['لا يحتاج تأكيد', 'No confirmation needed'],
};
export const confirmationLabel = s => (CONFIRMATION[s] ? tr(...CONFIRMATION[s]) : '—');

export const CONFIRM_OUTCOMES = [
  { value: 'confirmed', ar: 'العميل أكد الطلب', en: 'Customer confirmed', hint_ar: 'كل بنود المراجعة مؤكدة', hint_en: 'Every checklist item verified' },
  { value: 'not_reached', ar: 'لم يرد', en: 'Not reached', hint_ar: 'مكالمة ← رسالة ← مكالمة ثانية', hint_en: 'Call → message → second call' },
  { value: 'data_missing', ar: 'بيانات ناقصة', en: 'Data missing', hint_ar: 'هاتف، عنوان، منتج، مستلم، ملاحظة دفع', hint_en: 'Phone, address, product, recipient, payment note' },
  { value: 'callback', ar: 'طلب معاودة الاتصال', en: 'Asked for a callback', hint_ar: 'حدد الموعد', hint_en: 'Set the time' },
  { value: 'changed_mind', ar: 'العميل غيّر رأيه / يريد الإلغاء', en: 'Changed mind / wants to cancel', hint_ar: 'يُحوَّل للمشرف (Retention) ولا يُلغى', hint_en: 'Goes to the supervisor (Retention); not cancelled' },
];

export const CHECKLIST = {
  customer: ['اسم العميل', 'Customer name'],
  phone: ['رقم الهاتف', 'Phone number'],
  address: ['العنوان كامل', 'Full address'],
  items: ['المنتجات والكميات', 'Products and quantities'],
  price: ['السعر الإجمالي', 'Total price'],
  payment: ['طريقة الدفع', 'Payment method'],
  delivery_expectation: ['توقع التوصيل', 'Delivery expectation'],
  notes: ['ملاحظات الطلب', 'Order notes'],
  ready_to_receive: ['جاهز للاستلام', 'Ready to receive'],
};
export const MISSING = {
  phone: ['الهاتف', 'Phone'], address: ['العنوان', 'Address'], product: ['تفاصيل المنتج', 'Product detail'],
  recipient: ['المستلم', 'Recipient'], payment_note: ['ملاحظة الدفع', 'Payment note'],
};
export const SOURCES = {
  website: ['الموقع', 'Website'], pos: ['POS', 'POS'], branch: ['فرع', 'Branch'], whatsapp: ['واتساب', 'WhatsApp'],
  hotline: ['الخط الساخن', 'Hotline'], sales: ['المبيعات', 'Sales'], other: ['أخرى', 'Other'],
};
export const sourceLabel = s => (SOURCES[s] ? tr(...SOURCES[s]) : '—');
const SEGMENTS = {
  lt25k: ['أقل من 25 ألف', 'Under 25k'], '25k_50k': ['25–50 ألف', '25k–50k'], gt50k: ['أكثر من 50 ألف', 'Above 50k'],
  vip: ['VIP', 'VIP'], b2b: ['B2B', 'B2B'],
};
export const segmentLabel = s => (SEGMENTS[s] ? tr(...SEGMENTS[s]) : '—');
export const isHighValue = s => ['gt50k', 'vip', 'b2b'].includes(s);

const SLA = {
  on_time: ['في الوقت', 'On time', 'success'], at_risk: ['قارب على التأخير', 'At risk', 'warning'],
  breached: ['متأخر عن الـSLA', 'SLA breached', 'critical'], done: ['تم', 'Done', 'success'],
};
export const slaLabel = s => (SLA[s] ? tr(SLA[s][0], SLA[s][1]) : '—');
export const slaTone = s => (SLA[s] ? SLA[s][2] : 'neutral');

export const CHANNELS = { call: ['مكالمة', 'Call'], whatsapp: ['واتساب', 'WhatsApp'], message: ['رسالة', 'Message'] };

// Customer-facing message templates (SOP Part 3 §14). Copy only: the app never sends messages.
export const TEMPLATES = {
  confirmation: 'أهلاً بحضرتك، معاك فريق الريادة ستور. بنكلم حضرتك لتأكيد الطلب رقم [Order Number]: [Product]. نأكد العنوان وميعاد الاستلام المناسب لحضرتك؟',
  not_reached: 'أهلاً بحضرتك، حاولنا نتواصل معك لتأكيد طلبك من الريادة ستور. تقدر ترد علينا هنا أو تقولنا أنسب وقت نكلم حضرتك فيه عشان نجهز الشحن.',
};

// ---------------------------------------------------------------------------
// Nile P1: order status, journey source, delay indicators, approvals, board
// ---------------------------------------------------------------------------
const ORDER_STATUS = {
  open: ['مفتوح', 'Open', 'info'], closed: ['مقفول', 'Closed', 'success'],
  cancelled: ['ملغي', 'Cancelled', 'critical'], returning: ['جاري الإرجاع', 'Return in progress', 'warning'],
};
export const orderStatusLabel = s => (ORDER_STATUS[s] ? tr(ORDER_STATUS[s][0], ORDER_STATUS[s][1]) : '—');
export const orderStatusTone = s => (ORDER_STATUS[s] ? ORDER_STATUS[s][2] : 'neutral');

const EVENT_SOURCES = { employee: ['موظف', 'Employee'], shopify: ['Shopify', 'Shopify'], system: ['النظام', 'System'] };
export const eventSourceLabel = s => (EVENT_SOURCES[s] ? tr(...EVENT_SOURCES[s]) : '—');

const DELAY_REASONS = {
  confirmation_sla: ['مهلة التأكيد عدّت', 'Confirmation SLA passed'],
  delivery_date_passed: ['ميعاد التوصيل عدّى من غير نتيجة', 'Delivery date passed without a result'],
  callback_overdue: ['معاودة الاتصال متأخرة', 'Callback overdue'],
};
export const delayReasonLabel = r => (DELAY_REASONS[r] ? tr(...DELAY_REASONS[r]) : r);
export const delayText = d => (d?.delayed ? d.reasons.map(delayReasonLabel).join(tr('، ', ', ')) : '');

const APPROVAL_STATUS = {
  pending: ['مستني الموافقة', 'Awaiting approval', 'attention'], approved: ['اتوافق عليه', 'Approved', 'success'],
  rejected: ['اترفض', 'Rejected', 'critical'], used: ['اتستخدم في التأكيد', 'Used for confirmation', 'neutral'],
  withdrawn: ['اتسحب', 'Withdrawn', 'neutral'],
};
export const approvalStatusLabel = s => (APPROVAL_STATUS[s] ? tr(APPROVAL_STATUS[s][0], APPROVAL_STATUS[s][1]) : s);
export const approvalStatusTone = s => (APPROVAL_STATUS[s] ? APPROVAL_STATUS[s][2] : 'neutral');
export const checklistLabel = k => (CHECKLIST[k] ? tr(...CHECKLIST[k]) : k);

const SETTING_NAMES = {
  'ops.hours': ['أوقات العمل', 'Working hours'], 'ops.value_tags': ['تاجات VIP و B2B', 'VIP and B2B tags'],
  'sync.tags.mode': ['مزامنة التاجات', 'Tag sync'], 'sync.note.mode': ['مزامنة الملاحظة', 'Note sync'],
  'sync.pickup.mode': ['مزامنة الاستلام من الفرع', 'Pickup sync'], 'sync.delivery.mode': ['تنفيذ الطلب عند التسليم', 'Fulfil on Delivered'],
  'shipday.import_categories': ['فئات Shipday', 'Shipday categories'], 'pickup.notify_on_collect': ['إشعار الاستلام', 'Collection notice'],
  shipping_rate_mappings: ['ربط طرق الدفع', 'Rate mapping'],
};
const SETTING_ACTIONS = {
  'settings.update': ['تعديل إعداد', 'Setting changed'], 'settings.holiday_create': ['إضافة إجازة', 'Holiday added'],
  'settings.holiday_update': ['تعديل إجازة', 'Holiday changed'], 'settings.holiday_delete': ['حذف إجازة', 'Holiday deleted'],
  'settings.rates_refresh': ['تحديث طرق الدفع', 'Rates refreshed'], 'settings.rate_map': ['ربط طريقة دفع', 'Rate mapped'],
  'settings.branch': ['تعديل فرع', 'Branch changed'], 'settings.locations_sync': ['مزامنة الفروع', 'Branches synced'],
};
export const settingName = k => (SETTING_NAMES[k] ? tr(...SETTING_NAMES[k]) : k);
export const settingActionLabel = a => (SETTING_ACTIONS[a] ? tr(...SETTING_ACTIONS[a]) : a);
