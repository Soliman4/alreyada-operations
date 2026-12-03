import { useEffect, useState } from 'preact/hooks';
import { useRoute } from 'preact-iso';
import { api, post, orderGid, orderNumericId } from '../lib/api.js';
import {
  tr, ltr, formatDate, formatDay, formatMoney, typeLabel, typeLongLabel, statusLabel,
  CONTACT_OUTCOMES, FULFILLMENT_TYPES, outcomeLabel, paymentLabel, paymentTone,
  shopifyFulfillmentLabel, toDateTimeLocal, parseDate, nextStep, nextTone, confirmationLabel,
} from '../lib/i18n.js';
import {
  Page, Card, Button, Badge, Alert, TextField, DateTimeField, Select, Steps, Skeleton, Modal, Confirm, Icon, toast, useAction,
  Stack, Row, Spread, End, Columns, Panel, Muted, Strong, P, KeyValue, ChoiceCards, List,
} from '../ui/kit.jsx';
import DeliveryPicker from '../ui/DeliveryPicker.jsx';
import { ConfirmationCard, CancelRiskCard, OpsBadges, JourneyLog, journeySteps } from './ConfirmationPanel.jsx';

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
        {loadError ? <Alert tone="critical">{loadError}</Alert> : <Card><Skeleton /></Card>}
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
      actions={<s-button slot="secondary-actions" icon="external" href={`shopify://admin/orders/${orderNumericId(order.id)}`} target="_top">{tr('فتح في Shopify', 'Open in Shopify')}</s-button>}
    >
      <StatusStrip ctx={ctx} />
      {action.error && <Alert tone="critical">{action.error}</Alert>}
      <Problems ctx={ctx} />
      <Columns cols={2} min={760}>
        <Stack>
          <CancelRiskCard ctx={ctx} />
          <ConfirmationCard ctx={ctx} />
          <NextAction ctx={ctx} />
          <Completed ctx={ctx} />
        </Stack>
        <Stack>
          <CustomerPanel order={order} />
          <NotePanel ctx={ctx} />
          <TagsPanel ctx={ctx} />
          <TimelinePanel ctx={ctx} />
        </Stack>
      </Columns>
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
  return (
    <Card>
      <Stack>
        <Row>
          <Badge tone="info">{type ? typeLongLabel(type) : tr('طريقة التسليم غير محددة', 'Method not set')}</Badge>
          <Badge tone={nextTone(w)}>{nextStep(w)}</Badge>
          <Badge tone={paymentTone(order.displayFinancialStatus)}>{paymentLabel(order.displayFinancialStatus)}</Badge>
          <Badge>{shopifyFulfillmentLabel(order.displayFulfillmentStatus)}</Badge>
          <OpsBadges ops={ctx.data.operations} />
        </Row>
        <Row>
          <Icon name="team" />
          <Muted>{tr('المسؤول', 'Owner')}:</Muted>
          <Strong>{assignment ? (assignment.isAssignedToMe ? tr('أنت', 'You') : assignment.employee_name) : tr('غير مستلم', 'Unclaimed')}</Strong>
          {!assignment && perms.has('orders.claim') && (
            <Button variant="primary" busy={busy === 'claim'} onClick={() => run('claim', () => post('/api/orders/claim', { orderId }), { success: tr('تم استلام الطلب', 'Order claimed') })}>{tr('استلام', 'Claim')}</Button>
          )}
          {isSupervisor && <Button variant="plain" onClick={() => setAssignOpen(true)}>{assignment ? tr('إعادة تعيين', 'Reassign') : tr('تعيين', 'Assign')}</Button>}
        </Row>
        <Steps steps={type === 'pickup' ? stepsFor(w, type) : (journeySteps(ctx.data.operations) || stepsFor(w, type))} />
        {ctx.data.operations?.stageEvents?.length > 0 && (
          <Collapsible title={tr('مسار الطلب ومصدر كل مرحلة', 'Order journey and the source of each stage')} defaultOpen={false}>
            <JourneyLog ops={ctx.data.operations} />
          </Collapsible>
        )}
      </Stack>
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
      <Button slot="secondary-actions" onClick={onClose}>{tr('رجوع', 'Back')}</Button>
      <Button slot="primary-action" variant="primary" disabled={!value} busy={ctx.busy === 'assign'} onClick={async () => {
        const r = await ctx.run('assign', () => post('/api/orders/assign', { orderId: ctx.orderId, employeeId: Number(value) }));
        if (!r?.error) onClose();
      }}>{tr('تعيين', 'Assign')}</Button>
    </>}>
      <Select label={tr('الموظف', 'Employee')} value={value} onValue={setValue} options={[{ value: '', label: tr('اختر', 'Choose') }, ...list.map(e => ({ value: String(e.id), label: e.display_name }))]} />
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
  return <Stack gap="small-300">{issues.map(([tone, text], i) => <Alert key={i} tone={tone}>{text}</Alert>)}</Stack>;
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
    <s-section heading={`${tr('الخطوة التالية', 'Next step')}: ${title}`}>
      {body}
    </s-section>
  );
}

