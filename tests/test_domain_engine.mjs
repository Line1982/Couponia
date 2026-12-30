import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createDefaultFamilyState,
  getRankForPoints,
  hashPin,
  sha256Hex
} from '../js/models.js';
import {
  applyFamilyAction,
  getChildBoosterStatus,
  getTaskStatusForChild
} from '../js/domain_engine.js';

const CTX_DAY1 = {
  nowIso: '2026-12-30T10:00:00.000Z',
  dateKey: '2026-12-30',
  weekKey: '2026-W53',
  isParentAuthorized: false
};

const CTX_DAY1_PARENT = { ...CTX_DAY1, isParentAuthorized: true };

test('pure-JS sha256Hex matches known NIST vector and PIN hash is deterministic', () => {
  assert.equal(
    sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
  const state = createDefaultFamilyState('4321', 'Familie Muster');
  assert.equal(state.familyName, 'Familie Muster');
  assert.equal(state.pinIsDefault, false);
  assert.equal(hashPin('4321', state.pinSalt), state.parentPinHash);
  assert.notEqual(hashPin('0000', state.pinSalt), state.parentPinHash);
});

test('direct task completion awards points, updates streak, rank, and prevents duplicates', () => {
  const initial = createDefaultFamilyState('1234');
  const miaBefore = initial.children.find((c) => c.id === 'child_mia');
  miaBefore.lastActiveDate = null;
  miaBefore.streakDays = 0;

  const res = applyFamilyAction(initial, {
    type: 'complete_task',
    childId: 'child_mia',
    taskId: 'task_bed'
  }, CTX_DAY1);

  assert.equal(res.ok, true);
  assert.equal(res.state.version, initial.version + 1);
  assert.equal(res.effect.type, 'earned');
  assert.equal(res.effect.pointsEarned, 10);

  const miaAfter = res.state.children.find((c) => c.id === 'child_mia');
  assert.equal(miaAfter.points, miaBefore.points + 10);
  assert.equal(miaAfter.lifetimePoints, miaBefore.lifetimePoints + 10);
  assert.equal(miaAfter.streakDays, 1);
  assert.equal(miaAfter.lastActiveDate, '2026-12-30');

  const dup = applyFamilyAction(res.state, {
    type: 'complete_task',
    childId: 'child_mia',
    taskId: 'task_bed'
  }, CTX_DAY1);
  assert.equal(dup.ok, false);
  assert.equal(dup.status, 409);

  // Next consecutive day increments streak and re-opens daily task
  const day2Res = applyFamilyAction(res.state, {
    type: 'complete_task',
    childId: 'child_mia',
    taskId: 'task_bed'
  }, {
    nowIso: '2026-12-31T08:00:00.000Z',
    dateKey: '2026-12-31',
    weekKey: '2026-W53',
    isParentAuthorized: false
  });
  assert.equal(day2Res.ok, true);
  assert.equal(day2Res.state.children.find((c) => c.id === 'child_mia').streakDays, 2);
});

test('who_first task awards first child and locks out second child', () => {
  const initial = createDefaultFamilyState('1234');
  const first = applyFamilyAction(initial, {
    type: 'complete_task',
    childId: 'child_mia',
    taskId: 'task_dishwasher'
  }, CTX_DAY1);
  assert.equal(first.ok, true);

  const leoStatus = getTaskStatusForChild(
    first.state,
    first.state.tasks.find((t) => t.id === 'task_dishwasher'),
    'child_leo',
    CTX_DAY1.dateKey,
    CTX_DAY1.weekKey
  );
  assert.equal(leoStatus.status, 'claimed_by_other');
  assert.equal(leoStatus.claimedByChildName, 'Mia');

  const second = applyFamilyAction(first.state, {
    type: 'complete_task',
    childId: 'child_leo',
    taskId: 'task_dishwasher'
  }, CTX_DAY1);
  assert.equal(second.ok, false);
  assert.equal(second.status, 409);
});

test('requiresApproval task waits for parent OK and supports approve/reject', () => {
  const initial = createDefaultFamilyState('1234');
  const submitted = applyFamilyAction(initial, {
    type: 'complete_task',
    childId: 'child_leo',
    taskId: 'task_room'
  }, CTX_DAY1);

  assert.equal(submitted.ok, true);
  assert.equal(submitted.effect.type, 'pending');
  assert.equal(submitted.state.pendingCompletions.length, 1);
  assert.equal(submitted.state.children.find((c) => c.id === 'child_leo').points, 45);

  const pendId = submitted.state.pendingCompletions[0].id;
  // Unauthorized approval rejected
  const denied = applyFamilyAction(submitted.state, { type: 'approve_pending', pendingId: pendId }, CTX_DAY1);
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 403);

  // Authorized approval grants points
  const approved = applyFamilyAction(submitted.state, { type: 'approve_pending', pendingId: pendId }, CTX_DAY1_PARENT);
  assert.equal(approved.ok, true);
  assert.equal(approved.state.pendingCompletions.length, 0);
  assert.equal(approved.state.children.find((c) => c.id === 'child_leo').points, 75);

  // Reject flow gives 0 points
  const reSubmit = applyFamilyAction(initial, { type: 'complete_task', childId: 'child_mia', taskId: 'task_room' }, CTX_DAY1);
  const rej = applyFamilyAction(reSubmit.state, { type: 'reject_pending', pendingId: reSubmit.state.pendingCompletions[0].id }, CTX_DAY1_PARENT);
  assert.equal(rej.ok, true);
  assert.equal(rej.state.pendingCompletions.length, 0);
  assert.equal(rej.state.children.find((c) => c.id === 'child_mia').points, 75);
});

