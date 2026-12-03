// Nile App M0: automated checks (LOCAL — no Shopify, no Cloudflare account, no network).
//   node nile-m0/test/m0.test.mjs
// Starts nile-m0/server.mjs in its REAL code path with TEST credentials made up by this
// file (a random secret, a fake shop, a fake client ID), plus the existing Worker code via
// `wrangler dev --local`, then checks token verification, CSP headers and isolation.
// It proves the code paths; it does not prove anything about a real Shopify store.
import { spawn, execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verifySessionToken, htmlCsp, PRODUCTION_CLIENT_ID } from "../lib/security.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const M0 = path.join(DIR, "..");
const ROOT = path.join(M0, "..");
const KEY = "nile-m0-test-client-id";
const SECRET = crypto.randomBytes(32).toString("hex");
const SHOP = "nile-m0-test.myshopify.com";
const PORT = 8840, WORKER_PORT = 8847;
const BASE = `http://127.0.0.1:${PORT}`;

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail && !cond ? `  → ${detail}` : ""}`); };

const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
function jwt(over = {}, { secret = SECRET, alg = "HS256", drop = [] } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: `https://${SHOP}/admin`, dest: `https://${SHOP}`, aud: KEY, sub: "42", exp: now + 60, nbf: now - 1, iat: now, jti: crypto.randomUUID(), sid: "s", ...over };
  for (const k of drop) delete claims[k];
  const h = b64({ alg, typ: "JWT" }), c = b64(claims);
  const sig = alg === "none" ? "" : crypto.createHmac("sha256", secret).update(`${h}.${c}`).digest("base64url");
  return `${h}.${c}.${sig}`;
}
const now = Math.floor(Date.now() / 1000);
const OTHER = "other-shop.myshopify.com";
const BAD = {
  missing: null,
  malformed: "not-a-jwt",
  "alg none": jwt({}, { alg: "none" }),
  "wrong signature (another secret)": jwt({}, { secret: "another-secret" }),
  expired: jwt({ exp: now - 10 }),
  "not yet valid (nbf in the future)": jwt({ nbf: now + 600 }),
  "wrong audience (another app)": jwt({ aud: "some-other-app" }),
  "old production app audience": jwt({ aud: PRODUCTION_CLIENT_ID }),
  "wrong shop (another store)": jwt({ iss: `https://${OTHER}/admin`, dest: `https://${OTHER}` }),
  "issuer ≠ destination": jwt({ iss: `https://${OTHER}/admin` }),
  "not a myshopify.com host": jwt({ iss: "https://evil.example/admin", dest: "https://evil.example" }),
  "no user (sub)": jwt({}, { drop: ["sub"] }),
};

// ---------- 1. Pure verifier ----------
console.log("\n# 1. Session-token verifier (unit)");
const cfg = { apiKey: KEY, apiSecret: SECRET, shop: SHOP };
const good = verifySessionToken(jwt(), cfg);
ok("valid token accepted; shop and user taken from the token", good.ok && good.shop === SHOP && good.user === "42");
for (const [name, t] of Object.entries(BAD)) ok(`rejected: ${name}`, verifySessionToken(t, cfg).ok === false, JSON.stringify(verifySessionToken(t, cfg)));
ok("refuses to work without a secret", verifySessionToken(jwt(), { ...cfg, apiSecret: "" }).reason === "server_not_configured");
const csp = htmlCsp(SHOP);
ok("CSP frame-ancestors = this shop + admin.shopify.com only", /frame-ancestors https:\/\/nile-m0-test\.myshopify\.com https:\/\/admin\.shopify\.com$/.test(csp), csp);
ok("CSP has no wildcard in frame-ancestors", !/frame-ancestors[^;]*\*/.test(csp));
ok("CSP for unknown shop is frame-ancestors 'none'", /frame-ancestors 'none'$/.test(htmlCsp(null)) && /frame-ancestors 'none'$/.test(htmlCsp("evil.example")));
ok("CSP allows no inline scripts", !/script-src[^;]*unsafe-inline/.test(csp));

// ---------- 2. Server start-up refusals ----------
console.log("\n# 2. Server refuses unsafe configuration");
const tryStart = env => {
  try { execFileSync(process.execPath, [path.join(M0, "server.mjs"), "--no-worker"], { env: { PATH: process.env.PATH, PORT: "8849", ...env }, timeout: 15000, stdio: "pipe" }); return "started"; }
  catch (e) { return String(e.stderr || e.stdout || e.message); }
};
ok("refuses the production client ID", /production Alreyada Operations app/.test(tryStart({ SHOPIFY_API_KEY: PRODUCTION_CLIENT_ID, SHOPIFY_API_SECRET: "x", NILE_M0_SHOP: SHOP })));
ok("refuses to start without a secret", /SHOPIFY_API_SECRET is not set/.test(tryStart({ SHOPIFY_API_KEY: KEY, NILE_M0_SHOP: SHOP })));
ok("refuses to start without a valid dev-store domain", /NILE_M0_SHOP/.test(tryStart({ SHOPIFY_API_KEY: KEY, SHOPIFY_API_SECRET: "x", NILE_M0_SHOP: "https://evil.example" })));

