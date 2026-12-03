// SQL against the STAGING D1 only (alreyada-delivery-db-staging, --env staging).
// The database name is fixed here on purpose: this helper can never reach production.
//   node test/staging-sql.mjs "SELECT ..."        prints the rows as JSON
//   node test/staging-sql.mjs --file some.sql     runs a file
//   node test/staging-sql.mjs --check-config      prints the staging/production identity check
//
// Every call first checks, from wrangler.jsonc, that the staging database ID and
// Shopify client ID differ from production's (stagingConfig below).
//
// Dry run (no Cloudflare at all): STAGING_DRYRUN_STATE=<local D1 folder> sends the
// same SQL to a LOCAL database through test/wrangler.staging-local.jsonc instead.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const API_DIR = path.join(TEST_DIR, "..");
const WRANGLER = path.join(API_DIR, "node_modules", "wrangler", "bin", "wrangler.js");
const DB = "alreyada-delivery-db-staging";
const PROD_DB = "alreyada-delivery-db";
const DRYRUN = process.env.STAGING_DRYRUN_STATE || "";

// wrangler.jsonc with whole-line // comments removed (the file has no other kind).
export function stagingConfig() {
  const raw = fs.readFileSync(path.join(API_DIR, "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const c = JSON.parse(raw);
  const prodDb = (c.d1_databases || []).find(d => d.binding === "DB") || {};
  const st = c.env?.staging || {};
  const stDb = (st.d1_databases || []).find(d => d.binding === "DB") || {};
  const cfg = {
    accountId: c.account_id,
    prodDbName: prodDb.database_name, prodDbId: prodDb.database_id,
    stagingDbName: stDb.database_name, stagingDbId: stDb.database_id,
    prodClientId: c.vars?.SHOPIFY_CLIENT_ID, stagingClientId: st.vars?.SHOPIFY_CLIENT_ID,
    stagingWorker: st.name, stagingAppEnv: st.vars?.APP_ENV, stagingCrons: st.triggers?.crons,
  };
  const problems = [];
  if (cfg.stagingDbName !== DB) problems.push(`staging database name is ${cfg.stagingDbName}, expected ${DB}`);
  if (cfg.prodDbName !== PROD_DB) problems.push(`production database name is ${cfg.prodDbName}, expected ${PROD_DB}`);
  if (!cfg.stagingDbId || !cfg.prodDbId || cfg.stagingDbId === cfg.prodDbId) problems.push("staging and production database IDs are missing or equal");
  if (!cfg.stagingClientId || cfg.stagingClientId === cfg.prodClientId || cfg.stagingClientId === "460e572f3a8fa90fd5a5885e4077c2f5") problems.push("staging SHOPIFY_CLIENT_ID is missing or equals production");
  if (cfg.stagingWorker !== "alreyada-delivery-api-staging") problems.push(`staging Worker name is ${cfg.stagingWorker}`);
  if (cfg.stagingAppEnv !== "staging") problems.push("staging APP_ENV is not 'staging'");
  if (!Array.isArray(cfg.stagingCrons) || cfg.stagingCrons.length) problems.push("staging must have no cron triggers");
  if (problems.length) throw new Error(`Staging identity check failed: ${problems.join("; ")}`);
  return cfg;
}

function target() {
  stagingConfig(); // re-checked before every statement
  if (DRYRUN) return ["d1", "execute", "staging-dryrun-db", "--local", "--config", "wrangler.staging-local.jsonc", "--persist-to", DRYRUN];
  return ["d1", "execute", DB, "--remote", "--env", "staging"];
}
const run = args => execFileSync(process.execPath, [WRANGLER, ...target(), ...args], {
  cwd: DRYRUN ? TEST_DIR : API_DIR, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: "85516081e9ae3ee3563fea43be5034ac" },
});

export function stagingSql(query) {
  const parsed = JSON.parse(run(["--json", "--command", query]));
  return parsed[parsed.length - 1].results;
}
export function stagingSqlFile(file) {
  try { return run(["--file", file, "-y"]); }
  catch (e) {
    const msg = String(e.stderr || e.message).replace(/\x1B\[[0-9;]*m/g, "").split("\n").filter(l => /ERROR/.test(l)).join(" ");
    throw new Error(msg || "d1 execute failed");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [a, b] = process.argv.slice(2);
  if (a === "--check-config") {
    try { const c = stagingConfig(); console.log(JSON.stringify({ ok: true, ...c })); }
    catch (e) { console.log(JSON.stringify({ ok: false, error: e.message })); process.exit(1); }
  } else if (a === "--file") console.log(stagingSqlFile(path.resolve(b)).split("\n").filter(l => /rows|error|✘|success/i.test(l)).join("\n"));
  else console.log(JSON.stringify(stagingSql(a), null, 1));
}
