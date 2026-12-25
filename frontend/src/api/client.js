// The single fetch client every page imports from. No demo-data
// fallback exists in this project (unlike the prior prototype) — per
// the master prompt, the frontend always calls the real backend, and
// shows a real error/loading/empty state when that backend doesn't
// have the answer yet (e.g., before Phase 5+ implement an endpoint).
const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:4000';

let authToken = null;
let onUnauthorized = () => {};

export function setAuthToken(token) { authToken = token; }
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

export async function apiFetch(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw { error: 'Could not reach the server. Check your connection and that the backend is running.' };
  }

  let data = {};
  try { data = await res.json(); } catch { /* some responses have no body */ }

  if (res.status === 401) {
    authToken = null;
    onUnauthorized();
    throw { error: data.error || 'Your session has expired. Please log in again.', code: data.code };
  }
  if (!res.ok) {
    let message = 'Something went wrong. Please try again.';
    if (Array.isArray(data.error)) {
      message = data.error.map((e) => e.msg).filter(Boolean).join(' ') || message;
    } else if (typeof data.error === 'string' && data.error.trim()) {
      message = data.error;
    }
    // data.code (e.g. 'MFA_REQUIRED', 'PASSWORD_CHANGE_REQUIRED') must reach
    // the caller — without it, callers that check err.code (Login.jsx's MFA
    // step, the forced-password-change redirect) never fire.
    throw { error: message, code: data.code, fieldErrors: Array.isArray(data.error) ? data.error : undefined };
  }
  return data;
}

// --- Binary requests (book photos) -----------------------------------
// apiFetch above is JSON-only. Photos go up as a raw JPEG body and come
// back as an image, so they get their own small helpers. Both throw the
// same shape as apiFetch ({ error, code, httpStatus }); code is
// 'NETWORK_ERROR' when the request never reached the server at all.
async function authedRequest(path, init) {
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { ...(init.headers || {}), ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}) },
    });
  } catch {
    throw { error: 'Could not reach the server. Check your connection and try again.', code: 'NETWORK_ERROR' };
  }
  if (res.ok) return res;

  let data = {};
  try { data = await res.json(); } catch { /* no body */ }
  if (res.status === 401) {
    authToken = null;
    onUnauthorized();
    throw { error: data.error || 'Your session has expired. Please log in again.', code: data.code, httpStatus: 401 };
  }
  const message = typeof data.error === 'string' && data.error.trim() ? data.error : 'Something went wrong. Please try again.';
  throw { error: message, code: data.code, httpStatus: res.status };
}

export async function apiUploadJpeg(path, blob) {
  const res = await authedRequest(path, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
  return res.json();
}

export async function apiFetchBlob(path) {
  const res = await authedRequest(path, { method: 'GET' });
  return res.blob();
}

export function genIdempotencyKey() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}