// ---------- 3. Running server (real code path, test credentials) + local Worker ----------
console.log("\n# 3. HTTP: HTML routes, CSP and the session endpoint (server + existing Worker, both local)");
const srv = spawn(process.execPath, [path.join(M0, "server.mjs")], {
  env: { ...process.env, SHOPIFY_API_KEY: KEY, SHOPIFY_API_SECRET: SECRET, NILE_M0_SHOP: SHOP, PORT: String(PORT), NILE_M0_WORKER_PORT: String(WORKER_PORT) },
  stdio: ["ignore", "pipe", "pipe"],
});
let srvLog = ""; srv.stdout.on("data", d => { srvLog += d; }); srv.stderr.on("data", d => { srvLog += d; });
const stop = () => { try { srv.kill("SIGINT"); } catch { /* gone */ } };
process.on("exit", stop);
for (let i = 0; i < 150 && !/existing Worker code running|Worker check skipped|did not start/.test(srvLog); i++) await new Promise(r => setTimeout(r, 1000));
const workerUp = /existing Worker code running/.test(srvLog);
ok("server started; existing Worker code running locally with the test client ID", workerUp, srvLog.slice(-400));

const get = (p, headers = {}) => fetch(`${BASE}${p}`, { headers, redirect: "manual" });
const fa = r => (r.headers.get("content-security-policy") || "").match(/frame-ancestors ([^;]*)/)?.[1];
const PINNED = `https://${SHOP} https://admin.shopify.com`;
const routes = ["/", "/board", "/mywork", "/orders", "/orders/N1041", "/settings", "/m0"];
for (const r of routes) {
  const res = await get(`${r}?embedded=1&shop=${SHOP}&id_token=${jwt()}`);
  const body = await res.text();
  ok(`GET ${r} with a valid id_token → 200, frame-ancestors = shop + admin only`, res.status === 200 && fa(res) === PINNED && res.headers.get("x-content-type-options") === "nosniff", `${res.status} ${fa(res)}`);
  if (r === "/board") {
    ok("page loads App Bridge from cdn.shopify.com and the client ID meta", body.includes('src="https://cdn.shopify.com/shopifycloud/app-bridge.js"') && body.includes(`content="${KEY}"`));
    ok("page contains no secret and no token", !body.includes(SECRET) && !body.includes("id_token") && !/eyJ[A-Za-z0-9_-]{10,}\./.test(body));
    ok("page has no inline <script> (CSP-safe)", !/<script>(?!<\/script>)/.test(body) && !/<script(?![^>]*src=)[^>]*>/.test(body));
  }
}
for (const [name, t] of Object.entries(BAD)) {
  if (!t) continue;
  const res = await get(`/orders/N1041?embedded=1&shop=${SHOP}&id_token=${encodeURIComponent(t)}`);
  ok(`HTML with ${name} id_token → 401 and frame-ancestors 'none'`, res.status === 401 && fa(res) === "'none'", `${res.status} ${fa(res)}`);
}
{
  let r = await get("/board"); ok("direct access (no shop, no token) → no app, frame-ancestors 'none'", r.status === 200 && fa(r) === "'none'" && !(await r.text()).includes("/app.js"));
  r = await get(`/board?shop=${OTHER}`); ok("another shop in the URL → 403, frame-ancestors 'none'", r.status === 403 && fa(r) === "'none'");
  r = await get(`/settings?shop=${SHOP}&embedded=1`); ok("frame reload (pinned shop, no token) → app shell, framing limited to the shop", r.status === 200 && fa(r) === PINNED);
  r = await get("/unknown-page"); ok("unknown route → 404, frame-ancestors 'none'", r.status === 404 && fa(r) === "'none'");
  r = await get("/__sim/token"); ok("simulation token route does not exist in real mode", r.status === 404);
  r = await get("/app-bridge-sim.js"); ok("simulated App Bridge is not served in real mode", r.status === 404);
  r = await get("/api/orders"); ok("no other /api route is exposed", r.status === 404);
}

const session = t => get("/api/m0/session", t ? { Authorization: `Bearer ${t}` } : {});
{
  const r = await session(jwt()); const b = await r.json();
  ok("valid token → /api/m0/session 200, shop and user from the token", r.status === 200 && b.ok && b.shop === SHOP && b.user === "42", JSON.stringify(b));
  ok("the existing Worker code also verified it (/api/me accepted, new employee = pending)", b.worker?.accepted === true && b.worker.employeeStatus === "pending", JSON.stringify(b.worker));
}
for (const [name, t] of Object.entries(BAD)) {
  const r = await session(t);
  ok(`/api/m0/session rejects: ${name}`, r.status === 401 && (await r.json()).ok === false);
}

