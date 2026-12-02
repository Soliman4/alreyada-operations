// Nile P1 · Manager board (لوحة المدير): KPIs, the order journey as stage
// columns, confirmation SLA split and team workload. Delays are indicators only.
import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, loadMe, orderNumericId } from '../lib/api.js';
import { tr, ltr, formatDay, typeLabel, opsStageLabel, opsStageTone, roleLabel, slaLabel, slaTone, delayText, FULFILLMENT_TYPES } from '../lib/i18n.js';
import { Page, Card, Badge, Alert, Metric, Empty, Skeleton, Tiles, Columns, TextField, Select, Button, Stack, Row, Spread, Muted, Strong } from '../ui/kit.jsx';

const KPIS = [
  ['open', 'طلبات مفتوحة', 'Open orders'],
  ['awaitingConfirmation', 'مستني تأكيد', 'Awaiting confirmation'],
  ['awaitingStock', 'مستني المخزن', 'Awaiting stock'],
  ['awaitingPreparation', 'قيد التجهيز', 'Awaiting preparation'],
  ['delayed', 'متأخر ويحتاج تدخل', 'Delayed, needs action', 'alert'],
  ['deliveryToday', 'توصيل النهارده', 'Delivery today'],
  ['deliveredToday', 'اتسلم النهارده', 'Delivered today'],
  ['cancellationRequests', 'طلبات إلغاء', 'Cancellation requests', 'alert'],
  ['returnRequests', 'طلبات إرجاع', 'Return requests'],
];

