// Alreyada Operations UI kit.
// App Home renders ONLY Shopify Polaris web components (s-*). Plain HTML elements,
// class names and CSS are not laid out inside Shopify Admin, so every building
// block here is a thin wrapper around Polaris components.
import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { tr, lang, setLang } from '../lib/i18n.js';
import { readValue, readChecked } from '../lib/api.js';

// ---------- Icons (Polaris icon names) ----------
const ICONS = {
  home: 'home', orders: 'order', truck: 'delivery', team: 'person', gear: 'settings',
  chevron: 'chevron-right', back: 'arrow-left', check: 'check', search: 'search', phone: 'phone',
  store: 'store', calendar: 'calendar', scan: 'barcode', inbox: 'empty', globe: 'globe',
  alert: 'alert-triangle', external: 'external', close: 'x', menu: 'menu', refresh: 'refresh', edit: 'edit',
};
export function Icon({ name, tone, size }) {
  return <s-icon type={ICONS[name] || name} tone={tone} size={size} />;
}

// ---------- Toast (Shopify Admin toast) ----------
export function toast(message, isError = false) {
  if (!message) return;
  try { shopify.toast.show(String(message), { isError }); } catch { /* preview harness */ }
}

// ---------- Text ----------
export const Text = ({ children, strong, tone, subdued, ...rest }) => (
  <s-text type={strong ? 'strong' : undefined} tone={tone} color={subdued ? 'subdued' : undefined} {...rest}>{children}</s-text>
);
export const Muted = ({ children }) => <s-text color="subdued">{children}</s-text>;
export const Strong = ({ children }) => <s-text type="strong">{children}</s-text>;
export const P = ({ children, subdued, tone }) => <s-paragraph color={subdued ? 'subdued' : undefined} tone={tone}>{children}</s-paragraph>;
export const Heading = ({ children }) => <s-heading>{children}</s-heading>;

// ---------- Layout ----------
export const Stack = ({ children, gap = 'base', ...rest }) => <s-stack gap={gap} {...rest}>{children}</s-stack>;
export const Row = ({ children, gap = 'small-200', justify, align = 'center', ...rest }) => (
  <s-stack direction="inline" gap={gap} justifyContent={justify} alignItems={align} {...rest}>{children}</s-stack>
);
export const Spread = ({ children, gap = 'small-200' }) => <Row gap={gap} justify="space-between">{children}</Row>;
export const End = ({ children }) => <Row justify="end">{children}</Row>;

// Responsive grid: one column on phones, `cols` columns when wide enough.
export function Columns({ children, cols = 2, min = 560, gap = 'base' }) {
  const wide = Array.from({ length: cols }, () => '1fr').join(' ');
  return (
    <s-query-container>
      <s-grid gap={gap} gridTemplateColumns={`@container (inline-size > ${min}px) ${wide}, 1fr`}>{children}</s-grid>
    </s-query-container>
  );
}
// Auto-fitting tiles (metrics, choices).
export function Tiles({ children, gap = 'small-300', narrow = 2, wide = 4 }) {
  const n = k => Array.from({ length: k }, () => '1fr').join(' ');
  return (
    <s-query-container>
      <s-grid gap={gap} gridTemplateColumns={`@container (inline-size > 560px) ${n(wide)}, ${n(narrow)}`}>{children}</s-grid>
    </s-query-container>
  );
}
// Direction-aware chevrons (icons are not mirrored automatically).
export const nextIcon = () => (lang.value === 'ar' ? 'chevron-left' : 'chevron-right');
export const prevIcon = () => (lang.value === 'ar' ? 'chevron-right' : 'chevron-left');

export const Box = ({ children, padding = 'base', ...rest }) => <s-box padding={padding} {...rest}>{children}</s-box>;
// Bordered inner panel.
export const Panel = ({ children, padding = 'base', background }) => (
  <s-box padding={padding} border="base" borderRadius="base" background={background}>{children}</s-box>
);
export const Divider = () => <s-divider />;

