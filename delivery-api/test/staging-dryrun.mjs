// LOCAL dry run of the staging release of 011. Nothing remote: a local D1 built to
// the staging state (migrations 001–010 + d1_migrations rows + staging fixtures), the
// real Worker configured like staging (wrangler.staging-local.jsonc), and the real
// staging-verify.mjs pointed at it. Sequence = staging-011.ps1:
//   identity check → verify post010 → migrations list (only 011) → migrations apply
//   → verify post011 → rollback-011 → list (only 011 again) → apply again → verify post011
//   → scheduled trigger does nothing on staging.
//   node test/staging-dryrun.mjs
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const API_DIR = path.join(TEST_DIR, "..");
const WRANGLER = path.join(API_DIR, "node_modules", "wrangler", "bin", "wrangler.js");
const STATE = path.join(TEST_DIR, ".state", `staging-dryrun-${Date.now()}`);
const PORT = 8801;
fs.mkdirSync(STATE, { recursive: true });
const KEYFILE = path.join(STATE, "dryrun-signing-key.txt");
const VARS = path.join(STATE, "dryrun.vars");
fs.writeFileSync(KEYFILE, crypto.randomBytes(24).toString("hex"));   // throwaway, local only
fs.writeFileSync(VARS, `SHOPIFY_API_SECRET=${fs.readFileSync(KEYFILE, "utf8")}\nTOKEN_ENCRYPTION_KEY=${Buffer.alloc(32).toString("base64")}\n`);

const strip = s => String(s).replace(/\x1B\[[0-9;]*m/g, "");
const w = (...args) => strip(execFileSync(process.execPath, [WRANGLER, ...args], { cwd: TEST_DIR, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], input: "" }));
const local = ["--local", "--config", "wrangler.staging-local.jsonc", "--persist-to", STATE];
const exec = file => w("d1", "execute", "staging-dryrun-db", ...local, "--file", file, "-y");
let pass = 0, fail = 0;
const check = (name, cond, extra) => { if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, String(extra ?? "").slice(0, 600)); } };
const pending = () => {
  const out = w("d1", "migrations", "list", "staging-dryrun-db", ...local);
  if (/No migrations to apply/.test(out)) return [];
  return [...out.matchAll(/│\s*([^│\s][^│]*?)\s*│/g)].map(m => m[1]).filter(n => n !== "Name");
};

// 1. Local database in the staging state (001–010 applied, names recorded, fixtures).
const M = f => path.join(API_DIR, "migrations", f);
for (const f of [path.join(API_DIR, "schema.sql"), M("alreyada-fulfillment-migration-001.sql"), M("002_shopify_tokens.sql"), M("003_local_delivery_routes.sql"),
  M("004_sales_workflow.sql"), path.join(TEST_DIR, "schema", "order_assignments.sql"), M("005_sales_customer_contact.sql"), M("006_fulfillment_engine.sql"),
  M("007_shared_calendar_booking_type.sql"), M("008_locations_sync_and_delivery_fulfillment.sql"), M("009_order_confirmation.sql"), M("010_nile_roles_permissions.sql")]) exec(f);
const names = fs.readdirSync(path.join(API_DIR, "migrations")).filter(f => f.endsWith(".sql") && f !== "011_nile_p1_holidays_approvals.sql");
w("d1", "execute", "staging-dryrun-db", ...local, "--command",
  `CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL); ${names.map(n => `INSERT OR IGNORE INTO d1_migrations (name) VALUES ('${n}');`).join(" ")}`);
exec(path.join(TEST_DIR, "schema", "staging-fixtures.sql"));
console.log(`Local staging-like database ready (${STATE})`);

// 2. The real Worker, configured like staging.
const dev = spawn(process.execPath, [WRANGLER, "dev", "--local", "--config", "wrangler.staging-local.jsonc", "--persist-to", STATE, "--env-file", VARS,
  "--port", String(PORT), "--ip", "127.0.0.1", "--test-scheduled"], { cwd: TEST_DIR, stdio: ["ignore", "pipe", "pipe"] });
