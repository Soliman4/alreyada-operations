// Nile P1 · Confirmation-exception approvals in My Work. Approvers see every
// pending request except their own; other staff see their own requests.
// The Worker refuses self-approval; the UI only hides the buttons.
import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, post, newIdempotencyKey, orderNumericId } from '../lib/api.js';
import { tr, ltr, formatDate, approvalStatusLabel, approvalStatusTone, checklistLabel } from '../lib/i18n.js';
import { Card, Badge, Alert, Button, Modal, TextField, Empty, List, Stack, Row, Muted, Strong, useAction } from '../ui/kit.jsx';

export default function ApprovalsCard({ canDecide, onChange }) {
  const location = useLocation();
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [deciding, setDeciding] = useState(null);
  const load = async () => {
    try { setError(''); setItems((await api('/api/approvals', { query: { status: 'pending' } })).approvals || []); }
    catch (err) { setError(err.message); }
  };
  useEffect(() => { load(); }, []);
  if (items && items.length === 0 && !canDecide) return null;

  return (
    <Card title={canDecide ? tr('موافقات مستنياك', 'Approvals waiting for you') : tr('طلبات الاستثناء بتاعتك', 'Your exception requests')}>
      {error && <Alert tone="critical">{error}</Alert>}
      {items && items.length === 0 && <Empty icon="check" title={tr('مفيش موافقات مستنية', 'No approvals waiting')} />}
      {items && items.length > 0 && (
        <List>
          {items.map(a => (
            <s-box key={a.id} paddingBlock="small-300" paddingInline="base">
              <Stack gap="small-200">
                <Row>
                  <s-link onClick={() => location.route(`/orders/${orderNumericId(a.shopify_order_id)}`)}>{ltr(a.order_name || `#${orderNumericId(a.shopify_order_id)}`)}</s-link>
                  <Strong>{tr('استثناء تأكيد', 'Confirmation exception')}</Strong>
                  <Badge tone={approvalStatusTone(a.status)}>{approvalStatusLabel(a.status)}</Badge>
                </Row>
                <Muted>{`${tr('ناقص', 'Missing')}: ${a.items.map(checklistLabel).join(tr('، ', ', '))} · ${a.requested_by} · ${formatDate(a.created_at)}`}</Muted>
                <s-text>{a.reason}</s-text>
                {a.canDecide && <Row><Button variant="primary" onClick={() => setDeciding(a)}>{tr('قرّر', 'Decide')}</Button></Row>}
              </Stack>
            </s-box>
          ))}
        </List>
      )}
      {deciding && <DecideModal request={deciding} onClose={() => setDeciding(null)} onDone={() => { setDeciding(null); load(); onChange?.(); }} />}
    </Card>
  );
}

function DecideModal({ request, onClose, onDone }) {
  const [note, setNote] = useState('');
  const [key] = useState(newIdempotencyKey);
  const action = useAction();
  const decide = async decision => {
    const r = await action.run(decision, () => post('/api/approvals', { action: 'decide', id: request.id, decision, note }, { idempotencyKey: `${key}-${decision}` }),
      { success: decision === 'approved' ? tr('الاستثناء اتوافق عليه', 'Exception approved') : tr('الاستثناء اترفض', 'Exception rejected') });
    if (r && !r.error) onDone();
  };
  return (
    <Modal title={tr('قرار استثناء التأكيد', 'Confirmation exception decision')} onClose={onClose} actions={<>
      <Button slot="secondary-actions" variant="danger" disabled={!note.trim()} busy={action.busy === 'rejected'} onClick={() => decide('rejected')}>{tr('رفض', 'Reject')}</Button>
      <Button slot="primary-action" variant="primary" busy={action.busy === 'approved'} onClick={() => decide('approved')}>{tr('موافقة', 'Approve')}</Button>
    </>}>
      <Stack>
        {action.error && <Alert tone="critical">{action.error}</Alert>}
        <Row><Strong>{ltr(request.order_name || '')}</Strong><Muted>{request.requested_by}</Muted></Row>
        <Muted>{tr('البنود الناقصة', 'Missing items')}: {request.items.map(checklistLabel).join(tr('، ', ', '))}</Muted>
        <Alert tone="info">{request.reason}</Alert>
        <Muted>{tr('بعد الموافقة، الموظف يقدر يأكد الطلب مرة واحدة بالبنود دي ناقصة بس.', 'Once approved, the employee can confirm the order once with only these items missing.')}</Muted>
        <TextField multiline label={tr('ملاحظة (مطلوبة للرفض)', 'Note (required to reject)')} value={note} onValue={setNote} maxLength={500} />
      </Stack>
    </Modal>
  );
}
