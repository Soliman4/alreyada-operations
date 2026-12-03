// Sets (or clears) the MOCK preview backend address used by the Nile App development
// preview inside Shopify Admin: writes extensions/app-home/src/lib/preview-backend.js.
//
//   node test/preview/local-demo/set-preview-backend.mjs https://<your-tunnel-host>
//   node test/preview/local-demo/set-preview-backend.mjs --clear     (before committing)
//
// Refuses the production and staging Workers and anything that is not https.
// The production Alreyada Operations app ignores this address (see backend.js).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validPreviewUrl } from "../../../../extensions/app-home/src/lib/backend.js";

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "extensions", "app-home", "src", "lib", "preview-backend.js");
const arg = process.argv[2] || "";
const clear = arg === "--clear";
const url = clear ? "" : arg.replace(/\/+$/, "") + "/";
if (!clear && !validPreviewUrl(url)) {
  console.error("Refused: give the https address of the preview backend tunnel (not the production or staging Worker), e.g. https://example.trycloudflare.com");
  process.exit(1);
}
const value = clear ? "" : new URL(url).origin;
const src = fs.readFileSync(FILE, "utf8");
const next = src.replace(/export const NILE_PREVIEW_API = '[^']*';/, `export const NILE_PREVIEW_API = '${value}';`);
if (next === src && !src.includes(`NILE_PREVIEW_API = '${value}'`)) { console.error("Could not find NILE_PREVIEW_API in " + FILE); process.exit(1); }
fs.writeFileSync(FILE, next);
console.log(clear ? "Preview backend address cleared." : `Preview backend address set to ${value}. shopify app dev rebuilds the extension automatically.`);
