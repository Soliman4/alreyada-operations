import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, orderNumericId, readValue } from '../lib/api.js';
import { tr, lang, formatDay, statusLabel, statusTone } from '../lib/i18n.js';
import { Notice, Loading, Row, Field, inputStyle } from './common.jsx';

function todayCairo() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}

// Capacity calendar: routes down the side, days across, fill per slot.
export function CalendarTab() {
  const [from, setFrom] = useState(todayCairo());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);

  async function load(start) {
    try { setError(''); setData(await api('/api/delivery/calendar', { query: { from: start, days: 7 } })); }
    catch (err) { setError(err.message); }
  }
  useEffect(() => { load(from); }, [from]);

  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));

  return (
    <s-section heading={tr('سعة التوصيل', 'Delivery capacity')}>
      <Row>
        <Row justify="flex-start">
          <s-button variant="secondary" onClick={() => setFrom(addDays(from, -7))}>{lang.value === 'ar' ? '→' : '←'}</s-button>
          <s-text emphasis="bold">{formatDay(days[0])} – {formatDay(days[6])}</s-text>
          <s-button variant="secondary" onClick={() => setFrom(addDays(from, 7))}>{lang.value === 'ar' ? '←' : '→'}</s-button>
        </Row>
        <s-button variant="tertiary" onClick={() => setFrom(todayCairo())}>{tr('اليوم', 'Today')}</s-button>
      </Row>
      <Notice error={error} />
      {!data && !error && <Loading />}
      {data && !data.routes.length && <s-banner tone="info">{tr('لا توجد خطوط نشطة بمواعيد.', 'No active routes with schedules.')}</s-banner>}
      {data && data.routes.length > 0 && (
        <div style={{ overflowX: 'auto', marginTop: '10px' }}>
          <table style={{ borderCollapse: 'collapse', minWidth: '760px', width: '100%', fontSize: '13px' }}>
            <thead>
              <tr>
                <th style={th}>{tr('الخط', 'Route')}</th>
                {days.map(d => <th key={d} style={th}>{formatDay(d)}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.routes.map(route => (
                <tr key={route.id}>
                  <td style={{ ...td, fontWeight: 600 }}>{route.code}<div style={{ fontWeight: 400, color: '#6d7175' }}>{route.name_ar}</div></td>
                  {days.map(d => {
                    const day = route.dates.find(x => x.date === d);
                    if (!day) return <td key={d} style={{ ...td, background: '#f4f6f8', color: '#8c9196' }}>{tr('لا يعمل', 'Off')}</td>;
                    return (
                      <td key={d} style={td}>
                        {day.slots.map(s => {
                          const pct = s.capacity ? Math.min(100, Math.round((s.booked / s.capacity) * 100)) : 0;
                          const color = pct >= 100 ? '#d72c0d' : pct >= 80 ? '#b98900' : '#008060';
                          const isSel = selected && selected.date === d && selected.routeId === route.id && selected.slotId === s.slotId;
                          return (
                            <button key={s.slotId} type="button" onClick={() => setSelected({ date: d, routeId: route.id, slotId: s.slotId, code: route.code, label: `${s.start}–${s.end}` })}
                              style={{ display: 'block', width: '100%', textAlign: 'start', font: 'inherit', background: isSel ? '#e4effa' : 'transparent', border: isSel ? '1px solid #2c6ecb' : '1px solid transparent', borderRadius: '6px', padding: '4px', cursor: 'pointer' }}>
                              <div>{s.start}–{s.end} · <strong>{s.booked}</strong>/{s.capacity}</div>
                              <div style={{ height: '6px', background: '#e1e3e5', borderRadius: '3px', overflow: 'hidden', marginTop: '3px' }}>
                                <div style={{ width: `${pct}%`, height: '100%', background: color }} />
                              </div>
                            </button>
                          );
                        })}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {selected && <BookingsList date={selected.date} routeId={selected.routeId} title={`${formatDay(selected.date)} · ${selected.code} · ${selected.label}`} />}
    </s-section>
  );
}

const th = { textAlign: 'start', padding: '8px', borderBottom: '1px solid #e1e3e5', background: '#f6f6f7', fontWeight: 600 };
const td = { padding: '6px 8px', borderBottom: '1px solid #f1f2f3', verticalAlign: 'top' };

export function BookingsList({ date, routeId, title }) {
  const location = useLocation();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setRows(null);
    api('/api/delivery/bookings', { query: { date, routeId } }).then(r => setRows(r.bookings || [])).catch(err => setError(err.message));
  }, [date, routeId]);
  return (
    <div style={{ marginTop: '12px', border: '1px solid #e1e3e5', borderRadius: '12px', padding: '12px' }}>
      {title && <s-heading>{title}</s-heading>}
      <Notice error={error} />
      {!rows && !error && <Loading />}
      {rows && !rows.length && <s-text color="subdued">{tr('لا توجد حجوزات.', 'No bookings.')}</s-text>}
      {rows && rows.map(b => (
        <div key={b.id} style={{ borderBottom: '1px solid #f1f2f3', padding: '6px 0' }}>
          <Row>
            <s-text>
              <strong>{b.order_name || `#${orderNumericId(b.shopify_order_id)}`}</strong> · {formatDay(b.delivery_date)} {b.start_time}–{b.end_time} · {b.route_code} · {b.area_name_ar}
            </s-text>
            <Row justify="flex-end">
              <s-badge tone={statusTone(b.fulfillment_status)}>{statusLabel(b.fulfillment_status)}</s-badge>
              <s-button variant="tertiary" onClick={() => location.route(`/orders/${orderNumericId(b.shopify_order_id)}`)}>{tr('فتح', 'Open')}</s-button>
            </Row>
          </Row>
        </div>
      ))}
    </div>
  );
}

export function BookingsTab() {
  const [date, setDate] = useState(todayCairo());
  const [routes, setRoutes] = useState([]);
  const [routeId, setRouteId] = useState('');
  useEffect(() => { api('/api/delivery/calendar', { query: { days: 1 } }).then(r => setRoutes(r.routes || [])).catch(() => {}); }, []);
  return (
    <s-section heading={tr('الحجوزات', 'Bookings')}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '10px' }}>
        <Field label={tr('التاريخ', 'Date')}><input type="date" style={inputStyle} value={date} onInput={e => setDate(e.currentTarget.value)} /></Field>
        <s-select label={tr('الخط', 'Route')} value={routeId} onChange={e => setRouteId(readValue(e))}>
          <s-option value="">{tr('كل الخطوط', 'All routes')}</s-option>
          {routes.map(r => <s-option key={r.id} value={String(r.id)}>{r.code}</s-option>)}
        </s-select>
      </div>
      <BookingsList date={date} routeId={routeId || undefined} />
    </s-section>
  );
}
