import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, post, orderNumericId } from '../lib/api.js';
import { tr, ltr, formatDate, FULFILLMENT_TYPES } from '../lib/i18n.js';
import { Page, Card, Button, Badge, Alert, Input, Select, Switch, Empty, Skeleton, Confirm, useAction } from '../ui/kit.jsx';

const MODES = [
  ['sync.tags.mode', 'shopify_tags', 'وسوم الطلب في Shopify', 'Shopify order tags', 'fulfillment_* · delivery_date_* · route_* · pickup_branch_*'],
  ['sync.note.mode', 'shopify_note', 'ملاحظة الطلب في Shopify', 'Shopify order note', ''],
  ['sync.pickup.mode', 'shopify_fulfillment', 'حجز وتنفيذ طلبات الاستلام في Shopify', 'Pickup reservation and fulfillment in Shopify', ''],
];
const REQUIRED_SCOPES = ['write_orders', 'write_merchant_managed_fulfillment_orders'];

export default function SettingsPage() {
  const location = useLocation();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [slugs, setSlugs] = useState({});
  const [cats, setCats] = useState('');
  const [confirm, setConfirm] = useState(null);
  const action = useAction();

  async function load() {
    try {
      setError('');
      const r = await api('/api/settings');
      setData(r);
      setSlugs(Object.fromEntries((r.branches || []).map(b => [b.location_id, b.slug])));
      setCats((r.settings['shipday.import_categories'] || []).join(', '));
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { load(); }, []);
  const run = async (key, fn, opts) => { const r = await action.run(key, fn, opts); if (r && !r.error) await load(); return r; };

  if (!data) return <Page title={tr('الإعدادات', 'Settings')}>{error ? <Alert tone="critical">{error}</Alert> : <Card><Skeleton lines={6} /></Card>}</Page>;
  const canEdit = data.canEdit;
  const missing = REQUIRED_SCOPES.filter(s => !data.scopes.includes(s));
  const count = (ch, st) => (data.syncCounts || []).filter(c => c.channel === ch && (!st || st.includes(c.status))).reduce((n, c) => n + Number(c.total), 0);

  return (
    <Page title={tr('الإعدادات', 'Settings')} subtitle={tr('المزامنة مع Shopify، طرق التسليم، والفروع', 'Shopify sync, fulfillment methods and branches')}>
      <div className="ao-stack" style={{ gap: '16px' }}>
        {action.error && <Alert tone="critical">{action.error}</Alert>}
        {missing.length > 0
          ? <Alert tone="warning" title={tr('صلاحيات Shopify لم تُعتمد بعد', 'Shopify permissions not approved yet')}>{tr('افتح التطبيق كمالك المتجر ووافق على تحديث الصلاحيات. حتى ذلك تبقى الكتابة في Shopify متوقفة.', 'Open the app as the store owner and approve the permission update. Until then, writing to Shopify stays blocked.')} <span className="ao-mono ao-small">{missing.join(', ')}</span></Alert>
          : <Alert tone="success">{tr('صلاحيات Shopify المطلوبة معتمدة.', 'Required Shopify permissions are approved.')}</Alert>}

        <Card title={tr('مزامنة Shopify', 'Shopify synchronization')}>
          <p className="ao-muted ao-small" style={{ marginTop: 0 }}>{tr('وضع المعاينة يحسب التغييرات ويعرضها دون كتابتها. فعّل الكتابة بعد التحقق من سلوك Shipday.', 'Preview computes and shows changes without writing them. Switch to live after verifying Shipday behaviour.')}</p>
          <div className="ao-stack">
            {MODES.map(([key, ch, ar, en, hint]) => {
              const live = data.settings[key] === 'live';
              return (
                <div key={key} className="ao-row ao-row--between" style={{ paddingBlock: '10px', borderBlockStart: '1px solid var(--c-line)' }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="ao-strong">{tr(ar, en)}</div>
                    <div className="ao-small ao-muted">{hint && <span className="ao-mono">{hint} · </span>}{tr('متزامن', 'Synced')} {count(ch, ['synced'])} · {tr('معاينة', 'Preview')} {count(ch, ['preview'])} · {tr('مشاكل', 'Problems')} {count(ch, ['failed', 'blocked', 'conflict'])}</div>
                  </div>
                  <div className="ao-row">
                    <Badge tone={live ? 'success' : 'warning'}>{live ? tr('مباشر', 'Live') : tr('معاينة', 'Preview')}</Badge>
                    {canEdit && <Switch checked={live} onChange={v => setConfirm({ key, value: v ? 'live' : 'preview', label: tr(ar, en) })} />}
                  </div>
                </div>
              );
            })}
            <div className="ao-row ao-row--between" style={{ paddingBlock: '10px', borderBlockStart: '1px solid var(--c-line)' }}>
              <div style={{ minWidth: 0 }}>
                <div className="ao-strong">{tr('إشعار العميل عند الاستلام', 'Customer notice on collection')}</div>
                <div className="ao-small ao-muted">{tr('لطلبات الاستلام من Shopify فقط. اتركه متوقفاً حتى يؤكد طلب تجريبي أن Shopify يرسل رسالة "تم الاستلام" وليس رسالة الشحن.', 'Shopify local-pickup orders only. Keep off until a test order shows Shopify sends "Picked up", not the shipping email.')}</div>
              </div>
              {canEdit && <Switch checked={data.settings['pickup.notify_on_collect'] === true} onChange={v => run('notify', () => post('/api/settings', { key: 'pickup.notify_on_collect', value: v }))} />}
            </div>
            <div className="ao-row" style={{ flexWrap: 'nowrap', alignItems: 'flex-end', borderBlockStart: '1px solid var(--c-line)', paddingBlockStart: '12px' }}>
              <label className="ao-field"><span>{tr('فئات التوصيل التي يستوردها Shipday', 'Delivery categories Shipday imports')}</span><Input value={cats} disabled={!canEdit} onInput={e => setCats(e.currentTarget.value)} /><small>{tr('مثال: local — تُحدد بعد فحص Shipday.', 'Example: local — set after the Shipday check.')}</small></label>
              {canEdit && <Button busy={action.busy === 'cats'} onClick={() => run('cats', () => post('/api/settings', { key: 'shipday.import_categories', value: cats.split(',').map(s => s.trim().toLowerCase()).filter(Boolean) }))}>{tr('حفظ', 'Save')}</Button>}
            </div>
          </div>
        </Card>

        <Card title={tr('طرق التسليم عند الدفع', 'Checkout fulfillment methods')} actions={canEdit && <Button variant="plain" busy={action.busy === 'rates'} onClick={() => run('rates', () => post('/api/settings/rates/refresh', {}))}>{tr('تحديث من الطلبات', 'Refresh from orders')}</Button>} flush>
          <p className="ao-muted ao-small" style={{ margin: '8px 16px' }}>{tr('اربط كل سعر شحن يظهر في الطلبات بإحدى الطرق الثلاث. الأسعار تُقرأ من الطلبات الفعلية.', 'Map every checkout rate seen on real orders to one of the three methods.')}</p>
          {!data.rates.length && <Empty title={tr('لا توجد أسعار بعد', 'No rates yet')}>{tr('اضغط "تحديث من الطلبات".', 'Press "Refresh from orders".')}</Empty>}
          {data.rates.length > 0 && (
            <table className="ao-table ao-table--cards">
              <thead><tr><th>{tr('سعر الشحن', 'Checkout rate')}</th><th>{tr('الفئة', 'Category')}</th><th>{tr('الطلبات', 'Orders')}</th><th>{tr('الطريقة', 'Method')}</th></tr></thead>
              <tbody>
                {data.rates.map(rate => (
                  <tr key={rate.rate_key} style={{ cursor: 'default' }}>
                    <td className="ao-td-primary"><span><span className="ao-strong">{rate.rate_title}</span>{!rate.fulfillment_type && <> <Badge tone="warning">{tr('غير مربوط', 'Unmapped')}</Badge></>}</span></td>
                    <td data-label={tr('الفئة', 'Category')}>{rate.delivery_category || '—'}</td>
                    <td data-label={tr('الطلبات', 'Orders')}>{rate.order_count}</td>
                    <td data-label={tr('الطريقة', 'Method')}>
                      <Select value={['pickup', 'gdl', 'express'].includes(rate.fulfillment_type) ? rate.fulfillment_type : ''} disabled={!canEdit}
                        onChange={e => run('map', () => post('/api/settings/rates', { rateKey: rate.rate_key, fulfillmentType: e.currentTarget.value || null }))}
                        options={[{ value: '', label: tr('المبيعات تختار', 'Sales decide') }, ...FULFILLMENT_TYPES.map(t => ({ value: t.value, label: tr(t.ar, t.en) }))]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title={tr('فروع الاستلام', 'Pickup branches')} actions={canEdit && <Button variant="plain" busy={action.busy === 'loc'} onClick={() => run('loc', () => post('/api/settings/branches/refresh', {}))}>{tr('تحديث المواقع', 'Refresh locations')}</Button>} flush>
          {!data.branches.length && <Empty icon="store" title={tr('لا توجد مواقع بعد', 'No locations yet')}>{tr('اضغط "تحديث المواقع".', 'Press "Refresh locations".')}</Empty>}
          <div className="ao-list">
            {data.branches.map(b => (
              <div key={b.location_id} className="ao-row ao-row--between" style={{ padding: '12px 16px', borderBlockStart: '1px solid var(--c-line)' }}>
                <span className="ao-strong">{b.location_name}</span>
                <div className="ao-row">
                  <span className="ao-mono ao-small ao-muted">pickup_branch_</span>
                  <div style={{ width: '130px' }}><Input value={slugs[b.location_id] || ''} disabled={!canEdit} onInput={e => setSlugs({ ...slugs, [b.location_id]: e.currentTarget.value })} aria-label={tr('الاسم المختصر', 'Slug')} /></div>
                  {canEdit && slugs[b.location_id] !== b.slug && <Button onClick={() => run('slug', () => post('/api/settings/branches', { locationId: b.location_id, slug: slugs[b.location_id], pickupEnabled: Boolean(b.pickup_enabled) }))}>{tr('حفظ', 'Save')}</Button>}
                  <Switch checked={Boolean(b.pickup_enabled)} disabled={!canEdit} label={tr('استلام', 'Pickup')} onChange={v => run('pick', () => post('/api/settings/branches', { locationId: b.location_id, slug: slugs[b.location_id] || b.slug, pickupEnabled: v }))} />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card title={tr('مشاكل المزامنة', 'Sync problems')} flush>
          {!data.syncProblems.length && <Empty icon="check" title={tr('لا توجد مشاكل', 'No problems')} />}
          <div className="ao-list">
            {data.syncProblems.map(p => (
              <div key={`${p.shopify_order_id}-${p.channel}`} className="ao-row ao-row--between" style={{ padding: '12px 16px', borderBlockStart: '1px solid var(--c-line)' }}>
                <div style={{ minWidth: 0 }}>
                  <div className="ao-strong">{ltr(p.order_name || `#${orderNumericId(p.shopify_order_id)}`)} · {p.channel}</div>
                  <div className="ao-small ao-muted">{p.status} · {formatDate(p.updated_at)}{p.last_error ? ` · ${p.last_error}` : ''}</div>
                </div>
                <div className="ao-row">
                  <Button variant="plain" onClick={() => location.route(`/orders/${orderNumericId(p.shopify_order_id)}`)}>{tr('فتح', 'Open')}</Button>
                  {p.status !== 'conflict' && <Button busy={action.busy === `r${p.shopify_order_id}`} onClick={() => run(`r${p.shopify_order_id}`, () => post('/api/sync/retry', { orderId: p.shopify_order_id, channel: p.channel }))}>{tr('إعادة', 'Retry')}</Button>}
                </div>
              </div>
            ))}
          </div>
        </Card>

        {data.report && (
          <Card title={tr('تقرير التكاملات', 'Integration report')}>
            <p className="ao-small ao-muted" style={{ marginTop: 0 }}>{tr('بيانات مجمعة من آخر الطلبات بدون بيانات عملاء.', 'Aggregates from recent orders, no customer data.')} {formatDate(data.report.generatedAt)} · {data.report.ordersScanned} {tr('طلب', 'orders')}</p>
            <div style={{ display: 'grid', gap: '12px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))' }}>
              {[[tr('خدمات التنفيذ', 'Fulfillment services'), data.report.fulfillmentServices], [tr('شركات التتبع', 'Tracking companies'), data.report.trackingCompanies],
                [tr('فئات التوصيل', 'Delivery categories'), data.report.deliveryCategories], [tr('أكثر الوسوم', 'Top tags'), Object.fromEntries(data.report.topTags || [])]].map(([title, obj]) => (
                <div key={title} style={{ border: '1px solid var(--c-line)', borderRadius: '10px', padding: '12px' }}>
                  <div className="ao-strong ao-small">{title}</div>
                  {Object.entries(obj || {}).slice(0, 10).map(([k, v]) => <div key={k} className="ao-row ao-row--between ao-small"><span style={{ overflowWrap: 'anywhere' }}>{k}</span><span className="ao-muted">{v}</span></div>)}
                  {!Object.keys(obj || {}).length && <div className="ao-small ao-muted">—</div>}
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
      {confirm && (
        <Confirm title={confirm.value === 'live' ? tr('تفعيل الكتابة في Shopify', 'Switch to live') : tr('العودة للمعاينة', 'Switch to preview')}
          tone={confirm.value === 'live' ? 'critical' : 'primary'}
          confirmLabel={confirm.value === 'live' ? tr('تفعيل', 'Go live') : tr('تأكيد', 'Confirm')}
          message={confirm.value === 'live'
            ? `${confirm.label}: ${tr('سيبدأ التطبيق بالكتابة في طلبات Shopify الفعلية، بما في ذلك التغييرات المعلقة. تأكد أن فحص Shipday تم.', 'the app will start writing to real Shopify orders, including pending changes. Make sure the Shipday check is done.')}`
            : `${confirm.label}: ${tr('ستتوقف الكتابة في Shopify.', 'writing to Shopify stops.')}`}
          onConfirm={() => run('mode', () => post('/api/settings', { key: confirm.key, value: confirm.value }))}
          onClose={() => setConfirm(null)} />
      )}
    </Page>
  );
}
