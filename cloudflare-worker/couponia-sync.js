/**
 * Sternenplan Multi-Device Sync Worker (Cloudflare Workers + KV).
 * Zero external dependencies. Authoritative server-side domain engine & parent PIN enforcement.
 *
 * Required binding in Cloudflare Dashboard / wrangler.toml:
 *   KV Namespace binding name: COUPONIA_KV
 * Optional variable:
 *   ALLOWED_ORIGIN (e.g. "https://line1982.github.io")
 */

const PARENT_ACTION_TYPES = new Set([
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
  'update_bonuses',
  'update_settings',
  'replace_state'
]);

const VALID_THEMES = new Set(['berry', 'ocean', 'jungle', 'sunny', 'galaxy', 'dino']);
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_LEDGER_ENTRIES = 250;
const MAX_COMPLETIONS = 500;

const RANKS = [
  { min: 0, title: 'Sterne-Starter', emoji: '🌱' },
  { min: 50, title: 'Fleiß-Bienchen', emoji: '⭐' },
  { min: 150, title: 'Aufgaben-Profi', emoji: '🏅' },
  { min: 350, title: 'Super-Sammler', emoji: '🚀' },
  { min: 700, title: 'Gold-Champion', emoji: '👑' },
  { min: 1200, title: 'Platin-Legende', emoji: '💎' }
];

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

function rotr(value, shift) {
  return (value >>> shift) | (value << (32 - shift));
}

function sha256Hex(input) {
  const bytes = Array.from(new TextEncoder().encode(String(input)));
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length % 64) !== 56) bytes.push(0);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  bytes.push((highBits >>> 24) & 0xff, (highBits >>> 16) & 0xff, (highBits >>> 8) & 0xff, highBits & 0xff);
  bytes.push((lowBits >>> 24) & 0xff, (lowBits >>> 16) & 0xff, (lowBits >>> 8) & 0xff, lowBits & 0xff);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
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
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
      const ch = ((e & f) ^ ((~e) & g)) >>> 0;
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, '0')).join('');
}

function hashPin(pin, salt) {
  return sha256Hex(`couponia-pin:${String(salt || '')}:${String(pin || '').trim()}`);
}

function randomChars(length) {
  const arr = new Uint32Array(length);
  crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < length; i += 1) out += CODE_ALPHABET[arr[i] % CODE_ALPHABET.length];
  return out;
}

