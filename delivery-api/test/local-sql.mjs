// Runs a read/write SQL statement against the LOCAL test D1 database only
// (`wrangler d1 execute --local` with the test config). Never touches production.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const WRANGLER = path.join(TEST_DIR, "..", "node_modules", "wrangler", "bin", "wrangler.js");

export function localSql(state, query) {
  if (!state) throw new Error("STATE (local D1 state folder) is not set");
  const out = execFileSync(process.execPath, [
    WRANGLER, "d1", "execute", "localtest-db", "--local", "--config", "wrangler.test.jsonc",
    "--persist-to", state, "--json", "--command", query,
  ], { cwd: TEST_DIR, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const parsed = JSON.parse(out);
  return parsed[parsed.length - 1].results;
}

// Runs a whole .sql file against the LOCAL test D1 (used to test rollback scripts).
export function localSqlFile(state, file) {
  if (!state) throw new Error("STATE (local D1 state folder) is not set");
  return execFileSync(process.execPath, [
    WRANGLER, "d1", "execute", "localtest-db", "--local", "--config", "wrangler.test.jsonc",
    "--persist-to", state, "--file", file, "-y",
  ], { cwd: TEST_DIR, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
