import { useEffect, useState } from 'preact/hooks';

const WORKER_URL =
  'https://alreyada-delivery-api.alreadydeliveryeg.workers.dev';

const PAGE_SIZE = 25;

const ORDERS_QUERY = `
  query GetOrders(
    $first: Int!
    $after: String
    $query: String
  ) {
    orders(
      first: $first
      after: $after
      sortKey: CREATED_AT
      reverse: true
      query: $query
    ) {
      pageInfo {
        hasNextPage
        hasPreviousPage
        endCursor
      }
      nodes {
        id
        name
        createdAt
        sourceName
        email
        phone
        displayFinancialStatus
        displayFulfillmentStatus
        totalPriceSet {
          shopMoney {
            amount
            currencyCode
          }
        }
        shippingAddress {
          name
          address1
          address2
          city
          province
          zip
          phone
        }
        lineItems(first: 10) {
          nodes {
            title
            quantity
            sku
          }
        }
      }
    }
  }
`;

// D1 CURRENT_TIMESTAMP values ("YYYY-MM-DD HH:MM:SS") are UTC without a zone
// marker; mark them as UTC so the browser shows the correct local time.
function parseDateValue(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
    return new Date(`${value.replace(' ', 'T')}Z`);
  }
  return new Date(value);
}

function formatDate(value) {
  if (!value) return '-';

  return parseDateValue(value).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatMoney(price) {
  if (!price) return '-';

  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: price.currencyCode || 'EGP',
      maximumFractionDigits: 2,
    }).format(Number(price.amount || 0));
  } catch {
    return `${price.amount || 0} ${price.currencyCode || 'EGP'}`;
  }
}

function statusTone(status) {
  switch (status) {
    case 'PAID':
    case 'FULFILLED':
      return 'success';

    case 'PARTIALLY_PAID':
    case 'PARTIALLY_FULFILLED':
    case 'IN_PROGRESS':
    case 'AUTHORIZED':
      return 'warning';

    case 'REFUNDED':
    case 'VOIDED':
    case 'CANCELLED':
      return 'critical';

    default:
      return 'neutral';
  }
}

function readableStatus(status) {
  if (!status) return 'Pending';

  return status
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/\b\w/g, char => char.toUpperCase());
}

function buildOrdersQuery({ search, payment, fulfillment, source }) {
  const parts = [];

  if (search.trim()) {
    const value = search.trim().replaceAll('\\', '\\\\').replaceAll('"', '\\"');

    // Shopify's order search supports a general text search. Phone searches
    // use the phone field; order numbers use the name field.
    if (/^#?\d{1,7}$/.test(value)) {
      // Shopify order names are searchable without the leading #.
      parts.push(`name:${value.replace(/^#/, '')}`);
    } else {
      // General Shopify order search covers supported searchable order fields.
      // It also avoids relying on an undocumented phone-specific order filter.
      parts.push(`"${value}"`);
    }
  }

  if (payment && payment !== 'all') parts.push(`financial_status:${payment}`);
  if (fulfillment && fulfillment !== 'all') parts.push(`fulfillment_status:${fulfillment}`);
  if (source && source !== 'all') parts.push(`source_name:${source}`);

  return parts.join(' ');
}


function assignmentLabel(assignment) {
  if (!assignment || !assignment.employeeId) return 'Unassigned';
  if (assignment.isAssignedToMe) return 'Reserved by you';
  return `Reserved by ${assignment.employeeName || 'another employee'}`;
}

function assignmentTone(assignment) {
  if (!assignment || !assignment.employeeId) return 'neutral';
  return assignment.isAssignedToMe ? 'success' : 'warning';
}

function sourceLabel(source) {
  if (!source) return 'Other';

  const normalized = source.toLowerCase();

  if (normalized === 'web') return 'Online';
  if (normalized === 'pos') return 'POS';
  if (
    normalized.includes('draft') ||
    normalized.includes('admin')
  ) return 'Manual';

  return source.replaceAll('_', ' ');
}

// Phase 2 customer contact outcomes (values match the Worker / D1 constraints).
const CONTACT_OUTCOME_OPTIONS = [
  { value: 'customer_confirmed', label: 'تم التأكيد — Confirmed', tone: 'success' },
  { value: 'no_answer', label: 'لم يرد — No answer', tone: 'warning' },
  { value: 'callback', label: 'معاودة الاتصال لاحقاً — Call back later', tone: 'warning' },
  { value: 'needs_modification', label: 'يحتاج تعديل — Needs modification', tone: 'warning' },
  { value: 'customer_cancelled', label: 'ألغى العميل — Cancelled', tone: 'critical' },
];

const NOTES_REQUIRED_OUTCOMES = ['customer_cancelled', 'needs_modification'];
const CALLBACK_OUTCOMES = ['no_answer', 'callback', 'needs_modification'];

const CONTACT_ALLOWED_STAGES = [
  'ready_to_contact',
  'customer_contacted',
  'awaiting_callback',
  'needs_modification',
  'awaiting_shipping_method',
  'cancelled',
];

