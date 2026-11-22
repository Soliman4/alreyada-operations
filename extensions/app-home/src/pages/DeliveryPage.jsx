
import { useEffect, useRef, useState } from 'preact/hooks';

const API_BASE =
  'https://alreyada-delivery-api.alreadydeliveryeg.workers.dev';

const WEEKDAYS = [
  { id: 6, en: 'Saturday', ar: 'السبت' },
  { id: 0, en: 'Sunday', ar: 'الأحد' },
  { id: 1, en: 'Monday', ar: 'الاثنين' },
  { id: 2, en: 'Tuesday', ar: 'الثلاثاء' },
  { id: 3, en: 'Wednesday', ar: 'الأربعاء' },
  { id: 4, en: 'Thursday', ar: 'الخميس' },
  { id: 5, en: 'Friday', ar: 'الجمعة' },
];

function emptyDays() {
  return WEEKDAYS.map(day => ({
    weekday: day.id,
    enabled: false,
    slots: [],
  }));
}

function readValue(event) {
  // Shopify web components may provide either a DOM event or the value itself.
  if (typeof event === 'string' || typeof event === 'number') {
    return String(event);
  }

  return event?.currentTarget?.value ??
    event?.target?.value ??
    event?.detail?.value ??
    '';
}

function readChecked(event) {
  if (typeof event === 'boolean') return event;

  return event?.currentTarget?.checked ??
    event?.target?.checked ??
    event?.detail?.checked ??
    false;
}

