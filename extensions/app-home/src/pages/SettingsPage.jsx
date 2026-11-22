import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, post, orderNumericId, readValue, readChecked } from '../lib/api.js';
import { tr, formatDate, FULFILLMENT_TYPES } from '../lib/i18n.js';
import { LanguageSwitch, Notice, Loading, Row } from '../components/common.jsx';

const MODES = [
  { key: 'sync.tags.mode', ar: 'وسوم الطلب في Shopify', en: 'Shopify order tags' },
  { key: 'sync.note.mode', ar: 'ملاحظة الطلب في Shopify', en: 'Shopify order note' },
  { key: 'sync.pickup.mode', ar: 'تنفيذ طلبات الاستلام في Shopify', en: 'Pickup fulfillment in Shopify' },
];

const REQUIRED_SCOPES = ['write_orders', 'read_merchant_managed_fulfillment_orders', 'write_merchant_managed_fulfillment_orders'];

export default function SettingsPage() {
  const location = useLocation();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [slugs, setSlugs] = useState({});
  const [categories, setCategories] = useState('');

  async function load() {
    try {
      setError('');
      const result = await api('/api/settings');
      setData(result);
      setSlugs(Object.fromEntries((result.branches || []).map(b => [b.location_id, b.slug])));
      setCategories((result.settings['shipday.import_categories'] || []).join(', '));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  async function run(fn) {
    try {
      setBusy(true); setError(''); setMessage('');
      const r = await fn();
      setMessage(r?.message || tr('تم الحفظ', 'Saved'));
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <s-page heading={tr('الإعدادات', 'Settings')}><Loading /></s-page>;
  if (!data) return <s-page heading={tr('الإعدادات', 'Settings')}><Notice error={error} /></s-page>;

  const canEdit = data.canEdit;
  const missingScopes = REQUIRED_SCOPES.filter(s => !data.scopes.includes(s) && !(s.startsWith('read_') && data.scopes.includes(s.replace('read_', 'write_'))));
  const counts = data.syncCounts || [];
  const count = (channel, status) => counts.filter(c => c.channel === channel && (!status || c.status === status)).reduce((n, c) => n + Number(c.total), 0);

  return (
    <s-page heading={tr('الإعدادات', 'Settings')}>
      <LanguageSwitch slot="secondary-actions" />
      <Notice error={error} message={message} />

      <s-section heading={tr('صلاحيات Shopify', 'Shopify permissions')}>
        {missingScopes.length ? (
          <s-banner tone="warning">
            {tr('صلاحيات لم تُمنح بعد للتطبيق:', 'Permissions not granted to the app yet:')} {missingScopes.join(', ')}.
            {' '}{tr('بدونها تبقى الكتابة في Shopify متوقفة (تظهر كـ "بانتظار صلاحية").', 'Without them, writing to Shopify stays blocked ("waiting for permission").')}
          </s-banner>
        ) : (
          <s-banner tone="success">{tr('كل الصلاحيات المطلوبة ممنوحة.', 'All required permissions are granted.')}</s-banner>
        )}
      </s-section>

      <s-section heading={tr('مزامنة Shopify', 'Shopify synchronization')}>
        <s-text color="subdued">
          {tr('وضع المعاينة يحسب ما سيُكتب ويعرضه دون الكتابة في Shopify. فعّل الوضع المباشر فقط بعد التحقق من سلوك Shipday.', 'Preview mode computes and shows what would be written without writing to Shopify. Switch to live only after the Shipday behaviour is verified.')}
        </s-text>
        <div style={{ display: 'grid', gap: '10px', marginTop: '10px' }}>
          {MODES.map(m => {
            const value = data.settings[m.key];
            const channel = { 'sync.tags.mode': 'shopify_tags', 'sync.note.mode': 'shopify_note', 'sync.pickup.mode': 'shopify_fulfillment' }[m.key];
            return (
              <div key={m.key} style={{ border: '1px solid #e1e3e5', borderRadius: '10px', padding: '10px 12px' }}>
                <Row>
                  <s-stack gap="small-200">
                    <s-text emphasis="bold">{tr(m.ar, m.en)}</s-text>
                    <s-text color="subdued">
                      {tr('متزامن', 'Synced')}: {count(channel, 'synced')} · {tr('معاينة', 'Preview')}: {count(channel, 'preview')} · {tr('مشاكل', 'Problems')}: {count(channel, 'failed') + count(channel, 'blocked') + count(channel, 'conflict')}
                    </s-text>
                  </s-stack>
                  <Row justify="flex-end">
                    <s-badge tone={value === 'live' ? 'success' : 'warning'}>{value === 'live' ? tr('مباشر', 'Live') : tr('معاينة', 'Preview')}</s-badge>
                    {canEdit && (
                      <s-button variant="secondary" disabled={busy} onClick={() => run(() => post('/api/settings', { key: m.key, value: value === 'live' ? 'preview' : 'live' }))}>
                        {value === 'live' ? tr('إيقاف (معاينة)', 'Switch to preview') : tr('تفعيل الكتابة في Shopify', 'Switch to live')}
                      </s-button>
                    )}
                  </Row>
                </Row>
              </div>
            );
          })}
        </div>
        <div style={{ marginTop: '12px' }}>
          <s-text-field
            label={tr('فئات التوصيل التي يستوردها Shipday (للتنبيه بإجراءات Shipday)', 'Delivery categories Shipday imports (for Shipday action reminders)')}
            value={categories} disabled={!canEdit} onInput={e => setCategories(readValue(e))}
            details={tr('مثال: local, shipping — يُحدد بعد فحص إعدادات Shipday.', 'Example: local, shipping — set after checking the Shipday settings.')} />
          {canEdit && (
            <div style={{ marginTop: '6px' }}>
              <s-button variant="secondary" disabled={busy} onClick={() => run(() => post('/api/settings', { key: 'shipday.import_categories', value: categories.split(',').map(s => s.trim().toLowerCase()).filter(Boolean) }))}>
                {tr('حفظ', 'Save')}
              </s-button>
            </div>
          )}
        </div>
      </s-section>

      <s-section heading={tr('مشاكل المزامنة', 'Sync problems')}>
        {!data.syncProblems.length && <s-text color="subdued">{tr('لا توجد مشاكل.', 'No problems.')}</s-text>}
        <div style={{ display: 'grid', gap: '6px' }}>
          {data.syncProblems.map(p => (
            <div key={`${p.shopify_order_id}-${p.channel}`} style={{ border: '1px solid #e1e3e5', borderRadius: '10px', padding: '8px 12px' }}>
              <Row>
                <s-stack gap="small-200">
                  <s-text emphasis="bold">{p.order_name || `#${orderNumericId(p.shopify_order_id)}`} · {p.channel}</s-text>
                  <s-text color="subdued">{p.status} · {tr('محاولات', 'attempts')} {p.attempts} · {formatDate(p.updated_at)}</s-text>
                  {p.last_error && <s-text color="subdued">{p.last_error}</s-text>}
                </s-stack>
                <Row justify="flex-end">
                  <s-button variant="tertiary" onClick={() => location.route(`/orders/${orderNumericId(p.shopify_order_id)}`)}>{tr('فتح', 'Open')}</s-button>
                  {p.status !== 'conflict' && <s-button variant="secondary" disabled={busy} onClick={() => run(() => post('/api/sync/retry', { orderId: p.shopify_order_id, channel: p.channel }))}>{tr('إعادة المحاولة', 'Retry')}</s-button>}
                </Row>
              </Row>
            </div>
          ))}
        </div>
      </s-section>

      <s-section heading={tr('ربط أسعار الشحن بطرق التسليم', 'Shipping rate → fulfillment type')}>
        <Row>
          <s-text color="subdued">{tr('تُقرأ أسعار الشحن من الطلبات الفعلية. لا يتم افتراض أي أسماء.', 'Rates are read from real orders. No names are assumed.')}</s-text>
          {canEdit && <s-button variant="secondary" disabled={busy} onClick={() => run(() => post('/api/settings/rates/refresh', {}))}>{tr('تحديث من آخر الطلبات', 'Refresh from recent orders')}</s-button>}
        </Row>
        {!data.rates.length && <s-text color="subdued">{tr('لا توجد أسعار بعد. اضغط تحديث.', 'No rates yet. Press refresh.')}</s-text>}
        {data.rates.length > 0 && (
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">{tr('سعر الشحن', 'Checkout rate')}</s-table-header>
              <s-table-header>{tr('الفئة', 'Category')}</s-table-header>
              <s-table-header>{tr('عدد الطلبات', 'Orders')}</s-table-header>
              <s-table-header>{tr('طريقة التسليم', 'Fulfillment type')}</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {data.rates.map(rate => (
                <s-table-row key={rate.rate_key}>
                  <s-table-cell>
                    <s-text emphasis="bold">{rate.rate_title}</s-text>
                    {!rate.fulfillment_type && <> <s-badge tone="warning">{tr('غير مربوط', 'Unmapped')}</s-badge></>}
                    <div><s-text color="subdued">{[rate.rate_code, rate.rate_source].filter(Boolean).join(' · ')}</s-text></div>
                  </s-table-cell>
                  <s-table-cell>{rate.delivery_category || '—'}</s-table-cell>
                  <s-table-cell>{rate.order_count}</s-table-cell>
                  <s-table-cell>
                    <s-select label={tr('طريقة التسليم', 'Fulfillment type')} labelAccessibilityVisibility="exclusive" value={rate.fulfillment_type || ''} disabled={!canEdit || busy}
                      onChange={e => run(() => post('/api/settings/rates', { rateKey: rate.rate_key, fulfillmentType: readValue(e) || null }))}>
                      <s-option value="">{tr('المبيعات تختار', 'Sales decides')}</s-option>
                      {FULFILLMENT_TYPES.map(t => <s-option key={t.value} value={t.value}>{tr(t.ar, t.en)}</s-option>)}
                    </s-select>
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
      </s-section>

      <s-section heading={tr('الفروع (مواقع Shopify)', 'Branches (Shopify locations)')}>
        <Row>
          <s-text color="subdued">{tr('حدّد الفروع التي تقبل الاستلام والاسم المختصر المستخدم في وسم pickup_branch_.', 'Choose which locations accept pickup and the slug used in the pickup_branch_ tag.')}</s-text>
          {canEdit && <s-button variant="secondary" disabled={busy} onClick={() => run(() => post('/api/settings/branches/refresh', {}))}>{tr('تحديث المواقع', 'Refresh locations')}</s-button>}
        </Row>
        <div style={{ display: 'grid', gap: '8px', marginTop: '8px' }}>
          {data.branches.map(b => (
            <div key={b.location_id} style={{ border: '1px solid #e1e3e5', borderRadius: '10px', padding: '10px 12px' }}>
              <Row>
                <s-text emphasis="bold">{b.location_name}</s-text>
                <Row justify="flex-end">
                  <div style={{ width: '160px' }}>
                    <s-text-field label={tr('الاسم المختصر', 'Slug')} labelAccessibilityVisibility="exclusive" prefix="pickup_branch_" value={slugs[b.location_id] || ''} disabled={!canEdit}
                      onInput={e => setSlugs({ ...slugs, [b.location_id]: readValue(e) })} />
                  </div>
                  <s-checkbox label={tr('فرع استلام', 'Pickup branch')} checked={Boolean(b.pickup_enabled)} disabled={!canEdit || busy}
                    onChange={e => run(() => post('/api/settings/branches', { locationId: b.location_id, slug: slugs[b.location_id] || b.slug, pickupEnabled: readChecked(e) }))} />
                  {canEdit && <s-button variant="tertiary" disabled={busy} onClick={() => run(() => post('/api/settings/branches', { locationId: b.location_id, slug: slugs[b.location_id], pickupEnabled: Boolean(b.pickup_enabled) }))}>{tr('حفظ', 'Save')}</s-button>}
                </Row>
              </Row>
            </div>
          ))}
        </div>
      </s-section>

      {data.report && (
        <s-section heading={tr('تقرير التكاملات (آخر الطلبات)', 'Integration report (recent orders)')}>
          <s-text color="subdued">{tr('بيانات مجمعة فقط، بدون بيانات عملاء.', 'Aggregate data only, no customer details.')} {formatDate(data.report.generatedAt)} · {data.report.ordersScanned} {tr('طلب', 'orders')}</s-text>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '10px', marginTop: '8px' }}>
            <ReportBlock title={tr('خدمات التنفيذ', 'Fulfillment services')} data={data.report.fulfillmentServices} />
            <ReportBlock title={tr('شركات التتبع', 'Tracking companies')} data={data.report.trackingCompanies} />
            <ReportBlock title={tr('فئات التوصيل', 'Delivery categories')} data={data.report.deliveryCategories} />
            <ReportBlock title={tr('مصادر الطلبات', 'Order sources')} data={data.report.sources} />
            <ReportBlock title={tr('أكثر الوسوم', 'Top tags')} data={Object.fromEntries(data.report.topTags || [])} />
          </div>
        </s-section>
      )}
    </s-page>
  );
}

function ReportBlock({ title, data }) {
  const entries = Object.entries(data || {});
  return (
    <div style={{ border: '1px solid #e1e3e5', borderRadius: '10px', padding: '10px 12px' }}>
      <s-text emphasis="bold">{title}</s-text>
      {!entries.length && <div><s-text color="subdued">—</s-text></div>}
      {entries.map(([k, v]) => <div key={k}><s-text>{k}: {v}</s-text></div>)}
    </div>
  );
}
