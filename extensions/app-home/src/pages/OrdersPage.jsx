import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, orderNumericId, readValue } from '../lib/api.js';
import {
  tr, formatDate, formatMoney, typeLabel, nextStep, nextTone, paymentLabel, paymentTone, syncSummary,
} from '../lib/i18n.js';
import { LanguageSwitch, Notice, Loading, Row } from '../components/common.jsx';

const VIEWS = [
  { id: 'all', ar: 'كل الطلبات', en: 'All orders' },
  { id: 'mine', ar: 'طلباتي', en: 'Mine' },
  { id: 'stock', ar: 'فحص المخزون', en: 'Stock check' },
  { id: 'contact', ar: 'للتواصل', en: 'To contact' },
  { id: 'callbacks', ar: 'معاودة الاتصال', en: 'Callbacks' },
  { id: 'fulfillment', ar: 'اختيار التسليم', en: 'Choose fulfillment' },
  { id: 'pickup', ar: 'استلام من الفرع', en: 'Pickup' },
  { id: 'bosta', ar: 'بوسطة', en: 'Bosta' },
  { id: 'gdl', ar: 'GDL', en: 'GDL' },
  { id: 'express', ar: 'سريع', en: 'Express' },
  { id: 'vip', ar: 'VIP', en: 'VIP' },
  { id: 'shipday', ar: 'إجراء Shipday', en: 'Shipday actions' },
  { id: 'completed', ar: 'مكتمل', en: 'Completed' },
  { id: 'cancelled', ar: 'ملغي', en: 'Cancelled' },
];

