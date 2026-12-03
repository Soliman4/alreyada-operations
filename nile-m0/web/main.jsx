// Nile App M0: embedded App Home in an iframe, original Nile design (prototype v0.5.0 CSS).
// Synthetic data only. The one backend call is GET /api/m0/session (session-token check).
// No cross-frame message listeners: App Bridge owns all communication with Shopify Admin.
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { STAGES, METHODS, SOURCES, ORDERS, LOG, SETTINGS } from './data.js';

// ---------- language ----------
const qs = new URLSearchParams(location.search);
const initialLang = () => {
  const q = qs.get('lang'); if (q === 'ar' || q === 'en') return q;
  try { const s = localStorage.getItem('nile.lang'); if (s === 'ar' || s === 'en') return s; } catch (e) { /* storage blocked */ }
  return String(qs.get('locale') || 'ar').toLowerCase().startsWith('en') ? 'en' : 'ar';
};
let L = initialLang();
const T = (ar, en) => (L === 'ar' ? ar : en);
const P = x => (Array.isArray(x) ? T(x[0], x[1]) : x);
const egp = n => (L === 'ar' ? `${Math.round(n).toLocaleString('en-US')} ج.م` : `EGP ${Math.round(n).toLocaleString('en-US')}`);
const applyLang = () => { document.documentElement.lang = L; document.documentElement.dir = L === 'ar' ? 'rtl' : 'ltr'; };

// ---------- routing (pushState; Shopify Admin mirrors the iframe path in its own URL) ----------
// Only these query parameters survive internal navigation. id_token, hmac, session and
// timestamp are dropped from the address after the first load.
const KEEP = ['shop', 'host', 'embedded', 'locale', 'lang'];
const keptQuery = () => {
  const cur = new URLSearchParams(location.search), out = new URLSearchParams();
  for (const k of KEEP) if (cur.get(k)) out.set(k, cur.get(k));
  out.set('lang', L);
  return `?${out}`;
};
const parse = p => {
  if (p === '/' || p === '/board') return { page: 'board' };
  if (p === '/mywork') return { page: 'mywork' };
  if (p === '/orders') return { page: 'orders' };
  const m = p.match(/^\/orders\/([A-Za-z0-9-]+)$/); if (m) return { page: 'order', id: m[1] };
  if (p === '/settings') return { page: 'settings' };
  if (p === '/m0') return { page: 'm0' };
  return { page: 'board' };
};
let setRouteGlobal = () => {};
const go = path => { history.pushState(null, '', path + keptQuery()); setRouteGlobal(parse(path)); window.scrollTo(0, 0); };

// ---------- session (App Bridge token → server verification) ----------
async function checkSession() {
  if (!window.shopify || typeof window.shopify.idToken !== 'function') return { ok: false, reason: 'app_bridge_missing' };
  try {
    const token = await window.shopify.idToken();
    const r = await fetch('/api/m0/session', { headers: { Authorization: `Bearer ${token}` } });
    return { ...(await r.json()), httpStatus: r.status };
  } catch (e) { return { ok: false, reason: 'network' }; }
}

// ---------- helpers ----------
const sla = o => {
  if (!o.due) return <span class="chip mute">{T('مفيش مهلة', 'No SLA')}</span>;
  const min = Math.round((o.due - Date.now()) / 60000);
  if (min < 0) return <span class="chip late">{T(`متأخر ${-min} د`, `Late ${-min} min`)}</span>;
  if (min < 120) return <span class="chip warn">{T(`باقي ${min} د`, `${min} min left`)}</span>;
  return <span class="chip ok">{T(`باقي ${Math.round(min / 60)} س`, `${Math.round(min / 60)} h left`)}</span>;
};
const stageName = st => P(STAGES.find(s => s[0] === st)[1]);
const isLate = o => o.due && o.due < Date.now() && o.st !== 'closed';
const Link = ({ to, children, ...rest }) => (
  <a href={to} {...rest} onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go(to); }}>{children}</a>
);