test('Payback eCoupon boosters (2x multiplier, daily bonus, streak bonus) trigger accurately', () => {
  let state = createDefaultFamilyState('1234');
  // Activate 2x turbo and daily 3-task bonus for Mia
  let r = applyFamilyAction(state, { type: 'activate_booster', childId: 'child_mia', boosterId: 'boost_2x' }, CTX_DAY1);
  assert.equal(r.ok, true);
  state = r.state;

  r = applyFamilyAction(state, { type: 'activate_booster', childId: 'child_mia', boosterId: 'boost_daily3' }, CTX_DAY1);
  assert.equal(r.ok, true);
  state = r.state;

  // Task 1: bed (10 °P) -> doubled to 20 °P
  r = applyFamilyAction(state, { type: 'complete_task', childId: 'child_mia', taskId: 'task_bed' }, CTX_DAY1);
  assert.equal(r.ok, true);
  assert.equal(r.effect.pointsEarned, 20);
  assert.equal(r.effect.boosterBonus, 10);
  state = r.state;

  assert.equal(
    getChildBoosterStatus(state, state.boosters.find((b) => b.id === 'boost_2x'), 'child_mia', CTX_DAY1.dateKey, CTX_DAY1.weekKey).status,
    'used'
  );

  // Task 2: teeth (5 °P) -> normal
  r = applyFamilyAction(state, { type: 'complete_task', childId: 'child_mia', taskId: 'task_teeth' }, CTX_DAY1);
  assert.equal(r.effect.pointsEarned, 5);
  state = r.state;

  // Task 3: homework (15 °P) -> triggers daily3 (+15 bonus) = 30 °P!
  r = applyFamilyAction(state, { type: 'complete_task', childId: 'child_mia', taskId: 'task_homework' }, CTX_DAY1);
  assert.equal(r.effect.pointsEarned, 30);
  assert.equal(r.effect.boosterBonus, 15);
  state = r.state;

  // Streak bonus test: pre-set Mia to streak 4 yesterday so completing today reaches 5
  const mia = state.children.find((c) => c.id === 'child_mia');
  mia.streakDays = 4;
  mia.lastActiveDate = '2026-12-30';
  const nextDayCtx = { nowIso: '2026-12-31T09:00:00.000Z', dateKey: '2026-12-31', weekKey: '2026-W53', isParentAuthorized: false };
  r = applyFamilyAction(state, { type: 'activate_booster', childId: 'child_mia', boosterId: 'boost_streak5' }, nextDayCtx);
  assert.equal(r.ok, true);
  r = applyFamilyAction(r.state, { type: 'complete_task', childId: 'child_mia', taskId: 'task_bed' }, nextDayCtx);
  assert.equal(r.effect.streakDays, 5);
  assert.equal(r.effect.boosterBonus, 25);
  assert.equal(r.effect.pointsEarned, 35);
});

test('reward redemption creates voucher, preserves lifetimePoints, supports stamp/refund and rank progression', () => {
  const state = createDefaultFamilyState('1234');
  // Leo has 45 °P, cannot afford ice cream (50 °P)
  const failRes = applyFamilyAction(state, { type: 'redeem_reward', childId: 'child_leo', rewardId: 'rew_icecream' }, CTX_DAY1);
  assert.equal(failRes.ok, false);
  assert.equal(failRes.status, 400);

  // Mia has 75 °P, redeems media30 (30 °P)
  const redeemRes = applyFamilyAction(state, { type: 'redeem_reward', childId: 'child_mia', rewardId: 'rew_media30' }, CTX_DAY1);
  assert.equal(redeemRes.ok, true);
  assert.equal(redeemRes.effect.type, 'voucher_created');
  const mia = redeemRes.state.children.find((c) => c.id === 'child_mia');
  assert.equal(mia.points, 45);
  assert.equal(mia.lifetimePoints, 75);
  assert.equal(getRankForPoints(mia.lifetimePoints).current.title, 'Fleiß-Bienchen');

  const voucherId = redeemRes.effect.voucher.id;
  // Refund restores points
  const refundRes = applyFamilyAction(redeemRes.state, { type: 'refund_voucher', voucherId }, CTX_DAY1_PARENT);
  assert.equal(refundRes.ok, true);
  assert.equal(refundRes.state.children.find((c) => c.id === 'child_mia').points, 75);

  // Redeem again & stamp as redeemed
  const redeem2 = applyFamilyAction(refundRes.state, { type: 'redeem_reward', childId: 'child_mia', rewardId: 'rew_media30' }, CTX_DAY1);
  const stampRes = applyFamilyAction(redeem2.state, { type: 'stamp_voucher', voucherId: redeem2.effect.voucher.id }, CTX_DAY1_PARENT);
  assert.equal(stampRes.ok, true);
  assert.equal(stampRes.state.vouchers[0].status, 'redeemed');
});

test('undo_ledger reverts earned task and enforces parent auth on all parent actions', () => {
  const initial = createDefaultFamilyState('1234');
  const done = applyFamilyAction(initial, { type: 'complete_task', childId: 'child_mia', taskId: 'task_bed' }, CTX_DAY1);
  const ledgerId = done.state.ledger[0].id;

  const denied = applyFamilyAction(done.state, { type: 'undo_ledger', ledgerId }, CTX_DAY1);
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 403);

  const undone = applyFamilyAction(done.state, { type: 'undo_ledger', ledgerId }, CTX_DAY1_PARENT);
  assert.equal(undone.ok, true);
  assert.equal(undone.state.children.find((c) => c.id === 'child_mia').points, 75);
  assert.equal(undone.state.completions.length, 0);

  // Task can now be completed again
  const retry = applyFamilyAction(undone.state, { type: 'complete_task', childId: 'child_mia', taskId: 'task_bed' }, CTX_DAY1);
  assert.equal(retry.ok, true);
});