function LegacyScheduleTab() {
  const [governorates, setGovernorates] = useState([]);
  const [selectedGovernorate, setSelectedGovernorate] =
    useState('');

  const [days, setDays] = useState(emptyDays());

  const [loadingGovernorates, setLoadingGovernorates] = useState(true);
  const [loadingSchedule, setLoadingSchedule] = useState(false);
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState('');
  const [scheduleError, setScheduleError] = useState('');
  const [success, setSuccess] = useState('');

  // Load governorates
  useEffect(() => {
    let cancelled = false;

    async function loadGovernorates() {
      try {
        setLoadingGovernorates(true);
        setError('');

        // This endpoint requires an authenticated active Shopify employee.
        const data = await adminApi('/api/governorates');

        if (!cancelled) {
          const list = data.governorates || [];
          setGovernorates(list);
          setSelectedGovernorate(current =>
            current && list.some(item => item.code === current)
              ? current
              : (list[0]?.code || '')
          );
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Unable to load governorates');
        }
      } finally {
        if (!cancelled) {
          setLoadingGovernorates(false);
        }
      }
    }

    loadGovernorates();

    return () => {
      cancelled = true;
    };
  }, []);

  // Load selected governorate schedule
  useEffect(() => {
    let cancelled = false;

    async function loadSchedule() {
      if (!selectedGovernorate) return;

      try {
        setLoadingSchedule(true);
        setScheduleError('');
        setSuccess('');

        // Keep the legacy governorate schedule, but authenticate the read.
        const data = await adminApi(
          `/api/schedule?province=${encodeURIComponent(selectedGovernorate)}`
        );

        const normalizedDays = WEEKDAYS.map(weekday => {
          const savedDay = (data.days || []).find(
            item => Number(item.weekday) === weekday.id
          );

          return {
            weekday: weekday.id,
            enabled: savedDay ? Boolean(savedDay.enabled) : false,
            slots: (savedDay?.slots || []).map(slot => ({
              id: slot.id,
              start_time: slot.start_time || '09:00',
              end_time: slot.end_time || '12:00',
              capacity: Number(slot.capacity ?? 4),
              active: slot.active !== false,
            })),
          };
        });

        if (!cancelled) {
          setDays(normalizedDays);
        }
      } catch (err) {
        if (!cancelled) {
          setScheduleError(err.message || 'Unable to load schedule');
        }
      } finally {
        if (!cancelled) {
          setLoadingSchedule(false);
        }
      }
    }

    loadSchedule();

    return () => {
      cancelled = true;
    };
  }, [selectedGovernorate]);

  const selectedGovernorateData = governorates.find(
    item => item.code === selectedGovernorate
  );
  const selectedName = selectedGovernorateData
    ? `${selectedGovernorateData.name_ar} - ${selectedGovernorateData.name_en}`
    : '';

  function updateDay(weekday, updates) {
    setDays(current =>
      current.map(day =>
        day.weekday === weekday
          ? { ...day, ...updates }
          : day
      )
    );

    setSuccess('');
  }

  function updateSlot(weekday, slotIndex, updates) {
    setDays(current =>
      current.map(day => {
        if (day.weekday !== weekday) return day;

        return {
          ...day,
          slots: day.slots.map((slot, index) =>
            index === slotIndex
              ? { ...slot, ...updates }
              : slot
          ),
        };
      })
    );

    setSuccess('');
  }

  function addSlot(weekday) {
    setDays(current =>
      current.map(day => {
        if (day.weekday !== weekday) return day;

        return {
          ...day,
          enabled: true,
          slots: [
            ...day.slots,
            {
              id: null,
              start_time: '09:00',
              end_time: '12:00',
              capacity: 4,
              active: true,
            },
          ],
        };
      })
    );

    setSuccess('');
  }

  function deleteSlot(weekday, slotIndex) {
    setDays(current =>
      current.map(day => {
        if (day.weekday !== weekday) return day;

        return {
          ...day,
          slots: day.slots.filter(
            (_, index) => index !== slotIndex
          ),
        };
      })
    );

    setSuccess('');
  }

  function validateDays() {
    for (const day of days) {
      if (!day.enabled) continue;

      for (const slot of day.slots) {
        if (!slot.start_time || !slot.end_time) {
          return 'Please enter start and end time for every slot.';
        }

        if (slot.start_time >= slot.end_time) {
          return 'Slot end time must be later than start time.';
        }

        const capacity = Number(slot.capacity);

        if (
          !Number.isInteger(capacity) ||
          capacity < 1 ||
          capacity > 1000
        ) {
          return 'Capacity must be between 1 and 1000.';
        }
      }

      const sortedSlots = [...day.slots].sort(
        (a, b) => a.start_time.localeCompare(b.start_time)
      );

      for (let i = 1; i < sortedSlots.length; i++) {
        if (
          sortedSlots[i].start_time <
          sortedSlots[i - 1].end_time
        ) {
          const weekday = WEEKDAYS.find(
            item => item.id === day.weekday
          );

          return `Slots overlap on ${weekday?.en || 'this day'}.`;
        }
      }
    }

    return '';
  }

  async function saveSchedule() {
    if (!selectedGovernorate) {
      setScheduleError('Please select a governorate.');
      return;
    }

    const validation = validateDays();

    if (validation) {
      setScheduleError(validation);
      setSuccess('');
      return;
    }

    try {
      setSaving(true);
      setScheduleError('');
      setSuccess('');

      if (
  typeof shopify === 'undefined' ||
  !shopify.auth ||
  typeof shopify.auth.idToken !== 'function'
) {
  throw new Error(
    'Shopify authentication API is unavailable.'
  );
}

const token = await shopify.auth.idToken();

if (!token) {
  throw new Error('Shopify did not return an authentication token.');
}
      if (!token) {
        throw new Error('Unable to get Shopify authentication token.');
      }

      const payload = {
        province: selectedGovernorate,
        days: days.map(day => ({
          weekday: day.weekday,
          enabled: day.enabled,
          slots: day.slots.map(slot => ({
            start_time: slot.start_time,
            end_time: slot.end_time,
            capacity: Number(slot.capacity),
            active: slot.active !== false,
          })),
        })),
      };

      const response = await fetch(
        `${API_BASE}/api/admin/schedule`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || `Save failed: HTTP ${response.status}`
        );
      }

      setSuccess('Delivery schedule saved successfully.');

      // Reload the saved values from D1
      const refreshedData = await adminApi(
        `/api/schedule?province=${encodeURIComponent(selectedGovernorate)}`
      );

      if (refreshedData.success) {
        const normalizedDays = WEEKDAYS.map(weekday => {
          const savedDay = (refreshedData.days || []).find(
            item => Number(item.weekday) === weekday.id
          );

          return {
            weekday: weekday.id,
            enabled: savedDay ? Boolean(savedDay.enabled) : false,
            slots: (savedDay?.slots || []).map(slot => ({
              id: slot.id,
              start_time: slot.start_time,
              end_time: slot.end_time,
              capacity: Number(slot.capacity ?? 4),
              active: slot.active !== false,
            })),
          };
        });

        setDays(normalizedDays);
      }
    } catch (err) {
      console.error('Save schedule error:', err);

      setScheduleError(
        err.message || 'Unable to save delivery schedule.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <>

      <s-section heading="Delivery overview">
        <s-paragraph>
          Manage delivery days and time slots for every active governorate.
          Select a governorate to configure its delivery schedule.
        </s-paragraph>

        <s-grid>
          <s-grid-item>
            <s-box padding="base" border="base" borderRadius="base">
              <s-heading>{governorates.length}</s-heading>
              <s-text color="subdued">Active governorates</s-text>
            </s-box>
          </s-grid-item>

          <s-grid-item>
            <s-box padding="base" border="base" borderRadius="base">
              <s-heading>
                {days.filter(day => day.enabled).length}
              </s-heading>
              <s-text color="subdued">Enabled delivery days</s-text>
            </s-box>
          </s-grid-item>
        </s-grid>
      </s-section>

      <s-section heading="Select governorate">
        {loadingGovernorates && (
          <s-banner tone="info">
            Loading governorates...
          </s-banner>
        )}

        {error && (
          <s-banner tone="critical">
            {error}
          </s-banner>
        )}

        {!loadingGovernorates && !error && (
          <s-select
            label="Governorate"
            value={selectedGovernorate}
            onChange={event => {
              const value = readValue(event);
              setSelectedGovernorate(value);
            }}
          >
            {governorates.map(governorate => (
              <s-option
                key={governorate.id}
                value={governorate.code}
              >
                {governorate.name_ar} - {governorate.name_en}
              </s-option>
            ))}
          </s-select>
        )}
      </s-section>

      {selectedGovernorate && (
        <s-section
          heading={`Weekly schedule - ${selectedName}`}
        >
          <s-banner tone="info">
            Configure delivery days and time slots for {selectedName}.
          </s-banner>

          {loadingSchedule && (
            <s-banner tone="info">
              Loading saved schedule...
            </s-banner>
          )}

          {scheduleError && (
            <s-banner tone="critical">
              {scheduleError}
            </s-banner>
          )}

          {success && (
            <s-banner tone="success">
              {success}
            </s-banner>
          )}

          {!loadingSchedule && !scheduleError && (
            <s-stack direction="block" gap="base">

              {WEEKDAYS.map(weekday => {
                const day = days.find(
                  item => item.weekday === weekday.id
                );

                if (!day) return null;

                return (
                  <s-box
                    key={weekday.id}
                    border="base"
                    borderRadius="base"
                    padding="base"
                  >
                    <s-stack direction="block" gap="base">

                      <s-stack
                        direction="inline"
                        alignItems="center"
                      >
                        <s-stack direction="block" gap="small">
                          <s-heading>{weekday.en}</s-heading>
                          <s-text color="subdued">
                            {weekday.ar}
                          </s-text>
                        </s-stack>

                        <s-spacer />

                        <s-badge
                          tone={day.enabled ? 'success' : 'neutral'}
                        >
                          {day.enabled ? 'Enabled' : 'Disabled'}
                        </s-badge>
                      </s-stack>

                      <s-checkbox
                        label="Enable delivery on this day"
                        checked={day.enabled}
                        onChange={event =>
                          updateDay(
                            weekday.id,
                            { enabled: readChecked(event) }
                          )
                        }
                      />

                      {day.enabled && (
                        <s-stack direction="block" gap="base">

                          <s-heading>Time slots</s-heading>

                          {day.slots.length === 0 && (
                            <s-banner tone="info">
                              No slots yet. Add your first delivery slot.
                            </s-banner>
                          )}

                          {day.slots.map((slot, index) => (
                            <s-box
                              key={`${weekday.id}-${index}`}
                              padding="base"
                              background="subdued"
                              borderRadius="base"
                            >
                              <s-stack direction="block" gap="base">

                                <s-stack
                                  direction="inline"
                                  alignItems="center"
                                >
                                  <s-heading>
                                    Slot {index + 1}
                                  </s-heading>

                                  <s-spacer />

                                  <s-button
                                    variant="tertiary"
                                    tone="critical"
                                    onClick={() =>
                                      deleteSlot(weekday.id, index)
                                    }
                                  >
                                    Delete
                                  </s-button>
                                </s-stack>

                                <s-text-field
                                  label="Start time"
                                  value={slot.start_time}
                                  placeholder="09:00"
                                  onChange={event =>
                                    updateSlot(
                                      weekday.id,
                                      index,
                                      { start_time: readValue(event) }
                                    )
                                  }
                                />

                                <s-text-field
                                  label="End time"
                                  value={slot.end_time}
                                  placeholder="12:00"
                                  onChange={event =>
                                    updateSlot(
                                      weekday.id,
                                      index,
                                      { end_time: readValue(event) }
                                    )
                                  }
                                />

                                <s-number-field
                                  label="Capacity (orders)"
                                  value={String(slot.capacity)}
                                  min={1}
                                  max={1000}
                                  step={1}
                                  onChange={event =>
                                    updateSlot(
                                      weekday.id,
                                      index,
                                      {
                                        capacity: Number(readValue(event)),
                                      }
                                    )
                                  }
                                />

                                <s-checkbox
                                  label="Slot is active"
                                  checked={slot.active !== false}
                                  onChange={event =>
                                    updateSlot(
                                      weekday.id,
                                      index,
                                      { active: readChecked(event) }
                                    )
                                  }
                                />

                              </s-stack>
                            </s-box>
                          ))}

                          <s-button
                            variant="secondary"
                            onClick={() => addSlot(weekday.id)}
                          >
                            Add time slot
                          </s-button>

                        </s-stack>
                      )}

                    </s-stack>
                  </s-box>
                );
              })}

              <s-divider />

              <s-button
                variant="primary"
                loading={saving}
                disabled={saving || !selectedGovernorate}
                onClick={saveSchedule}
              >
                Save delivery schedule
              </s-button>

            </s-stack>
          )}
        </s-section>
      )}
    </>
  );
}


// -----------------------------------------------------------------------------
// Local Delivery admin workspace
// -----------------------------------------------------------------------------

const LOCAL_DELIVERY_TABS = [
  { id: 'routes', label: 'Routes', description: 'Create routes and assign service areas' },
  { id: 'areas', label: 'Areas', description: 'Manage cities, markaz, districts and villages' },
  { id: 'route-schedule', label: 'Route Schedule', description: 'Configure delivery days and time slots per route' },
  { id: 'bookings', label: 'Bookings', description: 'Confirm and manage delivery bookings' },
  { id: 'calls', label: 'Customer calls', description: 'Track customer contact and call outcomes' },
  { id: 'dispatch', label: 'Dispatch', description: 'Assign deliveries to drivers' },
];

async function getAdminToken() {
  if (
    typeof shopify === 'undefined' ||
    !shopify.auth ||
    typeof shopify.auth.idToken !== 'function'
  ) {
    throw new Error('Shopify authentication API is unavailable.');
  }

  const token = await shopify.auth.idToken();
  if (!token) throw new Error('Unable to get Shopify authentication token.');
  return token;
}

async function adminApi(path, options = {}) {
  const token = await getAdminToken();
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(options.headers || {}),
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) {
    throw new Error(data.error || `Request failed: HTTP ${response.status}`);
  }
  return data;
}

