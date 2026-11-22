// Alreyada Operations UI kit (plain elements + design-system CSS).
import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { tr, lang, setLang } from '../lib/i18n.js';

// ---------- Icons (inline, currentColor) ----------
const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  orders: 'M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h4',
  truck: 'M3 6h11v10H3zM14 9h4l3 3v4h-7zM7 19a2 2 0 1 0 0-.01M17 19a2 2 0 1 0 0-.01',
  team: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M17 11a3 3 0 1 0 0-6M17.5 14a5 5 0 0 1 4 6',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.8l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 14.2H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.2 7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9.8 3V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.8 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.8H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1.1z',
  chevron: 'M9 6l6 6-6 6',
  back: 'M15 6l-6 6 6 6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'M5 12.5l4.5 4.5L19 7',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  store: 'M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4',
  scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10',
  inbox: 'M3 13h5l2 3h4l2-3h5M5 5h14l2 8v6H3v-6z',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
  alert: 'M12 8v5M12 16.5v.01M10.3 3.9 2.6 17.4A2 2 0 0 0 4.3 20.4h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
};
export function Icon({ name, className = '', size }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width={size || 20} height={size || 20} fill="none" stroke="currentColor"
      stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={P[name] || ''} />
    </svg>
  );
}

// ---------- Toast ----------
const toastSignal = signal(null);
let toastTimer = null;
export function toast(message) {
  toastSignal.value = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastSignal.value = null; }, 3200);
}
export function ToastHost() {
  if (!toastSignal.value) return null;
  return <div className="ao-toast" role="status" aria-live="polite"><div>{toastSignal.value}</div></div>;
}

// ---------- Primitives ----------
export function Button({ variant = 'secondary', size, block, busy, disabled, icon, children, onClick, type = 'button', title, ...rest }) {
  const cls = ['ao-btn', variant !== 'secondary' && `ao-btn--${variant}`, size === 'lg' && 'ao-btn--lg', block && 'ao-btn--block', !children && 'ao-btn--icon'].filter(Boolean).join(' ');
  return (
    <button type={type} className={cls} disabled={disabled || busy} onClick={onClick} title={title} aria-busy={busy ? 'true' : undefined} {...rest}>
      {busy ? <span className="ao-spinner" aria-hidden="true" /> : icon ? <Icon name={icon} size={18} className={icon === 'chevron' || icon === 'back' ? 'ao-flip' : ''} /> : null}
      {children}
    </button>
  );
}

export function Badge({ tone = 'neutral', plain, children }) {
  const cls = ['ao-badge', tone !== 'neutral' && `ao-badge--${tone}`, plain && 'ao-badge--plain'].filter(Boolean).join(' ');
  return <span className={cls}>{children}</span>;
}

export function Alert({ tone = 'info', title, children, action }) {
  return (
    <div className={`ao-alert ao-alert--${tone}`} role={tone === 'critical' ? 'alert' : 'status'}>
      <div className="ao-alert__body">
        {title && <div className="ao-strong">{title}</div>}
        {children}
      </div>
      {action}
    </div>
  );
}

