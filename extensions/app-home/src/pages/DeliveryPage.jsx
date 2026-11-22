// Delivery Management: capacity calendar, bookings and setup (routes, areas,
// schedules). Setup uses the existing admin APIs unchanged; drivers stay in Shipday.
import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, loadMe, orderNumericId } from '../lib/api.js';
import { tr, ltr, lang, formatDay, statusLabel, statusTone, typeLabel } from '../lib/i18n.js';
import { Page, Card, Button, Badge, Alert, Tabs, TextField, Select, Switch, Empty, Skeleton, Modal, Confirm, toast, useAction, Stack, Row, Spread, End, Columns, Panel, List, ListItem, Muted, Strong, nextIcon, prevIcon } from '../ui/kit.jsx';

const WEEKDAYS = [6, 0, 1, 2, 3, 4, 5];
const WD_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WD_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const wdName = d => (lang.value === 'ar' ? WD_AR : WD_EN)[d];

function todayCairo() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
function addDays(iso, n) { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const put = (path, body) => api(path, { method: 'PUT', body });
const post = (path, body) => api(path, { method: 'POST', body });
const del = path => api(path, { method: 'DELETE' });

// Delete or deactivate a route/area. The Worker makes the final decision from the
// data; the dialog explains the expected outcome from the same usage counts.
function RemoveDialog({ kind, name, deactivate, usage, path, onDone, onClose }) {
  const what = kind === 'route' ? tr('خط السير', 'route') : tr('المنطقة', 'area');
  const message = deactivate
    ? tr(`«${name}» مرتبط بسجل توصيل (${usage}). لن يُحذف، بل سيتم إيقافه: تبقى الحجوزات السابقة كما هي ويمكن قراءتها، ولن يظهر للحجوزات الجديدة.`,
        `"${name}" is linked to delivery history (${usage}). It will be DEACTIVATED, not deleted: existing bookings stay as they are and readable, and it is no longer offered for new bookings.`)
    : tr(`«${name}» غير مرتبط بأي حجز أو سجل. سيتم حذفه نهائياً ولا يمكن التراجع.`,
        `"${name}" has no bookings or links. It will be DELETED PERMANENTLY. This cannot be undone.`);
  return (
    <Confirm
      title={deactivate ? tr(`إيقاف ${what}: ${name}`, `Deactivate ${what}: ${name}`) : tr(`حذف ${what}: ${name}`, `Delete ${what}: ${name}`)}
      tone="critical"
      confirmLabel={deactivate ? tr('إيقاف', 'Deactivate') : tr('حذف نهائي', 'Delete permanently')}
      message={message}
      onConfirm={async () => {
        try {
          const r = await del(path);
          toast(r.result === 'deleted'
            ? tr(`تم حذف ${name} نهائياً`, `${name} deleted permanently`)
            : tr(`تم إيقاف ${name} مع الحفاظ على السجل`, `${name} deactivated; history kept`));
          onDone();
        } catch (e) {
          toast(e.message || tr('تعذر التنفيذ', 'Could not complete'), true);
        }
      }}
      onClose={onClose} />
  );
}

// Time options every 30 minutes; keeps any existing value that is not on the grid.
function timeOptions(current) {
  const list = [];
  for (let h = 6; h <= 23; h++) for (const m of ['00', '30']) list.push(`${String(h).padStart(2, '0')}:${m}`);
  if (current && !list.includes(current)) list.push(current);
  return list.sort().map(t => ({ value: t, label: t }));
}
const NumberField = ({ label, value, onValue, hint, min = 1 }) => (
  <s-number-field label={label} value={value === '' || value == null ? '' : String(value)} min={min} details={hint} inputMode="numeric"
    onInput={e => onValue(e.currentTarget.value)} />
);
const DateField = ({ label, value, onValue }) => (
  <s-date-field label={label} value={value} onChange={e => onValue(e.currentTarget.value)} />
);

export default function DeliveryPage() {
  const [tab, setTab] = useState('calendar');
  const [perms, setPerms] = useState([]);
  useEffect(() => { loadMe().then(me => setPerms(me.permissions || [])).catch(() => {}); }, []);
  const canSetup = perms.includes('delivery.schedule.manage');
  const tabs = [
    { value: 'calendar', label: tr('سعة التوصيل', 'Capacity') },
    { value: 'bookings', label: tr('الحجوزات', 'Bookings') },
    ...(canSetup ? [
      { value: 'routes', label: tr('الخطوط', 'Routes') },
      { value: 'areas', label: tr('المناطق', 'Areas') },
      { value: 'schedule', label: tr('المواعيد', 'Schedules') },
    ] : []),
  ];
  return (
    <Page title={tr('التوصيل', 'Delivery')} subtitle={tr('تقويم واحد مشترك لـ GDL والسريع. السائقون في Shipday.', 'One shared calendar for Local GDL and Express. Drivers stay in Shipday.')}>
      <Tabs value={tab} onChange={setTab} items={tabs} />
      {tab === 'calendar' && <CapacityTab />}
      {tab === 'bookings' && <BookingsTab />}
      {tab === 'routes' && <RoutesTab />}
      {tab === 'areas' && <AreasTab />}
      {tab === 'schedule' && <ScheduleTab />}
    </Page>
  );
}

// ---------------------------------------------------------------------------
// Capacity calendar
// ---------------------------------------------------------------------------

function CapacityTab() {
  const [from, setFrom] = useState(todayCairo());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    setData(null); setError('');
    api('/api/delivery/calendar', { query: { from, days: 7 } }).then(setData).catch(e => setError(e.message));
  }, [from]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  return (
    <Stack>
      <Card>
        <Spread>
          <Row>
            <Button icon={prevIcon()} onClick={() => setFrom(addDays(from, -7))} label={tr('الأسبوع السابق', 'Previous week')} />
            <Strong>{formatDay(days[0])} – {formatDay(days[6])}</Strong>
            <Button icon={nextIcon()} onClick={() => setFrom(addDays(from, 7))} label={tr('الأسبوع التالي', 'Next week')} />
          </Row>
          <Button variant="plain" onClick={() => setFrom(todayCairo())}>{tr('اليوم', 'Today')}</Button>
        </Spread>
      </Card>
      {error && <Alert tone="critical">{error}</Alert>}
      {!data && !error && <Card><Skeleton /></Card>}
      {data && !data.routes.length && <Card><Empty icon="truck" title={tr('لا توجد خطوط نشطة', 'No active routes')}>{tr('أضف خطاً ومواعيد من تبويب الخطوط.', 'Add a route and schedule in the Routes tab.')}</Empty></Card>}
      {data && data.routes.map(route => (
        <Card key={route.id} title={`${route.code} · ${lang.value === 'ar' ? route.name_ar : (route.name_en || route.name_ar)}`}>
          <Stack>
            <s-grid gap="small-200" gridTemplateColumns="repeat(7, minmax(0, 1fr))">
              {days.map(d => {
                const day = route.dates.find(x => x.date === d);
                const cap = day ? day.slots.reduce((n, s) => n + s.capacity, 0) : 0;
                const booked = day ? day.slots.reduce((n, s) => n + s.booked, 0) : 0;
                const pct = cap ? Math.round((booked / cap) * 100) : 0;
                const isSel = selected && selected.date === d && selected.routeId === route.id;
                return (
                  <s-clickable key={d} disabled={!day || undefined} onClick={() => setSelected({ date: d, routeId: route.id, code: route.code })}
                    border={isSel ? 'large-100 strong' : 'base'} borderRadius="base" paddingBlock="small-200" paddingInline="small-100"
                    background={isSel ? 'strong' : day ? 'base' : 'subdued'}>
                    <s-stack alignItems="center" gap="none">
                      <s-text color="subdued">{new Date(`${d}T00:00:00Z`).toLocaleDateString(lang.value === 'ar' ? 'ar-EG' : 'en-GB', { timeZone: 'UTC', weekday: 'short' })}</s-text>
                      <s-text type="strong">{new Date(`${d}T00:00:00Z`).toLocaleDateString(lang.value === 'ar' ? 'ar-EG' : 'en-GB', { timeZone: 'UTC', day: 'numeric' })}</s-text>
                      <s-text tone={!day ? undefined : pct >= 100 ? 'critical' : pct >= 75 ? 'warning' : 'success'} color={!day ? 'subdued' : undefined}>{day ? ltr(`${booked}/${cap}`) : '—'}</s-text>
                    </s-stack>
                  </s-clickable>
                );
              })}
            </s-grid>
            {selected && selected.routeId === route.id && <BookingList date={selected.date} routeId={route.id} />}
          </Stack>
        </Card>
      ))}
    </Stack>
  );
}

