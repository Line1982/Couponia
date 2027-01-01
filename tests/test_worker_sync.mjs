import test from 'node:test';
import assert from 'node:assert/strict';

import worker from '../cloudflare-worker/couponia-sync.js';
import { createDefaultFamilyState } from '../js/models.js';

function createMockKv() {
  const map = new Map();
  return {
    async get(key) {
      return map.has(key) ? map.get(key) : null;
    },
    async put(key, value) {
      map.set(key, String(value));
    }
  };
}

async function callWorker(env, method, path, body = null, headers = {}) {
  const req = new Request(`https://couponia-sync.example.workers.dev${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const res = await worker.fetch(req, env);
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  return { status: res.status, data, headers: res.headers };
}

test('Worker health check, CORS preflight, and full sync lifecycle', async () => {
  const env = { COUPONIA_KV: createMockKv() };

  // Health
  const health = await callWorker(env, 'GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.data.kvBound, true);

  // CORS preflight
  const preflight = await callWorker(env, 'OPTIONS', '/api/family/FAM-TEST-1234/action');
  assert.equal(preflight.status, 204);
  assert.ok(preflight.headers.get('Access-Control-Allow-Headers').includes('X-Parent-Pin'));

  // Create family
  const initialState = createDefaultFamilyState('2468', 'Familie Test');
  const created = await callWorker(env, 'POST', '/api/family/FAM-TEST-1234/create', {
    state: initialState,
    pin: '2468'
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.ok, true);
  assert.equal('parentPinHash' in created.data.state, false);
  assert.equal(created.data.state.pinIsDefault, false);

  // Duplicate code returns 409
  const dup = await callWorker(env, 'POST', '/api/family/FAM-TEST-1234/create', {
    state: initialState,
    pin: '2468'
  });
  assert.equal(dup.status, 409);

  // GET with sinceVersion unchanged
  const unchanged = await callWorker(env, 'GET', '/api/family/FAM-TEST-1234?sinceVersion=1');
  assert.equal(unchanged.status, 200);
  assert.equal(unchanged.data.unchanged, true);

  // verify-pin
  const wrongPin = await callWorker(env, 'POST', '/api/family/FAM-TEST-1234/verify-pin', null, { 'X-Parent-Pin': '9999' });
  assert.equal(wrongPin.data.valid, false);
  const rightPin = await callWorker(env, 'POST', '/api/family/FAM-TEST-1234/verify-pin', null, { 'X-Parent-Pin': '2468' });
  assert.equal(rightPin.data.valid, true);

  // Kid action works without PIN
  const kidAction = await callWorker(env, 'POST', '/api/family/FAM-TEST-1234/action', {
    action: { type: 'complete_task', childId: 'child_mia', taskId: 'task_bed' },
    dateKey: '2026-12-30',
    weekKey: '2026-W53'
  });
  assert.equal(kidAction.status, 200);
  assert.equal(kidAction.data.state.version, 2);
  assert.equal('parentPinHash' in kidAction.data.state, false);
  assert.equal(kidAction.data.state.children.find((c) => c.id === 'child_mia').points, 85);

  // Parent action denied without PIN or with wrong PIN
  const deniedNoPin = await callWorker(env, 'POST', '/api/family/FAM-TEST-1234/action', {
    action: { type: 'adjust_points', childId: 'child_mia', delta: 50, reason: 'Hack' }
  });
  assert.equal(deniedNoPin.status, 403);

  const deniedWrongPin = await callWorker(env, 'POST', '/api/family/FAM-TEST-1234/action', {
    action: { type: 'adjust_points', childId: 'child_mia', delta: 50, reason: 'Hack' }
  }, { 'X-Parent-Pin': '1111' });
  assert.equal(deniedWrongPin.status, 403);

  // Parent action allowed with right PIN
  const allowed = await callWorker(env, 'POST', '/api/family/FAM-TEST-1234/action', {
    action: { type: 'adjust_points', childId: 'child_mia', delta: 25, reason: 'Hilfe beim Einkauf' }
  }, { 'X-Parent-Pin': '2468' });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.data.state.version, 3);
  assert.equal(allowed.data.state.children.find((c) => c.id === 'child_mia').points, 110);
  assert.equal('parentPinHash' in allowed.data.state, false);

  // update_bonuses enforces PIN and configures automatic daily_bonus
  const bonusDenied = await callWorker(env, 'POST', '/api/family/FAM-TEST-1234/action', {
    action: {
      type: 'update_bonuses',
      dailyBonus: { active: true, threshold: 2, bonusPoints: 12 },
      streakBonus: { active: true, threshold: 5, bonusPoints: 25 }
    }
  });
  assert.equal(bonusDenied.status, 403);

  const bonusAllowed = await callWorker(env, 'POST', '/api/family/FAM-TEST-1234/action', {
    action: {
      type: 'update_bonuses',
      dailyBonus: { active: true, threshold: 2, bonusPoints: 12 },
      streakBonus: { active: true, threshold: 5, bonusPoints: 25 }
    }
  }, { 'X-Parent-Pin': '2468' });
  assert.equal(bonusAllowed.status, 200);
  assert.equal(bonusAllowed.data.effect.type, 'bonuses_updated');

  // Second task today automatically triggers daily_bonus (+12)
  const task2 = await callWorker(env, 'POST', '/api/family/FAM-TEST-1234/action', {
    action: { type: 'complete_task', childId: 'child_mia', taskId: 'task_teeth' },
    dateKey: '2026-12-30',
    weekKey: '2026-W53'
  });
  assert.equal(task2.status, 200);
  assert.equal(task2.data.effect.boosterBonus, 12);
  assert.equal(task2.data.effect.pointsEarned, 17);
  assert.equal(task2.data.state.children.find((c) => c.id === 'child_mia').points, 127);
});
