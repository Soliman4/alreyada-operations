import { useEffect, useState } from 'preact/hooks';
import { api, post, loadMe } from '../lib/api.js';
import { tr, ROLES, roleLabel, formatDate } from '../lib/i18n.js';
import { Page, Card, Button, Badge, Alert, Field, Input, Select, Empty, Skeleton, Modal, Confirm, Tabs, useAction } from '../ui/kit.jsx';

const STATUS = { active: ['نشط', 'Active', 'success'], pending: ['بانتظار التفعيل', 'Pending', 'warning'], suspended: ['موقوف', 'Suspended', 'critical'] };

export default function EmployeePage() {
  const [me, setMe] = useState(null);
  const [employees, setEmployees] = useState(null);
  const [branches, setBranches] = useState([]);
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');

  async function load() {
    try {
      setError('');
      const profile = await loadMe();
      setMe(profile);
      if (!(profile.permissions || []).includes('employees.manage')) { setEmployees([]); return; }
      const [list, b] = await Promise.all([api('/api/admin/employees'), api('/api/branches').catch(() => ({ branches: [] }))]);
      setEmployees(list.employees || []);
      setBranches(b.branches || []);
    } catch (err) { setError(err.message); setEmployees([]); }
  }
  useEffect(() => { load(); }, []);

  const isAdmin = (me?.permissions || []).includes('employees.manage');
  const branchName = id => branches.find(b => b.location_id === id)?.location_name;
  const shown = (employees || []).filter(e => filter === 'all' || e.status === filter);
  const count = s => (employees || []).filter(e => e.status === s).length;

  return (
    <Page title={tr('الفريق', 'Team')} subtitle={tr('الأدوار والفروع وصلاحيات الموظفين', 'Roles, branches and access')}>
      {error && <Alert tone="critical">{error}</Alert>}
      {me && !isAdmin && <Alert tone="info">{tr('إدارة الفريق متاحة لمدير النظام فقط.', 'Team management is available to admins only.')}</Alert>}
      {isAdmin && (
        <>
          <Tabs value={filter} onChange={setFilter} items={[
            { value: 'all', label: tr('الكل', 'All'), count: (employees || []).length },
            { value: 'pending', label: tr('بانتظار التفعيل', 'Pending'), count: count('pending') },
            { value: 'active', label: tr('نشط', 'Active'), count: count('active') },
            { value: 'suspended', label: tr('موقوف', 'Suspended'), count: count('suspended') },
          ]} />
          <Alert tone="info">{tr('يظهر الموظف بعد أول فتح للتطبيق. موظفو الفروع يحتاجون فرعاً. السائقون يعملون في Shipday.', 'Staff appear after first opening the app. Branch staff need a branch. Drivers work in Shipday.')}</Alert>
          <div style={{ height: '12px' }} />
          <Card flush>
            {!employees && <div style={{ padding: '16px' }}><Skeleton lines={5} /></div>}
            {employees && !shown.length && <Empty icon="team" title={tr('لا يوجد موظفون هنا', 'No employees here')} />}
            {shown.length > 0 && (
              <table className="ao-table ao-table--cards">
                <thead><tr><th>{tr('الموظف', 'Employee')}</th><th>{tr('الدور', 'Role')}</th><th>{tr('الفرع', 'Branch')}</th><th>{tr('الحالة', 'Status')}</th><th>{tr('آخر ظهور', 'Last seen')}</th></tr></thead>
                <tbody>
                  {shown.map(e => {
                    const [sar, sen, tone] = STATUS[e.status] || [e.status, e.status, 'neutral'];
                    return (
                      <tr key={e.id} onClick={() => setEditing(e)} tabIndex={0} onKeyDown={ev => { if (ev.key === 'Enter') setEditing(e); }}>
                        <td className="ao-td-primary">
                          <span><span className="ao-strong">{e.display_name || e.email || `${tr('موظف', 'Employee')} #${e.id}`}</span>{Number(e.id) === Number(me?.employee?.id) && <> <Badge tone="info" plain>{tr('أنت', 'You')}</Badge></>}<span className="ao-small ao-muted" style={{ display: 'block' }}>{e.email || ''}</span></span>
                          <span className="ao-show-sm"><Badge tone={tone}>{tr(sar, sen)}</Badge></span>
                        </td>
                        <td data-label={tr('الدور', 'Role')}>{roleLabel(e.role_code)}</td>
                        <td data-label={tr('الفرع', 'Branch')}>{e.role_code === 'branch_staff' ? (branchName(e.branch_location_id) || <span style={{ color: 'var(--c-critical)' }}>{tr('غير محدد', 'Not set')}</span>) : '—'}</td>
                        <td className="ao-td-hide-sm"><Badge tone={tone}>{tr(sar, sen)}</Badge></td>
                        <td data-label={tr('آخر ظهور', 'Last seen')} className="ao-small ao-muted">{formatDate(e.last_seen_at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}
      {editing && <EmployeeEditor employee={editing} isSelf={Number(editing.id) === Number(me?.employee?.id)} branches={branches} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </Page>
  );
}

function EmployeeEditor({ employee, isSelf, branches, onClose, onSaved }) {
  const [name, setName] = useState(employee.display_name || '');
  const [role, setRole] = useState(employee.role_code || 'sales');
  const [branch, setBranch] = useState(employee.branch_location_id || '');
  const [confirm, setConfirm] = useState(null);
  const action = useAction();
  const act = async (key, body, msg) => {
    const r = await action.run(key, () => post('/api/admin/employees', { employeeId: employee.id, ...body }), { success: msg });
    if (r && !r.error) onSaved();
  };
  return (
    <Modal title={employee.display_name || employee.email || `#${employee.id}`} onClose={onClose}>
      <div className="ao-stack">
        {action.error && <Alert tone="critical">{action.error}</Alert>}
        <div className="ao-row" style={{ flexWrap: 'nowrap', alignItems: 'flex-end' }}>
          <Field label={tr('الاسم الظاهر', 'Display name')}><Input value={name} onInput={e => setName(e.currentTarget.value)} /></Field>
          <Button busy={action.busy === 'name'} disabled={!name.trim() || name === employee.display_name} onClick={() => act('name', { action: 'set_name', displayName: name }, tr('تم حفظ الاسم', 'Name saved'))}>{tr('حفظ', 'Save')}</Button>
        </div>
        {!isSelf && (
          <>
            <div className="ao-row" style={{ flexWrap: 'nowrap', alignItems: 'flex-end' }}>
              <Field label={tr('الدور', 'Role')}><Select value={role} onChange={e => setRole(e.currentTarget.value)} options={ROLES.map(r => ({ value: r.value, label: tr(r.ar, r.en) }))} /></Field>
              {employee.status === 'active' && <Button busy={action.busy === 'role'} disabled={role === employee.role_code} onClick={() => act('role', { action: 'set_role', roleCode: role }, tr('تم تغيير الدور', 'Role changed'))}>{tr('حفظ', 'Save')}</Button>}
            </div>
            {(role === 'branch_staff' || employee.role_code === 'branch_staff') && (
              <div className="ao-row" style={{ flexWrap: 'nowrap', alignItems: 'flex-end' }}>
                <Field label={tr('الفرع', 'Branch')}><Select value={branch} onChange={e => setBranch(e.currentTarget.value)} options={[{ value: '', label: tr('بدون فرع', 'No branch') }, ...branches.map(b => ({ value: b.location_id, label: b.location_name }))]} /></Field>
                <Button busy={action.busy === 'branch'} disabled={branch === (employee.branch_location_id || '')} onClick={() => act('branch', { action: 'set_branch', locationId: branch || null }, tr('تم حفظ الفرع', 'Branch saved'))}>{tr('حفظ', 'Save')}</Button>
              </div>
            )}
            <hr className="ao-divider" />
            <div className="ao-row ao-row--end">
              {employee.status !== 'active' && <Button variant="primary" busy={action.busy === 'activate'} onClick={() => act('activate', { action: 'activate', roleCode: role }, tr('تم تفعيل الحساب', 'Account activated'))}>{employee.status === 'pending' ? tr('تفعيل', 'Activate') : tr('إعادة التفعيل', 'Reactivate')}</Button>}
              {employee.status === 'active' && <Button variant="danger-plain" onClick={() => setConfirm(true)}>{tr('إيقاف الحساب', 'Suspend account')}</Button>}
            </div>
          </>
        )}
        {isSelf && <p className="ao-small ao-muted" style={{ margin: 0 }}>{tr('لا يمكنك تغيير دورك أو حالة حسابك.', 'You cannot change your own role or status.')}</p>}
      </div>
      {confirm && <Confirm title={tr('إيقاف الحساب', 'Suspend account')} tone="critical" confirmLabel={tr('إيقاف', 'Suspend')} message={tr('لن يتمكن الموظف من استخدام التطبيق حتى إعادة التفعيل.', 'The employee cannot use the app until reactivated.')} onConfirm={() => act('suspend', { action: 'suspend' }, tr('تم إيقاف الحساب', 'Account suspended'))} onClose={() => setConfirm(null)} />}
    </Modal>
  );
}
