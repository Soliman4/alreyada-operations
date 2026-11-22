import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, loadMe, orderNumericId } from '../lib/api.js';
import { tr, ltr, formatDate, formatDay, typeLabel, nextStep, nextTone, roleLabel } from '../lib/i18n.js';
import { Page, Card, Button, Badge, Alert, Metric, Empty, Skeleton, Icon } from '../ui/kit.jsx';

// Queue definitions: title, explanation, and which Orders view shows all of it.
const QUEUES = {
  warehouse_stock: ['بانتظار تأكيد المخزن', 'Awaiting warehouse confirmation', 'طلبات GDL والسريع الجديدة: أكّد توفر المنتجات.', 'New Local GDL and Express orders: confirm availability.', 'stock'],
  sales_date: ['تأكيد موعد التوصيل', 'Confirm delivery date', 'اتصل بالعميل واحجز موعده من التقويم.', 'Call the customer and book their slot on the calendar.', 'date'],
  sales_callbacks: ['معاودة الاتصال', 'Callbacks', 'عملاء طلبوا معاودة الاتصال أو لم يردوا.', 'Customers to call back.', 'callbacks'],
  sales_unclaimed: ['جاهزة للاستلام من المبيعات', 'Ready to claim', 'المخزن أكد المخزون ولا يوجد موظف مسؤول بعد.', 'Stock confirmed, no owner yet.', 'date'],
  sales_branch: ['اختيار فرع الاستلام', 'Choose pickup branch', '', '', 'pickup'],
  branch_confirm: ['تأكيد المخزون بالفرع', 'Confirm stock at branch', 'افحص المخزون واحجزه للطلب وأبلغ العميل.', 'Check, reserve and notify the customer.', 'pickup'],
  branch_ready: ['جاهز للاستلام', 'Ready for pickup', 'امسح الطلب عند حضور العميل.', 'Scan the order when the customer arrives.', 'pickup'],
  shipping_express_review: ['سريع: مراجعة وتعيين سائق', 'Express: review and assign', 'عيّن السائق في Shipday ثم أكّد هنا.', 'Assign the driver in Shipday, then confirm here.', 'express'],
  shipping_shipday: ['إجراءات Shipday', 'Shipday actions', 'طلبات تحتاج إضافة أو حذفاً يدوياً في Shipday.', 'Orders to add or remove in Shipday by hand.', 'shipday'],
  shipping_out: ['توصيل اليوم وغداً', 'Out today and tomorrow', '', '', 'dispatch'],
  delayed: ['متأخرة', 'Delayed', 'مر تاريخ التوصيل المحجوز بدون تسجيل نتيجة.', 'The booked date passed without an outcome.', 'dispatch'],
  supervisor_overdue: ['معاودة اتصال متأخرة', 'Overdue callbacks', '', '', 'callbacks'],
  supervisor_failed: ['تعذر التسليم أو مرتجع', 'Failed or returned', '', '', 'dispatch'],
};

const METRICS = [
  ['warehouse_stock', 'بانتظار المخزن', 'Awaiting warehouse'],
  ['sales_date', 'تأكيد الموعد', 'Confirm date'],
  ['sales_callbacks', 'معاودة اتصال', 'Callbacks'],
  ['branch_ready', 'جاهز للاستلام', 'Ready for pickup'],
  ['shipping_express_review', 'بانتظار التوزيع', 'Awaiting dispatch'],
  ['shipping_out', 'توصيل اليوم وغداً', 'Out today/tomorrow'],
  ['delayed', 'متأخرة', 'Delayed', 'alert'],
];

