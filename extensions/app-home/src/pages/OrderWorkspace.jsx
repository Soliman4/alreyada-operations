import { useEffect, useRef, useState } from 'preact/hooks';
import { useRoute } from 'preact-iso';
import { api, post, orderGid, orderNumericId } from '../lib/api.js';
import {
  tr, ltr, formatDate, formatDay, formatMoney, typeLabel, typeLongLabel, statusLabel, statusTone, stageLabel,
  CONTACT_OUTCOMES, FULFILLMENT_TYPES, outcomeLabel, outcomeTone, paymentLabel, paymentTone,
  shopifyFulfillmentLabel, toDateTimeLocal, parseDate, nextStep, nextTone,
} from '../lib/i18n.js';
import {
  Page, Card, Button, Badge, Alert, Field, Input, Textarea, Select, Steps, Skeleton, Modal, Confirm, Icon, toast, useAction,
} from '../ui/kit.jsx';
import DeliveryPicker from '../ui/DeliveryPicker.jsx';

const PAID = ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'];
const CALENDAR = ['gdl', 'express'];

function todayCairo() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export default function OrderWorkspace() {
  const { params } = useRoute();
  const orderId = orderGid(params.id);
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const action = useAction();

  async function load() {
    try {
      setLoadError('');
      setData(await api('/api/orders/detail', { query: { orderId } }));
    } catch (err) {
      setLoadError(err.message);
    }
  }
  useEffect(() => { setData(null); load(); }, [orderId]);

  // Run an API action once, toast its result, then refresh the workspace.
  async function run(key, fn, opts) {
    const result = await action.run(key, fn, opts);
    if (result && !result.error) {
      if (result.result?.notice) toast(result.result.notice);
      if (result.sync?.result?.error) toast(tr('تم الحفظ. مزامنة Shopify ستُعاد تلقائياً.', 'Saved. The Shopify sync will retry automatically.'));
      await load();
    }
    return result;
  }

  if (!data) {
    return (
      <Page title={tr('الطلب', 'Order')} back="/orders">
        {loadError ? <Alert tone="critical">{loadError}</Alert> : <Card><Skeleton lines={5} /></Card>}
      </Page>
    );
  }

  const { order, workflow: w } = data;
  const perms = new Set(data.permissions || []);
  const assignment = data.assignment;
  const isSupervisor = perms.has('orders.reassign');
  const isSales = perms.has('orders.sales_update');
  const isWarehouse = perms.has('orders.inventory_update') && !perms.has('pickup.manage');
  const isBranch = perms.has('pickup.manage');
  const isShipping = perms.has('dispatch.manage');
  const canWork = isSales && (isSupervisor || assignment?.isAssignedToMe);
  const type = w?.fulfillment_type || null;
  const ctx = { data, order, w, perms, assignment, isSupervisor, isSales, isWarehouse, isBranch, isShipping, canWork, type, orderId, busy: action.busy, run };
  const customer = order.shippingAddress?.name || order.email || tr('عميل', 'Customer');

  return (
    <Page
      title={`${tr('الطلب', 'Order')} ${ltr(order.name)}`}
      subtitle={`⁨${customer}⁩ · ${formatDate(order.createdAt)}`}
      back="/orders"
      actions={<a className="ao-btn ao-btn--plain ao-hide-sm" href={`shopify://admin/orders/${orderNumericId(order.id)}`} target="_top"><Icon name="external" size={18} />{tr('في Shopify', 'In Shopify')}</a>}
    >
      <div className="ao-stack" style={{ gap: '16px' }}>
        <StatusStrip ctx={ctx} />
        {action.error && <Alert tone="critical">{action.error}</Alert>}
        <Problems ctx={ctx} />
        <div className="ao-grid-2">
          <div className="ao-stack" style={{ gap: '16px' }}>
            <NextAction ctx={ctx} />
            <Completed ctx={ctx} />
          </div>
          <div className="ao-stack" style={{ gap: '16px' }}>
            <CustomerPanel order={order} />
            <NotePanel ctx={ctx} />
            <TagsPanel ctx={ctx} />
            <TimelinePanel ctx={ctx} />
          </div>
        </div>
      </div>
    </Page>
  );
}

// ---------------------------------------------------------------------------
// Status strip: method, status, payment, owner, progress
// ---------------------------------------------------------------------------

function stepsFor(w, type) {
  const st = w?.fulfillment_status;
  const done = w?.stage === 'completed';
  const make = (labels, current) => labels.map((label, i) => ({ label, state: done || i < current ? 'done' : i === current ? 'current' : 'todo' }));
  if (type === 'pickup') {
    const idx = { pickup_branch_pending: 0, pickup_preparing: 1, pickup_ready: 2, pickup_collected: 3 }[st] ?? 0;
    return make([tr('الفرع', 'Branch'), tr('تأكيد المخزون والحجز', 'Confirm & reserve'), tr('جاهز للاستلام', 'Ready'), tr('تم الاستلام', 'Collected')], idx);
  }
  if (type === 'gdl' || type === 'express') {
    const stockDone = w?.stock_status === 'available';
    const map = type === 'gdl'
      ? { gdl_booking_pending: 1, gdl_booked: 2, gdl_delivered: 3, gdl_failed: 3 }
      : { express_pending: 1, express_scheduled: 2, express_ready: 3, express_delivered: 4, express_failed: 4 };
    const idx = stockDone ? (map[st] ?? 1) : 0;
    const labels = type === 'gdl'
      ? [tr('تأكيد المخزن', 'Warehouse'), tr('موعد التوصيل', 'Delivery date'), tr('مع Shipday', 'With Shipday'), tr('التسليم', 'Delivered')]
      : [tr('تأكيد المخزن', 'Warehouse'), tr('موعد التوصيل', 'Delivery date'), tr('مراجعة الشحن', 'Shipping review'), tr('مع السائق', 'With driver'), tr('التسليم', 'Delivered')];
    return make(labels, idx);
  }
  return make([tr('طريقة التسليم', 'Method'), tr('تأكيد المخزن', 'Warehouse'), tr('موعد / فرع', 'Date / branch')], 0);
}

function StatusStrip({ ctx }) {
  const { order, w, type, assignment, perms, isSupervisor, orderId, run, busy } = ctx;
  const [assignOpen, setAssignOpen] = useState(false);
  const statusText = nextStep(w);
  return (
    <Card>
      <div className="ao-stack">
        <div className="ao-row ao-row--between">
          <div className="ao-row">
            <Badge tone="info" plain>{type ? typeLongLabel(type) : tr('طريقة التسليم غير محددة', 'Method not set')}</Badge>
            <Badge tone={nextTone(w)}>{statusText}</Badge>
            <Badge tone={paymentTone(order.displayFinancialStatus)}>{paymentLabel(order.displayFinancialStatus)}</Badge>
            <span className="ao-hide-sm"><Badge plain>{shopifyFulfillmentLabel(order.displayFulfillmentStatus)}</Badge></span>
          </div>
          <div className="ao-row">
            <Icon name="team" size={18} />
            <span className="ao-small ao-muted">{tr('المسؤول', 'Owner')}:</span>
            <span className="ao-strong ao-small">{assignment ? (assignment.isAssignedToMe ? tr('أنت', 'You') : assignment.employee_name) : tr('غير مستلم', 'Unclaimed')}</span>
            {!assignment && perms.has('orders.claim') && (
              <Button variant="primary" busy={busy === 'claim'} onClick={() => run('claim', () => post('/api/orders/claim', { orderId }), { success: tr('تم استلام الطلب', 'Order claimed') })}>{tr('استلام', 'Claim')}</Button>
            )}
            {isSupervisor && <Button variant="plain" onClick={() => setAssignOpen(true)}>{assignment ? tr('إعادة تعيين', 'Reassign') : tr('تعيين', 'Assign')}</Button>}
          </div>
        </div>
        <Steps steps={stepsFor(w, type)} />
      </div>
      {assignOpen && <AssignModal ctx={ctx} onClose={() => setAssignOpen(false)} />}
    </Card>
  );
}

