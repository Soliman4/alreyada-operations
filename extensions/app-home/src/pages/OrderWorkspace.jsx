import { useEffect, useRef, useState } from 'preact/hooks';
import { useLocation, useRoute } from 'preact-iso';
import { api, post, orderGid, orderNumericId, readValue } from '../lib/api.js';
import {
  tr, lang, formatDate, formatDay, formatMoney, typeLabel, stageLabel, statusLabel, statusTone,
  CONTACT_OUTCOMES, FULFILLMENT_TYPES, outcomeLabel, outcomeTone, paymentLabel, paymentTone,
  shopifyFulfillmentLabel, toDateTimeLocal,
} from '../lib/i18n.js';
import { LanguageSwitch, Notice, Loading, Columns, Row, Field, inputStyle } from '../components/common.jsx';

const WINDOWS = ['10:00-13:00', '14:00-17:00', '18:00-21:00'];
const NOTES_REQUIRED = ['customer_cancelled', 'needs_modification'];
const CALLBACK_OUTCOMES = ['no_answer', 'callback', 'needs_modification'];
const CONTACT_STAGES = ['ready_to_contact', 'customer_contacted', 'awaiting_callback', 'needs_modification', 'awaiting_shipping_method', 'cancelled'];

const card = { border: '1px solid #e1e3e5', borderRadius: '12px', padding: '14px', background: '#fff' };
const taskCard = { ...card, border: '2px solid #2c6ecb' };

