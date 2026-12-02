// Environment guards: keep staging from ever acting as production.
// Pure functions (no I/O) so they can be unit-tested outside the Worker.

// The production Shopify app (Alreyada Operations). Production sets
// SHOPIFY_CLIENT_ID to this value in wrangler.jsonc; it is also the fallback.
export const PRODUCTION_SHOPIFY_CLIENT_ID = "460e572f3a8fa90fd5a5885e4077c2f5";

export const isStaging = env => String(env?.APP_ENV || "") === "staging";

// The Shopify client ID this Worker accepts session tokens for and uses in token
// exchange. Staging must have its own: if staging is configured with (or falls
// back to) the production client ID, null is returned, so every session token is
// refused and no token exchange is attempted.
export function shopifyClientId(env) {
  const configured = String(env?.SHOPIFY_CLIENT_ID || "").trim();
  if (isStaging(env)) {
    if (!configured || configured === PRODUCTION_SHOPIFY_CLIENT_ID) return null;
    return configured;
  }
  return configured || PRODUCTION_SHOPIFY_CLIENT_ID;
}

// Scheduled work (Shopify sync jobs + new-order poll). Off on staging unless
// ALLOW_STAGING_CRON = "1" is set on purpose; staging has no cron trigger anyway.
export function scheduledAllowed(env) {
  return !isStaging(env) || String(env?.ALLOW_STAGING_CRON || "") === "1";
}