function AssignModal({ ctx, onClose }) {
  const [list, setList] = useState([]);
  const [value, setValue] = useState('');
  useEffect(() => { api('/api/orders/assignees').then(r => setList(r.employees || [])).catch(() => {}); }, []);
  return (
    <Modal title={tr('تعيين لموظف مبيعات', 'Assign to a Sales employee')} onClose={onClose} actions={<>
      <Button onClick={onClose}>{tr('رجوع', 'Back')}</Button>
      <Button variant="primary" disabled={!value} busy={ctx.busy === 'assign'} onClick={async () => {
        const r = await ctx.run('assign', () => post('/api/orders/assign', { orderId: ctx.orderId, employeeId: Number(value) }));
        if (!r?.error) onClose();
      }}>{tr('تعيين', 'Assign')}</Button>
    </>}>
      <Field label={tr('الموظف', 'Employee')}>
        <Select value={value} onChange={e => setValue(e.currentTarget.value)} options={[{ value: '', label: tr('اختر', 'Choose') }, ...list.map(e => ({ value: String(e.id), label: e.display_name }))]} />
      </Field>
    </Modal>
  );
}

function Problems({ ctx }) {
  const { order, w, type, data } = ctx;
  const issues = [];
  if (order.cancelledAt) issues.push(['critical', tr('هذا الطلب ملغي في Shopify.', 'This order is cancelled in Shopify.')]);
  if (type === 'pickup' && !PAID.includes(order.displayFinancialStatus) && w?.stage !== 'completed') issues.push(['warning', tr('الدفع غير مؤكد في Shopify. لن يُسلَّم الطلب قبل تأكيد الدفع أو موافقة مشرف.', 'Payment is not confirmed in Shopify. The order cannot be handed over until it is paid or a supervisor overrides.')]);
  if (w?.shipday_action && !w.shipday_action_done_at && w.stage !== 'completed' && w.stage !== 'cancelled') {
    issues.push(['warning', w.shipday_action === 'add'
      ? tr('قد لا يكون الطلب في Shipday لأن العميل اختار شحناً عند الدفع. يجب على فريق الشحن إضافته.', 'This order may be missing in Shipday (a shipping rate was chosen at checkout). The Shipping Team must add it.')
      : tr('قد يكون الطلب في Shipday رغم أنه لا يحتاج سائقاً. يجب على فريق الشحن حذفه.', 'This order may be in Shipday although it needs no driver. The Shipping Team must remove it.')]);
  }
  const booking = data.booking;
  if (booking && booking.status !== 'cancelled' && booking.delivery_date < todayCairo() && ['gdl_booked', 'express_scheduled', 'express_ready'].includes(w?.fulfillment_status)) {
    issues.push(['critical', tr('تاريخ التوصيل المحجوز مر بدون تسجيل نتيجة.', 'The booked delivery date has passed without a recorded outcome.')]);
  }
  for (const [channel, label] of [['shopify_tags', tr('الوسوم', 'tags')], ['shopify_note', tr('الملاحظة', 'note')], ['shopify_fulfillment', tr('التنفيذ', 'fulfillment')]]) {
    const s = data.sync?.[channel];
    if (s && ['failed', 'blocked', 'conflict'].includes(s.status)) issues.push(['critical', `${tr('مشكلة مزامنة Shopify', 'Shopify sync problem')}: ${label} — ${s.lastError || s.status}`]);
  }
  if (!issues.length) return null;
  return <div className="ao-stack">{issues.map(([tone, text], i) => <Alert key={i} tone={tone}>{text}</Alert>)}</div>;
}

// ---------------------------------------------------------------------------
// Next action (one primary task)
// ---------------------------------------------------------------------------

function NextAction({ ctx }) {
  const { w, type } = ctx;
  let body;
  let title;
  if (w?.stage === 'cancelled') { title = tr('الطلب ملغي', 'Order cancelled'); body = <CancelledTask ctx={ctx} />; }
  else if (w?.stage === 'completed') { title = tr('اكتمل الطلب', 'Order complete'); body = <DoneTask ctx={ctx} />; }
  else if (!type) { title = tr('حدد طريقة التسليم', 'Set the fulfillment method'); body = <MethodTask ctx={ctx} />; }
  else if (type === 'pickup') {
    const st = w.fulfillment_status;
    if (st === 'pickup_branch_pending') { title = tr('اختر فرع الاستلام', 'Choose the pickup branch'); body = <BranchTask ctx={ctx} />; }
    else if (st === 'pickup_preparing') { title = tr('أكّد المخزون واحجزه في الفرع', 'Confirm and reserve stock at the branch'); body = <BranchConfirmTask ctx={ctx} />; }
    else { title = tr('سلّم الطلب للعميل', 'Hand the order to the customer'); body = <HandoverTask ctx={ctx} />; }
  } else if (CALENDAR.includes(type)) {
    const st = w.fulfillment_status;
    if (w.stock_status !== 'available') { title = tr('تأكيد توفر المخزون', 'Confirm stock availability'); body = <WarehouseTask ctx={ctx} />; }
    else if (['gdl_booking_pending', 'express_pending'].includes(st)) { title = tr('تأكيد موعد التوصيل', 'Confirm Delivery Date'); body = <DateTask ctx={ctx} />; }
    else if (st === 'express_scheduled') { title = tr('مراجعة فريق الشحن وتعيين السائق', 'Shipping Team review and driver assignment'); body = <BookedTask ctx={ctx} />; }
    else if (['gdl_booked', 'express_ready'].includes(st)) { title = tr('متابعة التوصيل', 'Follow the delivery'); body = <BookedTask ctx={ctx} />; }
    else { title = statusLabel(st); body = <FailedTask ctx={ctx} />; }
  } else {
    title = typeLabel(type);
    body = <Alert tone="info">{tr('طريقة تسليم قديمة معزولة. تواصل مع المشرف لتغييرها.', 'Isolated legacy method. Ask a supervisor to change it.')}</Alert>;
  }
  return (
    <Card action className="ao-next">
      <div className="ao-stack">
        <div>
          <div className="ao-eyebrow">{tr('الخطوة التالية', 'Next step')}</div>
          <h2 style={{ margin: '4px 0 0', fontSize: '18px' }}>{title}</h2>
        </div>
        {body}
      </div>
    </Card>
  );
}