let devLog = ""; dev.stdout.on("data", d => { devLog += d; }); dev.stderr.on("data", d => { devLog += d; });
const stop = () => { try { dev.kill(); } catch { /* ignore */ } };
process.on("exit", stop);
let up = false;
for (let i = 0; i < 90 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${PORT}/health`)).ok; } catch { /* starting */ } if (!up) await new Promise(r => setTimeout(r, 1000)); }
if (!up) { console.error("Worker did not start\n" + strip(devLog).slice(-1500)); process.exit(2); }

const env = { ...process.env, STAGING_DRYRUN_STATE: STATE, STAGING_VERIFY_BASE: `http://127.0.0.1:${PORT}`, STAGING_SIGNING_KEY_FILE: KEYFILE };
const verify = mode => new Promise(res => {
  const p = spawn(process.execPath, [path.join(TEST_DIR, "staging-verify.mjs"), mode], { cwd: TEST_DIR, env, stdio: ["ignore", "pipe", "pipe"] });
  let out = ""; p.stdout.on("data", d => { out += d; }); p.stderr.on("data", d => { out += d; });
  p.on("close", code => res({ code, out }));
});
const show = (label, v) => {
  const summary = v.out.split("\n").reverse().find(l => /passed/.test(l)) || "(no summary)";
  console.log(`   ${label}: ${summary.trim()}`);
  for (const l of v.out.split("\n").filter(l => l.startsWith("FAIL"))) console.log("     " + l.slice(0, 300));
};

// 3. The staging sequence.
const id = JSON.parse(execFileSync(process.execPath, [path.join(TEST_DIR, "staging-sql.mjs"), "--check-config"], { encoding: "utf8" }));
check("Identity check: staging DB and client ID differ from production; staging has no cron", id.ok && id.stagingDbId !== id.prodDbId && id.stagingClientId !== id.prodClientId && id.stagingCrons.length === 0, JSON.stringify(id));
let v = await verify("post010"); show("verify post010 (before 011)", v);
check("Before 011: verify post010 passes on the staging-configured Worker", v.code === 0);
check("Before 011: the only pending migration is 011", JSON.stringify(pending()) === '["011_nile_p1_holidays_approvals.sql"]', JSON.stringify(pending()));
let out = w("d1", "migrations", "apply", "staging-dryrun-db", ...local);
check("wrangler d1 migrations apply ran exactly 011", /011_nile_p1_holidays_approvals\.sql\s*│\s*✅/.test(out) && (out.match(/✅/g) || []).length === 1, out.slice(-500));
check("After apply: nothing pending", pending().length === 0, JSON.stringify(pending()));
v = await verify("post011"); show("verify post011", v);
check("After 011: verify post011 passes (P0 + P1 checks)", v.code === 0);
exec(path.join(API_DIR, "ops", "rollback-011.sql"));
check("Rollback 011: 011 is pending again and nothing else", JSON.stringify(pending()) === '["011_nile_p1_holidays_approvals.sql"]', JSON.stringify(pending()));
out = w("d1", "migrations", "apply", "staging-dryrun-db", ...local);
check("Re-apply 011 with migrations apply", /011_nile_p1_holidays_approvals\.sql\s*│\s*✅/.test(out) && pending().length === 0, out.slice(-300));
v = await verify("post011"); show("verify post011 (after rollback + re-apply)", v);
check("After re-apply: verify post011 passes again", v.code === 0);

// 4. Scheduled handler is a no-op on staging (env-guards): add a live sync job and fire cron.
w("d1", "execute", "staging-dryrun-db", ...local, "--command",
  "INSERT INTO order_sync_jobs (shop_domain, shopify_order_id, channel, mode, status, desired_json) VALUES ('nile-staging-fixture.myshopify.com','gid://shopify/Order/990002','shopify_tags','live','pending','{}')");
const jobsBefore = w("d1", "execute", "staging-dryrun-db", ...local, "--json", "--command", "SELECT status, attempts, updated_at FROM order_sync_jobs WHERE shopify_order_id='gid://shopify/Order/990002'");
await fetch(`http://127.0.0.1:${PORT}/__scheduled?cron=*/5+*+*+*+*`);
await new Promise(r => setTimeout(r, 2000));
const jobsAfter = w("d1", "execute", "staging-dryrun-db", ...local, "--json", "--command", "SELECT status, attempts, updated_at FROM order_sync_jobs WHERE shopify_order_id='gid://shopify/Order/990002'");
const pick = s => JSON.stringify(JSON.parse(s).at(-1).results);
check("Cron on staging: a live Shopify sync job is not touched (scheduled work skipped)", pick(jobsBefore) === pick(jobsAfter) && /"attempts":0/.test(pick(jobsAfter)), `${pick(jobsBefore)} → ${pick(jobsAfter)}`);

stop();
console.log(`\nSTAGING DRY RUN: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
