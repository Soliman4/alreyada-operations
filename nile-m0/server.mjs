// Nile App M0: embedded App Home (iframe) spike server. No dependencies beyond Node and
// the repository's existing dev tools (esbuild + wrangler from delivery-api, preact).
//
// REAL mode — started by `shopify app dev --config nile-m0`, launched with nile-m0/dev.mjs:
//   SHOPIFY_API_KEY, SHOPIFY_API_SECRET, PORT   set by the Shopify CLI (the NEW Nile App)
//   NILE_M0_SHOP                                your development store (set by dev.mjs)
// LOCAL SIMULATION — `node nile-m0/server.mjs --local-sim` (no Shopify at all):
//   a random secret and a fake shop; App Bridge is replaced by /app-bridge-sim.js,
//   and /__sim/token signs test tokens. These two routes do not exist in real mode.
// Options: --no-worker  skip the local copy of the existing Worker (faster start).
//
// What it does:
//   * serves the Nile SPA (custom design, Cairo, RTL/LTR) on every app route, each HTML
//     response with a Content-Security-Policy whose frame-ancestors lists only the
//     authenticated shop's Admin and https://admin.shopify.com (never a wildcard);
//   * GET /api/m0/session verifies the App Bridge session token here AND in the existing
//     Worker code (run locally with `wrangler dev --local`, a throwaway database, the new
//     app's client ID). Nothing goes to the production or staging Worker or database.
// Logs carry reason codes only, never tokens, secrets or user ids.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { verifySessionToken, validShopDomain, securityHeaders, htmlCsp, logId, PRODUCTION_CLIENT_ID } from "./lib/security.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(DIR, "..");
const API_DIR = path.join(ROOT, "delivery-api");
const WEB = path.join(DIR, "web");
const STATE = path.join(DIR, ".state");
const WRANGLER = path.join(API_DIR, "node_modules", "wrangler", "bin", "wrangler.js");
const SIM = process.argv.includes("--local-sim");
const NO_WORKER = process.argv.includes("--no-worker");
const log = m => console.log(`[nile-m0] ${m}`);
const die = m => { console.error(`\n[nile-m0] STOPPED: ${m}\n`); process.exit(1); };

// ---- 0. Configuration (fail closed) -------------------------------------------------
const SIM_SHOP = "nile-m0-sim.myshopify.com";
const API_KEY = SIM ? "nile-m0-local-sim" : String(process.env.SHOPIFY_API_KEY || "").trim();
const API_SECRET = SIM ? crypto.randomBytes(32).toString("hex") : String(process.env.SHOPIFY_API_SECRET || "");
const devShop = () => { try { return fs.readFileSync(path.join(STATE, "dev-shop"), "utf8"); } catch { return ""; } }; // written by dev.mjs
const SHOP = (SIM ? SIM_SHOP : String(process.env.NILE_M0_SHOP || devShop())).trim().toLowerCase();
const PORT = Number(process.env.PORT || process.env.FRONTEND_PORT || process.env.BACKEND_PORT || 8830);
const WORKER_PORT = Number(process.env.NILE_M0_WORKER_PORT || 8837);

if (!API_KEY) die("SHOPIFY_API_KEY is not set. Start this through `shopify app dev --config nile-m0`, or use --local-sim.");
if (API_KEY === PRODUCTION_CLIENT_ID) die("SHOPIFY_API_KEY is the production Alreyada Operations app. M0 must use the NEW Nile App only.");
if (!API_SECRET) die("SHOPIFY_API_SECRET is not set (the Shopify CLI provides it during `shopify app dev`).");
if (!validShopDomain(SHOP)) die("NILE_M0_SHOP must be your development store, e.g.  nile-dev.myshopify.com");

const verify = token => verifySessionToken(token, { apiKey: API_KEY, apiSecret: API_SECRET, shop: SHOP });

// ---- 1. Build the SPA (esbuild from delivery-api, preact from the root) --------------
const require = createRequire(path.join(API_DIR, "package.json"));
let esbuild;
try { esbuild = require("esbuild"); } catch { die("esbuild not found. Run:  cd delivery-api ; npm ci"); }
fs.mkdirSync(STATE, { recursive: true });
const bundleFile = path.join(STATE, "app.js");
try {
  await esbuild.build({
    entryPoints: [path.join(WEB, "main.jsx")], outfile: bundleFile, bundle: true, format: "esm", target: "es2020",
    jsx: "automatic", jsxImportSource: "preact", nodePaths: [path.join(ROOT, "node_modules")], logLevel: "error", minify: true,
  });
} catch (e) { die(`UI build failed: ${e.message}`); }
log(`UI built (${Math.round(fs.statSync(bundleFile).size / 1024)} KB)`);

// ---- 2. The existing Worker, locally, with the new app's client ID ---------------------
let workerReady = false;
const children = [];
const cleanup = () => {
  for (const c of children) { try { c.kill(); } catch { /* ignore */ } }
  try { fs.rmSync(path.join(STATE, "worker.vars"), { force: true }); } catch { /* ignore */ }
};
process.on("exit", cleanup);
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { cleanup(); process.exit(0); });