function Waiting({ children }) {
  return <Alert tone="info">{children}</Alert>;
}

function MethodTask({ ctx }) {
  const { data, isSales, canWork, isWarehouse, isBranch, isSupervisor, orderId, run, busy } = ctx;
  const suggested = data.suggestedType;
  const [type, setType] = useState(suggested || '');
  const allowed = canWork || isSupervisor || ((isWarehouse || isBranch) && true);
  return (
    <div className="ao-stack">
      <p className="ao-muted" style={{ margin: 0 }}>
        {suggested ? tr('اختار العميل عند الدفع:', 'Chosen by the customer at checkout:') : tr('لا يوجد ربط لسعر الشحن المختار. اختر مع العميل.', 'The checkout rate is not mapped. Choose with the customer.')}
        {suggested && <> <span className="ao-strong">{typeLongLabel(suggested)}</span></>}
      </p>
      <div className="ao-choice-grid">
        {FULFILLMENT_TYPES.map(t => (
          <button key={t.value} type="button" className={`ao-choice ${type === t.value ? 'is-selected' : ''}`} onClick={() => setType(t.value)} disabled={!allowed}>
            <span className="ao-strong">{tr(t.ar, t.en)}</span>
            <small>{tr(t.hint_ar, t.hint_en)}</small>
          </button>
        ))}
      </div>
      {!allowed && <Waiting>{isSales ? tr('استلم الطلب أولاً للعمل عليه.', 'Claim the order to work on it.') : tr('دورك يسمح بالعرض فقط.', 'Your role can view only.')}</Waiting>}
      <div className="ao-row ao-row--end">
        <Button variant="primary" disabled={!type || !allowed} busy={busy === 'type'} onClick={() => run('type', () => post('/api/orders/fulfillment/type', { orderId, type }))}>
          {tr('اعتماد طريقة التسليم', 'Use this method')}
        </Button>
      </div>
    </div>
  );
}

function WarehouseTask({ ctx }) {
  const { w, order, isWarehouse, isSupervisor, canWork, orderId, run, busy } = ctx;
  const [notes, setNotes] = useState(w?.stock_notes || '');
  const allowed = isWarehouse || isSupervisor || canWork;
  if (!allowed) {
    return <Waiting>{tr('بانتظار المخزن لتأكيد توفر المنتجات. سيفتح تقويم التوصيل بعد التأكيد.', 'Waiting for the warehouse to confirm availability. The delivery calendar opens after that.')}</Waiting>;
  }
  return (
    <div className="ao-stack">
      <p className="ao-muted" style={{ margin: 0 }}>{tr('راجع الكميات في مخزون Shopify. هذه الخطوة لا تغيّر المخزون.', 'Check the quantities in Shopify inventory. This step does not change inventory.')}</p>
      <div className="ao-list" style={{ border: '1px solid var(--c-line)', borderRadius: '10px' }}>
        {(order.lineItems?.nodes || []).map((li, i) => (
          <div key={i} className="ao-row ao-row--between" style={{ padding: '10px 14px', borderBlockStart: i ? '1px solid var(--c-line)' : 0 }}>
            <span>{li.title}</span><span className="ao-strong">× {li.quantity}</span>
          </div>
        ))}
      </div>
      {w?.stock_status === 'unavailable' && <Alert tone="warning">{tr('سُجل سابقاً أن المخزون غير متوفر.', 'Stock was previously recorded as unavailable.')}{w.stock_notes ? ` ${w.stock_notes}` : ''}</Alert>}
      <Field label={tr('ملاحظات المخزن (اختياري)', 'Warehouse notes (optional)')}><Textarea value={notes} onInput={e => setNotes(e.currentTarget.value)} /></Field>
      <div className="ao-row ao-row--end">
        <Button busy={busy === 'stock-no'} onClick={() => run('stock-no', () => post('/api/orders/workflow', { orderId, stockStatus: 'unavailable', stockNotes: notes }))}>{tr('غير متوفر', 'Not available')}</Button>
        <Button variant="primary" busy={busy === 'stock-yes'} onClick={() => run('stock-yes', () => post('/api/orders/workflow', { orderId, stockStatus: 'available', stockNotes: notes }), { success: tr('تم تأكيد المخزون. التقويم متاح للمبيعات الآن.', 'Stock confirmed. The calendar is now open for Sales.') })}>
          {tr('كل المنتجات متوفرة', 'All products available')}
        </Button>
      </div>
    </div>
  );
}

function DateTask({ ctx }) {
  const { w, order, canWork, isSupervisor, isShipping, perms, orderId, run, busy, assignment, isSales } = ctx;
  const canBook = perms.has('delivery.booking.manage') && (canWork || isSupervisor || isShipping);
  const phone = order.shippingAddress?.phone || order.phone;
  return (
    <div className="ao-stack">
      {w.stage === 'awaiting_callback' && w.callback_at && (
        <Alert tone={parseDate(w.callback_at) < new Date() ? 'critical' : 'warning'}>{tr('موعد معاودة الاتصال', 'Callback due')}: {formatDate(w.callback_at)}</Alert>
      )}
      {!canBook && (
        <Waiting>{isSales && !assignment ? tr('استلم الطلب لتتواصل مع العميل وتحجز الموعد.', 'Claim the order to contact the customer and book the date.') : tr('تحديد الموعد مسؤولية موظف المبيعات المسؤول.', 'The owning Sales employee confirms the date.')}</Waiting>
      )}
      <div className="ao-row">
        <Icon name="phone" size={18} />
        <span className="ao-strong ao-mono" dir="ltr">{phone || '—'}</span>
        {phone && <Button variant="plain" onClick={() => { try { navigator.clipboard.writeText(phone); toast(tr('تم النسخ', 'Copied')); } catch { /* ignore */ } }}>{tr('نسخ', 'Copy')}</Button>}
        <span className="ao-small ao-muted">{tr('المحاولات', 'Attempts')}: {w.contact_attempts || 0}</span>
      </div>
      <p className="ao-muted ao-small" style={{ margin: 0 }}>{tr('اعرض على العميل المواعيد المتاحة لمنطقته، ثم احجز الموعد الذي يختاره.', 'Offer the available dates for the customer\'s area, then book the one they choose.')}</p>
      <DeliveryPicker orderId={orderId} canBook={canBook} busy={busy === 'book'}
        onBook={sel => run('book', () => post('/api/orders/fulfillment/action', { orderId, action: 'book', areaId: sel.areaId, slotId: sel.slotId, date: sel.date, notes: sel.notes }), { success: tr('تم حجز الموعد وتحديث Shopify', 'Slot booked and Shopify updated') })} />
      {(canWork || isSupervisor) && <ContactOutcomes ctx={ctx} />}
    </div>
  );
}