const Waiting = ({ children }) => <Alert tone="info">{children}</Alert>;

// Product lines (title × quantity).
function Items({ order }) {
  return (
    <Panel padding="none">
      <List>
        {(order.lineItems?.nodes || []).map((li, i) => (
          <s-box key={i} paddingBlock="small-300" paddingInline="base"><Spread><s-text>{li.title}</s-text><Strong>× {li.quantity}</Strong></Spread></s-box>
        ))}
      </List>
    </Panel>
  );
}

const methodOptions = list => list.map(t => ({ value: t.value, label: tr(t.ar, t.en), hint: tr(t.hint_ar, t.hint_en) }));

function MethodTask({ ctx }) {
  const { data, isSales, canWork, isWarehouse, isBranch, isSupervisor, orderId, run, busy } = ctx;
  const suggested = data.suggestedType;
  const [type, setType] = useState(suggested || '');
  const allowed = canWork || isSupervisor || isWarehouse || isBranch;
  return (
    <Stack>
      <P subdued>
        {suggested ? `${tr('اختار العميل عند الدفع:', 'Chosen by the customer at checkout:')} ${typeLongLabel(suggested)}` : tr('لا يوجد ربط لسعر الشحن المختار. اختر مع العميل.', 'The checkout rate is not mapped. Choose with the customer.')}
      </P>
      <ChoiceCards label={tr('طريقة التسليم', 'Fulfillment method')} value={type} onValue={setType} disabled={!allowed} options={methodOptions(FULFILLMENT_TYPES)} />
      {!allowed && <Waiting>{isSales ? tr('استلم الطلب أولاً للعمل عليه.', 'Claim the order to work on it.') : tr('دورك يسمح بالعرض فقط.', 'Your role can view only.')}</Waiting>}
      <End>
        <Button variant="primary" disabled={!type || !allowed} busy={busy === 'type'} onClick={() => run('type', () => post('/api/orders/fulfillment/type', { orderId, type }))}>
          {tr('اعتماد طريقة التسليم', 'Use this method')}
        </Button>
      </End>
    </Stack>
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
    <Stack>
      <P subdued>{tr('راجع الكميات في مخزون Shopify. هذه الخطوة لا تغيّر المخزون.', 'Check the quantities in Shopify inventory. This step does not change inventory.')}</P>
      <Items order={order} />
      {w?.stock_status === 'unavailable' && <Alert tone="warning">{tr('سُجل سابقاً أن المخزون غير متوفر.', 'Stock was previously recorded as unavailable.')}{w.stock_notes ? ` ${w.stock_notes}` : ''}</Alert>}
      <TextField multiline label={tr('ملاحظات المخزن (اختياري)', 'Warehouse notes (optional)')} value={notes} onValue={setNotes} />
      <End>
        <Button busy={busy === 'stock-no'} onClick={() => run('stock-no', () => post('/api/orders/workflow', { orderId, stockStatus: 'unavailable', stockNotes: notes }))}>{tr('غير متوفر', 'Not available')}</Button>
        <Button variant="primary" busy={busy === 'stock-yes'} onClick={() => run('stock-yes', () => post('/api/orders/workflow', { orderId, stockStatus: 'available', stockNotes: notes }), { success: tr('تم تأكيد المخزون. التقويم متاح للمبيعات الآن.', 'Stock confirmed. The calendar is now open for Sales.') })}>
          {tr('كل المنتجات متوفرة', 'All products available')}
        </Button>
      </End>
    </Stack>
  );
}

function DateTask({ ctx }) {
  const { w, order, canWork, isSupervisor, isShipping, perms, orderId, run, busy, assignment, isSales } = ctx;
  const canBook = perms.has('delivery.booking.manage') && (canWork || isSupervisor || isShipping);
  const phone = order.shippingAddress?.phone || order.phone;
  const conf = ctx.data.operations?.confirmation;
  if (conf && !['confirmed', 'not_required'].includes(conf)) {
    return <Waiting>{tr('أكّد الطلب مع العميل أولاً (أعلى الصفحة). يفتح تقويم التوصيل بعد التأكيد.', 'Confirm the order with the customer first (above). The delivery calendar opens after confirmation.')}</Waiting>;
  }
  if (ctx.data.operations?.cancelRisk?.open) return <Waiting>{tr('بانتظار قرار المشرف بخصوص الإلغاء.', 'Waiting for the shift manager\'s cancellation decision.')}</Waiting>;
  return (
    <Stack>
      {w.stage === 'awaiting_callback' && w.callback_at && (
        <Alert tone={parseDate(w.callback_at) < new Date() ? 'critical' : 'warning'}>{tr('موعد معاودة الاتصال', 'Callback due')}: {formatDate(w.callback_at)}</Alert>
      )}
      {!canBook && (
        <Waiting>{isSales && !assignment ? tr('استلم الطلب لتتواصل مع العميل وتحجز الموعد.', 'Claim the order to contact the customer and book the date.') : tr('تحديد الموعد مسؤولية موظف المبيعات المسؤول.', 'The owning Sales employee confirms the date.')}</Waiting>
      )}
      <Row>
        <Icon name="phone" />
        <Strong>{ltr(phone || '—')}</Strong>
        {phone && <s-button variant="tertiary" href={`tel:${phone}`}>{tr('اتصال', 'Call')}</s-button>}
        <Muted>{tr('المحاولات', 'Attempts')}: {w.contact_attempts || 0}</Muted>
      </Row>
      <P subdued>{tr('اعرض على العميل المواعيد المتاحة لمنطقته، ثم احجز الموعد الذي يختاره.', 'Offer the available dates for the customer\'s area, then book the one they choose.')}</P>
      <DeliveryPicker orderId={orderId} canBook={canBook} busy={busy === 'book'}
        onBook={sel => run('book', () => post('/api/orders/fulfillment/action', { orderId, action: 'book', areaId: sel.areaId, slotId: sel.slotId, date: sel.date, notes: sel.notes }), { success: tr('تم حجز الموعد وتحديث Shopify', 'Slot booked and Shopify updated') })} />
      {(canWork || isSupervisor) && <ContactOutcomes ctx={ctx} />}
    </Stack>
  );
}

