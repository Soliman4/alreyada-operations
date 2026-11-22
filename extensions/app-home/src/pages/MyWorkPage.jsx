import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, loadMe, orderNumericId } from '../lib/api.js';
import { tr, formatDate, formatDay, typeLabel, nextStep, nextTone, roleLabel } from '../lib/i18n.js';
import { LanguageSwitch, Notice, Loading, Row } from '../components/common.jsx';

const SECTIONS = {
  sales_callbacks: ['معاودة الاتصال', 'Callbacks', 'عملاء طلبوا معاودة الاتصال أو لم يردوا.', 'Customers to call back or who did not answer.'],
  sales_active: ['طلباتي النشطة', 'My active orders', 'فحص المخزون، التواصل، أو اختيار طريقة التسليم.', 'Stock check, contact, or choosing fulfillment.'],
  sales_booking: ['استكمال التسليم', 'Finish fulfillment setup', 'حجز موعد GDL، اختيار الفرع، أو تأكيد عنوان بوسطة.', 'Book GDL, choose the branch, or confirm the Bosta address.'],
  shipping_vip: ['VIP سريع', 'VIP Express', 'أولوية قصوى.', 'Highest priority.'],
  shipping_express: ['توصيل سريع', 'Express', 'تحديد الموعد، التغليف، والتسليم للسائق.', 'Agree window, pack, hand to driver.'],
  shipping_shipday: ['إجراءات Shipday', 'Shipday actions', 'طلبات يجب إضافتها أو حذفها في Shipday يدوياً.', 'Orders to add or remove in Shipday by hand.'],
  shipping_gdl_today: ['GDL اليوم وغداً', 'GDL today and tomorrow', 'توصيلات محجوزة على الخطوط.', 'Booked route deliveries.'],
  warehouse_pack: ['للتغليف', 'To pack', 'بوسطة، سريع، وVIP جاهزة للتجهيز.', 'Bosta, Express and VIP ready to pack.'],
  branch_prepare: ['للتجهيز في الفرع', 'To prepare at the branch', '', ''],
  branch_ready: ['جاهز للاستلام', 'Ready for pickup', 'امسح الطلب عند حضور العميل.', 'Scan the order when the customer arrives.'],
  supervisor_overdue: ['معاودة اتصال متأخرة', 'Overdue callbacks', '', ''],
  supervisor_type: ['بانتظار اختيار طريقة التسليم', 'Waiting for a fulfillment choice', '', ''],
  supervisor_failed: ['تعذر التسليم أو مرتجع', 'Failed or returned', '', ''],
};