async function startWorker() {
  if (!fs.existsSync(WRANGLER)) { log("wrangler not installed (cd delivery-api ; npm ci): Worker check skipped"); return; }
  const dbDir = path.join(STATE, "worker-db");
  fs.rmSync(dbDir, { recursive: true, force: true });
  const d1 = file => execFileSync(process.execPath, [WRANGLER, "d1", "execute", "nile-m0-local-db", "--local", "--config", "wrangler.m0.jsonc", "--persist-to", dbDir, "--file", file, "-y"],
    { cwd: DIR, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
  const M = f => path.join(API_DIR, "migrations", f);
  const migrations = fs.readdirSync(path.join(API_DIR, "migrations")).filter(f => /^0\d\d_.*\.sql$/.test(f)).sort();
  const files = [path.join(API_DIR, "schema.sql"), M("alreyada-fulfillment-migration-001.sql"),
    ...migrations.filter(f => f < "005").map(M), path.join(API_DIR, "test", "schema", "order_assignments.sql"),
    ...migrations.filter(f => f >= "005").map(M)];
  log("building the throwaway local database for the Worker…");
  for (const f of files) {
    try { d1(f); } catch (e) { log(`database step failed (${path.basename(f)}): Worker check skipped`); return; }
  }
  // Secret goes to a git-ignored file that is deleted on exit; never printed.
  const varsFile = path.join(STATE, "worker.vars");
  fs.writeFileSync(varsFile, [
    `SHOPIFY_API_SECRET=${API_SECRET}`,
    `TOKEN_ENCRYPTION_KEY=${Buffer.alloc(32).toString("base64")}`,
    "ALLOW_TEST_MOCK=1",
    "TEST_SHOPIFY_MOCK_URL=http://127.0.0.1:9", // unreachable on purpose: no Shopify calls
    "",
  ].join("\n"), { mode: 0o600 });
  const w = spawn(process.execPath, [WRANGLER, "dev", "--local", "--config", "wrangler.m0.jsonc", "--persist-to", dbDir,
    "--env-file", varsFile, "--var", `SHOPIFY_CLIENT_ID:${API_KEY}`, "--port", String(WORKER_PORT), "--ip", "127.0.0.1", "--inspector-port", "0"],
  { cwd: DIR, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
  children.push(w);
  let out = ""; w.stdout.on("data", d => { out += d; }); w.stderr.on("data", d => { out += d; });
  for (let i = 0; i < 90; i++) {
    try { if ((await fetch(`http://127.0.0.1:${WORKER_PORT}/health`)).ok) { workerReady = true; break; } } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 1000));
  }
  try { fs.rmSync(varsFile, { force: true }); } catch { /* ignore */ } // wrangler has read it
  log(workerReady ? `existing Worker code running locally on 127.0.0.1:${WORKER_PORT} (client ID = this app)` : "the local Worker did not start: Worker check skipped");
}

// ---- 3. HTML ---------------------------------------------------------------------------
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const appBridge = SIM ? "/app-bridge-sim.js" : "https://cdn.shopify.com/shopifycloud/app-bridge.js";
const appPage = shop => `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="shopify-api-key" content="${esc(API_KEY)}">
<meta name="nile-m0-mode" content="${SIM ? "local-simulation" : "shopify"}">
<meta name="nile-m0-csp" content="${esc(htmlCsp(shop))}">
<script src="${appBridge}"></script>
<title>Nile App</title>
<link rel="stylesheet" href="/nile.css">
</head><body>
<div id="root"></div>
<script type="module" src="/app.js"></script>
</body></html>`;
const plainPage = (title, text) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Nile App</title><link rel="stylesheet" href="/nile.css"></head>
<body><div class="view" style="max-width:640px;margin:40px auto"><div class="card"><h3>${esc(title)}</h3><p>${text}</p></div></div></body></html>`;

const APP_ROUTE = /^\/(?:|board|mywork|orders|orders\/[A-Za-z0-9-]{1,20}|settings|m0)$/;
const STATIC = {
  "/app.js": [() => bundleFile, "text/javascript; charset=utf-8"],
  "/nile.css": [() => path.join(WEB, "nile.css"), "text/css; charset=utf-8"],
  "/brand/nile-app-wordmark.png": [() => path.join(WEB, "brand", "nile-app-wordmark.png"), "image/png"],
};
for (const f of fs.readdirSync(path.join(WEB, "fonts")).filter(f => f.endsWith(".woff2"))) STATIC[`/fonts/${f}`] = [() => path.join(WEB, "fonts", f), "font/woff2"];
if (SIM) STATIC["/app-bridge-sim.js"] = [() => path.join(WEB, "app-bridge-sim.js"), "text/javascript; charset=utf-8"];

// Decide how to answer an HTML route. Returns [status, shopForCsp, body, reasonCode].
function htmlDecision(url) {
  const idToken = url.searchParams.get("id_token");
  const shopParam = (url.searchParams.get("shop") || "").toLowerCase();
  if (idToken) {
    const v = verify(idToken);
    if (!v.ok) return [401, null, plainPage("غير مصرح · Not authorised", "The Shopify session token was rejected. Open Nile App from Shopify Admin."), `id_token_${v.reason}`];
    return [200, v.shop, appPage(v.shop), "id_token_ok"];
  }
  if (!shopParam) return [200, null, plainPage("Nile App", "افتح نايل آب من داخل Shopify Admin. · Open Nile App from inside Shopify Admin."), "direct_access"];
  if (shopParam !== SHOP) return [403, null, plainPage("غير مسموح · Not allowed", "This app is not installed for that store."), "shop_not_allowed"];
  // No token (e.g. the iframe itself was reloaded): the page holds no data; every data
  // request needs a verified session token. Framing is still limited to this shop.
  return [200, SHOP, appPage(SHOP), "shop_pinned"];
}

// ---- 4. HTTP server -----------------------------------------------------------------------
const sendJson = (res, status, obj, extra = {}) => {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra });
  res.end(JSON.stringify(obj));
};
const bearer = req => String(req.headers.authorization || "").replace(/^Bearer\s+/i, "") || null;

async function sessionCheck(req, res) {
  const v = verify(bearer(req));
  if (!v.ok) { log(`api/m0/session 401 reason=${v.reason}`); return sendJson(res, 401, { ok: false, reason: v.reason }); }
  let worker = { checked: false };
  if (workerReady) {
    try {
      const r = await fetch(`http://127.0.0.1:${WORKER_PORT}/api/me`, { headers: { Authorization: `Bearer ${bearer(req)}` } });
      const b = await r.json().catch(() => ({}));
      worker = { checked: true, status: r.status, accepted: r.ok && b.success === true, employeeStatus: b.employee?.status || null };
    } catch { worker = { checked: false, error: "worker_unreachable" }; }
  }
  log(`api/m0/session 200 shop=${v.shop} user#${logId(v.user)} worker=${worker.checked ? worker.status : "skipped"}`);
  return sendJson(res, 200, {
    ok: true,
    mode: SIM ? "local-simulation" : "shopify",
    verifiedBy: ["nile-m0 server", ...(worker.accepted ? ["existing Worker code (local)"] : [])],
    shop: v.shop, user: v.user,
    audienceIsThisApp: true,
    expiresInSec: v.claims.exp - Math.floor(Date.now() / 1000),
    worker,
  });
}