// Phase 2 outcomes when the customer could not confirm a date.
function ContactOutcomes({ ctx }) {
  const { orderId, run, busy } = ctx;
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState('');
  const [notes, setNotes] = useState('');
  const [callbackAt, setCallbackAt] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const options = CONTACT_OUTCOMES.filter(o => o.value !== 'customer_confirmed');
  const needsNotes = ['needs_modification', 'customer_cancelled'].includes(outcome);
  async function save() {
    const iso = callbackAt ? new Date(callbackAt).toISOString() : null;
    const r = await run('contact', () => post('/api/orders/workflow/contact', { orderId, outcome, notes, callbackAt: iso }), { success: tr('تم حفظ نتيجة المكالمة', 'Call result saved') });
    if (!r?.error) { setOutcome(''); setNotes(''); setCallbackAt(''); setOpen(false); }
  }
  if (!open) return <Row><Button variant="plain" onClick={() => setOpen(true)}>{tr('لم يتم التأكيد مع العميل؟', 'Could not confirm with the customer?')}</Button></Row>;
  return (
    <Panel>
      <Stack>
        <ChoiceCards label={tr('نتيجة المكالمة', 'Call result')} value={outcome} onValue={setOutcome} options={options.map(o => ({ value: o.value, label: tr(o.ar, o.en) }))} />
        {['no_answer', 'callback', 'needs_modification'].includes(outcome) && (
          <DateTimeField label={outcome === 'callback' ? tr('موعد معاودة الاتصال (مطلوب)', 'Callback time (required)') : tr('موعد معاودة الاتصال (اختياري)', 'Callback time (optional)')}
            value={callbackAt} onValue={setCallbackAt} hint={tr('بتوقيت جهازك', 'Your device time')} />
        )}
        {outcome && <TextField multiline label={needsNotes ? tr('ملاحظات (مطلوبة)', 'Notes (required)') : tr('ملاحظات (اختياري)', 'Notes (optional)')} value={notes} onValue={setNotes} />}
        <End>
          <Button variant="plain" onClick={() => setOpen(false)}>{tr('إغلاق', 'Close')}</Button>
          <Button variant={outcome === 'customer_cancelled' ? 'critical' : 'primary'} busy={busy === 'contact'}
            disabled={!outcome || (outcome === 'callback' && !callbackAt) || (needsNotes && !notes.trim()) || (callbackAt && callbackAt < toDateTimeLocal(new Date().toISOString()))}
            onClick={() => (outcome === 'customer_cancelled' ? setConfirmCancel(true) : save())}>
            {tr('حفظ النتيجة', 'Save result')}
          </Button>
        </End>
      </Stack>
      {confirmCancel && (
        <Confirm title={tr('العميل يريد الإلغاء', 'Customer wants to cancel')} tone="critical" confirmLabel={tr('تسجيل خطر الإلغاء', 'Record cancellation risk')}
          message={tr('لن يُلغى الطلب الآن: يُسجل كخطر إلغاء ويقرر المشرف مع العميل (Retention).', 'The order is not cancelled now: it is recorded as a cancellation risk and the shift manager decides with the customer (Retention).')}
          onConfirm={save} onClose={() => setConfirmCancel(false)} />
      )}
    </Panel>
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
    <Stack>
      {booking && (
        <s-banner tone="success" heading={`${formatDay(booking.delivery_date)} · ${ltr(`${booking.start_time}–${booking.end_time}`)}`}>
          {tr('موعد التوصيل', 'Delivery slot')}: {booking.route_code} · {booking.area_name_ar}
        </s-banner>
      )}
      {st === 'gdl_booked' && <P subdued>{tr('السائقون والتوزيع في Shipday. يتابع فريق الشحن التنفيذ هناك.', 'Drivers and dispatch are in Shipday. The Shipping Team follows the run there.')}</P>}
      {st === 'express_scheduled' && !isShipping && <Waiting>{tr('بانتظار فريق الشحن لمراجعة الطلب وتعيين السائق في Shipday.', 'Waiting for the Shipping Team to review and assign a Shipday driver.')}</Waiting>}

      {st === 'express_scheduled' && isShipping && (
        <Stack>
          {shipdayPending && (
            <Alert tone="warning" action={<Button busy={busy === 'shipday_done'} onClick={() => act('shipday_done')}>{tr('تمت الإضافة', 'Added')}</Button>}>
              {tr('أضف الطلب في Shipday أولاً، ثم أكّد هنا.', 'Add the order in Shipday first, then confirm here.')}
            </Alert>
          )}
          <End>
            <Button variant="primary" disabled={shipdayPending} busy={busy === 'assign_shipday'} onClick={() => act('assign_shipday')}>{tr('تم تعيين السائق في Shipday', 'Driver assigned in Shipday')}</Button>
          </End>
        </Stack>
      )}

      {['gdl_booked', 'express_ready'].includes(st) && (isShipping || isSupervisor) && (
        <End>
          <Button variant="danger-plain" onClick={() => setConfirm('fail')}>{type === 'express' ? tr('مرتجع / تعذر', 'Returned / failed') : tr('تعذر التسليم', 'Delivery failed')}</Button>
          <Button variant="primary" onClick={() => setConfirm('delivered')}>{tr('تم التسليم', 'Delivered')}</Button>
        </End>
      )}

      {['gdl_booked', 'express_scheduled'].includes(st) && canBook && (
        <Row>
          <Button variant="plain" icon="calendar" onClick={() => setRebook(!rebook)}>{rebook ? tr('إخفاء التقويم', 'Hide calendar') : tr('تغيير الموعد', 'Reschedule')}</Button>
          <Button variant="danger-plain" onClick={() => setConfirm('cancel_booking')}>{tr('إلغاء الحجز', 'Cancel booking')}</Button>
        </Row>
      )}
      {rebook && (
        <DeliveryPicker orderId={orderId} canBook={canBook} busy={busy === 'book'} current={booking}
          onBook={async sel => { const r = await run('book', () => post('/api/orders/fulfillment/action', { orderId, action: 'book', ...sel })); if (!r?.error) setRebook(false); }} />
      )}

      {confirm === 'delivered' && <Confirm title={tr('تأكيد التسليم', 'Confirm delivery')} confirmLabel={tr('تم التسليم', 'Delivered')} message={tr('سيُنفَّذ الطلب في Shopify أولاً (بدون رسالة للعميل). لا يظهر كمسلَّم إلا بعد تأكيد Shopify. في وضع المعاينة يُسجل في التطبيق فقط.', 'The Shopify order is fulfilled first (no customer message). It shows as delivered only after Shopify confirms. In preview mode it is recorded in the app only.')} onConfirm={() => act('mark_delivered')} onClose={() => setConfirm(null)} />}
      {confirm === 'fail' && <Confirm title={tr('تسجيل تعذر التسليم', 'Record a failed delivery')} tone="critical" confirmLabel={tr('تسجيل', 'Record')} reasonLabel={tr('السبب (مطلوب)', 'Reason (required)')} onConfirm={reason => act('mark_failed', { reason })} onClose={() => setConfirm(null)} />}
      {confirm === 'cancel_booking' && <Confirm title={tr('إلغاء الحجز', 'Cancel booking')} tone="critical" confirmLabel={tr('إلغاء الحجز', 'Cancel booking')} message={tr('سيتم تحرير السعة وإزالة وسم التاريخ.', 'Capacity is released and the date tag removed.')} reasonLabel={tr('السبب (مطلوب)', 'Reason (required)')} onConfirm={reason => act('cancel_booking', { reason })} onClose={() => setConfirm(null)} />}
      <MethodFooter ctx={ctx} />
    </Stack>
  );
}

