// Shared delivery-date picker for Local GDL and Express.
// Data comes from the existing Delivery Management configuration via
// /api/delivery/availability (route days, active slots, capacity, bookings).
import { useEffect, useMemo, useState } from 'preact/hooks';
import { api } from '../lib/api.js';
import { tr, ltr, lang } from '../lib/i18n.js';
import { Alert, Button, Field, Select, Skeleton, Textarea, Badge } from './kit.jsx';

const WEEKDAYS_AR = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ORDER = [6, 0, 1, 2, 3, 4, 5]; // Egyptian week starts Saturday

function addDays(iso, n) { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function dow(iso) { return new Date(`${iso}T00:00:00Z`).getUTCDay(); }
function dayLabel(iso, opts) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(lang.value === 'ar' ? 'ar-EG' : 'en-GB', { timeZone: 'UTC', ...opts });
}

// Merge every route's slots per date into one day map.
function buildDays(routes) {
  const map = new Map();
  for (const route of routes || []) {
    for (const d of route.dates || []) {
      if (!map.has(d.date)) map.set(d.date, []);
      for (const s of d.slots) map.get(d.date).push({ ...s, routeId: route.id, routeCode: route.code, routeName: lang.value === 'ar' ? route.name_ar : (route.name_en || route.name_ar) });
    }
  }
  for (const slots of map.values()) slots.sort((a, b) => a.start.localeCompare(b.start));
  return map;
}

function dayState(slots) {
  if (!slots || !slots.length) return 'closed';
  if (slots.some(s => s.status === 'available')) return 'open';
  if (slots.every(s => s.status === 'started')) return 'closed';
  return 'full';
}

