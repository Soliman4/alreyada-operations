// LOCAL DEMO preview of the Nile App screens. Everything runs on 127.0.0.1:
//   :8800  this server  – the page, the UI bundle, demo sign-in, and an allow-listed /api proxy
//   :8797  the real Worker code (wrangler dev --local) with a throwaway local database
//   :8798  the local mock of the Shopify Admin API (test/shopify-mock.mjs)
// No Shopify app, no Cloudflare account, no staging or production Worker or database,
// no real credentials. Demo data is rebuilt on every start, so all changes reset.
//
//   cd delivery-api
//   node test/preview/local-demo/server.mjs
//   open http://127.0.0.1:8800/
//
// SHOPIFY PREVIEW mode (--shopify-preview): the same isolated backend, used by the
// Nile App development-preview app inside Shopify Admin on a development store.
//   * answers CORS so the App Home (loaded by Shopify Admin) can call it through a tunnel;
//   * ignores the Shopify user: the Shopify session token is replaced by a demo token for
//     the demo employee chosen in the app's preview banner (/__preview/as);
//   * if NILE_PREVIEW_CLIENT_ID is set, only tokens whose aud is that client ID are accepted
//     (the production client ID is always refused).
// Still only synthetic data, a throwaway local database and the local Shopify mock.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { demoSql, demoOrders, DEMO_SHOP, DEMO_CLIENT_ID, DEMO_USERS } from "./demo-data.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const TEST_DIR = path.join(DIR, "..", "..");
const API_DIR = path.join(TEST_DIR, "..");
const ROOT = path.join(API_DIR, "..");
const APP_HOME = path.join(ROOT, "extensions", "app-home");
const WRANGLER = path.join(API_DIR, "node_modules", "wrangler", "bin", "wrangler.js");
const PORT = 8800, WORKER_PORT = 8797, MOCK_PORT = 8798;
const LOCAL = `http://127.0.0.1:${WORKER_PORT}`;
const STATE = path.join(API_DIR, ".state", "local-demo");
const SHOPIFY_PREVIEW = process.argv.includes("--shopify-preview");
const PREVIEW_CLIENT_ID = String(process.env.NILE_PREVIEW_CLIENT_ID || "").trim();
const PRODUCTION_CLIENT_ID = "460e572f3a8fa90fd5a5885e4077c2f5";
const log = m => console.log(`[local-demo] ${m}`);
const die = m => { console.error(`\n[local-demo] STOPPED: ${m}\n`); process.exit(1); };

if (!fs.existsSync(WRANGLER)) die("wrangler is not installed. Run:  cd delivery-api ; npm ci");
if (PREVIEW_CLIENT_ID === PRODUCTION_CLIENT_ID) die("NILE_PREVIEW_CLIENT_ID is the production Alreyada Operations app. Use the new Nile App's client ID.");

