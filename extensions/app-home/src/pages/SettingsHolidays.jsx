// Nile P1 · Settings: holidays (manual, multi-day, Cairo dates) and the
// settings change log. Only admins edit; the SLA clock skips every holiday day.
import { useEffect, useState } from 'preact/hooks';
import { api, post, newIdempotencyKey } from '../lib/api.js';
import { tr, ltr, formatDate, formatDay, settingName, settingActionLabel } from '../lib/i18n.js';
import { Card, Badge, Alert, Button, Modal, TextField, Empty, Skeleton, Confirm, Stack, Row, End, Muted, Strong, useAction } from '../ui/kit.jsx';

const days = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5) + 1;

export function HolidaysCard({ onSaved }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState(null);
  const [remove, setRemove] = useState(null);
  const action = useAction();
  const load = async () => {
    try { setError(''); setData(await api('/api/settings/holidays')); } catch (err) { setError(err.message); }
  };
  useEffect(() => { load(); }, []);
  const canEdit = data?.canEdit;

  return (
    <Card title={tr('الإجازات الرسمية', 'Holidays')}
      actions={canEdit && <Button variant="primary" icon="plus" onClick={() => setEdit({ name: '', startDate: '', endDate: '' })}>{tr('إضافة إجازة', 'Add holiday')}</Button>}>
      <Stack>
        <Muted>{tr('مهلة الـSLA مابتعدّش في أيام الإجازة. الإجازة ممكن تكون كذا يوم زي العيد. كل التواريخ بتوقيت القاهرة.', 'SLA time does not run on holiday days. A holiday can span several days, such as Eid. All dates are Cairo time.')}</Muted>
        {error && <Alert tone="critical">{error}</Alert>}
        {action.error && <Alert tone="critical">{action.error}</Alert>}
        {!data && !error && <Skeleton />}
        {data && data.holidays.length === 0 && <Empty icon="calendar" title={tr('مفيش إجازات متسجلة', 'No holidays recorded')} />}
        {data && data.holidays.length > 0 && (
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">{tr('الإجازة', 'Holiday')}</s-table-header>
              <s-table-header listSlot="labeled">{tr('من', 'From')}</s-table-header>
              <s-table-header listSlot="labeled">{tr('لحد', 'To')}</s-table-header>
              <s-table-header listSlot="inline" format="numeric">{tr('أيام', 'Days')}</s-table-header>
              {canEdit && <s-table-header listSlot="inline">{tr('إجراءات', 'Actions')}</s-table-header>}
            </s-table-header-row>
            <s-table-body>
              {data.holidays.map(h => (
                <s-table-row key={h.id}>
                  <s-table-cell>{h.name}</s-table-cell>
                  <s-table-cell>{formatDay(h.start_date)}</s-table-cell>
                  <s-table-cell>{formatDay(h.end_date)}</s-table-cell>
                  <s-table-cell>{String(days(h.start_date, h.end_date))}</s-table-cell>
                  {canEdit && (
                    <s-table-cell>
                      <Row>
                        <Button variant="plain" onClick={() => setEdit({ id: h.id, name: h.name, startDate: h.start_date, endDate: h.end_date })}>{tr('تعديل', 'Edit')}</Button>
                        <Button variant="danger-plain" onClick={() => setRemove(h)}>{tr('حذف', 'Delete')}</Button>
                      </Row>
                    </s-table-cell>
                  )}
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
      </Stack>
      {edit && <HolidayModal holiday={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(); onSaved?.(); }} />}
      {remove && (
        <Confirm title={tr('حذف الإجازة؟', 'Delete holiday?')} tone="critical" confirmLabel={tr('حذف', 'Delete')}
          message={tr(`هتتحذف «${remove.name}» ومهلة الـSLA هتتحسب في أيامها تاني.`, `“${remove.name}” will be deleted and SLA time will count on its days again.`)}
          onClose={() => setRemove(null)}
          onConfirm={async () => { await action.run('del', () => post('/api/settings/holidays', { action: 'delete', id: remove.id })); setRemove(null); load(); onSaved?.(); }} />
      )}
    </Card>
  );
}

function HolidayModal({ holiday, onClose, onDone }) {
  const [f, setF] = useState(holiday);
  const [key] = useState(newIdempotencyKey);
  const action = useAction();
  const valid = f.name.trim() && f.startDate && (!f.endDate || f.endDate >= f.startDate);
  const save = async () => {
    const r = await action.run('save', () => post('/api/settings/holidays', {
      action: f.id ? 'update' : 'create', id: f.id, name: f.name.trim(), startDate: f.startDate, endDate: f.endDate || f.startDate,
    }, { idempotencyKey: key }), { success: f.id ? tr('الإجازة اتعدلت', 'Holiday updated') : tr('الإجازة اتضافت', 'Holiday added') });
    if (r && !r.error) onDone();
  };
  return (
    <Modal title={f.id ? tr('تعديل إجازة', 'Edit holiday') : tr('إضافة إجازة', 'Add holiday')} onClose={onClose}
      actions={<Button slot="primary-action" variant="primary" disabled={!valid} busy={action.busy === 'save'} onClick={save}>{tr('حفظ', 'Save')}</Button>}>
      <Stack>
        {action.error && <Alert tone="critical">{action.error}</Alert>}
        <TextField label={tr('اسم الإجازة', 'Holiday name')} placeholder={tr('عيد الفطر', 'Eid al-Fitr')} value={f.name} onValue={v => setF({ ...f, name: v })} maxLength={120} />
        <Row gap="base">
          <s-date-field label={tr('من', 'From')} value={f.startDate} onChange={e => setF({ ...f, startDate: e.currentTarget.value })} />
          <s-date-field label={tr('لحد (للإجازة الطويلة)', 'To (for a long holiday)')} value={f.endDate} onChange={e => setF({ ...f, endDate: e.currentTarget.value })} />
        </Row>
        {f.endDate && f.startDate && f.endDate < f.startDate && <Alert tone="warning">{tr('تاريخ النهاية قبل البداية', 'The end date is before the start date')}</Alert>}
        <Muted>{tr('يوم واحد؟ سيب «لحد» فاضي. الحد الأقصى ٣١ يوم.', 'One day? Leave “To” empty. At most 31 days.')}</Muted>
      </Stack>
    </Modal>
  );
}

// Settings change log: every settings change with who, when, before and after.
export function SettingsChangeLog({ refreshKey }) {
  const [rows, setRows] = useState(null);
  const [next, setNext] = useState(null);
  const [error, setError] = useState('');
  const load = async (before) => {
    try {
      setError('');
      const r = await api('/api/settings/changes', { query: { limit: 25, before } });
      setRows(prev => (before ? [...(prev || []), ...r.changes] : r.changes));
      setNext(r.nextBefore);
    } catch (err) { setError(err.message); }
  };
  useEffect(() => { load(); }, [refreshKey]);
  const show = v => {
    if (v == null) return '—';
    const x = v.value !== undefined ? v.value : v;
    if (x && typeof x === 'object' && x.start && x.end) return ltr(`${x.start}–${x.end}`) + (x.closed_days?.length ? ` · ${tr('مقفول', 'closed')} ${x.closed_days.length}` : '');
    if (x && typeof x === 'object' && x.name && x.start_date) return `${x.name} · ${ltr(`${x.start_date} → ${x.end_date}`)}`;
    return ltr(typeof x === 'object' ? JSON.stringify(x).slice(0, 80) : String(x));
  };
  return (
    <Card title={tr('سجل تغييرات الإعدادات', 'Settings change log')}>
      {error && <Alert tone="critical">{error}</Alert>}
      {!rows && !error && <Skeleton />}
      {rows && rows.length === 0 && <Empty icon="clock" title={tr('مفيش تغييرات لسه', 'No changes yet')} />}
      {rows && rows.length > 0 && (
        <s-table>
          <s-table-header-row>
            <s-table-header listSlot="primary">{tr('التغيير', 'Change')}</s-table-header>
            <s-table-header listSlot="labeled">{tr('قبل', 'Before')}</s-table-header>
            <s-table-header listSlot="labeled">{tr('بعد', 'After')}</s-table-header>
            <s-table-header listSlot="secondary">{tr('بواسطة', 'By')}</s-table-header>
          </s-table-header-row>
          <s-table-body>
            {rows.map(c => (
              <s-table-row key={c.id}>
                <s-table-cell><Stack gap="none"><Strong>{settingActionLabel(c.action)}</Strong><Muted>{c.entity_type === 'setting' ? settingName(c.entity_id) : ''}</Muted></Stack></s-table-cell>
                <s-table-cell>{show(c.before)}</s-table-cell>
                <s-table-cell>{show(c.after)}</s-table-cell>
                <s-table-cell>{`${c.actor || '—'} · ${formatDate(c.created_at)}`}</s-table-cell>
              </s-table-row>
            ))}
          </s-table-body>
        </s-table>
      )}
      {next && <End><Button variant="plain" onClick={() => load(next)}>{tr('أقدم', 'Older')}</Button></End>}
    </Card>
  );
}
