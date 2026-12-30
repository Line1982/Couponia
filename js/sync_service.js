/**
 * Remote sync client for Couponia.
 * Talks to either the deployed Cloudflare Worker OR the local dev_server.py /api endpoints.
 */

import { normalizeFamilyCode } from './models.js';

const REQUEST_TIMEOUT_MS = 7000;

export function normalizeBaseUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
}

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function resolveApiUrl(baseUrl, path) {
  const clean = normalizeBaseUrl(baseUrl);
  if (!clean) {
    return `.${path}`;
  }
  return `${clean}${path}`;
}

export async function checkHealth(baseUrl = '') {
  try {
    const res = await fetchWithTimeout(resolveApiUrl(baseUrl, '/api/health'), { method: 'GET' }, 3000);
    if (!res.ok) return { ok: false, status: res.status };
    const data = await res.json();
    return { ok: Boolean(data && data.ok), data };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'Verbindung fehlgeschlagen' };
  }
}

export async function createRemoteFamily(baseUrl, familyCode, initialState, pin) {
  const code = normalizeFamilyCode(familyCode);
  const url = resolveApiUrl(baseUrl, `/api/family/${encodeURIComponent(code)}/create`);
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ state: initialState, pin: String(pin || '1234').trim() })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    return { ok: false, status: res.status, error: data.error || `HTTP ${res.status}` };
  }
  return { ok: true, state: data.state, familyCode: code };
}

export async function fetchRemoteFamily(baseUrl, familyCode, sinceVersion = null) {
  const code = normalizeFamilyCode(familyCode);
  const query = sinceVersion !== null ? `?sinceVersion=${encodeURIComponent(String(sinceVersion))}` : '';
  const url = resolveApiUrl(baseUrl, `/api/family/${encodeURIComponent(code)}${query}`);
  const res = await fetchWithTimeout(url, { method: 'GET' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    return { ok: false, status: res.status, error: data.error || `HTTP ${res.status}` };
  }
  if (data.unchanged) {
    return { ok: true, unchanged: true, version: data.version };
  }
  return { ok: true, unchanged: false, state: data.state };
}

export async function verifyRemotePin(baseUrl, familyCode, pin) {
  const code = normalizeFamilyCode(familyCode);
  const url = resolveApiUrl(baseUrl, `/api/family/${encodeURIComponent(code)}/verify-pin`);
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Parent-Pin': String(pin || '').trim()
    }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, valid: false, status: res.status, error: data.error || `HTTP ${res.status}` };
  }
  return { ok: true, valid: Boolean(data.valid) };
}

export async function sendRemoteAction(baseUrl, familyCode, action, parentPin, dateKey, weekKey) {
  const code = normalizeFamilyCode(familyCode);
  const url = resolveApiUrl(baseUrl, `/api/family/${encodeURIComponent(code)}/action`);
  const headers = { 'Content-Type': 'application/json' };
  if (parentPin) {
    headers['X-Parent-Pin'] = String(parentPin).trim();
  }
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action, dateKey, weekKey })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    return { ok: false, status: res.status, error: data.error || `HTTP ${res.status}` };
  }
  return { ok: true, state: data.state, effect: data.effect };
}

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url) {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function buildInviteUrl(syncUrl, familyCode) {
  const payload = JSON.stringify({
    u: normalizeBaseUrl(syncUrl),
    c: normalizeFamilyCode(familyCode)
  });
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}?sync=${encodeURIComponent(toBase64Url(payload))}`;
}

export function parseInviteFromLocation() {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('sync');
    if (!raw) return null;
    const parsed = JSON.parse(fromBase64Url(raw));
    if (!parsed || typeof parsed !== 'object' || !parsed.c) return null;
    return {
      syncUrl: normalizeBaseUrl(parsed.u || ''),
      familyCode: normalizeFamilyCode(parsed.c)
    };
  } catch {
    return null;
  }
}

export function clearInviteQueryParam() {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('sync')) {
      url.searchParams.delete('sync');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {
    // Ignore history API issues
  }
}