// ---- 1. Fresh local database: real migrations + demo data ------------------------
fs.rmSync(STATE, { recursive: true, force: true });
fs.mkdirSync(STATE, { recursive: true });
const d1 = file => execFileSync(process.execPath, [WRANGLER, "d1", "execute", "nile-local-demo-db", "--local", "--config", "wrangler.local-demo.jsonc", "--persist-to", STATE, "--file", file, "-y"],
  { cwd: DIR, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
const M = f => path.join(API_DIR, "migrations", f);
const migrations = fs.readdirSync(path.join(API_DIR, "migrations")).filter(f => /^0\d\d_.*\.sql$/.test(f)).sort();
const files = [
  path.join(API_DIR, "schema.sql"), M("alreyada-fulfillment-migration-001.sql"),
  ...migrations.filter(f => f < "005").map(M), path.join(TEST_DIR, "schema", "order_assignments.sql"),
  ...migrations.filter(f => f >= "005").map(M),
];
const seedFile = path.join(STATE, "demo-seed.sql");
fs.writeFileSync(seedFile, demoSql());
log("building the local demo database…");
for (const f of [...files, seedFile]) {
  try { d1(f); } catch (e) { die(`database step failed (${path.basename(f)}): ${String(e.stdout || e.stderr || e.message).replace(/\x1B\[[0-9;]*m/g, "").slice(-600)}`); }
}
log(`database ready: ${files.length} migrations (up to ${migrations.at(-1)}) + demo data`);

// ---- 2. Local Shopify mock with matching demo orders -------------------------------
const children = [];
const stopAll = () => { for (const c of children) { try { c.kill(); } catch { /* ignore */ } } };
process.on("exit", stopAll);
process.on("SIGINT", () => { stopAll(); process.exit(0); });
children.push(spawn(process.execPath, [path.join(TEST_DIR, "shopify-mock.mjs")], { stdio: "ignore" }));

// ---- 3. The real Worker, locally, with a throwaway secret --------------------------
const SECRET = crypto.randomBytes(32).toString("hex"); // this run only; never stored
const varsFile = path.join(STATE, "local-demo.vars");
fs.writeFileSync(varsFile, [
  `SHOPIFY_API_SECRET=${SECRET}`,
  `TOKEN_ENCRYPTION_KEY=${Buffer.alloc(32).toString("base64")}`,
  "ALLOW_TEST_MOCK=1",
  `TEST_SHOPIFY_MOCK_URL=http://127.0.0.1:${MOCK_PORT}`,
  "",
].join("\n"));
const worker = spawn(process.execPath, [WRANGLER, "dev", "--local", "--config", "wrangler.local-demo.jsonc", "--persist-to", STATE,
  "--env-file", varsFile, "--port", String(WORKER_PORT), "--ip", "127.0.0.1", "--inspector-port", "0"],
  { cwd: DIR, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
children.push(worker);
let workerLog = "";
worker.stdout.on("data", d => { workerLog += d; });
worker.stderr.on("data", d => { workerLog += d; });

async function waitFor(url, method = "GET") {
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(url, { method }); if (r.ok) return true; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 1000));
  }
  return false;
}
if (!(await waitFor(`http://127.0.0.1:${MOCK_PORT}/__stock`, "POST"))) die(`the local Shopify mock did not start (is port ${MOCK_PORT} free?)`);
for (const o of demoOrders()) {
  await fetch(`http://127.0.0.1:${MOCK_PORT}/__add_order`, { method: "POST", body: JSON.stringify({ n: o.n, rate: o.rate, opts: { total: o.total, customer: o.customer, createdAt: new Date(Date.now() - o.age * 60000).toISOString() } }) });
}
log(`local Shopify mock ready with ${demoOrders().length} demo orders`);
if (!(await waitFor(`${LOCAL}/health`))) die(`the local Worker did not start (is port ${WORKER_PORT} free?)\n${workerLog.replace(/\x1B\[[0-9;]*m/g, "").slice(-1500)}`);
log("local Worker ready");

// ---- 4. Build the App Home bundle (esbuild, no Shopify CLI) -----------------------
const require = createRequire(path.join(API_DIR, "package.json"));
let esbuild;
try { esbuild = require("esbuild"); } catch { die("esbuild not found (it comes with wrangler). Run:  cd delivery-api ; npm ci"); }
const nodePaths = [path.join(APP_HOME, "node_modules"), path.join(ROOT, "node_modules")];
const hasPreact = nodePaths.some(p => fs.existsSync(path.join(p, "preact")) && fs.existsSync(path.join(p, "preact-iso")) && fs.existsSync(path.join(p, "@preact", "signals")));
if (!hasPreact) die("the App Home dependencies are missing. From the repository root run:  npm ci --workspace extensions/app-home");
const bundleFile = path.join(STATE, "app-home.js");
try {
  await esbuild.build({
    entryPoints: [path.join(DIR, "entry.jsx")], outfile: bundleFile, bundle: true, format: "esm", target: "es2022",
    jsx: "automatic", jsxImportSource: "preact", nodePaths, logLevel: "error",
    define: { "process.env.NODE_ENV": '"development"' },
  });
} catch (e) { die(`UI build failed: ${e.message}`); }
log(`UI bundle built (${Math.round(fs.statSync(bundleFile).size / 1024)} KB)`);

// ---- 5. Demo sign-in tokens (signed with this run's throwaway secret) --------------
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(sub) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ iss: `https://${DEMO_SHOP}/admin`, dest: `https://${DEMO_SHOP}`, aud: DEMO_CLIENT_ID, sub, exp: now + 300, nbf: now - 5 });
  return `${h}.${p}.${crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url")}`;
}