// ---------- pages ----------
function Board() {
  const [q, setQ] = useState(''); const [mf, setMf] = useState('all'); const [ret, setRet] = useState(false);
  const show = ORDERS.filter(o => (mf === 'all' || o.m === mf) && (!ret || o.ret) && (!q || `${o.id} ${P(o.c)} ${o.phone}`.toLowerCase().includes(q.toLowerCase())));
  const open = ORDERS.filter(o => o.st !== 'closed');
  return <>
    <div class="kpis">
      <div class="kpi"><b>{open.length}</b><span>{T('طلبات مفتوحة', 'Open orders')}</span></div>
      <div class="kpi late"><b>{ORDERS.filter(isLate).length}</b><span>{T('متأخر ويحتاج تدخل', 'Late, needs action')}</span></div>
      <div class="kpi"><b>{ORDERS.filter(o => o.st === 'confirm').length}</b><span>{T('مستني تأكيد', 'Awaiting confirmation')}</span></div>
      <div class="kpi"><b>{ORDERS.filter(o => o.ret).length}</b><span>{T('مع الاحتفاظ بالعملاء', 'With Retention')}</span></div>
    </div>
    <div class="card"><div class="row">
      <input value={q} onInput={e => setQ(e.currentTarget.value)} placeholder={T('دور برقم الطلب أو الاسم أو الموبايل', 'Search order number, name or mobile')} style="flex:1;min-width:200px" aria-label={T('بحث', 'Search')} />
      {[['all', 'الكل', 'All'], ...Object.entries(METHODS).map(([k, v]) => [k, v[0], v[1]])].map(f =>
        <button type="button" class={`fchip ${mf === f[0] ? 'on' : ''}`} onClick={() => setMf(f[0])}>{T(f[1], f[2])}</button>)}
      <button type="button" class={`fchip ${ret ? 'on' : ''}`} onClick={() => setRet(!ret)}>{T('الاحتفاظ بالعملاء بس', 'Retention only')}</button>
    </div></div>
    <div class="board">{STAGES.map(([k, n]) => {
      const l = show.filter(o => o.st === k);
      return <div class="col"><div class="colh"><span>{P(n)}</span><span class="chip mute">{l.length}</span></div>
        {l.length ? l.map(o => <div class={`oc ${isLate(o) ? 'late' : ''}`} role="link" tabIndex={0} onClick={() => go(`/orders/${o.id}`)} onKeyDown={e => e.key === 'Enter' && go(`/orders/${o.id}`)}>
          <div class="row sp"><b><bdi dir="ltr">#{o.id}</bdi></b>{sla(o)}</div>
          <div>{P(o.c)}</div>
          <div class="row small"><span class={`chip ${o.m === 'express' ? '' : 'mute'}`}>{P(METHODS[o.m])}</span>{o.ret && <span class="chip warn">{T('احتفاظ', 'Retention')}</span>}</div>
          <div class="small muted">{P(o.owner)}</div>
        </div>) : <div class="small muted">{T('مفيش', 'None')}</div>}
      </div>;
    })}</div>
  </>;
}

const OrderTable = ({ list }) => <table class="stack">
  <thead><tr><th>{T('الطلب', 'Order')}</th><th>{T('العميل', 'Customer')}</th><th>{T('الطريقة', 'Method')}</th><th>{T('المرحلة', 'Stage')}</th><th>{T('المهلة', 'SLA')}</th><th>{T('الإجمالي', 'Total')}</th></tr></thead>
  <tbody>{list.map(o => <tr>
    <td data-l={T('الطلب', 'Order')}><Link to={`/orders/${o.id}`}><bdi dir="ltr">#{o.id}</bdi></Link></td>
    <td data-l={T('العميل', 'Customer')}>{P(o.c)}</td>
    <td data-l={T('الطريقة', 'Method')}>{P(METHODS[o.m])}</td>
    <td data-l={T('المرحلة', 'Stage')}>{stageName(o.st)}</td>
    <td data-l={T('المهلة', 'SLA')}>{sla(o)}</td>
    <td data-l={T('الإجمالي', 'Total')} class="num">{egp(o.total)}</td>
  </tr>)}</tbody>
</table>;

