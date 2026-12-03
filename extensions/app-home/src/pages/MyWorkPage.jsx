import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, loadMe, orderNumericId } from '../lib/api.js';
import { tr, ltr, formatDate, formatDay, typeLabel, nextStep, roleLabel, confirmationLabel, segmentLabel, isHighValue, slaLabel, slaTone, delayText } from '../lib/i18n.js';
import ApprovalsCard from './ApprovalsCard.jsx';
import { Page, Card, Button, Badge, Alert, Metric, Empty, Skeleton, Tiles, List, ListItem, Stack, Spread, Muted, Strong } from '../ui/kit.jsx';

// Queue definitions: title, explanation, and which Orders view shows all of it.
const QUEUES = {
  confirm_queue: ['تأكيد الطلبات الجديدة', 'Confirm new orders', 'اتصل بالعميل وأكد البيانات والمنتجات والعنوان والدفع. الأقدم أولاً.', 'Call the customer and verify data, products, address and payment. Oldest first.', 'confirm'],
  confirm_data_missing: ['بيانات ناقصة', 'Data missing', 'أكمل البيانات الناقصة مع العميل.', 'Complete the missing data with the customer.', 'confirm'],
  cancel_risk: ['خطر إلغاء — قرار المشرف', 'Cancellation risk — your decision', 'تواصل مع العميل (Retention) وسجّل النتيجة. لا تلغِ مباشرة.', 'Talk to the customer (Retention) and record the outcome. Never cancel directly.', 'cancel_risk'],
  confirm_not_reached: ['لم يتم الوصول للعميل', 'Customers not reached', 'اكتمل تسلسل الاتصال بدون رد.', 'The contact sequence ended without an answer.', 'not_reached'],
  confirm_escalated: ['تأكيد متأخر أكثر من ساعتين', 'Unconfirmed for over 2 hours', 'تصعيد SLA للمشرف.', 'SLA escalation to the shift manager.', 'confirm'],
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
  ['confirm_queue', 'بانتظار التأكيد', 'Awaiting confirmation'],
  ['cancel_risk', 'خطر إلغاء', 'Cancellation risk', 'alert'],
  ['confirm_escalated', 'تأكيد متأخر', 'Late confirmation', 'alert'],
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
  const workload = data?.sections?.find(s => s.key === 'supervisor_workload');
  const name = emp && (emp.display_name || emp.email);

  return (
    <Page
      title={name ? tr(`مرحباً، ${name}`, `Hello, ${name}`) : tr('مهامي', 'My Work')}
      subtitle={emp ? `${roleLabel(emp.role_code)} · ${formatDay(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()))}` : ''}
      actions={perms.includes('orders.claim') ? <Button slot="primary-action" variant="primary" onClick={() => location.route('/orders')}>{tr('الطلبات', 'Orders')}</Button> : null}>
      {error && <Alert tone="critical">{error}</Alert>}
      {!data && !error && <Card><Skeleton /></Card>}

      {emp && emp.status !== 'active' && <Alert tone="warning" title={tr('الحساب بانتظار التفعيل', 'Account pending activation')}>{tr('اطلب من المدير تفعيل حسابك وتحديد دورك.', 'Ask an admin to activate your account and set your role.')}</Alert>}
      {emp && emp.status === 'active' && !perms.includes('orders.view') && <Alert tone="info">{tr('دورك لا يستخدم هذا التطبيق. السائقون يعملون في Shipday.', 'Your role does not use this app. Drivers work in Shipday.')}</Alert>}

      {data?.summary && (
        <Tiles wide={5}>
          <Metric value={data.summary.assigned} label={tr('طلبات معايا', 'Assigned to me')} />
          <Metric value={data.summary.overdue} label={tr('متأخر ويحتاج تدخل', 'Overdue')} tone="alert" />
          <Metric value={data.summary.dueSoon} label={tr('مهلته قربت', 'Due soon')} tone="alert" />
          <Metric value={data.summary.highPriority} label={tr('أولوية عالية', 'High priority')} />
          <Metric value={data.summary.pendingApprovals} label={data.summary.pendingApprovalsScope === 'to_decide' ? tr('موافقات مستنياك', 'Approvals to decide') : tr('طلباتي المستنية موافقة', 'My requests awaiting approval')} />
        </Tiles>
      )}

      {(perms.includes('approvals.decide') || perms.includes('orders.confirm')) && emp?.status === 'active' && (
        <ApprovalsCard canDecide={perms.includes('approvals.decide')} onChange={load} />
      )}

      {metrics.length > 0 && (
        <Tiles>
          {metrics.map(([key, ar, en, tone]) => (
            <Metric key={key} value={counts[key]} label={tr(ar, en)} tone={tone} onClick={() => location.route(`/orders?view=${QUEUES[key][4]}`)} />
          ))}
        </Tiles>
      )}

      {data && queues.length === 0 && perms.includes('orders.view') && (
        <Card><Empty icon="check" title={tr('لا توجد مهام الآن', 'Nothing waiting for you')}>{tr('ستظهر الطلبات هنا عندما تحتاج إجراءً منك.', 'Orders appear here when they need you.')}</Empty></Card>
      )}

      {queues.map(section => {
        const [ar, en, dar, den, view] = QUEUES[section.key] || [section.key, section.key, '', '', 'all'];
        const shown = section.items.slice(0, 8);
        const critical = section.key === 'delayed' || section.key === 'supervisor_overdue';
        return (
          <s-section key={section.key} padding="none">
            <s-box padding="base">
              <Stack gap="small-100">
                <Spread>
                  <s-heading>{tr(ar, en)}</s-heading>
                  <Badge tone={critical ? 'critical' : 'neutral'}>{String(section.items.length)}</Badge>
                </Spread>
                {(dar || den) ? <Muted>{tr(dar, den)}</Muted> : null}
              </Stack>
            </s-box>
            <s-divider />
            <List>
              {shown.map(item => (
                <ListItem key={item.shopify_order_id} onClick={() => open(item.shopify_order_id)}
                  title={<Strong>{ltr(item.order_name || `#${orderNumericId(item.shopify_order_id)}`)}</Strong>}
                  badges={<>
                    {item.fulfillment_type ? <Badge tone="info">{typeLabel(item.fulfillment_type)}</Badge> : item.suggested_type ? <Badge>{typeLabel(item.suggested_type)}</Badge> : null}
                    {item.sla && ['pending', 'data_missing'].includes(item.confirmation) && item.sla.state !== 'done' && section.key.startsWith('confirm') && <Badge tone={slaTone(item.sla.state)}>{slaLabel(item.sla.state)}</Badge>}
                    {isHighValue(item.order_value_segment) && <Badge tone="caution">{segmentLabel(item.order_value_segment)}</Badge>}
                    {item.delay?.delayed && <Badge tone="critical" icon="alert-triangle">{delayText(item.delay)}</Badge>}
                  </>}
                  meta={[
                    section.key === 'warehouse_stock' ? `${tr('طلب جديد', 'New order')} · ${formatDate(item.updated_at)}`
                      : section.key.startsWith('confirm') ? `${confirmationLabel(item.confirmation)} · ${formatDate(item.order_created_at || item.created_at)}${item.contact_attempts ? ` · ${tr('محاولات', 'attempts')} ${item.contact_attempts}` : ''}${item.next_contact_at ? ` · ${tr('التالية', 'next')} ${formatDate(item.next_contact_at)}` : ''}`
                      : section.key === 'cancel_risk' ? (item.cancel_risk_reason || tr('العميل يريد الإلغاء', 'Customer wants to cancel'))
                      : nextStep(item),
                    item.delivery_date ? `${formatDay(item.delivery_date)} ${ltr(item.slot_start || '')}${item.route_code ? ` · ${item.route_code}` : ''}` : '',
                    item.branch_name || '',
                    item.callback_at && section.key.includes('callback') ? formatDate(item.callback_at) : '',
                    item.owner_name || '',
                  ].filter(Boolean).join(' · ')} />
              ))}
            </List>
            {section.items.length > shown.length && (
              <s-box padding="small-300">
                <Button variant="plain" onClick={() => location.route(`/orders?view=${view}`)}>{tr('عرض الكل', 'View all')} ({section.items.length})</Button>
              </s-box>
            )}
          </s-section>
        );
      })}

      {workload && (
        <Card title={tr('حِمل فريق المبيعات', 'Sales workload')}>
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">{tr('الموظف', 'Employee')}</s-table-header>
              <s-table-header listSlot="inline" format="numeric">{tr('طلبات مفتوحة', 'Open orders')}</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {workload.rows.map(r => (
                <s-table-row key={r.id}><s-table-cell>{r.display_name}</s-table-cell><s-table-cell>{String(r.open_orders)}</s-table-cell></s-table-row>
              ))}
            </s-table-body>
          </s-table>
        </Card>
      )}
    </Page>
  );
}