// ---- 6. API allow-list: exactly the routes the App Home calls ----------------------
const ALLOW = [
  "GET /api/me", "GET /api/orders", "GET /api/orders/detail", "GET /api/orders/assignees", "GET /api/orders/note", "GET /api/orders/fulfillment/stock",
  "POST /api/orders/claim", "POST /api/orders/assign", "POST /api/orders/note", "POST /api/orders/workflow", "POST /api/orders/workflow/contact",
  "POST /api/orders/fulfillment/type", "POST /api/orders/fulfillment/action", "POST /api/orders/confirmation", "POST /api/orders/cancel-risk",
  "GET /api/my-work", "GET /api/board", "GET /api/approvals", "POST /api/approvals",
  "GET /api/delivery/calendar", "GET /api/delivery/bookings", "GET /api/delivery/availability", "GET /api/branches", "GET /api/governorates",
  "GET /api/admin/routes", "POST /api/admin/routes", "GET /api/admin/areas", "POST /api/admin/areas",
  "GET /api/admin/employees", "POST /api/admin/employees",
  "GET /api/settings", "POST /api/settings", "POST /api/settings/rates/refresh", "POST /api/settings/rates",
  "POST /api/settings/branches/refresh", "POST /api/settings/branches", "POST /api/sync/retry",
  "GET /api/settings/holidays", "POST /api/settings/holidays", "GET /api/settings/changes",
];
const allowed = (method, p) => ALLOW.includes(`${method} ${p}`) || (method === "GET" && /^\/api\/admin\/routes\/\d+$/.test(p));

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Nile App · LOCAL DEMO</title>
<script>
  // Guard: the page may only call this server. Anything else is blocked and logged.
  (() => {
    const real = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input.url, location.href);
      if (url.origin !== location.origin) {
        console.error('[local-demo] blocked request to', url.href);
        return Promise.reject(new Error('LOCAL DEMO: requests outside 127.0.0.1 are blocked'));
      }
      return real(input, init);
    };
  })();