function LocalDeliveryRoutesTab() {
  const [routes, setRoutes] = useState([]);
  const [areas, setAreas] = useState([]);
  const [selectedRouteId, setSelectedRouteId] = useState('');
  const [selectedAreaIds, setSelectedAreaIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    code: '',
    name_ar: '',
    name_en: '',
    default_capacity: '30',
    notes: '',
  });

  // Read the actual Shopify custom-element values on submit as a fallback
  // when a web-component change event does not update Preact state.
  const codeInputRef = useRef(null);
  const nameArInputRef = useRef(null);
  const nameEnInputRef = useRef(null);
  const capacityInputRef = useRef(null);
  const notesInputRef = useRef(null);

  const selectedRoute = routes.find(route => String(route.id) === String(selectedRouteId));

  async function loadData() {
    try {
      setLoading(true);
      setError('');
      const [routeData, areaData] = await Promise.all([
        adminApi('/api/admin/routes'),
        adminApi('/api/admin/areas'),
      ]);
      setRoutes(routeData.routes || []);
      setAreas(areaData.areas || []);
      const routeList = routeData.routes || [];
      const retainedRoute = routeList.find(
        route => String(route.id) === String(selectedRouteId)
      );
      const currentId = String(retainedRoute?.id || routeList[0]?.id || '');

      // Never request route details for a stale ID or when the list is empty.
      setSelectedRouteId(currentId);
      if (currentId) {
        const details = await adminApi(`/api/admin/routes/${currentId}`);
        setSelectedAreaIds((details.areas || []).map(item => Number(item.area_id)));
      } else {
        setSelectedAreaIds([]);
      }
    } catch (err) {
      setError(err.message || 'Unable to load routes.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, []);

  async function selectRoute(routeId) {
    setSelectedRouteId(routeId);
    setSuccess('');
    if (!routeId) {
      setSelectedAreaIds([]);
      return;
    }
    try {
      const details = await adminApi(`/api/admin/routes/${routeId}`);
      setSelectedAreaIds((details.areas || []).map(item => Number(item.area_id)));
    } catch (err) {
      setError(err.message || 'Unable to load route details.');
    }
  }

  async function createRoute() {
    const formValues = {
      code: String(codeInputRef.current?.value ?? form.code ?? '').trim(),
      name_ar: String(nameArInputRef.current?.value ?? form.name_ar ?? '').trim(),
      name_en: String(nameEnInputRef.current?.value ?? form.name_en ?? '').trim(),
      default_capacity: String(capacityInputRef.current?.value ?? form.default_capacity ?? '30'),
      notes: String(notesInputRef.current?.value ?? form.notes ?? '').trim(),
    };

    // Keep state synchronized with the real values from Shopify's web components.
    setForm(formValues);

    if (!formValues.code || !formValues.name_ar) {
      setError('Please enter the route code and Arabic route name.');
      return;
    }

    const capacity = Number(formValues.default_capacity);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10000) {
      setError('Default capacity must be a whole number between 1 and 10000.');
      return;
    }

    try {
      setSaving(true);
      setError('');
      setSuccess('');
      const data = await adminApi('/api/admin/routes', {
        method: 'POST',
        body: JSON.stringify({
          ...formValues,
          default_capacity: capacity,
        }),
      });
      setSuccess(`Route ${data.route?.code || ''} created successfully.`);
      setForm({ code: '', name_ar: '', name_en: '', default_capacity: '30', notes: '' });
      setShowCreate(false);
      await loadData();
      if (data.route?.id) await selectRoute(String(data.route.id));
    } catch (err) {
      setError(err.message || 'Unable to create route.');
    } finally {
      setSaving(false);
    }
  }

  async function saveAreas() {
    if (!selectedRouteId) return;
    try {
      setSaving(true);
      setError('');
      setSuccess('');
      await adminApi(`/api/admin/routes/${selectedRouteId}/areas`, {
        method: 'PUT',
        body: JSON.stringify({
          areas: selectedAreaIds.map((area_id, index) => ({
            area_id,
            stop_order: index + 1,
          })),
        }),
      });
      setSuccess('Route areas saved successfully.');
      await loadData();
    } catch (err) {
      setError(err.message || 'Unable to save route areas.');
    } finally {
      setSaving(false);
    }
  }

  function toggleArea(areaId, checked) {
    setSelectedAreaIds(current => {
      if (checked) return current.includes(areaId) ? current : [...current, areaId];
      return current.filter(id => id !== areaId);
    });
  }

  return (
    <>
      <s-section heading="Routes management">
        <s-stack direction="block" gap="base">
          <s-text color="subdued">
            Create delivery routes, then select the areas covered by each route.
            The same area can be assigned to more than one route.
          </s-text>
          <s-stack direction="inline" alignItems="center">
            <s-heading>{routes.length} routes</s-heading>
            <s-spacer />
            <s-button variant="primary" onClick={() => setShowCreate(value => !value)}>
              {showCreate ? 'Cancel' : 'Create route'}
            </s-button>
            <s-button variant="tertiary" onClick={loadData}>Refresh</s-button>
          </s-stack>

          {error && <s-banner tone="critical">{error}</s-banner>}
          {success && <s-banner tone="success">{success}</s-banner>}
          {loading && <s-banner tone="info">Loading routes and areas...</s-banner>}

          {showCreate && (
            <s-box border="base" borderRadius="base" padding="base">
              <s-stack direction="block" gap="base">
                <s-heading>Create new route</s-heading>
                <s-text-field
                  label="Route code"
                  ref={codeInputRef}
                  value={form.code}
                  placeholder="CAIRO-EAST"
                  onInput={event => setForm(current => ({ ...current, code: readValue(event) }))}
                  onChange={event => setForm(current => ({ ...current, code: readValue(event) }))}
                />
                <s-text-field
                  label="Route name (Arabic)"
                  ref={nameArInputRef}
                  value={form.name_ar}
                  onInput={event => setForm(current => ({ ...current, name_ar: readValue(event) }))}
                  onChange={event => setForm(current => ({ ...current, name_ar: readValue(event) }))}
                />
                <s-text-field
                  label="Route name (English)"
                  ref={nameEnInputRef}
                  value={form.name_en}
                  onInput={event => setForm(current => ({ ...current, name_en: readValue(event) }))}
                  onChange={event => setForm(current => ({ ...current, name_en: readValue(event) }))}
                />
                <s-number-field
                  label="Default capacity (orders per slot)"
                  ref={capacityInputRef}
                  value={form.default_capacity}
                  min={1}
                  max={10000}
                  onInput={event => setForm(current => ({ ...current, default_capacity: readValue(event) }))}
                  onChange={event => setForm(current => ({ ...current, default_capacity: readValue(event) }))}
                />
                <s-text-field
                  label="Notes (optional)"
                  ref={notesInputRef}
                  value={form.notes}
                  onInput={event => setForm(current => ({ ...current, notes: readValue(event) }))}
                  onChange={event => setForm(current => ({ ...current, notes: readValue(event) }))}
                />
                <s-button variant="primary" loading={saving} disabled={saving} onClick={createRoute}>
                  Save route
                </s-button>
              </s-stack>
            </s-box>
          )}

          {!loading && routes.length === 0 && (
            <s-banner tone="info">
              No routes have been created yet. Create your first route to get started.
            </s-banner>
          )}

          {!loading && routes.length > 0 && (
            <>
              <s-select
                label="Select route"
                value={selectedRouteId}
                onChange={value => selectRoute(readValue(value))}
              >
                {routes.map(route => (
                  <s-option key={route.id} value={String(route.id)}>
                    {route.code} — {route.name_ar}
                  </s-option>
                ))}
              </s-select>

              {selectedRoute && (
                <s-box border="base" borderRadius="base" padding="base">
                  <s-stack direction="block" gap="base">
                    <s-stack direction="inline" alignItems="center">
                      <s-heading>{selectedRoute.name_ar}</s-heading>
                      <s-spacer />
                      <s-badge tone={selectedRoute.active ? 'success' : 'warning'}>
                        {selectedRoute.active ? 'Active' : 'Inactive'}
                      </s-badge>
                    </s-stack>
                    <s-text color="subdued">
                      {selectedRoute.code} · Capacity {selectedRoute.default_capacity} orders per slot · {selectedRoute.areas_count || 0} assigned areas
                    </s-text>
                    <s-divider />
                    <s-heading>Areas covered by this route</s-heading>
                    {areas.length === 0 && (
                      <s-banner tone="warning">
                        No active areas found. Add areas from the Areas tab first.
                      </s-banner>
                    )}
                    {areas.map(area => (
                      <s-checkbox
                        key={area.id}
                        label={`${area.name_ar}${area.name_en ? ` — ${area.name_en}` : ''} (${area.governorate_name_ar || ''})`}
                        checked={selectedAreaIds.includes(Number(area.id))}
                        onChange={value => toggleArea(Number(area.id), readChecked(value))}
                      />
                    ))}
                    <s-button variant="primary" loading={saving} disabled={saving} onClick={saveAreas}>
                      Save assigned areas
                    </s-button>
                  </s-stack>
                </s-box>
              )}
            </>
          )}
        </s-stack>
      </s-section>
    </>
  );
}

function LocalDeliveryAreasTab() {
  const [areas, setAreas] = useState([]);
  const [governorates, setGovernorates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState({
    governorate_id: '',
    parent_area_id: '',
    name_ar: '',
    name_en: '',
    area_type: 'city',
  });

  async function loadData() {
    try {
      setLoading(true);
      setError('');
      const [areaData, governorateResponse] = await Promise.all([
        adminApi('/api/admin/areas'),
        adminApi('/api/governorates'),
      ]);
      if (!governorateResponse.success) {
        throw new Error(governorateResponse.error || 'Unable to load governorates.');
      }
      setAreas(areaData.areas || []);
      setGovernorates(governorateResponse.governorates || []);
      setForm(current => ({
        ...current,
        governorate_id: current.governorate_id || String(governorateResponse.governorates?.[0]?.id || ''),
      }));
    } catch (err) {
      setError(err.message || 'Unable to load areas.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, []);

  async function createArea() {
    try {
      setSaving(true);
      setError('');
      setSuccess('');
      await adminApi('/api/admin/areas', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          governorate_id: Number(form.governorate_id),
          parent_area_id: form.parent_area_id ? Number(form.parent_area_id) : null,
        }),
      });
      setSuccess('Area created successfully.');
      setForm(current => ({ ...current, parent_area_id: '', name_ar: '', name_en: '' }));
      await loadData();
    } catch (err) {
      setError(err.message || 'Unable to create area.');
    } finally {
      setSaving(false);
    }
  }

  const parentOptions = areas.filter(area =>
    String(area.governorate_id) === String(form.governorate_id)
  );

  return (
    <>
      <s-section heading="Areas management">
        <s-stack direction="block" gap="base">
          <s-text color="subdued">
            Build your delivery geography. Areas can be cities, markaz, districts or villages and can later be assigned to multiple routes.
          </s-text>
          <s-stack direction="inline" alignItems="center">
            <s-heading>{areas.length} active areas</s-heading>
            <s-spacer />
            <s-button variant="tertiary" onClick={loadData}>Refresh</s-button>
          </s-stack>
          {error && <s-banner tone="critical">{error}</s-banner>}
          {success && <s-banner tone="success">{success}</s-banner>}
          {loading && <s-banner tone="info">Loading areas...</s-banner>}

          <s-box border="base" borderRadius="base" padding="base">
            <s-stack direction="block" gap="base">
              <s-heading>Add new area</s-heading>
              <s-select
                label="Governorate"
                value={form.governorate_id}
                onChange={value => setForm(current => ({
                  ...current,
                  governorate_id: readValue(value),
                  parent_area_id: '',
                }))}
              >
                {governorates.map(governorate => (
                  <s-option key={governorate.id} value={String(governorate.id)}>
                    {governorate.name_ar} — {governorate.name_en}
                  </s-option>
                ))}
              </s-select>
              <s-select
                label="Parent area (optional)"
                value={form.parent_area_id}
                onChange={value => setForm(current => ({ ...current, parent_area_id: readValue(value) }))}
              >
                <s-option value="">No parent area</s-option>
                {parentOptions.map(area => (
                  <s-option key={area.id} value={String(area.id)}>
                    {area.name_ar}
                  </s-option>
                ))}
              </s-select>
              <s-select
                label="Area type"
                value={form.area_type}
                onChange={value => setForm(current => ({ ...current, area_type: readValue(value) }))}
              >
                <s-option value="city">City</s-option>
                <s-option value="markaz">Markaz</s-option>
                <s-option value="district">District</s-option>
                <s-option value="village">Village</s-option>
              </s-select>
              <s-text-field
                label="Area name (Arabic)"
                value={form.name_ar}
                onChange={value => setForm(current => ({ ...current, name_ar: readValue(value) }))}
              />
              <s-text-field
                label="Area name (English)"
                value={form.name_en}
                onChange={value => setForm(current => ({ ...current, name_en: readValue(value) }))}
              />
              <s-button variant="primary" loading={saving} disabled={saving || !form.governorate_id || !form.name_ar.trim()} onClick={createArea}>
                Add area
              </s-button>
            </s-stack>
          </s-box>

          <s-heading>Existing areas</s-heading>
          {!loading && areas.length === 0 && (
            <s-banner tone="info">No areas created yet. Add the first area above.</s-banner>
          )}
          {areas.map(area => (
            <s-box key={area.id} border="base" borderRadius="base" padding="small">
              <s-stack direction="inline" alignItems="center">
                <s-stack direction="block" gap="none">
                  <s-text>{area.name_ar}{area.name_en ? ` — ${area.name_en}` : ''}</s-text>
                  <s-text color="subdued" size="small">
                    {area.governorate_name_ar} · {area.area_type}
                  </s-text>
                </s-stack>
                <s-spacer />
                <s-badge>{area.id}</s-badge>
              </s-stack>
            </s-box>
          ))}
        </s-stack>
      </s-section>
    </>
  );
}

function LocalDeliveryRouteScheduleTab() {
  const [routes, setRoutes] = useState([]);
  const [selectedRouteId, setSelectedRouteId] = useState('');
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [days, setDays] = useState(emptyDays());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function loadRoutes(preferredId = selectedRouteId) {
    try {
      setLoading(true);
      setError('');
      const data = await adminApi('/api/admin/routes');
      const list = data.routes || [];
      setRoutes(list);
      const current = list.find(item => String(item.id) === String(preferredId)) || list[0] || null;
      setSelectedRouteId(current ? String(current.id) : '');
      if (current) await loadRouteSchedule(String(current.id));
      else {
        setSelectedRoute(null);
        setDays(emptyDays());
      }
    } catch (err) {
      setError(err.message || 'Unable to load routes.');
    } finally {
      setLoading(false);
    }
  }

  async function loadRouteSchedule(routeId) {
    if (!routeId) return;
    const data = await adminApi(`/api/admin/routes/${routeId}`);
    setSelectedRoute(data.route || null);
    const savedDays = data.days || [];
    setDays(WEEKDAYS.map(weekday => {
      const saved = savedDays.find(item => Number(item.weekday) === weekday.id);
      return {
        weekday: weekday.id,
        enabled: Boolean(saved?.enabled),
        slots: (saved?.slots || []).map(slot => ({
          id: slot.id,
          start_time: slot.start_time,
          end_time: slot.end_time,
          capacity_override: slot.capacity_override == null ? null : Number(slot.capacity_override),
          active: Boolean(slot.active),
        })),
      };
    }));
  }

  useEffect(() => { loadRoutes(''); }, []);

  async function selectRoute(routeId) {
    setSelectedRouteId(routeId);
    setSuccess('');
    setError('');
    if (!routeId) {
      setSelectedRoute(null);
      setDays(emptyDays());
      return;
    }
    try {
      setLoading(true);
      await loadRouteSchedule(routeId);
    } catch (err) {
      setError(err.message || 'Unable to load this route schedule.');
    } finally {
      setLoading(false);
    }
  }

  function updateDay(weekday, patch) {
    setDays(current => current.map(day => day.weekday === weekday ? { ...day, ...patch } : day));
  }

  function updateSlot(weekday, index, patch) {
    setDays(current => current.map(day => day.weekday === weekday
      ? { ...day, slots: day.slots.map((slot, slotIndex) => slotIndex === index ? { ...slot, ...patch } : slot) }
      : day));
  }

  function addSlot(weekday) {
    setDays(current => current.map(day => day.weekday === weekday
      ? { ...day, enabled: true, slots: [...day.slots, { start_time: '09:00', end_time: '12:00', capacity_override: null, active: true }] }
      : day));
  }

  function deleteSlot(weekday, index) {
    setDays(current => current.map(day => day.weekday === weekday
      ? { ...day, slots: day.slots.filter((slot, slotIndex) => slotIndex !== index) }
      : day));
  }

  async function saveSchedule() {
    if (!selectedRouteId) return;
    try {
      setSaving(true);
      setError('');
      setSuccess('');
      const payload = {
        days: days.map(day => ({
          weekday: day.weekday,
          enabled: Boolean(day.enabled),
          slots: day.slots.map(slot => ({
            ...(slot.id ? { id: Number(slot.id) } : {}),
            start_time: slot.start_time,
            end_time: slot.end_time,
            capacity_override: slot.capacity_override == null || slot.capacity_override === '' ? null : Number(slot.capacity_override),
            active: Boolean(slot.active),
          })),
        })),
      };
      await adminApi(`/api/admin/routes/${selectedRouteId}/schedule`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      await loadRouteSchedule(selectedRouteId);
      setSuccess('Route schedule saved successfully.');
    } catch (err) {
      setError(err.message || 'Unable to save route schedule.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <s-section heading="Route delivery schedule">
      <s-stack direction="block" gap="base">
        <s-text color="subdued">
          Set delivery days, time slots and capacity separately for each route. The legacy governorate schedule remains unchanged.
        </s-text>
        {error && <s-banner tone="critical">{error}</s-banner>}
        {success && <s-banner tone="success">{success}</s-banner>}
        {loading && <s-banner tone="info">Loading route schedule...</s-banner>}
        {!loading && routes.length === 0 && (
          <s-banner tone="info">Create a delivery route first, then configure its schedule here.</s-banner>
        )}
        {routes.length > 0 && (
          <>
            <s-select label="Select route" value={selectedRouteId} onChange={value => selectRoute(readValue(value))}>
              {routes.map(route => <s-option key={route.id} value={String(route.id)}>{route.code} — {route.name_ar}</s-option>)}
            </s-select>
            {selectedRoute && (
              <>
                <s-banner tone="info">
                  Empty slot capacity uses the route default: {selectedRoute.default_capacity} orders. Capacity is shared across all areas assigned to this route.
                </s-banner>
                {WEEKDAYS.map(weekday => {
                  const day = days.find(item => item.weekday === weekday.id) || { enabled: false, slots: [] };
                  return (
                    <s-box key={weekday.id} border="base" borderRadius="base" padding="base">
                      <s-stack direction="block" gap="base">
                        <s-stack direction="inline" alignItems="center">
                          <s-stack direction="block" gap="none">
                            <s-heading>{weekday.en}</s-heading>
                            <s-text color="subdued">{weekday.ar}</s-text>
                          </s-stack>
                          <s-spacer />
                          <s-badge tone={day.enabled ? 'success' : 'neutral'}>{day.enabled ? 'Enabled' : 'Disabled'}</s-badge>
                        </s-stack>
                        <s-checkbox label="Enable delivery on this day" checked={day.enabled} onChange={value => updateDay(weekday.id, { enabled: readChecked(value) })} />
                        {day.enabled && (
                          <s-stack direction="block" gap="base">
                            {day.slots.length === 0 && <s-banner tone="info">No slots configured for this day.</s-banner>}
                            {day.slots.map((slot, index) => (
                              <s-box key={`${weekday.id}-${slot.id || 'new'}-${index}`} padding="base" background="subdued" borderRadius="base">
                                <s-stack direction="block" gap="base">
                                  <s-stack direction="inline" alignItems="center">
                                    <s-heading>Slot {index + 1}</s-heading>
                                    <s-spacer />
                                    <s-button variant="tertiary" tone="critical" onClick={() => deleteSlot(weekday.id, index)}>Remove</s-button>
                                  </s-stack>
                                  <s-text-field label="Start time" value={slot.start_time} placeholder="09:00" onChange={value => updateSlot(weekday.id, index, { start_time: readValue(value) })} />
                                  <s-text-field label="End time" value={slot.end_time} placeholder="12:00" onChange={value => updateSlot(weekday.id, index, { end_time: readValue(value) })} />
                                  <s-checkbox label="Use route default capacity" checked={slot.capacity_override == null} onChange={value => updateSlot(weekday.id, index, { capacity_override: readChecked(value) ? null : Number(selectedRoute.default_capacity) })} />
                                  <s-number-field label="Capacity (orders)" value={String(slot.capacity_override == null ? selectedRoute.default_capacity : slot.capacity_override)} min={1} max={10000} step={1} disabled={slot.capacity_override == null} onChange={value => updateSlot(weekday.id, index, { capacity_override: Number(readValue(value)) })} />
                                  <s-checkbox label="Slot is active" checked={slot.active !== false} onChange={value => updateSlot(weekday.id, index, { active: readChecked(value) })} />
                                </s-stack>
                              </s-box>
                            ))}
                            <s-button variant="secondary" onClick={() => addSlot(weekday.id)}>Add time slot</s-button>
                          </s-stack>
                        )}
                      </s-stack>
                    </s-box>
                  );
                })}
                <s-button variant="primary" loading={saving} disabled={saving || loading} onClick={saveSchedule}>Save route schedule</s-button>
              </>
            )}
          </>
        )}
      </s-stack>
    </s-section>
  );
}

function LocalDeliveryComingSoon({ title, description }) {
  return (
    <s-section heading={title}>
      <s-banner tone="info">
        {description}
        {' '}This section will be connected after its API and workflow are implemented.
      </s-banner>
    </s-section>
  );
}

export default function DeliveryPage() {
  const [activeTab, setActiveTab] = useState('routes');

  return (
    <s-page heading="Local Delivery">
      <s-section>
        <s-stack direction="block" gap="base">
          <s-heading>Local Delivery Management</s-heading>
          <s-text color="subdued">
            Manage routes, service areas, schedules, bookings, customer calls and driver dispatch from one workspace.
          </s-text>
          <s-box border="base" borderRadius="base" padding="small">
            <s-stack direction="inline" gap="small">
              {LOCAL_DELIVERY_TABS.map(tab => (
                <s-button
                  key={tab.id}
                  variant={activeTab === tab.id ? 'primary' : 'tertiary'}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {tab.label}
                </s-button>
              ))}
            </s-stack>
          </s-box>
        </s-stack>
      </s-section>

      {activeTab === 'routes' && <LocalDeliveryRoutesTab />}
      {activeTab === 'areas' && <LocalDeliveryAreasTab />}
      {activeTab === 'route-schedule' && <LocalDeliveryRouteScheduleTab />}
      {activeTab === 'bookings' && (
        <LocalDeliveryComingSoon
          title="Delivery bookings"
          description="Booking list, confirmation, rescheduling, cancellation and booking history are next."
        />
      )}
      {activeTab === 'calls' && (
        <LocalDeliveryComingSoon
          title="Customer calls"
          description="Call outcomes, customer agreement, notes and follow-up history are next."
        />
      )}
      {activeTab === 'dispatch' && (
        <LocalDeliveryComingSoon
          title="Driver dispatch"
          description="Assign confirmed bookings to existing employees as drivers and track delivery status."
        />
      )}
    </s-page>
  );
}
