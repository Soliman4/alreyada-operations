// Regression runner: fresh local D1 (all migrations + seed), mock Shopify on :8798,
// the real Worker on :8799 (wrangler dev --local), then every suite in order.
// Local only: it never reads or writes production.
//   npm test                 all suites
//   npm test -- phase1       one suite (acceptance | enhancements | phase1 | nile010 | nile011 | env-guards | preview-guards)
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import fs from "node:fs";
import path from "node:path";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const API_DIR = path.join(TEST_DIR, "..");
const WRANGLER = path.join(API_DIR, "node_modules", "wrangler", "bin", "wrangler.js");
const SUITES = ["acceptance", "enhancements", "phase1", "nile010", "nile011", "env-guards", "preview-guards"];
const only = process.argv.slice(2).filter(a => SUITES.includes(a));
const state = path.join(".state", `run-${Date.now()}`);

if (!fs.existsSync(WRANGLER)) {
  console.error("wrangler is not installed: run `npm install` in delivery-api first.");
  process.exit(2);
}

// Test-only values. They are not secrets and only work against the local mock.
fs.writeFileSync(path.join(TEST_DIR, ".dev.vars"), [
  "SHOPIFY_API_SECRET=local-test-secret-only",
  "TOKEN_ENCRYPTION_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
  "ALLOW_TEST_MOCK=1",
  "TEST_SHOPIFY_MOCK_URL=http://127.0.0.1:8798",
  "",
].join("\n"));

const wrangler = (...args) => execFileSync(process.execPath, [WRANGLER, ...args], { cwd: TEST_DIR, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

// Database in the same order production received it. order_assignments existed in
// production before the migrations; seed.sql is fake test staff.
const migrations = fs.readdirSync(path.join(API_DIR, "migrations")).filter(f => /^0\d\d_.*\.sql$/.test(f)).sort();
const files = [
  path.join(API_DIR, "schema.sql"),
  path.join(API_DIR, "migrations", "alreyada-fulfillment-migration-001.sql"),
  ...migrations.filter(f => f < "005").map(f => path.join(API_DIR, "migrations", f)),
  path.join(TEST_DIR, "schema", "order_assignments.sql"),
  ...migrations.filter(f => f >= "005" && f < "007").map(f => path.join(API_DIR, "migrations", f)),
  path.join(TEST_DIR, "schema", "seed.sql"),
  ...migrations.filter(f => f >= "007").map(f => path.join(API_DIR, "migrations", f)),
];
for (const file of files) {
  try {
    wrangler("d1", "execute", "localtest-db", "--local", "--config", "wrangler.test.jsonc", "--persist-to", state, "--file", file, "-y");
  } catch (error) {
    console.error(`Schema step failed: ${path.basename(file)}\n${String(error.stdout || error.message).slice(-800)}`);
    process.exit(2);
  }
}
console.log(`Local database ready (${files.length} files, state ${state})`);

const children = [];
const stopAll = () => { for (const c of children) { try { c.kill(); } catch { /* ignore */ } } };
process.on("exit", stopAll);
process.on("SIGINT", () => { stopAll(); process.exit(130); });

children.push(spawn(process.execPath, [path.join(TEST_DIR, "shopify-mock.mjs")], { stdio: "ignore" }));
const dev = spawn(process.execPath, [WRANGLER, "dev", "--local", "--config", "wrangler.test.jsonc", "--persist-to", state, "--port", "8799", "--ip", "127.0.0.1", "--test-scheduled"], { cwd: TEST_DIR, stdio: ["ignore", "pipe", "pipe"] });
children.push(dev);
let devLog = "";
dev.stdout.on("data", d => { devLog += d; });
dev.stderr.on("data", d => { devLog += d; });

async function waitFor(url, method = "GET") {
  for (let i = 0; i < 90; i++) {
    try { const r = await fetch(url, { method }); if (r.ok) return true; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 1000));
  }
  return false;
}
if (!(await waitFor("http://127.0.0.1:8798/__stock", "POST")) || !(await waitFor("http://127.0.0.1:8799/health"))) {
  console.error("Local services did not start.\n" + devLog.slice(-1500));
  process.exit(2);
}

const results = [];
for (const suite of only.length ? only : SUITES) {
  const r = await new Promise(resolve => {
    const p = spawn(process.execPath, ["--import", pathToFileURL(path.join(TEST_DIR, "fetch-retry.mjs")).href, path.join(TEST_DIR, `${suite}.test.mjs`)], { cwd: TEST_DIR, env: { ...process.env, STATE: state }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", d => { out += d; });
    p.stderr.on("data", d => { out += d; });
    p.on("close", code => resolve({ suite, code, out }));
  });
  const fails = r.out.split("\n").filter(l => l.startsWith("FAIL"));
  const summary = r.out.split("\n").reverse().find(l => /passed/.test(l)) || "(no summary)";
  console.log(`${r.code === 0 ? "PASS" : "FAIL"}  ${suite}: ${summary.trim()}`);
  for (const f of fails.slice(0, 15)) console.log("   " + f.slice(0, 300));
  results.push(r.code === 0);
}
stopAll();
process.exit(results.every(Boolean) ? 0 : 1);