function MyWork() {
  const mine = ORDERS.filter(o => o.owner[1].startsWith('Sara') || o.owner[1].startsWith('Omar'));
  return <>
    <div class="kpis">
      <div class="kpi late"><b>{mine.filter(isLate).length}</b><span>{T('متأخر ويحتاج تدخل', 'Late, needs action')}</span></div>
      <div class="kpi"><b>{mine.filter(o => o.due && o.due > Date.now() && o.due - Date.now() < 72e5).length}</b><span>{T('مهلته قربت', 'Due soon')}</span></div>
      <div class="kpi"><b>{mine.length}</b><span>{T('طلبات في طابورك', 'Orders in your queue')}</span></div>
      <div class="kpi"><b>0</b><span>{T('تذاكر عندك', 'Your tickets')}</span></div>
    </div>
    <div class="card"><h2>{T('طلباتي', 'My orders')}</h2><OrderTable list={mine} /></div>
  </>;
}

function Orders() {
  const [f, setF] = useState('open');
  const list = ORDERS.filter(o => f === 'all' || (f === 'open' ? o.st !== 'closed' : f === 'late' ? isLate(o) : o.st === 'closed'));
  return <div class="card">
    <div class="row" style="margin-bottom:10px">{[['open', 'مفتوحة', 'Open'], ['late', 'متأخرة', 'Late'], ['closed', 'اتقفلت', 'Closed'], ['all', 'الكل', 'All']].map(x =>
      <button type="button" class={`fchip ${f === x[0] ? 'on' : ''}`} onClick={() => setF(x[0])}>{T(x[1], x[2])}</button>)}</div>
    <OrderTable list={list} />
  </div>;
}

function Order({ id }) {
  const o = ORDERS.find(x => x.id === id);
  if (!o) return <div class="card"><h2>{T('الطلب مش موجود', 'Order not found')}</h2><Link to="/orders" class="btn">{T('كل الطلبات', 'All orders')}</Link></div>;
  const ci = STAGES.findIndex(s => s[0] === o.st);
  const src = k => (k === 'warehouse' ? 'odoo' : k === 'transit' ? 'carrier' : 'app');
  return <>
    <div class="card">
      <div class="row sp"><h2 style="margin:0"><bdi dir="ltr">#{o.id}</bdi> · {P(o.c)}</h2><div class="row">{sla(o)}<span class="chip">{P(METHODS[o.m])}</span>{o.ret && <span class="chip warn">{T('الاحتفاظ بالعملاء', 'Retention')}</span>}</div></div>
      <div class="small muted" style="margin-top:4px">{P(o.area)} · <bdi dir="ltr">{o.phone}</bdi> · {T('المصدر: شوبيفاي', 'Source: Shopify')}</div>
      <div class="journey" style="margin-top:14px">{STAGES.map(([k, n], i) =>
        <div class={`st ${i < ci || o.st === 'closed' ? 'done' : i === ci ? 'cur' : ''} ${src(k) !== 'app' ? 'sys' : ''}`}><i>{i < ci || o.st === 'closed' ? '✓' : i + 1}</i>{P(n)}<small>{P(SOURCES[src(k)])}</small></div>)}</div>
    </div>
    <div class="grid2">
      <div style="display:grid;gap:16px">
        <div class="card next"><h3>{T('الخطوة الجاية', 'Next step')}</h3>
          <p style="margin:0 0 10px">{o.st === 'confirm' ? T('كلّم العميل وأكّد البيانات التسعة.', 'Call the customer and confirm the 9 details.') : T('تابع مع المسؤول عن المرحلة دي.', 'Follow up with the owner of this stage.')}</p>
          <div class="row"><button type="button" class="btn p" onClick={() => window.shopify?.toast?.show(T('عرض فقط في M0', 'Display only in M0'))}>{T('أكّد الطلب', 'Confirm order')}</button><button type="button" class="btn">{T('سجّل محاولة اتصال', 'Log a call')}</button></div>
        </div>
        <div class="card"><h3>{T('المنتجات والخدمات', 'Products and services')}</h3><div class="lines">
          {o.items.map(([n, p]) => <div class="ln"><span>{P(n)}</span><b class="num">{egp(p)}</b></div>)}
          <div class="ln"><b>{T('الإجمالي', 'Total')}</b><b class="num">{egp(o.total)}</b></div>
        </div></div>
      </div>
      <div style="display:grid;gap:16px">
        <div class="card"><h3>{T('المسؤولية', 'Ownership')}</h3><div class="ln"><span>{T('بيتابع دلوقتي', 'Following now')}</span><b>{P(o.owner)}</b></div></div>
        <div class="card"><h3>{T('السجل', 'Activity')}</h3><div class="log">{LOG.map(([t, s, ago]) => <div><div>{P(t)}</div><div class="small muted">{P(SOURCES[s])} · {T(`من ${ago} د`, `${ago} min ago`)}</div></div>)}</div></div>
      </div>
    </div>
  </>;
}

