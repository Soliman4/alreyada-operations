// Nile App M0 launcher. Runs `shopify app dev` for the NEW Nile App only.
//   node nile-m0/dev.mjs --store <your-dev-store>.myshopify.com
// It refuses to run with the placeholder or the production client ID, writes
// nile-m0/shopify.web.toml for the duration of the run (from shopify.web.m0.toml) and
// removes it again on exit, so other app configs never see the M0 web process.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validShopDomain, PRODUCTION_CLIENT_ID } from "./lib/security.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(DIR, "..");
const die = m => { console.error(`\n[nile-m0] STOPPED: ${m}\n`); process.exit(1); };

const i = process.argv.indexOf("--store");
const store = String(i > 0 ? process.argv[i + 1] || "" : "").trim().toLowerCase();
if (!validShopDomain(store)) die("give your development store:  node nile-m0/dev.mjs --store <name>.myshopify.com");

const toml = fs.readFileSync(path.join(ROOT, "shopify.app.nile-m0.toml"), "utf8");
const clientId = (toml.match(/^client_id\s*=\s*"([^"]*)"/m) || [])[1] || "";
if (!clientId || clientId.startsWith("REPLACE_WITH")) die("put the new Nile App's Client ID in shopify.app.nile-m0.toml first (Dev Dashboard → Nile App → Settings).");
if (clientId === PRODUCTION_CLIENT_ID) die("shopify.app.nile-m0.toml has the production Alreyada Operations client ID. Use the NEW Nile App only.");

const webToml = path.join(DIR, "shopify.web.toml");
fs.copyFileSync(path.join(DIR, "shopify.web.m0.toml"), webToml);
fs.mkdirSync(path.join(DIR, ".state"), { recursive: true });
fs.writeFileSync(path.join(DIR, ".state", "dev-shop"), store); // read by server.mjs if NILE_M0_SHOP is not passed through
const cleanup = () => { try { fs.rmSync(webToml, { force: true }); } catch { /* ignore */ } };
process.on("exit", cleanup);

console.log(`[nile-m0] shopify app dev --config nile-m0 --store ${store}`);
const child = spawn("shopify", ["app", "dev", "--config", "nile-m0", "--store", store], {
  cwd: ROOT, stdio: "inherit", shell: process.platform === "win32", env: { ...process.env, NILE_M0_SHOP: store },
});
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { try { child.kill(s); } catch { /* ignore */ } });
child.on("error", e => { cleanup(); die(e.code === "ENOENT" ? "Shopify CLI not found. Install it:  npm install -g @shopify/cli@latest" : e.message); });
child.on("exit", code => { cleanup(); process.exit(code ?? 0); });
