
import { useEffect, useState } from 'preact/hooks';

const WORKER_URL =
  'https://alreyada-delivery-api.alreadydeliveryeg.workers.dev';

const ROLE_OPTIONS = [
  { value: 'admin', label: 'Admin' },
  { value: 'supervisor', label: 'Supervisor' },
  { value: 'sales', label: 'Sales' },
  { value: 'warehouse', label: 'Warehouse' },
  { value: 'branch_staff', label: 'Branch Staff' },
  { value: 'delivery_manager', label: 'Delivery Manager' },
  { value: 'driver', label: 'Driver' },
];

function roleLabel(role) {
  return ROLE_OPTIONS.find(item => item.value === role)?.label || role || 'Not assigned';
}

function statusTone(status) {
  switch (status) {
    case 'active':
      return 'success';
    case 'pending':
      return 'warning';
    case 'suspended':
      return 'critical';
    default:
      return 'neutral';
  }
}

function readableStatus(status) {
  if (!status) return 'Unknown';
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export default function EmployeePage() {
  const [employees, setEmployees] = useState([]);
  const [currentEmployee, setCurrentEmployee] = useState(null);
  const [permissions, setPermissions] = useState([]);

  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [selectedRoles, setSelectedRoles] = useState({});

  const isAdmin = permissions.includes('employees.manage');

  async function getToken() {
    const token = await shopify.auth.idToken();

    if (!token) {
      throw new Error('Shopify authentication token was not returned.');
    }

    return token;
  }

  async function apiRequest(path, options = {}) {
    const token = await getToken();

    const response = await fetch(`${WORKER_URL}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(
        result.error || `API error: ${response.status}`
      );
    }

    return result;
  }

  async function loadEmployees() {
    try {
      setLoading(true);
      setError('');
      setSuccess('');

      const profile = await apiRequest('/api/me');

      setCurrentEmployee(profile.employee || null);
      setPermissions(profile.permissions || []);

      if (!profile.permissions?.includes('employees.manage')) {
        setEmployees([]);
        return;
      }

      const result = await apiRequest('/api/admin/employees');

      const list = result.employees || [];

      setEmployees(list);

      const roleMap = {};

      list.forEach(employee => {
        roleMap[employee.id] = employee.role_code || 'sales';
      });

      setSelectedRoles(roleMap);

    } catch (err) {
      console.error('Employee loading error:', err);
      setError(err.message || 'Unable to load employees.');
    } finally {
      setLoading(false);
    }
  }

  async function performAction(employee, action) {
    try {
      setSavingId(employee.id);
      setError('');
      setSuccess('');

      const body = {
        employeeId: employee.id,
        action,
      };

      if (action === 'activate') {
        body.roleCode = selectedRoles[employee.id] || 'sales';
      }

      if (action === 'set_role') {
        body.roleCode = selectedRoles[employee.id] || 'sales';
      }

      await apiRequest('/api/admin/employees', {
        method: 'POST',
        body: JSON.stringify(body),
      });

      const messages = {
        activate: 'Employee activated successfully.',
        suspend: 'Employee suspended successfully.',
        set_role: 'Employee role updated successfully.',
      };

      setSuccess(messages[action] || 'Employee updated successfully.');

      await loadEmployees();

    } catch (err) {
      console.error('Employee action error:', err);
      setError(err.message || 'Unable to update employee.');
    } finally {
      setSavingId(null);
    }
  }

  function updateSelectedRole(employeeId, roleCode) {
    setSelectedRoles(previous => ({
      ...previous,
      [employeeId]: roleCode,
    }));
  }

  useEffect(() => {
    loadEmployees();
  }, []);

  const activeCount = employees.filter(
    employee => employee.status === 'active'
  ).length;

  const pendingCount = employees.filter(
    employee => employee.status === 'pending'
  ).length;

  const suspendedCount = employees.filter(
    employee => employee.status === 'suspended'
  ).length;

  if (loading) {
    return (
      <s-page heading="Employee Management">
        <s-section>
          <s-banner tone="info">
            Loading employees...
          </s-banner>
        </s-section>
      </s-page>
    );
  }

  if (!isAdmin) {
    return (
      <s-page heading="Employee Management">
        <s-section>
          <s-banner tone="critical">
            You do not have permission to manage employees.
            Please contact your administrator.
          </s-banner>
        </s-section>
      </s-page>
    );
  }

  return (
    <s-page heading="Employee Management">

      <s-button
        slot="primary-action"
        variant="primary"
        onClick={loadEmployees}
        disabled={loading || savingId !== null}
      >
        Refresh employees
      </s-button>

      {error && (
        <s-section>
          <s-banner tone="critical">
            {error}
          </s-banner>
        </s-section>
      )}

      {success && (
        <s-section>
          <s-banner tone="success">
            {success}
          </s-banner>
        </s-section>
      )}

      <s-section heading="Employee overview">
        <s-grid>

          <s-grid-item>
            <s-box padding="base" border="base" borderRadius="base">
              <s-heading>{employees.length}</s-heading>
              <s-text color="subdued">Total employees</s-text>
            </s-box>
          </s-grid-item>

          <s-grid-item>
            <s-box padding="base" border="base" borderRadius="base">
              <s-heading>{activeCount}</s-heading>
              <s-text color="subdued">Active employees</s-text>
            </s-box>
          </s-grid-item>

          <s-grid-item>
            <s-box padding="base" border="base" borderRadius="base">
              <s-heading>{pendingCount}</s-heading>
              <s-text color="subdued">Pending approval</s-text>
            </s-box>
          </s-grid-item>

          <s-grid-item>
            <s-box padding="base" border="base" borderRadius="base">
              <s-heading>{suspendedCount}</s-heading>
              <s-text color="subdued">Suspended employees</s-text>
            </s-box>
          </s-grid-item>

        </s-grid>
      </s-section>

      <s-section heading="Employees">

        {employees.length === 0 ? (
          <s-banner tone="info">
            No employees found.
          </s-banner>
        ) : (
          <s-table>

            <s-table-header-row>
              <s-table-header listSlot="primary">
                Employee
              </s-table-header>

              <s-table-header>
                Shopify User ID
              </s-table-header>

              <s-table-header>
                Role
              </s-table-header>

              <s-table-header>
                Status
              </s-table-header>

              <s-table-header>
                Branch
              </s-table-header>

              <s-table-header>
                Actions
              </s-table-header>
            </s-table-header-row>

            <s-table-body>
              {employees.map(employee => {
                const isSelf =
                  Number(employee.id) === Number(currentEmployee?.id);

                const isSaving = savingId === employee.id;

                const selectedRole =
                  selectedRoles[employee.id] || employee.role_code || 'sales';

                return (
                  <s-table-row key={employee.id}>

                    <s-table-cell>
                      <s-stack gap="small">
                        <s-text emphasis="bold">
                          {employee.display_name || employee.email || `Employee #${employee.id}`}
                        </s-text>

                        {employee.email && (
                          <s-text color="subdued">
                            {employee.email}
                          </s-text>
                        )}

                        {isSelf && (
                          <s-badge tone="info">You</s-badge>
                        )}
                      </s-stack>
                    </s-table-cell>

                    <s-table-cell>
                      {employee.shopify_user_id || '-'}
                    </s-table-cell>

                    <s-table-cell>
                      {isSelf ? (
                        roleLabel(employee.role_code)
                      ) : (
                        <s-select
                          label="Employee role"
                          labelAccessibilityVisibility="hidden"
                          value={selectedRole}
                          disabled={isSaving}
                          onChange={event =>
                            updateSelectedRole(
                              employee.id,
                              event.currentTarget.value
                            )
                          }
                        >
                          {ROLE_OPTIONS.map(role => (
                            <s-option
                              key={role.value}
                              value={role.value}
                            >
                              {role.label}
                            </s-option>
                          ))}
                        </s-select>
                      )}
                    </s-table-cell>

                    <s-table-cell>
                      <s-badge tone={statusTone(employee.status)}>
                        {readableStatus(employee.status)}
                      </s-badge>
                    </s-table-cell>

                    <s-table-cell>
                      {employee.branch_location_id || 'Not assigned'}
                    </s-table-cell>

                    <s-table-cell>
                      <s-stack gap="small">

                        {!isSelf && employee.status === 'pending' && (
                          <s-button
                            variant="primary"
                            disabled={isSaving}
                            loading={isSaving}
                            onClick={() =>
                              performAction(employee, 'activate')
                            }
                          >
                            Activate
                          </s-button>
                        )}

                        {!isSelf && employee.status === 'active' && (
                          <>
                            <s-button
                              variant="secondary"
                              disabled={
                                isSaving ||
                                selectedRole === employee.role_code
                              }
                              loading={isSaving}
                              onClick={() =>
                                performAction(employee, 'set_role')
                              }
                            >
                              Save role
                            </s-button>

                            <s-button
                              variant="secondary"
                              tone="critical"
                              disabled={isSaving}
                              onClick={() =>
                                performAction(employee, 'suspend')
                              }
                            >
                              Suspend
                            </s-button>
                          </>
                        )}

                        {!isSelf && employee.status === 'suspended' && (
                          <s-button
                            variant="primary"
                            disabled={isSaving}
                            loading={isSaving}
                            onClick={() =>
                              performAction(employee, 'activate')
                            }
                          >
                            Reactivate
                          </s-button>
                        )}

                        {isSelf && (
                          <s-text color="subdued">
                            Own account protected
                          </s-text>
                        )}

                      </s-stack>
                    </s-table-cell>

                  </s-table-row>
                );
              })}
            </s-table-body>

          </s-table>
        )}

      </s-section>

      <s-section heading="Current administrator">
        <s-box padding="base" border="base" borderRadius="base">
          <s-stack gap="small">
            <s-text emphasis="bold">
              {currentEmployee?.display_name ||
                currentEmployee?.email ||
                'Current employee'}
            </s-text>

            <s-text color="subdued">
              Shopify User ID: {currentEmployee?.shopify_user_id || '-'}
            </s-text>

            <s-badge tone="success">
              {roleLabel(currentEmployee?.role_code)}
            </s-badge>
          </s-stack>
        </s-box>
      </s-section>

    </s-page>
  );
}