// Phase 2 outcomes when the customer could not confirm a date.
function ContactOutcomes({ ctx }) {
  const { orderId, run, busy } = ctx;
  const [outcome, setOutcome] = useState('');
  const [notes, setNotes] = useState('');
  const [callbackAt, setCallbackAt] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const options = CONTACT_OUTCOMES.filter(o => o.value !== 'customer_confirmed');
  const needsNotes = ['needs_modification', 'customer_cancelled'].includes(outcome);
  async function save() {
    const iso = callbackAt ? new Date(callbackAt).toISOString() : null;
    const r = await run('contact', () => post('/api/orders/workflow/contact', { orderId, outcome, notes, callbackAt: iso }), { success: tr('تم حفظ نتيجة المكالمة', 'Call result saved') });
    if (!r?.error) { setOutcome(''); setNotes(''); setCallbackAt(''); }
  }
  return (
    <details className="ao-details" style={{ border: '1px solid var(--c-line)', borderRadius: '10px' }}>
      <summary>{tr('لم يتم التأكيد مع العميل؟', 'Could not confirm with the customer?')}</summary>
      <div className="ao-stack">
        <div className="ao-choice-grid">
          {options.map(o => (
            <button key={o.value} type="button" className={`ao-choice ${outcome === o.value ? 'is-selected' : ''}`} onClick={() => setOutcome(o.value)}>
              <span className="ao-strong">{tr(o.ar, o.en)}</span>
            </button>
          ))}
        </div>
        {['no_answer', 'callback', 'needs_modification'].includes(outcome) && (
          <Field label={outcome === 'callback' ? tr('موعد معاودة الاتصال (مطلوب)', 'Callback time (required)') : tr('موعد معاودة الاتصال (اختياري)', 'Callback time (optional)')}>
            <Input type="datetime-local" value={callbackAt} min={toDateTimeLocal(new Date().toISOString())} onInput={e => setCallbackAt(e.currentTarget.value)} />
          </Field>
        )}
        {outcome && <Field label={needsNotes ? tr('ملاحظات (مطلوبة)', 'Notes (required)') : tr('ملاحظات (اختياري)', 'Notes (optional)')}><Textarea value={notes} onInput={e => setNotes(e.currentTarget.value)} /></Field>}
        <div className="ao-row ao-row--end">
          <Button variant={outcome === 'customer_cancelled' ? 'critical' : 'primary'} busy={busy === 'contact'}
            disabled={!outcome || (outcome === 'callback' && !callbackAt) || (needsNotes && !notes.trim())}
            onClick={() => (outcome === 'customer_cancelled' ? setConfirmCancel(true) : save())}>
            {tr('حفظ النتيجة', 'Save result')}
          </Button>
        </div>
      </div>
      {confirmCancel && (
        <Confirm title={tr('تأكيد إلغاء العميل', 'Confirm customer cancellation')} tone="critical" confirmLabel={tr('تأكيد الإلغاء', 'Confirm cancellation')}
          message={tr('سيُحرر أي موعد محجوز وتُزال وسوم التطبيق من Shopify. لا يتم إلغاء الطلب في Shopify.', 'Any booked slot is released and the app\'s Shopify tags are removed. The Shopify order itself is not cancelled.')}
          onConfirm={save} onClose={() => setConfirmCancel(false)} />
      )}
    </details>
  );
}

function BookedTask({ ctx }) {
  const { w, data, type, perms, canWork, isSupervisor, isShipping, orderId, run, busy } = ctx;
  const [rebook, setRebook] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const booking = data.booking;
  const canBook = perms.has('delivery.booking.manage') && (canWork || isSupervisor || isShipping);
  const act = (key, extra = {}) => run(key, () => post('/api/orders/fulfillment/action', { orderId, action: key, ...extra }));
  const st = w.fulfillment_status;
  const shipdayPending = w.shipday_action && !w.shipday_action_done_at;
  return (
    <div className="ao-stack">
      {booking && (
        <div className="ao-row ao-row--between" style={{ padding: '12px 14px', borderRadius: '10px', background: 'var(--c-success-soft)' }}>
          <div>
            <div className="ao-small ao-muted">{tr('موعد التوصيل', 'Delivery slot')}</div>
            <div className="ao-strong">{formatDay(booking.delivery_date)} · {ltr(`${booking.start_time}–${booking.end_time}`)}</div>
            <div className="ao-small">{booking.route_code} · {booking.area_name_ar}</div>
          </div>
          <Icon name="calendar" />
        </div>
      )}
      {st === 'gdl_booked' && <p className="ao-muted ao-small" style={{ margin: 0 }}>{tr('السائقون والتوزيع في Shipday. يتابع فريق الشحن التنفيذ هناك.', 'Drivers and dispatch are in Shipday. The Shipping Team follows the run there.')}</p>}
      {st === 'express_scheduled' && !isShipping && <Waiting>{tr('بانتظار فريق الشحن لمراجعة الطلب وتعيين السائق في Shipday.', 'Waiting for the Shipping Team to review and assign a Shipday driver.')}</Waiting>}

      {st === 'express_scheduled' && isShipping && (
        <div className="ao-stack">
          {shipdayPending && (
            <Alert tone="warning" action={<Button busy={busy === 'shipday_done'} onClick={() => act('shipday_done')}>{tr('تمت الإضافة', 'Added')}</Button>}>
              {tr('أضف الطلب في Shipday أولاً، ثم أكّد هنا.', 'Add the order in Shipday first, then confirm here.')}
            </Alert>
          )}
          <div className="ao-row ao-row--end">
            <Button variant="primary" size="lg" disabled={shipdayPending} busy={busy === 'assign_shipday'} onClick={() => act('assign_shipday')}>{tr('تم تعيين السائق في Shipday', 'Driver assigned in Shipday')}</Button>
          </div>
        </div>
      )}

      {['gdl_booked', 'express_ready'].includes(st) && (isShipping || isSupervisor) && (
        <div className="ao-row ao-row--end">
          <Button variant="danger-plain" onClick={() => setConfirm('fail')}>{type === 'express' ? tr('مرتجع / تعذر', 'Returned / failed') : tr('تعذر التسليم', 'Delivery failed')}</Button>
          <Button variant="primary" onClick={() => setConfirm('delivered')}>{tr('تم التسليم', 'Delivered')}</Button>
        </div>
      )}

      {['gdl_booked', 'express_scheduled'].includes(st) && canBook && (
        <div className="ao-row">
          <Button variant="plain" onClick={() => setRebook(!rebook)}>{rebook ? tr('إخفاء التقويم', 'Hide calendar') : tr('تغيير الموعد', 'Reschedule')}</Button>
          <Button variant="danger-plain" onClick={() => setConfirm('cancel_booking')}>{tr('إلغاء الحجز', 'Cancel booking')}</Button>
        </div>
      )}
      {rebook && (
        <DeliveryPicker orderId={orderId} canBook={canBook} busy={busy === 'book'} current={booking}
          onBook={async sel => { const r = await run('book', () => post('/api/orders/fulfillment/action', { orderId, action: 'book', ...sel })); if (!r?.error) setRebook(false); }} />
      )}

      {confirm === 'delivered' && <Confirm title={tr('تأكيد التسليم', 'Confirm delivery')} confirmLabel={tr('تم التسليم', 'Delivered')} message={tr('سيتم إغلاق الطلب كمسلَّم.', 'The order will be closed as delivered.')} onConfirm={() => act('mark_delivered')} onClose={() => setConfirm(null)} />}
      {confirm === 'fail' && <Confirm title={tr('تسجيل تعذر التسليم', 'Record a failed delivery')} tone="critical" confirmLabel={tr('تسجيل', 'Record')} reasonLabel={tr('السبب (مطلوب)', 'Reason (required)')} onConfirm={reason => act('mark_failed', { reason })} onClose={() => setConfirm(null)} />}
      {confirm === 'cancel_booking' && <Confirm title={tr('إلغاء الحجز', 'Cancel booking')} tone="critical" confirmLabel={tr('إلغاء الحجز', 'Cancel booking')} message={tr('سيتم تحرير السعة وإزالة وسم التاريخ.', 'Capacity is released and the date tag removed.')} reasonLabel={tr('السبب (مطلوب)', 'Reason (required)')} onConfirm={reason => act('cancel_booking', { reason })} onClose={() => setConfirm(null)} />}
      <MethodFooter ctx={ctx} />
    </div>
  );
}