const STAGE_LABELS = {
  stock_check: 'فحص المخزون — Stock check',
  ready_to_contact: 'جاهز للتواصل — Ready to contact',
  customer_contacted: 'تم التواصل — Customer contacted',
  awaiting_callback: 'بانتظار معاودة الاتصال — Awaiting callback',
  needs_modification: 'يحتاج تعديل — Needs modification',
  awaiting_shipping_method: 'بانتظار اختيار الشحن — Awaiting shipping method',
  standard_shipping: 'شحن عادي — Standard shipping',
  awaiting_customer_date: 'بانتظار موعد العميل — Awaiting delivery date',
  delivery_scheduled: 'تم جدولة التوصيل — Delivery scheduled',
  cancelled: 'ملغي — Cancelled',
};

function contactOutcomeLabel(value) {
  return CONTACT_OUTCOME_OPTIONS.find(option => option.value === value)?.label
    || readableStatus(value);
}

function contactOutcomeTone(value) {
  return CONTACT_OUTCOME_OPTIONS.find(option => option.value === value)?.tone || 'neutral';
}

function stageLabel(stage) {
  return STAGE_LABELS[stage] || readableStatus(stage);
}

// Convert a stored ISO timestamp to the value a datetime-local input expects.
function toDateTimeLocal(value) {
  if (!value) return '';
  const date = parseDateValue(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const controlStyle = {
  width: '100%',
  minWidth: '150px',
  boxSizing: 'border-box',
  padding: '10px 12px',
  border: '1px solid #8c9196',
  borderRadius: '8px',
  background: '#fff',
  color: '#202223',
  fontSize: '14px',
};

const mutedStyle = { color: '#6d7175', fontSize: '13px' };

export default function HomePage() {
  const [orders, setOrders] = useState([]);
  const [pageInfo, setPageInfo] = useState({
    hasNextPage: false,
    endCursor: null,
  });
  const [pageCursors, setPageCursors] = useState([null]);
  const [pageIndex, setPageIndex] = useState(0);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [fulfillmentFilter, setFulfillmentFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');

  const [selectedOrder, setSelectedOrder] = useState(null);

  // Shopify staff identity
  const [staffIdentity, setStaffIdentity] = useState(null);
  const [identityLoading, setIdentityLoading] = useState(true);
  const [identityError, setIdentityError] = useState('');
  const [assignableEmployees, setAssignableEmployees] = useState([]);
  const [assignmentEmployeeId, setAssignmentEmployeeId] = useState('');
  const [assignmentBusyOrderId, setAssignmentBusyOrderId] = useState('');
  const [assignmentError, setAssignmentError] = useState('');
  const [assignmentMessage, setAssignmentMessage] = useState('');

  // Manual Sales stock-check workflow
  const [salesWorkflow, setSalesWorkflow] = useState(null);
  const [stockStatusInput, setStockStatusInput] = useState('');
  const [stockNotesInput, setStockNotesInput] = useState('');
  const [workflowLoading, setWorkflowLoading] = useState(false);
  const [workflowSaving, setWorkflowSaving] = useState(false);
  const [workflowError, setWorkflowError] = useState('');
  const [workflowMessage, setWorkflowMessage] = useState('');

  // Phase 2: customer contact
  const [contactLogs, setContactLogs] = useState([]);
  const [contactOutcomeInput, setContactOutcomeInput] = useState('');
  const [contactNotesInput, setContactNotesInput] = useState('');
  const [callbackAtInput, setCallbackAtInput] = useState('');
  const [contactSaving, setContactSaving] = useState(false);
  const [contactError, setContactError] = useState('');
  const [contactMessage, setContactMessage] = useState('');

  const employeePermissions = staffIdentity?.permissions || [];
  const canClaimOrders = employeePermissions.includes('orders.claim');
  const canManageAssignments = employeePermissions.includes('orders.reassign');
  // Mirrors the Worker rule; the Worker enforces it independently.
  const canWorkSelectedOrder = Boolean(
    selectedOrder &&
    employeePermissions.includes('orders.sales_update') &&
    (canManageAssignments || selectedOrder.assignment?.isAssignedToMe)
  );

  function resetContactForm() {
    setContactOutcomeInput('');
    setContactNotesInput('');
    setCallbackAtInput('');
    setContactError('');
    setContactMessage('');
  }

  async function getWorkerSessionToken() {
    const token = await shopify.auth.idToken();
    if (!token) throw new Error('Shopify authentication token was not returned.');
    return token;
  }

  async function loadAssignableEmployees() {
    try {
      const token = await getWorkerSessionToken();
      const response = await fetch(`${WORKER_URL}/api/orders/assignees`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || `Employees API error: ${response.status}`);
      }
      setAssignableEmployees(result.employees || []);
    } catch (err) {
      console.error('Assignable employees error:', err);
      setAssignmentError(err.message || 'Unable to load Sales employees.');
    }
  }

  async function submitOrderAssignment(order, action) {
    if (!order?.id) return;

    try {
      setAssignmentBusyOrderId(order.id);
      setAssignmentError('');
      setAssignmentMessage('');

      const token = await getWorkerSessionToken();
      const endpoint = action === 'claim' ? 'claim' : 'assign';
      const payload = action === 'claim'
        ? { orderId: order.id }
        : { orderId: order.id, employeeId: Number(assignmentEmployeeId) };

      const response = await fetch(`${WORKER_URL}/api/orders/${endpoint}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || `Assignment error: ${response.status}`);
      }

      setAssignmentMessage(result.message || 'Assignment updated successfully.');
      await loadOrders({
        cursor: pageCursors[pageIndex] || null,
        isRefresh: true,
        targetPage: pageIndex,
      });
    } catch (err) {
      console.error('Order assignment error:', err);
      setAssignmentError(err.message || 'Unable to update order assignment.');
      // Refresh the current page so a conflicting claim displays its real owner.
      await loadOrders({
        cursor: pageCursors[pageIndex] || null,
        isRefresh: true,
        targetPage: pageIndex,
      });
    } finally {
      setAssignmentBusyOrderId('');
    }
  }

  async function loadSalesWorkflow(order) {
    if (!order?.id) return;
    try {
      setWorkflowLoading(true);
      setWorkflowError('');
      setWorkflowMessage('');
      setSalesWorkflow(null);
      setStockStatusInput('');
      setStockNotesInput('');
      setContactLogs([]);
      resetContactForm();
      const token = await getWorkerSessionToken();
      const params = new URLSearchParams({ orderId: order.id });
      const response = await fetch(`${WORKER_URL}/api/orders/workflow?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || `Workflow API error: ${response.status}`);
      }
      setSalesWorkflow(result.workflow || null);
      setStockStatusInput(result.workflow?.stock_status === 'pending' ? '' : (result.workflow?.stock_status || ''));
      setStockNotesInput(result.workflow?.stock_notes || '');
      setContactLogs(result.contactLogs || []);
    } catch (err) {
      console.error('Sales workflow loading error:', err);
      setWorkflowError(err.message || 'Unable to load Sales workflow.');
    } finally {
      setWorkflowLoading(false);
    }
  }

  async function saveManualStockCheck() {
    if (!selectedOrder?.id || !['available', 'unavailable'].includes(stockStatusInput)) return;
    try {
      setWorkflowSaving(true);
      setWorkflowError('');
      setWorkflowMessage('');
      const token = await getWorkerSessionToken();
      const response = await fetch(`${WORKER_URL}/api/orders/workflow`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          orderId: selectedOrder.id,
          stockStatus: stockStatusInput,
          stockNotes: stockNotesInput,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || `Workflow save error: ${response.status}`);
      }
      setSalesWorkflow(result.workflow || null);
      setWorkflowMessage(result.message || 'Stock check saved successfully.');
    } catch (err) {
      console.error('Manual stock check error:', err);
      setWorkflowError(err.message || 'Unable to save stock check.');
    } finally {
      setWorkflowSaving(false);
    }
  }

  async function saveCustomerContact() {
    if (!selectedOrder?.id || !contactOutcomeInput) return;
    try {
      setContactSaving(true);
      setContactError('');
      setContactMessage('');

      let callbackAt = null;
      if (CALLBACK_OUTCOMES.includes(contactOutcomeInput) && callbackAtInput) {
        const parsed = new Date(callbackAtInput);
        if (Number.isNaN(parsed.getTime())) {
          throw new Error('Enter a valid callback date and time.');
        }
        callbackAt = parsed.toISOString();
      }

      const token = await getWorkerSessionToken();
      const response = await fetch(`${WORKER_URL}/api/orders/workflow/contact`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          orderId: selectedOrder.id,
          outcome: contactOutcomeInput,
          notes: contactNotesInput,
          callbackAt,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || `Contact save error: ${response.status}`);
      }
      setSalesWorkflow(result.workflow || null);
      setContactLogs(result.contactLogs || []);
      resetContactForm();
      setContactMessage(result.message || 'Customer contact saved.');
    } catch (err) {
      console.error('Customer contact error:', err);
      setContactError(err.message || 'Unable to save customer contact.');
    } finally {
      setContactSaving(false);
    }
  }

  async function loadStaffIdentity() {
    try {
      setIdentityLoading(true);
      setIdentityError('');

      // Keep the existing Shopify ID token method unchanged.
      const token = await shopify.auth.idToken();

      if (!token) {
        throw new Error('Shopify authentication token was not returned.');
      }

      // Exchange the Shopify ID token for an encrypted offline token pair.
      // This is a separate step: if exchange fails, continue loading the
      // Shopify staff identity exactly as before.
      try {
        const exchangeResponse = await fetch(
          `${WORKER_URL}/api/auth/token-exchange`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
          }
        );

        const exchangeResult = await exchangeResponse.json();

        if (!exchangeResponse.ok || !exchangeResult.success) {
          throw new Error(
            exchangeResult.error ||
            `Token exchange error: ${exchangeResponse.status}`
          );
        }

        console.info(
          'Shopify offline token exchange completed:',
          exchangeResult
        );
      } catch (exchangeError) {
        console.error(
          'Shopify offline token exchange failed; continuing with staff identity:',
          exchangeError
        );
      }

      // Existing identity request is intentionally unchanged.
      const response = await fetch(`${WORKER_URL}/api/me`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || `Identity API error: ${response.status}`
        );
      }

      const shopifyUserId =
        result.shopifyUserId ||
        result.employee?.shopify_user_id;

      const shop =
        result.shop ||
        result.employee?.shop_domain;

      if (!shopifyUserId) {
        throw new Error('Shopify User ID was not returned.');
      }

      setStaffIdentity({
        ...result,
        shopifyUserId: String(shopifyUserId),
        shop: shop || '',
      });

      if ((result.permissions || []).includes('orders.reassign')) {
        await loadAssignableEmployees();
      }
    } catch (err) {
      console.error('Staff identity error:', err);
      setIdentityError(
        err.message || 'Unable to identify Shopify account.'
      );
      setStaffIdentity(null);
    } finally {
      setIdentityLoading(false);
    }
  }

  async function loadOrders({
    cursor = null,
    isRefresh = false,
    targetPage = 0,
    filters = null,
  } = {}) {
    try {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      setError('');

      const currentFilters = filters || {
        search: activeSearch,
        payment: paymentFilter,
        fulfillment: fulfillmentFilter,
        source: sourceFilter,
      };

      // Get a fresh Shopify session token for this Worker request.
      const token = await shopify.auth.idToken();

      if (!token) {
        throw new Error('Shopify authentication token was not returned.');
      }

      // Build the Worker query string while preserving the existing filters.
      const params = new URLSearchParams({
        first: String(PAGE_SIZE),
      });

      if (cursor) {
        params.set('after', cursor);
      }

      if (currentFilters.search?.trim()) {
        params.set('search', currentFilters.search.trim());
      }

      if (currentFilters.payment && currentFilters.payment !== 'all') {
        params.set('payment', currentFilters.payment);
      }

      if (
        currentFilters.fulfillment &&
        currentFilters.fulfillment !== 'all'
      ) {
        params.set('fulfillment', currentFilters.fulfillment);
      }

      if (currentFilters.source && currentFilters.source !== 'all') {
        params.set('source', currentFilters.source);
      }

      // Orders are now fetched through the Cloudflare Worker, not directly
      // through Shopify's frontend GraphQL endpoint.
      const response = await fetch(
        `${WORKER_URL}/api/orders?${params.toString()}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || `Orders API error: ${response.status}`
        );
      }

      setOrders(result.orders || []);
      setPageInfo(result.pageInfo || {
        hasNextPage: false,
        hasPreviousPage: false,
        endCursor: null,
      });
      setPageIndex(targetPage);
      setSelectedOrder(null);
    } catch (err) {
      console.error('Orders loading error:', err);
      setError(err.message || 'Unable to load orders.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  function applyFilters(nextFilters) {
    setPageCursors([null]);
    setPageIndex(0);
    setSelectedOrder(null);
    loadOrders({
      cursor: null,
      targetPage: 0,
      filters: nextFilters,
    });
  }

  function handleSearch(event) {
    event?.preventDefault?.();

    const nextFilters = {
      search: searchInput,
      payment: paymentFilter,
      fulfillment: fulfillmentFilter,
      source: sourceFilter,
    };

    setActiveSearch(searchInput);
    applyFilters(nextFilters);
  }

  function handleFilterChange(type, value) {
    const selectedValue = value || 'all';

    let nextFilters = {
      search: activeSearch,
      payment: paymentFilter,
      fulfillment: fulfillmentFilter,
      source: sourceFilter,
    };

    if (type === 'payment') {
      setPaymentFilter(selectedValue);
      nextFilters.payment = selectedValue;
    } else if (type === 'fulfillment') {
      setFulfillmentFilter(selectedValue);
      nextFilters.fulfillment = selectedValue;
    } else if (type === 'source') {
      setSourceFilter(selectedValue);
      nextFilters.source = selectedValue;
    }

    applyFilters(nextFilters);
  }

  function clearFilters() {
    setSearchInput('');
    setActiveSearch('');
    setPaymentFilter('all');
    setFulfillmentFilter('all');
    setSourceFilter('all');

    applyFilters({
      search: '',
      payment: 'all',
      fulfillment: 'all',
      source: 'all',
    });
  }

  function goToNextPage() {
    if (!pageInfo.hasNextPage || !pageInfo.endCursor) return;

    const nextPage = pageIndex + 1;
    const nextCursors = [...pageCursors];
    nextCursors[nextPage] = pageInfo.endCursor;
    setPageCursors(nextCursors);

    loadOrders({
      cursor: pageInfo.endCursor,
      targetPage: nextPage,
    });
  }

  function goToPreviousPage() {
    if (pageIndex <= 0) return;

    const previousPage = pageIndex - 1;
    const previousCursor = pageCursors[previousPage] || null;

    loadOrders({
      cursor: previousCursor,
      targetPage: previousPage,
    });
  }

  useEffect(() => {
    if (selectedOrder?.id) loadSalesWorkflow(selectedOrder);
    else {
      setSalesWorkflow(null);
      setStockStatusInput('');
      setStockNotesInput('');
      setWorkflowError('');
      setWorkflowMessage('');
      setContactLogs([]);
      resetContactForm();
    }
  }, [selectedOrder?.id]);

  useEffect(() => {
    // Complete the token-exchange attempt before requesting orders.
    // The Worker needs the encrypted offline token stored by that exchange.
    const initializePage = async () => {
      await loadStaffIdentity();
      await loadOrders();
    };

    initializePage();
  }, []);

  const paidOrders = orders.filter(
    order => order.displayFinancialStatus === 'PAID'
  ).length;

  const unfulfilledOrders = orders.filter(
    order => order.displayFulfillmentStatus !== 'FULFILLED'
  ).length;

  const activeFilterCount = [
    activeSearch,
    paymentFilter !== 'all' ? paymentFilter : '',
    fulfillmentFilter !== 'all' ? fulfillmentFilter : '',
    sourceFilter !== 'all' ? sourceFilter : '',
  ].filter(Boolean).length;

  return (
    <s-page heading="Orders Dashboard">
      <s-button
        slot="primary-action"
        variant="primary"
        onClick={() => loadOrders({ cursor: pageCursors[pageIndex], isRefresh: true, targetPage: pageIndex })}
        disabled={loading || refreshing}
      >
        {refreshing ? 'Refreshing...' : 'Refresh orders'}
      </s-button>

      {/* Current Shopify Account - retained */}
      <s-section heading="Current Shopify Account">
        {identityLoading && (
          <s-banner tone="info">
            Identifying current Shopify account...
          </s-banner>
        )}

        {identityError && (
          <s-banner tone="critical">{identityError}</s-banner>
        )}

        {staffIdentity && (
          <s-box padding="base" border="base" borderRadius="base">
            <s-stack gap="base">
              <s-text color="subdued">Shopify User ID</s-text>
              <s-heading>{staffIdentity.shopifyUserId}</s-heading>
              <s-text color="subdued">
                Store: {staffIdentity.shop}
              </s-text>
              <s-button
                variant="secondary"
                onClick={() =>
                  navigator.clipboard.writeText(staffIdentity.shopifyUserId)
                }
              >
                Copy Shopify User ID
              </s-button>
            </s-stack>
          </s-box>
        )}

        {!identityLoading && !identityError && !staffIdentity && (
          <s-banner tone="warning">
            Shopify account information is unavailable.
          </s-banner>
        )}

        <s-button
          variant="secondary"
          onClick={loadStaffIdentity}
          disabled={identityLoading}
        >
          {identityLoading ? 'Checking...' : 'Refresh account identity'}
        </s-button>
      </s-section>

      {/* Orders overview */}
      <s-section heading="Orders overview">
        <s-grid>
          <s-grid-item>
            <s-box padding="base" border="base" borderRadius="base">
              <s-heading>{orders.length}</s-heading>
              <s-text color="subdued">Orders on this page</s-text>
            </s-box>
          </s-grid-item>
          <s-grid-item>
            <s-box padding="base" border="base" borderRadius="base">
              <s-heading>{paidOrders}</s-heading>
              <s-text color="subdued">Paid orders on this page</s-text>
            </s-box>
          </s-grid-item>
          <s-grid-item>
            <s-box padding="base" border="base" borderRadius="base">
              <s-heading>{unfulfilledOrders}</s-heading>
              <s-text color="subdued">Not fully fulfilled on this page</s-text>
            </s-box>
          </s-grid-item>
        </s-grid>
      </s-section>

      {/* Search and filters */}
      <s-section heading="Search and filters">
        <s-stack gap="base">
          <s-search-field
            label="Search orders"
            placeholder="Order number, email or phone"
            value={searchInput}
            onInput={event => setSearchInput(event.currentTarget.value)}
          />

          <s-grid>
            <s-grid-item>
              <s-select
                label="Payment status"
                value={paymentFilter}
                onChange={event => handleFilterChange('payment', event.currentTarget.value)}
              >
                <s-option value="all">All payment statuses</s-option>
                <s-option value="paid">Paid</s-option>
                <s-option value="pending">Pending</s-option>
                <s-option value="authorized">Authorized</s-option>
                <s-option value="partially_paid">Partially paid</s-option>
                <s-option value="partially_refunded">Partially refunded</s-option>
                <s-option value="refunded">Refunded</s-option>
                <s-option value="voided">Voided</s-option>
                <s-option value="expired">Expired</s-option>
              </s-select>
            </s-grid-item>

            <s-grid-item>
              <s-select
                label="Fulfillment status"
                value={fulfillmentFilter}
                onChange={event => handleFilterChange('fulfillment', event.currentTarget.value)}
              >
                <s-option value="all">All fulfillment statuses</s-option>
                <s-option value="fulfilled">Fulfilled</s-option>
                <s-option value="partial">Partially fulfilled</s-option>
                <s-option value="unshipped">Unfulfilled</s-option>
                <s-option value="on_hold">On hold</s-option>
              </s-select>
            </s-grid-item>

            <s-grid-item>
              <s-select
                label="Order source"
                value={sourceFilter}
                onChange={event => handleFilterChange('source', event.currentTarget.value)}
              >
                <s-option value="all">All sources</s-option>
                <s-option value="web">Online</s-option>
                <s-option value="pos">POS</s-option>
                <s-option value="shopify_draft_order">Draft / Manual</s-option>
              </s-select>
            </s-grid-item>
          </s-grid>

          <s-stack direction="inline" gap="base">
            <s-button
              variant="primary"
              onClick={handleSearch}
              disabled={loading}
            >
              Search
            </s-button>
            <s-button
              variant="secondary"
              onClick={clearFilters}
              disabled={loading || activeFilterCount === 0}
            >
              Clear filters
            </s-button>
          </s-stack>

          <s-text color="subdued">
            {activeFilterCount
              ? `${activeFilterCount} active filter(s)`
              : 'Showing the newest orders first'}
          </s-text>
        </s-stack>
      </s-section>

      {/* Orders table */}
      <s-section heading="Orders">
        {loading && (
          <s-banner tone="info">Loading orders from Shopify...</s-banner>
        )}

        {error && (
          <s-banner tone="critical">{error}</s-banner>
        )}

        {!loading && !error && orders.length === 0 && (
          <s-banner tone="info">
            No orders match the current search and filters.
          </s-banner>
        )}

        {!loading && !error && orders.length > 0 && (
          <>
            <s-table>
              <s-table-header-row>
                <s-table-header listSlot="primary">Order</s-table-header>
                <s-table-header>Date</s-table-header>
                <s-table-header>Customer</s-table-header>
                <s-table-header>Total</s-table-header>
                <s-table-header>Source</s-table-header>
                <s-table-header>Payment</s-table-header>
                <s-table-header>Fulfillment</s-table-header>
                <s-table-header>Assignment</s-table-header>
                <s-table-header>Details</s-table-header>
              </s-table-header-row>

              <s-table-body>
                {orders.map(order => (
                  <s-table-row key={order.id}>
                    <s-table-cell>
                      <s-text emphasis="bold">{order.name}</s-text>
                    </s-table-cell>
                    <s-table-cell>{formatDate(order.createdAt)}</s-table-cell>
                    <s-table-cell>
                      {order.email || order.phone || 'Guest customer'}
                    </s-table-cell>
                    <s-table-cell>
                      {formatMoney(order.totalPriceSet?.shopMoney)}
                    </s-table-cell>
                    <s-table-cell>{sourceLabel(order.sourceName)}</s-table-cell>
                    <s-table-cell>
                      <s-badge tone={statusTone(order.displayFinancialStatus)}>
                        {readableStatus(order.displayFinancialStatus)}
                      </s-badge>
                    </s-table-cell>
                    <s-table-cell>
                      <s-badge tone={statusTone(order.displayFulfillmentStatus)}>
                        {readableStatus(order.displayFulfillmentStatus)}
                      </s-badge>
                    </s-table-cell>
                    <s-table-cell>
                      <s-badge tone={assignmentTone(order.assignment)}>
                        {assignmentLabel(order.assignment)}
                      </s-badge>
                    </s-table-cell>
                    <s-table-cell>
                      <s-button
                        variant="secondary"
                        onClick={() => {
                          setAssignmentError('');
                          setAssignmentMessage('');
                          setAssignmentEmployeeId('');
                          setSelectedOrder(
                            selectedOrder?.id === order.id ? null : order
                          );
                        }}
                      >
                        {selectedOrder?.id === order.id ? 'Close' : 'View'}
                      </s-button>
                    </s-table-cell>
                  </s-table-row>
                ))}
              </s-table-body>
            </s-table>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
                flexWrap: 'wrap',
                marginTop: '16px',
              }}
            >
              <span style={mutedStyle}>
                Page {pageIndex + 1} · {orders.length} orders
              </span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <s-button
                  variant="secondary"
                  onClick={goToPreviousPage}
                  disabled={loading || pageIndex === 0}
                >
                  Previous
                </s-button>
                <s-button
                  variant="primary"
                  onClick={goToNextPage}
                  disabled={loading || !pageInfo.hasNextPage}
                >
                  Next
                </s-button>
              </div>
            </div>
          </>
        )}
      </s-section>

      {/* Selected order details */}
      {selectedOrder && (
        <s-section heading={`Order details — ${selectedOrder.name}`}>
          <s-box padding="base" border="base" borderRadius="base">
            <s-stack gap="base">
              <s-heading>
                {selectedOrder.email || 'Customer details'}
              </s-heading>

              <s-text>
                Email: {selectedOrder.email || '-'}
              </s-text>
              <s-text>
                Phone: {selectedOrder.phone || '-'}
              </s-text>
              <s-text>
                Source: {sourceLabel(selectedOrder.sourceName)}
              </s-text>
              <s-text>
                Created: {formatDate(selectedOrder.createdAt)}
              </s-text>

              <s-divider />
              <s-heading>Order assignment</s-heading>
              <s-badge tone={assignmentTone(selectedOrder.assignment)}>
                {assignmentLabel(selectedOrder.assignment)}
              </s-badge>
              {selectedOrder.assignment?.employeeName && (
                <s-text>
                  Assigned employee: {selectedOrder.assignment.employeeName}
                </s-text>
              )}

              {assignmentError && (
                <s-banner tone="critical">{assignmentError}</s-banner>
              )}
              {assignmentMessage && (
                <s-banner tone="success">{assignmentMessage}</s-banner>
              )}

              {!selectedOrder.assignment?.employeeId && canClaimOrders && (
                <s-button
                  variant="primary"
                  onClick={() => submitOrderAssignment(selectedOrder, 'claim')}
                  disabled={assignmentBusyOrderId === selectedOrder.id}
                >
                  {assignmentBusyOrderId === selectedOrder.id ? 'Reserving...' : 'Claim this order'}
                </s-button>
              )}

              {canManageAssignments && (
                <s-stack gap="base">
                  <s-select
                    label="Assign to Sales employee"
                    value={assignmentEmployeeId}
                    onChange={event => setAssignmentEmployeeId(event.currentTarget.value)}
                  >
                    <s-option value="">Select an employee</s-option>
                    {assignableEmployees.map(employee => (
                      <s-option key={employee.id} value={String(employee.id)}>
                        {employee.display_name || employee.email || `Employee ${employee.id}`}
                      </s-option>
                    ))}
                  </s-select>
                  <s-button
                    variant="primary"
                    onClick={() => submitOrderAssignment(selectedOrder, 'assign')}
                    disabled={
                      !assignmentEmployeeId ||
                      assignmentBusyOrderId === selectedOrder.id
                    }
                  >
                    {assignmentBusyOrderId === selectedOrder.id
                      ? 'Saving...'
                      : selectedOrder.assignment?.employeeId
                        ? 'Reassign order'
                        : 'Assign order'}
                  </s-button>
                </s-stack>
              )}

              <s-divider />
              <s-heading>Sales workflow — Manual stock check</s-heading>
              {workflowLoading && (
                <s-banner tone="info">Loading order workflow...</s-banner>
              )}
              {workflowError && (
                <s-banner tone="critical">{workflowError}</s-banner>
              )}
              {workflowMessage && (
                <s-banner tone="success">{workflowMessage}</s-banner>
              )}
              {salesWorkflow?.stock_checked_at && (
                <s-banner tone={salesWorkflow.stock_status === 'available' ? 'success' : 'warning'}>
                  Last stock check: {salesWorkflow.stock_status === 'available' ? 'Products available' : 'One or more products unavailable'}
                  {salesWorkflow.stock_checked_by_name ? ` · ${salesWorkflow.stock_checked_by_name}` : ''}
                  {` · ${formatDate(salesWorkflow.stock_checked_at)}`}
                </s-banner>
              )}
              {salesWorkflow?.stage && (
                <s-text>
                  Current stage: <s-badge>{stageLabel(salesWorkflow.stage)}</s-badge>
                </s-text>
              )}
              {!canWorkSelectedOrder && (
                <s-banner tone="info">
                  {employeePermissions.includes('orders.sales_update')
                    ? 'Claim this order (or ask a supervisor to assign it to you) before recording stock or customer contact.'
                    : 'Your role can view this workflow but cannot update it.'}
                </s-banner>
              )}
              <s-text color="subdued">Review the quantities in Shopify inventory, then record the result here. This step is manual and does not change Shopify inventory.</s-text>
              <s-select
                label="Stock availability"
                value={stockStatusInput}
                onChange={event => setStockStatusInput(event.currentTarget.value)}
                disabled={workflowLoading || workflowSaving || !canWorkSelectedOrder}
              >
                <s-option value="">Select stock result</s-option>
                <s-option value="available">All products available</s-option>
                <s-option value="unavailable">One or more products unavailable</s-option>
              </s-select>
              <s-text-field
                label="Stock notes (optional)"
                value={stockNotesInput}
                onInput={event => setStockNotesInput(event.currentTarget.value)}
                placeholder="Example: SKU ABC is out of stock; 2 units missing"
                multiline={3}
                disabled={workflowLoading || workflowSaving || !canWorkSelectedOrder}
              />
              <s-button
                variant="primary"
                onClick={saveManualStockCheck}
                disabled={workflowLoading || workflowSaving || !canWorkSelectedOrder || !['available', 'unavailable'].includes(stockStatusInput)}
              >
                {workflowSaving ? 'Saving stock check...' : 'Save stock check'}
              </s-button>
              {salesWorkflow?.stock_status === 'available' && (
                <s-banner tone="success">Stock check complete. This order is ready for customer contact.</s-banner>
              )}
              {salesWorkflow?.stock_status === 'unavailable' && (
                <s-banner tone="warning">Stock is not confirmed. Resolve the missing items before proceeding to customer scheduling.</s-banner>
              )}

              <s-divider />
              <s-heading>التواصل مع العميل — Customer contact</s-heading>
              {salesWorkflow?.stock_status !== 'available' ? (
                <s-text color="subdued">Available after the stock check confirms all products are available.</s-text>
              ) : (
                <>
                  {salesWorkflow.last_contacted_at && (
                    <s-banner tone={contactOutcomeTone(salesWorkflow.contact_status)}>
                      Last contact: {contactOutcomeLabel(salesWorkflow.contact_status)}
                      {salesWorkflow.last_contacted_by_name ? ` · ${salesWorkflow.last_contacted_by_name}` : ''}
                      {` · ${formatDate(salesWorkflow.last_contacted_at)}`}
                      {` · Attempts: ${salesWorkflow.contact_attempts || 0}`}
                      {salesWorkflow.callback_at ? ` · Callback: ${formatDate(salesWorkflow.callback_at)}` : ''}
                    </s-banner>
                  )}
                  {contactError && (
                    <s-banner tone="critical">{contactError}</s-banner>
                  )}
                  {contactMessage && (
                    <s-banner tone="success">{contactMessage}</s-banner>
                  )}
                  {salesWorkflow.stage === 'awaiting_shipping_method' && (
                    <s-banner tone="success">Customer confirmed. Next step: choose the shipping method.</s-banner>
                  )}
                  {salesWorkflow.stage === 'cancelled' && (
                    <s-banner tone="critical">The customer cancelled. Record a new outcome only if the customer changes their mind. The Shopify order itself is not changed.</s-banner>
                  )}

                  {CONTACT_ALLOWED_STAGES.includes(salesWorkflow.stage) ? (
                    <>
                      <s-select
                        label="Call outcome — نتيجة المكالمة"
                        value={contactOutcomeInput}
                        onChange={event => setContactOutcomeInput(event.currentTarget.value)}
                        disabled={contactSaving || !canWorkSelectedOrder}
                      >
                        <s-option value="">Select call outcome</s-option>
                        {CONTACT_OUTCOME_OPTIONS.map(option => (
                          <s-option key={option.value} value={option.value}>{option.label}</s-option>
                        ))}
                      </s-select>

                      {CALLBACK_OUTCOMES.includes(contactOutcomeInput) && (
                        <label style={{ display: 'block' }}>
                          <span style={{ display: 'block', marginBottom: '4px', fontSize: '13px' }}>
                            {contactOutcomeInput === 'callback'
                              ? 'Callback date and time (required) — موعد معاودة الاتصال'
                              : 'Callback date and time (optional) — موعد معاودة الاتصال'}
                          </span>
                          <input
                            type="datetime-local"
                            style={controlStyle}
                            value={callbackAtInput}
                            min={toDateTimeLocal(new Date().toISOString())}
                            onInput={event => setCallbackAtInput(event.currentTarget.value)}
                            disabled={contactSaving || !canWorkSelectedOrder}
                          />
                        </label>
                      )}

                      <s-text-field
                        label={NOTES_REQUIRED_OUTCOMES.includes(contactOutcomeInput)
                          ? 'Contact notes (required) — ملاحظات'
                          : 'Contact notes (optional) — ملاحظات'}
                        value={contactNotesInput}
                        onInput={event => setContactNotesInput(event.currentTarget.value)}
                        placeholder="Example: customer wants to change size; call after 6 PM"
                        multiline={3}
                        disabled={contactSaving || !canWorkSelectedOrder}
                      />
                      <s-button
                        variant="primary"
                        onClick={saveCustomerContact}
                        disabled={
                          contactSaving ||
                          !canWorkSelectedOrder ||
                          !contactOutcomeInput ||
                          (contactOutcomeInput === 'callback' && !callbackAtInput) ||
                          (NOTES_REQUIRED_OUTCOMES.includes(contactOutcomeInput) && !contactNotesInput.trim())
                        }
                      >
                        {contactSaving ? 'Saving contact...' : 'Save call result'}
                      </s-button>
                    </>
                  ) : (
                    <s-text color="subdued">Customer contact is closed at this stage ({stageLabel(salesWorkflow.stage)}).</s-text>
                  )}

                  <s-heading>Contact history — سجل التواصل</s-heading>
                  {contactLogs.length === 0 ? (
                    <s-text color="subdued">No contact attempts recorded yet.</s-text>
                  ) : (
                    contactLogs.map(log => (
                      <s-box key={log.id} padding="small-200" border="base" borderRadius="base">
                        <s-stack gap="small-200">
                          <s-text>
                            <s-badge tone={contactOutcomeTone(log.outcome)}>{contactOutcomeLabel(log.outcome)}</s-badge>
                            {` ${formatDate(log.created_at)}`}
                            {log.employee_name ? ` · ${log.employee_name}` : ''}
                          </s-text>
                          {log.callback_at && (
                            <s-text color="subdued">Callback: {formatDate(log.callback_at)}</s-text>
                          )}
                          {log.notes && <s-text>{log.notes}</s-text>}
                        </s-stack>
                      </s-box>
                    ))
                  )}
                </>
              )}

              <s-divider />
              <s-heading>Shipping address</s-heading>
              {selectedOrder.shippingAddress ? (
                <>
                  <s-text>
                    {selectedOrder.shippingAddress.name || ''}
                  </s-text>
                  <s-text>
                    {[
                      selectedOrder.shippingAddress.address1,
                      selectedOrder.shippingAddress.address2,
                      selectedOrder.shippingAddress.city,
                      selectedOrder.shippingAddress.province,
                      selectedOrder.shippingAddress.zip,
                    ].filter(Boolean).join(', ') || '-'}
                  </s-text>
                  <s-text>
                    Phone: {selectedOrder.shippingAddress.phone || '-'}
                  </s-text>
                </>
              ) : (
                <s-text>No shipping address returned.</s-text>
              )}

              <s-divider />
              <s-heading>Products</s-heading>
              {(selectedOrder.lineItems?.nodes || []).map((item, index) => (
                <s-text key={`${selectedOrder.id}-${index}`}>
                  {item.title} × {item.quantity}
                  {item.sku ? ` · SKU: ${item.sku}` : ''}
                </s-text>
              ))}

              <s-text emphasis="bold">
                Total: {formatMoney(selectedOrder.totalPriceSet?.shopMoney)}
              </s-text>
            </s-stack>
          </s-box>
        </s-section>
      )}
    </s-page>
  );
}
