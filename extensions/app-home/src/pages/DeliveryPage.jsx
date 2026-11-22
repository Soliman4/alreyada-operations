// Delivery Management: capacity calendar, bookings and setup (routes, areas,
// schedules). Setup uses the existing admin APIs unchanged; drivers stay in Shipday.
import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, loadMe, orderNumericId } from '../lib/api.js';
import { tr, ltr, lang, formatDay, statusLabel, statusTone, typeLabel } from '../lib/i18n.js';
import { Page, Card, Button, Badge, Alert, Tabs, Field, Input, Select, Switch, Empty, Skeleton, Icon, Modal, toast, useAction } from '../ui/kit.jsx';

const WEEKDAYS = [6, 0, 1, 2, 3, 4, 5];
const WD_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WD_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const wdName = d => (lang.value === 'ar' ? WD_AR : WD_EN)[d];

function todayCairo() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
function addDays(iso, n) { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const put = (path, body) => api(path, { method: 'PUT', body });
const post = (path, body) => api(path, { method: 'POST', body });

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
    <div className="ao-stack" style={{ gap: '16px' }}>
      <div className="ao-row ao-row--between">
        <div className="ao-row">
          <Button icon="back" onClick={() => setFrom(addDays(from, -7))} aria-label={tr('الأسبوع السابق', 'Previous week')} />
          <span className="ao-strong">{formatDay(days[0])} – {formatDay(days[6])}</span>
          <Button icon="chevron" onClick={() => setFrom(addDays(from, 7))} aria-label={tr('الأسبوع التالي', 'Next week')} />
        </div>
        <Button variant="plain" onClick={() => setFrom(todayCairo())}>{tr('اليوم', 'Today')}</Button>
      </div>
      {error && <Alert tone="critical">{error}</Alert>}
      {!data && !error && <Card><Skeleton lines={5} /></Card>}
      {data && !data.routes.length && <Card><Empty icon="truck" title={tr('لا توجد خطوط نشطة', 'No active routes')}>{tr('أضف خطاً ومواعيد من تبويب الخطوط.', 'Add a route and schedule in the Routes tab.')}</Empty></Card>}
      {data && data.routes.map(route => (
        <Card key={route.id} title={<div className="ao-row"><span className="ao-strong">{route.code}</span><span className="ao-muted ao-small">{lang.value === 'ar' ? route.name_ar : (route.name_en || route.name_ar)}</span></div>}>
          <div className="ao-cal__grid">
            {days.map(d => {
              const day = route.dates.find(x => x.date === d);
              const cap = day ? day.slots.reduce((n, s) => n + s.capacity, 0) : 0;
              const booked = day ? day.slots.reduce((n, s) => n + s.booked, 0) : 0;
              const pct = cap ? Math.round((booked / cap) * 100) : 0;
              const state = !day ? 'closed' : booked >= cap ? 'full' : 'open';
              const isSel = selected && selected.date === d && selected.routeId === route.id;
              return (
                <button key={d} type="button" className={`ao-day is-${state} ${isSel ? 'is-selected' : ''}`} disabled={!day}
                  onClick={() => setSelected({ date: d, routeId: route.id, code: route.code })}>
                  <span className="ao-small ao-muted">{new Date(`${d}T00:00:00Z`).toLocaleDateString(lang.value === 'ar' ? 'ar-EG' : 'en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric' })}</span>
                  <span className="ao-day__num" dir="ltr">{day ? `${booked}/${cap}` : '—'}</span>
                  {day && <span className="ao-meter" style={{ width: '80%' }}><i className={pct >= 100 ? 'is-full' : pct >= 75 ? 'is-warn' : ''} style={{ width: `${Math.min(100, pct)}%` }} /></span>}
                </button>
              );
            })}
          </div>
          {selected && selected.routeId === route.id && <div style={{ marginTop: '12px' }}><BookingList date={selected.date} routeId={route.id} /></div>}
        </Card>
      ))}
    </div>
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
  if (!rows) return <Skeleton lines={3} />;
  const list = type ? rows.filter(b => b.booking_type === type) : rows;
  if (!list.length) return <Empty icon="calendar" title={tr('لا توجد حجوزات', 'No bookings')} />;
  return (
    <div className="ao-list" style={{ border: '1px solid var(--c-line)', borderRadius: '10px' }}>
      {list.map(b => (
        <button key={b.id} type="button" className="ao-item" onClick={() => location.route(`/orders/${orderNumericId(b.shopify_order_id)}`)}>
          <span className="ao-item__main">
            <span className="ao-item__title">{ltr(b.order_name || `#${orderNumericId(b.shopify_order_id)}`)}<Badge tone="info" plain>{typeLabel(b.booking_type || 'gdl')}</Badge></span>
            <span className="ao-item__meta">{formatDay(b.delivery_date)} · {ltr(`${b.start_time}–${b.end_time}`)} · {b.route_code} · {b.area_name_ar}</span>
          </span>
          <Badge tone={statusTone(b.fulfillment_status)}>{statusLabel(b.fulfillment_status)}</Badge>
          <Icon name="chevron" className="ao-chev" />
        </button>
      ))}
    </div>
  );
}