// ---------- Controls ----------
const VARIANTS = {
  primary: ['primary', undefined], secondary: ['secondary', undefined], plain: ['tertiary', undefined],
  critical: ['primary', 'critical'], 'danger-plain': ['tertiary', 'critical'], 'danger': ['secondary', 'critical'],
};
export function Button({ variant = 'secondary', busy, disabled, icon, children, onClick, type, label, slot, commandFor, command, ...rest }) {
  const [v, tone] = VARIANTS[variant] || VARIANTS.secondary;
  return (
    <s-button variant={v} tone={tone} loading={busy || undefined} disabled={disabled || busy || undefined}
      icon={icon ? (ICONS[icon] || icon) : undefined} type={type} slot={slot} commandFor={commandFor} command={command}
      accessibilityLabel={label || rest['aria-label']} onClick={onClick}>
      {children}
    </s-button>
  );
}

export function Badge({ tone = 'neutral', children, icon }) {
  return <s-badge tone={tone === 'neutral' ? undefined : tone} icon={icon ? (ICONS[icon] || icon) : undefined}>{children}</s-badge>;
}

export function Alert({ tone = 'info', title, children, action }) {
  return (
    <s-banner tone={tone} heading={title}>
      {children}
      {action ? <s-box paddingBlockStart="small-200">{action}</s-box> : null}
    </s-banner>
  );
}

export function TextField({ label, value, onValue, hint, error, placeholder, multiline, rows = 3, disabled, maxLength, hideLabel, id, onKeyDown, ...rest }) {
  const common = {
    label, value, details: hint, error, placeholder, disabled: disabled || undefined, maxLength, id,
    labelAccessibilityVisibility: hideLabel ? 'exclusive' : undefined,
    onInput: e => onValue?.(readValue(e)),
  };
  if (multiline) return <s-text-area rows={rows} {...common} />;
  return <s-text-field {...common} onKeyDown={onKeyDown} {...rest} />;
}

export function DateTimeField({ label, value, onValue, hint }) {
  // Polaris has no date-time field: a date field plus a time select.
  const [date = '', time = ''] = (value || '').split('T');
  const times = [];
  for (let h = 9; h <= 22; h++) for (const m of ['00', '30']) times.push(`${String(h).padStart(2, '0')}:${m}`);
  const set = (d, t) => onValue(d ? `${d}T${t || '10:00'}` : '');
  return (
    <Columns cols={2} min={360} gap="small-300">
      <s-date-field label={label} value={date} details={hint} onChange={e => set(readValue(e), time)} />
      <Select label={tr('الوقت', 'Time')} value={time || '10:00'} onValue={t => set(date, t)} options={times.map(t => ({ value: t, label: t }))} />
    </Columns>
  );
}

export function Select({ label, value, onValue, options, hint, disabled, hideLabel, placeholder }) {
  return (
    <s-select label={label} value={value} details={hint} disabled={disabled || undefined} placeholder={placeholder}
      labelAccessibilityVisibility={hideLabel ? 'exclusive' : undefined} onChange={e => onValue?.(readValue(e))}>
      {options.map(o => <s-option key={o.value} value={o.value} disabled={o.disabled || undefined} selected={String(o.value) === String(value) || undefined}>{o.label}</s-option>)}
    </s-select>
  );
}

export function Checkbox({ checked, onChange, label, hint, disabled }) {
  return <s-checkbox label={label} details={hint} checked={checked || undefined} disabled={disabled || undefined} onChange={e => onChange(readChecked(e))} />;
}

export function Switch({ checked, onChange, label, hint, disabled }) {
  return <s-switch label={label} details={hint} checked={checked || undefined} disabled={disabled || undefined} onChange={e => onChange(readChecked(e))} />;
}

