// Unit checks for the Nile App preview isolation (no Worker, no database):
//   * extensions/app-home/src/lib/backend.js picks the backend fail-closed;
//   * the committed preview backend address is empty;
//   * the preview app config is a separate app with only the App Home extension.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { selectBackend, tokenAudience, validPreviewUrl, PRODUCTION_CLIENT_ID, PRODUCTION_WORKER_URL } from "../../extensions/app-home/src/lib/backend.js";
import { PRODUCTION_SHOPIFY_CLIENT_ID } from "../src/env-guards.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
let pass = 0, fail = 0;
const check = (name, cond, extra) => { if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, JSON.stringify(extra)); } };
const jwt = payload => `x.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.y`;
const STAGING = "https://alreyada-delivery-api-staging.alreadydeliveryeg.workers.dev";

check("UI and Worker agree on the production client ID", PRODUCTION_CLIENT_ID === PRODUCTION_SHOPIFY_CLIENT_ID);
check("Token audience is read from the session token", tokenAudience(jwt({ aud: "abc" })) === "abc");
check("Malformed token has no audience", tokenAudience("nonsense") === null && tokenAudience("") === null);

let b = selectBackend({ audience: PRODUCTION_CLIENT_ID, previewUrl: "" });
check("Production app → production Worker (unchanged behaviour)", b.url === PRODUCTION_WORKER_URL && b.mode === "production", b);
b = selectBackend({ audience: PRODUCTION_CLIENT_ID, previewUrl: "https://preview.example.com" });
check("Production app ignores any preview address", b.url === PRODUCTION_WORKER_URL, b);
b = selectBackend({ audience: "new-nile-app", previewUrl: "" });
check("Preview app without a preview backend → no backend at all (fail closed)", b.url === null && b.mode === "preview" && !!b.error, b);
b = selectBackend({ audience: null, previewUrl: "" });
check("Unreadable token → no backend (never production)", b.url === null, b);
b = selectBackend({ audience: "new-nile-app", previewUrl: "https://abc.trycloudflare.com" });
check("Preview app → the configured preview backend", b.url === "https://abc.trycloudflare.com" && b.mode === "preview", b);
b = selectBackend({ audience: "new-nile-app", previewUrl: PRODUCTION_WORKER_URL });
check("Preview app can never be pointed at the production Worker", b.url === null, b);
b = selectBackend({ audience: "new-nile-app", previewUrl: STAGING });
check("Preview app can never be pointed at the staging Worker", b.url === null, b);
check("Preview address must be https (except 127.0.0.1)", !validPreviewUrl("http://example.com") && validPreviewUrl("http://127.0.0.1:8800") && validPreviewUrl("https://example.com"));
b = selectBackend({ override: "http://127.0.0.1:8800", audience: "nile-local-demo" });
check("Local harness address is used for Local Preview", b.url === "http://127.0.0.1:8800" && b.mode === "local", b);

const previewSrc = fs.readFileSync(path.join(ROOT, "extensions", "app-home", "src", "lib", "preview-backend.js"), "utf8");
check("Committed preview backend address is empty (run set-preview-backend.mjs --clear)", /NILE_PREVIEW_API = '';/.test(previewSrc));

const toml = fs.readFileSync(path.join(ROOT, "shopify.app.nile-preview.toml"), "utf8");
const clientId = (toml.match(/^client_id\s*=\s*"([^"]*)"/m) || [])[1];
check("Preview app config exists with its own client ID (not the production app)", !!clientId && clientId !== PRODUCTION_CLIENT_ID, clientId);
check("Preview app is named Nile App", /^name\s*=\s*"Nile App"/m.test(toml));
check("Preview app includes only the App Home extension", /^extension_directories\s*=\s*\[\s*"extensions\/app-home"\s*\]/m.test(toml));
check("Preview app has no webhook subscriptions and no Worker URLs", !/subscriptions|workers\.dev/.test(toml.replace(/^#.*$/gm, "")));
check("Preview app requests no Admin API scopes", /^scopes\s*=\s*""/m.test(toml));
const prodToml = fs.readFileSync(path.join(ROOT, "shopify.app.toml"), "utf8");
check("Production app config is unchanged (its own client ID)", prodToml.includes(`client_id = "${PRODUCTION_CLIENT_ID}"`));

console.log(`\nPREVIEW GUARDS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