function FailedTask({ ctx }) {
  return (
    <Stack>
      <Alert tone="critical">{tr('سُجل تعذر التسليم. لإعادة المحاولة يغيّر المشرف طريقة التسليم أو يعيد الحجز.', 'A failed delivery was recorded. A supervisor can change the method to arrange it again.')}</Alert>
      <MethodFooter ctx={ctx} />
    </Stack>
  );
}

// ---- POS branch pickup -------------------------------------------------------

function useBranches() {
  const [branches, setBranches] = useState(null);
  useEffect(() => { api('/api/branches').then(r => setBranches((r.branches || []).filter(b => b.operational))).catch(() => setBranches([])); }, []);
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
  useEffect(() => { if (branchId && !stock[branchId]) check(branchId); }, [branchId]);
  if (!branches) return <Skeleton />;
  if (!branches.length) return <Alert tone="warning">{tr('لا توجد فروع مفعّلة للاستلام. فعّلها من الإعدادات.', 'No pickup branches are enabled. Enable them in Settings.')}</Alert>;
  const stockText = id => {
    const s = stock[id];
    return s === 'loading' ? tr('جاري فحص المخزون...', 'Checking stock...')
      : s?.error ? s.error
        : s ? (s.allAvailable ? tr('المخزون متوفر', 'In stock') : tr('المخزون غير كافٍ', 'Not enough stock'))
          : tr('اختر لفحص المخزون', 'Select to check stock');
  };
  return (
    <Stack>
      {data.suggestedBranchId && <P subdued>{tr('الفرع المختار عند الدفع مُحدد مسبقاً.', 'The branch chosen at checkout is preselected.')}</P>}
      <ChoiceCards label={tr('فرع الاستلام', 'Pickup branch')} value={branchId} onValue={setBranchId} disabled={!allowed}
        options={branches.map(b => ({ value: b.location_id, label: b.location_name, hint: stockText(b.location_id) }))} />
      <End>
        <Button variant="primary" disabled={!branchId || !allowed} busy={busy === 'set_branch'} onClick={() => run('set_branch', () => post('/api/orders/fulfillment/action', { orderId, action: 'set_branch', locationId: branchId }))}>
          {tr('اعتماد الفرع', 'Use this branch')}
        </Button>
      </End>
      <MethodFooter ctx={ctx} />
    </Stack>
  );
}