// Single choice shown as large options (method, branch, outcome).
export function ChoiceCards({ label, value, onValue, options, disabled }) {
  return (
    <s-choice-list label={label} disabled={disabled || undefined} onChange={e => {
      const v = e?.currentTarget?.values?.[0] ?? readValue(e);
      onValue(v);
    }}>
      {options.map(o => (
        <s-choice key={o.value} value={o.value} selected={value === o.value || undefined} disabled={o.disabled || undefined}>
          {o.label}
          {o.hint ? <s-text slot="details">{o.hint}</s-text> : null}
        </s-choice>
      ))}
    </s-choice-list>
  );
}

// View switcher (replaces tabs): a row of buttons that wraps on phones.
export function Tabs({ items, value, onChange }) {
  return (
    <s-stack direction="inline" gap="small-200">
      {items.map(item => (
        <s-button key={item.value} variant={value === item.value ? 'primary' : 'secondary'} onClick={() => onChange(item.value)}>
          {item.label}{item.count != null ? ` (${item.count})` : ''}
        </s-button>
      ))}
    </s-stack>
  );
}

// ---------- Containers ----------
export function Card({ title, actions, children, padding }) {
  if (actions) {
    return (
      <s-section padding={padding}>
        <s-stack gap="base">
          <Spread>{title ? <s-heading>{title}</s-heading> : <s-box />}<Row>{actions}</Row></Spread>
          {children}
        </s-stack>
      </s-section>
    );
  }
  return <s-section heading={title} padding={padding}>{children}</s-section>;
}

export function Metric({ value, label, tone, onClick }) {
  const alert = tone === 'alert' && Number(value) > 0;
  return (
    <s-clickable onClick={onClick} border="base" borderRadius="base" padding="base" background={alert ? 'strong' : 'base'} accessibilityLabel={`${label}: ${value}`}>
      <s-stack gap="small-100">
        <s-heading>{alert ? <s-text tone="critical">{String(value)}</s-text> : String(value)}</s-heading>
        <s-text color="subdued">{label}</s-text>
      </s-stack>
    </s-clickable>
  );
}

export function Empty({ icon = 'inbox', title, children }) {
  return (
    <s-box padding="large-200">
      <s-stack gap="small-200" alignItems="center">
        <s-icon type={ICONS[icon] || icon} />
        {title && <s-heading>{title}</s-heading>}
        {children ? <s-paragraph color="subdued">{children}</s-paragraph> : null}
      </s-stack>
    </s-box>
  );
}

export function Skeleton() {
  return (
    <s-box padding="large">
      <s-stack alignItems="center"><s-spinner accessibilityLabel={tr('جاري التحميل', 'Loading')} /></s-stack>
    </s-box>
  );
}

// Clickable list row: title line, meta line, chevron.
export function ListItem({ title, meta, badges, onClick }) {
  return (
    <s-clickable onClick={onClick} paddingBlock="small-300" paddingInline="base">
      <Spread>
        <s-stack gap="small-100">
          <Row>{title}{badges}</Row>
          {meta ? <s-text color="subdued">{meta}</s-text> : null}
        </s-stack>
        <s-icon type={nextIcon()} />
      </Spread>
    </s-clickable>
  );
}
export function List({ children }) {
  const items = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean);
  return (
    <s-stack gap="none">
      {items.map((child, i) => <Fragment key={i}>{i > 0 && <s-divider />}{child}</Fragment>)}
    </s-stack>
  );
}

// Key/value rows.
export function KeyValue({ rows }) {
  return (
    <s-stack gap="small-200">
      {rows.map(([k, v], i) => (
        <s-grid key={i} gap="small-300" gridTemplateColumns="minmax(90px, 35%) 1fr" alignItems="start">
          <s-text color="subdued">{k}</s-text>
          <s-text>{v ?? '—'}</s-text>
        </s-grid>
      ))}
    </s-stack>
  );
}