export default function MyWorkPage() {
  const location = useLocation();
  const [me, setMe] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  async function load() {
    try {
      setError('');
      const profile = await loadMe();
      setMe(profile);
      if (profile.employee?.status === 'active' && (profile.permissions || []).includes('orders.view')) setData(await api('/api/my-work'));
      else setData({ sections: [], counts: {} });
    } catch (err) { setError(err.message); }
  }
  useEffect(() => { load(); }, []);

  const emp = me?.employee;
  const perms = me?.permissions || [];
  const open = id => location.route(`/orders/${orderNumericId(id)}`);
  const counts = data?.counts || {};
  const metrics = METRICS.filter(([key]) => key in counts);
  const queues = (data?.sections || []).filter(s => s.items && s.items.length);

  return (
    <Page
      title={emp && (emp.display_name || emp.email) ? tr(`مرحباً، ${emp.display_name || emp.email}`, `Hello, ${emp.display_name || emp.email}`) : tr('مهامي', 'My Work')}
      subtitle={emp ? `${roleLabel(emp.role_code)} · ${formatDay(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()))}` : ''}
      actions={perms.includes('orders.claim') ? <Button variant="primary" onClick={() => location.route('/orders')}>{tr('الطلبات', 'Orders')}</Button> : null}>
      {error && <Alert tone="critical">{error}</Alert>}
      {!data && !error && <div className="ao-metrics">{[1, 2, 3, 4].map(i => <div key={i} className="ao-card" style={{ padding: '16px' }}><Skeleton lines={2} /></div>)}</div>}

      {emp && emp.status !== 'active' && <Alert tone="warning" title={tr('الحساب بانتظار التفعيل', 'Account pending activation')}>{tr('اطلب من المدير تفعيل حسابك وتحديد دورك.', 'Ask an admin to activate your account and set your role.')}</Alert>}
      {emp && emp.status === 'active' && !perms.includes('orders.view') && <Alert tone="info">{tr('دورك لا يستخدم هذا التطبيق. السائقون يعملون في Shipday.', 'Your role does not use this app. Drivers work in Shipday.')}</Alert>}

      {metrics.length > 0 && (
        <div className="ao-metrics">
          {metrics.map(([key, ar, en, tone]) => (
            <Metric key={key} value={counts[key]} label={tr(ar, en)} tone={tone}
              onClick={() => { const el = document.getElementById(`q-${key}`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); else location.route(`/orders?view=${QUEUES[key][4]}`); }} />
          ))}
        </div>
      )}

      {data && queues.length === 0 && perms.includes('orders.view') && (
        <Card><Empty icon="check" title={tr('لا توجد مهام الآن', 'Nothing waiting for you')}>{tr('ستظهر الطلبات هنا عندما تحتاج إجراءً منك.', 'Orders appear here when they need you.')}</Empty></Card>
      )}

      {queues.map(section => {
        const [ar, en, dar, den, view] = QUEUES[section.key] || [section.key, section.key, '', '', 'all'];
        const shown = section.items.slice(0, 8);
        return (
          <section key={section.key} id={`q-${section.key}`} className="ao-section">
            <h2>{tr(ar, en)} <Badge plain tone={section.key === 'delayed' || section.key === 'supervisor_overdue' ? 'critical' : 'neutral'}>{section.items.length}</Badge></h2>
            {(dar || den) && <p className="ao-small ao-muted" style={{ margin: '-6px 0 10px' }}>{tr(dar, den)}</p>}
            <Card flush>
              <div className="ao-list">
                {shown.map(item => (
                  <button key={item.shopify_order_id} type="button" className="ao-item" onClick={() => open(item.shopify_order_id)}>
                    <span className="ao-item__main">
                      <span className="ao-item__title">
                        {ltr(item.order_name || `#${orderNumericId(item.shopify_order_id)}`)}
                        {item.fulfillment_type && <Badge tone="info" plain>{typeLabel(item.fulfillment_type)}</Badge>}
                        {!item.fulfillment_type && item.suggested_type && <Badge plain>{typeLabel(item.suggested_type)}</Badge>}
                      </span>
                      <span className="ao-item__meta">
                        {section.key === 'warehouse_stock' ? `${tr('طلب جديد', 'New order')} · ${formatDate(item.updated_at)}` : nextStep(item)}
                        {item.delivery_date ? ` · ${formatDay(item.delivery_date)} ${ltr(item.slot_start || '')}${item.route_code ? ` · ${item.route_code}` : ''}` : ''}
                        {item.branch_name ? ` · ${item.branch_name}` : ''}
                        {item.callback_at && section.key.includes('callback') ? ` · ${formatDate(item.callback_at)}` : ''}
                        {item.owner_name ? ` · ${item.owner_name}` : ''}
                      </span>
                    </span>
                    <Icon name="chevron" className="ao-chev" />
                  </button>
                ))}
              </div>
            </Card>
            {section.items.length > shown.length && (
              <div style={{ marginTop: '8px' }}><Button variant="plain" onClick={() => location.route(`/orders?view=${view}`)}>{tr('عرض الكل', 'View all')} ({section.items.length})</Button></div>
            )}
          </section>
        );
      })}

      {data?.sections?.find(s => s.key === 'supervisor_workload') && (
        <section className="ao-section">
          <h2>{tr('حِمل فريق المبيعات', 'Sales workload')}</h2>
          <Card flush>
            <table className="ao-table">
              <thead><tr><th>{tr('الموظف', 'Employee')}</th><th>{tr('طلبات مفتوحة', 'Open orders')}</th></tr></thead>
              <tbody>{data.sections.find(s => s.key === 'supervisor_workload').rows.map(r => <tr key={r.id} style={{ cursor: 'default' }}><td>{r.display_name}</td><td className="ao-strong">{r.open_orders}</td></tr>)}</tbody>
            </table>
          </Card>
        </section>
      )}
    </Page>
  );
}
