/**
 * Core data definitions, constants, pure-JS SHA-256 hashing, date/period helpers,
 * and default demo family factory for Couponia.
 * Pure ES module shared between browser PWA and Node tests (no browser globals required).
 */

export const SCHEMA_VERSION = 1;

export const CHILD_THEMES = {
  berry: {
    id: 'berry',
    label: 'Beere',
    accent: '#db2777',
    accentDark: '#9d174d',
    accentSoft: '#fce7f3',
    swatch: 'linear-gradient(135deg, #ec4899 0%, #8b5cf6 100%)'
  },
  ocean: {
    id: 'ocean',
    label: 'Ozean',
    accent: '#0284c7',
    accentDark: '#075985',
    accentSoft: '#e0f2fe',
    swatch: 'linear-gradient(135deg, #0ea5e9 0%, #2563eb 100%)'
  },
  jungle: {
    id: 'jungle',
    label: 'Dschungel',
    accent: '#059669',
    accentDark: '#065f46',
    accentSoft: '#d1fae5',
    swatch: 'linear-gradient(135deg, #10b981 0%, #14b8a6 100%)'
  },
  sunny: {
    id: 'sunny',
    label: 'Sonne',
    accent: '#ea580c',
    accentDark: '#9a3412',
    accentSoft: '#ffedd5',
    swatch: 'linear-gradient(135deg, #f59e0b 0%, #f97316 100%)'
  },
  galaxy: {
    id: 'galaxy',
    label: 'Galaxie',
    accent: '#6366f1',
    accentDark: '#3730a3',
    accentSoft: '#e0e7ff',
    swatch: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)'
  },
  dino: {
    id: 'dino',
    label: 'Dino',
    accent: '#65a30d',
    accentDark: '#3f6212',
    accentSoft: '#ecfccb',
    swatch: 'linear-gradient(135deg, #84cc16 0%, #10b981 100%)'
  }
};

export const AVATAR_CHOICES = [
  '🦊', '🦄', '🦖', '🚀', '🐱', '🦁',
  '🐼', '🦋', '⚽', '🎨', '🐙', '🐸',
  '🐶', '🐨', '🐯', '🦸', '🧙', '🌟',
  '🐬', '🦩', '🐝', '🐞', '🎮', '🌈'
];

export const TASK_EMOJIS = [
  '🛏️', '🍽️', '📚', '🧹', '🦷', '🎒',
  '🧸', '🐶', '🌱', '🗑️', '🧺', '🎹',
  '🚲', '🧽', '🥗', '👟', '📝', '⭐'
];

export const REWARD_EMOJIS = [
  '💶', '🎮', '📺', '🍕', '🍦', '🎬',
  '🛌', '🎁', '🏊', '🎡', '🧩', '📚',
  '🧁', '🎨', '⚽', '🏕️', '🎟️', '👑'
];

export const BOOSTER_EMOJIS = [
  '⚡', '🔥', '🚀', '💎', '✨', '🎯',
  '🏆', '🍀', '🌟', '🎉', '🦸', '🌈'
];

export const RANKS = [
  { min: 0, title: 'Punkte-Starter', emoji: '🌱' },
  { min: 50, title: 'Fleiß-Bienchen', emoji: '⭐' },
  { min: 150, title: 'Coupon-Profi', emoji: '🏅' },
  { min: 350, title: 'Super-Sammler', emoji: '🚀' },
  { min: 700, title: 'Gold-Champion', emoji: '👑' },
  { min: 1200, title: 'Platin-Legende', emoji: '💎' }
];

export const PARENT_ACTION_TYPES = new Set([
  'approve_pending',
  'reject_pending',
  'stamp_voucher',
  'refund_voucher',
  'undo_ledger',
  'adjust_points',
  'upsert_child',
  'delete_child',
  'upsert_task',
  'delete_task',
  'upsert_reward',
  'delete_reward',
  'upsert_booster',
  'delete_booster',
  'update_settings',
  'replace_state'
]);

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

function utf8ToBytes(str) {
  if (typeof TextEncoder !== 'undefined') {
    return Array.from(new TextEncoder().encode(String(str)));
  }
  const encoded = unescape(encodeURIComponent(String(str)));
  const bytes = new Array(encoded.length);
  for (let i = 0; i < encoded.length; i += 1) {
    bytes[i] = encoded.charCodeAt(i);
  }
  return bytes;
}

function rotr(value, shift) {
  return (value >>> shift) | (value << (32 - shift));
}

/**
 * Pure-JS SHA-256 returning lowercase hex string.
 * Works identically in HTTPS, localhost, plain HTTP LAN (iPhone/iPad testing), and Workers.
 */