export default function DeliveryPicker({ orderId, canBook, busy, onBook, current }) {
  const [avail, setAvail] = useState(null);
  const [areaId, setAreaId] = useState('');
  const [error, setError] = useState('');
  const [week, setWeek] = useState(0);
  const [date, setDate] = useState(null);
  const [slot, setSlot] = useState(null);
  const [notes, setNotes] = useState('');

  async function load(area) {
    try {
      setError(''); setSlot(null); setDate(null);
      setAvail(await api('/api/delivery/availability', { query: { orderId, areaId: area || undefined, days: 28 } }));
    } catch (err) { setError(err.message); }
  }
  useEffect(() => { load(''); }, [orderId]);

  const days = useMemo(() => buildDays(avail?.routes), [avail, lang.value]);
  const from = avail?.from;
  const weeks = useMemo(() => {
    if (!from) return [];
    const offset = ORDER.indexOf(dow(from));
    const start = addDays(from, -offset);
    const total = Math.ceil((offset + (avail?.days || 28)) / 7);
    return Array.from({ length: total }, (_, w) => Array.from({ length: 7 }, (_, i) => addDays(start, w * 7 + i)));
  }, [from, avail?.days]);

  // Pre-select the first open date.
  useEffect(() => {
    if (!avail || date) return;
    const first = [...days.keys()].sort().find(d => dayState(days.get(d)) === 'open');
    if (first) {
      setDate(first);
      const wi = weeks.findIndex(w => w.includes(first));
      if (wi >= 0) setWeek(wi);
    }
  }, [avail, days, weeks]);

  if (error) return <Alert tone="critical">{error}</Alert>;
  if (!avail) return <Skeleton lines={4} />;

  const needsArea = avail.needsArea || (avail.matched?.length > 1 && !areaId);
  const daySlots = date ? days.get(date) || [] : [];
  const state = date ? dayState(daySlots) : null;
  const names = lang.value === 'ar' ? WEEKDAYS_AR : WEEKDAYS_EN;

  return (
    <div className="ao-stack">
      {(needsArea || areaId) && (
        <Field label={tr('منطقة العميل', 'Customer area')} hint={avail.governorate
          ? `${tr('المحافظة', 'Governorate')}: ${avail.governorate.name_ar}`
          : tr('لم نتعرف على المحافظة من العنوان. اختر المنطقة يدوياً.', 'Governorate not recognised from the address. Choose the area.')}>
          <Select value={areaId} onChange={e => { setAreaId(e.currentTarget.value); if (e.currentTarget.value) load(e.currentTarget.value); }}
            options={[{ value: '', label: tr('اختر المنطقة', 'Choose area') }, ...(avail.areas || []).map(a => ({ value: String(a.id), label: a.name_en ? `${a.name_ar} · ${a.name_en}` : a.name_ar }))]} />
        </Field>
      )}

      {avail.area && (
        <div className="ao-row ao-small">
          <span className="ao-muted">{tr('المنطقة', 'Area')}:</span><span className="ao-strong">{avail.area.name_ar}</span>
          <span className="ao-muted">·</span><span>{avail.area.governorate_name_ar}</span>
          {(avail.routes || []).map(r => <Badge key={r.id} tone="info" plain>{r.code}</Badge>)}
        </div>
      )}
      {avail.area && !avail.routes?.length && <Alert tone="warning">{tr('لا يوجد خط توصيل نشط يخدم هذه المنطقة. راجع إعداد الخطوط.', 'No active route serves this area. Check the route setup.')}</Alert>}

      {!needsArea && avail.routes?.length > 0 && weeks.length > 0 && (
        <div>
          <div className="ao-cal__head">
            <Button icon="back" variant="plain" disabled={week === 0} onClick={() => setWeek(week - 1)} aria-label={tr('الأسبوع السابق', 'Previous week')} />
            <span className="ao-strong">{dayLabel(weeks[week][0], { day: 'numeric', month: 'short' })} – {dayLabel(weeks[week][6], { day: 'numeric', month: 'short' })}</span>
            <Button icon="chevron" variant="plain" disabled={week >= weeks.length - 1} onClick={() => setWeek(week + 1)} aria-label={tr('الأسبوع التالي', 'Next week')} />
          </div>
          <div className="ao-cal__grid" role="grid">
            {ORDER.map(d => <div key={d} className="ao-cal__dow">{names[d]}</div>)}
            {weeks[week].map(d => {
              const inRange = d >= from;
              const s = inRange ? dayState(days.get(d)) : 'closed';
              const left = (days.get(d) || []).filter(x => x.status === 'available').reduce((n, x) => n + x.remaining, 0);
              const passed = (days.get(d) || []).length > 0 && (days.get(d) || []).every(x => x.status === 'started');
              const note = !inRange ? '' : s === 'open' ? `${left} ${tr('متاح', 'left')}` : s === 'full' ? tr('مكتمل', 'Full') : passed ? tr('انتهى', 'Passed') : tr('لا يوجد', 'Closed');
              return (
                <button key={d} type="button" role="gridcell" aria-selected={date === d}
                  className={`ao-day is-${s} ${date === d ? 'is-selected' : ''} ${d === from ? 'is-today' : ''}`}
                  disabled={!inRange} onClick={() => { setDate(d); setSlot(null); }}>
                  <span className="ao-day__num">{dayLabel(d, { day: 'numeric' })}</span>
                  <span className="ao-day__note">{note}</span>
                </button>
              );
            })}
          </div>
          <div className="ao-legend">
            <span><i style={{ background: '#a7d8bd' }} />{tr('متاح', 'Available')}</span>
            <span><i style={{ background: '#f2c5c7' }} />{tr('مكتمل', 'Fully booked')}</span>
            <span><i style={{ background: '#e3e6eb' }} />{tr('لا يوجد توصيل', 'No delivery')}</span>
          </div>
        </div>
      )}

      {date && !needsArea && (
        <div className="ao-stack">
          <div className="ao-strong">{dayLabel(date, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          {state === 'closed' && (
            <Alert tone="info">{daySlots.length
              ? tr('مواعيد هذا اليوم بدأت بالفعل. اختر يوماً آخر.', 'Today\'s slots have already started. Choose another day.')
              : tr('لا يعمل خط التوصيل لهذه المنطقة في هذا اليوم.', 'The route for this area does not run on this day.')}</Alert>
          )}
          {state === 'full' && <Alert tone="warning">{tr('كل مواعيد هذا اليوم محجوزة بالكامل.', 'Every slot on this day is fully booked.')}</Alert>}
          {daySlots.length > 0 && (
            <div className="ao-slots">
              {daySlots.map(s => {
                const pct = s.capacity ? Math.round((s.booked / s.capacity) * 100) : 100;
                const selected = slot?.slotId === s.slotId && slot?.date === date;
                const reason = s.status === 'full' ? tr('مكتمل', 'Fully booked') : s.status === 'started' ? tr('بدأ بالفعل', 'Already started') : null;
                const isCurrent = current && current.delivery_date === date && Number(current.route_slot_id) === Number(s.slotId);
                return (
                  <button key={`${s.routeId}-${s.slotId}`} type="button" className={`ao-slot ${selected ? 'is-selected' : ''}`}
                    disabled={s.status !== 'available' || !canBook || isCurrent}
                    onClick={() => setSlot({ ...s, date })} aria-pressed={selected}>
                    <span className="ao-row ao-row--between"><span className="ao-slot__time" dir="ltr">{s.start}–{s.end}</span><span className="ao-badge ao-badge--plain">{s.routeCode}</span></span>
                    <span className="ao-meter"><i className={pct >= 100 ? 'is-full' : pct >= 75 ? 'is-warn' : ''} style={{ width: `${Math.min(100, pct)}%` }} /></span>
                    <span className="ao-small ao-muted">
                      {isCurrent ? tr('الموعد الحالي', 'Current booking') : reason || `${s.remaining} ${tr('من', 'of')} ${s.capacity} ${tr('متاح', 'left')}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {slot && (
        <>
          <Field label={tr('ملاحظات المكالمة (اختياري)', 'Call notes (optional)')}>
            <Textarea value={notes} onInput={e => setNotes(e.currentTarget.value)} placeholder={tr('مثال: العميل يفضل الاتصال قبل الوصول', 'e.g. customer prefers a call before arrival')} />
          </Field>
          <div className="ao-summary">
            <div>
              <div className="ao-small" style={{ opacity: .75 }}>{tr('موعد العميل', 'Customer\'s choice')}</div>
              <div className="ao-strong">{dayLabel(slot.date, { weekday: 'long', day: 'numeric', month: 'short' })} · {ltr(`${slot.start}–${slot.end}`)} · {slot.routeCode}</div>
            </div>
            <Button variant="primary" busy={busy} disabled={!canBook} onClick={() => onBook({ areaId: avail.area.id, slotId: slot.slotId, date: slot.date, notes, label: `${slot.date} ${slot.start}–${slot.end} ${slot.routeCode}` })}>
              {current ? tr('تأكيد الموعد الجديد', 'Confirm new slot') : tr('العميل وافق — احجز', 'Customer agreed — book')}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