export default function MyWorkPage() {
  const location = useLocation();
  const [me, setMe] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    try {
      setLoading(true); setError('');
      const profile = await loadMe();
      setMe(profile);
      if (profile.employee?.status === 'active' && (profile.permissions || []).includes('orders.view')) {
        setData(await api('/api/my-work'));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  const open = id => location.route(`/orders/${orderNumericId(id)}`);
  const perms = me?.permissions || [];
  const emp = me?.employee;

  return (
    <s-page heading={tr('مهامي', 'My Work')}>
      <LanguageSwitch slot="secondary-actions" />
      <s-button slot="primary-action" variant="primary" onClick={load} disabled={loading}>{tr('تحديث', 'Refresh')}</s-button>

      {loading && <Loading />}
      <Notice error={error} />

      {emp && (
        <s-section>
          <Row>
            <s-stack gap="small-200">
              <s-heading>{emp.display_name || emp.email || tr('موظف', 'Employee')}</s-heading>
              <s-text color="subdued">{roleLabel(emp.role_code)}{emp.status !== 'active' ? ` · ${tr('الحساب بانتظار التفعيل', 'Account pending activation')}` : ''}</s-text>
            </s-stack>
            {perms.includes('orders.claim') && <s-button variant="secondary" onClick={() => location.route('/orders')}>{tr('استلام طلبات جديدة', 'Claim new orders')}</s-button>}
          </Row>
        </s-section>
      )}

      {emp && emp.status !== 'active' && (
        <s-banner tone="warning">{tr('حسابك غير مفعّل بعد. اطلب من المدير تفعيله وتحديد دورك.', 'Your account is not active yet. Ask an admin to activate it and set your role.')}</s-banner>
      )}
      {emp && emp.status === 'active' && !perms.includes('orders.view') && (
        <s-banner tone="info">{tr('دورك لا يحتاج هذا التطبيق. السائقون يعملون من خلال Shipday.', 'Your role does not use this app. Drivers work in Shipday.')}</s-banner>
      )}

      {data && data.sections.filter(s => s.items).length === 0 && (
        <s-banner tone="success">{tr('لا توجد مهام الآن.', 'Nothing waiting for you right now.')}</s-banner>
      )}

      {data && data.sections.filter(s => s.items && s.items.length).map(section => {
        const [ar, en, dar, den] = SECTIONS[section.key] || [section.key, section.key, '', ''];
        return (
          <s-section key={section.key} heading={`${tr(ar, en)} (${section.items.length})`}>
            {(dar || den) && <s-text color="subdued">{tr(dar, den)}</s-text>}
            <div style={{ display: 'grid', gap: '6px', marginTop: '8px' }}>
              {section.items.map(item => (
                <button key={item.shopify_order_id} type="button" onClick={() => open(item.shopify_order_id)}
                  style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between', textAlign: 'start', font: 'inherit', padding: '10px 12px', border: '1px solid #e1e3e5', borderRadius: '10px', background: '#fff', cursor: 'pointer' }}>
                  <span style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <strong>{item.order_name || `#${orderNumericId(item.shopify_order_id)}`}</strong>
                    {item.fulfillment_type && <s-badge tone="info">{typeLabel(item.fulfillment_type)}</s-badge>}
                    <s-badge tone={nextTone(item)}>{nextStep(item)}</s-badge>
                    {item.scheduled_date && <span style={{ fontSize: '12px', color: '#6d7175' }}>{formatDay(item.scheduled_date)} · {item.scheduled_window}</span>}
                    {item.shipday_action && !item.shipday_action_done_at && <s-badge tone="warning">{item.shipday_action === 'add' ? tr('أضف في Shipday', 'Add in Shipday') : tr('احذف من Shipday', 'Remove from Shipday')}</s-badge>}
                  </span>
                  <span style={{ fontSize: '12px', color: '#6d7175' }}>{item.owner_name || tr('غير مستلم', 'Unclaimed')} · {formatDate(item.updated_at)}</span>
                </button>
              ))}
            </div>
          </s-section>
        );
      })}

      {data?.sections.find(s => s.key === 'supervisor_workload') && (
        <s-section heading={tr('حمل العمل لفريق المبيعات', 'Sales workload')}>
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">{tr('الموظف', 'Employee')}</s-table-header>
              <s-table-header>{tr('طلبات مفتوحة', 'Open orders')}</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {data.sections.find(s => s.key === 'supervisor_workload').rows.map(r => (
                <s-table-row key={r.id}><s-table-cell>{r.display_name}</s-table-cell><s-table-cell>{r.open_orders}</s-table-cell></s-table-row>
              ))}
            </s-table-body>
          </s-table>
        </s-section>
      )}

      {data?.sections.find(s => s.key === 'sync_health') && (() => {
        const rows = data.sections.find(s => s.key === 'sync_health').rows;
        const problems = rows.filter(r => ['failed', 'blocked', 'conflict'].includes(r.status)).reduce((n, r) => n + Number(r.total), 0);
        const preview = rows.filter(r => r.status === 'preview').reduce((n, r) => n + Number(r.total), 0);
        return (
          <s-section heading={tr('مزامنة Shopify', 'Shopify sync')}>
            <Row>
              <s-text>{problems ? tr(`${problems} مشكلة مزامنة`, `${problems} sync problem(s)`) : tr('لا توجد مشاكل مزامنة', 'No sync problems')}{preview ? ` · ${tr(`${preview} في وضع المعاينة`, `${preview} in preview mode`)}` : ''}</s-text>
              <s-button variant="secondary" onClick={() => location.route('/settings')}>{tr('صحة المزامنة', 'Sync health')}</s-button>
            </Row>
          </s-section>
        );
      })()}
    </s-page>
  );
}