</script>
<script src="https://cdn.shopify.com/shopifycloud/polaris.js"></script>
<style>
  body{margin:0;background:#f1f1f1}
  #demo-bar{font:13px/1.4 system-ui,Segoe UI,Tahoma,sans-serif;position:sticky;top:0;z-index:1000}
  #demo-banner{background:#031C66;color:#fff;padding:6px 12px;font-weight:600;letter-spacing:.3px}
  #demo-nav{background:#fff;border-bottom:1px solid #ddd;padding:6px 12px;display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center}
  #demo-nav a{color:#031C66;text-decoration:none;font-weight:600}
  #demo-nav a.on{text-decoration:underline}
  #demo-nav select,#demo-nav button{font:inherit}
  #demo-nav .sp{flex:1}
</style>
</head><body>
<script>
  const params = new URLSearchParams(location.search);
  if (params.get('as')) sessionStorage.setItem('nile.demo.as', params.get('as'));
  if (params.get('lang')) { try { localStorage.setItem('alreyada.lang', params.get('lang') === 'en' ? 'en' : 'ar'); } catch (e) {} }
  const as = sessionStorage.getItem('nile.demo.as') || 'admin';
  globalThis.__ALREYADA_API__ = location.origin;   // the UI talks only to this server
  globalThis.shopify = {
    auth: { idToken: async () => (await (await fetch('/__token?as=' + encodeURIComponent(as))).json()).token },
    toast: { show: (msg, opts) => {
      const t = document.createElement('div');
      t.textContent = msg;
      t.style.cssText = 'position:fixed;bottom:16px;left:50%;transform:translateX(-50%);background:' + (opts && opts.isError ? '#8e1f0b' : '#1a1a1a') + ';color:#fff;padding:8px 14px;border-radius:8px;font:14px system-ui;z-index:2000';
      document.body.appendChild(t); setTimeout(() => t.remove(), 3500);
    } },
  };
  globalThis.__demoHeader = () => {
    const users = ${JSON.stringify(Object.keys(DEMO_USERS))};
    const links = [['/board','لوحة المدير · Board'],['/','مهامي · My Work'],['/orders','الطلبات · Orders'],['/delivery','التوصيل · Delivery'],['/employees','الفريق · Team'],['/settings','الإعدادات · Settings']];
    const bar = document.createElement('div'); bar.id = 'demo-bar'; bar.dir = 'ltr';
    bar.innerHTML = '<div id="demo-banner">LOCAL DEMO · Mock Data · No Shopify or Cloudflare Connection</div><nav id="demo-nav"></nav>';
    const nav = bar.querySelector('#demo-nav');
    for (const [href, label] of links) {
      const a = document.createElement('a'); a.href = href; a.textContent = label;
      if (location.pathname === href) a.className = 'on';
      nav.appendChild(a);
    }
    const sp = document.createElement('span'); sp.className = 'sp'; nav.appendChild(sp);
    const sel = document.createElement('select');
    for (const u of users) { const o = document.createElement('option'); o.value = u; o.textContent = 'as: ' + u; if (u === as) o.selected = true; sel.appendChild(o); }
    sel.onchange = () => { sessionStorage.setItem('nile.demo.as', sel.value); location.reload(); };
    nav.appendChild(sel);
    const lang = document.createElement('button');
    const cur = (() => { try { return localStorage.getItem('alreyada.lang') === 'en' ? 'en' : 'ar'; } catch (e) { return 'ar'; } })();
    lang.textContent = cur === 'ar' ? 'English' : 'العربية';
    lang.onclick = () => { try { localStorage.setItem('alreyada.lang', cur === 'ar' ? 'en' : 'ar'); } catch (e) {} location.reload(); };
    nav.appendChild(lang);
    document.body.prepend(bar);
  };
</script>
<script type="module" src="/app-home.js"></script>
</body></html>`;

// Shopify preview: CORS for the App Home, and the demo employee chosen in the preview banner.
const CORS = SHOPIFY_PREVIEW ? {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Idempotency-Key",
  "Access-Control-Max-Age": "600",
} : {};
let previewAs = "admin";
const audOf = t => { try { return JSON.parse(Buffer.from(String(t).split(".")[1], "base64url").toString()).aud || null; } catch { return null; } };
// Returns null if the caller is accepted, else the reason. Tokens are not verified (the
// preview has no Shopify secret); the data is synthetic and the backend is temporary.
function previewRefusal(authHeader) {
  const aud = audOf(String(authHeader || "").replace(/^Bearer\s+/i, ""));
  if (!aud) return "missing Shopify session token";
  if (aud === PRODUCTION_CLIENT_ID) return "the production app may not use the preview backend";
  if (PREVIEW_CLIENT_ID && aud !== PREVIEW_CLIENT_ID) return "token is for a different app";
  return null;
}

const send = (res, status, type, body) => { res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", ...CORS }); res.end(body); };
http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const p = url.pathname;
  try {
    if (SHOPIFY_PREVIEW && req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
    if (SHOPIFY_PREVIEW && p === "/__preview/as") {
      const why = previewRefusal(req.headers.authorization);
      if (why) return send(res, 401, "application/json", JSON.stringify({ success: false, error: `preview: ${why}` }));
      if (req.method === "POST") {
        const b = await new Promise(r => { let x = ""; req.on("data", c => { x += c; }); req.on("end", () => r(x)); });
        let as = null; try { as = JSON.parse(b || "{}").as; } catch { /* bad body */ }
        if (!DEMO_USERS[as]) return send(res, 400, "application/json", JSON.stringify({ success: false, error: "unknown demo user" }));
        previewAs = as; log(`preview: viewing as ${as}`);
      }
      return send(res, 200, "application/json", JSON.stringify({ success: true, as: previewAs, users: Object.keys(DEMO_USERS) }));
    }
    if (p === "/__token") {
      const sub = DEMO_USERS[url.searchParams.get("as")];
      if (!sub) return send(res, 400, "text/plain", "unknown demo user");
      return send(res, 200, "application/json", JSON.stringify({ token: token(sub) }));
    }
    if (p === "/app-home.js") return send(res, 200, "text/javascript; charset=utf-8", fs.readFileSync(bundleFile));
    if (p === "/api/auth/token-exchange") {
      if (SHOPIFY_PREVIEW && audOf(String(req.headers.authorization || "").replace(/^Bearer\s+/i, "")) !== DEMO_CLIENT_ID) {
        const why = previewRefusal(req.headers.authorization);
        if (why) return send(res, 401, "application/json", JSON.stringify({ success: false, error: `preview: ${why}` }));
      }
      // Answered here: in the real app this calls Shopify. Nothing is sent anywhere.
      return send(res, 200, "application/json", JSON.stringify({ success: true, shop: DEMO_SHOP, tokenStored: false, demo: true }));
    }
    if (p.startsWith("/api/")) {
      if (!allowed(req.method, p)) return send(res, 404, "application/json", JSON.stringify({ success: false, error: `Not available in the local demo: ${req.method} ${p}` }));
      const body = req.method === "POST" ? await new Promise(r => { let b = ""; req.on("data", c => { b += c; }); req.on("end", () => r(b)); }) : undefined;
      const headers = { "Content-Type": "application/json" };
      if (SHOPIFY_PREVIEW && audOf(String(req.headers.authorization || "").replace(/^Bearer\s+/i, "")) !== DEMO_CLIENT_ID) {
        // A Shopify-issued token from the preview app: swap it for the chosen demo employee.
        const why = previewRefusal(req.headers.authorization);
        if (why) return send(res, 401, "application/json", JSON.stringify({ success: false, error: `preview: ${why}` }));
        headers.Authorization = `Bearer ${token(DEMO_USERS[previewAs])}`;
      } else if (req.headers.authorization) headers.Authorization = req.headers.authorization;
      if (req.headers["idempotency-key"]) headers["Idempotency-Key"] = req.headers["idempotency-key"];
      const r = await fetch(`${LOCAL}${p}${url.search}`, { method: req.method, headers, body });
      return send(res, r.status, r.headers.get("content-type") || "application/json", Buffer.from(await r.arrayBuffer()));
    }
    if (p.endsWith(".map") || p === "/favicon.ico") return send(res, 404, "text/plain", "");
    return send(res, 200, "text/html; charset=utf-8", PAGE);
  } catch (e) {
    return send(res, 502, "application/json", JSON.stringify({ success: false, error: `local demo: ${e.message}` }));
  }
}).listen(PORT, "127.0.0.1", () => {
  if (SHOPIFY_PREVIEW) {
    log(`SHOPIFY PREVIEW backend ready on http://127.0.0.1:${PORT} (demo data only).`);
    log(PREVIEW_CLIENT_ID ? `accepting session tokens for client ID ${PREVIEW_CLIENT_ID} only` : "NILE_PREVIEW_CLIENT_ID not set: any non-production app token is accepted");
    log("expose this port with an HTTPS tunnel, then set the address: node test/preview/local-demo/set-preview-backend.mjs <https-url>");
  }
  log("ready. Open these in your browser (Ctrl+C here stops everything):");
  for (const [label, u] of [
    ["Manager board", "/board?as=admin&lang=ar"], ["My Work (supervisor, approvals)", "/?as=supervisor&lang=ar"], ["My Work (sales)", "/?as=sales&lang=en"],
    ["Orders", "/orders?as=admin"], ["Order page (exception pending)", "/orders/7004?as=sales"], ["Order page (new order)", "/orders/7001?as=sales"],
    ["Delivery", "/delivery?as=admin"], ["Team / employees", "/employees?as=admin"], ["Settings (holidays, change log)", "/settings?as=admin"],
  ]) console.log(`   ${label.padEnd(34)} http://127.0.0.1:${PORT}${u}`);
});