function Settings() {
  return <>
    <div class="card"><b>{T('الإعدادات دي للعرض بس في M0. مفيش حاجة بتتحفظ.', 'Settings are display-only in M0. Nothing is saved.')}</b></div>
    <div class="set">{SETTINGS.map(([title, rows]) => <div class="card"><h3>{P(title)}</h3>{rows.map(([k, v]) => <div class="kv"><span>{P(k)}</span><b><bdi>{P(v)}</bdi></b></div>)}</div>)}</div>
    <div class="card"><h3>{T('سجل التغييرات', 'Change log')}</h3><div class="small muted">{T('مفيش تغييرات لسه', 'No changes yet')}</div></div>
  </>;
}

function Diagnostics({ session, recheck }) {
  const mode = document.querySelector('meta[name="nile-m0-mode"]')?.content;
  const csp = document.querySelector('meta[name="nile-m0-csp"]')?.content || '';
  const framed = (() => { try { return window.top !== window.self; } catch (e) { return true; } })();
  const rows = [
    [T('وضع التشغيل', 'Mode'), mode === 'shopify' ? 'Shopify (real App Bridge)' : 'LOCAL SIMULATION (not Shopify)'],
    ['App Bridge', window.shopify ? (window.shopify.__simulated ? 'simulated' : 'loaded from cdn.shopify.com') : 'missing'],
    [T('داخل iframe', 'Inside an iframe'), framed ? T('أيوه', 'yes') : T('لا', 'no')],
    [T('الجلسة', 'Session'), session ? (session.ok ? T('موثّقة', 'verified') : `${T('مرفوضة', 'rejected')}: ${session.reason}`) : '…'],
    [T('المتجر (من التوكن)', 'Shop (from token)'), session?.shop || '—'],
    [T('المستخدم (sub)', 'User (sub)'), session?.user || '—'],
    [T('اتحقق منها', 'Verified by'), (session?.verifiedBy || []).join(' + ') || '—'],
    ['Worker /api/me', session?.worker?.checked ? `HTTP ${session.worker.status} · employee ${session.worker.employeeStatus || '—'}` : T('ماتعملش', 'not run')],
    [T('المسار', 'Path'), location.pathname],
    [T('عرض الشاشة', 'Viewport'), `${window.innerWidth} px`],
    [T('تطبيق شوبيفاي للموبايل', 'Shopify mobile app'), /Shopify ?Mobile|ShopifyMobile/i.test(navigator.userAgent) ? T('أيوه', 'yes') : T('لا', 'no')],
  ];
  return <>
    <div class="card"><div class="row sp"><h2 style="margin:0">M0 · {T('فحص التشغيل', 'Runtime checks')}</h2><button type="button" class="btn" onClick={recheck}>{T('افحص تاني', 'Check again')}</button></div>
      {rows.map(([k, v]) => <div class="kv"><span>{k}</span><b class="mono"><bdi>{v}</bdi></b></div>)}</div>
    <div class="card"><h3>Content-Security-Policy</h3><div class="small mono" dir="ltr" style="word-break:break-all">{csp}</div>
      <div class="small muted" style="margin-top:6px">{T('ده نفس الهيدر اللي السيرفر بعته مع الصفحة دي. اتأكد منه كمان من DevTools ← Network.', 'The same header the server sent with this page. Confirm it in DevTools → Network as well.')}</div></div>
  </>;
}

