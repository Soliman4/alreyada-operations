import { useEffect, useState } from 'preact/hooks';
import { api, post, loadMe } from '../lib/api.js';
import { tr, ROLES, roleLabel, formatDate } from '../lib/i18n.js';
import { Page, Card, Button, Badge, Alert, TextField, Select, Empty, Skeleton, Modal, Confirm, Tabs, useAction, Stack, Row, End, Muted } from '../ui/kit.jsx';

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
        <Stack>
          <Tabs value={filter} onChange={setFilter} items={[
            { value: 'all', label: tr('الكل', 'All'), count: (employees || []).length },
            { value: 'pending', label: tr('بانتظار التفعيل', 'Pending'), count: count('pending') },
            { value: 'active', label: tr('نشط', 'Active'), count: count('active') },
            { value: 'suspended', label: tr('موقوف', 'Suspended'), count: count('suspended') },
          ]} />
          <Alert tone="info">{tr('يظهر الموظف بعد أول فتح للتطبيق. موظفو الفروع يحتاجون فرعاً. السائقون يعملون في Shipday.', 'Staff appear after first opening the app. Branch staff need a branch. Drivers work in Shipday.')}</Alert>
          <s-section padding="none">
            {!employees && <Skeleton />}
            {employees && !shown.length && <Empty icon="team" title={tr('لا يوجد موظفون هنا', 'No employees here')} />}
            {shown.length > 0 && (
              <s-table variant="auto">
                <s-table-header-row>
                  <s-table-header listSlot="primary">{tr('الموظف', 'Employee')}</s-table-header>
                  <s-table-header listSlot="secondary">{tr('البريد', 'Email')}</s-table-header>
                  <s-table-header listSlot="labeled">{tr('الدور', 'Role')}</s-table-header>
                  <s-table-header listSlot="labeled">{tr('الفرع', 'Branch')}</s-table-header>
                  <s-table-header listSlot="inline">{tr('الحالة', 'Status')}</s-table-header>
                  <s-table-header listSlot="labeled">{tr('آخر ظهور', 'Last seen')}</s-table-header>
                </s-table-header-row>
                <s-table-body>
                  {shown.map(e => {
                    const [sar, sen, tone] = STATUS[e.status] || [e.status, e.status, 'neutral'];
                    const linkId = `emp-${e.id}`;
                    const self = Number(e.id) === Number(me?.employee?.id);
                    return (
                      <s-table-row key={e.id} clickDelegate={linkId}>
                        <s-table-cell>
                          <s-link id={linkId} onClick={() => setEditing(e)}>{e.display_name || e.email || `${tr('موظف', 'Employee')} #${e.id}`}</s-link>
                          {self ? ` (${tr('أنت', 'You')})` : ''}
                        </s-table-cell>
                        <s-table-cell>{e.email || '—'}</s-table-cell>
                        <s-table-cell>{roleLabel(e.role_code)}</s-table-cell>
                        <s-table-cell>{e.role_code === 'branch_staff' ? (branchName(e.branch_location_id) || <s-text tone="critical">{tr('غير محدد', 'Not set')}</s-text>) : '—'}</s-table-cell>
                        <s-table-cell><Badge tone={tone}>{tr(sar, sen)}</Badge></s-table-cell>
                        <s-table-cell>{formatDate(e.last_seen_at)}</s-table-cell>
                      </s-table-row>
                    );
                  })}
                </s-table-body>
              </s-table>
            )}
          </s-section>
        </Stack>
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
  if (confirm) return <Confirm title={tr('إيقاف الحساب', 'Suspend account')} tone="critical" confirmLabel={tr('إيقاف', 'Suspend')} message={tr('لن يتمكن الموظف من استخدام التطبيق حتى إعادة التفعيل.', 'The employee cannot use the app until reactivated.')} onConfirm={() => act('suspend', { action: 'suspend' }, tr('تم إيقاف الحساب', 'Account suspended'))} onClose={() => setConfirm(null)} />;
  return (
    <Modal title={employee.display_name || employee.email || `#${employee.id}`} onClose={onClose}>
      {action.error && <Alert tone="critical">{action.error}</Alert>}
      <Stack gap="small-300">
        <TextField label={tr('الاسم الظاهر', 'Display name')} value={name} onValue={setName} />
        <End><Button busy={action.busy === 'name'} disabled={!name.trim() || name === employee.display_name} onClick={() => act('name', { action: 'set_name', displayName: name }, tr('تم حفظ الاسم', 'Name saved'))}>{tr('حفظ الاسم', 'Save name')}</Button></End>
      </Stack>
      {!isSelf && (
        <Stack>
          <Stack gap="small-300">
            <Select label={tr('الدور', 'Role')} value={role} onValue={setRole} options={ROLES.map(r => ({ value: r.value, label: tr(r.ar, r.en) }))} />
            {employee.status === 'active' && <End><Button busy={action.busy === 'role'} disabled={role === employee.role_code} onClick={() => act('role', { action: 'set_role', roleCode: role }, tr('تم تغيير الدور', 'Role changed'))}>{tr('حفظ الدور', 'Save role')}</Button></End>}
          </Stack>
          {(role === 'branch_staff' || employee.role_code === 'branch_staff') && (
            <Stack gap="small-300">
              <Select label={tr('الفرع', 'Branch')} value={branch} onValue={setBranch} options={[{ value: '', label: tr('بدون فرع', 'No branch') }, ...branches.filter(b => b.operational || b.location_id === employee.branch_location_id).map(b => ({ value: b.location_id, label: b.operational ? b.location_name : `${b.location_name} (${tr('متوقف', 'disabled')})` }))]} />
              <End><Button busy={action.busy === 'branch'} disabled={branch === (employee.branch_location_id || '')} onClick={() => act('branch', { action: 'set_branch', locationId: branch || null }, tr('تم حفظ الفرع', 'Branch saved'))}>{tr('حفظ الفرع', 'Save branch')}</Button></End>
            </Stack>
          )}
          <s-divider />
          <End>
            {employee.status !== 'active' && <Button variant="primary" busy={action.busy === 'activate'} onClick={() => act('activate', { action: 'activate', roleCode: role }, tr('تم تفعيل الحساب', 'Account activated'))}>{employee.status === 'pending' ? tr('تفعيل', 'Activate') : tr('إعادة التفعيل', 'Reactivate')}</Button>}
            {employee.status === 'active' && <Button variant="danger-plain" onClick={() => setConfirm(true)}>{tr('إيقاف الحساب', 'Suspend account')}</Button>}
          </End>
        </Stack>
      )}
      {isSelf && <Muted>{tr('لا يمكنك تغيير دورك أو حالة حسابك.', 'You cannot change your own role or status.')}</Muted>}
    </Modal>
  );
}
