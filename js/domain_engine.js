/**
 * Pure domain state engine for Sternenplan.
 * All mutations go through applyFamilyAction(state, action, context).
 * Shared identically by browser local mode, automated tests, and mirrored in Cloudflare Worker.
 */

import {
  CHILD_THEMES,
  PARENT_ACTION_TYPES,
  generateCouponCode,
  generateId,
  getLocalDateKey,
  getLocalWeekKey,
  getPeriodKey,
  getRankForPoints,
  getYesterdayDateKey,
  hashPin
} from './models.js';

const MAX_LEDGER_ENTRIES = 250;
const MAX_COMPLETIONS = 500;

function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

function fail(error, status = 400) {
  return { ok: false, error, status };
}

function isChildAssignedToTask(task, childId) {
  if (!task || !task.active) return false;
  if (task.assignment === 'specific') {
    return Array.isArray(task.assignedChildIds) && task.assignedChildIds.includes(childId);
  }
  return true;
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
  if (state.ledger.length > MAX_LEDGER_ENTRIES) {
    state.ledger.length = MAX_LEDGER_ENTRIES;
  }
}

export function getTaskStatusForChild(state, task, childId, dateKey, weekKey) {
  const periodKey = getPeriodKey(task.recurrence, dateKey, weekKey);
  const childrenMap = new Map(state.children.map((c) => [c.id, c]));

  const matchingCompletions = (state.completions || []).filter(
    (c) => c.taskId === task.id && c.periodKey === periodKey
  );
  const matchingPending = (state.pendingCompletions || []).filter(
    (p) => p.taskId === task.id && p.periodKey === periodKey
  );

  if (matchingCompletions.some((c) => c.childId === childId)) {
    return { status: 'completed_by_me', periodKey, claimedByChildName: null };
  }
  if (matchingPending.some((p) => p.childId === childId)) {
    return { status: 'pending_by_me', periodKey, claimedByChildName: null };
  }

  if (task.assignment === 'who_first') {
    const otherComp = matchingCompletions.find((c) => c.childId !== childId);
    if (otherComp) {
      const winner = childrenMap.get(otherComp.childId);
      return {
        status: 'claimed_by_other',
        periodKey,
        claimedByChildName: winner ? winner.name : 'Jemand anderes'
      };
    }
    const otherPend = matchingPending.find((p) => p.childId !== childId);
    if (otherPend) {
      const claimant = childrenMap.get(otherPend.childId);
      return {
        status: 'claimed_by_other',
        periodKey,
        pendingOther: true,
        claimedByChildName: claimant ? claimant.name : 'Jemand anderes'
      };
    }
  }

  return { status: 'available', periodKey, claimedByChildName: null };
}

export function getLiveStreakDays(child, dateKey) {
  if (!child || !child.lastActiveDate) return 0;
  if (child.lastActiveDate === dateKey || child.lastActiveDate === getYesterdayDateKey(dateKey)) {
    return Math.max(0, Number(child.streakDays) || 0);
  }
  return 0;
}

export function getBonusRules(state) {
  const list = (state && Array.isArray(state.boosters)) ? state.boosters : [];
  const dailyBonus = list.find((b) => b.type === 'daily_bonus') || {
    id: 'boost_daily3',
    title: 'Fleiß-Bonus',
    description: 'Mehrere Aufgaben an einem Tag erledigen für Extra-Sterne.',
    emoji: '🎯',
    type: 'daily_bonus',
    multiplier: 1,
    threshold: 3,
    bonusPoints: 15,
    recurrence: 'daily',
    active: false
  };
  const streakBonus = list.find((b) => b.type === 'streak_bonus') || {
    id: 'boost_streak5',
    title: 'Serien-Bonus',
    description: 'Mehrere Tage in Folge aktiv bleiben für Extra-Sterne.',
    emoji: '🔥',
    type: 'streak_bonus',
    multiplier: 1,
    threshold: 5,
    bonusPoints: 25,
    recurrence: 'weekly',
    active: false
  };
  return { dailyBonus, streakBonus };
}

