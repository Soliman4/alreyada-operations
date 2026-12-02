// SQL against the STAGING D1 only (alreyada-delivery-db-staging, --env staging).
// The database name is fixed here on purpose: this helper can never reach production.
//   node test/staging-sql.mjs "SELECT ..."        prints the rows as JSON
//   node test/staging-sql.mjs --file some.sql     runs a file
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const API_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER = path.join(API_DIR, "node_modules", "wrangler", "bin", "wrangler.js");
const DB = "alreyada-delivery-db-staging";
const BASE = [WRANGLER, "d1", "execute", DB, "--remote", "--env", "staging"];
const run = args => execFileSync(process.execPath, [...BASE, ...args], {
  cwd: API_DIR, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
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
  if (a === "--file") console.log(stagingSqlFile(path.resolve(b)).split("\n").filter(l => /rows|error|✘|success/i.test(l)).join("\n"));
  else console.log(JSON.stringify(stagingSql(a), null, 1));
}
