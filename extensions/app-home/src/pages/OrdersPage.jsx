import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, orderNumericId } from '../lib/api.js';
import { tr, ltr, formatDate, formatMoney, typeLabel, nextStep, nextTone, paymentLabel, paymentTone, syncSummary, opsStageLabel, opsStageTone, slaLabel, slaTone } from '../lib/i18n.js';
import { Page, Card, Button, Badge, Alert, Select, TextField, Empty, Skeleton, Columns, Row, Spread, Stack, Muted } from '../ui/kit.jsx';

const VIEWS = [
  { value: 'all', ar: 'الكل', en: 'All' },
  { value: 'mine', ar: 'طلباتي', en: 'Mine' },
  { value: 'confirm', ar: 'بانتظار التأكيد', en: 'Awaiting confirmation' },
  { value: 'not_reached', ar: 'لم يتم الوصول', en: 'Not reached' },
  { value: 'cancel_risk', ar: 'خطر إلغاء', en: 'Cancellation risk' },
  { value: 'high_value', ar: 'قيمة عالية / VIP', en: 'High value / VIP' },
  { value: 'stock', ar: 'بانتظار المخزن', en: 'Awaiting warehouse' },
  { value: 'date', ar: 'تأكيد الموعد', en: 'Confirm date' },
  { value: 'callbacks', ar: 'معاودة الاتصال', en: 'Callbacks' },
  { value: 'pickup', ar: 'استلام من الفرع', en: 'Branch pickup' },
  { value: 'gdl', ar: 'GDL', en: 'Local GDL' },
  { value: 'express', ar: 'سريع', en: 'Express' },
  { value: 'dispatch', ar: 'في التوصيل', en: 'In delivery' },
  { value: 'shipday', ar: 'إجراء Shipday', en: 'Shipday actions' },
  { value: 'completed', ar: 'مكتمل', en: 'Completed' },
  { value: 'cancelled', ar: 'ملغي', en: 'Cancelled' },
];

function initialView(url) {
  try { const v = new URLSearchParams(url.split('?')[1] || '').get('view'); return VIEWS.some(x => x.value === v) ? v : 'all'; } catch { return 'all'; }
}

const EMPTY_FILTERS = { search: '', payment: 'all', fulfillment: 'all', source: 'all' };