export function getChildBoosterStatus(state, booster, childId, dateKey, weekKey) {
  const defaultRecurrence = booster.type === 'streak_bonus' ? 'weekly' : 'daily';
  const periodKey = getPeriodKey(booster.recurrence || defaultRecurrence, dateKey, weekKey);
  const record = (state.activeBoosters || []).find(
    (b) => b.boosterId === booster.id && b.childId === childId && b.periodKey === periodKey
  );
  const child = (state.children || []).find((c) => c.id === childId);
  const completionsToday = (state.completions || []).filter(
    (c) => c.childId === childId && c.dateKey === dateKey
  ).length;
  const threshold = Math.max(1, Number(booster.threshold) || 1);
  const bonusPoints = Math.max(1, Math.round(Number(booster.bonusPoints) || 10));

  let progress = 0;
  if (booster.type === 'daily_bonus') {
    progress = Math.min(threshold, completionsToday);
  } else if (booster.type === 'streak_bonus') {
    progress = Math.min(threshold, getLiveStreakDays(child, dateKey));
  } else {
    progress = record && record.status === 'used' ? 1 : 0;
  }

  let status = 'active';
  if (!booster.active) {
    status = 'inactive';
  } else if (record && record.status === 'used') {
    status = 'used';
  }

  return {
    status,
    periodKey,
    progress,
    threshold,
    remaining: Math.max(0, threshold - progress),
    progressPct: Math.min(100, Math.round((progress / threshold) * 100)),
    bonusPoints
  };
}

function awardTaskCompletion(state, child, task, context, periodKey) {
  const { nowIso, dateKey, weekKey } = context;
  const oldRank = getRankForPoints(child.lifetimePoints);

  // Update daily streak
  if (child.lastActiveDate !== dateKey) {
    const yesterday = getYesterdayDateKey(dateKey);
    if (child.lastActiveDate === yesterday) {
      child.streakDays = (Number(child.streakDays) || 0) + 1;
    } else {
      child.streakDays = 1;
    }
    child.lastActiveDate = dateKey;
  }

  const basePoints = Math.max(1, Math.round(Number(task.points) || 1));
  let pointsEarned = basePoints;
  let boosterBonus = 0;
  const triggeredBoosters = [];

  // Record completion BEFORE checking daily_bonus threshold
  const completionId = generateId('cmp');
  state.completions.unshift({
    id: completionId,
    taskId: task.id,
    childId: child.id,
    periodKey,
    dateKey,
    weekKey,
    createdAt: nowIso
  });
  if (state.completions.length > MAX_COMPLETIONS) {
    state.completions.length = MAX_COMPLETIONS;
  }

  const completionsToday = state.completions.filter(
    (c) => c.childId === child.id && c.dateKey === dateKey
  ).length;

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

  const note = triggeredBoosters.length > 0
    ? `Bonus: ${triggeredBoosters.map((b) => b.title).join(', ')}`
    : '';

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
    note
  });

  const newRank = getRankForPoints(child.lifetimePoints);
  const leveledUp = newRank.current.min > oldRank.current.min;

  return {
    type: 'earned',
    childId: child.id,
    childName: child.name,
    taskTitle: task.title,
    basePoints,
    boosterBonus,
    pointsEarned,
    triggeredBoosters,
    leveledUp,
    newRank: newRank.current,
    streakDays: child.streakDays
  };
}

