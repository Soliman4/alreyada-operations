import { useEffect, useState } from 'preact/hooks';
import { api, post, loadMe, readValue } from '../lib/api.js';
import { tr, ROLES, roleLabel, formatDate } from '../lib/i18n.js';
import { LanguageSwitch, Notice, Loading, Row } from '../components/common.jsx';

const STATUS = {
  active: ['نشط', 'Active', 'success'],
  pending: ['بانتظار التفعيل', 'Pending', 'warning'],
  suspended: ['موقوف', 'Suspended', 'critical'],
};

export default function EmployeePage() {
  const [me, setMe] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [branches, setBranches] = useState([]);
  const [roles, setRoles] = useState({});
  const [names, setNames] = useState({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const isAdmin = (me?.permissions || []).includes('employees.manage');

  async function load() {
    try {
      setLoading(true); setError('');
      const profile = await loadMe();
      setMe(profile);
      if (!(profile.permissions || []).includes('employees.manage')) return;
      const [list, branchList] = await Promise.all([
        api('/api/admin/employees'),
        api('/api/branches').catch(() => ({ branches: [] })),
      ]);
      setEmployees(list.employees || []);
      setBranches(branchList.branches || []);
      setRoles(Object.fromEntries((list.employees || []).map(e => [e.id, e.role_code || 'sales'])));
      setNames(Object.fromEntries((list.employees || []).map(e => [e.id, e.display_name || ''])));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  async function act(employee, action, extra = {}) {
    try {
      setSavingId(employee.id); setError(''); setMessage('');
      await post('/api/admin/employees', { employeeId: employee.id, action, ...extra });
      setMessage(tr('تم تحديث الموظف', 'Employee updated'));
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingId(null);
    }
  }

  if (loading) return <s-page heading={tr('الفريق', 'Team')}><Loading /></s-page>;
  if (!isAdmin) {
    return (
      <s-page heading={tr('الفريق', 'Team')}>
        <LanguageSwitch slot="secondary-actions" />
        <Notice error={error} />
        <s-banner tone="info">{tr('إدارة الفريق متاحة لمدير النظام فقط.', 'Team management is available to admins only.')}</s-banner>
      </s-page>
    );
  }

  const count = status => employees.filter(e => e.status === status).length;
  const branchName = id => branches.find(b => b.location_id === id)?.location_name;

  return (
    <s-page heading={tr('الفريق', 'Team')}>
      <LanguageSwitch slot="secondary-actions" />
      <s-button slot="primary-action" variant="primary" onClick={load} disabled={savingId !== null}>{tr('تحديث', 'Refresh')}</s-button>
      <Notice error={error} message={message} />

      <s-section>
        <Row justify="flex-start">
          <s-badge>{tr('الإجمالي', 'Total')}: {employees.length}</s-badge>
          <s-badge tone="success">{tr('نشط', 'Active')}: {count('active')}</s-badge>
          <s-badge tone="warning">{tr('بانتظار التفعيل', 'Pending')}: {count('pending')}</s-badge>
          <s-badge tone="critical">{tr('موقوف', 'Suspended')}: {count('suspended')}</s-badge>
        </Row>
        <div style={{ marginTop: '8px' }}>
          <s-text color="subdued">
            {tr('يظهر الموظف الجديد هنا بعد أول فتح للتطبيق. السائقون يعملون في Shipday ولا يحتاجون هذا التطبيق. موظفو الفروع يحتاجون فرعاً محدداً.', 'New staff appear here after first opening the app. Drivers work in Shipday and do not need this app. Branch staff need a branch assigned.')}
          </s-text>
        </div>
      </s-section>

      <s-section>
        <div style={{ display: 'grid', gap: '10px' }}>
          {employees.map(employee => {
            const isSelf = Number(employee.id) === Number(me?.employee?.id);
            const saving = savingId === employee.id;
            const [sar, sen, tone] = STATUS[employee.status] || [employee.status, employee.status, 'neutral'];
            const role = roles[employee.id] || employee.role_code || 'sales';
            return (
              <div key={employee.id} style={{ border: '1px solid #e1e3e5', borderRadius: '12px', padding: '12px', background: '#fff' }}>
                <Row>
                  <s-stack gap="small-200">
                    <Row justify="flex-start">
                      <s-text emphasis="bold">{employee.display_name || employee.email || `${tr('موظف', 'Employee')} #${employee.id}`}</s-text>
                      <s-badge tone={tone}>{tr(sar, sen)}</s-badge>
                      <s-badge>{roleLabel(employee.role_code)}</s-badge>
                      {isSelf && <s-badge tone="info">{tr('أنت', 'You')}</s-badge>}
                    </Row>
                    <s-text color="subdued">
                      {employee.email || tr('بدون بريد', 'No email')} · {tr('آخر ظهور', 'Last seen')} {formatDate(employee.last_seen_at)}
                      {employee.role_code === 'branch_staff' && ` · ${tr('الفرع', 'Branch')}: ${branchName(employee.branch_location_id) || tr('غير محدد', 'not set')}`}
                    </s-text>
                  </s-stack>
                  <Row justify="flex-end">
                    {!isSelf && employee.status === 'pending' && <s-button variant="primary" disabled={saving} onClick={() => act(employee, 'activate', { roleCode: role })}>{tr('تفعيل', 'Activate')}</s-button>}
                    {!isSelf && employee.status === 'suspended' && <s-button variant="primary" disabled={saving} onClick={() => act(employee, 'activate', { roleCode: role })}>{tr('إعادة التفعيل', 'Reactivate')}</s-button>}
                    {!isSelf && employee.status === 'active' && <s-button variant="secondary" tone="critical" disabled={saving} onClick={() => act(employee, 'suspend')}>{tr('إيقاف', 'Suspend')}</s-button>}
                  </Row>
                </Row>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '10px', marginTop: '10px', alignItems: 'end' }}>
                  <Row justify="flex-start">
                    <div style={{ flex: '1 1 150px' }}>
                      <s-text-field label={tr('الاسم الظاهر', 'Display name')} value={names[employee.id] || ''} disabled={saving} onInput={e => setNames({ ...names, [employee.id]: readValue(e) })} />
                    </div>
                    <s-button variant="tertiary" disabled={saving || !(names[employee.id] || '').trim() || names[employee.id] === employee.display_name}
                      onClick={() => act(employee, 'set_name', { displayName: names[employee.id] })}>{tr('حفظ', 'Save')}</s-button>
                  </Row>
                  {!isSelf && (
                    <Row justify="flex-start">
                      <div style={{ flex: '1 1 150px' }}>
                        <s-select label={tr('الدور', 'Role')} value={role} disabled={saving} onChange={e => setRoles({ ...roles, [employee.id]: readValue(e) })}>
                          {ROLES.map(r => <s-option key={r.value} value={r.value}>{tr(r.ar, r.en)}</s-option>)}
                        </s-select>
                      </div>
                      {employee.status === 'active' && (
                        <s-button variant="tertiary" disabled={saving || role === employee.role_code} onClick={() => act(employee, 'set_role', { roleCode: role })}>{tr('حفظ الدور', 'Save role')}</s-button>
                      )}
                    </Row>
                  )}
                  {!isSelf && (employee.role_code === 'branch_staff' || role === 'branch_staff') && (
                    <s-select label={tr('الفرع', 'Branch')} value={employee.branch_location_id || ''} disabled={saving}
                      onChange={e => act(employee, 'set_branch', { locationId: readValue(e) || null })}>
                      <s-option value="">{tr('بدون فرع', 'No branch')}</s-option>
                      {branches.map(b => <s-option key={b.location_id} value={b.location_id}>{b.location_name}</s-option>)}
                    </s-select>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </s-section>
    </s-page>
  );
}
