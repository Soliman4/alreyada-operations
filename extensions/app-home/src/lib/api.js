// Shared Worker API client. Every request carries a fresh Shopify session token.
// The local preview harness sets globalThis.__ALREYADA_API__; production never does.
export const WORKER_URL = (typeof globalThis !== 'undefined' && globalThis.__ALREYADA_API__) ||
  'https://alreyada-delivery-api.alreadydeliveryeg.workers.dev';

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
  const response = await fetch(`${WORKER_URL}${path}${qs}`, {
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
      try {
        await fetch(`${WORKER_URL}/api/auth/token-exchange`, {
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