function generateId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${randomChars(6).toLowerCase()}`;
}

function generateCouponCode() {
  return `STR-${randomChars(4)}`;
}

function normalizeFamilyCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

function getLocalDateKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayDateKey(dateKey) {
  const parts = String(dateKey || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    const f = new Date();
    f.setUTCDate(f.getUTCDate() - 1);
    return getLocalDateKey(f);
  }
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  d.setUTCDate(d.getUTCDate() - 1);
  return getLocalDateKey(d);
}

function getLocalWeekKey(date = new Date()) {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function getPeriodKey(recurrence, dateKey, weekKey) {
  if (recurrence === 'weekly') return weekKey;
  if (recurrence === 'once') return 'once';
  return dateKey;
}

function getRankForPoints(lifetimePoints) {
  const pts = Math.max(0, Number(lifetimePoints) || 0);
  let current = RANKS[0];
  for (const r of RANKS) {
    if (pts >= r.min) current = r;
  }
  return current;
}

function sanitizeState(state) {
  const copy = JSON.parse(JSON.stringify(state));
  delete copy.parentPinHash;
  copy.hasParentPin = true;
  return copy;
}

function pushLedger(state, entry) {
  state.ledger.unshift({
    id: entry.id || generateId('led'),
    createdAt: entry.createdAt,
    childId: entry.childId,
    type: entry.type,
    title: entry.title,
    emoji: entry.emoji || '⭐',
    pointsDelta: Number(entry.pointsDelta) || 0,
    basePoints: Number(entry.basePoints) || 0,
    boosterBonus: Number(entry.boosterBonus) || 0,
    taskId: entry.taskId || null,
    completionId: entry.completionId || null,
    voucherId: entry.voucherId || null,
    note: entry.note || '',
    reverted: false
  });
  if (state.ledger.length > MAX_LEDGER_ENTRIES) state.ledger.length = MAX_LEDGER_ENTRIES;
}

function getTaskStatusForChild(state, task, childId, dateKey, weekKey) {
  const periodKey = getPeriodKey(task.recurrence, dateKey, weekKey);
  const childrenMap = new Map(state.children.map((c) => [c.id, c]));
  const matchingCompletions = state.completions.filter((c) => c.taskId === task.id && c.periodKey === periodKey);
  const matchingPending = state.pendingCompletions.filter((p) => p.taskId === task.id && p.periodKey === periodKey);

  if (matchingCompletions.some((c) => c.childId === childId)) return { status: 'completed_by_me', periodKey };
  if (matchingPending.some((p) => p.childId === childId)) return { status: 'pending_by_me', periodKey };

  if (task.assignment === 'who_first') {
    const otherComp = matchingCompletions.find((c) => c.childId !== childId);
    if (otherComp) {
      const winner = childrenMap.get(otherComp.childId);
      return { status: 'claimed_by_other', periodKey, claimedByChildName: winner ? winner.name : 'Jemand anderes' };
    }
    const otherPend = matchingPending.find((p) => p.childId !== childId);
    if (otherPend) {
      const claimant = childrenMap.get(otherPend.childId);
      return { status: 'claimed_by_other', periodKey, claimedByChildName: claimant ? claimant.name : 'Jemand anderes' };
    }
  }
  return { status: 'available', periodKey };
}

function getBoosterStatus(state, booster, childId, dateKey, weekKey) {
  const periodKey = getPeriodKey(booster.recurrence || 'daily', dateKey, weekKey);
  const rec = state.activeBoosters.find((b) => b.boosterId === booster.id && b.childId === childId && b.periodKey === periodKey);
  return { status: rec ? rec.status : 'available', periodKey };
}

function awardTaskCompletion(state, child, task, context, periodKey) {
  const { nowIso, dateKey, weekKey } = context;
  const oldRank = getRankForPoints(child.lifetimePoints);

  if (child.lastActiveDate !== dateKey) {
    const yesterday = getYesterdayDateKey(dateKey);
    child.streakDays = child.lastActiveDate === yesterday ? (Number(child.streakDays) || 0) + 1 : 1;
    child.lastActiveDate = dateKey;
  }

  const basePoints = Math.max(1, Math.round(Number(task.points) || 1));
  let pointsEarned = basePoints;
  let boosterBonus = 0;
  const triggeredBoosters = [];

  const completionId = generateId('cmp');
  state.completions.unshift({ id: completionId, taskId: task.id, childId: child.id, periodKey, dateKey, weekKey, createdAt: nowIso });
  if (state.completions.length > MAX_COMPLETIONS) state.completions.length = MAX_COMPLETIONS;

  const completionsToday = state.completions.filter((c) => c.childId === child.id && c.dateKey === dateKey).length;

  // Automatically evaluate active daily_bonus & streak_bonus rules (no manual activation needed)
  for (const booster of state.boosters) {
    if (!booster || !booster.active) continue;
    if (booster.type !== 'daily_bonus' && booster.type !== 'streak_bonus') continue;
    const defaultRecurrence = booster.type === 'streak_bonus' ? 'weekly' : 'daily';
    const expectedPeriod = getPeriodKey(booster.recurrence || defaultRecurrence, dateKey, weekKey);
    const existingRec = state.activeBoosters.find(
      (ab) => ab.boosterId === booster.id && ab.childId === child.id && ab.periodKey === expectedPeriod
    );
    if (existingRec && existingRec.status === 'used') continue;
    const threshold = Math.max(1, Number(booster.threshold) || 1);
    const bonusPts = Math.max(1, Math.round(Number(booster.bonusPoints) || 10));
    const metDaily = booster.type === 'daily_bonus' && completionsToday >= threshold;
    const metStreak = booster.type === 'streak_bonus' && (Number(child.streakDays) || 0) >= threshold;
    if (metDaily || metStreak) {
      boosterBonus += bonusPts;
      pointsEarned += bonusPts;
      if (existingRec) {
        existingRec.status = 'used';
        existingRec.usedAt = nowIso;
      } else {
        state.activeBoosters.push({
          id: generateId('ab'),
          boosterId: booster.id,
          childId: child.id,
          periodKey: expectedPeriod,
          status: 'used',
          activatedAt: nowIso,
          usedAt: nowIso
        });
      }
      triggeredBoosters.push({ id: booster.id, title: booster.title, emoji: booster.emoji, extra: bonusPts });
    }
  }

  child.points = Math.max(0, (Number(child.points) || 0) + pointsEarned);
  child.lifetimePoints = Math.max(0, (Number(child.lifetimePoints) || 0) + pointsEarned);

  pushLedger(state, {
    createdAt: nowIso,
    childId: child.id,
    type: 'task_earned',
    title: task.title,
    emoji: task.emoji,
    pointsDelta: pointsEarned,
    basePoints,
    boosterBonus,
    taskId: task.id,
    completionId,
    note: triggeredBoosters.length ? `Bonus: ${triggeredBoosters.map((b) => b.title).join(', ')}` : ''
  });

  const newRank = getRankForPoints(child.lifetimePoints);
  return {
    type: 'earned',
    childId: child.id,
    childName: child.name,
    taskTitle: task.title,
    basePoints,
    boosterBonus,
    pointsEarned,
    triggeredBoosters,
    leveledUp: newRank.min > oldRank.min,
    newRank,
    streakDays: child.streakDays
  };
}

function applyAction(inputState, action, context) {
  const fail = (error, status = 400) => ({ ok: false, error, status });
  if (!action || typeof action.type !== 'string') return fail('Ungültige Aktion.', 400);
  if (PARENT_ACTION_TYPES.has(action.type) && !context.isParentAuthorized) {
    return fail('Eltern-PIN erforderlich.', 403);
  }

  const state = JSON.parse(JSON.stringify(inputState));
  state.children = state.children || [];
  state.tasks = state.tasks || [];
  state.rewards = state.rewards || [];
  state.boosters = state.boosters || [];
  state.completions = state.completions || [];
  state.pendingCompletions = state.pendingCompletions || [];
  state.activeBoosters = state.activeBoosters || [];
  state.vouchers = state.vouchers || [];
  state.ledger = state.ledger || [];

  let effect = { type: 'updated' };

  switch (action.type) {
    case 'complete_task': {
      const child = state.children.find((c) => c.id === action.childId);
      const task = state.tasks.find((t) => t.id === action.taskId && t.active);
      if (!child) return fail('Kind nicht gefunden.', 404);
      if (!task) return fail('Aufgabe nicht gefunden oder inaktiv.', 404);
      if (task.assignment === 'specific' && (!Array.isArray(task.assignedChildIds) || !task.assignedChildIds.includes(child.id))) {
        return fail('Diese Aufgabe ist nicht für dieses Kind zugewiesen.', 400);
      }
      const st = getTaskStatusForChild(state, task, child.id, context.dateKey, context.weekKey);
      if (st.status === 'completed_by_me') return fail('Diese Aufgabe hast du schon erledigt!', 409);
      if (st.status === 'pending_by_me') return fail('Diese Aufgabe wartet schon auf Eltern-OK.', 409);
      if (st.status === 'claimed_by_other') return fail(`Schon geschnappt von ${st.claimedByChildName}!`, 409);

      if (task.requiresApproval && !context.isParentAuthorized) {
        state.pendingCompletions.unshift({
          id: generateId('pend'),
          taskId: task.id,
          childId: child.id,
          periodKey: st.periodKey,
          dateKey: context.dateKey,
          weekKey: context.weekKey,
          createdAt: context.nowIso
        });
        effect = { type: 'pending', childId: child.id, taskTitle: task.title, taskEmoji: task.emoji };
      } else {
        effect = awardTaskCompletion(state, child, task, context, st.periodKey);
      }
      break;
    }

    case 'activate_booster': {
      const child = state.children.find((c) => c.id === action.childId);
      const booster = state.boosters.find((b) => b.id === action.boosterId && b.active);
      if (!child) return fail('Kind nicht gefunden.', 404);
      if (!booster) return fail('Booster nicht gefunden oder inaktiv.', 404);
      const st = getBoosterStatus(state, booster, child.id, context.dateKey, context.weekKey);
      if (st.status === 'activated') return fail('Dieser Booster ist schon aktiviert!', 409);
      if (st.status === 'used') return fail('Dieser Booster wurde schon genutzt.', 409);
      state.activeBoosters.push({
        id: generateId('ab'),
        boosterId: booster.id,
        childId: child.id,
        periodKey: st.periodKey,
        status: 'activated',
        activatedAt: context.nowIso,
        usedAt: null
      });
      effect = { type: 'booster_activated', childId: child.id, boosterTitle: booster.title, boosterEmoji: booster.emoji };
      break;
    }

    case 'redeem_reward': {
      const child = state.children.find((c) => c.id === action.childId);
      const reward = state.rewards.find((r) => r.id === action.rewardId && r.active);
      if (!child) return fail('Kind nicht gefunden.', 404);
      if (!reward) return fail('Prämie nicht gefunden oder inaktiv.', 404);
      const cost = Math.max(1, Math.round(Number(reward.cost) || 1));
      if ((Number(child.points) || 0) < cost) return fail(`Es fehlen noch ${cost - (Number(child.points) || 0)} ⭐.`, 400);
      child.points = Math.max(0, (Number(child.points) || 0) - cost);
      const voucher = {
        id: generateId('vch'),
        code: generateCouponCode(),
        childId: child.id,
        rewardId: reward.id,
        rewardTitle: reward.title,
        rewardEmoji: reward.emoji || '🎁',
        cost,
        status: 'active',
        createdAt: context.nowIso,
        redeemedAt: null
      };
      state.vouchers.unshift(voucher);
      pushLedger(state, {
        createdAt: context.nowIso,
        childId: child.id,
        type: 'reward_redeemed',
        title: reward.title,
        emoji: reward.emoji || '🎁',
        pointsDelta: -cost,
        voucherId: voucher.id,
        note: `Gutschein ${voucher.code}`
      });
      effect = { type: 'voucher_created', childId: child.id, voucher };
      break;
    }

    case 'set_wishlist': {
      const child = state.children.find((c) => c.id === action.childId);
      if (!child) return fail('Kind nicht gefunden.', 404);
      if (action.rewardId) {
        const reward = state.rewards.find((r) => r.id === action.rewardId && r.active);
        if (!reward) return fail('Prämie nicht gefunden.', 404);
        child.wishlistRewardId = reward.id;
        effect = { type: 'wishlist_updated', rewardTitle: reward.title };
      } else {
        child.wishlistRewardId = null;
        effect = { type: 'wishlist_updated', rewardTitle: null };
      }
      break;
    }

    case 'approve_pending': {
      const idx = state.pendingCompletions.findIndex((p) => p.id === action.pendingId);
      if (idx === -1) return fail('Freigabe-Anfrage nicht gefunden.', 404);
      const pending = state.pendingCompletions[idx];
      const child = state.children.find((c) => c.id === pending.childId);
      const task = state.tasks.find((t) => t.id === pending.taskId);
      state.pendingCompletions.splice(idx, 1);
      if (!child || !task) return fail('Kind oder Aufgabe existiert nicht mehr.', 404);
      effect = awardTaskCompletion(state, child, task, {
        ...context,
        dateKey: pending.dateKey || context.dateKey,
        weekKey: pending.weekKey || context.weekKey
      }, pending.periodKey);
      effect.approved = true;
      break;
    }

    case 'reject_pending': {
      const idx = state.pendingCompletions.findIndex((p) => p.id === action.pendingId);
      if (idx === -1) return fail('Freigabe-Anfrage nicht gefunden.', 404);
      const pending = state.pendingCompletions[idx];
      const task = state.tasks.find((t) => t.id === pending.taskId);
      state.pendingCompletions.splice(idx, 1);
      pushLedger(state, {
        createdAt: context.nowIso,
        childId: pending.childId,
        type: 'pending_rejected',
        title: task ? task.title : 'Aufgabe',
        emoji: '↩️',
        pointsDelta: 0,
        taskId: pending.taskId,
        note: action.reason ? String(action.reason).trim() : 'Nochmal nacharbeiten'
      });
      effect = { type: 'pending_rejected' };
      break;
    }

    case 'stamp_voucher': {
      const voucher = state.vouchers.find((v) => v.id === action.voucherId);
      if (!voucher) return fail('Gutschein nicht gefunden.', 404);
      if (voucher.status !== 'active') return fail('Dieser Gutschein ist nicht mehr aktiv.', 409);
      voucher.status = 'redeemed';
      voucher.redeemedAt = context.nowIso;
      pushLedger(state, {
        createdAt: context.nowIso,
        childId: voucher.childId,
        type: 'voucher_stamped',
        title: `Eingelöst: ${voucher.rewardTitle}`,
        emoji: '✅',
        pointsDelta: 0,
        voucherId: voucher.id,
        note: `Gutschein ${voucher.code}`
      });
      effect = { type: 'voucher_stamped', voucher };
      break;
    }

    case 'refund_voucher': {
      const voucher = state.vouchers.find((v) => v.id === action.voucherId);
      if (!voucher) return fail('Gutschein nicht gefunden.', 404);
      if (voucher.status !== 'active') return fail('Nur aktive Gutscheine können erstattet werden.', 409);
      const child = state.children.find((c) => c.id === voucher.childId);
      voucher.status = 'refunded';
      voucher.redeemedAt = context.nowIso;
      if (child) child.points = Math.max(0, (Number(child.points) || 0) + Number(voucher.cost || 0));
      pushLedger(state, {
        createdAt: context.nowIso,
        childId: voucher.childId,
        type: 'voucher_refunded',
        title: `Erstattet: ${voucher.rewardTitle}`,
        emoji: '↩️',
        pointsDelta: Number(voucher.cost) || 0,
        voucherId: voucher.id,
        note: `Gutschein ${voucher.code}`
      });
      effect = { type: 'voucher_refunded', voucher };
      break;
    }

    case 'undo_ledger': {
      const entry = state.ledger.find((l) => l.id === action.ledgerId);
      if (!entry) return fail('Eintrag nicht gefunden.', 404);
      if (entry.reverted || entry.type !== 'task_earned') return fail('Dieser Eintrag kann nicht rückgängig gemacht werden.', 400);
      const child = state.children.find((c) => c.id === entry.childId);
      entry.reverted = true;
      const deduction = Math.max(0, Number(entry.pointsDelta) || 0);
      if (child) {
        child.points = Math.max(0, (Number(child.points) || 0) - deduction);
        child.lifetimePoints = Math.max(0, (Number(child.lifetimePoints) || 0) - deduction);
      }
      let removedDateKey = null;
      if (entry.completionId) {
        const removed = state.completions.find((c) => c.id === entry.completionId);
        removedDateKey = removed ? removed.dateKey : null;
        state.completions = state.completions.filter((c) => c.id !== entry.completionId);
      }
      if (removedDateKey && Number(entry.boosterBonus) > 0) {
        const completionsToday = state.completions.filter(
          (c) => c.childId === entry.childId && c.dateKey === removedDateKey
        ).length;
        for (const booster of state.boosters) {
          if (booster && booster.type === 'daily_bonus') {
            const threshold = Math.max(1, Number(booster.threshold) || 1);
            if (completionsToday < threshold) {
              state.activeBoosters = state.activeBoosters.filter(
                (ab) => !(ab.boosterId === booster.id && ab.childId === entry.childId && ab.periodKey === removedDateKey)
              );
            }
          }
        }
      }
      pushLedger(state, {
        createdAt: context.nowIso,
        childId: entry.childId,
        type: 'task_reverted',
        title: `Korrektur: ${entry.title}`,
        emoji: '↩️',
        pointsDelta: -deduction,
        taskId: entry.taskId,
        note: 'Aufgabe rückgängig gemacht'
      });
      effect = { type: 'ledger_reverted', pointsDelta: -deduction };
      break;
    }

    case 'adjust_points': {
      const child = state.children.find((c) => c.id === action.childId);
      if (!child) return fail('Kind nicht gefunden.', 404);
      const delta = Math.round(Number(action.delta) || 0);
      if (delta === 0) return fail('Bitte eine Sterne-Anzahl ungleich 0 eingeben.', 400);
      child.points = Math.max(0, (Number(child.points) || 0) + delta);
      if (delta > 0) child.lifetimePoints = Math.max(0, (Number(child.lifetimePoints) || 0) + delta);
      pushLedger(state, {
        createdAt: context.nowIso,
        childId: child.id,
        type: 'manual_adjust',
        title: String(action.reason || '').trim() || (delta > 0 ? 'Eltern-Bonus' : 'Sterne-Abzug'),
        emoji: delta > 0 ? '🎁' : '⚖️',
        pointsDelta: delta,
        note: 'Von Eltern angepasst'
      });
      effect = { type: 'points_adjusted', delta, childName: child.name };
      break;
    }

    case 'upsert_child': {
      const input = action.child || {};
      const name = String(input.name || '').trim();
      if (!name) return fail('Bitte einen Namen eingeben.', 400);
      const theme = VALID_THEMES.has(input.theme) ? input.theme : 'galaxy';
      const avatar = String(input.avatar || '🌟').trim() || '🌟';
      const existing = input.id ? state.children.find((c) => c.id === input.id) : null;
      if (existing) {
        existing.name = name;
        existing.avatar = avatar;
        existing.theme = theme;
        effect = { type: 'child_saved', childId: existing.id };
      } else {
        const startPts = Math.max(0, Math.round(Number(input.points) || 0));
        const newChild = { id: generateId('child'), name, avatar, theme, points: startPts, lifetimePoints: startPts, streakDays: 0, lastActiveDate: null, wishlistRewardId: null };
        state.children.push(newChild);
        effect = { type: 'child_saved', childId: newChild.id };
      }
      break;
    }

    case 'delete_child': {
      if (state.children.length <= 1) return fail('Mindestens ein Kind muss angelegt bleiben.', 400);
      const idx = state.children.findIndex((c) => c.id === action.childId);
      if (idx === -1) return fail('Kind nicht gefunden.', 404);
      state.children.splice(idx, 1);
      state.pendingCompletions = state.pendingCompletions.filter((p) => p.childId !== action.childId);
      state.activeBoosters = state.activeBoosters.filter((b) => b.childId !== action.childId);
      effect = { type: 'child_deleted' };
      break;
    }

    case 'upsert_task': {
      const input = action.task || {};
      const title = String(input.title || '').trim();
      if (!title) return fail('Bitte einen Aufgabentitel eingeben.', 400);
      const assignment = ['all', 'who_first', 'specific'].includes(input.assignment) ? input.assignment : 'all';
      const data = {
        title,
        description: String(input.description || '').trim(),
        emoji: String(input.emoji || '⭐').trim() || '⭐',
        points: Math.max(1, Math.min(500, Math.round(Number(input.points) || 10))),
        recurrence: ['daily', 'weekly', 'once'].includes(input.recurrence) ? input.recurrence : 'daily',
        assignment,
        assignedChildIds: assignment === 'specific' && Array.isArray(input.assignedChildIds)
          ? input.assignedChildIds.filter((id) => state.children.some((c) => c.id === id))
          : [],
        requiresApproval: Boolean(input.requiresApproval),
        active: input.active !== false
      };
      const existing = input.id ? state.tasks.find((t) => t.id === input.id) : null;
      if (existing) {
        Object.assign(existing, data);
        effect = { type: 'task_saved', taskId: existing.id };
      } else {
        const newTask = { id: generateId('task'), ...data };
        state.tasks.push(newTask);
        effect = { type: 'task_saved', taskId: newTask.id };
      }
      break;
    }

    case 'delete_task': {
      const idx = state.tasks.findIndex((t) => t.id === action.taskId);
      if (idx === -1) return fail('Aufgabe nicht gefunden.', 404);
      state.tasks.splice(idx, 1);
      state.pendingCompletions = state.pendingCompletions.filter((p) => p.taskId !== action.taskId);
      effect = { type: 'task_deleted' };
      break;
    }

    case 'upsert_reward': {
      const input = action.reward || {};
      const title = String(input.title || '').trim();
      if (!title) return fail('Bitte einen Prämientitel eingeben.', 400);
      const data = {
        title,
        description: String(input.description || '').trim(),
        emoji: String(input.emoji || '🎁').trim() || '🎁',
        cost: Math.max(1, Math.min(5000, Math.round(Number(input.cost) || 30))),
        active: input.active !== false
      };
      const existing = input.id ? state.rewards.find((r) => r.id === input.id) : null;
      if (existing) {
        Object.assign(existing, data);
        effect = { type: 'reward_saved', rewardId: existing.id };
      } else {
        const newReward = { id: generateId('rew'), ...data };
        state.rewards.push(newReward);
        effect = { type: 'reward_saved', rewardId: newReward.id };
      }
      break;
    }

    case 'delete_reward': {
      const idx = state.rewards.findIndex((r) => r.id === action.rewardId);
      if (idx === -1) return fail('Prämie nicht gefunden.', 404);
      state.rewards.splice(idx, 1);
      state.children.forEach((c) => {
        if (c.wishlistRewardId === action.rewardId) c.wishlistRewardId = null;
      });
      effect = { type: 'reward_deleted' };
      break;
    }

    case 'upsert_booster': {
      const input = action.booster || {};
      const title = String(input.title || '').trim();
      if (!title) return fail('Bitte einen Booster-Titel eingeben.', 400);
      const type = ['multiplier', 'daily_bonus', 'streak_bonus'].includes(input.type) ? input.type : 'multiplier';
      const data = {
        title,
        description: String(input.description || '').trim(),
        emoji: String(input.emoji || '⚡').trim() || '⚡',
        type,
        multiplier: Math.max(2, Math.min(5, Math.round(Number(input.multiplier) || 2))),
        threshold: Math.max(1, Math.min(30, Math.round(Number(input.threshold) || (type === 'streak_bonus' ? 5 : 3)))),
        bonusPoints: Math.max(1, Math.min(500, Math.round(Number(input.bonusPoints) || 15))),
        recurrence: ['daily', 'weekly', 'once'].includes(input.recurrence) ? input.recurrence : 'daily',
        active: input.active !== false
      };
      const existing = input.id ? state.boosters.find((b) => b.id === input.id) : null;
      if (existing) {
        Object.assign(existing, data);
        effect = { type: 'booster_saved', boosterId: existing.id };
      } else {
        const newBooster = { id: generateId('boost'), ...data };
        state.boosters.push(newBooster);
        effect = { type: 'booster_saved', boosterId: newBooster.id };
      }
      break;
    }

    case 'delete_booster': {
      const idx = state.boosters.findIndex((b) => b.id === action.boosterId);
      if (idx === -1) return fail('Booster nicht gefunden.', 404);
      state.boosters.splice(idx, 1);
      state.activeBoosters = state.activeBoosters.filter((ab) => ab.boosterId !== action.boosterId);
      effect = { type: 'booster_deleted' };
      break;
    }

    case 'update_bonuses': {
      const existingDaily = state.boosters.find((b) => b.type === 'daily_bonus') || {};
      const existingStreak = state.boosters.find((b) => b.type === 'streak_bonus') || {};
      const dailyInput = action.dailyBonus || {};
      const streakInput = action.streakBonus || {};

      const dailyRule = {
        id: existingDaily.id || 'boost_daily3',
        title: 'Fleiß-Bonus',
        description: 'Mehrere Aufgaben an einem Tag erledigen für Extra-Sterne.',
        emoji: '🎯',
        type: 'daily_bonus',
        multiplier: 1,
        threshold: Math.max(1, Math.min(30, Math.round(Number(dailyInput.threshold) || existingDaily.threshold || 3))),
        bonusPoints: Math.max(1, Math.min(500, Math.round(Number(dailyInput.bonusPoints) || existingDaily.bonusPoints || 15))),
        recurrence: 'daily',
        active: Boolean(dailyInput.active)
      };

      const streakRule = {
        id: existingStreak.id || 'boost_streak5',
        title: 'Serien-Bonus',
        description: 'Mehrere Tage in Folge aktiv bleiben für Extra-Sterne.',
        emoji: '🔥',
        type: 'streak_bonus',
        multiplier: 1,
        threshold: Math.max(1, Math.min(30, Math.round(Number(streakInput.threshold) || existingStreak.threshold || 5))),
        bonusPoints: Math.max(1, Math.min(500, Math.round(Number(streakInput.bonusPoints) || existingStreak.bonusPoints || 25))),
        recurrence: 'weekly',
        active: Boolean(streakInput.active)
      };

      state.boosters = [dailyRule, streakRule];
      effect = { type: 'bonuses_updated' };
      break;
    }

    case 'update_settings': {
      if (typeof action.familyName === 'string' && action.familyName.trim()) {
        state.familyName = action.familyName.trim();
      }
      if (typeof action.newPin === 'string' && action.newPin.trim()) {
        const trimmed = action.newPin.trim();
        if (!/^\d{4,8}$/.test(trimmed)) return fail('Die Eltern-PIN muss aus 4 bis 8 Ziffern bestehen.', 400);
        state.pinSalt = generateId('salt');
        state.parentPinHash = hashPin(trimmed, state.pinSalt);
        state.pinIsDefault = false;
        state.hasParentPin = true;
      }
      effect = { type: 'settings_updated' };
      break;
    }

    case 'replace_state': {
      const next = action.state;
      if (!next || typeof next !== 'object' || !Array.isArray(next.children)) {
        return fail('Ungültige Backup-Datei.', 400);
      }
      const restored = JSON.parse(JSON.stringify(next));
      restored.parentPinHash = state.parentPinHash;
      restored.pinSalt = state.pinSalt;
      restored.pinIsDefault = state.pinIsDefault;
      restored.hasParentPin = true;
      restored.version = (Number(state.version) || 1) + 1;
      restored.updatedAt = context.nowIso;
      return { ok: true, state: restored, effect: { type: 'state_replaced' } };
    }

    default:
      return fail(`Unbekannte Aktion: ${action.type}`, 400);
  }

  state.version = (Number(state.version) || 1) + 1;
  state.updatedAt = context.nowIso;
  return { ok: true, state, effect };
}

function corsHeaders(env) {
  return {
    'Access-Control-Allow-Origin': env && env.ALLOWED_ORIGIN ? env.ALLOWED_ORIGIN : '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Parent-Pin',
    'Content-Type': 'application/json; charset=utf-8'
  };
}

function jsonResponse(payload, status, env) {
  return new Response(JSON.stringify(payload), { status, headers: corsHeaders(env) });
}

function logEvent(event, details = {}) {
  console.log(JSON.stringify({ service: 'couponia-sync', event, ...details }));
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');

    if (request.method === 'GET' && path === '/api/health') {
      return jsonResponse({ ok: true, service: 'couponia-sync', kvBound: Boolean(env && env.COUPONIA_KV) }, 200, env);
    }

    if (!env || !env.COUPONIA_KV) {
      logEvent('missing_kv_binding', { path });
      return jsonResponse({ ok: false, error: 'KV-Speicher COUPONIA_KV ist nicht gebunden.' }, 500, env);
    }

    const match = path.match(/^\/api\/family\/([^/]+)(?:\/(create|verify-pin|action))?$/);
    if (!match) {
      return jsonResponse({ ok: false, error: 'Endpoint nicht gefunden.' }, 404, env);
    }

    const familyCode = normalizeFamilyCode(decodeURIComponent(match[1]));
    const subRoute = match[2] || '';
    if (!familyCode || familyCode.length < 4) {
      return jsonResponse({ ok: false, error: 'Ungültiger Familien-Code.' }, 400, env);
    }
    const kvKey = `family:${familyCode}`;

    if (request.method === 'GET' && !subRoute) {
      const raw = await env.COUPONIA_KV.get(kvKey);
      if (!raw) {
        return jsonResponse({ ok: false, error: 'Familien-Code nicht gefunden.' }, 404, env);
      }
      const state = JSON.parse(raw);
      const sinceParam = url.searchParams.get('sinceVersion');
      if (sinceParam !== null && Number(sinceParam) === Number(state.version)) {
        return jsonResponse({ ok: true, unchanged: true, version: state.version }, 200, env);
      }
      return jsonResponse({ ok: true, unchanged: false, state: sanitizeState(state) }, 200, env);
    }

    if (request.method === 'POST' && subRoute === 'create') {
      const existing = await env.COUPONIA_KV.get(kvKey);
      if (existing) {
        return jsonResponse({ ok: false, error: 'Dieser Familien-Code ist bereits vergeben.' }, 409, env);
      }
      const body = await request.json().catch(() => null);
      if (!body || !body.state || typeof body.state !== 'object') {
        return jsonResponse({ ok: false, error: 'Ungültige Familiendaten.' }, 400, env);
      }
      const state = JSON.parse(JSON.stringify(body.state));
      const pin = String(body.pin || '1234').trim() || '1234';
      state.pinSalt = generateId('salt');
      state.parentPinHash = hashPin(pin, state.pinSalt);
      state.pinIsDefault = pin === '1234';
      state.hasParentPin = true;
      state.version = 1;
      state.updatedAt = new Date().toISOString();

      await env.COUPONIA_KV.put(kvKey, JSON.stringify(state));
      logEvent('family_created', { familyCode, version: state.version });
      return jsonResponse({ ok: true, state: sanitizeState(state) }, 201, env);
    }

    if (request.method === 'POST' && subRoute === 'verify-pin') {
      const raw = await env.COUPONIA_KV.get(kvKey);
      if (!raw) {
        return jsonResponse({ ok: false, valid: false, error: 'Familien-Code nicht gefunden.' }, 404, env);
      }
      const state = JSON.parse(raw);
      const pin = String(request.headers.get('X-Parent-Pin') || '').trim();
      const valid = Boolean(pin) && hashPin(pin, state.pinSalt) === state.parentPinHash;
      return jsonResponse({ ok: true, valid }, 200, env);
    }

    if (request.method === 'POST' && subRoute === 'action') {
      const raw = await env.COUPONIA_KV.get(kvKey);
      if (!raw) {
        return jsonResponse({ ok: false, error: 'Familien-Code nicht gefunden.' }, 404, env);
      }
      const state = JSON.parse(raw);
      const body = await request.json().catch(() => null);
      if (!body || !body.action) {
        return jsonResponse({ ok: false, error: 'Aktion fehlt.' }, 400, env);
      }
      const pin = String(request.headers.get('X-Parent-Pin') || '').trim();
      const isParentAuthorized = Boolean(pin) && hashPin(pin, state.pinSalt) === state.parentPinHash;
      const now = new Date();
      const result = applyAction(state, body.action, {
        nowIso: now.toISOString(),
        dateKey: body.dateKey || getLocalDateKey(now),
        weekKey: body.weekKey || getLocalWeekKey(now),
        isParentAuthorized
      });

      if (!result.ok) {
        logEvent('action_rejected', { familyCode, actionType: body.action.type, status: result.status });
        return jsonResponse({ ok: false, error: result.error }, result.status || 400, env);
      }

      await env.COUPONIA_KV.put(kvKey, JSON.stringify(result.state));
      logEvent('action_applied', { familyCode, actionType: body.action.type, version: result.state.version });
      return jsonResponse({ ok: true, state: sanitizeState(result.state), effect: result.effect }, 200, env);
    }

    return jsonResponse({ ok: false, error: 'Methode nicht erlaubt.' }, 405, env);
  }
};