function BranchConfirmTask({ ctx }) {
  const { data, w, isBranch, isWarehouse, isSupervisor, orderId, busy, order } = ctx;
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
      else toast(err.message, true);
    }
  }
  if (changing) return <BranchTask ctx={{ ...ctx, w: { ...w } }} />;
  return (
    <Stack>
      <Row><Icon name="store" /><Strong>{branchName}</Strong></Row>
      <P subdued>{tr('سيتم فحص المخزون في هذا الفرع، ثم حجز الكمية للطلب في Shopify، وإبلاغ العميل أن الطلب جاهز.', 'Stock is checked at this branch, reserved for the order in Shopify, and the customer is told the order is ready.')}</P>
      <Items order={order} />
      {shortages && (
        <Alert tone="critical" title={tr('المخزون غير كافٍ في هذا الفرع', 'Not enough stock at this branch')}>
          <Stack gap="small-100">
            {shortages.map((s, i) => <s-text key={i}>{s.title}: {tr('مطلوب', 'need')} {s.needed}, {tr('متاح', 'available')} {s.available}</s-text>)}
            <s-text>{tr('اطلب تحويلاً أو اختر فرعاً آخر.', 'Request a transfer or choose another branch.')}</s-text>
          </Stack>
        </Alert>
      )}
      {!canConfirm && <Waiting>{tr('بانتظار موظفي الفرع أو المخزن لتأكيد المخزون.', 'Waiting for the branch or warehouse to confirm stock.')}</Waiting>}
      <End>
        {(ctx.canWork || isSupervisor) && <Button variant="plain" onClick={() => setChanging(true)}>{tr('تغيير الفرع', 'Change branch')}</Button>}
        <Button variant="primary" disabled={!canConfirm} busy={busy === 'reload'} onClick={confirm}>{tr('المخزون متوفر — احجز وأبلغ العميل', 'In stock — reserve and notify')}</Button>
      </End>
      <MethodFooter ctx={ctx} />
    </Stack>
  );
}

