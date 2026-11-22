// Alreyada Operations design system.
// Tokens + components. Logical properties (inline/block) keep RTL and LTR correct.
const CSS = `
:root {
  --c-bg: #f5f6f8;
  --c-surface: #ffffff;
  --c-surface-2: #f8f9fb;
  --c-line: #e3e6eb;
  --c-line-strong: #cfd4dc;
  --c-text: #17202c;
  --c-muted: #5d6877;
  --c-faint: #8a94a3;
  --c-primary: #1f4fd1;
  --c-primary-hover: #1a43b3;
  --c-primary-soft: #eaf0ff;
  --c-success: #157347; --c-success-soft: #e5f5ec;
  --c-warning: #8a5300; --c-warning-soft: #fff3dc;
  --c-critical: #c1272d; --c-critical-soft: #fde9ea;
  --c-info: #1f4fd1; --c-info-soft: #eaf0ff;
  --c-neutral-soft: #eef0f3;
  --r-sm: 8px; --r-md: 12px; --r-lg: 16px;
  --s-1: 4px; --s-2: 8px; --s-3: 12px; --s-4: 16px; --s-5: 20px; --s-6: 24px; --s-8: 32px;
  --f-sans: "Segoe UI", system-ui, -apple-system, "Noto Sans Arabic", "Noto Sans", Tahoma, Arial, sans-serif;
  --f-mono: ui-monospace, "SFMono-Regular", Consolas, monospace;
  --shadow-1: 0 1px 2px rgba(23, 32, 44, 0.06);
  --shadow-pop: 0 12px 32px rgba(23, 32, 44, 0.18);
  --tap: 44px;
}
html { -webkit-text-size-adjust: 100%; }
html, body { margin: 0; background: var(--c-bg); color: var(--c-text); font-family: var(--f-sans); font-size: 14px; line-height: 1.55; }
*, *::before, *::after { box-sizing: border-box; }
button, input, select, textarea { font: inherit; color: inherit; }
:focus-visible { outline: 2px solid var(--c-primary); outline-offset: 2px; border-radius: 6px; }
@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }

/* ---------- Shell ---------- */
.ao-app { display: flex; min-height: 100vh; }
.ao-side { display: none; }
.ao-main { flex: 1; min-width: 0; padding-block: var(--s-4) 96px; padding-inline: var(--s-4); }
.ao-container { max-width: 1240px; margin-inline: auto; }
.ao-topbar { display: flex; align-items: center; gap: var(--s-3); margin-block-end: var(--s-4); }
.ao-topbar__title { flex: 1; min-width: 0; }
.ao-topbar__title h1 { margin: 0; font-size: 20px; line-height: 1.3; font-weight: 700; overflow-wrap: anywhere; }
.ao-topbar__title p { margin: 2px 0 0; color: var(--c-muted); font-size: 13px; }
.ao-topbar__actions { display: flex; gap: var(--s-2); align-items: center; flex-wrap: wrap; justify-content: flex-end; }
.ao-menu-btn { display: inline-flex; }
.ao-bottom { position: fixed; inset-inline: 0; inset-block-end: 0; z-index: 30; display: grid; grid-template-columns: repeat(5, 1fr);
  background: var(--c-surface); border-block-start: 1px solid var(--c-line); padding-block-end: env(safe-area-inset-bottom, 0px); }
.ao-bottom a { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 56px;
  font-size: 11px; color: var(--c-muted); text-decoration: none; }
.ao-bottom a.is-active { color: var(--c-primary); font-weight: 600; }
.ao-bottom svg, .ao-nav svg { width: 20px; height: 20px; }
.ao-nav { display: flex; flex-direction: column; gap: 2px; }
.ao-nav a { display: flex; align-items: center; gap: var(--s-3); padding: 10px 12px; border-radius: var(--r-sm); color: var(--c-muted); text-decoration: none; font-weight: 500; }
.ao-nav a:hover { background: var(--c-neutral-soft); color: var(--c-text); }
.ao-nav a.is-active { background: var(--c-primary-soft); color: var(--c-primary); }
.ao-brand { display: flex; align-items: center; gap: var(--s-2); font-weight: 700; padding: var(--s-2) var(--s-3) var(--s-4); }
.ao-brand__mark { width: 28px; height: 28px; border-radius: 8px; background: var(--c-primary); color: #fff; display: grid; place-items: center; font-size: 14px; }
@media (min-width: 640px) {
  .ao-bottom { display: none; }
  .ao-main { padding-block: var(--s-6) var(--s-8); padding-inline: var(--s-6); }
}
@media (min-width: 1024px) {
  .ao-app.has-side .ao-side { display: flex; flex-direction: column; width: 232px; flex-shrink: 0; background: var(--c-surface);
    border-inline-end: 1px solid var(--c-line); padding: var(--s-4) var(--s-3); position: sticky; top: 0; height: 100vh; }
  .ao-menu-btn { display: none; }
  .ao-topbar__title h1 { font-size: 22px; }
}
@media (min-width: 640px) and (max-width: 1023px) { .ao-app.is-embedded .ao-menu-btn { display: inline-flex; } }

/* ---------- Drawer & modal ---------- */
.ao-overlay { position: fixed; inset: 0; background: rgba(15, 23, 35, 0.42); z-index: 50; display: flex; animation: ao-fade .15s ease-out; }
.ao-drawer { background: var(--c-surface); width: min(300px, 86vw); height: 100%; padding: var(--s-4) var(--s-3); box-shadow: var(--shadow-pop); overflow-y: auto; }
.ao-modal-wrap { align-items: flex-end; justify-content: center; }
.ao-modal { background: var(--c-surface); width: 100%; max-height: 92vh; overflow-y: auto; border-radius: var(--r-lg) var(--r-lg) 0 0; padding: var(--s-5); box-shadow: var(--shadow-pop); animation: ao-up .18s ease-out; }
.ao-modal h2 { margin: 0 0 var(--s-2); font-size: 18px; }
.ao-modal__actions { display: flex; gap: var(--s-2); justify-content: flex-end; margin-block-start: var(--s-5); flex-wrap: wrap; }
@media (min-width: 640px) {
  .ao-modal-wrap { align-items: center; padding: var(--s-4); }
  .ao-modal { width: min(480px, 100%); border-radius: var(--r-lg); }
}
@keyframes ao-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes ao-up { from { transform: translateY(12px); opacity: .6; } to { transform: none; opacity: 1; } }

/* ---------- Surfaces ---------- */
.ao-card { background: var(--c-surface); border: 1px solid var(--c-line); border-radius: var(--r-md); box-shadow: var(--shadow-1); min-width: 0; }
.ao-card__head { display: flex; align-items: center; justify-content: space-between; gap: var(--s-3); padding: var(--s-4) var(--s-4) 0; }
.ao-card__head h2, .ao-card__head h3 { margin: 0; font-size: 15px; font-weight: 650; }
.ao-card__body { padding: var(--s-4); }
.ao-card--action { border-color: var(--c-primary); box-shadow: 0 0 0 3px var(--c-primary-soft); }
.ao-eyebrow { font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--c-primary); }
.ao-section { margin-block-end: var(--s-5); }
.ao-section > h2 { font-size: 15px; margin: 0 0 var(--s-3); font-weight: 650; display: flex; align-items: center; gap: var(--s-2); }
.ao-grid-2 { display: grid; gap: var(--s-4); grid-template-columns: minmax(0, 1fr); align-items: start; }
@media (min-width: 1024px) { .ao-grid-2 { grid-template-columns: minmax(0, 1.7fr) minmax(300px, 1fr); } }
.ao-stack { display: flex; flex-direction: column; gap: var(--s-3); min-width: 0; }
.ao-row { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; min-width: 0; }
.ao-row--between { justify-content: space-between; }
.ao-row--end { justify-content: flex-end; }
.ao-muted { color: var(--c-muted); }
.ao-small { font-size: 12.5px; }
.ao-strong { font-weight: 650; }
.ao-mono { font-family: var(--f-mono); }
.ao-divider { height: 1px; background: var(--c-line); margin-block: var(--s-3); border: 0; }
.ao-kv { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6px var(--s-4); font-size: 13.5px; }
.ao-kv dt { color: var(--c-muted); } .ao-kv dd { margin: 0; overflow-wrap: anywhere; }

/* ---------- Buttons ---------- */
.ao-btn { display: inline-flex; align-items: center; justify-content: center; gap: var(--s-2); min-height: 38px; padding: 0 var(--s-4);
  border-radius: var(--r-sm); border: 1px solid var(--c-line-strong); background: var(--c-surface); color: var(--c-text);
  font-weight: 600; cursor: pointer; white-space: nowrap; transition: background .12s, border-color .12s; text-decoration: none; }
.ao-btn:hover { background: var(--c-surface-2); }
.ao-btn:disabled { opacity: .5; cursor: not-allowed; }
.ao-btn--primary { background: var(--c-primary); border-color: var(--c-primary); color: #fff; }
.ao-btn--primary:hover { background: var(--c-primary-hover); }
.ao-btn--critical { background: var(--c-critical); border-color: var(--c-critical); color: #fff; }
.ao-btn--plain { border-color: transparent; background: transparent; color: var(--c-primary); padding-inline: var(--s-2); }
.ao-btn--plain:hover { background: var(--c-primary-soft); }
.ao-btn--danger-plain { border-color: transparent; background: transparent; color: var(--c-critical); padding-inline: var(--s-2); }
.ao-btn--lg { min-height: 48px; font-size: 15px; padding-inline: var(--s-5); }
.ao-btn--block { width: 100%; }
.ao-btn--icon { padding: 0; width: 38px; }
@media (max-width: 639px) { .ao-btn { min-height: var(--tap); } .ao-btn--icon { width: var(--tap); } }
.ao-spinner { width: 16px; height: 16px; border-radius: 50%; border: 2px solid currentColor; border-inline-end-color: transparent; animation: ao-spin .7s linear infinite; }
@keyframes ao-spin { to { transform: rotate(360deg); } }

/* ---------- Badges & status ---------- */
.ao-badge { display: inline-flex; align-items: center; gap: 6px; padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; line-height: 1.6;
  background: var(--c-neutral-soft); color: var(--c-muted); white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.ao-badge::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; flex-shrink: 0; }
.ao-badge--plain::before { display: none; }
.ao-badge--success { background: var(--c-success-soft); color: var(--c-success); }
.ao-badge--warning { background: var(--c-warning-soft); color: var(--c-warning); }
.ao-badge--critical { background: var(--c-critical-soft); color: var(--c-critical); }
.ao-badge--info { background: var(--c-info-soft); color: var(--c-info); }

/* ---------- Alerts & toast ---------- */
.ao-alert { display: flex; gap: var(--s-3); padding: var(--s-3) var(--s-4); border-radius: var(--r-sm); background: var(--c-neutral-soft); font-size: 13.5px; align-items: flex-start; }
.ao-alert--critical { background: var(--c-critical-soft); color: #7d1418; }
.ao-alert--warning { background: var(--c-warning-soft); color: #6b4100; }
.ao-alert--success { background: var(--c-success-soft); color: #0f5134; }
.ao-alert--info { background: var(--c-info-soft); color: #173c9e; }
.ao-alert__body { flex: 1; min-width: 0; }
.ao-toast { position: fixed; inset-inline: var(--s-4); inset-block-end: 76px; z-index: 60; display: flex; justify-content: center; pointer-events: none; }
.ao-toast > div { pointer-events: auto; background: #17202c; color: #fff; padding: 10px 16px; border-radius: 10px; box-shadow: var(--shadow-pop); font-weight: 500; max-width: 520px; animation: ao-up .18s ease-out; }
@media (min-width: 640px) { .ao-toast { inset-block-end: 24px; } }

/* ---------- Forms ---------- */
.ao-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.ao-field > span { font-size: 13px; font-weight: 600; }
.ao-field > small { color: var(--c-muted); font-size: 12px; }
.ao-input, .ao-select, .ao-textarea { width: 100%; min-height: 40px; padding: 8px 12px; border: 1px solid var(--c-line-strong); border-radius: var(--r-sm); background: var(--c-surface); }
.ao-input:focus, .ao-select:focus, .ao-textarea:focus { outline: none; border-color: var(--c-primary); box-shadow: 0 0 0 3px var(--c-primary-soft); }
.ao-textarea { min-height: 84px; resize: vertical; }
.ao-input--scan { font-family: var(--f-mono); font-size: 20px; min-height: 56px; letter-spacing: .04em; text-align: center; }
@media (max-width: 639px) { .ao-input, .ao-select { min-height: var(--tap); font-size: 16px; } }
.ao-choice-grid { display: grid; gap: var(--s-2); grid-template-columns: repeat(auto-fill, minmax(min(100%, 150px), 1fr)); }
.ao-choice { display: flex; flex-direction: column; gap: 2px; text-align: start; padding: 12px; border-radius: var(--r-sm); border: 1px solid var(--c-line-strong);
  background: var(--c-surface); cursor: pointer; min-height: 56px; }
.ao-choice:hover { border-color: var(--c-primary); }
.ao-choice.is-selected { border-color: var(--c-primary); background: var(--c-primary-soft); box-shadow: inset 0 0 0 1px var(--c-primary); }
.ao-choice:disabled { opacity: .55; cursor: not-allowed; }
.ao-choice small { color: var(--c-muted); font-size: 12px; }
.ao-switch { display: inline-flex; align-items: center; gap: var(--s-2); cursor: pointer; }
.ao-switch input { width: 40px; height: 22px; appearance: none; background: var(--c-line-strong); border-radius: 999px; position: relative; cursor: pointer; transition: background .15s; }
.ao-switch input::after { content: ""; position: absolute; top: 3px; inset-inline-start: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: inset-inline-start .15s; }
.ao-switch input:checked { background: var(--c-primary); }
.ao-switch input:checked::after { inset-inline-start: 21px; }

/* ---------- Tabs / chips ---------- */
.ao-tabs { display: flex; gap: 4px; overflow-x: auto; scrollbar-width: none; padding-block-end: 2px; margin-block-end: var(--s-3); }
.ao-tabs::-webkit-scrollbar { display: none; }
.ao-tab { flex-shrink: 0; border: 1px solid transparent; background: transparent; padding: 7px 12px; border-radius: 999px; color: var(--c-muted); font-weight: 600; cursor: pointer; min-height: 36px; }
.ao-tab:hover { background: var(--c-neutral-soft); }
.ao-tab.is-active { background: var(--c-text); color: #fff; }
.ao-tab__count { margin-inline-start: 6px; font-size: 11px; opacity: .75; }

/* ---------- Metrics ---------- */
.ao-metrics { display: grid; gap: var(--s-3); grid-template-columns: repeat(2, minmax(0, 1fr)); margin-block-end: var(--s-5); }
@media (min-width: 720px) { .ao-metrics { grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); } }
.ao-metric { text-align: start; padding: var(--s-4); border-radius: var(--r-md); border: 1px solid var(--c-line); background: var(--c-surface); cursor: pointer; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.ao-metric:hover { border-color: var(--c-primary); }
.ao-metric__value { font-size: 26px; font-weight: 750; line-height: 1.1; font-variant-numeric: tabular-nums; }
.ao-metric__label { color: var(--c-muted); font-size: 12.5px; font-weight: 600; }
.ao-metric--alert .ao-metric__value { color: var(--c-critical); }
.ao-metric--quiet .ao-metric__value { color: var(--c-faint); }

/* ---------- Lists & responsive tables ---------- */
.ao-list { display: flex; flex-direction: column; }
.ao-item { display: flex; align-items: center; gap: var(--s-3); padding: 12px var(--s-4); border-block-start: 1px solid var(--c-line); background: transparent; border-inline: 0; border-block-end: 0; width: 100%; text-align: start; cursor: pointer; min-height: 60px; }
.ao-item:first-child { border-block-start: 0; }
.ao-item:hover { background: var(--c-surface-2); }
.ao-item__main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.ao-item__title { display: flex; gap: var(--s-2); align-items: center; flex-wrap: wrap; font-weight: 650; }
.ao-item__meta { color: var(--c-muted); font-size: 12.5px; overflow-wrap: anywhere; }
.ao-chev { color: var(--c-faint); flex-shrink: 0; }
[dir="rtl"] .ao-chev, [dir="rtl"] .ao-flip { transform: scaleX(-1); }
.ao-table { width: 100%; border-collapse: collapse; }
.ao-table th { text-align: start; font-size: 12px; font-weight: 650; color: var(--c-muted); padding: 10px var(--s-4); border-block-end: 1px solid var(--c-line); background: var(--c-surface-2); white-space: nowrap; }
.ao-table td { padding: 12px var(--s-4); border-block-end: 1px solid var(--c-line); vertical-align: middle; }
.ao-table tr:last-child td { border-block-end: 0; }
.ao-table tbody tr { cursor: pointer; }
.ao-table tbody tr:hover td { background: var(--c-surface-2); }
@media (max-width: 767px) {
  .ao-table--cards thead { display: none; }
  .ao-table--cards, .ao-table--cards tbody, .ao-table--cards tr, .ao-table--cards td { display: block; width: 100%; }
  .ao-table--cards tr { padding: 12px var(--s-4); border-block-end: 1px solid var(--c-line); }
  .ao-table--cards td { border: 0; padding: 3px 0; display: flex; justify-content: space-between; gap: var(--s-3); }
  .ao-table--cards td[data-label]::before { content: attr(data-label); color: var(--c-muted); font-size: 12.5px; flex-shrink: 0; }
  .ao-table--cards td.ao-td-primary { display: flex; justify-content: space-between; padding-block-end: 6px; }
  .ao-table--cards td.ao-td-primary::before { display: none; }
  .ao-table--cards td.ao-td-hide-sm { display: none; }
  .ao-table--cards td.ao-td-sm-only { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-start; align-items: center; }
}
@media (min-width: 768px) { .ao-td-sm-only { display: none; } }

/* ---------- Stepper ---------- */
.ao-steps { display: flex; gap: 4px; }
.ao-step { flex: 1; min-width: 0; }
.ao-step__bar { height: 4px; border-radius: 4px; background: var(--c-line); }
.ao-step.is-done .ao-step__bar { background: var(--c-success); }
.ao-step.is-current .ao-step__bar { background: var(--c-primary); }
.ao-step__label { font-size: 12px; color: var(--c-faint); margin-block-start: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ao-step.is-done .ao-step__label { color: var(--c-muted); }
.ao-step.is-current .ao-step__label { color: var(--c-text); font-weight: 650; }
.ao-steps-caption { display: none; margin-block-start: 8px; font-size: 13px; }
@media (max-width: 639px) { .ao-step__label { display: none; } .ao-steps-caption { display: block; } }

/* ---------- Calendar ---------- */
.ao-cal__head { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); margin-block-end: var(--s-3); }
.ao-cal__grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
.ao-cal__dow { text-align: center; font-size: 11px; color: var(--c-faint); font-weight: 650; }
.ao-day { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 58px; padding: 6px 2px;
  border-radius: var(--r-sm); border: 1px solid var(--c-line); background: var(--c-surface); cursor: pointer; min-width: 0; }
.ao-day__num { font-size: 16px; font-weight: 700; font-variant-numeric: tabular-nums; }
.ao-day__note { font-size: 10.5px; color: var(--c-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.ao-day.is-open { border-color: #a7d8bd; background: #f3fbf6; }
.ao-day.is-open .ao-day__note { color: var(--c-success); font-weight: 600; }
.ao-day.is-full { background: var(--c-critical-soft); border-color: #f2c5c7; }
.ao-day.is-full .ao-day__note { color: var(--c-critical); }
.ao-day.is-closed { background: var(--c-surface-2); color: var(--c-faint); cursor: default; }
.ao-day.is-selected { border-color: var(--c-primary); box-shadow: inset 0 0 0 2px var(--c-primary); background: var(--c-primary-soft); }
.ao-day.is-today .ao-day__num::after { content: ""; display: block; height: 2px; background: currentColor; border-radius: 2px; margin-top: 1px; }
.ao-legend { display: flex; gap: var(--s-3); flex-wrap: wrap; font-size: 12px; color: var(--c-muted); margin-block-start: var(--s-2); }
.ao-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-inline-end: 5px; vertical-align: -1px; }
.ao-slots { display: grid; gap: var(--s-2); grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr)); }
.ao-slot { text-align: start; padding: 12px; border-radius: var(--r-sm); border: 1px solid var(--c-line-strong); background: var(--c-surface); cursor: pointer; display: flex; flex-direction: column; gap: 6px; min-height: 76px; }
.ao-slot:hover:not(:disabled) { border-color: var(--c-primary); }
.ao-slot.is-selected { border-color: var(--c-primary); background: var(--c-primary-soft); box-shadow: inset 0 0 0 1px var(--c-primary); }
.ao-slot:disabled { cursor: not-allowed; background: var(--c-surface-2); color: var(--c-faint); }
.ao-slot__time { font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; }
.ao-meter { display: block; height: 6px; border-radius: 6px; background: var(--c-line); overflow: hidden; }
.ao-meter > i { display: block; height: 100%; background: var(--c-success); border-radius: 6px; }
.ao-meter > i.is-warn { background: #d99a00; } .ao-meter > i.is-full { background: var(--c-critical); }
.ao-summary { position: sticky; inset-block-end: 64px; z-index: 5; display: flex; gap: var(--s-3); align-items: center; justify-content: space-between; flex-wrap: wrap;
  padding: 12px var(--s-4); border-radius: var(--r-md); background: var(--c-text); color: #fff; box-shadow: var(--shadow-pop); }
@media (min-width: 640px) { .ao-summary { inset-block-end: 12px; } }

/* ---------- Timeline ---------- */
.ao-timeline { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.ao-timeline li { position: relative; padding-inline-start: 20px; padding-block-end: 14px; }
.ao-timeline li::before { content: ""; position: absolute; inset-inline-start: 4px; top: 7px; width: 9px; height: 9px; border-radius: 50%; background: var(--c-surface); border: 2px solid var(--c-line-strong); }
.ao-timeline li::after { content: ""; position: absolute; inset-inline-start: 8px; top: 18px; bottom: 0; width: 1px; background: var(--c-line); }
.ao-timeline li:last-child::after { display: none; }
.ao-timeline li.is-success::before { border-color: var(--c-success); }
.ao-timeline li.is-warning::before { border-color: #d99a00; }

/* ---------- Empty / loading ---------- */
.ao-empty { text-align: center; padding: var(--s-8) var(--s-4); color: var(--c-muted); }
.ao-empty svg { width: 36px; height: 36px; color: var(--c-faint); margin-bottom: 8px; }
.ao-empty h3 { margin: 0 0 4px; color: var(--c-text); font-size: 15px; }
.ao-skel { background: linear-gradient(90deg, var(--c-neutral-soft), #f7f8fa, var(--c-neutral-soft)); background-size: 200% 100%; animation: ao-shim 1.2s linear infinite; border-radius: 8px; }
@keyframes ao-shim { to { background-position: -200% 0; } }
details.ao-details > summary { cursor: pointer; list-style: none; display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); font-weight: 650; padding: var(--s-4); }
details.ao-details > summary::-webkit-details-marker { display: none; }
details.ao-details > summary::after { content: "+"; color: var(--c-faint); font-size: 18px; }
details.ao-details[open] > summary::after { content: "–"; }
details.ao-details > div { padding: 0 var(--s-4) var(--s-4); }
.ao-tag { display: inline-flex; padding: 1px 8px; border-radius: 6px; font-family: var(--f-mono); font-size: 12px; border: 1px solid var(--c-line); background: var(--c-surface-2); }
.ao-tag--managed { border-color: #b9c9f5; background: var(--c-primary-soft); color: var(--c-primary); }
.ao-hide-sm { } @media (max-width: 639px) { .ao-hide-sm { display: none !important; } }
.ao-show-sm { display: none !important; } @media (max-width: 639px) { .ao-show-sm { display: initial !important; } }
`;

export function injectStyles() {
  if (typeof document === 'undefined' || document.getElementById('ao-styles')) return;
  const style = document.createElement('style');
  style.id = 'ao-styles';
  style.textContent = CSS;
  document.head.appendChild(style);
}