export default function OrdersPage() {
  const location = useLocation();
  const [view, setView] = useState(initialView(location.url));
  const [orders, setOrders] = useState(null);
  const [pageInfo, setPageInfo] = useState({ hasNextPage: false, endCursor: null });
  const [cursors, setCursors] = useState([null]);
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);

  async function load({ cursor = null, pageNo = 0, v = view, f = filters } = {}) {
    try {
      setError(''); setOrders(null);
      const query = { first: 25, after: cursor || undefined };
      if (v !== 'all') query.view = v;
      else {
        if (f.search.trim()) query.search = f.search.trim();
        if (f.payment !== 'all') query.payment = f.payment;
        if (f.fulfillment !== 'all') query.fulfillment = f.fulfillment;
        if (f.source !== 'all') query.source = f.source;
      }
      const r = await api('/api/orders', { query });
      setOrders(r.orders || []);
      setPageInfo(r.pageInfo || {});
      setPage(pageNo);
    } catch (err) { setError(err.message); setOrders([]); }
  }
  useEffect(() => { load(); }, []);

  const changeView = v => { setView(v); setCursors([null]); load({ v }); };
  const apply = f => { setFilters(f); setCursors([null]); load({ f }); };
  const open = o => location.route(`/orders/${orderNumericId(o.id)}`);
  const activeFilters = [filters.search, filters.payment !== 'all', filters.fulfillment !== 'all', filters.source !== 'all'].filter(Boolean).length;
  const owner = o => (o.assignment?.employeeId ? (o.assignment.isAssignedToMe ? tr('أنت', 'You') : o.assignment.employeeName) : tr('غير مستلم', 'Unclaimed'));

  return (
    <Page title={tr('الطلبات', 'Orders')} subtitle={tr('ابحث، صفِّ، وافتح مساحة عمل الطلب', 'Search, filter and open an order workspace')}
      actions={<Button slot="secondary-actions" icon="refresh" onClick={() => load({ cursor: cursors[page], pageNo: page })}>{tr('تحديث', 'Refresh')}</Button>}>
      <Card>
        <Stack>
          <Select label={tr('العرض', 'View')} value={view} onValue={changeView} options={VIEWS.map(v => ({ value: v.value, label: tr(v.ar, v.en) }))} />
          {view === 'all' && (
            <Stack gap="small-300">
              <s-search-field label={tr('بحث', 'Search')} labelAccessibilityVisibility="exclusive" value={search}
                placeholder={tr('رقم الطلب، البريد، أو الهاتف', 'Order number, email or phone')}
                onInput={e => setSearch(e.currentTarget.value)}
                onChange={e => apply({ ...filters, search: e.currentTarget.value })} />
              <Columns cols={3} min={600} gap="small-300">
                <Select label={tr('الدفع', 'Payment')} value={filters.payment} onValue={v => apply({ ...filters, payment: v })} options={[
                  { value: 'all', label: tr('كل حالات الدفع', 'All payment statuses') }, { value: 'paid', label: tr('مدفوع', 'Paid') }, { value: 'pending', label: tr('بانتظار الدفع', 'Pending') },
                  { value: 'authorized', label: tr('مصرح', 'Authorized') }, { value: 'partially_paid', label: tr('مدفوع جزئياً', 'Partially paid') }, { value: 'refunded', label: tr('مسترد', 'Refunded') }]} />
                <Select label={tr('التنفيذ', 'Fulfillment')} value={filters.fulfillment} onValue={v => apply({ ...filters, fulfillment: v })} options={[
                  { value: 'all', label: tr('كل حالات التنفيذ', 'All fulfillment') }, { value: 'unshipped', label: tr('غير منفذ', 'Unfulfilled') },
                  { value: 'partial', label: tr('منفذ جزئياً', 'Partially fulfilled') }, { value: 'fulfilled', label: tr('منفذ', 'Fulfilled') }, { value: 'on_hold', label: tr('معلق', 'On hold') }]} />
                <Select label={tr('المصدر', 'Source')} value={filters.source} onValue={v => apply({ ...filters, source: v })} options={[
                  { value: 'all', label: tr('كل المصادر', 'All sources') }, { value: 'web', label: tr('المتجر الإلكتروني', 'Online store') },
                  { value: 'pos', label: 'POS' }, { value: 'shopify_draft_order', label: tr('يدوي', 'Manual') }]} />
              </Columns>
              {activeFilters > 0 && <Row><Button variant="plain" onClick={() => { setSearch(''); apply(EMPTY_FILTERS); }}>{tr('مسح الفلاتر', 'Clear filters')} ({activeFilters})</Button></Row>}
            </Stack>
          )}
        </Stack>
      </Card>

      {error && <Alert tone="critical">{error}</Alert>}
      <s-section padding="none">
        {orders === null && <Skeleton />}
        {orders && !orders.length && !error && <Empty title={tr('لا توجد طلبات هنا', 'No orders here')}>{tr('جرّب عرضاً آخر أو غيّر البحث.', 'Try another view or change the search.')}</Empty>}
        {orders && orders.length > 0 && (
          <s-table variant="auto" paginate hasPreviousPage={page > 0} hasNextPage={Boolean(pageInfo.hasNextPage)}
            onPreviousPage={() => load({ cursor: cursors[page - 1] || null, pageNo: page - 1 })}
            onNextPage={() => { const next = [...cursors]; next[page + 1] = pageInfo.endCursor; setCursors(next); load({ cursor: pageInfo.endCursor, pageNo: page + 1 }); }}>
            <s-table-header-row>
              <s-table-header listSlot="primary">{tr('الطلب', 'Order')}</s-table-header>
              <s-table-header listSlot="secondary">{tr('العميل', 'Customer')}</s-table-header>
              <s-table-header listSlot="inline">{tr('المرحلة', 'Stage')}</s-table-header>
              <s-table-header listSlot="labeled">{tr('الخطوة التالية', 'Next step')}</s-table-header>
              <s-table-header listSlot="labeled">{tr('طريقة التسليم', 'Method')}</s-table-header>
              <s-table-header listSlot="labeled">{tr('المسؤول', 'Owner')}</s-table-header>
              <s-table-header listSlot="inline">{tr('الدفع', 'Payment')}</s-table-header>
              <s-table-header listSlot="labeled" format="currency">{tr('الإجمالي', 'Total')}</s-table-header>
              <s-table-header listSlot="labeled">Shopify</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {orders.map(o => {
                const w = o.workflow;
                const sync = syncSummary(w?.sync);
                const linkId = `order-${orderNumericId(o.id)}`;
                return (
                  <s-table-row key={o.id} clickDelegate={linkId}>
                    <s-table-cell>
                      <s-stack gap="none">
                        <s-link id={linkId} onClick={() => open(o)}>{ltr(o.name)}</s-link>
                        <s-text color="subdued">{formatDate(o.createdAt)}</s-text>
                      </s-stack>
                    </s-table-cell>
                    <s-table-cell>{o.shippingAddress?.name || o.email || '—'}{o.shippingAddress?.city ? ` · ${o.shippingAddress.city}` : ''}</s-table-cell>
                    <s-table-cell>
                      <s-stack direction="inline" gap="small-100">
                        {w?.ops_stage ? <Badge tone={opsStageTone(w.ops_stage)}>{opsStageLabel(w.ops_stage)}</Badge> : '—'}
                        {w?.sla && ['at_risk', 'breached'].includes(w.sla.state) && <Badge tone={slaTone(w.sla.state)}>{slaLabel(w.sla.state)}</Badge>}
                      </s-stack>
                    </s-table-cell>
                    <s-table-cell><Badge tone={nextTone(w)}>{nextStep(w)}</Badge></s-table-cell>
                    <s-table-cell>{w?.fulfillment_type ? typeLabel(w.fulfillment_type) : '—'}</s-table-cell>
                    <s-table-cell>{owner(o)}</s-table-cell>
                    <s-table-cell><Badge tone={paymentTone(o.displayFinancialStatus)}>{paymentLabel(o.displayFinancialStatus)}</Badge></s-table-cell>
                    <s-table-cell>{formatMoney(o.totalPriceSet?.shopMoney)}</s-table-cell>
                    <s-table-cell><Badge tone={sync.tone}>{sync.label}</Badge></s-table-cell>
                  </s-table-row>
                );
              })}
            </s-table-body>
          </s-table>
        )}
      </s-section>
      {orders && orders.length > 0 && <Spread><Muted>{tr('صفحة', 'Page')} {page + 1}</Muted><s-box /></Spread>}
    </Page>
  );
}