function HandoverTask({ ctx }) {
  const { data, w, order, isBranch, isSupervisor, orderId, run } = ctx;
  const [scan, setScan] = useState('');
  const [confirm, setConfirm] = useState(false);
  const myBranch = data.me?.branchLocationId && data.me.branchLocationId === w.pickup_location_id;
  const canHand = isSupervisor || (isBranch && myBranch);
  const paid = PAID.includes(order.displayFinancialStatus);
  const matches = scan.trim().replace(/^#/, '') === String(order.name).replace(/^#/, '');
  useEffect(() => {
    if (!canHand) return;
    // A USB/Bluetooth scanner types into the focused field.
    setTimeout(() => { try { document.getElementById('ao-scan')?.focus?.(); } catch { /* ignore */ } }, 100);
  }, [canHand]);
  return (
    <Stack>
      <Row><Icon name="store" /><Strong>{data.branch?.location_name}</Strong><Badge tone="success">{tr('جاهز للاستلام', 'Ready for pickup')}</Badge></Row>
      {!canHand && <Waiting>{tr('التسليم يتم بواسطة موظفي هذا الفرع.', 'Handover is done by this branch\'s staff.')}</Waiting>}
      <s-text-field id="ao-scan" icon="barcode" label={tr('امسح باركود الطلب أو اكتب رقمه', 'Scan the order barcode or type the number')}
        details={tr('ماسح USB/Bluetooth يكتب الرقم تلقائياً.', 'A USB/Bluetooth scanner types the number automatically.')}
        value={scan} placeholder={order.name} autocomplete="off" disabled={!canHand || undefined}
        error={scan && !matches ? tr('الرقم لا يطابق هذا الطلب.', 'The number does not match this order.') : undefined}
        onInput={e => setScan(e.currentTarget.value)}
        onChange={e => { if (e.currentTarget.value.trim().replace(/^#/, '') === String(order.name).replace(/^#/, '')) setConfirm(true); }} />
      {!paid && !isSupervisor && <Alert tone="warning">{tr('الدفع غير مؤكد. اطلب من المشرف التجاوز بعد تحصيل الدفع.', 'Payment not confirmed. Ask a supervisor to override after collecting payment.')}</Alert>}
      <End>
        <Button variant="primary" icon="check" disabled={!canHand || !matches || (!paid && !isSupervisor)} onClick={() => setConfirm(true)}>
          {tr('تأكيد استلام العميل', 'Confirm customer collected')}
        </Button>
      </End>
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
    </Stack>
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
    <Stack gap="small-300">
      <s-divider />
      <Row>
        <Button variant="plain" onClick={() => setMode('type')}>{tr('تغيير طريقة التسليم', 'Change method')}</Button>
        <Button variant="danger-plain" onClick={() => setMode('cancel')}>{tr('العميل يريد الإلغاء', 'Customer wants to cancel')}</Button>
      </Row>
      {mode === 'type' && (
        <Modal title={tr('تغيير طريقة التسليم', 'Change fulfillment method')} onClose={() => setMode(null)} actions={<>
          <Button slot="secondary-actions" onClick={() => setMode(null)}>{tr('رجوع', 'Back')}</Button>
          <Button slot="primary-action" variant="primary" disabled={!newType || !reason.trim()} busy={ctx.busy === 'type'} onClick={async () => {
            const r = await run('type', () => post('/api/orders/fulfillment/type', { orderId, type: newType, reason }));
            if (!r?.error) setMode(null);
          }}>{tr('حفظ', 'Save')}</Button>
        </>}>
          <ChoiceCards label={tr('الطريقة الجديدة', 'New method')} value={newType} onValue={setNewType} options={methodOptions(FULFILLMENT_TYPES.filter(t => t.value !== type))} />
          <TextField multiline label={tr('السبب (مطلوب)', 'Reason (required)')} value={reason} onValue={setReason} />
          {CALENDAR.includes(type) && w?.fulfillment_status?.endsWith('booked') && <Alert tone="info">{tr('سيُلغى الحجز الحالي وتُحرر السعة.', 'The current booking is cancelled and its capacity released.')}</Alert>}
        </Modal>
      )}
      {mode === 'cancel' && (
        <Confirm title={tr('العميل يريد الإلغاء', 'Customer wants to cancel')} tone="critical" confirmLabel={tr('تسجيل خطر الإلغاء', 'Record cancellation risk')}
          message={tr('لن يُلغى الطلب الآن: يُسجل كخطر إلغاء ويقرر المشرف مع العميل (Retention). الحجز يبقى حتى القرار.', 'The order is not cancelled now: it is recorded as a cancellation risk and the shift manager decides with the customer (Retention). The booking stays until then.')}
          reasonLabel={tr('السبب (مطلوب)', 'Reason (required)')}
          onConfirm={notes => run('contact', () => post('/api/orders/workflow/contact', { orderId, outcome: 'customer_cancelled', notes }))}
          onClose={() => setMode(null)} />
      )}
    </Stack>
  );
}

function CancelledTask({ ctx }) {
  const { w, canWork, isSupervisor, orderId, run, busy } = ctx;
  return (
    <Stack>
      <Alert tone="critical">{w.contact_notes || tr('ألغى العميل الطلب.', 'The customer cancelled.')}</Alert>
      {(canWork || isSupervisor) && w.stock_status === 'available' && (
        <End>
          <Button busy={busy === 'reopen'} onClick={() => run('reopen', () => post('/api/orders/workflow/contact', { orderId, outcome: 'customer_confirmed', notes: 'Customer changed their mind' }))}>{tr('العميل تراجع عن الإلغاء', 'Customer changed their mind')}</Button>
        </End>
      )}
    </Stack>
  );
}

function DoneTask({ ctx }) {
  const { w, data } = ctx;
  return (
    <Stack>
      <Row><Icon name="check" tone="success" /><Strong>{statusLabel(w.fulfillment_status)}</Strong></Row>
      {w.collected_at && <Muted>{tr('وقت الاستلام', 'Collected at')}: {formatDate(w.collected_at)}</Muted>}
      {w.payment_override_reason && <Alert tone="warning">{tr('تجاوز الدفع بواسطة مشرف', 'Payment override by a supervisor')}: {w.payment_override_reason}</Alert>}
      {data.sync?.shopify_fulfillment && <SyncLine s={data.sync.shopify_fulfillment} label={tr('تنفيذ Shopify', 'Shopify fulfillment')} />}
    </Stack>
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
    <Card title={tr('ما تم إنجازه', 'Done so far')}>
      <Stack gap="small-300">
        {rows.map(([k, v, meta], i) => (
          <Row key={i} align="start">
            <Icon name="check" tone="success" />
            <s-stack gap="none">
              <s-text><s-text color="subdued">{k}: </s-text><s-text type="strong">{v}</s-text></s-text>
              {meta ? <s-text color="subdued">{meta}</s-text> : null}
            </s-stack>
          </Row>
        ))}
      </Stack>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Reference panels
// ---------------------------------------------------------------------------

function Collapsible({ title, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <s-section>
      <Stack>
        <s-clickable onClick={() => setOpen(!open)} accessibilityLabel={title}>
          <Spread><s-heading>{title}</s-heading><s-icon type={open ? 'chevron-up' : 'chevron-down'} /></Spread>
        </s-clickable>
        {open ? children : null}
      </Stack>
    </s-section>
  );
}

function CustomerPanel({ order }) {
  const a = order.shippingAddress;
  return (
    <Collapsible title={tr('العميل والمنتجات', 'Customer and items')}>
      <KeyValue rows={[
        [tr('الاسم', 'Name'), a?.name || '—'],
        [tr('الهاتف', 'Phone'), ltr(a?.phone || order.phone || '—')],
        [tr('العنوان', 'Address'), [a?.address1, a?.address2, a?.city, a?.province].filter(Boolean).join('، ') || '—'],
        [tr('الشحن عند الدفع', 'Checkout rate'), order.shippingLines?.nodes?.[0]?.title || '—'],
      ]} />
      <s-divider />
      <Stack gap="small-200">
        {(order.lineItems?.nodes || []).map((li, i) => (
          <Spread key={i}><s-text>{li.title} <s-text color="subdued">× {li.quantity}</s-text></s-text><Muted>{li.sku || ''}</Muted></Spread>
        ))}
        <Spread><Strong>{tr('الإجمالي', 'Total')}</Strong><Strong>{formatMoney(order.totalPriceSet?.shopMoney)}</Strong></Spread>
      </Stack>
    </Collapsible>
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
  return <Spread><Muted>{label}</Muted><Badge tone={tone}>{text}</Badge></Spread>;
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
    <Collapsible title={tr('ملاحظة الطلب في Shopify', 'Shopify order note')}>
      {err && <Alert tone="critical">{err}</Alert>}
      {!editing && (
        <Stack gap="small-300">
          <s-paragraph color={order.note ? undefined : 'subdued'}>{order.note || tr('لا توجد ملاحظة', 'No note')}</s-paragraph>
          <Row><Button variant="plain" icon="edit" onClick={start}>{tr('تعديل', 'Edit')}</Button></Row>
        </Stack>
      )}
      {editing && (
        <Stack gap="small-300">
          {conflictNote !== null && (
            <Alert tone="warning" title={tr('تغيّرت الملاحظة في Shopify', 'The note changed in Shopify')}
              action={<Row>
                <Button onClick={() => { setText(`${conflictNote}\n${text}`.trim()); setBase(conflictNote); setConflictNote(null); setErr(''); }}>{tr('دمج النصين', 'Combine both')}</Button>
                <Button variant="plain" onClick={() => { setText(conflictNote); setBase(conflictNote); setConflictNote(null); setErr(''); }}>{tr('استخدام نص Shopify', 'Use Shopify version')}</Button>
              </Row>}>
              {conflictNote || '—'}
            </Alert>
          )}
          <TextField multiline rows={4} label={tr('الملاحظة', 'Note')} value={text} maxLength={5000} onValue={setText}
            hint={tr('قد يراها السائقون في Shipday. اكتب تعليمات العميل فقط.', 'Drivers may see this in Shipday. Keep it to customer delivery instructions.')} />
          <End>
            <Button onClick={() => { setEditing(false); setErr(''); setConflictNote(null); }}>{tr('إلغاء', 'Cancel')}</Button>
            <Button variant="primary" busy={busy} disabled={conflictNote !== null} onClick={save}>{tr('حفظ', 'Save')}</Button>
          </End>
        </Stack>
      )}
      {data.sync?.shopify_note && <SyncLine s={data.sync.shopify_note} label={tr('الملاحظة', 'Note')} />}
    </Collapsible>
  );
}

function TagsPanel({ ctx }) {
  const { data } = ctx;
  const managed = new Set(data.tags?.desired || []);
  const current = data.tags?.current || [];
  const preview = data.sync?.shopify_tags?.preview;
  return (
    <Collapsible title={tr('وسوم Shopify', 'Shopify tags')} defaultOpen={false}>
      <Row>
        {current.length === 0 && <Muted>{tr('لا توجد وسوم', 'No tags')}</Muted>}
        {current.map(t => <Badge key={t} tone={managed.has(t) ? 'info' : 'neutral'}>{t}</Badge>)}
      </Row>
      {data.sync?.shopify_tags?.status === 'preview' && preview && (preview.add?.length || preview.remove?.length) ? (
        <Muted>{tr('عند التفعيل سيُضاف', 'When live, would add')}: {(preview.add || []).join(', ') || '—'}{preview.remove?.length ? ` · ${tr('ويُزال', 'remove')}: ${preview.remove.join(', ')}` : ''}</Muted>
      ) : null}
      <Muted>{tr('الوسوم الزرقاء يديرها التطبيق. الوسوم الأخرى لا تُمس.', 'Blue tags are managed by the app. Other tags are never touched.')}</Muted>
      {data.sync?.shopify_tags && <SyncLine s={data.sync.shopify_tags} label={tr('الوسوم', 'Tags')} />}
    </Collapsible>
  );
}

const TL = {
  'order.claim': ['استلم الطلب', 'Claimed the order'], 'order.assign': ['عيّن الطلب', 'Assigned the order'], 'order.reassign': ['أعاد التعيين', 'Reassigned'],
  'sales.stock_check': ['سجّل المخزون', 'Recorded stock'], 'sales.contact': ['سجّل مكالمة', 'Recorded a call'],
  'fulfillment.type_set': ['حدد طريقة التسليم', 'Set the method'], 'fulfillment.type_change': ['غيّر طريقة التسليم', 'Changed the method'],
  'fulfillment.book': ['حجز موعد التوصيل', 'Booked delivery'], 'fulfillment.reschedule': ['غيّر الموعد', 'Rescheduled'], 'fulfillment.cancel_booking': ['ألغى الحجز', 'Cancelled booking'],
  'fulfillment.set_branch': ['اختار الفرع', 'Chose the branch'], 'fulfillment.mark_ready': ['أكد المخزون وجهّز للاستلام', 'Confirmed stock, ready for pickup'],
  'fulfillment.handover': ['سلّم الطلب', 'Handed over'], 'fulfillment.assign_shipday': ['عيّن السائق في Shipday', 'Assigned driver in Shipday'],
  'fulfillment.mark_delivered': ['سجّل التسليم', 'Marked delivered'], 'fulfillment.mark_failed': ['سجّل تعذر التسليم', 'Marked failed'], 'fulfillment.delivery_sync_failed': ['فشل تنفيذ الطلب في Shopify', 'Shopify fulfillment failed'],
  'fulfillment.shipday_done': ['أكد إجراء Shipday', 'Confirmed Shipday action'], 'order.note_edit': ['عدّل الملاحظة', 'Edited the note'],
  'order.confirmation': ['سجّل نتيجة التأكيد', 'Confirmation result'], 'order.cancel_risk': ['خطر إلغاء → المشرف', 'Cancellation risk → shift manager'],
  'order.cancel_risk_resolved': ['قرار خطر الإلغاء', 'Cancellation risk decided'], 'order.shopify_cancelled': ['أُلغي في Shopify', 'Cancelled in Shopify'],
  'booking.booked': ['حجز', 'Booked'], 'booking.rescheduled': ['أعاد الجدولة', 'Rescheduled'], 'booking.cancelled': ['ألغى الحجز', 'Booking cancelled'],
};

function TimelinePanel({ ctx }) {
  const items = (ctx.data.timeline || []).filter(i => !i.action.startsWith('booking.') || !ctx.data.timeline.some(x => x.action === `fulfillment.${i.action === 'booking.booked' ? 'book' : 'reschedule'}` && Math.abs(parseDate(x.at) - parseDate(i.at)) < 5000));
  return (
    <Collapsible title={tr('سجل النشاط', 'Activity')} defaultOpen={false}>
      {!items.length && <Muted>{tr('لا يوجد نشاط بعد', 'No activity yet')}</Muted>}
      <Stack gap="small-300">
        {items.slice(0, 40).map((item, i) => {
          const label = TL[item.action] ? tr(...TL[item.action]) : item.action;
          const detail = item.after?.decision ? (item.after.decision === 'retained' ? tr('تم الاحتفاظ بالعميل', 'retained') : tr('اعتماد الإلغاء', 'cancellation approved'))
            : item.after?.outcome ? confirmationLabel(item.after.confirmation) || item.after.outcome
            : item.after?.contact_status ? outcomeLabel(item.after.contact_status)
            : item.after?.type ? typeLabel(item.after.type)
              : item.after?.date ? `${item.after.date}${item.after.route ? ` · ${item.after.route}` : ''}`
                : item.after?.status ? statusLabel(item.after.status) : '';
          const tone = /delivered|handover|book$/.test(item.action) ? 'success' : /failed|cancel/.test(item.action) ? 'warning' : undefined;
          return (
            <s-stack key={i} gap="none">
              <s-text tone={tone}>{label}{detail ? ` · ${detail}` : ''}</s-text>
              <s-text color="subdued">{item.actor || tr('النظام', 'System')} · {formatDate(item.at)}{item.metadata?.reason ? ` · ${item.metadata.reason}` : ''}</s-text>
            </s-stack>
          );
        })}
      </Stack>
    </Collapsible>
  );
}