export function Card({ title, actions, children, action: isAction, flush, className = '' }) {
  return (
    <section className={`ao-card ${isAction ? 'ao-card--action' : ''} ${className}`}>
      {(title || actions) && (
        <div className="ao-card__head">
          {typeof title === 'string' ? <h2>{title}</h2> : title}
          {actions && <div className="ao-row">{actions}</div>}
        </div>
      )}
      {flush ? children : <div className="ao-card__body">{children}</div>}
    </section>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="ao-field">
      {label && <span>{label}</span>}
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Input(props) { return <input className="ao-input" {...props} />; }
export function Textarea(props) { return <textarea className="ao-textarea" {...props} />; }
export function Select({ options, ...props }) {
  return (
    <select className="ao-select" {...props}>
      {options.map(o => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
    </select>
  );
}
export function Switch({ checked, onChange, label, disabled }) {
  return (
    <label className="ao-switch">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={e => onChange(e.currentTarget.checked)} />
      {label && <span>{label}</span>}
    </label>
  );
}

export function Tabs({ items, value, onChange }) {
  return (
    <div className="ao-tabs" role="tablist">
      {items.map(item => (
        <button key={item.value} type="button" role="tab" aria-selected={value === item.value}
          className={`ao-tab ${value === item.value ? 'is-active' : ''}`} onClick={() => onChange(item.value)}>
          {item.label}{item.count != null && <span className="ao-tab__count">{item.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Metric({ value, label, tone, onClick }) {
  const cls = ['ao-metric', tone === 'alert' && Number(value) > 0 && 'ao-metric--alert', Number(value) === 0 && 'ao-metric--quiet'].filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} onClick={onClick}>
      <span className="ao-metric__value">{value}</span>
      <span className="ao-metric__label">{label}</span>
    </button>
  );
}

export function Empty({ icon = 'inbox', title, children }) {
  return (
    <div className="ao-empty">
      <Icon name={icon} />
      {title && <h3>{title}</h3>}
      {children && <div>{children}</div>}
    </div>
  );
}

export function Skeleton({ lines = 3 }) {
  return (
    <div className="ao-stack" aria-busy="true" aria-label={tr('جاري التحميل', 'Loading')}>
      {Array.from({ length: lines }, (_, i) => <div key={i} className="ao-skel" style={{ height: i === 0 ? '22px' : '14px', width: `${92 - i * 14}%` }} />)}
    </div>
  );
}

export function Steps({ steps }) {
  const current = steps.find(s => s.state === 'current');
  const index = steps.indexOf(current);
  return (
    <div>
      <div className="ao-steps" aria-label={tr('مراحل الطلب', 'Order progress')}>
        {steps.map((s, i) => (
          <div key={i} className={`ao-step is-${s.state}`} aria-current={s.state === 'current' ? 'step' : undefined}>
            <div className="ao-step__bar" />
            <div className="ao-step__label">{s.state === 'done' ? '✓ ' : ''}{s.label}</div>
          </div>
        ))}
      </div>
      {current && <div className="ao-steps-caption"><span className="ao-muted">{tr('الخطوة', 'Step')} {index + 1}/{steps.length} · </span><span className="ao-strong">{current.label}</span></div>}
    </div>
  );
}

// ---------- Overlays ----------
function useEscape(onClose) {
  useEffect(() => {
    const handler = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);
}

export function Modal({ title, children, onClose, actions }) {
  useEscape(onClose);
  const ref = useRef(null);
  useEffect(() => { ref.current?.querySelector('input, textarea, select, button')?.focus(); }, []);
  return (
    <div className="ao-overlay ao-modal-wrap" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ao-modal" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <h2>{title}</h2>
        {children}
        {actions && <div className="ao-modal__actions">{actions}</div>}
      </div>
    </div>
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
      <Button onClick={onClose} disabled={busy}>{tr('رجوع', 'Back')}</Button>
      <Button variant={tone === 'critical' ? 'critical' : 'primary'} busy={busy} disabled={reasonLabel && !reason.trim()} onClick={go}>{confirmLabel}</Button>
    </>}>
      {message && <p className="ao-muted" style={{ margin: 0 }}>{message}</p>}
      {reasonLabel && <div style={{ marginTop: '12px' }}><Field label={reasonLabel}><Textarea value={reason} onInput={e => setReason(e.currentTarget.value)} /></Field></div>}
    </Modal>
  );
}

// ---------- Shell ----------
export const NAV = [
  { path: '/', icon: 'home', ar: 'مهامي', en: 'My Work' },
  { path: '/orders', icon: 'orders', ar: 'الطلبات', en: 'Orders' },
  { path: '/delivery', icon: 'truck', ar: 'التوصيل', en: 'Delivery' },
  { path: '/employees', icon: 'team', ar: 'الفريق', en: 'Team' },
  { path: '/settings', icon: 'gear', ar: 'الإعدادات', en: 'Settings' },
];

function isEmbedded() {
  try { return window.top !== window; } catch { return true; }
}

function NavLinks({ onNavigate }) {
  const location = useLocation();
  const active = path => (path === '/' ? location.path === '/' : location.path.startsWith(path));
  return NAV.map(item => (
    <a key={item.path} href={item.path} className={active(item.path) ? 'is-active' : ''} aria-current={active(item.path) ? 'page' : undefined}
      onClick={e => { e.preventDefault(); location.route(item.path); onNavigate?.(); }}>
      <Icon name={item.icon} />
      <span>{tr(item.ar, item.en)}</span>
    </a>
  ));
}

export function LanguageToggle() {
  return (
    <Button variant="plain" icon="globe" onClick={() => setLang(lang.value === 'ar' ? 'en' : 'ar')} aria-label={tr('تغيير اللغة', 'Change language')}>
      {lang.value === 'ar' ? 'English' : 'العربية'}
    </Button>
  );
}

// Page frame: header (title, subtitle, actions), responsive navigation.
export function Page({ title, subtitle, back, actions, children }) {
  const [drawer, setDrawer] = useState(false);
  const embedded = isEmbedded();
  const location = useLocation();
  return (
    <div className={`ao-app ${embedded ? 'is-embedded' : 'has-side'}`} dir={lang.value === 'ar' ? 'rtl' : 'ltr'} lang={lang.value}>
      <aside className="ao-side" aria-label={tr('التنقل', 'Navigation')}>
        <div className="ao-brand"><span className="ao-brand__mark">ر</span>{tr('عمليات الريادة', 'Alreyada Ops')}</div>
        <nav className="ao-nav"><NavLinks /></nav>
      </aside>
      <main className="ao-main">
        <div className="ao-container">
          <header className="ao-topbar">
            <span className="ao-menu-btn ao-hide-sm"><Button icon="menu" variant="plain" onClick={() => setDrawer(true)} aria-label={tr('القائمة', 'Menu')} /></span>
            {back && <Button icon="back" variant="plain" onClick={() => location.route(back)} aria-label={tr('رجوع', 'Back')} />}
            <div className="ao-topbar__title">
              <h1>{title}</h1>
              {subtitle && <p>{subtitle}</p>}
            </div>
            <div className="ao-topbar__actions">
              {actions}
              <LanguageToggle />
            </div>
          </header>
          {children}
        </div>
      </main>
      <nav className="ao-bottom" aria-label={tr('التنقل', 'Navigation')}><NavLinks /></nav>
      {drawer && (
        <div className="ao-overlay" onClick={e => { if (e.target === e.currentTarget) setDrawer(false); }}>
          <div className="ao-drawer" role="dialog" aria-modal="true" aria-label={tr('القائمة', 'Menu')}>
            <div className="ao-row ao-row--between">
              <div className="ao-brand"><span className="ao-brand__mark">ر</span>{tr('عمليات الريادة', 'Alreyada Ops')}</div>
              <Button icon="close" variant="plain" onClick={() => setDrawer(false)} aria-label={tr('إغلاق', 'Close')} />
            </div>
            <nav className="ao-nav"><NavLinks onNavigate={() => setDrawer(false)} /></nav>
          </div>
        </div>
      )}
      <ToastHost />
    </div>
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
