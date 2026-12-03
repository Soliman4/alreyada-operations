// Operations Phase 1 (SOP Part 3 §6 stage 2, §8, §9): order confirmation,
// SOP stage stepper and the cancellation-risk (Retention) decision.
import { useState } from 'preact/hooks';
import { post, newIdempotencyKey } from '../lib/api.js';
import {
  tr, formatDate, opsStageLabel, opsStageTone, confirmationLabel, CONFIRM_OUTCOMES, CHECKLIST, MISSING,
  SOURCES, sourceLabel, segmentLabel, isHighValue, slaLabel, slaTone, CHANNELS, TEMPLATES,
  orderStatusLabel, orderStatusTone, delayText, eventSourceLabel, approvalStatusLabel, approvalStatusTone, checklistLabel,
} from '../lib/i18n.js';
import {
  Badge, Alert, Button, Select, TextField, DateTimeField, Checkbox, ChoiceCards, Confirm, Stack, Row, End, Panel, Muted, Strong, P,
} from '../ui/kit.jsx';

const PENDING = ['pending', 'not_reached', 'data_missing'];

// Steps of the delivery journey (SOP §6). Index of the current step per stage.
const JOURNEY = [
  ['created', 'استلام الطلب', 'Order created'],
  ['confirmation', 'التأكيد', 'Confirmation'],
  ['readiness', 'المخزون والتجهيز', 'Stock & preparation'],
  ['scheduled', 'موعد التوصيل', 'Delivery scheduled'],
  ['out_for_delivery', 'خرج للتوصيل', 'Out for delivery'],
  ['result', 'النتيجة', 'Delivery result'],
];
const CURRENT = { created: 1, confirmation: 1, confirmed: 2, preparing: 2, ready: 3, scheduled: 4, out_for_delivery: 4, failed: 5, returned: 5 };

export function journeySteps(ops) {
  if (!ops) return null;
  let stage = ops.opsStage;
  if (stage === 'cancel_risk' || stage === 'cancelled') {
    const prior = [...(ops.stageEvents || [])].reverse().find(e => !['cancel_risk', 'cancelled'].includes(e.to_stage));
    stage = prior?.to_stage || 'created';
  }
  const done = ['delivered', 'closed'].includes(stage);
  const idx = done ? JOURNEY.length : (CURRENT[stage] ?? 1);
  return JOURNEY.map(([, ar, en], i) => ({ label: tr(ar, en), state: i < idx ? 'done' : i === idx ? 'current' : 'todo' }));
}

// Journey history: every stage change with who moved it (employee, Shopify or
// the system) and when. Read-only.
export function JourneyLog({ ops }) {
  const events = ops?.stageEvents || [];
  if (!events.length) return null;
  return (
    <Stack gap="small-200">
      {events.map((e, i) => (
        <Row key={i}>
          <Badge tone={opsStageTone(e.to_stage)}>{opsStageLabel(e.to_stage)}</Badge>
          <Badge>{eventSourceLabel(e.source)}</Badge>
          <Muted>{[formatDate(e.created_at), e.actor].filter(Boolean).join(' · ')}</Muted>
        </Row>
      ))}
    </Stack>
  );
}

// Badges for the status strip.
export function OpsBadges({ ops }) {
  if (!ops) return null;
  return (
    <>
      <Badge tone={opsStageTone(ops.opsStage)}>{opsStageLabel(ops.opsStage)}</Badge>
      {PENDING.includes(ops.confirmation) && <Badge tone="warning">{confirmationLabel(ops.confirmation)}</Badge>}
      {isHighValue(ops.segment) && <Badge tone="caution">{segmentLabel(ops.segment)}</Badge>}
      {ops.orderSource && <Badge>{sourceLabel(ops.orderSource)}</Badge>}
      {ops.shopifyCancelledAt && <Badge tone="critical">{tr('ملغي في Shopify', 'Cancelled in Shopify')}</Badge>}
      {ops.orderStatus && ops.orderStatus !== 'open' && <Badge tone={orderStatusTone(ops.orderStatus)}>{orderStatusLabel(ops.orderStatus)}</Badge>}
      {ops.delay?.delayed && <Badge tone="critical" icon="alert-triangle">{tr('متأخر', 'Delayed')}: {delayText(ops.delay)}</Badge>}
    </>
  );
}

