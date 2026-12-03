// Nile App M0: session-token verification and iframe security headers.
// Pure functions (no I/O) — unit-tested in nile-m0/test/m0.test.mjs.
//
// Session tokens are the JWTs Shopify App Bridge issues (shopify.idToken()) and, on the
// first load of an embedded app, passes as the `id_token` query parameter. They are
// HS256-signed with the app's client secret. Shop and user are taken ONLY from a verified
// token, never from URL parameters.
import crypto from "node:crypto";

// The production app (Alreyada Operations / alreyada-checkout-app). M0 must never use it.
export const PRODUCTION_CLIENT_ID = "460e572f3a8fa90fd5a5885e4077c2f5";
export const ADMIN_ORIGIN = "https://admin.shopify.com";

const SHOP_RE = /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/;
export const validShopDomain = s => typeof s === "string" && SHOP_RE.test(s);

const b64urlJson = part => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

// Returns { ok: true, shop, user, claims } or { ok: false, reason }.
// `reason` is a short code, safe to log; the token itself is never logged.
export function verifySessionToken(token, { apiKey, apiSecret, shop, nowSec = Math.floor(Date.now() / 1000), leewaySec = 5 }) {
  if (!apiKey || !apiSecret || !validShopDomain(shop)) return { ok: false, reason: "server_not_configured" };
  if (!token || typeof token !== "string") return { ok: false, reason: "missing" };
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some(p => !/^[A-Za-z0-9_-]+$/.test(p))) return { ok: false, reason: "malformed" };
  let header, claims;
  try { header = b64urlJson(parts[0]); claims = b64urlJson(parts[1]); } catch { return { ok: false, reason: "malformed" }; }
  if (header?.alg !== "HS256") return { ok: false, reason: "algorithm" };

  const expected = crypto.createHmac("sha256", apiSecret).update(`${parts[0]}.${parts[1]}`).digest();
  const given = Buffer.from(parts[2], "base64url");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return { ok: false, reason: "signature" };

  if (typeof claims.exp !== "number" || claims.exp <= nowSec) return { ok: false, reason: "expired" };
  if (typeof claims.nbf === "number" && claims.nbf > nowSec + leewaySec) return { ok: false, reason: "not_yet_valid" };
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(apiKey)) return { ok: false, reason: "audience" };
  if (aud.includes(PRODUCTION_CLIENT_ID)) return { ok: false, reason: "audience" };

  let iss, dest;
  try { iss = new URL(claims.iss); dest = new URL(claims.dest); } catch { return { ok: false, reason: "issuer" }; }
  if (iss.protocol !== "https:" || dest.protocol !== "https:" || iss.hostname !== dest.hostname || iss.pathname !== "/admin") return { ok: false, reason: "issuer" };
  const tokenShop = dest.hostname.toLowerCase();
  if (!validShopDomain(tokenShop)) return { ok: false, reason: "issuer" };
  if (tokenShop !== shop) return { ok: false, reason: "shop" };
  if (!claims.sub || !/^\d+$/.test(String(claims.sub))) return { ok: false, reason: "subject" };

  return { ok: true, shop: tokenShop, user: String(claims.sub), claims };
}

// Content-Security-Policy for every HTML response.
//   shop = verified/pinned shop → framing allowed only by that shop's Admin and admin.shopify.com
//   shop = null                 → framing refused everywhere ('none')
// Scripts: only this origin and Shopify's CDN (App Bridge). No inline scripts.
export function htmlCsp(shop) {
  const ancestors = shop && validShopDomain(shop) ? `https://${shop} ${ADMIN_ORIGIN}` : "'none'";
  return [
    "default-src 'self'",
    "script-src 'self' https://cdn.shopify.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://cdn.shopify.com",
    "font-src 'self'",
    "connect-src 'self' https://*.shopify.com https://*.shopifysvc.com https://*.shopifycloud.com",
    "frame-src https://*.shopify.com",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    `frame-ancestors ${ancestors}`,
  ].join("; ");
}

export const securityHeaders = shop => ({
  "Content-Security-Policy": htmlCsp(shop),
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Cache-Control": "no-store",
});

// Short, non-reversible label for logs (never log the user id or token itself).
export const logId = v => crypto.createHash("sha256").update(String(v)).digest("hex").slice(0, 8);