export function applyFamilyAction(inputState, action, rawContext = {}) {
  if (!inputState || typeof inputState !== 'object') {
    return fail('Ungültiger Familienstatus.', 400);
  }
  if (!action || typeof action.type !== 'string') {
    return fail('Ungültige Aktion.', 400);
  }

  const now = rawContext.nowIso ? new Date(rawContext.nowIso) : new Date();
  const context = {
    nowIso: rawContext.nowIso || now.toISOString(),
    dateKey: rawContext.dateKey || getLocalDateKey(now),
    weekKey: rawContext.weekKey || getLocalWeekKey(now),
    isParentAuthorized: Boolean(rawContext.isParentAuthorized)
  };

  if (PARENT_ACTION_TYPES.has(action.type) && !context.isParentAuthorized) {
    return fail('Eltern-PIN erforderlich.', 403);
  }

  const state = cloneState(inputState);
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
      if (!isChildAssignedToTask(task, child.id)) {
        return fail('Diese Aufgabe ist nicht für dieses Kind zugewiesen.', 400);
      }

      const statusInfo = getTaskStatusForChild(state, task, child.id, context.dateKey, context.weekKey);
      if (statusInfo.status === 'completed_by_me') {
        return fail('Diese Aufgabe hast du schon erledigt!', 409);
      }
      if (statusInfo.status === 'pending_by_me') {
        return fail('Diese Aufgabe wartet schon auf Eltern-OK.', 409);
      }
      if (statusInfo.status === 'claimed_by_other') {
        return fail(`Schon geschnappt von ${statusInfo.claimedByChildName}!`, 409);
      }

      if (task.requiresApproval && !context.isParentAuthorized) {
        state.pendingCompletions.unshift({
          id: generateId('pend'),
          taskId: task.id,
          childId: child.id,
          periodKey: statusInfo.periodKey,
          dateKey: context.dateKey,
          weekKey: context.weekKey,
          createdAt: context.nowIso
        });
        effect = {
          type: 'pending',
          childId: child.id,
          taskTitle: task.title,
          taskEmoji: task.emoji
        };
      } else {
        effect = awardTaskCompletion(state, child, task, context, statusInfo.periodKey);
      }
      break;
    }

    case 'activate_booster': {
      const child = state.children.find((c) => c.id === action.childId);
      const booster = state.boosters.find((b) => b.id === action.boosterId && b.active);
      if (!child) return fail('Kind nicht gefunden.', 404);
      if (!booster) return fail('Booster nicht gefunden oder inaktiv.', 404);

      const bStatus = getChildBoosterStatus(state, booster, child.id, context.dateKey, context.weekKey);
      if (bStatus.status === 'activated') {
        return fail('Dieser Booster ist schon aktiviert!', 409);
      }
      if (bStatus.status === 'used') {
        return fail('Dieser Booster wurde schon genutzt.', 409);
      }

      state.activeBoosters.push({
        id: generateId('ab'),
        boosterId: booster.id,
        childId: child.id,
        periodKey: bStatus.periodKey,
        status: 'activated',
        activatedAt: context.nowIso,
        usedAt: null
      });
      effect = {
        type: 'booster_activated',
        childId: child.id,
        boosterTitle: booster.title,
        boosterEmoji: booster.emoji
      };
      break;
    }

    case 'redeem_reward': {
      const child = state.children.find((c) => c.id === action.childId);
      const reward = state.rewards.find((r) => r.id === action.rewardId && r.active);
      if (!child) return fail('Kind nicht gefunden.', 404);
      if (!reward) return fail('Prämie nicht gefunden oder inaktiv.', 404);

      const cost = Math.max(1, Math.round(Number(reward.cost) || 1));
      if ((Number(child.points) || 0) < cost) {
        return fail(`Es fehlen noch ${cost - (Number(child.points) || 0)} ⭐.`, 400);
      }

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

      effect = {
        type: 'voucher_created',
        childId: child.id,
        voucher
      };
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
      if (!child || !task) {
        return fail('Kind oder Aufgabe existiert nicht mehr.', 404);
      }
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
      if (voucher.status !== 'active') {
        return fail('Dieser Gutschein ist nicht mehr aktiv.', 409);
      }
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
      if (voucher.status !== 'active') {
        return fail('Nur aktive Gutscheine können erstattet werden.', 409);
      }
      const child = state.children.find((c) => c.id === voucher.childId);
      voucher.status = 'refunded';
      voucher.redeemedAt = context.nowIso;
      if (child) {
        child.points = Math.max(0, (Number(child.points) || 0) + Number(voucher.cost || 0));
      }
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
      if (entry.reverted || entry.type !== 'task_earned') {
        return fail('Dieser Eintrag kann nicht rückgängig gemacht werden.', 400);
      }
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
      const reason = String(action.reason || '').trim() || (delta > 0 ? 'Eltern-Bonus' : 'Sterne-Abzug');

      child.points = Math.max(0, (Number(child.points) || 0) + delta);
      if (delta > 0) {
        child.lifetimePoints = Math.max(0, (Number(child.lifetimePoints) || 0) + delta);
      }
      pushLedger(state, {
        createdAt: context.nowIso,
        childId: child.id,
        type: 'manual_adjust',
        title: reason,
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
      const theme = CHILD_THEMES[input.theme] ? input.theme : 'galaxy';
      const avatar = String(input.avatar || '🌟').trim() || '🌟';

      const existing = input.id ? state.children.find((c) => c.id === input.id) : null;
      if (existing) {
        existing.name = name;
        existing.avatar = avatar;
        existing.theme = theme;
        effect = { type: 'child_saved', childId: existing.id };
      } else {
        const startPts = Math.max(0, Math.round(Number(input.points) || 0));
        const newChild = {
          id: generateId('child'),
          name,
          avatar,
          theme,
          points: startPts,
          lifetimePoints: startPts,
          streakDays: 0,
          lastActiveDate: null,
          wishlistRewardId: null
        };
        state.children.push(newChild);
        effect = { type: 'child_saved', childId: newChild.id };
      }
      break;
    }

    case 'delete_child': {
      if (state.children.length <= 1) {
        return fail('Mindestens ein Kind muss angelegt bleiben.', 400);
      }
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
      const points = Math.max(1, Math.min(500, Math.round(Number(input.points) || 10)));
      const recurrence = ['daily', 'weekly', 'once'].includes(input.recurrence) ? input.recurrence : 'daily';
      const assignment = ['all', 'who_first', 'specific'].includes(input.assignment) ? input.assignment : 'all';
      const assignedChildIds = assignment === 'specific' && Array.isArray(input.assignedChildIds)
        ? input.assignedChildIds.filter((id) => state.children.some((c) => c.id === id))
        : [];
      const data = {
        title,
        description: String(input.description || '').trim(),
        emoji: String(input.emoji || '⭐').trim() || '⭐',
        points,
        recurrence,
        assignment,
        assignedChildIds,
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
      const cost = Math.max(1, Math.min(5000, Math.round(Number(input.cost) || 30)));
      const data = {
        title,
        description: String(input.description || '').trim(),
        emoji: String(input.emoji || '🎁').trim() || '🎁',
        cost,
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
      const existing = getBonusRules(state);
      const dailyInput = action.dailyBonus || {};
      const streakInput = action.streakBonus || {};

      const dailyRule = {
        id: existing.dailyBonus.id || 'boost_daily3',
        title: 'Fleiß-Bonus',
        description: 'Mehrere Aufgaben an einem Tag erledigen für Extra-Sterne.',
        emoji: '🎯',
        type: 'daily_bonus',
        multiplier: 1,
        threshold: Math.max(1, Math.min(30, Math.round(Number(dailyInput.threshold) || existing.dailyBonus.threshold || 3))),
        bonusPoints: Math.max(1, Math.min(500, Math.round(Number(dailyInput.bonusPoints) || existing.dailyBonus.bonusPoints || 15))),
        recurrence: 'daily',
        active: Boolean(dailyInput.active)
      };

      const streakRule = {
        id: existing.streakBonus.id || 'boost_streak5',
        title: 'Serien-Bonus',
        description: 'Mehrere Tage in Folge aktiv bleiben für Extra-Sterne.',
        emoji: '🔥',
        type: 'streak_bonus',
        multiplier: 1,
        threshold: Math.max(1, Math.min(30, Math.round(Number(streakInput.threshold) || existing.streakBonus.threshold || 5))),
        bonusPoints: Math.max(1, Math.min(500, Math.round(Number(streakInput.bonusPoints) || existing.streakBonus.bonusPoints || 25))),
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
        if (!/^\d{4,8}$/.test(trimmed)) {
          return fail('Die Eltern-PIN muss aus 4 bis 8 Ziffern bestehen.', 400);
        }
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
      const preservedHash = state.parentPinHash;
      const preservedSalt = state.pinSalt;
      const preservedIsDefault = state.pinIsDefault;
      const restored = cloneState(next);
      restored.parentPinHash = restored.parentPinHash || preservedHash;
      restored.pinSalt = restored.pinSalt || preservedSalt;
      restored.pinIsDefault = restored.pinHash ? Boolean(restored.pinIsDefault) : preservedIsDefault;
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
