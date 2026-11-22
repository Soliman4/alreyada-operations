import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, orderNumericId } from '../lib/api.js';
import { tr, ltr, formatDate, formatMoney, typeLabel, nextStep, nextTone, paymentLabel, paymentTone, syncSummary } from '../lib/i18n.js';
import { Page, Card, Button, Badge, Alert, Tabs, Input, Select, Empty, Skeleton, Icon } from '../ui/kit.jsx';

const VIEWS = [
  { value: 'all', ar: 'الكل', en: 'All' },
  { value: 'mine', ar: 'طلباتي', en: 'Mine' },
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

export default function OrdersPage() {
  const location = useLocation();
  const [view, setView] = useState(initialView(location.url));
  const [orders, setOrders] = useState(null);
  const [pageInfo, setPageInfo] = useState({ hasNextPage: false, endCursor: null });
  const [cursors, setCursors] = useState([null]);
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ search: '', payment: 'all', fulfillment: 'all', source: 'all' });
  const [showFilters, setShowFilters] = useState(false);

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

  return (
    <Page title={tr('الطلبات', 'Orders')} subtitle={tr('ابحث، صفِّ، وافتح مساحة عمل الطلب', 'Search, filter and open an order workspace')}
      actions={<Button icon="search" variant="plain" onClick={() => load({ cursor: cursors[page], pageNo: page })} aria-label={tr('تحديث', 'Refresh')}>{tr('تحديث', 'Refresh')}</Button>}>
      <Tabs value={view} onChange={changeView} items={VIEWS.map(v => ({ value: v.value, label: tr(v.ar, v.en) }))} />

      {view === 'all' && (
        <div className="ao-stack" style={{ marginBlockEnd: '16px' }}>
          <form className="ao-row" style={{ flexWrap: 'nowrap' }} onSubmit={e => { e.preventDefault(); apply({ ...filters, search }); }}>
            <Input type="search" value={search} onInput={e => setSearch(e.currentTarget.value)} placeholder={tr('رقم الطلب، البريد، أو الهاتف', 'Order number, email or phone')} aria-label={tr('بحث', 'Search')} />
            <Button type="submit" variant="primary" icon="search" aria-label={tr('بحث', 'Search')} />
            <Button onClick={() => setShowFilters(!showFilters)}>{tr('تصفية', 'Filters')}{activeFilters ? ` (${activeFilters})` : ''}</Button>
          </form>
          {showFilters && (
            <Card>
              <div style={{ display: 'grid', gap: '12px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))' }}>
                <Select aria-label={tr('الدفع', 'Payment')} value={filters.payment} onChange={e => apply({ ...filters, payment: e.currentTarget.value })} options={[
                  { value: 'all', label: tr('كل حالات الدفع', 'All payment statuses') }, { value: 'paid', label: tr('مدفوع', 'Paid') }, { value: 'pending', label: tr('بانتظار الدفع', 'Pending') },
                  { value: 'authorized', label: tr('مصرح', 'Authorized') }, { value: 'partially_paid', label: tr('مدفوع جزئياً', 'Partially paid') }, { value: 'refunded', label: tr('مسترد', 'Refunded') }]} />
                <Select aria-label={tr('التنفيذ', 'Fulfillment')} value={filters.fulfillment} onChange={e => apply({ ...filters, fulfillment: e.currentTarget.value })} options={[
                  { value: 'all', label: tr('كل حالات التنفيذ', 'All fulfillment') }, { value: 'unshipped', label: tr('غير منفذ', 'Unfulfilled') },
                  { value: 'partial', label: tr('منفذ جزئياً', 'Partially fulfilled') }, { value: 'fulfilled', label: tr('منفذ', 'Fulfilled') }, { value: 'on_hold', label: tr('معلق', 'On hold') }]} />
                <Select aria-label={tr('المصدر', 'Source')} value={filters.source} onChange={e => apply({ ...filters, source: e.currentTarget.value })} options={[
                  { value: 'all', label: tr('كل المصادر', 'All sources') }, { value: 'web', label: tr('المتجر الإلكتروني', 'Online store') },
                  { value: 'pos', label: 'POS' }, { value: 'shopify_draft_order', label: tr('يدوي', 'Manual') }]} />
              </div>
              {activeFilters > 0 && <div style={{ marginTop: '12px' }}><Button variant="plain" onClick={() => { setSearch(''); apply({ search: '', payment: 'all', fulfillment: 'all', source: 'all' }); }}>{tr('مسح الفلاتر', 'Clear filters')}</Button></div>}
            </Card>
          )}
        </div>
      )}

      {error && <Alert tone="critical">{error}</Alert>}
      <Card flush>
        {orders === null && <div style={{ padding: '16px' }}><Skeleton lines={6} /></div>}
        {orders && !orders.length && !error && <Empty title={tr('لا توجد طلبات هنا', 'No orders here')}>{tr('جرّب عرضاً آخر أو غيّر البحث.', 'Try another view or change the search.')}</Empty>}
        {orders && orders.length > 0 && (
          <table className="ao-table ao-table--cards">
            <thead>
              <tr>
                <th>{tr('الطلب', 'Order')}</th><th>{tr('العميل', 'Customer')}</th><th>{tr('طريقة التسليم', 'Method')}</th>
                <th>{tr('الخطوة التالية', 'Next step')}</th><th>{tr('المسؤول', 'Owner')}</th><th>{tr('الدفع', 'Payment')}</th>
                <th>{tr('الإجمالي', 'Total')}</th><th>{tr('Shopify', 'Shopify')}</th>
              </tr>
            </thead>
            <tbody>
              {orders.map(o => {
                const w = o.workflow;
                const sync = syncSummary(w?.sync);
                return (
                  <tr key={o.id} onClick={() => open(o)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') open(o); }}>
                    <td className="ao-td-primary">
                      <span><span className="ao-strong">{ltr(o.name)}</span><span className="ao-small ao-muted" style={{ display: 'block' }}>{formatDate(o.createdAt)}</span></span>
                      <span className="ao-show-sm"><Badge tone={nextTone(w)}>{nextStep(w)}</Badge></span>
                    </td>
                    {/* Phone: one compact block instead of a row per field */}
                    <td className="ao-td-sm-only">
                      <span>{o.shippingAddress?.name || o.email || '—'}{o.shippingAddress?.city ? <span className="ao-muted"> · {o.shippingAddress.city}</span> : null}</span>
                    </td>
                    <td className="ao-td-sm-only">
                      {w?.fulfillment_type && <Badge tone="info" plain>{typeLabel(w.fulfillment_type)}</Badge>}
                      <Badge tone={paymentTone(o.displayFinancialStatus)}>{paymentLabel(o.displayFinancialStatus)}</Badge>
                      <span className="ao-strong">{formatMoney(o.totalPriceSet?.shopMoney)}</span>
                      <span className="ao-small ao-muted">· {o.assignment?.employeeId ? (o.assignment.isAssignedToMe ? tr('أنت', 'You') : o.assignment.employeeName) : tr('غير مستلم', 'Unclaimed')}</span>
                    </td>
                    <td className="ao-td-hide-sm">{o.shippingAddress?.name || o.email || '—'}{o.shippingAddress?.city ? <span className="ao-small ao-muted"> · {o.shippingAddress.city}</span> : null}</td>
                    <td className="ao-td-hide-sm">{w?.fulfillment_type ? <Badge tone="info" plain>{typeLabel(w.fulfillment_type)}</Badge> : <span className="ao-muted">—</span>}</td>
                    <td className="ao-td-hide-sm"><Badge tone={nextTone(w)}>{nextStep(w)}</Badge></td>
                    <td className="ao-td-hide-sm">{o.assignment?.employeeId ? (o.assignment.isAssignedToMe ? tr('أنت', 'You') : o.assignment.employeeName) : <span className="ao-muted">{tr('غير مستلم', 'Unclaimed')}</span>}</td>
                    <td className="ao-td-hide-sm"><Badge tone={paymentTone(o.displayFinancialStatus)}>{paymentLabel(o.displayFinancialStatus)}</Badge></td>
                    <td className="ao-td-hide-sm ao-strong">{formatMoney(o.totalPriceSet?.shopMoney)}</td>
                    <td className="ao-td-hide-sm"><Badge tone={sync.tone}>{sync.label}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
      {orders && orders.length > 0 && (
        <div className="ao-row ao-row--between" style={{ marginTop: '12px' }}>
          <span className="ao-small ao-muted">{tr('صفحة', 'Page')} {page + 1}</span>
          <div className="ao-row">
            <Button icon="back" disabled={page === 0} onClick={() => load({ cursor: cursors[page - 1] || null, pageNo: page - 1 })}>{tr('السابق', 'Previous')}</Button>
            <Button disabled={!pageInfo.hasNextPage} onClick={() => { const next = [...cursors]; next[page + 1] = pageInfo.endCursor; setCursors(next); load({ cursor: pageInfo.endCursor, pageNo: page + 1 }); }}>
              {tr('التالي', 'Next')}<Icon name="chevron" size={18} className="ao-flip" />
            </Button>
          </div>
        </div>
      )}
    </Page>
  );
}