function FailedTask({ ctx }) {
  return (
    <div className="ao-stack">
      <Alert tone="critical">{tr('سُجل تعذر التسليم. لإعادة المحاولة يغيّر المشرف طريقة التسليم أو يعيد الحجز.', 'A failed delivery was recorded. A supervisor can change the method to arrange it again.')}</Alert>
      <MethodFooter ctx={ctx} />
    </div>
  );
}

// ---- POS branch pickup -------------------------------------------------------

function useBranches() {
  const [branches, setBranches] = useState(null);
  useEffect(() => { api('/api/branches').then(r => setBranches((r.branches || []).filter(b => b.pickup_enabled))).catch(() => setBranches([])); }, []);
  return branches;
}

function BranchTask({ ctx }) {
  const { data, w, canWork, isSupervisor, isBranch, isWarehouse, orderId, run, busy } = ctx;
  const branches = useBranches();
  const [branchId, setBranchId] = useState(w.pickup_location_id || data.suggestedBranchId || '');
  const [stock, setStock] = useState({});
  const allowed = canWork || isSupervisor || isBranch || isWarehouse;
  async function check(id) {
    setStock(s => ({ ...s, [id]: 'loading' }));
    try {
      const r = await api('/api/orders/fulfillment/stock', { query: { orderId, locationId: id } });
      setStock(s => ({ ...s, [id]: r }));
    } catch (err) { setStock(s => ({ ...s, [id]: { error: err.message } })); }
  }
  if (!branches) return <Skeleton lines={3} />;
  if (!branches.length) return <Alert tone="warning">{tr('لا توجد فروع مفعّلة للاستلام. فعّلها من الإعدادات.', 'No pickup branches are enabled. Enable them in Settings.')}</Alert>;
  return (
    <div className="ao-stack">
      {data.suggestedBranchId && <p className="ao-muted ao-small" style={{ margin: 0 }}>{tr('الفرع المختار عند الدفع مُحدد مسبقاً.', 'The branch chosen at checkout is preselected.')}</p>}
      <div className="ao-choice-grid">
        {branches.map(b => {
          const s = stock[b.location_id];
          return (
            <button key={b.location_id} type="button" className={`ao-choice ${branchId === b.location_id ? 'is-selected' : ''}`} disabled={!allowed}
              onClick={() => { setBranchId(b.location_id); if (!s) check(b.location_id); }}>
              <span className="ao-row"><Icon name="store" size={18} /><span className="ao-strong">{b.location_name}</span></span>
              <small>{s === 'loading' ? tr('جاري فحص المخزون...', 'Checking stock...')
                : s?.error ? s.error
                  : s ? (s.allAvailable ? tr('المخزون متوفر', 'In stock') : tr('المخزون غير كافٍ', 'Not enough stock'))
                    : tr('اضغط لفحص المخزون', 'Tap to check stock')}</small>
            </button>
          );
        })}
      </div>
      <div className="ao-row ao-row--end">
        <Button variant="primary" disabled={!branchId || !allowed} busy={busy === 'set_branch'} onClick={() => run('set_branch', () => post('/api/orders/fulfillment/action', { orderId, action: 'set_branch', locationId: branchId }))}>
          {tr('اعتماد الفرع', 'Use this branch')}
        </Button>
      </div>
      <MethodFooter ctx={ctx} />
    </div>
  );
}

function BranchConfirmTask({ ctx }) {
  const { data, w, isBranch, isWarehouse, isSupervisor, orderId, run, busy, order } = ctx;
  const branchName = data.branch?.location_name || '';
  const myBranch = data.me?.branchLocationId && data.me.branchLocationId === w.pickup_location_id;
  const canConfirm = isSupervisor || isWarehouse || (isBranch && myBranch);
  const [shortages, setShortages] = useState(null);
  const [changing, setChanging] = useState(false);
  async function confirm() {
    setShortages(null);
    try {
      const r = await post('/api/orders/fulfillment/action', { orderId, action: 'mark_ready' });
      toast(r.message);
      if (r.result?.notice) toast(r.result.notice);
      await ctx.run('reload', async () => ({ message: r.message }), { success: false });
    } catch (err) {
      if (err.code === 'insufficient_stock') setShortages(err.body?.shortages || []);
      else toast(err.message);
    }
  }
  if (changing) return <BranchTask ctx={{ ...ctx, w: { ...w } }} />;
  return (
    <div className="ao-stack">
      <div className="ao-row"><Icon name="store" /><span className="ao-strong">{branchName}</span></div>
      <p className="ao-muted ao-small" style={{ margin: 0 }}>{tr('سيتم فحص المخزون في هذا الفرع، ثم حجز الكمية للطلب في Shopify، وإبلاغ العميل أن الطلب جاهز.', 'Stock is checked at this branch, reserved for the order in Shopify, and the customer is told the order is ready.')}</p>
      <div className="ao-list" style={{ border: '1px solid var(--c-line)', borderRadius: '10px' }}>
        {(order.lineItems?.nodes || []).map((li, i) => (
          <div key={i} className="ao-row ao-row--between" style={{ padding: '10px 14px', borderBlockStart: i ? '1px solid var(--c-line)' : 0 }}><span>{li.title}</span><span className="ao-strong">× {li.quantity}</span></div>
        ))}
      </div>
      {shortages && (
        <Alert tone="critical" title={tr('المخزون غير كافٍ في هذا الفرع', 'Not enough stock at this branch')}>
          {shortages.map((s, i) => <div key={i}>{s.title}: {tr('مطلوب', 'need')} {s.needed}, {tr('متاح', 'available')} {s.available}</div>)}
          <div>{tr('اطلب تحويلاً أو اختر فرعاً آخر.', 'Request a transfer or choose another branch.')}</div>
        </Alert>
      )}
      {!canConfirm && <Waiting>{tr('بانتظار موظفي الفرع أو المخزن لتأكيد المخزون.', 'Waiting for the branch or warehouse to confirm stock.')}</Waiting>}
      <div className="ao-row ao-row--end">
        {(ctx.canWork || isSupervisor) && <Button variant="plain" onClick={() => setChanging(true)}>{tr('تغيير الفرع', 'Change branch')}</Button>}
        <Button variant="primary" size="lg" disabled={!canConfirm} busy={busy === 'reload'} onClick={confirm}>{tr('المخزون متوفر — احجز وأبلغ العميل', 'In stock — reserve and notify')}</Button>
      </div>
      <MethodFooter ctx={ctx} />
    </div>
  );
}