function todayCairo() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export default function OrderWorkspace() {
  const { params } = useRoute();
  const location = useLocation();
  const orderId = orderGid(params.id);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [notice, setNotice] = useState('');

  async function load(keepMessages = false) {
    try {
      if (!keepMessages) { setError(''); setMessage(''); setNotice(''); }
      const result = await api('/api/orders/detail', { query: { orderId } });
      setData(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { setLoading(true); load(); }, [orderId]);

  // Runs an action, shows its message, reloads the workspace.
  async function run(fn) {
    try {
      setBusy(true); setError(''); setMessage(''); setNotice('');
      const result = await fn();
      setMessage(result?.message || tr('تم الحفظ', 'Saved'));
      if (result?.result?.notice) setNotice(result.result.notice);
      if (result?.sync?.result?.error) setNotice(tr('تم الحفظ، لكن مزامنة Shopify فشلت وستُعاد تلقائياً.', 'Saved, but the Shopify sync failed and will retry automatically.'));
      await load(true);
      return result;
    } catch (err) {
      setError(err.message);
      return { error: err };
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <s-page heading={tr('الطلب', 'Order')}><Loading /></s-page>;
  if (!data) return <s-page heading={tr('الطلب', 'Order')}><Notice error={error || tr('الطلب غير موجود', 'Order not found')} /></s-page>;

  const { order, workflow: w, assignment } = data;
  const perms = new Set(data.permissions || []);
  const canOverride = perms.has('orders.reassign');
  const canWork = perms.has('orders.sales_update') && (canOverride || assignment?.isAssignedToMe);
  const ctx = { data, order, w, perms, canWork, canOverride, busy, run, orderId, reload: () => load(true), setError };

  return (
    <s-page heading={`${tr('الطلب', 'Order')} ${order.name}`}>
      <s-button slot="primary-action" variant="secondary" onClick={() => location.route('/orders')}>{tr('رجوع للطلبات', 'Back to orders')}</s-button>
      <LanguageSwitch slot="secondary-actions" />

      <s-section>
        <Header ctx={ctx} />
        <Stepper w={w} />
      </s-section>

      <Notice error={error} message={message} info={notice} />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap: '12px', alignItems: 'start' }}>
        <div style={{ display: 'grid', gap: '12px', minWidth: 0 }}>
          <TaskCard ctx={ctx} />
          <Completed ctx={ctx} />
        </div>
        <div style={{ display: 'grid', gap: '12px', minWidth: 0 }}>
          <CustomerCard order={order} />
          <NoteCard ctx={ctx} />
          <TagsCard ctx={ctx} />
          <TimelineCard ctx={ctx} />
        </div>
      </div>
    </s-page>
  );
}

// ---------------------------------------------------------------------------
// Header: badges, owner, claim/assign
// ---------------------------------------------------------------------------

function Header({ ctx }) {
  const { order, w, data, perms, busy, run, orderId } = ctx;
  const assignment = data.assignment;
  const [assignees, setAssignees] = useState([]);
  const [assignee, setAssignee] = useState('');

  useEffect(() => {
    if (perms.has('orders.reassign')) api('/api/orders/assignees').then(r => setAssignees(r.employees || [])).catch(() => {});
  }, []);

  return (
    <s-stack gap="base">
      <Row justify="flex-start">
        <s-badge tone={paymentTone(order.displayFinancialStatus)}>{paymentLabel(order.displayFinancialStatus)}</s-badge>
        <s-badge>{shopifyFulfillmentLabel(order.displayFulfillmentStatus)}</s-badge>
        {w?.fulfillment_type && <s-badge tone="info">{typeLabel(w.fulfillment_type)}</s-badge>}
        {w && <s-badge tone={w.stage === 'cancelled' ? 'critical' : w.stage === 'completed' ? 'success' : 'warning'}>{w.stage === 'in_fulfillment' ? statusLabel(w.fulfillment_status) : stageLabel(w.stage)}</s-badge>}
        {order.cancelledAt && <s-badge tone="critical">{tr('ملغي في Shopify', 'Cancelled in Shopify')}</s-badge>}
        <s-link href={`shopify://admin/orders/${orderNumericId(order.id)}`} target="_top">{tr('فتح في Shopify', 'Open in Shopify')}</s-link>
      </Row>
      <Row justify="flex-start">
        <s-text color="subdued">{tr('المسؤول:', 'Owner:')}</s-text>
        <s-text emphasis="bold">
          {assignment ? (assignment.isAssignedToMe ? tr('أنت', 'You') : assignment.employee_name) : tr('غير مستلم', 'Unclaimed')}
        </s-text>
        {!assignment && perms.has('orders.claim') && (
          <s-button variant="primary" disabled={busy} onClick={() => run(() => post('/api/orders/claim', { orderId }))}>
            {tr('استلام الطلب', 'Claim this order')}
          </s-button>
        )}
        {perms.has('orders.reassign') && (
          <>
            <div style={{ minWidth: '200px' }}>
              <s-select label={tr('تعيين لموظف مبيعات', 'Assign to Sales')} labelAccessibilityVisibility="exclusive" value={assignee} onChange={e => setAssignee(readValue(e))}>
                <s-option value="">{tr('اختر موظفاً', 'Choose employee')}</s-option>
                {assignees.map(e => <s-option key={e.id} value={String(e.id)}>{e.display_name}</s-option>)}
              </s-select>
            </div>
            <s-button variant="secondary" disabled={!assignee || busy} onClick={() => run(() => post('/api/orders/assign', { orderId, employeeId: Number(assignee) }))}>
              {assignment ? tr('إعادة التعيين', 'Reassign') : tr('تعيين', 'Assign')}
            </s-button>
          </>
        )}
      </Row>
    </s-stack>
  );
}

// ---------------------------------------------------------------------------
// Stepper
// ---------------------------------------------------------------------------

const TYPE_STEPS = {
  pickup: [['الفرع', 'Branch', ['pickup_branch_pending']], ['التجهيز', 'Preparing', ['pickup_preparing']], ['جاهز', 'Ready', ['pickup_ready']], ['تم الاستلام', 'Collected', ['pickup_collected']]],
  bosta: [['العنوان', 'Address', ['bosta_address_pending']], ['الشحن', 'Ship', ['bosta_ready_to_ship']], ['مع بوسطة', 'With Bosta', ['bosta_shipped']], ['التسليم', 'Delivered', ['bosta_delivered', 'bosta_returned']]],
  gdl: [['حجز الموعد', 'Booking', ['gdl_booking_pending']], ['محجوز', 'Booked', ['gdl_booked']], ['التسليم', 'Delivered', ['gdl_delivered', 'gdl_failed']]],
  express: [['الموعد', 'Window', ['express_pending']], ['التغليف', 'Pack', ['express_scheduled']], ['للسائق', 'To driver', ['express_packed']], ['في Shipday', 'Shipday', ['express_ready']], ['التسليم', 'Delivered', ['express_delivered', 'express_failed']]],
  vip_express: [['الموعد', 'Window', ['vip_approved', 'vip_pending_approval']], ['التغليف', 'Pack', ['vip_scheduled']], ['للسائق', 'To driver', ['vip_packed']], ['في Shipday', 'Shipday', ['vip_ready']], ['التسليم', 'Delivered', ['vip_delivered', 'vip_failed']]],
};

function salesIndex(w) {
  if (!w || w.stage === 'stock_check') return 0;
  if (['ready_to_contact', 'customer_contacted', 'awaiting_callback', 'needs_modification', 'cancelled'].includes(w.stage)) return 1;
  if (w.stage === 'awaiting_shipping_method') return 2;
  return 3; // in fulfillment or completed
}

function Stepper({ w }) {
  const current = salesIndex(w);
  const cancelled = w?.stage === 'cancelled';
  const steps = [['المخزون', 'Stock'], ['التواصل', 'Contact'], ['طريقة التسليم', 'Fulfillment']].map(([ar, en], i) => ({
    label: tr(ar, en),
    state: i < current ? 'done' : i === current && !cancelled ? 'current' : 'todo',
  }));
  const typeSteps = w?.fulfillment_type && current === 3 ? TYPE_STEPS[w.fulfillment_type] : [];
  const statusIndex = typeSteps.findIndex(([, , statuses]) => statuses.includes(w?.fulfillment_status));
  typeSteps.forEach(([ar, en], i) => {
    const done = w.stage === 'completed' || i < statusIndex;
    steps.push({ label: tr(ar, en), state: done ? 'done' : i === statusIndex ? 'current' : 'todo' });
  });

  return (
    <div style={{ display: 'flex', gap: '4px', overflowX: 'auto', marginTop: '12px' }}>
      {steps.map((s, i) => (
        <div key={i} style={{
          flex: '1 0 90px', textAlign: 'center', fontSize: '12px', padding: '6px 4px', borderRadius: '8px',
          background: s.state === 'done' ? '#e3f1df' : s.state === 'current' ? '#e4effa' : '#f4f6f8',
          color: s.state === 'todo' ? '#6d7175' : '#202223',
          fontWeight: s.state === 'current' ? 700 : 500,
          border: s.state === 'current' ? '1px solid #2c6ecb' : '1px solid transparent',
        }}>
          {s.state === 'done' ? '✓ ' : ''}{s.label}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Task card: the single next action
// ---------------------------------------------------------------------------

function TaskCard({ ctx }) {
  const { w, data, perms, canWork } = ctx;
  const assignment = data.assignment;
  let body;

  if (!w || w.stage === 'stock_check') body = <StockTask ctx={ctx} />;
  else if (['ready_to_contact', 'customer_contacted', 'awaiting_callback', 'needs_modification'].includes(w.stage)) body = <ContactTask ctx={ctx} />;
  else if (w.stage === 'awaiting_shipping_method') body = <TypeTask ctx={ctx} />;
  else if (w.stage === 'in_fulfillment') {
    body = {
      pickup: <PickupTask ctx={ctx} />,
      bosta: <BostaTask ctx={ctx} />,
      gdl: <GdlTask ctx={ctx} />,
      express: <ExpressTask ctx={ctx} />,
      vip_express: <ExpressTask ctx={ctx} vip />,
    }[w.fulfillment_type] || <s-text>{tr('نوع غير معروف', 'Unknown type')}</s-text>;
  } else if (w.stage === 'completed') {
    body = <DoneTask ctx={ctx} />;
  } else if (w.stage === 'cancelled') {
    body = <ContactTask ctx={ctx} cancelled />;
  }

  const salesStage = !w || ['stock_check', 'ready_to_contact', 'customer_contacted', 'awaiting_callback', 'needs_modification', 'awaiting_shipping_method', 'cancelled'].includes(w.stage);
  return (
    <div style={taskCard}>
      <s-stack gap="base">
        <s-text color="subdued">{tr('الخطوة التالية', 'NEXT STEP')}</s-text>
        {salesStage && !canWork && (
          <s-banner tone="info">
            {perms.has('orders.sales_update')
              ? (assignment ? tr(`هذا الطلب مع ${assignment.employee_name}.`, `This order is with ${assignment.employee_name}.`) : tr('استلم الطلب أولاً للعمل عليه.', 'Claim this order to work on it.'))
              : tr('دورك يسمح بالعرض فقط في هذه المرحلة.', 'Your role can only view this stage.')}
          </s-banner>
        )}
        {body}
      </s-stack>
    </div>
  );
}

function StockTask({ ctx }) {
  const { w, canWork, busy, run, orderId } = ctx;
  const [status, setStatus] = useState(w?.stock_status && w.stock_status !== 'pending' ? w.stock_status : '');
  const [notes, setNotes] = useState(w?.stock_notes || '');
  return (
    <s-stack gap="base">
      <s-heading>{tr('راجع الكميات في مخزون Shopify وسجّل النتيجة', 'Check quantities in Shopify inventory and record the result')}</s-heading>
      <s-text color="subdued">{tr('خطوة يدوية لا تغيّر مخزون Shopify.', 'Manual step; it does not change Shopify inventory.')}</s-text>
      <Columns min={180}>
        {[['available', 'كل المنتجات متوفرة', 'All products available'], ['unavailable', 'منتج أو أكثر غير متوفر', 'Some products unavailable']].map(([v, ar, en]) => (
          <s-button key={v} variant={status === v ? 'primary' : 'secondary'} disabled={!canWork || busy} onClick={() => setStatus(v)}>{tr(ar, en)}</s-button>
        ))}
      </Columns>
      <s-text-field label={tr('ملاحظات المخزون (اختياري)', 'Stock notes (optional)')} value={notes} multiline={3} disabled={!canWork || busy} onInput={e => setNotes(readValue(e))} />
      <Row justify="flex-end">
        <s-button variant="primary" disabled={!canWork || busy || !status} onClick={() => run(() => post('/api/orders/workflow', { orderId, stockStatus: status, stockNotes: notes }))}>
          {tr('حفظ فحص المخزون', 'Save stock check')}
        </s-button>
      </Row>
    </s-stack>
  );
}

function ContactTask({ ctx, cancelled }) {
  const { w, order, canWork, busy, run, orderId, data } = ctx;
  const [outcome, setOutcome] = useState('');
  const [notes, setNotes] = useState('');
  const [callbackAt, setCallbackAt] = useState('');
  const phone = order.shippingAddress?.phone || order.phone;
  const needsNotes = NOTES_REQUIRED.includes(outcome);
  const callbackRequired = outcome === 'callback';

  async function save() {
    let iso = null;
    if (CALLBACK_OUTCOMES.includes(outcome) && callbackAt) iso = new Date(callbackAt).toISOString();
    const r = await run(() => post('/api/orders/workflow/contact', { orderId, outcome, notes, callbackAt: iso }));
    if (!r?.error) { setOutcome(''); setNotes(''); setCallbackAt(''); }
  }

  return (
    <s-stack gap="base">
      <s-heading>
        {cancelled ? tr('ألغى العميل الطلب. سجّل نتيجة جديدة فقط إذا غيّر رأيه.', 'The customer cancelled. Record a new result only if they change their mind.')
          : w.stage === 'awaiting_callback' && w.callback_at ? `${tr('معاودة الاتصال', 'Call back')} · ${formatDate(w.callback_at)}`
            : tr('اتصل بالعميل لتأكيد الطلب', 'Call the customer to confirm the order')}
      </s-heading>
      <Row justify="flex-start">
        <s-text color="subdued">{tr('الهاتف:', 'Phone:')}</s-text>
        <s-text emphasis="bold">{phone || '—'}</s-text>
        {phone && <s-button variant="tertiary" onClick={() => { try { navigator.clipboard.writeText(phone); } catch {} }}>{tr('نسخ', 'Copy')}</s-button>}
        <s-text color="subdued">{tr('المحاولات:', 'Attempts:')} {w.contact_attempts || 0}</s-text>
      </Row>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '8px' }}>
        {CONTACT_OUTCOMES.map(o => (
          <s-button key={o.value} variant={outcome === o.value ? 'primary' : 'secondary'} disabled={!canWork || busy} onClick={() => setOutcome(o.value)}>
            {tr(o.ar, o.en)}
          </s-button>
        ))}
      </div>
      {CALLBACK_OUTCOMES.includes(outcome) && (
        <Field label={callbackRequired ? tr('موعد معاودة الاتصال (مطلوب)', 'Callback time (required)') : tr('موعد معاودة الاتصال (اختياري)', 'Callback time (optional)')}>
          <input type="datetime-local" style={inputStyle} value={callbackAt} min={toDateTimeLocal(new Date().toISOString())} onInput={e => setCallbackAt(e.currentTarget.value)} disabled={!canWork || busy} />
        </Field>
      )}
      {outcome && (
        <s-text-field label={needsNotes ? tr('ملاحظات (مطلوبة)', 'Notes (required)') : tr('ملاحظات (اختياري)', 'Notes (optional)')} value={notes} multiline={3} onInput={e => setNotes(readValue(e))} disabled={!canWork || busy} />
      )}
      <Row justify="flex-end">
        <s-button variant="primary" onClick={save} disabled={!canWork || busy || !outcome || (callbackRequired && !callbackAt) || (needsNotes && !notes.trim())}>
          {outcome === 'customer_confirmed' ? tr('حفظ والمتابعة لطريقة التسليم', 'Save and continue to fulfillment') : tr('حفظ نتيجة المكالمة', 'Save call result')}
        </s-button>
      </Row>
      <ContactHistory logs={data.contactLogs} />
    </s-stack>
  );
}

function ContactHistory({ logs }) {
  if (!logs?.length) return null;
  return (
    <details>
      <summary style={{ cursor: 'pointer', fontSize: '13px' }}>{tr('سجل المكالمات', 'Call history')} ({logs.length})</summary>
      <div style={{ display: 'grid', gap: '6px', marginTop: '8px' }}>
        {logs.map(log => (
          <div key={log.id} style={{ borderBottom: '1px solid #f1f2f3', paddingBottom: '6px' }}>
            <Row justify="flex-start">
              <s-badge tone={outcomeTone(log.outcome)}>{outcomeLabel(log.outcome)}</s-badge>
              <s-text color="subdued">{formatDate(log.created_at)} · {log.employee_name || '—'}</s-text>
            </Row>
            {log.callback_at && <s-text color="subdued">{tr('معاودة:', 'Callback:')} {formatDate(log.callback_at)}</s-text>}
            {log.notes && <div><s-text>{log.notes}</s-text></div>}
          </div>
        ))}
      </div>
    </details>
  );
}

function TypeTask({ ctx, changing, onDone }) {
  const { data, w, canWork, canOverride, busy, run, orderId } = ctx;
  const [type, setType] = useState(changing ? '' : (data.suggestedType || ''));
  const [reason, setReason] = useState('');
  const allowed = changing ? (canWork || canOverride) : canWork;
  return (
    <s-stack gap="base">
      <s-heading>{changing ? tr('تغيير طريقة التسليم', 'Change fulfillment type') : tr('اختر طريقة التسليم مع العميل', 'Choose the fulfillment type with the customer')}</s-heading>
      {!changing && data.suggestedType && (
        <s-text color="subdued">{tr('مقترح من الشحن المختار عند الدفع:', 'Suggested from the checkout rate:')} {typeLabel(data.suggestedType)}</s-text>
      )}
      {!changing && !data.suggestedType && (
        <s-text color="subdued">{tr('لا يوجد ربط لسعر الشحن هذا. اختر مع العميل.', 'No mapping for this checkout rate. Choose with the customer.')}</s-text>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))', gap: '8px' }}>
        {FULFILLMENT_TYPES.filter(t => t.value !== w?.fulfillment_type).map(t => (
          <s-button key={t.value} variant={type === t.value ? 'primary' : 'secondary'} disabled={!allowed || busy} onClick={() => setType(t.value)}>
            {tr(t.ar, t.en)}
          </s-button>
        ))}
      </div>
      {(changing || (w?.fulfillment_type)) && (
        <s-text-field label={tr('سبب التغيير (مطلوب)', 'Reason for the change (required)')} value={reason} onInput={e => setReason(readValue(e))} />
      )}
      <Row justify="flex-end">
        {changing && <s-button variant="tertiary" onClick={onDone}>{tr('إلغاء', 'Cancel')}</s-button>}
        <s-button variant="primary" disabled={!allowed || busy || !type || (changing && !reason.trim())}
          onClick={async () => { const r = await run(() => post('/api/orders/fulfillment/type', { orderId, type, reason })); if (!r?.error && onDone) onDone(); }}>
          {tr('حفظ طريقة التسليم', 'Save fulfillment type')}
        </s-button>
      </Row>
    </s-stack>
  );
}

// Shared footer for in-fulfillment cards: change type, late cancellation, Shipday action.
function FulfillmentFooter({ ctx }) {
  const { w, perms, canWork, canOverride, busy, run, orderId } = ctx;
  const [mode, setMode] = useState('');
  const [notes, setNotes] = useState('');
  const shipdayPending = w.shipday_action && !w.shipday_action_done_at;
  const canShipday = perms.has('dispatch.manage') || canOverride;

  return (
    <s-stack gap="base">
      {shipdayPending && (
        <s-banner tone="warning">
          {w.shipday_action === 'add'
            ? tr('قد لا يكون هذا الطلب في Shipday (اختار العميل شحناً عند الدفع). أضفه في Shipday ثم أكّد هنا.', 'This order may be missing in Shipday (checkout used a shipping rate). Add it in Shipday, then confirm here.')
            : tr('قد يكون هذا الطلب في Shipday رغم أنه لم يعد توصيلاً بسائق. احذفه من Shipday ثم أكّد هنا.', 'This order may be in Shipday although it no longer needs a driver. Remove it from Shipday, then confirm here.')}
          {canShipday && <div style={{ marginTop: '8px' }}><s-button variant="secondary" disabled={busy} onClick={() => run(() => post('/api/orders/fulfillment/action', { orderId, action: 'shipday_done' }))}>{tr('تم في Shipday', 'Done in Shipday')}</s-button></div>}
        </s-banner>
      )}
      <s-divider />
      {mode === 'type' && <TypeTask ctx={ctx} changing onDone={() => setMode('')} />}
      {mode === 'cancel' && (
        <s-stack gap="base">
          <s-text-field label={tr('سبب الإلغاء (مطلوب)', 'Cancellation reason (required)')} value={notes} onInput={e => setNotes(readValue(e))} />
          <Row justify="flex-end">
            <s-button variant="tertiary" onClick={() => setMode('')}>{tr('رجوع', 'Back')}</s-button>
            <s-button tone="critical" variant="primary" disabled={busy || !notes.trim()} onClick={async () => { const r = await run(() => post('/api/orders/workflow/contact', { orderId, outcome: 'customer_cancelled', notes })); if (!r?.error) setMode(''); }}>
              {tr('تأكيد إلغاء العميل', 'Confirm customer cancellation')}
            </s-button>
          </Row>
        </s-stack>
      )}
      {!mode && (canWork || canOverride) && (
        <Row justify="flex-start">
          <s-button variant="tertiary" onClick={() => setMode('type')}>{tr('تغيير طريقة التسليم', 'Change fulfillment type')}</s-button>
          <s-button variant="tertiary" tone="critical" onClick={() => setMode('cancel')}>{tr('العميل ألغى الطلب', 'Customer cancelled')}</s-button>
        </Row>
      )}
    </s-stack>
  );
}

function action(ctx, name, extra = {}) {
  return ctx.run(() => post('/api/orders/fulfillment/action', { orderId: ctx.orderId, action: name, ...extra }));
}

// ---- Branch Pickup ---------------------------------------------------------

function PickupTask({ ctx }) {
  const { w, data, perms, canWork, canOverride, busy, order } = ctx;
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState(w.pickup_location_id || '');
  const [stock, setStock] = useState(null);
  const [stockError, setStockError] = useState('');
  const [scan, setScan] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const scanRef = useRef(null);
  const isBranchStaff = perms.has('pickup.manage');
  const myBranch = data.me?.branchLocationId && data.me.branchLocationId === w.pickup_location_id;
  const canBranchAct = isBranchStaff && (canOverride || myBranch);
  const unpaid = !['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(order.displayFinancialStatus);

  useEffect(() => { api('/api/branches').then(r => setBranches((r.branches || []).filter(b => b.pickup_enabled))).catch(() => {}); }, []);
  useEffect(() => { if (w.fulfillment_status === 'pickup_ready' && scanRef.current) { try { scanRef.current.focus(); } catch {} } }, [w.fulfillment_status]);

  async function checkStock() {
    try {
      setStockError(''); setStock(null);
      setStock(await api('/api/orders/fulfillment/stock', { query: { orderId: ctx.orderId, locationId: branchId } }));
    } catch (err) { setStockError(err.message); }
  }

  const branchName = branches.find(b => b.location_id === w.pickup_location_id)?.location_name || data.branch?.location_name;

  if (w.fulfillment_status === 'pickup_branch_pending' || (w.fulfillment_status === 'pickup_preparing' && (canWork || canOverride) && !isBranchStaff)) {
    return (
      <s-stack gap="base">
        <s-heading>{tr('اختر الفرع الذي سيستلم منه العميل', 'Choose the branch where the customer will collect')}</s-heading>
        {!branches.length && <s-banner tone="warning">{tr('لا توجد فروع مفعّلة للاستلام. فعّلها من الإعدادات.', 'No pickup branches are enabled. Enable them in Settings.')}</s-banner>}
        <s-select label={tr('الفرع', 'Branch')} value={branchId} onChange={e => { setBranchId(readValue(e)); setStock(null); }}>
          <s-option value="">{tr('اختر الفرع', 'Choose branch')}</s-option>
          {branches.map(b => <s-option key={b.location_id} value={b.location_id}>{b.location_name}</s-option>)}
        </s-select>
        {branchId && (
          <Row justify="flex-start">
            <s-button variant="secondary" onClick={checkStock}>{tr('فحص المخزون في هذا الفرع', 'Check stock at this branch')}</s-button>
          </Row>
        )}
        {stockError && <s-banner tone="critical">{stockError}</s-banner>}
        {stock && (
          <s-banner tone={stock.allAvailable ? 'success' : 'warning'}>
            {stock.items.map((i, n) => <div key={n}>{i.title} × {i.quantity} — {tr('متاح', 'available')}: {i.available ?? '—'}</div>)}
            {!stock.allAvailable && <div>{tr('المخزون غير كافٍ في هذا الفرع. اطلب تحويلاً أو اختر فرعاً آخر.', 'Not enough stock at this branch. Request a transfer or choose another branch.')}</div>}
          </s-banner>
        )}
        <Row justify="flex-end">
          <s-button variant="primary" disabled={busy || !branchId || !(canWork || canOverride)} onClick={() => action(ctx, 'set_branch', { locationId: branchId })}>
            {tr('حفظ الفرع وبدء التجهيز', 'Save branch and start preparing')}
          </s-button>
        </Row>
        <FulfillmentFooter ctx={ctx} />
      </s-stack>
    );
  }

  if (w.fulfillment_status === 'pickup_preparing') {
    return (
      <s-stack gap="base">
        <s-heading>{tr('جهّز الطلب في', 'Prepare the order at')} {branchName || tr('الفرع', 'the branch')}</s-heading>
        <s-text color="subdued">{tr('عند التجهيز، يُبلغ Shopify العميل أن الطلب جاهز للاستلام (لطلبات الاستلام من المتجر).', 'When ready, Shopify notifies the customer the order is ready for pickup (for store-pickup orders).')}</s-text>
        {!canBranchAct && <s-banner tone="info">{tr('هذه الخطوة لموظفي الفرع.', 'This step is for the branch staff.')}</s-banner>}
        <Row justify="flex-end">
          <s-button variant="primary" disabled={busy || !canBranchAct} onClick={() => action(ctx, 'mark_ready')}>{tr('الطلب جاهز للاستلام', 'Ready for pickup')}</s-button>
        </Row>
        <FulfillmentFooter ctx={ctx} />
      </s-stack>
    );
  }

  // pickup_ready: scanner handover
  return (
    <s-stack gap="base">
      <s-heading>{tr('تسليم الطلب للعميل في', 'Hand the order to the customer at')} {branchName || tr('الفرع', 'the branch')}</s-heading>
      {unpaid && (
        <s-banner tone="critical">
          {tr('الدفع غير مؤكد في Shopify. سجّل الدفع أولاً (مثلاً في POS). يمكن للمشرف فقط التجاوز مع ذكر السبب.', 'Payment is not confirmed in Shopify. Record the payment first (e.g. in POS). Only a supervisor can override, with a reason.')}
        </s-banner>
      )}
      {!canBranchAct && <s-banner tone="info">{tr('هذه الخطوة لموظفي الفرع.', 'This step is for the branch staff.')}</s-banner>}
      <Field label={tr('امسح الباركود من إيصال الطلب أو اكتب رقم الطلب', 'Scan the packing slip barcode or type the order number')}>
        <input ref={scanRef} style={{ ...inputStyle, fontSize: '18px', fontFamily: 'monospace' }} value={scan} placeholder={order.name}
          onInput={e => setScan(e.currentTarget.value)}
          onKeyDown={e => { if (e.key === 'Enter' && scan && canBranchAct && (!unpaid || overrideReason.trim())) action(ctx, 'handover', { scannedName: scan, overrideReason: unpaid ? overrideReason : undefined }); }}
          disabled={!canBranchAct || busy} />
      </Field>
      {unpaid && canOverride && (
        <s-text-field label={tr('سبب تجاوز الدفع (مشرف، مطلوب)', 'Payment override reason (supervisor, required)')} value={overrideReason} onInput={e => setOverrideReason(readValue(e))} />
      )}
      <Row justify="flex-end">
        <s-button variant="primary" disabled={busy || !canBranchAct || !scan || (unpaid && !(canOverride && overrideReason.trim()))}
          onClick={() => action(ctx, 'handover', { scannedName: scan, overrideReason: unpaid ? overrideReason : undefined })}>
          {tr('تأكيد استلام العميل', 'Confirm customer collected')}
        </s-button>
      </Row>
      <s-text color="subdued">{tr('يتم تنفيذ الطلب في Shopify من مخزون هذا الفرع بدون إرسال بريد للعميل.', 'The order is fulfilled in Shopify from this branch\'s stock without emailing the customer.')}</s-text>
      <FulfillmentFooter ctx={ctx} />
    </s-stack>
  );
}

// ---- Bosta ------------------------------------------------------------------

function BostaTask({ ctx }) {
  const { w, order, perms, canWork, canOverride, busy } = ctx;
  const [reason, setReason] = useState('');
  const canShip = perms.has('orders.inventory_update') || perms.has('dispatch.manage');
  const address = order.shippingAddress;

  if (w.fulfillment_status === 'bosta_address_pending') {
    return (
      <s-stack gap="base">
        <s-heading>{tr('أكّد عنوان الشحن مع العميل', 'Confirm the shipping address with the customer')}</s-heading>
        <s-text>{[address?.address1, address?.address2, address?.city, address?.province].filter(Boolean).join('، ') || '—'}</s-text>
        <s-text color="subdued">{tr('لتعديل العنوان استخدم صفحة الطلب في Shopify.', 'To change the address, edit it on the Shopify order.')}</s-text>
        <Row justify="flex-end">
          <s-button variant="primary" disabled={busy || !(canWork || canOverride)} onClick={() => action(ctx, 'confirm_address')}>{tr('العنوان صحيح', 'Address confirmed')}</s-button>
        </Row>
        <FulfillmentFooter ctx={ctx} />
      </s-stack>
    );
  }

  return (
    <s-stack gap="base">
      <s-heading>
        {w.fulfillment_status === 'bosta_ready_to_ship' ? tr('جهّز الطلب وسلّمه لبوسطة', 'Pack the order and hand it to Bosta')
          : w.fulfillment_status === 'bosta_shipped' ? tr('الشحنة مع بوسطة', 'The shipment is with Bosta')
            : statusLabel(w.fulfillment_status)}
      </s-heading>
      <s-text color="subdued">{tr('تُنشأ الشحنة عبر تكامل بوسطة الحالي. لا يُنشئ التطبيق شحنات.', 'Shipments are created by the existing Bosta integration. This app never creates shipments.')}</s-text>
      {w.tracking_number
        ? <s-banner tone="info">{w.tracking_company || 'Bosta'} · {w.tracking_number}{w.tracking_url && <> · <s-link href={w.tracking_url} target="_blank">{tr('تتبع', 'Track')}</s-link></>}</s-banner>
        : <s-text color="subdued">{tr('لا يوجد رقم تتبع على الطلب في Shopify بعد.', 'No tracking number on the Shopify order yet.')}</s-text>}
      <Row justify="flex-end">
        <s-button variant="secondary" disabled={busy} onClick={() => action(ctx, 'refresh_tracking')}>{tr('تحديث التتبع من Shopify', 'Refresh tracking from Shopify')}</s-button>
        {w.fulfillment_status === 'bosta_shipped' && (perms.has('dispatch.manage') || canOverride) && (
          <s-button variant="primary" disabled={busy} onClick={() => action(ctx, 'mark_delivered')}>{tr('تم التسليم', 'Delivered')}</s-button>
        )}
      </Row>
      {['bosta_ready_to_ship', 'bosta_shipped'].includes(w.fulfillment_status) && canShip && (
        <Row justify="flex-start">
          <div style={{ flex: '1 1 220px' }}><s-text-field label={tr('سبب المرتجع', 'Return reason')} value={reason} onInput={e => setReason(readValue(e))} /></div>
          <s-button variant="tertiary" tone="critical" disabled={busy || !reason.trim()} onClick={() => action(ctx, 'mark_returned', { reason })}>{tr('تسجيل مرتجع', 'Mark returned')}</s-button>
        </Row>
      )}
      <FulfillmentFooter ctx={ctx} />
    </s-stack>
  );
}

// ---- GDL --------------------------------------------------------------------

function GdlTask({ ctx }) {
  const { w, data, perms, canWork, canOverride, busy } = ctx;
  const [rebooking, setRebooking] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [failReason, setFailReason] = useState('');
  const canBook = perms.has('delivery.booking.manage') && (canWork || canOverride || perms.has('dispatch.manage'));
  const booking = data.booking;

  if (w.fulfillment_status === 'gdl_booking_pending' || rebooking) {
    return (
      <s-stack gap="base">
        <BookingPicker ctx={ctx} canBook={canBook} onDone={() => setRebooking(false)} />
        {rebooking && <Row justify="flex-end"><s-button variant="tertiary" onClick={() => setRebooking(false)}>{tr('إلغاء', 'Cancel')}</s-button></Row>}
        <FulfillmentFooter ctx={ctx} />
      </s-stack>
    );
  }

  return (
    <s-stack gap="base">
      <s-heading>{tr('موعد التوصيل محجوز', 'Delivery is booked')}</s-heading>
      {booking && (
        <s-banner tone="success">
          {formatDay(booking.delivery_date)} · {booking.start_time}–{booking.end_time} · {booking.route_code} ({booking.route_name_ar}) · {booking.area_name_ar}
        </s-banner>
      )}
      <s-text color="subdued">{tr('يتم التوصيل بسائقي Shipday. لا يرسل التطبيق الطلب إلى Shipday.', 'Delivered by Shipday drivers. The app does not send the order to Shipday.')}</s-text>
      {w.fulfillment_status === 'gdl_booked' && (
        <>
          <Row justify="flex-start">
            {canBook && <s-button variant="secondary" disabled={busy} onClick={() => setRebooking(true)}>{tr('تغيير الموعد', 'Reschedule')}</s-button>}
            {(perms.has('dispatch.manage') || canOverride) && <s-button variant="primary" disabled={busy} onClick={() => action(ctx, 'mark_delivered')}>{tr('تم التسليم', 'Delivered')}</s-button>}
          </Row>
          {canBook && (
            <Row justify="flex-start">
              <div style={{ flex: '1 1 220px' }}><s-text-field label={tr('سبب إلغاء الحجز', 'Reason to cancel the booking')} value={cancelReason} onInput={e => setCancelReason(readValue(e))} /></div>
              <s-button variant="tertiary" tone="critical" disabled={busy || !cancelReason.trim()} onClick={() => action(ctx, 'cancel_booking', { reason: cancelReason })}>{tr('إلغاء الحجز', 'Cancel booking')}</s-button>
            </Row>
          )}
          {(perms.has('dispatch.manage') || canOverride) && (
            <Row justify="flex-start">
              <div style={{ flex: '1 1 220px' }}><s-text-field label={tr('سبب تعذر التسليم', 'Failed delivery reason')} value={failReason} onInput={e => setFailReason(readValue(e))} /></div>
              <s-button variant="tertiary" tone="critical" disabled={busy || !failReason.trim()} onClick={() => action(ctx, 'mark_failed', { reason: failReason })}>{tr('تعذر التسليم', 'Delivery failed')}</s-button>
            </Row>
          )}
        </>
      )}
      <FulfillmentFooter ctx={ctx} />
    </s-stack>
  );
}

function BookingPicker({ ctx, canBook, onDone }) {
  const { orderId, busy } = ctx;
  const [avail, setAvail] = useState(null);
  const [areaId, setAreaId] = useState('');
  const [choice, setChoice] = useState(null);
  const [loadError, setLoadError] = useState('');

  async function fetchAvail(area) {
    try {
      setLoadError(''); setChoice(null);
      setAvail(await api('/api/delivery/availability', { query: { orderId, areaId: area || undefined, days: 21 } }));
    } catch (err) { setLoadError(err.message); }
  }
  useEffect(() => { fetchAvail(''); }, []);

  if (loadError) return <s-banner tone="critical">{loadError}</s-banner>;
  if (!avail) return <Loading text={tr('جاري تحميل المواعيد المتاحة...', 'Loading available dates...')} />;

  return (
    <s-stack gap="base">
      <s-heading>{tr('اعرض المواعيد المتاحة على العميل واحجز اختياره', 'Offer the available dates to the customer and book their choice')}</s-heading>
      {(avail.needsArea || avail.matched?.length > 1) && (
        <>
          <s-text color="subdued">
            {avail.governorate ? `${tr('المحافظة:', 'Governorate:')} ${avail.governorate.name_ar}. ` : tr('لم يتم التعرف على المحافظة من العنوان. ', 'Governorate not recognised from the address. ')}
            {tr('اختر المنطقة.', 'Choose the area.')}
          </s-text>
          <s-select label={tr('المنطقة', 'Area')} value={areaId} onChange={e => { const v = readValue(e); setAreaId(v); if (v) fetchAvail(v); }}>
            <s-option value="">{tr('اختر المنطقة', 'Choose area')}</s-option>
            {(avail.areas || []).map(a => <s-option key={a.id} value={String(a.id)}>{a.name_ar}{a.name_en ? ` · ${a.name_en}` : ''}</s-option>)}
          </s-select>
        </>
      )}
      {avail.area && <s-text>{tr('المنطقة:', 'Area:')} <s-text emphasis="bold">{avail.area.name_ar}</s-text> · {avail.area.governorate_name_ar}</s-text>}
      {avail.area && !avail.routes.length && <s-banner tone="warning">{tr('لا يوجد خط توصيل نشط لهذه المنطقة.', 'No active route serves this area.')}</s-banner>}
      {avail.routes.map(route => (
        <div key={route.id}>
          <s-text emphasis="bold">{route.code} · {lang.value === 'ar' ? route.name_ar : (route.name_en || route.name_ar)}</s-text>
          {!route.dates.length && <div><s-text color="subdued">{tr('لا توجد أيام تشغيل في الأسابيع القادمة.', 'No operating days in the coming weeks.')}</s-text></div>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '8px', marginTop: '6px' }}>
            {route.dates.flatMap(d => d.slots.map(s => {
              const selected = choice && choice.date === d.date && choice.slotId === s.slotId;
              const full = s.remaining <= 0;
              return (
                <button key={`${d.date}-${s.slotId}`} type="button" disabled={full || !canBook || busy}
                  onClick={() => setChoice({ date: d.date, slotId: s.slotId, label: `${formatDay(d.date)} ${s.start}–${s.end}` })}
                  style={{
                    textAlign: 'start', padding: '8px 10px', borderRadius: '10px', cursor: full ? 'not-allowed' : 'pointer', font: 'inherit',
                    border: selected ? '2px solid #2c6ecb' : '1px solid #c9cccf', background: full ? '#f4f6f8' : selected ? '#e4effa' : '#fff',
                    color: full ? '#8c9196' : '#202223',
                  }}>
                  <div style={{ fontWeight: 600 }}>{formatDay(d.date)}</div>
                  <div style={{ fontSize: '12px' }}>{s.start}–{s.end}</div>
                  <div style={{ fontSize: '12px', color: full ? '#d72c0d' : s.remaining <= 3 ? '#b98900' : '#008060' }}>
                    {full ? tr('مكتمل', 'Full') : `${tr('متبقي', 'Left')} ${s.remaining}/${s.capacity}`}
                  </div>
                </button>
              );
            }))}
          </div>
        </div>
      ))}
      {choice && (
        <s-banner tone="info">{tr('الموعد الذي اختاره العميل:', 'Customer\'s chosen slot:')} {choice.label}</s-banner>
      )}
      <Row justify="flex-end">
        <s-button variant="primary" disabled={!choice || !canBook || busy || !avail.area}
          onClick={async () => { const r = await action(ctx, 'book', { areaId: avail.area.id, slotId: choice.slotId, date: choice.date }); if (!r?.error) onDone?.(); }}>
          {tr('العميل وافق — احجز الموعد', 'Customer agreed — book this slot')}
        </s-button>
      </Row>
    </s-stack>
  );
}

// ---- Express / VIP Express ---------------------------------------------------

function ExpressTask({ ctx, vip }) {
  const { w, perms, canOverride, busy } = ctx;
  const [date, setDate] = useState(w.scheduled_date || '');
  const [win, setWin] = useState(w.scheduled_window || WINDOWS[1]);
  const [failReason, setFailReason] = useState('');
  const isShipping = perms.has('dispatch.manage');
  const canPack = isShipping || perms.has('orders.inventory_update');
  const s = w.fulfillment_status;
  const base = s.replace(/^(express|vip)_/, '');

  return (
    <s-stack gap="base">
      {vip && <s-badge tone="critical">{tr('أولوية VIP', 'VIP priority')}</s-badge>}
      {['pending', 'approved', 'scheduled'].includes(base) && (
        <>
          <s-heading>{base === 'scheduled' ? tr('تم الاتفاق على الموعد — جهّز الطلب', 'Window agreed — pack the order') : tr('اتفق مع العميل على تاريخ وموعد التوصيل', 'Agree the delivery date and window with the customer')}</s-heading>
          {!isShipping && <s-banner tone="info">{tr('تحديد الموعد مسؤولية فريق الشحن.', 'The Shipping Team sets the delivery window.')}</s-banner>}
          {w.scheduled_date && <s-text>{tr('الموعد الحالي:', 'Current window:')} {formatDay(w.scheduled_date)} · {w.scheduled_window}</s-text>}
          {isShipping && (
            <Columns min={180}>
              <Field label={tr('تاريخ التوصيل', 'Delivery date')}>
                <input type="date" style={inputStyle} value={date} min={todayCairo()} onInput={e => setDate(e.currentTarget.value)} />
              </Field>
              <s-select label={tr('الموعد', 'Window')} value={win} onChange={e => setWin(readValue(e))}>
                {WINDOWS.map(x => <s-option key={x} value={x}>{x}</s-option>)}
              </s-select>
            </Columns>
          )}
          <Row justify="flex-end">
            {isShipping && <s-button variant={base === 'scheduled' ? 'secondary' : 'primary'} disabled={busy || !date} onClick={() => action(ctx, 'set_window', { date, window: win })}>{tr('حفظ الموعد', 'Save window')}</s-button>}
            {base === 'scheduled' && <s-button variant="primary" disabled={busy || !canPack} onClick={() => action(ctx, 'mark_packed')}>{tr('تم التغليف', 'Packed')}</s-button>}
          </Row>
        </>
      )}
      {base === 'packed' && (
        <>
          <s-heading>{tr('سلّم الطلب للسائق عبر Shipday', 'Hand over to a driver through Shipday')}</s-heading>
          <s-text color="subdued">{formatDay(w.scheduled_date)} · {w.scheduled_window}</s-text>
          <Row justify="flex-end"><s-button variant="primary" disabled={busy || !isShipping} onClick={() => action(ctx, 'mark_ready_for_driver')}>{tr('جاهز للسائق', 'Ready for driver')}</s-button></Row>
        </>
      )}
      {base === 'ready' && (
        <>
          <s-heading>{tr('عيّن السائق في Shipday وتابع التسليم', 'Assign the driver in Shipday and follow the delivery')}</s-heading>
          <s-text color="subdued">{formatDay(w.scheduled_date)} · {w.scheduled_window}</s-text>
          {(isShipping || canOverride) && (
            <>
              <Row justify="flex-end"><s-button variant="primary" disabled={busy} onClick={() => action(ctx, 'mark_delivered')}>{tr('تم التسليم', 'Delivered')}</s-button></Row>
              <Row justify="flex-start">
                <div style={{ flex: '1 1 220px' }}><s-text-field label={tr('سبب تعذر التسليم', 'Failed delivery reason')} value={failReason} onInput={e => setFailReason(readValue(e))} /></div>
                <s-button variant="tertiary" tone="critical" disabled={busy || !failReason.trim()} onClick={() => action(ctx, 'mark_failed', { reason: failReason })}>{tr('تعذر التسليم', 'Delivery failed')}</s-button>
              </Row>
            </>
          )}
        </>
      )}
      {base === 'failed' && <s-banner tone="critical">{tr('تعذر التسليم. غيّر طريقة التسليم أو أعد الجدولة بتغيير النوع.', 'Delivery failed. Change the fulfillment type to arrange it again.')}</s-banner>}
      <FulfillmentFooter ctx={ctx} />
    </s-stack>
  );
}

function DoneTask({ ctx }) {
  const { w, data } = ctx;
  return (
    <s-stack gap="base">
      <s-heading>{tr('اكتمل الطلب', 'This order is complete')}</s-heading>
      <s-badge tone="success">{statusLabel(w.fulfillment_status)}</s-badge>
      {w.collected_at && <s-text>{tr('تم الاستلام:', 'Collected:')} {formatDate(w.collected_at)}</s-text>}
      {w.payment_override_reason && <s-banner tone="warning">{tr('تجاوز الدفع بواسطة مشرف:', 'Payment override by a supervisor:')} {w.payment_override_reason}</s-banner>}
      {data.sync?.shopify_fulfillment && <SyncLine channel={data.sync.shopify_fulfillment} label={tr('تنفيذ Shopify', 'Shopify fulfillment')} ctx={ctx} channelKey="shopify_fulfillment" />}
    </s-stack>
  );
}

// ---------------------------------------------------------------------------
// Completed steps summary
// ---------------------------------------------------------------------------

function Completed({ ctx }) {
  const { w, data } = ctx;
  if (!w) return null;
  const rows = [];
  if (w.stock_checked_at) rows.push([w.stock_status === 'available' ? tr('المخزون: كل المنتجات متوفرة', 'Stock: all available') : tr('المخزون: غير متوفر', 'Stock: unavailable'), `${w.stock_checked_by_name || '—'} · ${formatDate(w.stock_checked_at)}`, w.stock_notes]);
  if (w.last_contacted_at) rows.push([`${tr('التواصل:', 'Contact:')} ${outcomeLabel(w.contact_status)}`, `${w.last_contacted_by_name || '—'} · ${formatDate(w.last_contacted_at)}`, w.contact_notes]);
  if (w.fulfillment_type) rows.push([`${tr('طريقة التسليم:', 'Fulfillment:')} ${typeLabel(w.fulfillment_type)}`, formatDate(w.fulfillment_updated_at), null]);
  if (data.booking && data.booking.status !== 'cancelled') rows.push([`${tr('الحجز:', 'Booking:')} ${formatDay(data.booking.delivery_date)} ${data.booking.start_time}–${data.booking.end_time} · ${data.booking.route_code}`, data.booking.area_name_ar, null]);
  if (w.scheduled_date) rows.push([`${tr('الموعد:', 'Window:')} ${formatDay(w.scheduled_date)} · ${w.scheduled_window}`, '', null]);
  if (!rows.length) return null;
  return (
    <div style={card}>
      <s-stack gap="small">
        <s-heading>{tr('ما تم إنجازه', 'Completed')}</s-heading>
        {rows.map(([title, meta, note], i) => (
          <div key={i} style={{ borderBottom: '1px solid #f1f2f3', paddingBottom: '6px' }}>
            <Row><s-text>✓ {title}</s-text><s-text color="subdued">{meta}</s-text></Row>
            {note && <s-text color="subdued">{note}</s-text>}
          </div>
        ))}
      </s-stack>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Reference column
// ---------------------------------------------------------------------------

function CustomerCard({ order }) {
  const a = order.shippingAddress;
  return (
    <div style={card}>
      <s-stack gap="small">
        <s-heading>{tr('العميل والطلب', 'Customer and items')}</s-heading>
        <s-text emphasis="bold">{a?.name || order.email || tr('عميل زائر', 'Guest')}</s-text>
        <s-text>{a?.phone || order.phone || '—'} {order.email ? `· ${order.email}` : ''}</s-text>
        <s-text color="subdued">{[a?.address1, a?.address2, a?.city, a?.province].filter(Boolean).join('، ') || tr('لا يوجد عنوان', 'No address')}</s-text>
        {order.shippingLines?.nodes?.[0] && <s-text color="subdued">{tr('الشحن عند الدفع:', 'Checkout rate:')} {order.shippingLines.nodes[0].title}</s-text>}
        <s-divider />
        {(order.lineItems?.nodes || []).map((li, i) => (
          <Row key={i}><s-text>{li.title} × {li.quantity}</s-text><s-text color="subdued">{li.sku || ''}</s-text></Row>
        ))}
        <Row><s-text emphasis="bold">{tr('الإجمالي', 'Total')}</s-text><s-text emphasis="bold">{formatMoney(order.totalPriceSet?.shopMoney)}</s-text></Row>
      </s-stack>
    </div>
  );
}

function SyncLine({ channel, label, ctx, channelKey }) {
  const tone = { synced: 'success', preview: 'warning', pending: 'warning', failed: 'critical', blocked: 'critical', conflict: 'critical' }[channel.status] || 'neutral';
  const text = {
    synced: tr('متزامن مع Shopify', 'In sync with Shopify'),
    preview: tr('وضع المعاينة: لم يُكتب في Shopify', 'Preview mode: not written to Shopify'),
    pending: tr('قيد المزامنة', 'Sync pending'),
    failed: tr('فشلت المزامنة، ستُعاد تلقائياً', 'Sync failed; retrying automatically'),
    blocked: tr('بانتظار صلاحية Shopify', 'Waiting for Shopify permission'),
    conflict: tr('تعارض: تغيّر في Shopify', 'Conflict: changed in Shopify'),
  }[channel.status] || channel.status;
  const canRetry = ctx.perms.has('orders.reassign') || ctx.perms.has('integrations.manage');
  return (
    <div style={{ borderTop: '1px solid #f1f2f3', paddingTop: '6px' }}>
      <Row>
        <s-text color="subdued">{label}</s-text>
        <s-badge tone={tone}>{text}</s-badge>
      </Row>
      {channel.lastError && channel.status !== 'synced' && <s-text color="subdued">{channel.lastError}</s-text>}
      {canRetry && ['failed', 'blocked'].includes(channel.status) && (
        <s-button variant="tertiary" disabled={ctx.busy} onClick={() => ctx.run(() => post('/api/sync/retry', { orderId: ctx.orderId, channel: channelKey }))}>{tr('إعادة المحاولة', 'Retry now')}</s-button>
      )}
    </div>
  );
}

function NoteCard({ ctx }) {
  const { order, data, busy, run, orderId } = ctx;
  const [editing, setEditing] = useState(false);
  const [base, setBase] = useState('');
  const [text, setText] = useState('');
  const [conflictNote, setConflictNote] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [err, setErr] = useState('');

  async function startEdit() {
    try {
      setErr(''); setConflictNote(null);
      const r = await api('/api/orders/note', { query: { orderId } });
      setBase(r.note || ''); setText(r.note || ''); setEditing(true);
    } catch (e) { setErr(e.message); }
  }

  async function save() {
    setErr('');
    try {
      await post('/api/orders/note', { orderId, baseNote: base, note: text, confirmClear });
      setEditing(false); setConfirmClear(false);
      await run(async () => ({ message: tr('تم حفظ الملاحظة', 'Note saved') }));
    } catch (e) {
      if (e.code === 'conflict') { setConflictNote(e.body?.current ?? ''); setErr(e.message); }
      else if (e.code === 'confirm_clear') { setConfirmClear(true); setErr(tr('اضغط حفظ مرة أخرى لتأكيد مسح الملاحظة.', 'Press save again to confirm clearing the note.')); }
      else setErr(e.message);
    }
  }

  return (
    <div style={card}>
      <s-stack gap="small">
        <Row>
          <s-heading>{tr('ملاحظة الطلب في Shopify', 'Shopify order note')}</s-heading>
          {!editing && <s-button variant="tertiary" disabled={busy} onClick={startEdit}>{tr('تعديل', 'Edit')}</s-button>}
        </Row>
        {err && <s-banner tone="critical">{err}</s-banner>}
        {!editing && <s-text>{order.note || tr('لا توجد ملاحظة', 'No note')}</s-text>}
        {editing && (
          <>
            {conflictNote !== null && (
              <s-banner tone="warning">
                <div>{tr('النص الحالي في Shopify:', 'Current text in Shopify:')}</div>
                <div style={{ whiteSpace: 'pre-wrap', marginTop: '4px' }}>{conflictNote || '—'}</div>
                <div style={{ marginTop: '6px' }}>
                  <s-button variant="secondary" onClick={() => { setText(`${conflictNote}\n${text}`.trim()); setBase(conflictNote); setConflictNote(null); setErr(''); }}>{tr('دمج النصين', 'Combine both')}</s-button>
                  <s-button variant="tertiary" onClick={() => { setText(conflictNote); setBase(conflictNote); setConflictNote(null); setErr(''); }}>{tr('استخدام نص Shopify', 'Use Shopify version')}</s-button>
                </div>
              </s-banner>
            )}
            <textarea style={{ ...inputStyle, minHeight: '90px' }} value={text} onInput={e => setText(e.currentTarget.value)} maxLength={5000} />
            <s-text color="subdued">{tr('قد يظهر هذا النص للسائقين في Shipday. اكتب تعليمات العميل فقط.', 'Drivers may see this text in Shipday. Keep it to customer delivery instructions.')}</s-text>
            <Row justify="flex-end">
              <s-button variant="tertiary" onClick={() => { setEditing(false); setErr(''); setConflictNote(null); }}>{tr('إلغاء', 'Cancel')}</s-button>
              <s-button variant="primary" disabled={busy || conflictNote !== null} onClick={save}>{tr('حفظ', 'Save')}</s-button>
            </Row>
          </>
        )}
        {data.sync?.shopify_note && <SyncLine channel={data.sync.shopify_note} label={tr('الملاحظة', 'Note')} ctx={ctx} channelKey="shopify_note" />}
      </s-stack>
    </div>
  );
}

function TagsCard({ ctx }) {
  const { data } = ctx;
  const managed = new Set(data.tags?.desired || []);
  const current = data.tags?.current || [];
  const preview = data.sync?.shopify_tags?.preview;
  return (
    <div style={card}>
      <s-stack gap="small">
        <s-heading>{tr('وسوم Shopify', 'Shopify tags')}</s-heading>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {current.length === 0 && <s-text color="subdued">{tr('لا توجد وسوم', 'No tags')}</s-text>}
          {current.map(tag => <s-badge key={tag} tone={managed.has(tag) ? 'info' : 'neutral'}>{tag}</s-badge>)}
        </div>
        {data.sync?.shopify_tags?.status === 'preview' && preview && (preview.add?.length || preview.remove?.length) ? (
          <s-text color="subdued">
            {tr('سيُضاف عند التفعيل:', 'Would add when live:')} {(preview.add || []).join(', ') || '—'}
            {preview.remove?.length ? ` · ${tr('سيُزال:', 'would remove:')} ${preview.remove.join(', ')}` : ''}
          </s-text>
        ) : null}
        <s-text color="subdued">{tr('الوسوم الملوّنة يديرها التطبيق. لا تُمس الوسوم الأخرى.', 'Highlighted tags are managed by the app. Other tags are never touched.')}</s-text>
        {data.sync?.shopify_tags && <SyncLine channel={data.sync.shopify_tags} label={tr('الوسوم', 'Tags')} ctx={ctx} channelKey="shopify_tags" />}
      </s-stack>
    </div>
  );
}

const TIMELINE_TEXT = {
  'order.claim': ['استلم الطلب', 'Claimed the order'],
  'order.assign': ['عيّن الطلب', 'Assigned the order'],
  'order.reassign': ['أعاد تعيين الطلب', 'Reassigned the order'],
  'sales.stock_check': ['سجّل فحص المخزون', 'Recorded the stock check'],
  'sales.contact': ['سجّل نتيجة مكالمة', 'Recorded a call result'],
  'fulfillment.type_set': ['اختار طريقة التسليم', 'Chose the fulfillment type'],
  'fulfillment.type_change': ['غيّر طريقة التسليم', 'Changed the fulfillment type'],
  'fulfillment.book': ['حجز موعد التوصيل', 'Booked the delivery'],
  'fulfillment.reschedule': ['غيّر موعد التوصيل', 'Rescheduled the delivery'],
  'fulfillment.cancel_booking': ['ألغى الحجز', 'Cancelled the booking'],
  'fulfillment.set_branch': ['اختار فرع الاستلام', 'Chose the pickup branch'],
  'fulfillment.mark_ready': ['جهّز الطلب للاستلام', 'Marked ready for pickup'],
  'fulfillment.handover': ['سلّم الطلب للعميل', 'Handed the order to the customer'],
  'fulfillment.confirm_address': ['أكّد العنوان', 'Confirmed the address'],
  'fulfillment.mark_shipped': ['سجّل الشحن مع بوسطة', 'Recorded shipped with Bosta'],
  'fulfillment.refresh_tracking': ['حدّث التتبع', 'Refreshed tracking'],
  'fulfillment.mark_returned': ['سجّل مرتجع', 'Marked returned'],
  'fulfillment.set_window': ['حدد موعد التوصيل', 'Set the delivery window'],
  'fulfillment.mark_packed': ['غلّف الطلب', 'Packed the order'],
  'fulfillment.mark_ready_for_driver': ['جهّز الطلب للسائق', 'Marked ready for driver'],
  'fulfillment.mark_delivered': ['سجّل التسليم', 'Marked delivered'],
  'fulfillment.mark_failed': ['سجّل تعذر التسليم', 'Marked delivery failed'],
  'fulfillment.shipday_done': ['أكّد إجراء Shipday', 'Confirmed the Shipday action'],
  'order.note_edit': ['عدّل ملاحظة الطلب', 'Edited the order note'],
};

function TimelineCard({ ctx }) {
  const items = ctx.data.timeline || [];
  return (
    <div style={card}>
      <s-stack gap="small">
        <s-heading>{tr('سجل النشاط', 'Activity timeline')}</s-heading>
        {!items.length && <s-text color="subdued">{tr('لا يوجد نشاط بعد', 'No activity yet')}</s-text>}
        {items.slice(0, 40).map((item, i) => {
          const label = TIMELINE_TEXT[item.action] ? tr(...TIMELINE_TEXT[item.action]) : item.action;
          const detail = item.after?.contact_status ? outcomeLabel(item.after.contact_status)
            : item.after?.type ? typeLabel(item.after.type)
              : item.after?.date ? `${item.after.date}${item.after.route ? ` · ${item.after.route}` : ''}`
                : item.after?.status ? statusLabel(item.after.status) : '';
          const reason = item.metadata?.reason;
          return (
            <div key={i} style={{ borderInlineStart: '2px solid #e1e3e5', paddingInlineStart: '10px' }}>
              <s-text>{label}{detail ? ` · ${detail}` : ''}</s-text>
              <div><s-text color="subdued">{item.actor || tr('النظام', 'System')} · {formatDate(item.at)}{reason ? ` · ${reason}` : ''}</s-text></div>
            </div>
          );
        })}
      </s-stack>
    </div>
  );
}
