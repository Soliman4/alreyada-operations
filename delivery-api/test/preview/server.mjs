// Local Preview of the EXISTING app's App Home (the real built bundle from
// `shopify app build`) against the STAGING Worker with synthetic fixtures.
// Never talks to production: the page pins the API to the staging Worker.
//
//   npx shopify app build                      (repo root; builds extensions/app-home/dist)
//   STAGING_SIGNING_KEY_FILE=... node delivery-api/test/preview/server.mjs
//   open http://127.0.0.1:8800/employees?as=admin&lang=en
//
// The staging-only test signing key stays in this Node process; the browser only
// receives short-lived tokens for the fake fixture shop (fixture staff 9001–9009).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { stagingConfig } from "../staging-sql.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const BUNDLE = path.join(DIR, "..", "..", "..", "extensions", "app-home", "dist", "app-home.js");
const STAGING = "https://alreyada-delivery-api-staging.alreadydeliveryeg.workers.dev";
const SHOP = "nile-staging-fixture.myshopify.com";
// Audience = the staging Worker's own SHOPIFY_CLIENT_ID (never production's);
// stagingConfig() stops here if staging and production are not separate.
const AUD = stagingConfig().stagingClientId;
const USERS = { admin: "9001", supervisor: "9002", sales: "9003", warehouse: "9004", branch: "9005", shipping: "9006", driver: "9007", suspended: "9008", roletest: "9009" };
const KEY = fs.readFileSync(process.env.STAGING_SIGNING_KEY_FILE, "utf8").trim();
const PORT = Number(process.env.PORT || 8800);

const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(sub) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ iss: `https://${SHOP}/admin`, dest: `https://${SHOP}`, aud: AUD, sub, exp: now + 300, nbf: now - 5 });
  return `${h}.${p}.${crypto.createHmac("sha256", KEY).update(`${h}.${p}`).digest("base64url")}`;
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Alreyada Operations · Local Preview (staging)</title>
<script src="https://cdn.shopify.com/shopifycloud/polaris.js"></script>
<style>body{margin:0;background:#f1f1f1} #preview-banner{font:13px system-ui;background:#ffe9a8;padding:6px 12px;border-bottom:1px solid #e0c060}</style>
</head><body>
<div id="preview-banner">LOCAL PREVIEW · staging Worker · synthetic test data · not Shopify Admin</div>
<script>
  const params = new URLSearchParams(location.search);
  const as = params.get('as') || 'admin';
  try { localStorage.setItem('alreyada.lang', params.get('lang') === 'ar' ? 'ar' : 'en'); } catch (e) {}
  globalThis.__ALREYADA_API__ = ${JSON.stringify(STAGING)};
  globalThis.__toasts = [];
  globalThis.shopify = {
    auth: { idToken: async () => (await (await fetch('/__token?as=' + encodeURIComponent(as))).json()).token },
    toast: { show: (msg, opts) => { globalThis.__toasts.push({ msg, opts }); console.log('[toast]', msg); } },
    extend: (target, fn) => { const banner = document.getElementById('preview-banner'); fn(); if (banner && !document.body.contains(banner)) document.body.prepend(banner); },
  };
</script>
<script src="/app-home.js"></script>
</body></html>`;

http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === "/__token") {
    const sub = USERS[url.searchParams.get("as")];
    if (!sub) { res.writeHead(400); return res.end("unknown fixture user"); }
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ token: token(sub) }));
  }
  if (url.pathname === "/app-home.js") {
    if (!fs.existsSync(BUNDLE)) { res.writeHead(500); return res.end("Run `npx shopify app build` first"); }
    res.setHeader("Content-Type", "text/javascript; charset=utf-8");
    return res.end(fs.readFileSync(BUNDLE));
  }
  if (url.pathname.endsWith(".map")) { res.writeHead(404); return res.end(); }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(PAGE);
}).listen(PORT, "127.0.0.1", () => console.log(`Local Preview on http://127.0.0.1:${PORT} (staging Worker, fixture shop)`));