function handler(req, res) {
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname;
  (async () => {
    if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { ok: false });
    if (p === "/api/m0/session") return sessionCheck(req, res);
    if (SIM && p === "/__sim/token") {
      // LOCAL SIMULATION ONLY: signs a token like the one App Bridge would provide.
      const now = Math.floor(Date.now() / 1000);
      const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
      const h = b64({ alg: "HS256", typ: "JWT" });
      const c = b64({ iss: `https://${SHOP}/admin`, dest: `https://${SHOP}`, aud: API_KEY, sub: "90001", exp: now + 60, nbf: now - 1, iat: now, jti: crypto.randomUUID(), sid: "sim" });
      return sendJson(res, 200, { token: `${h}.${c}.${crypto.createHmac("sha256", API_SECRET).update(`${h}.${c}`).digest("base64url")}` });
    }
    if (p.startsWith("/api/")) return sendJson(res, 404, { ok: false, reason: "not_found" });
    if (STATIC[p]) {
      const [file, type] = STATIC[p];
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
      return res.end(fs.readFileSync(file()));
    }
    if (APP_ROUTE.test(p)) {
      const [status, shop, body, reason] = htmlDecision(url);
      log(`GET ${p} ${status} ${reason} frame-ancestors=${shop ? `https://${shop} https://admin.shopify.com` : "'none'"}`);
      res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", ...securityHeaders(shop) });
      return res.end(req.method === "HEAD" ? undefined : body);
    }
    res.writeHead(404, { "Content-Type": "text/html; charset=utf-8", ...securityHeaders(null) });
    return res.end(plainPage("404", "Not found."));
  })().catch(() => { if (!res.headersSent) sendJson(res, 500, { ok: false, reason: "server_error" }); });
}

// Listen on both loopback addresses (the Shopify CLI tunnel may use either).
const listen = host => new Promise(resolve => {
  const s = http.createServer(handler);
  s.on("error", () => resolve(false));
  s.listen(PORT, host, () => resolve(true));
});
const v4 = await listen("127.0.0.1");
const v6 = await listen("::1");
if (!v4 && !v6) die(`port ${PORT} is busy`);
log(`${SIM ? "LOCAL SIMULATION" : "Shopify dev"} server on http://localhost:${PORT}  shop=${SHOP}  app=${SIM ? API_KEY : `${API_KEY.slice(0, 6)}…`}`);
if (SIM) log(`open http://127.0.0.1:${PORT}/board?shop=${SHOP}  (simulation; not Shopify Admin)`);
if (!NO_WORKER) startWorker().catch(() => log("Worker check skipped"));