function SlaLine({ sla }) {
  if (!sla || sla.state === 'done') return null;
  return (
    <Row>
      <Badge tone={sla.priority === 'P1' ? 'critical' : 'neutral'}>{sla.priority}</Badge>
      <Badge tone={slaTone(sla.state)}>{slaLabel(sla.state)}</Badge>
      {sla.escalated && <Badge tone="critical">{tr('مُصعّد للمشرف', 'Escalated to shift manager')}</Badge>}
      <Muted>
        {sla.firstActionAt
          ? `${tr('المستهدف', 'Target')}: ${formatDate(sla.targetDue)}`
          : `${tr('أول إجراء قبل', 'First action by')}: ${formatDate(sla.firstActionDue)}`}
      </Muted>
    </Row>
  );
}

// Next attempt in the "no answer" sequence: 1 call, 2 message, 3 second call.
const STEP_CHANNEL = { 1: 'call', 2: 'whatsapp', 3: 'call' };
const STEP_DELAY_MIN = { 1: 10, 2: 120 };
function localIn(minutes) {
  // Suggested next contact, rounded to the half hour and kept inside 10:00-22:00.
  const d = new Date(Date.now() + minutes * 60000);
  const m = d.getMinutes();
  if (m > 30) { d.setHours(d.getHours() + 1); d.setMinutes(0); } else if (m > 0) d.setMinutes(30);
  if (d.getHours() < 10) { d.setHours(10); d.setMinutes(0); }
  if (d.getHours() >= 22) { d.setDate(d.getDate() + 1); d.setHours(10); d.setMinutes(0); }
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ConfirmationCard({ ctx }) {
  const { data, perms, assignment, isSupervisor, orderId, run, busy } = ctx;
  const ops = data.operations;
  const attempts = (data.contactLogs || []).filter(l => l.purpose === 'confirmation');
  const noAnswer = attempts.filter(l => l.outcome === 'no_answer').length;
  const nextStep = Math.min(3, noAnswer + 1);
  const [outcome, setOutcome] = useState('');
  const [checks, setChecks] = useState(() => Object.fromEntries(Object.keys(CHECKLIST).map(k => [k, false])));
  const [missing, setMissing] = useState([]);
  const [source, setSource] = useState(ops?.orderSource || '');
  const [channel, setChannel] = useState(STEP_CHANNEL[nextStep]);
  const [next, setNext] = useState('');
  const [notes, setNotes] = useState('');
  const [exReason, setExReason] = useState('');
  const [exKey, setExKey] = useState(newIdempotencyKey);
  if (!ops || !PENDING.includes(ops.confirmation) || ops.cancelRisk?.open || ctx.w?.stage === 'cancelled') return null;
  const can = perms.has('orders.confirm') && (isSupervisor || assignment?.isAssignedToMe);
  const allChecked = Object.values(checks).every(Boolean);
  const unchecked = Object.keys(checks).filter(k => !checks[k]);
  const ex = ops.exception;
  // An approved exception covers exactly the items it lists, once.
  const exCovers = ex?.status === 'approved' && unchecked.every(k => (ex.items || []).includes(k));
  const exOpen = ex && ['pending', 'approved'].includes(ex.status);
  const needsNext = (outcome === 'not_reached' && nextStep < 3) || outcome === 'callback';
  const ready = outcome
    && (outcome !== 'confirmed' || allChecked || exCovers)
    && (outcome !== 'data_missing' || missing.length > 0)
    && (outcome !== 'changed_mind' || notes.trim())
    && (!needsNext || next);
  const save = () => run('confirm', () => post('/api/orders/confirmation', {
    orderId, outcome, checklist: checks, missingFields: missing, orderSource: source || undefined,
    channel, nextContactAt: next ? new Date(next).toISOString() : undefined, notes,
  }));
  return (
    <s-section heading={`${tr('تأكيد الطلب مع العميل', 'Confirm the order with the customer')} · ${confirmationLabel(ops.confirmation)}`}>
      <Stack>
        <SlaLine sla={ops.sla} />
        {ops.confirmation === 'not_reached' && <Alert tone="critical">{tr('اكتمل تسلسل الاتصال بدون رد. المشرف يقرر الخطوة التالية.', 'The contact sequence ended without an answer. The shift manager decides the next step.')}</Alert>}
        {ops.confirmation === 'data_missing' && ops.missing?.length > 0 && <Alert tone="warning">{tr('بيانات ناقصة', 'Missing data')}: {ops.missing.map(m => tr(...(MISSING[m] || [m, m]))).join('، ')}</Alert>}
        {attempts.length > 0 && (
          <Panel>
            <Stack gap="small-200">
              <Strong>{tr('محاولات التأكيد', 'Confirmation attempts')} ({attempts.length})</Strong>
              {attempts.slice(0, 5).map(l => (
                <Muted key={l.id}>
                  {formatDate(l.created_at)} · {l.employee_name || '—'} · {tr(...(CHANNELS[l.channel] || ['—', '—']))}
                  {l.sequence_step ? ` · ${tr('محاولة', 'attempt')} ${l.sequence_step}/3` : ''}
                  {l.next_contact_at ? ` · ${tr('التالية', 'next')} ${formatDate(l.next_contact_at)}` : ''}
                </Muted>
              ))}
            </Stack>
          </Panel>
        )}
        {!can && <Alert tone="info">{perms.has('orders.confirm') ? tr('استلم الطلب لتأكيده مع العميل.', 'Claim the order to confirm it with the customer.') : tr('التأكيد مسؤولية مكتب تأكيد الطلبات.', 'The Order Confirmation desk confirms orders.')}</Alert>}
        {can && (
          <Stack>
            <ChoiceCards label={tr('نتيجة التواصل', 'Contact result')} value={outcome} onValue={v => { setOutcome(v); setNext(v === 'not_reached' && nextStep < 3 ? localIn(STEP_DELAY_MIN[nextStep]) : ''); }}
              options={CONFIRM_OUTCOMES.map(o => ({ value: o.value, label: tr(o.ar, o.en), hint: tr(o.hint_ar, o.hint_en) }))} />

            {outcome === 'confirmed' && (
              <Panel>
                <Stack gap="small-200">
                  <Strong>{tr('راجع مع العميل', 'Verify with the customer')}</Strong>
                  {Object.entries(CHECKLIST).map(([k, [ar, en]]) => (
                    <Checkbox key={k} label={tr(ar, en)} checked={checks[k]} onChange={v => setChecks({ ...checks, [k]: v })} />
                  ))}
                  {!allChecked && <ExceptionBox ex={ex} exOpen={exOpen} exCovers={exCovers} unchecked={unchecked} reason={exReason} setReason={setExReason}
                    busy={busy === 'exception'} onRequest={() => run('exception', () => post('/api/approvals', { action: 'request', orderId, items: unchecked, reason: exReason.trim() }, { idempotencyKey: exKey }),
                      { success: tr('الاستثناء اتبعت للمشرف. الطلب مااتأكدش لسه.', 'Exception sent to the shift manager. The order is not confirmed yet.') }).then(r => { if (r && !r.error) { setExReason(''); setExKey(newIdempotencyKey()); } })} />}
                  <Select label={tr('مصدر الطلب', 'Order source')} value={source} onValue={setSource}
                    options={[{ value: '', label: tr('كما في Shopify', 'As in Shopify') }, ...Object.entries(SOURCES).map(([v, [ar, en]]) => ({ value: v, label: tr(ar, en) }))]} />
                </Stack>
              </Panel>
            )}

            {outcome === 'not_reached' && (
              <Stack gap="small-300">
                <P subdued>{tr(`المحاولة ${nextStep} من 3`, `Attempt ${nextStep} of 3`)}: {nextStep === 1 ? tr('مكالمة', 'call') : nextStep === 2 ? tr('رسالة واتساب بعد 5–10 دقائق', 'WhatsApp message after 5–10 minutes') : tr('مكالمة ثانية في نفس اليوم', 'second call the same day')}</P>
                {nextStep === 2 && <s-text-area label={tr('نص الرسالة (انسخه)', 'Message text (copy it)')} value={TEMPLATES.not_reached} readOnly rows={3} />}
                {nextStep >= 3 && <Alert tone="warning">{tr('هذه آخر محاولة: سيُعلَّم الطلب "لم يتم الوصول" ويظهر للمشرف.', 'This is the last attempt: the order is flagged "not reached" for the shift manager.')}</Alert>}
              </Stack>
            )}

            {outcome === 'data_missing' && (
              <Panel>
                <Stack gap="small-200">
                  <Strong>{tr('ما الناقص؟', 'What is missing?')}</Strong>
                  {Object.entries(MISSING).map(([k, [ar, en]]) => (
                    <Checkbox key={k} label={tr(ar, en)} checked={missing.includes(k)} onChange={v => setMissing(v ? [...missing, k] : missing.filter(x => x !== k))} />
                  ))}
                </Stack>
              </Panel>
            )}

            {outcome === 'changed_mind' && <Alert tone="warning">{tr('لن يُلغى الطلب. يُسجل كخطر إلغاء ويقرر المشرف مع العميل (Retention).', 'The order is not cancelled. It is recorded as a cancellation risk and the shift manager decides with the customer (Retention).')}</Alert>}

            {outcome && outcome !== 'confirmed' && outcome !== 'changed_mind' && (
              <Select label={tr('وسيلة التواصل', 'Channel')} value={channel} onValue={setChannel}
                options={Object.entries(CHANNELS).map(([v, [ar, en]]) => ({ value: v, label: tr(ar, en) }))} />
            )}
            {(needsNext || outcome === 'data_missing') && (
              <DateTimeField label={needsNext ? tr('موعد التواصل التالي (مطلوب)', 'Next contact (required)') : tr('موعد التواصل التالي (اختياري)', 'Next contact (optional)')}
                value={next} onValue={setNext} hint={tr('بتوقيت جهازك', 'Your device time')} />
            )}
            {outcome && outcome !== 'confirmed' && (
              <TextField multiline label={outcome === 'changed_mind' ? tr('سبب العميل (مطلوب)', 'Customer reason (required)') : tr('ملاحظات (اختياري)', 'Notes (optional)')} value={notes} onValue={setNotes} />
            )}
            {outcome === 'confirmed' && <s-text-area label={tr('نص التأكيد (انسخه عند الحاجة)', 'Confirmation text (copy if needed)')} value={TEMPLATES.confirmation} readOnly rows={3} />}
            <End>
              <Button variant={outcome === 'changed_mind' ? 'critical' : 'primary'} disabled={!ready} busy={busy === 'confirm'} onClick={save}>
                {outcome === 'confirmed' ? tr('تأكيد الطلب', 'Confirm order') : tr('حفظ النتيجة', 'Save result')}
              </Button>
            </End>
          </Stack>
        )}
      </Stack>
    </s-section>
  );
}

// Confirmation exception (Nile P1): when checklist items cannot be verified, the
// agent asks a team leader. The approver is never the requester (server rule).
function ExceptionBox({ ex, exOpen, exCovers, unchecked, reason, setReason, busy, onRequest }) {
  if (exCovers) return <Alert tone="success">{tr('فيه استثناء متوافق عليه للبنود دي. تقدر تأكد الطلب.', 'An approved exception covers these items. You can confirm the order.')}</Alert>;
  if (ex?.status === 'pending') {
    return <Alert tone="info" title={approvalStatusLabel('pending')}>{tr('طلب الاستثناء عند المشرف', 'The exception request is with the shift manager')}: {(ex.items || []).map(checklistLabel).join(tr('، ', ', '))}</Alert>;
  }
  return (
    <Stack gap="small-200">
      {ex && !exOpen && <Row><Badge tone={approvalStatusTone(ex.status)}>{approvalStatusLabel(ex.status)}</Badge>{ex.decision_note ? <Muted>{ex.decision_note}</Muted> : null}</Row>}
      {ex?.status === 'approved' && !exCovers && <Alert tone="warning">{tr('الاستثناء المتوافق عليه مايغطيش كل البنود الناقصة.', 'The approved exception does not cover every missing item.')}</Alert>}
      <Muted>{tr('مش قادر تتأكد من', 'Cannot verify')}: {unchecked.map(checklistLabel).join(tr('، ', ', '))}. {tr('اطلب استثناء من المشرف، أو كمّل مع العميل.', 'Ask the shift manager for an exception, or complete it with the customer.')}</Muted>
      {!exOpen && (
        <>
          <TextField multiline label={tr('سبب الاستثناء (مطلوب)', 'Reason for the exception (required)')} value={reason} onValue={setReason} maxLength={1000} />
          <End><Button disabled={reason.trim().length < 3} busy={busy} onClick={onRequest}>{tr('اطلب استثناء', 'Request exception')}</Button></End>
        </>
      )}
    </Stack>
  );
}

// Cancellation risk: visible to everyone, decided by a supervisor (Retention).
export function CancelRiskCard({ ctx }) {
  const { data, isSupervisor, orderId, run, busy } = ctx;
  const risk = data.operations?.cancelRisk;
  const [notes, setNotes] = useState('');
  const [confirm, setConfirm] = useState(false);
  if (!risk?.open) return null;
  return (
    <s-section heading={tr('خطر إلغاء — بانتظار قرار المشرف (Retention)', 'Cancellation risk — awaiting the shift manager (Retention)')}>
      <Stack>
        <Alert tone="critical" title={tr('لا تلغِ الطلب مباشرة', 'Do not cancel the order directly')}>
          {risk.reason || '—'} · {formatDate(risk.at)}
        </Alert>
        {!isSupervisor && <P subdued>{tr('المشرف يتواصل مع العميل ويسجل النتيجة. الطلب متوقف حتى القرار.', 'The shift manager talks to the customer and records the outcome. The order is on hold until then.')}</P>}
        {isSupervisor && (
          <Stack gap="small-300">
            <TextField multiline label={tr('نتيجة محادثة الاحتفاظ بالعميل (مطلوب)', 'Retention conversation outcome (required)')} value={notes} onValue={setNotes} />
            <End>
              <Button variant="danger-plain" disabled={!notes.trim()} onClick={() => setConfirm(true)}>{tr('اعتماد الإلغاء', 'Approve cancellation')}</Button>
              <Button variant="primary" disabled={!notes.trim()} busy={busy === 'retain'} onClick={() => run('retain', () => post('/api/orders/cancel-risk', { orderId, decision: 'retained', notes }))}>{tr('تم الاحتفاظ بالعميل', 'Customer retained')}</Button>
            </End>
          </Stack>
        )}
      </Stack>
      {confirm && (
        <Confirm title={tr('اعتماد الإلغاء', 'Approve cancellation')} tone="critical" confirmLabel={tr('اعتماد', 'Approve')}
          message={tr('سيُلغى الطلب في التطبيق، ويُحرر أي موعد، وتُزال وسوم التطبيق. الطلب في Shopify لا يُلغى ولا يُسترد تلقائياً: افعل ذلك من Shopify إن لزم.', 'The order is cancelled in the app, any slot is released and the app tags are removed. The Shopify order is not cancelled or refunded automatically: do that in Shopify if needed.')}
          onConfirm={() => run('cancel', () => post('/api/orders/cancel-risk', { orderId, decision: 'cancel_approved', notes }))}
          onClose={() => setConfirm(false)} />
      )}
    </s-section>
  );
}
