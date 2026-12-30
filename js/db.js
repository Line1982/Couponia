/**
 * Persistent IndexedDB storage wrapper for Couponia PWA.
 * Stores authoritative local FamilyState and per-device configuration.
 */

const DB_NAME = 'CouponiaDB';
const DB_VERSION = 1;
const STORE_KV = 'kv';

const KEY_FAMILY_STATE = 'family_state';
const KEY_DEVICE_CONFIG = 'device_config';

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB open failed'));
  });
  return dbPromise;
}

async function kvGet(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readonly');
    const store = tx.objectStore(STORE_KV);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function kvSet(key, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readwrite');
    const store = tx.objectStore(STORE_KV);
    const req = store.put(value, key);
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}

export async function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      await navigator.storage.persist();
    }
  } catch {
    // Ignore silently on unsupported browsers
  }
}

export function getDefaultDeviceConfig() {
  return {
    activeChildId: null,
    lockedChildId: null,
    soundEnabled: true,
    syncUrl: '',
    familyCode: '',
    rememberedPin: '',
    parentUnlockedUntil: 0
  };
}

export async function loadFamilyState() {
  try {
    return await kvGet(KEY_FAMILY_STATE);
  } catch {
    return null;
  }
}

export async function saveFamilyState(state) {
  try {
    await kvSet(KEY_FAMILY_STATE, state);
    return true;
  } catch {
    return false;
  }
}

export async function loadDeviceConfig() {
  const defaults = getDefaultDeviceConfig();
  try {
    const stored = await kvGet(KEY_DEVICE_CONFIG);
    return stored && typeof stored === 'object' ? { ...defaults, ...stored } : defaults;
  } catch {
    return defaults;
  }
}

export async function saveDeviceConfig(config) {
  try {
    await kvSet(KEY_DEVICE_CONFIG, config);
    return true;
  } catch {
    return false;
  }
}