function BookingsTab() {
  const [date, setDate] = useState(todayCairo());
  const [routes, setRoutes] = useState([]);
  const [routeId, setRouteId] = useState('');
  const [type, setType] = useState('');
  useEffect(() => { api('/api/delivery/calendar', { query: { days: 1 } }).then(r => setRoutes(r.routes || [])).catch(() => {}); }, []);
  return (
    <div className="ao-stack" style={{ gap: '16px' }}>
      <Card>
        <div style={{ display: 'grid', gap: '12px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))' }}>
          <Field label={tr('التاريخ', 'Date')}><Input type="date" value={date} onInput={e => setDate(e.currentTarget.value)} /></Field>
          <Field label={tr('الخط', 'Route')}><Select value={routeId} onChange={e => setRouteId(e.currentTarget.value)} options={[{ value: '', label: tr('كل الخطوط', 'All routes') }, ...routes.map(r => ({ value: String(r.id), label: r.code }))]} /></Field>
          <Field label={tr('النوع', 'Type')}><Select value={type} onChange={e => setType(e.currentTarget.value)} options={[{ value: '', label: tr('الكل', 'All') }, { value: 'gdl', label: typeLabel('gdl') }, { value: 'express', label: typeLabel('express') }]} /></Field>
        </div>
      </Card>
      <BookingList date={date} routeId={routeId || undefined} type={type || undefined} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Setup: routes
// ---------------------------------------------------------------------------

function RoutesTab() {
  const [routes, setRoutes] = useState(null);
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    try { setError(''); setRoutes((await api('/api/admin/routes')).routes || []); } catch (e) { setError(e.message); setRoutes([]); }
  }
  useEffect(() => { load(); }, []);
  if (selected) return <RouteEditor routeId={selected} onBack={() => { setSelected(null); load(); }} />;
  return (
    <div className="ao-stack" style={{ gap: '16px' }}>
      <div className="ao-row ao-row--end"><Button variant="primary" onClick={() => setCreating(true)}>{tr('خط جديد', 'New route')}</Button></div>
      {error && <Alert tone="critical">{error}</Alert>}
      <Card flush>
        {!routes && <div style={{ padding: '16px' }}><Skeleton lines={4} /></div>}
        {routes && !routes.length && <Empty icon="truck" title={tr('لا توجد خطوط', 'No routes yet')} />}
        {routes && routes.length > 0 && (
          <div className="ao-list">
            {routes.map(r => (
              <button key={r.id} type="button" className="ao-item" onClick={() => setSelected(r.id)}>
                <span className="ao-item__main">
                  <span className="ao-item__title">{r.code} <span className="ao-muted" style={{ fontWeight: 400 }}>{lang.value === 'ar' ? r.name_ar : (r.name_en || r.name_ar)}</span></span>
                  <span className="ao-item__meta">{tr('السعة الافتراضية', 'Default capacity')} {r.default_capacity} · {r.areas_count} {tr('منطقة', 'areas')} · {r.enabled_days_count} {tr('أيام عمل', 'working days')}</span>
                </span>
                <Badge tone={r.active ? 'success' : 'neutral'}>{r.active ? tr('نشط', 'Active') : tr('متوقف', 'Inactive')}</Badge>
                <Icon name="chevron" className="ao-chev" />
              </button>
            ))}
          </div>
        )}
      </Card>
      {creating && <RouteCreate onClose={() => setCreating(false)} onCreated={id => { setCreating(false); setSelected(id); }} />}
    </div>
  );
}

function RouteCreate({ onClose, onCreated }) {
  const [f, setF] = useState({ code: '', name_ar: '', name_en: '', default_capacity: 30 });
  const action = useAction();
  return (
    <Modal title={tr('خط توصيل جديد', 'New delivery route')} onClose={onClose} actions={<>
      <Button onClick={onClose}>{tr('رجوع', 'Back')}</Button>
      <Button variant="primary" busy={action.busy === 'c'} disabled={!f.code.trim() || !f.name_ar.trim()} onClick={async () => {
        const r = await action.run('c', () => post('/api/admin/routes', { ...f, default_capacity: Number(f.default_capacity) }), { success: tr('تم إنشاء الخط', 'Route created') });
        if (r?.route) onCreated(r.route.id);
      }}>{tr('إنشاء', 'Create')}</Button>
    </>}>
      <div className="ao-stack">
        {action.error && <Alert tone="critical">{action.error}</Alert>}
        <Field label={tr('الكود', 'Code')} hint="ALEX-20"><Input value={f.code} onInput={e => setF({ ...f, code: e.currentTarget.value })} /></Field>
        <Field label={tr('الاسم بالعربية', 'Arabic name')}><Input value={f.name_ar} onInput={e => setF({ ...f, name_ar: e.currentTarget.value })} /></Field>
        <Field label={tr('الاسم بالإنجليزية', 'English name')}><Input value={f.name_en} onInput={e => setF({ ...f, name_en: e.currentTarget.value })} /></Field>
        <Field label={tr('السعة الافتراضية لكل موعد', 'Default capacity per slot')}><Input type="number" min="1" value={f.default_capacity} onInput={e => setF({ ...f, default_capacity: e.currentTarget.value })} /></Field>
      </div>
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
  if (!data || !form) return <Card><Skeleton lines={5} /></Card>;
  const available = allAreas.filter(a => !areas.some(x => x.area_id === a.id));
  return (
    <div className="ao-stack" style={{ gap: '16px' }}>
      <div><Button icon="back" variant="plain" onClick={onBack}>{tr('كل الخطوط', 'All routes')}</Button></div>
      {action.error && <Alert tone="critical">{action.error}</Alert>}
      <Card title={`${data.route.code}`}>
        <div className="ao-stack">
          <div style={{ display: 'grid', gap: '12px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))' }}>
            <Field label={tr('الاسم بالعربية', 'Arabic name')}><Input value={form.name_ar} onInput={e => setForm({ ...form, name_ar: e.currentTarget.value })} /></Field>
            <Field label={tr('الاسم بالإنجليزية', 'English name')}><Input value={form.name_en} onInput={e => setForm({ ...form, name_en: e.currentTarget.value })} /></Field>
            <Field label={tr('السعة الافتراضية', 'Default capacity')}><Input type="number" min="1" value={form.default_capacity} onInput={e => setForm({ ...form, default_capacity: e.currentTarget.value })} /></Field>
          </div>
          <div className="ao-row ao-row--between">
            <Switch checked={form.active} onChange={v => setForm({ ...form, active: v })} label={tr('الخط نشط', 'Route active')} />
            <Button variant="primary" busy={action.busy === 's'} onClick={() => action.run('s', () => put(`/api/admin/routes/${routeId}`, { ...form, default_capacity: Number(form.default_capacity) }))}>{tr('حفظ', 'Save')}</Button>
          </div>
        </div>
      </Card>
      <Card title={tr('المناطق بترتيب التوقف', 'Areas in stop order')}>
        <div className="ao-stack">
          {!areas.length && <span className="ao-muted">{tr('لا توجد مناطق بعد', 'No areas yet')}</span>}
          {areas.map((a, i) => (
            <div key={a.area_id} className="ao-row ao-row--between" style={{ paddingBlock: '6px', borderBlockStart: i ? '1px solid var(--c-line)' : 0 }}>
              <span className="ao-row"><Badge plain>{i + 1}</Badge><span className="ao-strong">{a.name}</span><span className="ao-small ao-muted">{a.gov}</span></span>
              <span className="ao-row">
                <Button variant="plain" disabled={i === 0} onClick={() => { const n = [...areas]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setAreas(n); }} aria-label={tr('أعلى', 'Up')}>↑</Button>
                <Button variant="danger-plain" onClick={() => setAreas(areas.filter(x => x.area_id !== a.area_id))}>{tr('إزالة', 'Remove')}</Button>
              </span>
            </div>
          ))}
          <div className="ao-row" style={{ flexWrap: 'nowrap' }}>
            <Select value={addArea} onChange={e => setAddArea(e.currentTarget.value)} options={[{ value: '', label: tr('أضف منطقة', 'Add an area') }, ...available.map(a => ({ value: String(a.id), label: `${a.name_ar} · ${a.governorate_name_ar}` }))]} />
            <Button disabled={!addArea} onClick={() => { const a = allAreas.find(x => String(x.id) === addArea); setAreas([...areas, { area_id: a.id, name: a.name_ar, gov: a.governorate_name_ar }]); setAddArea(''); }}>{tr('إضافة', 'Add')}</Button>
          </div>
          <div className="ao-row ao-row--end">
            <Button variant="primary" busy={action.busy === 'a'} onClick={() => action.run('a', () => put(`/api/admin/routes/${routeId}/areas`, { areas: areas.map((a, i) => ({ area_id: a.area_id, stop_order: i + 1 })) }))}>{tr('حفظ المناطق', 'Save areas')}</Button>
          </div>
        </div>
      </Card>
    </div>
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
  async function load(g = gov) {
    setAreas(null);
    try { setAreas((await api('/api/admin/areas', { query: { governorate_id: g || undefined } })).areas || []); } catch { setAreas([]); }
  }
  useEffect(() => { api('/api/governorates').then(r => setGovs(r.governorates || [])).catch(() => {}); load(''); }, []);
  return (
    <div className="ao-stack" style={{ gap: '16px' }}>
      <div className="ao-row ao-row--between">
        <div style={{ minWidth: '220px', flex: '1 1 220px', maxWidth: '360px' }}>
          <Select value={gov} onChange={e => { setGov(e.currentTarget.value); load(e.currentTarget.value); }} aria-label={tr('المحافظة', 'Governorate')}
            options={[{ value: '', label: tr('كل المحافظات', 'All governorates') }, ...govs.map(g => ({ value: String(g.id), label: g.name_ar }))]} />
        </div>
        <Button variant="primary" onClick={() => setCreating(true)}>{tr('منطقة جديدة', 'New area')}</Button>
      </div>
      <Card flush>
        {!areas && <div style={{ padding: '16px' }}><Skeleton lines={4} /></div>}
        {areas && !areas.length && <Empty title={tr('لا توجد مناطق', 'No areas')} />}
        {areas && areas.length > 0 && (
          <table className="ao-table ao-table--cards">
            <thead><tr><th>{tr('المنطقة', 'Area')}</th><th>{tr('المحافظة', 'Governorate')}</th><th>{tr('النوع', 'Type')}</th></tr></thead>
            <tbody>{areas.map(a => (
              <tr key={a.id} style={{ cursor: 'default' }}>
                <td className="ao-td-primary"><span className="ao-strong">{a.name_ar}</span><span className="ao-muted ao-small">{a.name_en || ''}</span></td>
                <td data-label={tr('المحافظة', 'Governorate')}>{a.governorate_name_ar}</td>
                <td data-label={tr('النوع', 'Type')}>{a.area_type}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Card>
      {creating && <AreaCreate govs={govs} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); load(); }} />}
    </div>
  );
}

function AreaCreate({ govs, onClose, onCreated }) {
  const [f, setF] = useState({ governorate_id: '', name_ar: '', name_en: '', area_type: 'district' });
  const action = useAction();
  return (
    <Modal title={tr('منطقة جديدة', 'New area')} onClose={onClose} actions={<>
      <Button onClick={onClose}>{tr('رجوع', 'Back')}</Button>
      <Button variant="primary" busy={action.busy === 'c'} disabled={!f.governorate_id || !f.name_ar.trim()} onClick={async () => {
        const r = await action.run('c', () => post('/api/admin/areas', { ...f, governorate_id: Number(f.governorate_id) }), { success: tr('تمت إضافة المنطقة', 'Area added') });
        if (r?.area) onCreated();
      }}>{tr('إضافة', 'Add')}</Button>
    </>}>
      <div className="ao-stack">
        {action.error && <Alert tone="critical">{action.error}</Alert>}
        <Field label={tr('المحافظة', 'Governorate')}><Select value={f.governorate_id} onChange={e => setF({ ...f, governorate_id: e.currentTarget.value })} options={[{ value: '', label: tr('اختر', 'Choose') }, ...govs.map(g => ({ value: String(g.id), label: g.name_ar }))]} /></Field>
        <Field label={tr('الاسم بالعربية', 'Arabic name')}><Input value={f.name_ar} onInput={e => setF({ ...f, name_ar: e.currentTarget.value })} /></Field>
        <Field label={tr('الاسم بالإنجليزية', 'English name')}><Input value={f.name_en} onInput={e => setF({ ...f, name_en: e.currentTarget.value })} /></Field>
        <Field label={tr('النوع', 'Type')}><Select value={f.area_type} onChange={e => setF({ ...f, area_type: e.currentTarget.value })} options={[
          { value: 'city', label: tr('مدينة', 'City') }, { value: 'markaz', label: tr('مركز', 'Markaz') }, { value: 'district', label: tr('حي', 'District') }, { value: 'village', label: tr('قرية', 'Village') }]} /></Field>
      </div>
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
  return (
    <div className="ao-stack" style={{ gap: '16px' }}>
      <div style={{ maxWidth: '360px' }}>
        <Select value={routeId} onChange={e => pick(e.currentTarget.value)} aria-label={tr('الخط', 'Route')} options={routes.map(r => ({ value: String(r.id), label: `${r.code} · ${r.name_ar}` }))} />
      </div>
      {action.error && <Alert tone="critical">{action.error}</Alert>}
      {!days && <Card><Skeleton lines={6} /></Card>}
      {days && days.map(day => (
        <Card key={day.weekday}>
          <div className="ao-stack">
            <div className="ao-row ao-row--between">
              <span className="ao-strong">{wdName(day.weekday)}</span>
              <Switch checked={day.enabled} onChange={v => update(day.weekday, d => ({ ...d, enabled: v }))} label={day.enabled ? tr('يعمل', 'Running') : tr('لا يعمل', 'Off')} />
            </div>
            {day.enabled && (
              <>
                {day.slots.map((s, i) => (
                  <div key={i} style={{ display: 'grid', gap: '8px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 120px), 1fr))', alignItems: 'end' }}>
                    <Field label={tr('من', 'From')}><Input type="time" value={s.start_time} onInput={e => update(day.weekday, d => ({ ...d, slots: d.slots.map((x, j) => (j === i ? { ...x, start_time: e.currentTarget.value } : x)) }))} /></Field>
                    <Field label={tr('إلى', 'To')}><Input type="time" value={s.end_time} onInput={e => update(day.weekday, d => ({ ...d, slots: d.slots.map((x, j) => (j === i ? { ...x, end_time: e.currentTarget.value } : x)) }))} /></Field>
                    <Field label={tr('السعة (فارغ = الافتراضي)', 'Capacity (blank = default)')}><Input type="number" min="1" value={s.capacity_override} onInput={e => update(day.weekday, d => ({ ...d, slots: d.slots.map((x, j) => (j === i ? { ...x, capacity_override: e.currentTarget.value } : x)) }))} /></Field>
                    <Button variant="danger-plain" onClick={() => update(day.weekday, d => ({ ...d, slots: d.slots.filter((_, j) => j !== i) }))}>{tr('إزالة', 'Remove')}</Button>
                  </div>
                ))}
                <div><Button variant="plain" onClick={() => update(day.weekday, d => ({ ...d, slots: [...d.slots, { start_time: '09:00', end_time: '12:00', capacity_override: '' }] }))}>{tr('+ موعد', '+ Slot')}</Button></div>
              </>
            )}
          </div>
        </Card>
      ))}
      {days && (
        <div className="ao-row ao-row--end">
          <Button variant="primary" size="lg" busy={action.busy === 's'} onClick={() => action.run('s', () => put(`/api/admin/routes/${routeId}/schedule`, {
            days: days.map(d => ({ weekday: d.weekday, enabled: d.enabled, slots: d.enabled ? d.slots.map(s => ({ id: s.id, start_time: s.start_time, end_time: s.end_time, capacity_override: s.capacity_override === '' ? null : Number(s.capacity_override), active: true })) : d.slots.map(s => ({ id: s.id, start_time: s.start_time, end_time: s.end_time, capacity_override: s.capacity_override === '' ? null : Number(s.capacity_override), active: false })) })),
          }))}>{tr('حفظ المواعيد', 'Save schedule')}</Button>
        </div>
      )}
    </div>
  );
}
