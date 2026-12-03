// Unit checks for src/env-guards.js (no Worker, no database).
import { shopifyClientId, scheduledAllowed, PRODUCTION_SHOPIFY_CLIENT_ID as PROD } from "../src/env-guards.js";

let pass = 0, fail = 0;
const check = (name, cond, extra) => { if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, JSON.stringify(extra)); } };

check("Production: configured client ID is used", shopifyClientId({ SHOPIFY_CLIENT_ID: PROD }) === PROD);
check("Production: falls back to the production client ID if unset", shopifyClientId({}) === PROD);
check("Staging: its own client ID is used", shopifyClientId({ APP_ENV: "staging", SHOPIFY_CLIENT_ID: "staging-app" }) === "staging-app");
check("Staging: the production client ID is refused (null)", shopifyClientId({ APP_ENV: "staging", SHOPIFY_CLIENT_ID: PROD }) === null);
check("Staging: no client ID configured is refused (null, no production fallback)", shopifyClientId({ APP_ENV: "staging" }) === null);
check("Scheduled work runs in production", scheduledAllowed({}) === true && scheduledAllowed({ APP_ENV: "production" }) === true);
check("Scheduled work is skipped on staging", scheduledAllowed({ APP_ENV: "staging" }) === false);
check("Staging cron only with an explicit ALLOW_STAGING_CRON=1", scheduledAllowed({ APP_ENV: "staging", ALLOW_STAGING_CRON: "1" }) === true
  && scheduledAllowed({ APP_ENV: "staging", ALLOW_STAGING_CRON: "true" }) === false);

console.log(`\nENV GUARDS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