// ---------- 4. The existing Worker code (local) with the same tokens ----------
console.log("\n# 4. Existing Worker code (local copy, new app's client ID)");
if (workerUp) {
  const me = t => fetch(`http://127.0.0.1:${WORKER_PORT}/api/me`, { headers: t ? { Authorization: `Bearer ${t}` } : {} });
  ok("Worker accepts a valid token for the new app", (await me(jwt())).status === 200);
  for (const name of ["missing", "wrong signature (another secret)", "expired", "wrong audience (another app)", "old production app audience", "alg none"]) {
    ok(`Worker rejects: ${name}`, (await me(BAD[name])).status === 401);
  }
}

// ---------- 5. Logs, files, isolation ----------
console.log("\n# 5. Logs, files and isolation");
stop();
await new Promise(r => setTimeout(r, 1500));
ok("server log contains no token and no secret", !srvLog.includes(SECRET) && !/eyJ[A-Za-z0-9_-]{10,}\./.test(srvLog));
ok("server log contains no raw user id", !/user#42\b|sub=42/.test(srvLog));
ok("Worker secret file removed after start", !fs.existsSync(path.join(M0, ".state", "worker.vars")));

const files = execFileSync("git", ["ls-files", "--others", "--cached", "--exclude-standard", "nile-m0", "shopify.app.nile-m0.toml"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean)
  .filter(f => /\.(mjs|js|jsx|toml|jsonc|json|md|html|css)$/.test(f));
const text = files.map(f => [f, fs.readFileSync(path.join(ROOT, f), "utf8")]);
ok("no Shopify secrets or access tokens in M0 files", !text.filter(([f]) => f !== "nile-m0/test/m0.test.mjs").some(([, t]) => /shpss_|shpat_|shpca_|shppa_|SHOPIFY_API_SECRET\s*=\s*["']?[A-Za-z0-9]{16,}/.test(t)), text.filter(([, t]) => /shpss_|shpat_/.test(t)).map(f => f[0]).join());
ok("production client ID appears only as a refusal constant", text.filter(([f, t]) => t.includes(PRODUCTION_CLIENT_ID) && !/lib\/security\.mjs$|test\//.test(f)).length === 0);
const toml = fs.readFileSync(path.join(ROOT, "shopify.app.nile-m0.toml"), "utf8");
ok("shopify.app.nile-m0.toml: placeholder or new Nile App client ID (never the old app), no scopes, no webhook subscriptions", /^client_id = "[^"]+"$/m.test(toml) && !toml.includes(PRODUCTION_CLIENT_ID) && /scopes = ""/.test(toml) && !/\[\[webhooks\.subscriptions\]\]/.test(toml));
ok("no shopify.web.toml committed (other app configs, incl. production, cannot discover the M0 web)", !files.some(f => f.endsWith("shopify.web.toml")) && fs.existsSync(path.join(M0, "shopify.web.m0.toml")));
const placeholder = /client_id = "REPLACE_WITH_NEW_NILE_APP_CLIENT_ID"/.test(fs.readFileSync(path.join(ROOT, "shopify.app.nile-m0.toml"), "utf8"));
if (placeholder) {
  let out = ""; try { execFileSync(process.execPath, [path.join(M0, "dev.mjs"), "--store", SHOP], { cwd: ROOT, stdio: "pipe", timeout: 10000 }); } catch (e) { out = String(e.stderr); }
  ok("dev.mjs refuses to run while the client ID is the placeholder", /Client ID in shopify\.app\.nile-m0\.toml/.test(out) && !fs.existsSync(path.join(M0, "shopify.web.toml")), out.slice(0, 200));
}
ok("shopify.app.nile-m0.toml: only the nile-m0 web and an empty extension folder", /web_directories = \["nile-m0"\]/.test(toml) && /extension_directories = \["nile-m0\/extensions"\]/.test(toml) && fs.readdirSync(path.join(M0, "extensions")).every(f => f === ".gitkeep"));
const web = text.filter(([f]) => f.startsWith("nile-m0/web/"));
ok("frontend adds no cross-frame message listeners and sends no postMessage", !web.some(([, t]) => /addEventListener\(\s*['"]message['"]|onmessage\s*=|postMessage\(/.test(t)));
ok("no workers.dev / production or staging Worker address in M0 code", !text.some(([f, t]) => !f.includes("test/") && /workers\.dev|alreyada-delivery-api/.test(t)));
const wr = fs.readFileSync(path.join(M0, "wrangler.m0.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, ""); // config without comments
ok("local Worker config: no account_id, no routes, no cron", !/account_id|"routes"|"route"/.test(wr) && /"crons": \[\]/.test(wr));
const prodDiff = execFileSync("git", ["diff", "--stat", "HEAD", "--", "shopify.app.toml", "delivery-api/src", "delivery-api/migrations", "extensions"], { cwd: ROOT, encoding: "utf8" }).trim();
ok("production app config, Worker source, migrations and extensions unchanged", prodDiff === "", prodDiff);
ok("empty root files (y), shopify, type still present", ["(y)", "shopify", "type"].every(f => fs.existsSync(path.join(ROOT, f))));

console.log(`\n${pass} passed, ${fail} failed  (LOCAL checks; Shopify Dev Store items are tested separately by the owner)`);
process.exit(fail ? 1 : 0);
