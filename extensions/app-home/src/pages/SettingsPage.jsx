import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, post, orderNumericId } from '../lib/api.js';
import { tr, ltr, formatDate, FULFILLMENT_TYPES } from '../lib/i18n.js';
import { HolidaysCard, SettingsChangeLog } from './SettingsHolidays.jsx';
import { Page, Card, Button, Badge, Alert, TextField, Select, Switch, Checkbox, Empty, Skeleton, Confirm, useAction, Stack, Row, Spread, End, Columns, Panel, Muted, Strong, P } from '../ui/kit.jsx';

const MODES = [
  ['sync.tags.mode', 'shopify_tags', 'وسوم الطلب في Shopify', 'Shopify order tags', 'fulfillment_* · delivery_date_* · route_* · pickup_branch_*'],
  ['sync.note.mode', 'shopify_note', 'ملاحظة الطلب في Shopify', 'Shopify order note', ''],
  ['sync.pickup.mode', 'shopify_fulfillment', 'حجز وتنفيذ طلبات الاستلام في Shopify', 'Pickup reservation and fulfillment in Shopify', ''],
  ['sync.delivery.mode', null, 'تنفيذ طلب Shopify عند "تم التسليم" (GDL والسريع)', 'Fulfill the Shopify order on "Delivered" (GDL and Express)', ''],
];
const STATUS = {
  active: ['success', 'نشط في Shopify', 'Active in Shopify'],
  inactive: ['warning', 'غير نشط في Shopify', 'Inactive in Shopify'],
  missing: ['critical', 'لم يعد موجوداً في Shopify', 'No longer in Shopify'],
};
const REQUIRED_SCOPES = ['write_orders', 'write_merchant_managed_fulfillment_orders'];
const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: `${String(h).padStart(2, '0')}:00`, label: `${String(h).padStart(2, '0')}:00` }));
const DAYS = [[6, 'السبت', 'Sat'], [0, 'الأحد', 'Sun'], [1, 'الاثنين', 'Mon'], [2, 'الثلاثاء', 'Tue'], [3, 'الأربعاء', 'Wed'], [4, 'الخميس', 'Thu'], [5, 'الجمعة', 'Fri']];