export function Steps({ steps }) {
  const index = steps.findIndex(s => s.state === 'current');
  return (
    <s-stack gap="small-200">
      <s-stack direction="inline" gap="small-200">
        {steps.map((s, i) => (
          <s-badge key={i} tone={s.state === 'done' ? 'success' : s.state === 'current' ? 'info' : undefined}
            icon={s.state === 'done' ? 'check' : s.state === 'current' ? 'circle-dashed' : undefined}>{s.label}</s-badge>
        ))}
      </s-stack>
      {index >= 0 && <s-text color="subdued">{tr('الخطوة', 'Step')} {index + 1}/{steps.length}: {steps[index].label}</s-text>}
    </s-stack>
  );
}

// ---------- Overlays ----------
let modalSeq = 0;
// Mounted while open; shows a Polaris modal and reports when it closes.
export function Modal({ title, children, onClose, actions, size }) {
  const ref = useRef(null);
  const [id] = useState(() => `ao-modal-${++modalSeq}`);
  useEffect(() => {
    let tries = 0;
    const open = () => {
      const el = ref.current;
      if (el && typeof el.showOverlay === 'function') el.showOverlay();
      else if (tries++ < 20) setTimeout(open, 25);
    };
    open();
  }, []);
  return (
    <s-modal ref={ref} id={id} heading={title} size={size} onHide={() => onClose()}>
      <s-stack gap="base">{children}</s-stack>
      {actions}
    </s-modal>
  );
}
// Confirmation for important or irreversible actions. Optional required reason.
export function Confirm({ title, message, confirmLabel, tone = 'primary', reasonLabel, onConfirm, onClose }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try { await onConfirm(reason.trim()); onClose(); } finally { setBusy(false); }
  }
  return (
    <Modal title={title} onClose={onClose} actions={<>
      <s-button slot="secondary-actions" onClick={onClose} disabled={busy || undefined}>{tr('رجوع', 'Back')}</s-button>
      <s-button slot="primary-action" variant="primary" tone={tone === 'critical' ? 'critical' : undefined} loading={busy || undefined}
        disabled={(reasonLabel && !reason.trim()) || busy || undefined} onClick={go}>{confirmLabel}</s-button>
    </>}>
      {message && <s-paragraph>{message}</s-paragraph>}
      {reasonLabel && <TextField label={reasonLabel} value={reason} onValue={setReason} multiline />}
    </Modal>
  );
}

// ---------- Shell ----------
export function LanguageToggle({ slot }) {
  return (
    <s-button slot={slot} variant="tertiary" icon="globe" onClick={() => setLang(lang.value === 'ar' ? 'en' : 'ar')}>
      {lang.value === 'ar' ? 'English' : 'العربية'}
    </s-button>
  );
}

// Page frame: Shopify title bar (heading, back, actions) and content stack.
// Navigation lives in the Shopify Admin sidebar (s-app-nav in AppHome.jsx).
export function Page({ title, subtitle, back, actions, children }) {
  const location = useLocation();
  return (
    <s-page heading={title} inlineSize="base">
      {back && <s-button slot="breadcrumb-actions" icon="arrow-left" accessibilityLabel={tr('رجوع', 'Back')} onClick={() => location.route(back)} />}
      {actions}
      <LanguageToggle slot="secondary-actions" />
      <s-stack gap="base">
        {subtitle ? <s-text color="subdued">{subtitle}</s-text> : null}
        {children}
      </s-stack>
    </s-page>
  );
}

// Runs an async action once at a time (prevents duplicate submissions).
export function useAction() {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  async function run(key, fn, { success } = {}) {
    if (busy) return null;
    setBusy(key); setError('');
    try {
      const result = await fn();
      if (success !== false) toast(success || result?.message || tr('تم الحفظ', 'Saved'));
      return result;
    } catch (err) {
      setError(err.message || tr('حدث خطأ', 'Something went wrong'));
      return { error: err };
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, setError, run };
}

export { readValue, readChecked };