function HandoverTask({ ctx }) {
  const { data, w, order, isBranch, isSupervisor, orderId, run, busy } = ctx;
  const [scan, setScan] = useState('');
  const [confirm, setConfirm] = useState(false);
  const ref = useRef(null);
  const myBranch = data.me?.branchLocationId && data.me.branchLocationId === w.pickup_location_id;
  const canHand = isSupervisor || (isBranch && myBranch);
  const paid = PAID.includes(order.displayFinancialStatus);
  const matches = scan.trim().replace(/^#/, '') === String(order.name).replace(/^#/, '');
  useEffect(() => { if (canHand) ref.current?.focus(); }, [canHand]);
  return (
    <div className="ao-stack">
      <div className="ao-row"><Icon name="store" /><span className="ao-strong">{data.branch?.location_name}</span><Badge tone="success">{tr('جاهز للاستلام', 'Ready for pickup')}</Badge></div>
      {!canHand && <Waiting>{tr('التسليم يتم بواسطة موظفي هذا الفرع.', 'Handover is done by this branch\'s staff.')}</Waiting>}
      <Field label={tr('امسح باركود الطلب أو اكتب رقمه', 'Scan the order barcode or type the number')} hint={tr('ماسح USB/Bluetooth يكتب الرقم تلقائياً.', 'A USB/Bluetooth scanner types the number automatically.')}>
        <input ref={ref} className="ao-input ao-input--scan" inputMode="numeric" autoComplete="off" value={scan} placeholder={order.name} disabled={!canHand}
          onInput={e => setScan(e.currentTarget.value)} onKeyDown={e => { if (e.key === 'Enter' && matches) setConfirm(true); }} />
      </Field>
      {scan && !matches && <Alert tone="critical">{tr('الرقم لا يطابق هذا الطلب.', 'The number does not match this order.')}</Alert>}
      {!paid && !isSupervisor && <Alert tone="warning">{tr('الدفع غير مؤكد. اطلب من المشرف التجاوز بعد تحصيل الدفع.', 'Payment not confirmed. Ask a supervisor to override after collecting payment.')}</Alert>}
      <Button variant="primary" size="lg" block disabled={!canHand || !matches || (!paid && !isSupervisor)} onClick={() => setConfirm(true)}>
        <Icon name="check" />{tr('تأكيد استلام العميل', 'Confirm customer collected')}
      </Button>
      {confirm && (
        <Confirm
          title={tr('تأكيد الاستلام', 'Confirm collection')}
          confirmLabel={tr('تم الاستلام', 'Collected')}
          message={paid
            ? tr('سيُنفَّذ الطلب في Shopify من مخزون هذا الفرع. لا يُرسل بريد الشحن.', 'The order is fulfilled in Shopify from this branch\'s stock. No shipping email is sent.')
            : tr('الطلب غير مدفوع. التجاوز يُسجل باسمك مع السبب.', 'The order is unpaid. The override is recorded under your name with the reason.')}
          reasonLabel={!paid ? tr('سبب تجاوز الدفع (مطلوب)', 'Payment override reason (required)') : null}
          onConfirm={reason => run('handover', () => post('/api/orders/fulfillment/action', { orderId, action: 'handover', scannedName: scan, overrideReason: !paid ? reason : undefined }), { success: tr('تم تسجيل الاستلام', 'Collection recorded') })}
          onClose={() => setConfirm(false)} />
      )}
    </div>
  );
}

// ---- Change method / late cancellation --------------------------------------

function MethodFooter({ ctx }) {
  const { w, canWork, isSupervisor, orderId, run, type } = ctx;
  const [mode, setMode] = useState(null);
  const [newType, setNewType] = useState('');
  const [reason, setReason] = useState('');
  if (!(canWork || isSupervisor)) return null;
  return (
    <div className="ao-row" style={{ borderBlockStart: '1px solid var(--c-line)', paddingBlockStart: '12px' }}>
      <Button variant="plain" onClick={() => setMode('type')}>{tr('تغيير طريقة التسليم', 'Change method')}</Button>
      <Button variant="danger-plain" onClick={() => setMode('cancel')}>{tr('العميل ألغى', 'Customer cancelled')}</Button>
      {mode === 'type' && (
        <Modal title={tr('تغيير طريقة التسليم', 'Change fulfillment method')} onClose={() => setMode(null)} actions={<>
          <Button onClick={() => setMode(null)}>{tr('رجوع', 'Back')}</Button>
          <Button variant="primary" disabled={!newType || !reason.trim()} busy={ctx.busy === 'type'} onClick={async () => {
            const r = await run('type', () => post('/api/orders/fulfillment/type', { orderId, type: newType, reason }));
            if (!r?.error) setMode(null);
          }}>{tr('حفظ', 'Save')}</Button>
        </>}>
          <div className="ao-stack">
            <div className="ao-choice-grid">
              {FULFILLMENT_TYPES.filter(t => t.value !== type).map(t => (
                <button key={t.value} type="button" className={`ao-choice ${newType === t.value ? 'is-selected' : ''}`} onClick={() => setNewType(t.value)}>
                  <span className="ao-strong">{tr(t.ar, t.en)}</span><small>{tr(t.hint_ar, t.hint_en)}</small>
                </button>
              ))}
            </div>
            <Field label={tr('السبب (مطلوب)', 'Reason (required)')}><Textarea value={reason} onInput={e => setReason(e.currentTarget.value)} /></Field>
            {CALENDAR.includes(type) && w?.fulfillment_status?.endsWith('booked') && <Alert tone="info">{tr('سيُلغى الحجز الحالي وتُحرر السعة.', 'The current booking is cancelled and its capacity released.')}</Alert>}
          </div>
        </Modal>
      )}
      {mode === 'cancel' && (
        <Confirm title={tr('العميل ألغى الطلب', 'Customer cancelled the order')} tone="critical" confirmLabel={tr('تأكيد الإلغاء', 'Confirm cancellation')}
          message={tr('سيُحرر أي حجز وتُزال وسوم التطبيق. الطلب في Shopify لا يُلغى تلقائياً.', 'Any booking is released and the app tags removed. The Shopify order is not cancelled automatically.')}
          reasonLabel={tr('السبب (مطلوب)', 'Reason (required)')}
          onConfirm={notes => run('contact', () => post('/api/orders/workflow/contact', { orderId, outcome: 'customer_cancelled', notes }))}
          onClose={() => setMode(null)} />
      )}
    </div>
  );
}

function CancelledTask({ ctx }) {
  const { w, canWork, isSupervisor, orderId, run, busy } = ctx;
  return (
    <div className="ao-stack">
      <Alert tone="critical">{w.contact_notes || tr('ألغى العميل الطلب.', 'The customer cancelled.')}</Alert>
      {(canWork || isSupervisor) && w.stock_status === 'available' && (
        <div className="ao-row ao-row--end">
          <Button busy={busy === 'reopen'} onClick={() => run('reopen', () => post('/api/orders/workflow/contact', { orderId, outcome: 'customer_confirmed', notes: 'Customer changed their mind' }))}>{tr('العميل تراجع عن الإلغاء', 'Customer changed their mind')}</Button>
        </div>
      )}
    </div>
  );
}

function DoneTask({ ctx }) {
  const { w, data } = ctx;
  return (
    <div className="ao-stack">
      <div className="ao-row"><Icon name="check" /><span className="ao-strong">{statusLabel(w.fulfillment_status)}</span></div>
      {w.collected_at && <div className="ao-small ao-muted">{tr('وقت الاستلام', 'Collected at')}: {formatDate(w.collected_at)}</div>}
      {w.payment_override_reason && <Alert tone="warning">{tr('تجاوز الدفع بواسطة مشرف', 'Payment override by a supervisor')}: {w.payment_override_reason}</Alert>}
      {data.sync?.shopify_fulfillment && <SyncLine s={data.sync.shopify_fulfillment} label={tr('تنفيذ Shopify', 'Shopify fulfillment')} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Completed steps (compact)
// ---------------------------------------------------------------------------

function Completed({ ctx }) {
  const { w, data, type } = ctx;
  if (!w) return null;
  const rows = [];
  if (type) rows.push([tr('طريقة التسليم', 'Method'), typeLongLabel(type), w.fulfillment_type_source === 'checkout' ? tr('من الدفع', 'from checkout') : '']);
  if (w.stock_checked_at && w.stock_status === 'available') rows.push([tr('المخزون', 'Stock'), tr('متوفر', 'Available'), `${w.stock_checked_by_name || ''} · ${formatDate(w.stock_checked_at)}`]);
  if (w.last_contacted_at) rows.push([tr('العميل', 'Customer'), outcomeLabel(w.contact_status), `${w.last_contacted_by_name || ''} · ${formatDate(w.last_contacted_at)}`]);
  if (data.branch && type === 'pickup') rows.push([tr('الفرع', 'Branch'), data.branch.location_name, w.pickup_ready_at ? `${tr('جاهز', 'ready')} ${formatDate(w.pickup_ready_at)}` : '']);
  if (data.booking && data.booking.status !== 'cancelled') rows.push([tr('الموعد', 'Slot'), `${formatDay(data.booking.delivery_date)} ${ltr(`${data.booking.start_time}–${data.booking.end_time}`)}`, data.booking.route_code]);
  if (!rows.length) return null;
  return (
    <Card title={tr('ما تم إنجازه', 'Done so far')} flush>
      <div className="ao-list">
        {rows.map(([k, v, meta], i) => (
          <div key={i} className="ao-row ao-row--between" style={{ padding: '10px 16px', borderBlockStart: i ? '1px solid var(--c-line)' : 0 }}>
            <span className="ao-row"><span style={{ color: 'var(--c-success)' }}><Icon name="check" size={16} /></span><span className="ao-muted ao-small">{k}</span><span className="ao-strong">{v}</span></span>
            <span className="ao-small ao-muted">{meta}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Reference panels
// ---------------------------------------------------------------------------

function Panel({ title, children, defaultOpen = true }) {
  return (
    <section className="ao-card">
      <details className="ao-details" open={defaultOpen}>
        <summary>{title}</summary>
        <div>{children}</div>
      </details>
    </section>
  );
}

function CustomerPanel({ order }) {
  const a = order.shippingAddress;
  return (
    <Panel title={tr('العميل والمنتجات', 'Customer and items')}>
      <dl className="ao-kv">
        <dt>{tr('الاسم', 'Name')}</dt><dd>{a?.name || '—'}</dd>
        <dt>{tr('الهاتف', 'Phone')}</dt><dd className="ao-mono"><bdi dir="ltr">{a?.phone || order.phone || '—'}</bdi></dd>
        <dt>{tr('العنوان', 'Address')}</dt><dd>{[a?.address1, a?.address2, a?.city, a?.province].filter(Boolean).join('، ') || '—'}</dd>
        <dt>{tr('الشحن عند الدفع', 'Checkout rate')}</dt><dd>{order.shippingLines?.nodes?.[0]?.title || '—'}</dd>
      </dl>
      <hr className="ao-divider" />
      <div className="ao-stack" style={{ gap: '6px' }}>
        {(order.lineItems?.nodes || []).map((li, i) => (
          <div key={i} className="ao-row ao-row--between"><span>{li.title} <span className="ao-muted">× {li.quantity}</span></span><span className="ao-small ao-muted ao-mono">{li.sku || ''}</span></div>
        ))}
        <div className="ao-row ao-row--between ao-strong"><span>{tr('الإجمالي', 'Total')}</span><span>{formatMoney(order.totalPriceSet?.shopMoney)}</span></div>
      </div>
    </Panel>
  );
}

function SyncLine({ s, label }) {
  const map = {
    synced: ['success', tr('متزامن مع Shopify', 'In sync with Shopify')],
    preview: ['warning', tr('معاينة — لم يُكتب في Shopify', 'Preview — not written to Shopify')],
    pending: ['warning', tr('قيد المزامنة', 'Syncing')],
    failed: ['critical', tr('فشلت، ستُعاد تلقائياً', 'Failed, retrying')],
    blocked: ['critical', tr('بانتظار صلاحية Shopify', 'Waiting for Shopify permission')],
    conflict: ['critical', tr('تعارض: تغيّر في Shopify', 'Conflict: changed in Shopify')],
  };
  const [tone, text] = map[s.status] || ['neutral', s.status];
  return <div className="ao-row ao-row--between ao-small" style={{ marginBlockStart: '8px' }}><span className="ao-muted">{label}</span><Badge tone={tone}>{text}</Badge></div>;
}

function NotePanel({ ctx }) {
  const { order, data, orderId } = ctx;
  const [editing, setEditing] = useState(false);
  const [base, setBase] = useState('');
  const [text, setText] = useState('');
  const [conflictNote, setConflictNote] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function start() {
    try { setErr(''); const r = await api('/api/orders/note', { query: { orderId } }); setBase(r.note || ''); setText(r.note || ''); setEditing(true); }
    catch (e) { setErr(e.message); }
  }
  async function save() {
    if (busy) return;
    setBusy(true); setErr('');
    try {
      const r = await post('/api/orders/note', { orderId, baseNote: base, note: text, confirmClear });
      toast(r.message); setEditing(false); setConfirmClear(false);
      await ctx.run('note', async () => ({}), { success: false });
    } catch (e) {
      if (e.code === 'conflict') { setConflictNote(e.body?.current ?? ''); setErr(e.message); }
      else if (e.code === 'confirm_clear') { setConfirmClear(true); setErr(tr('اضغط حفظ مرة أخرى لتأكيد مسح الملاحظة.', 'Press save again to confirm clearing the note.')); }
      else setErr(e.message);
    } finally { setBusy(false); }
  }
  return (
    <Panel title={tr('ملاحظة الطلب في Shopify', 'Shopify order note')}>
      {err && <Alert tone="critical">{err}</Alert>}
      {!editing && (
        <div className="ao-stack">
          <div style={{ whiteSpace: 'pre-wrap' }}>{order.note || <span className="ao-muted">{tr('لا توجد ملاحظة', 'No note')}</span>}</div>
          <div><Button variant="plain" onClick={start}>{tr('تعديل', 'Edit')}</Button></div>
        </div>
      )}
      {editing && (
        <div className="ao-stack">
          {conflictNote !== null && (
            <Alert tone="warning" title={tr('تغيّرت الملاحظة في Shopify', 'The note changed in Shopify')}>
              <div style={{ whiteSpace: 'pre-wrap', margin: '6px 0' }}>{conflictNote || '—'}</div>
              <div className="ao-row">
                <Button onClick={() => { setText(`${conflictNote}\n${text}`.trim()); setBase(conflictNote); setConflictNote(null); setErr(''); }}>{tr('دمج النصين', 'Combine both')}</Button>
                <Button variant="plain" onClick={() => { setText(conflictNote); setBase(conflictNote); setConflictNote(null); setErr(''); }}>{tr('استخدام نص Shopify', 'Use Shopify version')}</Button>
              </div>
            </Alert>
          )}
          <Textarea value={text} maxLength={5000} onInput={e => setText(e.currentTarget.value)} />
          <span className="ao-small ao-muted">{tr('قد يراها السائقون في Shipday. اكتب تعليمات العميل فقط.', 'Drivers may see this in Shipday. Keep it to customer delivery instructions.')}</span>
          <div className="ao-row ao-row--end">
            <Button onClick={() => { setEditing(false); setErr(''); setConflictNote(null); }}>{tr('إلغاء', 'Cancel')}</Button>
            <Button variant="primary" busy={busy} disabled={conflictNote !== null} onClick={save}>{tr('حفظ', 'Save')}</Button>
          </div>
        </div>
      )}
      {data.sync?.shopify_note && <SyncLine s={data.sync.shopify_note} label={tr('الملاحظة', 'Note')} />}
    </Panel>
  );
}

function TagsPanel({ ctx }) {
  const { data } = ctx;
  const managed = new Set(data.tags?.desired || []);
  const current = data.tags?.current || [];
  const preview = data.sync?.shopify_tags?.preview;
  return (
    <Panel title={tr('وسوم Shopify', 'Shopify tags')} defaultOpen={false}>
      <div className="ao-row">
        {current.length === 0 && <span className="ao-muted">{tr('لا توجد وسوم', 'No tags')}</span>}
        {current.map(t => <span key={t} className={`ao-tag ${managed.has(t) ? 'ao-tag--managed' : ''}`}>{t}</span>)}
      </div>
      {data.sync?.shopify_tags?.status === 'preview' && preview && (preview.add?.length || preview.remove?.length) ? (
        <p className="ao-small ao-muted">{tr('عند التفعيل سيُضاف', 'When live, would add')}: {(preview.add || []).join(', ') || '—'}{preview.remove?.length ? ` · ${tr('ويُزال', 'remove')}: ${preview.remove.join(', ')}` : ''}</p>
      ) : null}
      <p className="ao-small ao-muted" style={{ marginBlockEnd: 0 }}>{tr('الوسوم الملوّنة يديرها التطبيق. الوسوم الأخرى لا تُمس.', 'Highlighted tags are managed by the app. Other tags are never touched.')}</p>
      {data.sync?.shopify_tags && <SyncLine s={data.sync.shopify_tags} label={tr('الوسوم', 'Tags')} />}
    </Panel>
  );
}

const TL = {
  'order.claim': ['استلم الطلب', 'Claimed the order'], 'order.assign': ['عيّن الطلب', 'Assigned the order'], 'order.reassign': ['أعاد التعيين', 'Reassigned'],
  'sales.stock_check': ['سجّل المخزون', 'Recorded stock'], 'sales.contact': ['سجّل مكالمة', 'Recorded a call'],
  'fulfillment.type_set': ['حدد طريقة التسليم', 'Set the method'], 'fulfillment.type_change': ['غيّر طريقة التسليم', 'Changed the method'],
  'fulfillment.book': ['حجز موعد التوصيل', 'Booked delivery'], 'fulfillment.reschedule': ['غيّر الموعد', 'Rescheduled'], 'fulfillment.cancel_booking': ['ألغى الحجز', 'Cancelled booking'],
  'fulfillment.set_branch': ['اختار الفرع', 'Chose the branch'], 'fulfillment.mark_ready': ['أكد المخزون وجهّز للاستلام', 'Confirmed stock, ready for pickup'],
  'fulfillment.handover': ['سلّم الطلب', 'Handed over'], 'fulfillment.assign_shipday': ['عيّن السائق في Shipday', 'Assigned driver in Shipday'],
  'fulfillment.mark_delivered': ['سجّل التسليم', 'Marked delivered'], 'fulfillment.mark_failed': ['سجّل تعذر التسليم', 'Marked failed'],
  'fulfillment.shipday_done': ['أكد إجراء Shipday', 'Confirmed Shipday action'], 'order.note_edit': ['عدّل الملاحظة', 'Edited the note'],
  'booking.booked': ['حجز', 'Booked'], 'booking.rescheduled': ['أعاد الجدولة', 'Rescheduled'], 'booking.cancelled': ['ألغى الحجز', 'Booking cancelled'],
};

function TimelinePanel({ ctx }) {
  const items = (ctx.data.timeline || []).filter(i => !i.action.startsWith('booking.') || !ctx.data.timeline.some(x => x.action === `fulfillment.${i.action === 'booking.booked' ? 'book' : 'reschedule'}` && Math.abs(parseDate(x.at) - parseDate(i.at)) < 5000));
  return (
    <Panel title={tr('سجل النشاط', 'Activity')} defaultOpen={false}>
      {!items.length && <span className="ao-muted">{tr('لا يوجد نشاط بعد', 'No activity yet')}</span>}
      <ul className="ao-timeline">
        {items.slice(0, 40).map((item, i) => {
          const label = TL[item.action] ? tr(...TL[item.action]) : item.action;
          const detail = item.after?.contact_status ? outcomeLabel(item.after.contact_status)
            : item.after?.type ? typeLabel(item.after.type)
              : item.after?.date ? `${item.after.date}${item.after.route ? ` · ${item.after.route}` : ''}`
                : item.after?.status ? statusLabel(item.after.status) : '';
          const tone = /delivered|handover|book$/.test(item.action) ? 'is-success' : /failed|cancel/.test(item.action) ? 'is-warning' : '';
          return (
            <li key={i} className={tone}>
              <div>{label}{detail ? <span className="ao-muted"> · {detail}</span> : null}</div>
              <div className="ao-small ao-muted">{item.actor || tr('النظام', 'System')} · {formatDate(item.at)}{item.metadata?.reason ? ` · ${item.metadata.reason}` : ''}</div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