export default function OrdersPage() {
  const location = useLocation();
  const initialView = (() => {
    try { return new URLSearchParams(location.url.split('?')[1] || '').get('view') || 'all'; } catch { return 'all'; }
  })();

  const [view, setView] = useState(VIEWS.some(v => v.id === initialView) ? initialView : 'all');
  const [orders, setOrders] = useState([]);
  const [pageInfo, setPageInfo] = useState({ hasNextPage: false, endCursor: null });
  const [cursors, setCursors] = useState([null]);
  const [pageIndex, setPageIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [filters, setFilters] = useState({ search: '', payment: 'all', fulfillment: 'all', source: 'all' });

  async function load({ cursor = null, page = 0, nextView = view, nextFilters = filters } = {}) {
    try {
      setLoading(true);
      setError('');
      const query = { first: 25, after: cursor || undefined };
      if (nextView !== 'all') query.view = nextView;
      else {
        if (nextFilters.search.trim()) query.search = nextFilters.search.trim();
        if (nextFilters.payment !== 'all') query.payment = nextFilters.payment;
        if (nextFilters.fulfillment !== 'all') query.fulfillment = nextFilters.fulfillment;
        if (nextFilters.source !== 'all') query.source = nextFilters.source;
      }
      const result = await api('/api/orders', { query });
      setOrders(result.orders || []);
      setPageInfo(result.pageInfo || { hasNextPage: false, endCursor: null });
      setPageIndex(page);
    } catch (err) {
      setError(err.message || tr('تعذر تحميل الطلبات', 'Unable to load orders'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  function changeView(next) {
    setView(next);
    setCursors([null]);
    load({ cursor: null, page: 0, nextView: next });
  }

  function applyFilters(next) {
    setFilters(next);
    setCursors([null]);
    load({ cursor: null, page: 0, nextFilters: next });
  }

  function nextPage() {
    if (!pageInfo.hasNextPage) return;
    const page = pageIndex + 1;
    const updated = [...cursors];
    updated[page] = pageInfo.endCursor;
    setCursors(updated);
    load({ cursor: pageInfo.endCursor, page });
  }

  function previousPage() {
    if (pageIndex <= 0) return;
    load({ cursor: cursors[pageIndex - 1] || null, page: pageIndex - 1 });
  }

  const open = order => location.route(`/orders/${orderNumericId(order.id)}`);

  return (
    <s-page heading={tr('الطلبات', 'Orders')}>
      <LanguageSwitch slot="secondary-actions" />
      <s-button slot="primary-action" variant="primary" onClick={() => load({ cursor: cursors[pageIndex], page: pageIndex })} disabled={loading}>
        {tr('تحديث', 'Refresh')}
      </s-button>

      <s-section>
        <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '4px' }}>
          {VIEWS.map(v => (
            <s-button key={v.id} variant={view === v.id ? 'primary' : 'tertiary'} onClick={() => changeView(v.id)}>
              {tr(v.ar, v.en)}
            </s-button>
          ))}
        </div>

        {view === 'all' && (
          <s-stack gap="base">
            <s-search-field
              label={tr('بحث', 'Search')}
              placeholder={tr('رقم الطلب أو البريد أو الهاتف', 'Order number, email or phone')}
              value={searchInput}
              onInput={e => setSearchInput(readValue(e))}
              onKeyDown={e => { if (e.key === 'Enter') applyFilters({ ...filters, search: searchInput }); }}
            />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '8px' }}>
              <s-select label={tr('الدفع', 'Payment')} value={filters.payment} onChange={e => applyFilters({ ...filters, payment: readValue(e) || 'all' })}>
                <s-option value="all">{tr('كل حالات الدفع', 'All payment statuses')}</s-option>
                <s-option value="paid">{tr('مدفوع', 'Paid')}</s-option>
                <s-option value="pending">{tr('بانتظار الدفع', 'Pending')}</s-option>
                <s-option value="authorized">{tr('مصرح', 'Authorized')}</s-option>
                <s-option value="partially_paid">{tr('مدفوع جزئياً', 'Partially paid')}</s-option>
                <s-option value="partially_refunded">{tr('مسترد جزئياً', 'Partially refunded')}</s-option>
                <s-option value="refunded">{tr('مسترد', 'Refunded')}</s-option>
                <s-option value="voided">{tr('ملغي', 'Voided')}</s-option>
                <s-option value="expired">{tr('منتهي', 'Expired')}</s-option>
              </s-select>
              <s-select label={tr('حالة التنفيذ في Shopify', 'Shopify fulfillment')} value={filters.fulfillment} onChange={e => applyFilters({ ...filters, fulfillment: readValue(e) || 'all' })}>
                <s-option value="all">{tr('الكل', 'All')}</s-option>
                <s-option value="unshipped">{tr('غير منفذ', 'Unfulfilled')}</s-option>
                <s-option value="partial">{tr('منفذ جزئياً', 'Partially fulfilled')}</s-option>
                <s-option value="fulfilled">{tr('تم التنفيذ', 'Fulfilled')}</s-option>
                <s-option value="on_hold">{tr('معلق', 'On hold')}</s-option>
              </s-select>
              <s-select label={tr('المصدر', 'Source')} value={filters.source} onChange={e => applyFilters({ ...filters, source: readValue(e) || 'all' })}>
                <s-option value="all">{tr('كل المصادر', 'All sources')}</s-option>
                <s-option value="web">{tr('المتجر الإلكتروني', 'Online')}</s-option>
                <s-option value="pos">POS</s-option>
                <s-option value="shopify_draft_order">{tr('يدوي', 'Draft / Manual')}</s-option>
              </s-select>
            </div>
            <Row justify="flex-start">
              <s-button variant="primary" onClick={() => applyFilters({ ...filters, search: searchInput })} disabled={loading}>{tr('بحث', 'Search')}</s-button>
              <s-button variant="secondary" onClick={() => { setSearchInput(''); applyFilters({ search: '', payment: 'all', fulfillment: 'all', source: 'all' }); }} disabled={loading}>
                {tr('مسح الفلاتر', 'Clear filters')}
              </s-button>
            </Row>
          </s-stack>
        )}
      </s-section>

      <s-section>
        {loading && <Loading />}
        <Notice error={error} />
        {!loading && !error && orders.length === 0 && (
          <s-banner tone="info">{tr('لا توجد طلبات في هذا العرض.', 'No orders in this view.')}</s-banner>
        )}
        {!loading && orders.length > 0 && (
          <>
            <s-table>
              <s-table-header-row>
                <s-table-header listSlot="primary">{tr('الطلب', 'Order')}</s-table-header>
                <s-table-header>{tr('العميل', 'Customer')}</s-table-header>
                <s-table-header>{tr('طريقة التسليم', 'Fulfillment')}</s-table-header>
                <s-table-header>{tr('الخطوة التالية', 'Next step')}</s-table-header>
                <s-table-header>{tr('المسؤول', 'Owner')}</s-table-header>
                <s-table-header>{tr('الدفع', 'Payment')}</s-table-header>
                <s-table-header>{tr('الإجمالي', 'Total')}</s-table-header>
                <s-table-header>{tr('Shopify', 'Shopify sync')}</s-table-header>
                <s-table-header>{''}</s-table-header>
              </s-table-header-row>
              <s-table-body>
                {orders.map(order => {
                  const w = order.workflow;
                  const sync = syncSummary(w?.sync);
                  return (
                    <s-table-row key={order.id}>
                      <s-table-cell>
                        <s-text emphasis="bold">{order.name}</s-text>
                        <div><s-text color="subdued">{formatDate(order.createdAt)}</s-text></div>
                      </s-table-cell>
                      <s-table-cell>
                        {order.shippingAddress?.name || order.email || order.phone || tr('عميل زائر', 'Guest')}
                        {order.shippingAddress?.city && <div><s-text color="subdued">{order.shippingAddress.city}</s-text></div>}
                      </s-table-cell>
                      <s-table-cell>{w?.fulfillment_type ? <s-badge tone="info">{typeLabel(w.fulfillment_type)}</s-badge> : <s-text color="subdued">—</s-text>}</s-table-cell>
                      <s-table-cell><s-badge tone={nextTone(w)}>{nextStep(w)}</s-badge></s-table-cell>
                      <s-table-cell>
                        {order.assignment?.employeeId
                          ? (order.assignment.isAssignedToMe ? tr('أنت', 'You') : order.assignment.employeeName)
                          : <s-text color="subdued">{tr('غير مستلم', 'Unclaimed')}</s-text>}
                      </s-table-cell>
                      <s-table-cell><s-badge tone={paymentTone(order.displayFinancialStatus)}>{paymentLabel(order.displayFinancialStatus)}</s-badge></s-table-cell>
                      <s-table-cell>{formatMoney(order.totalPriceSet?.shopMoney)}</s-table-cell>
                      <s-table-cell><s-badge tone={sync.tone}>{sync.label}</s-badge></s-table-cell>
                      <s-table-cell><s-button variant="secondary" onClick={() => open(order)}>{tr('فتح', 'Open')}</s-button></s-table-cell>
                    </s-table-row>
                  );
                })}
              </s-table-body>
            </s-table>
            <div style={{ marginTop: '12px' }}>
              <Row>
                <s-text color="subdued">{tr('صفحة', 'Page')} {pageIndex + 1} · {orders.length} {tr('طلب', 'orders')}</s-text>
                <Row justify="flex-end">
                  <s-button variant="secondary" onClick={previousPage} disabled={loading || pageIndex === 0}>{tr('السابق', 'Previous')}</s-button>
                  <s-button variant="primary" onClick={nextPage} disabled={loading || !pageInfo.hasNextPage}>{tr('التالي', 'Next')}</s-button>
                </Row>
              </Row>
            </div>
          </>
        )}
      </s-section>
    </s-page>
  );
}