// ---------- shell ----------
const NAV = [
  ['/board', 'board', 'لوحة المدير', 'Manager board', 'كل الطلبات، في صورة واحدة.', 'All orders, one picture.'],
  ['/mywork', 'mywork', 'مهامي', 'My work', 'صباح الخير، خلّينا ننجز.', "Good morning, let's get it done."],
  ['/orders', 'orders', 'الطلبات', 'Orders', 'كل طلب ليه مسؤول.', 'Every order has an owner.'],
  ['/settings', 'settings', 'الإعدادات', 'Settings', 'الإعدادات، تحت سيطرتك.', 'Settings, under your control.'],
  ['/m0', 'm0', 'فحص M0', 'M0 checks', 'هل الـ iframe شغال صح؟', 'Is the iframe working correctly?'],
];

function App() {
  const [route, setRoute] = useState(parse(location.pathname));
  const [lang, setLang] = useState(L);
  const [session, setSession] = useState(null);
  setRouteGlobal = setRoute;
  L = lang;
  applyLang();

  const recheck = () => { setSession(null); checkSession().then(setSession); };
  useEffect(() => {
    history.replaceState(null, '', location.pathname + keptQuery()); // drop id_token & co. from the address
    recheck();
    const onPop = () => setRoute(parse(location.pathname));
    // App Bridge raises this DOM event when an item in the Admin's app menu is chosen.
    const onShopifyNav = e => { const href = e.target?.getAttribute?.('href'); if (href && href.startsWith('/')) { e.preventDefault?.(); go(href); } };
    window.addEventListener('popstate', onPop);
    document.addEventListener('shopify:navigate', onShopifyNav);
    return () => { window.removeEventListener('popstate', onPop); document.removeEventListener('shopify:navigate', onShopifyNav); };
  }, []);

  const switchLang = () => {
    const next = lang === 'ar' ? 'en' : 'ar';
    try { localStorage.setItem('nile.lang', next); } catch (e) { /* storage blocked */ }
    L = next; setLang(next);
    history.replaceState(null, '', location.pathname + keptQuery()); // same page, new language
  };
  const navKey = route.page === 'order' ? 'orders' : route.page;
  const cur = NAV.find(n => n[1] === navKey) || NAV[0];
  const title = route.page === 'order' ? T('صفحة الطلب', 'Order page') : T(cur[2], cur[3]);
  const sub = route.page === 'order' ? T('كل طلب ليه مسؤول، وكل مشكلة ليها خطوة جاية.', 'Every order has an owner; every problem has a next step.') : T(cur[4], cur[5]);

  return <>
    <ui-nav-menu>
      <a href="/" rel="home">Nile App</a>
      {NAV.map(n => <a href={n[0]}>{T(n[2], n[3])}</a>)}
    </ui-nav-menu>
    <div class="app">
      <aside class="nav" aria-label={T('القائمة', 'Menu')}>
        <div class="brand"><img src="/brand/nile-app-wordmark.png" alt="Nile App" style="height:34px;width:auto" /></div>
        {NAV.map(n => <Link to={n[0]} class={navKey === n[1] ? 'on' : ''} aria-current={navKey === n[1] ? 'page' : undefined}>{T(n[2], n[3])}</Link>)}
      </aside>
      <main>
        <header class="top">
          <div><h1>{title}</h1><div class="sub">{sub}</div></div>
          <div class="tools">
            <span class={`chip ${session ? (session.ok ? 'ok' : 'late') : 'mute'}`} title={session?.reason || ''}>
              {session ? (session.ok ? T('✓ جلسة شوبيفاي موثّقة', '✓ Shopify session verified') : T('✗ الجلسة مرفوضة', '✗ Session rejected')) : T('بيتحقق…', 'Checking…')}
            </span>
            <button type="button" class="btn" onClick={switchLang} lang={lang === 'ar' ? 'en' : 'ar'}>{lang === 'ar' ? 'English' : 'العربية'}</button>
          </div>
        </header>
        <div class="view">
          {route.page === 'board' && <Board />}
          {route.page === 'mywork' && <MyWork />}
          {route.page === 'orders' && <Orders />}
          {route.page === 'order' && <Order id={route.id} />}
          {route.page === 'settings' && <Settings />}
          {route.page === 'm0' && <Diagnostics session={session} recheck={recheck} />}
          <div class="small muted">{T('بيانات تجريبية فقط · Nile App M0', 'Synthetic data only · Nile App M0')}</div>
        </div>
      </main>
    </div>
  </>;
}

applyLang();
render(<App />, document.getElementById('root'));
