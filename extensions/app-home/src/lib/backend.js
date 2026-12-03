// Which backend the App Home talks to. Pure functions (no globals) so they are
// unit-tested in delivery-api/test/preview-guards.test.mjs.
//
// Rule (fail closed): only the production Shopify app (Alreyada Operations, client ID
// below) may reach the production Worker. Any other app — the new "Nile App" preview
// app on a development store — gets the preview backend configured in
// preview-backend.js, and if none is configured it gets no backend at all.
// A local harness (Local Preview) sets its own address explicitly.

export const PRODUCTION_CLIENT_ID = '460e572f3a8fa90fd5a5885e4077c2f5';
export const PRODUCTION_WORKER_URL = 'https://alreyada-delivery-api.alreadydeliveryeg.workers.dev';

// Hosts a preview backend must never point at: the production and staging Workers.
const FORBIDDEN_PREVIEW_HOSTS = [
  'alreyada-delivery-api.alreadydeliveryeg.workers.dev',
  'alreyada-delivery-api-staging.alreadydeliveryeg.workers.dev',
];

// The `aud` claim of a Shopify session token is the app's client ID. The token is
// NOT verified here (the backend does that); this only routes the request.
export function tokenAudience(token) {
  try {
    const part = String(token || '').split('.')[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const json = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    const aud = JSON.parse(json).aud;
    return typeof aud === 'string' && aud ? aud : null;
  } catch {
    return null;
  }
}

export function validPreviewUrl(url) {
  try {
    const u = new URL(String(url || ''));
    const local = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return false;
    if (FORBIDDEN_PREVIEW_HOSTS.includes(u.hostname)) return false;
    return u.pathname === '/' && !u.search && !u.hash;
  } catch {
    return false;
  }
}

// Returns { url, mode } or { url: null, mode, error }.
//   override:   address set by a local harness (globalThis.__ALREYADA_API__)
//   audience:   client ID from the session token
//   previewUrl: NILE_PREVIEW_API from preview-backend.js ('' when not configured)
export function selectBackend({ override, audience, previewUrl }) {
  if (override) return { url: String(override).replace(/\/$/, ''), mode: 'local' };
  if (audience === PRODUCTION_CLIENT_ID) return { url: PRODUCTION_WORKER_URL, mode: 'production' };
  if (previewUrl && validPreviewUrl(previewUrl)) return { url: new URL(previewUrl).origin, mode: 'preview' };
  return {
    url: null,
    mode: 'preview',
    error: previewUrl
      ? 'The preview backend address is not allowed (it must be https and must not be the production or staging Worker).'
      : 'Preview backend is not configured. This Nile App preview uses demo data only: start the preview backend and set its address (see docs/NILE_PREVIEW_ENVIRONMENTS.md).',
  };
}