export default function BoardPage() {
  const location = useLocation();
  const [me, setMe] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [method, setMethod] = useState('');
  const [loading, setLoading] = useState(false);

  async function load(filters = { q, method }) {
    setLoading(true);
    try {
      setError('');
      const profile = await loadMe();
      setMe(profile);
      if (!(profile.permissions || []).includes('board.view')) { setData(null); return; }
      setData(await api('/api/board', { query: { q: filters.q.trim(), method: filters.method } }));
    } catch (err) { setError(err.message); } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  const allowed = (me?.permissions || []).includes('board.view');
  const open = id => location.route(`/orders/${orderNumericId(id)}`);
  const k = data?.kpis || {};

  return (
    <Page title={tr('لوحة المدير', 'Manager board')} subtitle={tr('كل الطلبات في صورة واحدة · مسار منظم لطلبات متجرك', 'All orders in one picture · An organised path for your store’s orders')}
      actions={<Button slot="primary-action" icon="refresh" busy={loading} onClick={() => load()}>{tr('تحديث', 'Refresh')}</Button>}>
      {error && <Alert tone="critical">{error}</Alert>}
      {me && !allowed && <Alert tone="info">{tr('لوحة المدير متاحة للأدمن والمشرف ومدير المبيعات.', 'The manager board is for admins, supervisors and the sales manager.')}</Alert>}
      {allowed && !data && !error && <Card><Skeleton /></Card>}
      {data && (
        <>
          <Tiles wide={5}>
            {KPIS.map(([key, ar, en, tone]) => (
              <Metric key={key} value={k[key] == null ? '—' : k[key]} label={tr(ar, en)} tone={k[key] ? tone : undefined} />
            ))}
          </Tiles>
          {k.returnRequests == null && <Muted>{tr('طلبات الإرجاع بتيجي في المرحلة ٣.', 'Return requests arrive in Phase 3.')}</Muted>}

          <Card>
            <Row gap="base" align="end">
              <s-box inlineSize="100%" maxInlineSize="420px">
                <TextField label={tr('بحث برقم الطلب', 'Search by order number')} placeholder={ltr('#3401')} value={q} onValue={setQ}
                  onKeyDown={e => { if (e.key === 'Enter') load({ q, method }); }} />
              </s-box>
              <Select label={tr('طريقة التسليم', 'Delivery method')} value={method} onValue={v => { setMethod(v); load({ q, method: v }); }}
                options={[{ value: '', label: tr('الكل', 'All') }, ...FULFILLMENT_TYPES.map(t => ({ value: t.value, label: tr(t.short_ar, t.short_en) }))]} />
              <Button onClick={() => load({ q, method })} busy={loading}>{tr('بحث', 'Search')}</Button>
              {(q || method) && <Button variant="plain" onClick={() => { setQ(''); setMethod(''); load({ q: '', method: '' }); }}>{tr('مسح', 'Clear')}</Button>}
            </Row>
            {data.truncated && <Alert tone="warning">{tr('بيظهر أول ٢٠٠٠ طلب مفتوح بس. استخدم البحث.', 'Only the first 2,000 open orders are shown. Use search.')}</Alert>}
          </Card>

          <Card title={tr('مسار الطلبات', 'Order journey')}>
            {data.columns.every(c => c.count === 0)
              ? <Empty icon="order" title={tr('مفيش طلبات مفتوحة', 'No open orders')} />
              : (
                <Columns cols={3} min={300}>
                  {data.columns.filter(c => c.count > 0).map(col => (
                    <s-section key={col.key} padding="none">
                      <s-box padding="small-300">
                        <Spread><Badge tone={opsStageTone(col.key)}>{opsStageLabel(col.key)}</Badge><Strong>{String(col.count)}</Strong></Spread>
                      </s-box>
                      <s-divider />
                      <s-box padding="small-300">
                        <Stack gap="small-200">
                          {col.items.map(i => (
                            <s-clickable key={i.shopify_order_id} onClick={() => open(i.shopify_order_id)} padding="small-200" border="base" borderRadius="base">
                              <Stack gap="small-100">
                                <Spread><Strong>{ltr(i.order_name || `#${orderNumericId(i.shopify_order_id)}`)}</Strong>{i.delay?.delayed && <Badge tone="critical" icon="alert-triangle">{tr('متأخر', 'Delayed')}</Badge>}</Spread>
                                <Row>
                                  {i.fulfillment_type && <Badge tone="info">{typeLabel(i.fulfillment_type)}</Badge>}
                                  {i.sla && ['pending', 'data_missing', 'not_reached'].includes(i.confirmation) && <Badge tone={slaTone(i.sla.state)}>{slaLabel(i.sla.state)}</Badge>}
                                </Row>
                                <Muted>{[i.owner_name || tr('غير مستلم', 'Unclaimed'), i.delivery_date ? formatDay(i.delivery_date) : '', delayText(i.delay)].filter(Boolean).join(' · ')}</Muted>
                              </Stack>
                            </s-clickable>
                          ))}
                          {col.count > col.items.length && <Muted>{tr(`و ${col.count - col.items.length} كمان`, `and ${col.count - col.items.length} more`)}</Muted>}
                        </Stack>
                      </s-box>
                    </s-section>
                  ))}
                </Columns>
              )}
          </Card>

          <Columns cols={2} min={420}>
            <Card title={tr('مهلة التأكيد (SLA)', 'Confirmation SLA')}>
              <Tiles narrow={3} wide={3}>
                <Metric value={data.sla.onTime} label={tr('في الميعاد', 'On time')} />
                <Metric value={data.sla.atRisk} label={tr('قرّب يتأخر', 'At risk')} tone={data.sla.atRisk ? 'alert' : undefined} />
                <Metric value={data.sla.breached} label={tr('متأخر', 'Breached')} tone={data.sla.breached ? 'alert' : undefined} />
              </Tiles>
              <Muted>{tr('التأخير بيظهر كتنبيه بس. التذاكر بتشتغل في المرحلة ٢.', 'Delays are shown as indicators only. Tickets start in Phase 2.')}</Muted>
            </Card>
            <Card title={tr('حِمل الفريق', 'Team workload')}>
              {data.workload.length === 0 ? <Empty icon="team" title={tr('مفيش موظفين نشطين', 'No active staff')} /> : (
                <s-table>
                  <s-table-header-row>
                    <s-table-header listSlot="primary">{tr('الموظف', 'Employee')}</s-table-header>
                    <s-table-header listSlot="labeled">{tr('الدور', 'Role')}</s-table-header>
                    <s-table-header listSlot="inline" format="numeric">{tr('مفتوحة', 'Open')}</s-table-header>
                    <s-table-header listSlot="inline" format="numeric">{tr('متأخرة', 'Delayed')}</s-table-header>
                  </s-table-header-row>
                  <s-table-body>
                    {data.workload.map(w => (
                      <s-table-row key={w.id}>
                        <s-table-cell>{w.display_name}</s-table-cell>
                        <s-table-cell>{roleLabel(w.role_code)}</s-table-cell>
                        <s-table-cell>{String(w.open)}</s-table-cell>
                        <s-table-cell>{w.delayed ? <Badge tone="critical">{String(w.delayed)}</Badge> : '0'}</s-table-cell>
                      </s-table-row>
                    ))}
                  </s-table-body>
                </s-table>
              )}
            </Card>
          </Columns>
        </>
      )}
    </Page>
  );
}