function BookingList({ date, routeId, type }) {
  const location = useLocation();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setRows(null);
    api('/api/delivery/bookings', { query: { date, routeId } }).then(r => setRows(r.bookings || [])).catch(e => setError(e.message));
  }, [date, routeId]);
  if (error) return <Alert tone="critical">{error}</Alert>;
  if (!rows) return <Skeleton />;
  const list = type ? rows.filter(b => b.booking_type === type) : rows;
  if (!list.length) return <Empty icon="calendar" title={tr('لا توجد حجوزات', 'No bookings')} />;
  return (
    <Panel padding="none">
      <List>
        {list.map(b => (
          <ListItem key={b.id} onClick={() => location.route(`/orders/${orderNumericId(b.shopify_order_id)}`)}
            title={<Strong>{ltr(b.order_name || `#${orderNumericId(b.shopify_order_id)}`)}</Strong>}
            badges={<><Badge tone="info">{typeLabel(b.booking_type || 'gdl')}</Badge><Badge tone={statusTone(b.fulfillment_status)}>{statusLabel(b.fulfillment_status)}</Badge></>}
            meta={`${formatDay(b.delivery_date)} · ${ltr(`${b.start_time}–${b.end_time}`)} · ${b.route_code} · ${b.area_name_ar}`} />
        ))}
      </List>
    </Panel>
  );
}

