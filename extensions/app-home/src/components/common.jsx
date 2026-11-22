import { lang, setLang, tr } from '../lib/i18n.js';

export function LanguageSwitch({ slot }) {
  return (
    <s-button
      slot={slot}
      variant="tertiary"
      onClick={() => setLang(lang.value === 'ar' ? 'en' : 'ar')}
    >
      {lang.value === 'ar' ? 'English' : 'العربية'}
    </s-button>
  );
}

export function Notice({ error, message, info }) {
  return (
    <>
      {error && <s-banner tone="critical">{error}</s-banner>}
      {message && <s-banner tone="success">{message}</s-banner>}
      {info && <s-banner tone="info">{info}</s-banner>}
    </>
  );
}

export function Loading({ text }) {
  return <s-banner tone="info">{text || tr('جاري التحميل...', 'Loading...')}</s-banner>;
}

export function Empty({ text }) {
  return <s-text color="subdued">{text}</s-text>;
}

// Simple responsive grid for reference/summary blocks.
export function Columns({ children, min = 280 }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))`, gap: '12px', alignItems: 'start' }}>
      {children}
    </div>
  );
}

export function Row({ children, justify = 'space-between' }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: justify }}>
      {children}
    </div>
  );
}

export const inputStyle = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '9px 12px',
  border: '1px solid #8c9196',
  borderRadius: '8px',
  background: '#fff',
  color: '#202223',
  fontSize: '14px',
  font: 'inherit',
};

export function Field({ label, children }) {
  return (
    <label style={{ display: 'block' }}>
      <span style={{ display: 'block', marginBottom: '4px', fontSize: '13px' }}>{label}</span>
      {children}
    </label>
  );
}