export function sha256Hex(input) {
  const bytes = utf8ToBytes(input);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length % 64) !== 56) {
    bytes.push(0);
  }
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  bytes.push((highBits >>> 24) & 0xff, (highBits >>> 16) & 0xff, (highBits >>> 8) & 0xff, highBits & 0xff);
  bytes.push((lowBits >>> 24) & 0xff, (lowBits >>> 16) & 0xff, (lowBits >>> 8) & 0xff, lowBits & 0xff);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Array(64);
  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      const idx = offset + i * 4;
      w[i] = ((bytes[idx] << 24) | (bytes[idx + 1] << 16) | (bytes[idx + 2] << 8) | bytes[idx + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = (rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0;
      const s1 = (rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
      const ch = ((e & f) ^ ((~e) & g)) >>> 0;
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((val) => val.toString(16).padStart(8, '0'))
    .join('');
}

export function hashPin(pin, salt) {
  return sha256Hex(`couponia-pin:${String(salt || '')}:${String(pin || '').trim()}`);
}

function randomChars(length) {
  let out = '';
  const hasCrypto = typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.getRandomValues;
  if (hasCrypto) {
    const arr = new Uint32Array(length);
    globalThis.crypto.getRandomValues(arr);
    for (let i = 0; i < length; i += 1) {
      out += CODE_ALPHABET[arr[i] % CODE_ALPHABET.length];
    }
    return out;
  }
  for (let i = 0; i < length; i += 1) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

export function generateId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${randomChars(6).toLowerCase()}`;
}

export function generateFamilyCode() {
  return `FAM-${randomChars(4)}-${randomChars(4)}`;
}

export function generateCouponCode() {
  return `CPN-${randomChars(4)}`;
}

export function normalizeFamilyCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

export function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getYesterdayDateKey(dateKey) {
  const parts = String(dateKey || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() - 1);
    return getLocalDateKey(fallback);
  }
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  d.setDate(d.getDate() - 1);
  return getLocalDateKey(d);
}

export function getLocalWeekKey(date = new Date()) {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getPeriodKey(recurrence, dateKey, weekKey) {
  if (recurrence === 'weekly') return weekKey;
  if (recurrence === 'once') return 'once';
  return dateKey;
}

export function getRankForPoints(lifetimePoints) {
  const pts = Math.max(0, Number(lifetimePoints) || 0);
  let currentIdx = 0;
  for (let i = 0; i < RANKS.length; i += 1) {
    if (pts >= RANKS[i].min) {
      currentIdx = i;
    }
  }
  const current = RANKS[currentIdx];
  const next = RANKS[currentIdx + 1] || null;
  if (!next) {
    return {
      current,
      next: null,
      progressPct: 100,
      pointsToNext: 0
    };
  }
  const span = Math.max(1, next.min - current.min);
  const progress = Math.min(100, Math.max(0, Math.round(((pts - current.min) / span) * 100)));
  return {
    current,
    next,
    progressPct: progress,
    pointsToNext: Math.max(0, next.min - pts)
  };
}

export function getRecurrenceLabel(recurrence) {
  if (recurrence === 'weekly') return 'Wöchentlich';
  if (recurrence === 'once') return 'Einmalig';
  return 'Täglich';
}

export function createDefaultFamilyState(pin = '1234', familyName = 'Unsere Familie') {
  const now = new Date();
  const nowIso = now.toISOString();
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayKey = getLocalDateKey(yesterday);
  const pinSalt = randomChars(10).toLowerCase();
  const safePin = String(pin || '1234').trim() || '1234';

  return {
    schemaVersion: SCHEMA_VERSION,
    version: 1,
    updatedAt: nowIso,
    familyName: String(familyName || 'Unsere Familie').trim(),
    pinSalt,
    parentPinHash: hashPin(safePin, pinSalt),
    pinIsDefault: safePin === '1234',
    hasParentPin: true,
    children: [
      {
        id: 'child_mia',
        name: 'Mia',
        avatar: '🦄',
        theme: 'berry',
        points: 75,
        lifetimePoints: 75,
        streakDays: 2,
        lastActiveDate: yesterdayKey,
        wishlistRewardId: 'rew_sleepover'
      },
      {
        id: 'child_leo',
        name: 'Leo',
        avatar: '🦖',
        theme: 'ocean',
        points: 45,
        lifetimePoints: 45,
        streakDays: 1,
        lastActiveDate: yesterdayKey,
        wishlistRewardId: 'rew_icecream'
      }
    ],
    tasks: [
      {
        id: 'task_bed',
        title: 'Bett machen',
        description: 'Decke schön glattziehen und Kissen hinlegen.',
        emoji: '🛏️',
        points: 10,
        recurrence: 'daily',
        assignment: 'all',
        assignedChildIds: [],
        requiresApproval: false,
        active: true
      },
      {
        id: 'task_teeth',
        title: 'Zähne putzen (Abends)',
        description: '2 Minuten gründlich putzen.',
        emoji: '🦷',
        points: 5,
        recurrence: 'daily',
        assignment: 'all',
        assignedChildIds: [],
        requiresApproval: false,
        active: true
      },
      {
        id: 'task_homework',
        title: 'Hausaufgaben erledigen',
        description: 'Schulsachen ordentlich in den Ranzen packen.',
        emoji: '📚',
        points: 15,
        recurrence: 'daily',
        assignment: 'all',
        assignedChildIds: [],
        requiresApproval: false,
        active: true
      },
      {
        id: 'task_dishwasher',
        title: 'Spülmaschine ausräumen',
        description: 'Wer zuerst fertig ist, kassiert die Familien-Punkte!',
        emoji: '🍽️',
        points: 20,
        recurrence: 'daily',
        assignment: 'who_first',
        assignedChildIds: [],
        requiresApproval: false,
        active: true
      },
      {
        id: 'task_room',
        title: 'Zimmer komplett aufräumen',
        description: 'Boden frei, Schreibtisch ordentlich & kurz zeigen.',
        emoji: '🧹',
        points: 30,
        recurrence: 'weekly',
        assignment: 'all',
        assignedChildIds: [],
        requiresApproval: true,
        active: true
      },
      {
        id: 'task_bike',
        title: 'Fahrrad putzen',
        description: 'Einmalige Sonder-Mission für glänzende Räder.',
        emoji: '🚲',
        points: 35,
        recurrence: 'once',
        assignment: 'who_first',
        assignedChildIds: [],
        requiresApproval: false,
        active: true
      }
    ],
    rewards: [
      {
        id: 'rew_media30',
        title: '30 Min. Medienzeit',
        description: 'Extra Zeit für iPad, Konsole oder Serie.',
        emoji: '🎮',
        cost: 30,
        active: true
      },
      {
        id: 'rew_icecream',
        title: 'Eis essen gehen',
        description: '2 Kugeln in deiner Lieblings-Eisdiele.',
        emoji: '🍦',
        cost: 50,
        active: true
      },
      {
        id: 'rew_allowance',
        title: 'Taschengeld 2 €',
        description: 'Sofort als Bonus in deine Spardose.',
        emoji: '💶',
        cost: 60,
        active: true
      },
      {
        id: 'rew_dinner',
        title: 'Lieblingsessen wünschen',
        description: 'Du bestimmst heute, was wir kochen!',
        emoji: '🍕',
        cost: 80,
        active: true
      },
      {
        id: 'rew_movie',
        title: 'Kinoabend aussuchen',
        description: 'Du wählst den Film und es gibt Popcorn.',
        emoji: '🎬',
        cost: 100,
        active: true
      },
      {
        id: 'rew_sleepover',
        title: 'Übernachtungsparty',
        description: 'Ein Freund oder eine Freundin darf übernachten!',
        emoji: '🛌',
        cost: 150,
        active: true
      }
    ],
    boosters: [
      {
        id: 'boost_2x',
        title: '2x Punkte-Turbo',
        description: 'Aktivieren & bei der nächsten Aufgabe doppelte Punkte kassieren!',
        emoji: '⚡',
        type: 'multiplier',
        multiplier: 2,
        threshold: 1,
        bonusPoints: 0,
        recurrence: 'daily',
        active: true
      },
      {
        id: 'boost_daily3',
        title: 'Fleiß-Bonus +15 °P',
        description: 'Schaffe 3 Aufgaben an einem Tag für 15 Extra-Punkte.',
        emoji: '🎯',
        type: 'daily_bonus',
        multiplier: 1,
        threshold: 3,
        bonusPoints: 15,
        recurrence: 'daily',
        active: true
      },
      {
        id: 'boost_streak5',
        title: 'Serien-Star +25 °P',
        description: 'Erreiche eine 5-Tage-Serie für den dicken Bonus!',
        emoji: '🔥',
        type: 'streak_bonus',
        multiplier: 1,
        threshold: 5,
        bonusPoints: 25,
        recurrence: 'weekly',
        active: true
      }
    ],
    completions: [],
    pendingCompletions: [],
    activeBoosters: [],
    vouchers: [],
    ledger: []
  };
}

export function sanitizeStateForClient(state) {
  if (!state || typeof state !== 'object') return null;
  const copy = JSON.parse(JSON.stringify(state));
  delete copy.parentPinHash;
  copy.hasParentPin = true;
  return copy;
}