function BookingsTab() {
  const [date, setDate] = useState(todayCairo());
  const [routes, setRoutes] = useState([]);
  const [routeId, setRouteId] = useState('');
  const [type, setType] = useState('');
  useEffect(() => { api('/api/delivery/calendar', { query: { days: 1 } }).then(r => setRoutes(r.routes || [])).catch(() => {}); }, []);
  return (
    <Stack>
      <Card>
        <Columns cols={3} min={600} gap="small-300">
          <DateField label={tr('التاريخ', 'Date')} value={date} onValue={v => v && setDate(v)} />
          <Select label={tr('الخط', 'Route')} value={routeId} onValue={setRouteId} options={[{ value: '', label: tr('كل الخطوط', 'All routes') }, ...routes.map(r => ({ value: String(r.id), label: r.code }))]} />
          <Select label={tr('النوع', 'Type')} value={type} onValue={setType} options={[{ value: '', label: tr('الكل', 'All') }, { value: 'gdl', label: typeLabel('gdl') }, { value: 'express', label: typeLabel('express') }]} />
        </Columns>
      </Card>
      <Card><BookingList date={date} routeId={routeId || undefined} type={type || undefined} /></Card>
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Setup: routes
// ---------------------------------------------------------------------------

function RoutesTab() {
  const [routes, setRoutes] = useState(null);
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [error, setError] = useState('');
  async function load() {
    try { setError(''); setRoutes((await api('/api/admin/routes')).routes || []); } catch (e) { setError(e.message); setRoutes([]); }
  }
  useEffect(() => { load(); }, []);
  if (selected) return <RouteEditor routeId={selected} onBack={() => { setSelected(null); load(); }} />;
  return (
    <Stack>
      <End><Button variant="primary" onClick={() => setCreating(true)}>{tr('خط جديد', 'New route')}</Button></End>
      {error && <Alert tone="critical">{error}</Alert>}
      <s-section padding="none">
        {!routes && <Skeleton />}
        {routes && !routes.length && <Empty icon="truck" title={tr('لا توجد خطوط', 'No routes yet')} />}
        {routes && routes.length > 0 && (
          <List>
            {routes.map(r => {
              const name = `${r.code} · ${lang.value === 'ar' ? r.name_ar : (r.name_en || r.name_ar)}`;
              const history = Number(r.bookings_count || 0) > 0;
              return (
                <s-grid key={r.id} gridTemplateColumns="1fr auto" alignItems="center" gap="small-200">
                  <ListItem onClick={() => setSelected(r.id)}
                    title={<Strong>{name}</Strong>}
                    badges={<Badge tone={r.active ? 'success' : 'neutral'}>{r.active ? tr('نشط', 'Active') : tr('متوقف', 'Inactive')}</Badge>}
                    meta={`${tr('السعة الافتراضية', 'Default capacity')} ${r.default_capacity} · ${r.areas_count} ${tr('منطقة', 'areas')} · ${r.enabled_days_count} ${tr('أيام عمل', 'working days')} · ${r.bookings_count || 0} ${tr('حجز', 'bookings')}`} />
                  <s-box paddingInlineEnd="base">
                    {(r.active || !history) ? (
                      <Button variant="danger-plain" icon="delete" label={tr(`حذف ${name}`, `Delete ${name}`)}
                        onClick={() => setRemoving({ id: r.id, name, deactivate: history, usage: `${r.bookings_count} ${tr('حجز', 'bookings')}` })} />
                    ) : null}
                  </s-box>
                </s-grid>
              );
            })}
          </List>
        )}
      </s-section>
      {creating && <RouteCreate onClose={() => setCreating(false)} onCreated={id => { setCreating(false); setSelected(id); }} />}
      {removing && <RemoveDialog kind="route" name={removing.name} deactivate={removing.deactivate} usage={removing.usage}
        path={`/api/admin/routes/${removing.id}`} onDone={load} onClose={() => setRemoving(null)} />}
    </Stack>
  );
}

function RouteCreate({ onClose, onCreated }) {
  const [f, setF] = useState({ code: '', name_ar: '', name_en: '', default_capacity: 30 });
  const action = useAction();
  return (
    <Modal title={tr('خط توصيل جديد', 'New delivery route')} onClose={onClose} actions={<>
      <Button slot="secondary-actions" onClick={onClose}>{tr('رجوع', 'Back')}</Button>
      <Button slot="primary-action" variant="primary" busy={action.busy === 'c'} disabled={!f.code.trim() || !f.name_ar.trim()} onClick={async () => {
        const r = await action.run('c', () => post('/api/admin/routes', { ...f, default_capacity: Number(f.default_capacity) }), { success: tr('تم إنشاء الخط', 'Route created') });
        if (r?.route) onCreated(r.route.id);
      }}>{tr('إنشاء', 'Create')}</Button>
    </>}>
      {action.error && <Alert tone="critical">{action.error}</Alert>}
      <TextField label={tr('الكود', 'Code')} hint="ALEX-20" value={f.code} onValue={v => setF({ ...f, code: v })} />
      <TextField label={tr('الاسم بالعربية', 'Arabic name')} value={f.name_ar} onValue={v => setF({ ...f, name_ar: v })} />
      <TextField label={tr('الاسم بالإنجليزية', 'English name')} value={f.name_en} onValue={v => setF({ ...f, name_en: v })} />
      <NumberField label={tr('السعة الافتراضية لكل موعد', 'Default capacity per slot')} value={f.default_capacity} onValue={v => setF({ ...f, default_capacity: v })} />
    </Modal>
  );
}

function RouteEditor({ routeId, onBack }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [areas, setAreas] = useState([]);
  const [allAreas, setAllAreas] = useState([]);
  const [addArea, setAddArea] = useState('');
  const action = useAction();
  async function load() {
    const d = await api(`/api/admin/routes/${routeId}`);
    setData(d);
    setForm({ name_ar: d.route.name_ar, name_en: d.route.name_en || '', default_capacity: d.route.default_capacity, active: Boolean(d.route.active) });
    setAreas((d.areas || []).filter(a => a.assignment_active).map(a => ({ area_id: a.area_id, name: a.name_ar, gov: a.governorate_name_ar })));
  }
  useEffect(() => { load().catch(e => action.setError(e.message)); api('/api/admin/areas').then(r => setAllAreas(r.areas || [])).catch(() => {}); }, [routeId]);
  if (!data || !form) return <Card><Skeleton /></Card>;
  const available = allAreas.filter(a => !areas.some(x => x.area_id === a.id));
  return (
    <Stack>
      <Row><Button icon="arrow-left" variant="plain" onClick={onBack}>{tr('كل الخطوط', 'All routes')}</Button></Row>
      {action.error && <Alert tone="critical">{action.error}</Alert>}
      <Card title={`${data.route.code}`}>
        <Stack>
          <Columns cols={3} min={640} gap="small-300">
            <TextField label={tr('الاسم بالعربية', 'Arabic name')} value={form.name_ar} onValue={v => setForm({ ...form, name_ar: v })} />
            <TextField label={tr('الاسم بالإنجليزية', 'English name')} value={form.name_en} onValue={v => setForm({ ...form, name_en: v })} />
            <NumberField label={tr('السعة الافتراضية', 'Default capacity')} value={form.default_capacity} onValue={v => setForm({ ...form, default_capacity: v })} />
          </Columns>
          <Spread>
            <Switch checked={form.active} onChange={v => setForm({ ...form, active: v })} label={tr('الخط نشط', 'Route active')} />
            <Button variant="primary" busy={action.busy === 's'} onClick={() => action.run('s', () => put(`/api/admin/routes/${routeId}`, { ...form, default_capacity: Number(form.default_capacity) }))}>{tr('حفظ', 'Save')}</Button>
          </Spread>
        </Stack>
      </Card>
      <Card title={tr('المناطق بترتيب التوقف', 'Areas in stop order')}>
        <Stack gap="small-300">
          {!areas.length && <Muted>{tr('لا توجد مناطق بعد', 'No areas yet')}</Muted>}
          {areas.map((a, i) => (
            <Stack key={a.area_id} gap="small-200">
              {i > 0 && <s-divider />}
              <Spread>
                <Row><Badge>{String(i + 1)}</Badge><Strong>{a.name}</Strong><Muted>{a.gov}</Muted></Row>
                <Row>
                  <Button variant="plain" icon="arrow-up" disabled={i === 0} label={tr('أعلى', 'Move up')} onClick={() => { const n = [...areas]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setAreas(n); }} />
                  <Button variant="danger-plain" onClick={() => setAreas(areas.filter(x => x.area_id !== a.area_id))}>{tr('إزالة', 'Remove')}</Button>
                </Row>
              </Spread>
            </Stack>
          ))}
          <s-divider />
          <Select label={tr('أضف منطقة', 'Add an area')} value={addArea} onValue={setAddArea} options={[{ value: '', label: tr('اختر', 'Choose') }, ...available.map(a => ({ value: String(a.id), label: `${a.name_ar} · ${a.governorate_name_ar}` }))]} />
          <End>
            <Button disabled={!addArea} onClick={() => { const a = allAreas.find(x => String(x.id) === addArea); setAreas([...areas, { area_id: a.id, name: a.name_ar, gov: a.governorate_name_ar }]); setAddArea(''); }}>{tr('إضافة', 'Add')}</Button>
            <Button variant="primary" busy={action.busy === 'a'} onClick={() => action.run('a', () => put(`/api/admin/routes/${routeId}/areas`, { areas: areas.map((a, i) => ({ area_id: a.area_id, stop_order: i + 1 })) }))}>{tr('حفظ المناطق', 'Save areas')}</Button>
          </End>
        </Stack>
      </Card>
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Setup: areas
// ---------------------------------------------------------------------------

function AreasTab() {
  const [govs, setGovs] = useState([]);
  const [gov, setGov] = useState('');
  const [areas, setAreas] = useState(null);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState(null);
  async function load(g = gov) {
    setAreas(null);
    try { setAreas((await api('/api/admin/areas', { query: { governorate_id: g || undefined, include_inactive: 1 } })).areas || []); } catch { setAreas([]); }
  }
  useEffect(() => { api('/api/governorates').then(r => setGovs(r.governorates || [])).catch(() => {}); load(''); }, []);
  return (
    <Stack>
      <Card>
        <Stack gap="small-300">
          <Select label={tr('المحافظة', 'Governorate')} value={gov} onValue={v => { setGov(v); load(v); }}
            options={[{ value: '', label: tr('كل المحافظات', 'All governorates') }, ...govs.map(g => ({ value: String(g.id), label: g.name_ar }))]} />
          <End><Button variant="primary" onClick={() => setCreating(true)}>{tr('منطقة جديدة', 'New area')}</Button></End>
        </Stack>
      </Card>
      <s-section padding="none">
        {!areas && <Skeleton />}
        {areas && !areas.length && <Empty title={tr('لا توجد مناطق', 'No areas')} />}
        {areas && areas.length > 0 && (
          <s-table variant="auto">
            <s-table-header-row>
              <s-table-header listSlot="primary">{tr('المنطقة', 'Area')}</s-table-header>
              <s-table-header listSlot="secondary">{tr('بالإنجليزية', 'English')}</s-table-header>
              <s-table-header listSlot="labeled">{tr('المحافظة', 'Governorate')}</s-table-header>
              <s-table-header listSlot="inline">{tr('النوع', 'Type')}</s-table-header>
              <s-table-header listSlot="inline">{tr('الحالة', 'Status')}</s-table-header>
              <s-table-header listSlot="labeled">{tr('الاستخدام', 'Used by')}</s-table-header>
              <s-table-header listSlot="inline">{tr('إجراء', 'Action')}</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {areas.map(a => {
                const linked = Number(a.bookings_count || 0) + Number(a.routes_count || 0) + Number(a.children_count || 0) > 0;
                const usage = `${a.bookings_count || 0} ${tr('حجز', 'bookings')} · ${a.routes_count || 0} ${tr('خط', 'routes')}${Number(a.children_count) ? ` · ${a.children_count} ${tr('منطقة فرعية', 'sub-areas')}` : ''}`;
                const name = a.name_en ? `${a.name_ar} (${a.name_en})` : a.name_ar;
                return (
                  <s-table-row key={a.id}>
                    <s-table-cell>{a.name_ar}</s-table-cell>
                    <s-table-cell>{a.name_en || '—'}</s-table-cell>
                    <s-table-cell>{a.governorate_name_ar}</s-table-cell>
                    <s-table-cell>{a.area_type}</s-table-cell>
                    <s-table-cell><Badge tone={a.active ? 'success' : 'neutral'}>{a.active ? tr('نشطة', 'Active') : tr('متوقفة', 'Inactive')}</Badge></s-table-cell>
                    <s-table-cell>{usage}</s-table-cell>
                    <s-table-cell>
                      {(a.active || !linked)
                        ? <Button variant="danger-plain" icon="delete" onClick={() => setRemoving({ id: a.id, name, deactivate: linked, usage })}>{linked ? tr('إيقاف', 'Deactivate') : tr('حذف', 'Delete')}</Button>
                        : '—'}
                    </s-table-cell>
                  </s-table-row>
                );
              })}
            </s-table-body>
          </s-table>
        )}
      </s-section>
      {creating && <AreaCreate govs={govs} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); load(); }} />}
      {removing && <RemoveDialog kind="area" name={removing.name} deactivate={removing.deactivate} usage={removing.usage}
        path={`/api/admin/areas/${removing.id}`} onDone={() => load()} onClose={() => setRemoving(null)} />}
    </Stack>
  );
}

function AreaCreate({ govs, onClose, onCreated }) {
  const [f, setF] = useState({ governorate_id: '', name_ar: '', name_en: '', area_type: 'district' });
  const action = useAction();
  return (
    <Modal title={tr('منطقة جديدة', 'New area')} onClose={onClose} actions={<>
      <Button slot="secondary-actions" onClick={onClose}>{tr('رجوع', 'Back')}</Button>
      <Button slot="primary-action" variant="primary" busy={action.busy === 'c'} disabled={!f.governorate_id || !f.name_ar.trim()} onClick={async () => {
        const r = await action.run('c', () => post('/api/admin/areas', { ...f, governorate_id: Number(f.governorate_id) }), { success: tr('تمت إضافة المنطقة', 'Area added') });
        if (r?.area) onCreated();
      }}>{tr('إضافة', 'Add')}</Button>
    </>}>
      {action.error && <Alert tone="critical">{action.error}</Alert>}
      <Select label={tr('المحافظة', 'Governorate')} value={f.governorate_id} onValue={v => setF({ ...f, governorate_id: v })} options={[{ value: '', label: tr('اختر', 'Choose') }, ...govs.map(g => ({ value: String(g.id), label: g.name_ar }))]} />
      <TextField label={tr('الاسم بالعربية', 'Arabic name')} value={f.name_ar} onValue={v => setF({ ...f, name_ar: v })} />
      <TextField label={tr('الاسم بالإنجليزية', 'English name')} value={f.name_en} onValue={v => setF({ ...f, name_en: v })} />
      <Select label={tr('النوع', 'Type')} value={f.area_type} onValue={v => setF({ ...f, area_type: v })} options={[
        { value: 'city', label: tr('مدينة', 'City') }, { value: 'markaz', label: tr('مركز', 'Markaz') }, { value: 'district', label: tr('حي', 'District') }, { value: 'village', label: tr('قرية', 'Village') }]} />
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Setup: schedules (weekdays + slots + capacity)
// ---------------------------------------------------------------------------

function ScheduleTab() {
  const [routes, setRoutes] = useState([]);
  const [routeId, setRouteId] = useState('');
  const [days, setDays] = useState(null);
  const action = useAction();
  useEffect(() => { api('/api/admin/routes').then(r => { setRoutes(r.routes || []); if (r.routes?.[0]) pick(String(r.routes[0].id)); }).catch(e => action.setError(e.message)); }, []);
  async function pick(id) {
    setRouteId(id); setDays(null);
    const d = await api(`/api/admin/routes/${id}`);
    setDays(WEEKDAYS.map(w => {
      const day = (d.days || []).find(x => x.weekday === w) || { weekday: w, enabled: false, slots: [] };
      return { weekday: w, enabled: day.enabled, slots: day.slots.filter(s => s.active).map(s => ({ id: s.id, start_time: s.start_time, end_time: s.end_time, capacity_override: s.capacity_override ?? '' })) };
    }));
  }
  const update = (w, fn) => setDays(days.map(d => (d.weekday === w ? fn(d) : d)));
  const setSlot = (w, i, patch) => update(w, d => ({ ...d, slots: d.slots.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  return (
    <Stack>
      <Card>
        <Select label={tr('الخط', 'Route')} value={routeId} onValue={pick} options={routes.map(r => ({ value: String(r.id), label: `${r.code} · ${r.name_ar}` }))} />
      </Card>
      {action.error && <Alert tone="critical">{action.error}</Alert>}
      {!days && <Card><Skeleton /></Card>}
      {days && days.map(day => (
        <Card key={day.weekday}>
          <Stack gap="small-300">
            <Spread>
              <Strong>{wdName(day.weekday)}</Strong>
              <Switch checked={day.enabled} onChange={v => update(day.weekday, d => ({ ...d, enabled: v }))} label={day.enabled ? tr('يعمل', 'Running') : tr('لا يعمل', 'Off')} />
            </Spread>
            {day.enabled && day.slots.map((s, i) => (
              <Panel key={i}>
                <Stack gap="small-300">
                  <Columns cols={3} min={520} gap="small-300">
                    <Select label={tr('من', 'From')} value={s.start_time} onValue={v => setSlot(day.weekday, i, { start_time: v })} options={timeOptions(s.start_time)} />
                    <Select label={tr('إلى', 'To')} value={s.end_time} onValue={v => setSlot(day.weekday, i, { end_time: v })} options={timeOptions(s.end_time)} />
                    <NumberField label={tr('السعة (فارغ = الافتراضي)', 'Capacity (blank = default)')} value={s.capacity_override} onValue={v => setSlot(day.weekday, i, { capacity_override: v })} />
                  </Columns>
                  <End><Button variant="danger-plain" onClick={() => update(day.weekday, d => ({ ...d, slots: d.slots.filter((_, j) => j !== i) }))}>{tr('إزالة الموعد', 'Remove slot')}</Button></End>
                </Stack>
              </Panel>
            ))}
            {day.enabled && <Row><Button variant="plain" icon="plus" onClick={() => update(day.weekday, d => ({ ...d, slots: [...d.slots, { start_time: '09:00', end_time: '12:00', capacity_override: '' }] }))}>{tr('موعد', 'Slot')}</Button></Row>}
          </Stack>
        </Card>
      ))}
      {days && (
        <End>
          <Button variant="primary" busy={action.busy === 's'} onClick={() => action.run('s', () => put(`/api/admin/routes/${routeId}/schedule`, {
            days: days.map(d => ({ weekday: d.weekday, enabled: d.enabled, slots: d.enabled ? d.slots.map(s => ({ id: s.id, start_time: s.start_time, end_time: s.end_time, capacity_override: s.capacity_override === '' ? null : Number(s.capacity_override), active: true })) : d.slots.map(s => ({ id: s.id, start_time: s.start_time, end_time: s.end_time, capacity_override: s.capacity_override === '' ? null : Number(s.capacity_override), active: false })) })),
          }))}>{tr('حفظ المواعيد', 'Save schedule')}</Button>
        </End>
      )}
    </Stack>
  );
}