export default function SettingsPage() {
  const location = useLocation();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [slugs, setSlugs] = useState({});
  const [cats, setCats] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [nonce, setNonce] = useState(0); // remounts switches after a cancelled confirmation
  const [ops, setOps] = useState(null);
  const [logKey, setLogKey] = useState(0); // refreshes the change log after a save
  const action = useAction();

  async function load() {
    try {
      setError('');
      const r = await api('/api/settings');
      setData(r);
      setSlugs(Object.fromEntries((r.branches || []).map(b => [b.location_id, b.slug])));
      setCats((r.settings['shipday.import_categories'] || []).join(', '));
      setOps({ tags: r.settings['ops.value_tags'] || { vip: 'VIP', b2b: 'B2B' }, hours: r.settings['ops.hours'] || { start: '10:00', end: '22:00', closed_days: [5] } });
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { load(); }, []);
  const run = async (key, fn, opts) => { const r = await action.run(key, fn, opts); if (r && !r.error) { await load(); setLogKey(k => k + 1); } return r; };

  if (!data) return <Page title={tr('الإعدادات', 'Settings')}>{error ? <Alert tone="critical">{error}</Alert> : <Card><Skeleton /></Card>}</Page>;
  const canEdit = data.canEdit;
  const missing = REQUIRED_SCOPES.filter(s => !data.scopes.includes(s));
  const count = (ch, st) => (data.syncCounts || []).filter(c => c.channel === ch && (!st || st.includes(c.status))).reduce((n, c) => n + Number(c.total), 0);

  return (
    <Page title={tr('الإعدادات', 'Settings')} subtitle={tr('المزامنة مع Shopify، طرق التسليم، والفروع', 'Shopify sync, fulfillment methods and branches')}>
      {action.error && <Alert tone="critical">{action.error}</Alert>}
      {missing.length > 0
        ? <Alert tone="warning" title={tr('صلاحيات Shopify لم تُعتمد بعد', 'Shopify permissions not approved yet')}>{tr('افتح التطبيق كمالك المتجر ووافق على تحديث الصلاحيات. حتى ذلك تبقى الكتابة في Shopify متوقفة.', 'Open the app as the store owner and approve the permission update. Until then, writing to Shopify stays blocked.')} {missing.join(', ')}</Alert>
        : <Alert tone="success">{tr('صلاحيات Shopify المطلوبة معتمدة.', 'Required Shopify permissions are approved.')}</Alert>}

      <Card title={tr('مزامنة Shopify', 'Shopify synchronization')}>
        <Stack>
          <P subdued>{tr('وضع المعاينة يحسب التغييرات ويعرضها دون كتابتها. فعّل الكتابة بعد التحقق من سلوك Shipday.', 'Preview computes and shows changes without writing them. Switch to live after verifying Shipday behaviour.')}</P>
          {MODES.map(([key, ch, ar, en, hint]) => {
            const live = data.settings[key] === 'live';
            return (
              <Stack key={`${key}-${nonce}`} gap="small-200">
                <s-divider />
                <Spread>
                  <Strong>{tr(ar, en)}</Strong>
                  <Badge tone={live ? 'success' : 'warning'}>{live ? tr('مباشر', 'Live') : tr('معاينة', 'Preview')}</Badge>
                </Spread>
                {ch
                  ? <Muted>{hint ? `${hint} · ` : ''}{tr('متزامن', 'Synced')} {count(ch, ['synced'])} · {tr('معاينة', 'Preview')} {count(ch, ['preview'])} · {tr('مشاكل', 'Problems')} {count(ch, ['failed', 'blocked', 'conflict'])}</Muted>
                  : <Muted>{live
                    ? tr('مباشر: لا يظهر "تم التسليم" إلا بعد أن يؤكد Shopify التنفيذ. لا رسائل للعميل من التطبيق.', 'Live: Delivered shows only after Shopify confirms the fulfillment. The app sends no customer message.')
                    : tr('معاينة: يُسجل التسليم في التطبيق فقط ولا يُنفذ الطلب في Shopify. التسليمات المسجلة في المعاينة لا تُنفذ تلقائياً عند التفعيل.', 'Preview: Delivered is recorded in the app only; Shopify is not fulfilled. Deliveries recorded in preview are not fulfilled later when you switch to live.')}</Muted>}
                {canEdit && <Switch label={tr('الكتابة في Shopify', 'Write to Shopify')} checked={live} onChange={v => setConfirm({ key, value: v ? 'live' : 'preview', label: tr(ar, en) })} />}
              </Stack>
            );
          })}
          <s-divider />
          <Switch key={`notify-${nonce}`} disabled={!canEdit} checked={data.settings['pickup.notify_on_collect'] === true}
            label={tr('إشعار العميل عند الاستلام', 'Customer notice on collection')}
            hint={tr('لطلبات الاستلام من Shopify فقط. اتركه متوقفاً حتى يؤكد طلب تجريبي أن Shopify يرسل رسالة "تم الاستلام" وليس رسالة الشحن.', 'Shopify local-pickup orders only. Keep off until a test order shows Shopify sends "Picked up", not the shipping email.')}
            onChange={v => run('notify', () => post('/api/settings', { key: 'pickup.notify_on_collect', value: v }))} />
          <s-divider />
          <TextField label={tr('فئات التوصيل التي يستوردها Shipday', 'Delivery categories Shipday imports')} value={cats} disabled={!canEdit} onValue={setCats}
            hint={tr('مثال: local — تُحدد بعد فحص Shipday.', 'Example: local — set after the Shipday check.')} />
          {canEdit && <End><Button busy={action.busy === 'cats'} onClick={() => run('cats', () => post('/api/settings', { key: 'shipday.import_categories', value: cats.split(',').map(s => s.trim().toLowerCase()).filter(Boolean) }))}>{tr('حفظ', 'Save')}</Button></End>}
        </Stack>
      </Card>

      {ops && (
        <Card title={tr('التشغيل: أوقات العمل وفئات العملاء', 'Operations: working hours and customer segments')}>
          <Stack>
            <P subdued>{tr('أوقات العمل تحدد مواعيد الـSLA (بتوقيت القاهرة). الطلبات بعد المواعيد يبدأ وقتها مع بداية يوم العمل التالي.', 'Working hours drive SLA deadlines (Cairo time). Orders placed after hours start their clock at the next opening.')}</P>
            <Columns cols={2} min={480} gap="small-300">
              <Select label={tr('بداية العمل', 'Opens')} value={ops.hours.start} disabled={!canEdit} onValue={v => setOps({ ...ops, hours: { ...ops.hours, start: v } })} options={HOURS} />
              <Select label={tr('نهاية العمل', 'Closes')} value={ops.hours.end} disabled={!canEdit} onValue={v => setOps({ ...ops, hours: { ...ops.hours, end: v } })} options={HOURS} />
            </Columns>
            <Row>
              {DAYS.map(([d, ar, en]) => (
                <Checkbox key={d} label={`${tr(ar, en)} ${tr('مغلق', 'closed')}`} disabled={!canEdit} checked={ops.hours.closed_days.includes(d)}
                  onChange={v => setOps({ ...ops, hours: { ...ops.hours, closed_days: v ? [...ops.hours.closed_days, d] : ops.hours.closed_days.filter(x => x !== d) } })} />
              ))}
            </Row>
            {canEdit && <End><Button busy={action.busy === 'hours'} onClick={() => run('hours', () => post('/api/settings', { key: 'ops.hours', value: ops.hours }))}>{tr('حفظ أوقات العمل', 'Save working hours')}</Button></End>}
            <s-divider />
            <P subdued>{tr('قيمة الطلب: أقل من 25 ألف، 25–50 ألف، أكثر من 50 ألف جنيه. وسوم العميل في Shopify تحدد VIP و B2B.', 'Order value: under 25k, 25k–50k, above 50k EGP. Shopify customer tags mark VIP and B2B.')}</P>
            <Columns cols={2} min={480} gap="small-300">
              <TextField label={tr('وسم VIP في Shopify', 'Shopify tag for VIP')} value={ops.tags.vip} disabled={!canEdit} onValue={v => setOps({ ...ops, tags: { ...ops.tags, vip: v } })} />
              <TextField label={tr('وسم B2B في Shopify', 'Shopify tag for B2B')} value={ops.tags.b2b} disabled={!canEdit} onValue={v => setOps({ ...ops, tags: { ...ops.tags, b2b: v } })} />
            </Columns>
            {canEdit && <End><Button busy={action.busy === 'tags'} onClick={() => run('tags', () => post('/api/settings', { key: 'ops.value_tags', value: { vip: ops.tags.vip.trim(), b2b: ops.tags.b2b.trim() } }))}>{tr('حفظ الوسوم', 'Save tags')}</Button></End>}
          </Stack>
        </Card>
      )}

      <HolidaysCard onSaved={() => setLogKey(k => k + 1)} />

      <Card title={tr('طرق التسليم عند الدفع', 'Checkout fulfillment methods')} actions={canEdit && <Button variant="plain" icon="refresh" busy={action.busy === 'rates'} onClick={() => run('rates', () => post('/api/settings/rates/refresh', {}))}>{tr('تحديث من الطلبات', 'Refresh from orders')}</Button>}>
        <Stack>
          <P subdued>{tr('اربط كل سعر شحن يظهر في الطلبات بإحدى الطرق الثلاث. الأسعار تُقرأ من الطلبات الفعلية.', 'Map every checkout rate seen on real orders to one of the three methods.')}</P>
          {!data.rates.length && <Empty title={tr('لا توجد أسعار بعد', 'No rates yet')}>{tr('اضغط "تحديث من الطلبات".', 'Press "Refresh from orders".')}</Empty>}
          {data.rates.map(rate => (
            <Panel key={rate.rate_key}>
              <Stack gap="small-300">
                <Spread>
                  <Strong>{rate.rate_title}</Strong>
                  {!['pickup', 'gdl', 'express'].includes(rate.fulfillment_type) && <Badge tone="warning">{tr('غير مربوط', 'Unmapped')}</Badge>}
                </Spread>
                <Muted>{tr('الفئة', 'Category')}: {rate.delivery_category || '—'} · {tr('الطلبات', 'Orders')}: {rate.order_count}</Muted>
                <Select label={tr('الطريقة', 'Method')} disabled={!canEdit} value={['pickup', 'gdl', 'express'].includes(rate.fulfillment_type) ? rate.fulfillment_type : ''}
                  onValue={v => run('map', () => post('/api/settings/rates', { rateKey: rate.rate_key, fulfillmentType: v || null }))}
                  options={[{ value: '', label: tr('المبيعات تختار', 'Sales decide') }, ...FULFILLMENT_TYPES.map(t => ({ value: t.value, label: tr(t.ar, t.en) }))]} />
              </Stack>
            </Panel>
          ))}
        </Stack>
      </Card>

      <Card title={tr('فروع Shopify', 'Shopify branches')} actions={canEdit && <Button variant="primary" icon="refresh" busy={action.busy === 'loc'} onClick={() => run('loc', () => post('/api/settings/branches/refresh', {}))}>{tr('مزامنة فروع Shopify', 'Sync Shopify Locations')}</Button>}>
        <Stack>
          <P subdued>{tr('تُقرأ المواقع من Shopify وتُعرّف برقمها في Shopify، لا باسمها. المواقع الجديدة تُضاف متوقفة، واختياراتك تبقى كما هي عند كل مزامنة. التطبيق لا يغيّر شيئاً في Shopify.', 'Locations are read from Shopify and identified by their Shopify ID, not their name. New locations arrive disabled, and your choices are kept on every sync. The app never changes anything in Shopify.')}</P>
          {!data.branches.length && <Empty icon="store" title={tr('لا توجد مواقع بعد', 'No locations yet')}>{tr('اضغط "مزامنة فروع Shopify".', 'Press "Sync Shopify Locations".')}</Empty>}
          {data.branches.map(b => {
            const status = STATUS[b.shopify_status || 'active'];
            const usable = !b.shopify_status || b.shopify_status === 'active';
            return (
              <Panel key={`${b.location_id}-${nonce}`}>
                <Stack gap="small-300">
                  <Spread>
                    <Strong>{b.location_name}</Strong>
                    <Row>
                      <Badge tone={status[0]}>{tr(status[1], status[2])}</Badge>
                      <Badge tone={b.pickup_enabled && usable ? 'success' : 'neutral'}>{b.pickup_enabled && usable ? tr('مفعّل للعمليات', 'Enabled') : tr('متوقف', 'Disabled')}</Badge>
                    </Row>
                  </Spread>
                  <Muted>{ltr(b.location_id.split('/').pop())} · {tr('آخر مزامنة', 'Last sync')}: {b.last_synced_at ? formatDate(b.last_synced_at) : '—'}</Muted>
                  {!usable && <Alert tone="warning">{tr('هذا الموقع غير متاح في Shopify، لذلك لا يُعرض لعمليات الفروع الجديدة. يبقى في السجل للطلبات السابقة.', 'This location is not available in Shopify, so it is not offered for new branch operations. It stays on record for past orders.')}</Alert>}
                  <Switch checked={Boolean(b.pickup_enabled)} disabled={!canEdit || (!usable && !b.pickup_enabled)}
                    label={tr('مفعّل للعمليات (الاستلام، فحص المخزون، الحجز، تعيين الموظفين)', 'Enabled for operations (pickup, stock checks, reservation, staff assignment)')}
                    onChange={v => run('pick', () => post('/api/settings/branches', { locationId: b.location_id, slug: slugs[b.location_id] || b.slug, pickupEnabled: v }))} />
                  <TextField label={tr('الاسم المختصر للوسم', 'Tag slug')} value={slugs[b.location_id] || ''} disabled={!canEdit} onValue={v => setSlugs({ ...slugs, [b.location_id]: v })}
                    hint={ltr(`pickup_branch_${slugs[b.location_id] || ''}`)} />
                  {canEdit && slugs[b.location_id] !== b.slug && <End><Button onClick={() => run('slug', () => post('/api/settings/branches', { locationId: b.location_id, slug: slugs[b.location_id], pickupEnabled: Boolean(b.pickup_enabled) }))}>{tr('حفظ', 'Save')}</Button></End>}
                </Stack>
              </Panel>
            );
          })}
        </Stack>
      </Card>

      <Card title={tr('مشاكل المزامنة', 'Sync problems')}>
        {!data.syncProblems.length && <Empty icon="check" title={tr('لا توجد مشاكل', 'No problems')} />}
        <Stack gap="small-300">
          {data.syncProblems.map(p => (
            <Panel key={`${p.shopify_order_id}-${p.channel}`}>
              <Stack gap="small-200">
                <Strong>{ltr(p.order_name || `#${orderNumericId(p.shopify_order_id)}`)} · {p.channel}</Strong>
                <Muted>{p.status} · {formatDate(p.updated_at)}{p.last_error ? ` · ${p.last_error}` : ''}</Muted>
                <End>
                  <Button variant="plain" onClick={() => location.route(`/orders/${orderNumericId(p.shopify_order_id)}`)}>{tr('فتح', 'Open')}</Button>
                  {p.status !== 'conflict' && <Button busy={action.busy === `r${p.shopify_order_id}`} onClick={() => run(`r${p.shopify_order_id}`, () => post('/api/sync/retry', { orderId: p.shopify_order_id, channel: p.channel }))}>{tr('إعادة', 'Retry')}</Button>}
                </End>
              </Stack>
            </Panel>
          ))}
        </Stack>
      </Card>

      {data.report && (
        <Card title={tr('تقرير التكاملات', 'Integration report')}>
          <Stack>
            <P subdued>{tr('بيانات مجمعة من آخر الطلبات بدون بيانات عملاء.', 'Aggregates from recent orders, no customer data.')} {formatDate(data.report.generatedAt)} · {data.report.ordersScanned} {tr('طلب', 'orders')}</P>
            <Columns cols={2} min={520}>
              {[[tr('خدمات التنفيذ', 'Fulfillment services'), data.report.fulfillmentServices], [tr('شركات التتبع', 'Tracking companies'), data.report.trackingCompanies],
                [tr('فئات التوصيل', 'Delivery categories'), data.report.deliveryCategories], [tr('أكثر الوسوم', 'Top tags'), Object.fromEntries(data.report.topTags || [])]].map(([title, obj]) => (
                <Panel key={title}>
                  <Stack gap="small-200">
                    <Strong>{title}</Strong>
                    {Object.entries(obj || {}).slice(0, 10).map(([k, v]) => <Spread key={k}><s-text>{k}</s-text><Muted>{String(v)}</Muted></Spread>)}
                    {!Object.keys(obj || {}).length && <Muted>—</Muted>}
                  </Stack>
                </Panel>
              ))}
            </Columns>
          </Stack>
        </Card>
      )}
      {confirm && (
        <Confirm title={confirm.value === 'live' ? tr('تفعيل الكتابة في Shopify', 'Switch to live') : tr('العودة للمعاينة', 'Switch to preview')}
          tone={confirm.value === 'live' ? 'critical' : 'primary'}
          confirmLabel={confirm.value === 'live' ? tr('تفعيل', 'Go live') : tr('تأكيد', 'Confirm')}
          message={confirm.value === 'live'
            ? `${confirm.label}: ${tr('سيبدأ التطبيق بالكتابة في طلبات Shopify الفعلية، بما في ذلك التغييرات المعلقة. تأكد أن فحص Shipday تم.', 'the app will start writing to real Shopify orders, including pending changes. Make sure the Shipday check is done.')}`
            : `${confirm.label}: ${tr('ستتوقف الكتابة في Shopify.', 'writing to Shopify stops.')}`}
          onConfirm={() => run('mode', () => post('/api/settings', { key: confirm.key, value: confirm.value }))}
          onClose={() => { setConfirm(null); setNonce(n => n + 1); }} />
      )}
      <SettingsChangeLog refreshKey={logKey} />
    </Page>
  );
}
