// Shared Worker API client. Every request carries a fresh Shopify session token.
// The backend is chosen per request by backend.js (fail closed): the production Worker
// only for the production app's tokens; a preview app gets the mock preview backend or
// nothing. A local harness sets globalThis.__ALREYADA_API__; production never does.
import { selectBackend, tokenAudience } from './backend.js';
import { NILE_PREVIEW_API } from './preview-backend.js';

export function backendFor(token) {
  return selectBackend({
    override: typeof globalThis !== 'undefined' ? globalThis.__ALREYADA_API__ : undefined,
    audience: tokenAudience(token),
    previewUrl: NILE_PREVIEW_API,
  });
}

// For the preview banner: which backend this session uses (no request is made).
export async function backendInfo() {
  return backendFor(await sessionToken());
}

function backendUrl(token) {
  const b = backendFor(token);
  if (!b.url) throw new ApiError(b.error, 0, { code: 'preview_backend_not_configured' });
  return b.url;
}

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.code = body?.code || null;
    this.body = body || null;
  }
}

export async function sessionToken() {
  const token = await shopify.auth.idToken();
  if (!token) throw new Error('Shopify authentication token was not returned.');
  return token;
}

// A fresh Idempotency-Key per user action: a retry of the same action (network
// blip, double tap) is answered from the Worker's stored result, never twice.
export const newIdempotencyKey = () => {
  try { return `ui-${crypto.randomUUID()}`; } catch { return `ui-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`; }
};

export async function api(path, { method = 'GET', body, query, idempotencyKey } = {}) {
  const token = await sessionToken();
  const qs = query ? `?${new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== ''))}` : '';
  const response = await fetch(`${backendUrl(token)}${path}${qs}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let result = null;
  try { result = await response.json(); } catch { /* non-JSON */ }
  if (!response.ok || !result?.success) {
    throw new ApiError(result?.error || `Request failed (${response.status})`, response.status, result);
  }
  return result;
}

export const post = (path, body, opts = {}) => api(path, { method: 'POST', body, ...opts });

// Numeric id <-> Shopify gid for order URLs.
export const orderGid = id => (String(id).startsWith('gid://') ? String(id) : `gid://shopify/Order/${id}`);
export const orderNumericId = gid => String(gid || '').split('/').pop();

// Shopify web components may pass an event or the value itself.
export function readValue(event) {
  if (typeof event === 'string' || typeof event === 'number') return String(event);
  return event?.currentTarget?.value ?? event?.target?.value ?? event?.detail?.value ?? '';
}

export function readChecked(event) {
  if (typeof event === 'boolean') return event;
  return event?.currentTarget?.checked ?? event?.target?.checked ?? event?.detail?.checked ?? false;
}

// Current employee profile + permissions (cached per page load).
let mePromise = null;
export function loadMe(force = false) {
  if (!mePromise || force) {
    mePromise = (async () => {
      const token = await sessionToken();
      // Keep the offline token fresh and capture the employee's name (never blocks).
      const base = backendUrl(token);
      try {
        await fetch(`${base}/api/auth/token-exchange`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        });
      } catch (error) {
        console.error('Token exchange failed; continuing', error);
      }
      return api('/api/me');
    })().catch(error => { mePromise = null; throw error; });
  }
  return mePromise;
}
