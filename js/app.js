/**
 * Main controller for Couponia PWA.
 * Coordinates IndexedDB persistence, Cloudflare/local sync, parent PIN lock,
 * tactile audio/confetti feedback, and responsive rendering.
 */

import {
  AVATAR_CHOICES,
  BOOSTER_EMOJIS,
  CHILD_THEMES,
  PARENT_ACTION_TYPES,
  REWARD_EMOJIS,
  TASK_EMOJIS,
  createDefaultFamilyState,
  generateFamilyCode,
  getLocalDateKey,
  getLocalWeekKey,
  hashPin,
  normalizeFamilyCode
} from './models.js';
import { applyFamilyAction } from './domain_engine.js';
import {
  loadDeviceConfig,
  loadFamilyState,
  requestPersistentStorage,
  saveDeviceConfig,
  saveFamilyState
} from './db.js';
import {
  buildInviteUrl,
  checkHealth,
  clearInviteQueryParam,
  createRemoteFamily,
  fetchRemoteFamily,
  normalizeBaseUrl,
  parseInviteFromLocation,
  sendRemoteAction,
  verifyRemotePin
} from './sync_service.js';
import {
  launchConfetti,
  playCoin,
  playCouponSnap,
  playError,
  playFanfare,
  playPending,
  playStamp,
  setSoundEnabled,
  showPointsBurst
} from './fx_service.js';
import {
  escapeHtml,
  renderChildSwitcher,
  renderCouponsView,
  renderHero,
  renderHistoryView,
  renderParentView,
  renderRewardsView,
  renderTasksView
} from './ui_render.js';

const POLL_INTERVAL_MS = 12000;
const SESSION_UNLOCK_MS = 15 * 60 * 1000;

let state = null;
let deviceConfig = null;
let activeTab = 'tasks';
let parentTab = 'approvals';
let taskFilter = 'all';
let syncStatus = 'local'; // 'local' | 'online' | 'syncing' | 'error'
let syncTimer = null;

// Parent PIN modal runtime state
let enteredPin = '';
let sessionParentPin = '';
let pinCallback = null;

function isParentUnlocked() {
  if (sessionParentPin) return true;
  if (deviceConfig && deviceConfig.rememberedPin) {
    sessionParentPin = deviceConfig.rememberedPin;
    return true;
  }
  if (deviceConfig && deviceConfig.parentUnlockedUntil > Date.now() && sessionParentPin) {
    return true;
  }
  return false;
}

function getActiveChild() {
  if (!state || !Array.isArray(state.children) || state.children.length === 0) return null;
  let child = state.children.find((c) => c.id === deviceConfig.activeChildId);
  if (!child) {
    child = state.children[0];
    deviceConfig.activeChildId = child.id;
  }
  return child;
}

function showToast(message, kind = 'info') {
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 2900);
}

function updateSyncIndicator(status, labelOverride = null) {
  syncStatus = status;
  const dot = document.getElementById('syncDot');
  const txt = document.getElementById('syncPillText');
  if (!dot || !txt) return;
  dot.className = 'sync-dot';
  if (status === 'online') {
    dot.classList.add('online');
    txt.textContent = labelOverride || 'Sync';
  } else if (status === 'syncing') {
    dot.classList.add('syncing');
    txt.textContent = labelOverride || 'Sync…';
  } else if (status === 'error') {
    dot.classList.add('error');
    txt.textContent = labelOverride || 'Offline';
  } else {
    txt.textContent = labelOverride || 'Lokal';
  }
}

function updateBadges() {
  const pendingCount = (state.pendingCompletions || []).length;
  const activeVouchersCount = (state.vouchers || []).filter((v) => v.status === 'active').length;
  const parentBadgeTotal = pendingCount + activeVouchersCount;

  const activeChild = getActiveChild();
  const childActiveVouchers = activeChild
    ? (state.vouchers || []).filter((v) => v.childId === activeChild.id && v.status === 'active').length
    : 0;

  const setBadge = (id, count) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (count > 0) {
      el.textContent = String(count);
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  };

  setBadge('headerParentBadge', parentBadgeTotal);
  setBadge('dockParentBadge', parentBadgeTotal);
  setBadge('dockCouponsBadge', childActiveVouchers);

  const lockBtn = document.getElementById('parentLockBtn');
  const lockIcon = document.getElementById('parentLockIcon');
  if (lockBtn && lockIcon) {
    const unlocked = isParentUnlocked();
    lockBtn.classList.toggle('unlocked', unlocked);
    lockIcon.textContent = unlocked ? '🔓' : '🔒';
  }
}

function renderAll() {
  if (!state) return;
  const activeChild = getActiveChild();
  const dateKey = getLocalDateKey();
  const weekKey = getLocalWeekKey();

  const theme = activeChild && CHILD_THEMES[activeChild.theme] ? activeChild.theme : 'berry';
  document.documentElement.setAttribute('data-child-theme', theme);

  const familyLabel = document.getElementById('familyNameLabel');
  if (familyLabel) familyLabel.textContent = state.familyName || 'Unsere Familie';

  const soundIcon = document.getElementById('soundIcon');
  if (soundIcon) soundIcon.textContent = deviceConfig.soundEnabled ? '🔊' : '🔇';

  const switcher = document.getElementById('childSwitcher');
  if (switcher && activeChild) {
    switcher.innerHTML = renderChildSwitcher(state, activeChild.id);
  }

  const hero = document.getElementById('heroContainer');
  const view = document.getElementById('viewContainer');
  const unlocked = isParentUnlocked();

  if (hero) {
    hero.innerHTML = (activeTab === 'parent' || !activeChild)
      ? ''
      : renderHero(state, activeChild, dateKey, weekKey);
  }

  if (view && activeChild) {
    if (activeTab === 'tasks') {
      view.innerHTML = renderTasksView(state, activeChild, dateKey, weekKey, taskFilter);
    } else if (activeTab === 'coupons') {
      view.innerHTML = renderCouponsView(state, activeChild, dateKey, weekKey, unlocked);
    } else if (activeTab === 'rewards') {
      view.innerHTML = renderRewardsView(state, activeChild);
    } else if (activeTab === 'history') {
      view.innerHTML = renderHistoryView(state, activeChild, unlocked);
    } else if (activeTab === 'parent') {
      view.innerHTML = renderParentView(state, parentTab, unlocked, deviceConfig);
    }
  }

  document.querySelectorAll('.dock-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === activeTab);
  });

  updateBadges();
}

function handleActionEffect(effect, originEl = null) {
  if (!effect) return;
  if (effect.type === 'earned') {
    const bonusText = effect.boosterBonus > 0 ? ` (inkl. +${effect.boosterBonus} Booster!)` : '';
    showPointsBurst(`+${effect.pointsEarned} °P`, originEl);
    if (effect.leveledUp) {
      playFanfare();
      launchConfetti('big');
      showToast(`🎉 LEVEL UP! ${effect.newRank.emoji} ${effect.newRank.title} (+${effect.pointsEarned} °P${bonusText})`, 'success');
    } else if (effect.boosterBonus > 0) {
      playFanfare();
      launchConfetti('big');
      showToast(`⚡ BOOSTER! +${effect.pointsEarned} °P${bonusText}`, 'success');
    } else {
      playCoin();
      launchConfetti('normal');
      showToast(`Super! +${effect.pointsEarned} °P gesammelt!`, 'success');
    }
  } else if (effect.type === 'pending') {
    playPending();
    showToast(`⏳ „${effect.taskTitle}“ gemeldet – wartet auf Eltern-OK.`, 'info');
  } else if (effect.type === 'booster_activated') {
    playCouponSnap();
    showToast(`⚡ eCoupon „${effect.boosterTitle}“ aktiviert!`, 'success');
  } else if (effect.type === 'voucher_created') {
    playFanfare();
    launchConfetti('big');
    showToast(`🎟️ Coupon erstellt: ${effect.voucher.rewardTitle} (${effect.voucher.code})`, 'success');
  } else if (effect.type === 'voucher_stamped') {
    playStamp();
    showToast(`✅ Coupon „${effect.voucher.rewardTitle}“ entwertet!`, 'success');
  } else if (effect.type === 'voucher_refunded') {
    showToast(`↩️ ${effect.voucher.cost} °P wurden erstattet.`, 'info');
  } else if (effect.type === 'points_adjusted') {
    const sign = effect.delta > 0 ? '+' : '';
    showToast(`${effect.childName}: ${sign}${effect.delta} °P angepasst.`, 'success');
  } else if (effect.type === 'wishlist_updated') {
    showToast(effect.rewardTitle ? `⭐ Wunschziel: ${effect.rewardTitle}` : 'Wunschziel entfernt.', 'info');
  } else if (effect.type === 'ledger_reverted') {
    showToast(`↩️ Aufgabe rückgängig gemacht (${effect.pointsDelta} °P).`, 'info');
  } else if (effect.type === 'settings_updated') {
    showToast('✅ Einstellungen gespeichert!', 'success');
  }
}

async function dispatchAction(action, { originEl = null } = {}) {
  const isParentAction = PARENT_ACTION_TYPES.has(action.type);
  if (isParentAction && !isParentUnlocked()) {
    openPinModal(() => dispatchAction(action, { originEl }));
    return false;
  }

  const dateKey = getLocalDateKey();
  const weekKey = getLocalWeekKey();
  const useRemote = Boolean(deviceConfig.familyCode);

  if (useRemote) {
    updateSyncIndicator('syncing');
    try {
      const res = await sendRemoteAction(
        deviceConfig.syncUrl,
        deviceConfig.familyCode,
        action,
        isParentAction ? sessionParentPin : '',
        dateKey,
        weekKey
      );
      if (res.ok && res.state) {
        state = res.state;
        await saveFamilyState(state);
        updateSyncIndicator('online');
        handleActionEffect(res.effect, originEl);
        renderAll();
        return true;
      }
      if (res.status === 403) {
        sessionParentPin = '';
        deviceConfig.rememberedPin = '';
        await saveDeviceConfig(deviceConfig);
        playError();
        showToast('Eltern-PIN ungültig – bitte neu entsperren.', 'error');
        renderAll();
        return false;
      }
      playError();
      updateSyncIndicator('online');
      showToast(res.error || 'Aktion konnte nicht ausgeführt werden.', 'error');
      return false;
    } catch {
      updateSyncIndicator('error');
      showToast('Keine Verbindung zum Sync-Server. Bitte kurz erneut versuchen.', 'error');
      return false;
    }
  }

  // Local-only mode
  const res = applyFamilyAction(state, action, {
    dateKey,
    weekKey,
    isParentAuthorized: isParentAction ? isParentUnlocked() : false
  });
  if (!res.ok) {
    playError();
    showToast(res.error || 'Aktion fehlgeschlagen.', 'error');
    return false;
  }
  state = res.state;
  await saveFamilyState(state);
  handleActionEffect(res.effect, originEl);
  renderAll();
  return true;
}

async function pullRemoteState(force = false) {
  if (!deviceConfig.familyCode) return false;
  try {
    const since = force ? null : (state ? state.version : null);
    const res = await fetchRemoteFamily(deviceConfig.syncUrl, deviceConfig.familyCode, since);
    if (!res.ok) {
      updateSyncIndicator('error');
      return false;
    }
    updateSyncIndicator('online');
    if (res.unchanged) return true;
    const remote = res.state;
    // KV stale-read guard: never overwrite with older or equal version unless forced
    if (!remote) return false;
    if (force || !state || Number(remote.version) > Number(state.version)) {
      state = remote;
      await saveFamilyState(state);
      renderAll();
    }
    return true;
  } catch {
    updateSyncIndicator('error');
    return false;
  }
}

function restartPolling() {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  if (deviceConfig.familyCode) {
    syncTimer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        pullRemoteState(false);
      }
    }, POLL_INTERVAL_MS);
  }
}

/* ---------------- PIN Modal ---------------- */
function renderPinDots() {
  const dots = document.getElementById('pinDots');
  if (dots) {
    const maxLen = Math.max(4, enteredPin.length);
    dots.innerHTML = Array.from({ length: maxLen }, (_, idx) => (
      `<span class="pin-dot ${idx < enteredPin.length ? 'filled' : ''}"></span>`
    )).join('');
  }
  const submitBtn = document.getElementById('pinSubmitBtn');
  if (submitBtn) {
    submitBtn.disabled = enteredPin.length < 4;
  }
}

function openPinModal(onUnlocked = null) {
  enteredPin = '';
  pinCallback = onUnlocked;
  const modal = document.getElementById('pinModal');
  const err = document.getElementById('pinErrorMsg');
  const hint = document.getElementById('pinDefaultHint');
  const remember = document.getElementById('pinRememberCheckbox');
  if (err) err.classList.add('hidden');
  if (hint) hint.classList.toggle('hidden', !(state && state.pinIsDefault));
  if (remember) remember.checked = Boolean(deviceConfig.rememberedPin);
  renderPinDots();
  modal.classList.remove('hidden');
}

function closePinModal() {
  document.getElementById('pinModal').classList.add('hidden');
  enteredPin = '';
  pinCallback = null;
}

async function verifyAndUnlockPin(pin, { showErrorOnFail = true } = {}) {
  const remember = Boolean(document.getElementById('pinRememberCheckbox')?.checked);
  let valid = false;

  if (deviceConfig.familyCode) {
    try {
      const res = await verifyRemotePin(deviceConfig.syncUrl, deviceConfig.familyCode, pin);
      valid = Boolean(res.ok && res.valid);
    } catch {
      if (showErrorOnFail) {
        showToast('Sync-Server nicht erreichbar.', 'error');
      }
      return false;
    }
  } else {
    valid = hashPin(pin, state.pinSalt) === state.parentPinHash;
  }

  if (!valid) {
    if (showErrorOnFail && pin === enteredPin) {
      playError();
      enteredPin = '';
      renderPinDots();
      document.getElementById('pinErrorMsg')?.classList.remove('hidden');
    }
    return false;
  }

  // Avoid unlocking from a stale request if the modal was closed in the meantime
  if (document.getElementById('pinModal')?.classList.contains('hidden')) {
    return false;
  }

  sessionParentPin = pin;
  deviceConfig.parentUnlockedUntil = Date.now() + SESSION_UNLOCK_MS;
  deviceConfig.rememberedPin = remember ? pin : '';
  await saveDeviceConfig(deviceConfig);

  playCoin();
  const cb = pinCallback;
  closePinModal();
  renderAll();
  if (typeof cb === 'function') {
    await cb();
  }
  return true;
}

/* ---------------- Generic Editor / Confirm Modals ---------------- */
function openEditorModal(title, htmlContent) {
  document.getElementById('editorModalTitle').textContent = title;
  document.getElementById('editorModalBody').innerHTML = htmlContent;
  document.getElementById('editorModal').classList.remove('hidden');
}

function closeEditorModal() {
  document.getElementById('editorModal').classList.add('hidden');
  document.getElementById('editorModalBody').innerHTML = '';
}

function wireEmojiPicker(container) {
  container.querySelectorAll('.emoji-picker').forEach((picker) => {
    const hiddenInput = container.querySelector(`#${picker.dataset.target}`);
    picker.addEventListener('click', (e) => {
      const btn = e.target.closest('.emoji-opt');
      if (!btn) return;
      picker.querySelectorAll('.emoji-opt').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      if (hiddenInput) hiddenInput.value = btn.dataset.emoji;
    });
  });
}

function openRedeemConfirmModal(rewardId) {
  const child = getActiveChild();
  const reward = state.rewards.find((r) => r.id === rewardId && r.active);
  if (!child || !reward) return;

  openEditorModal('🎁 Prämie einlösen?', `
    <div style="text-align:center;margin-bottom:14px;">
      <div style="font-size:52px;margin-bottom:6px;">${escapeHtml(reward.emoji)}</div>
      <h3 style="margin:0 0 6px;font-size:20px;font-weight:900;">${escapeHtml(reward.title)}</h3>
      <p class="modal-desc">${escapeHtml(reward.description || '')}</p>
      <div class="points-chip" style="display:inline-flex;font-size:17px;">${reward.cost} °P → Kassen-Coupon</div>
      <p style="font-size:12px;font-weight:700;color:#64748b;margin-top:10px;">
        Danach hast du noch <strong>${Math.max(0, child.points - reward.cost)} °P</strong> übrig.
      </p>
    </div>
    <div class="form-row-2">
      <button type="button" class="btn-3d btn-soft" data-modal-close>Abbrechen</button>
      <button type="button" class="btn-3d btn-green" id="confirmRedeemBtn">Ja, einlösen!</button>
    </div>
  `);

  document.getElementById('confirmRedeemBtn').addEventListener('click', async () => {
    const ok = await dispatchAction({ type: 'redeem_reward', childId: child.id, rewardId: reward.id });
    if (ok) {
      closeEditorModal();
      activeTab = 'coupons';
      renderAll();
    }
  });
}

function openVoucherShowModal(voucherId) {
  const v = state.vouchers.find((item) => item.id === voucherId);
  if (!v) return;
  openEditorModal('🎟️ Coupon vorzeigen', `
    <div class="coupon-card voucher-active" style="margin-bottom:14px;">
      <div class="coupon-top">
        <div class="coupon-badge-icon">${escapeHtml(v.rewardEmoji)}</div>
        <div>
          <h3 class="task-title">${escapeHtml(v.rewardTitle)}</h3>
          <p class="task-desc">Zeige diesen Gutschein Mama oder Papa zum Entwerten!</p>
        </div>
      </div>
      <div class="coupon-barcode"></div>
      <div class="voucher-code-row"><span>${escapeHtml(v.code)}</span><span>${v.cost} °P</span></div>
    </div>
    <div class="form-row-2">
      <button type="button" class="btn-3d btn-soft" data-modal-close>Schließen</button>
      <button type="button" class="btn-3d btn-green" id="modalStampVoucherBtn">🔓 Entwerten</button>
    </div>
  `);
  document.getElementById('modalStampVoucherBtn').addEventListener('click', async () => {
    const ok = await dispatchAction({ type: 'stamp_voucher', voucherId: v.id });
    if (ok) closeEditorModal();
  });
}

function openTaskEditor(taskId = null) {
  const existing = taskId ? state.tasks.find((t) => t.id === taskId) : null;
  const emoji = existing ? existing.emoji : '🛏️';
  const assignment = existing ? existing.assignment : 'all';
  const selectedIds = new Set(existing && Array.isArray(existing.assignedChildIds) ? existing.assignedChildIds : []);

  openEditorModal(existing ? 'Aufgabe bearbeiten' : 'Neue Aufgabe', `
    <form class="form-stack" id="taskForm">
      <div class="form-field">
        <label>Symbol</label>
        <input type="hidden" id="taskEmojiInput" value="${escapeHtml(emoji)}">
        <div class="emoji-picker" data-target="taskEmojiInput">
          ${TASK_EMOJIS.map((em) => `<button type="button" class="emoji-opt ${em === emoji ? 'selected' : ''}" data-emoji="${em}">${em}</button>`).join('')}
        </div>
      </div>
      <div class="form-field">
        <label for="taskTitleInput">Titel</label>
        <input id="taskTitleInput" class="form-input" required value="${escapeHtml(existing ? existing.title : '')}" placeholder="z. B. Zimmer aufräumen">
      </div>
      <div class="form-field">
        <label for="taskDescInput">Beschreibung (optional)</label>
        <input id="taskDescInput" class="form-input" value="${escapeHtml(existing ? existing.description : '')}" placeholder="Kurzer Hinweis für die Kinder">
      </div>
      <div class="form-row-2">
        <div class="form-field">
          <label for="taskPointsInput">Punkte (°P)</label>
          <input id="taskPointsInput" class="form-input" type="number" min="1" max="500" required value="${existing ? existing.points : 10}">
        </div>
        <div class="form-field">
          <label for="taskRecurrenceInput">Wiederholung</label>
          <select id="taskRecurrenceInput" class="form-select">
            <option value="daily" ${!existing || existing.recurrence === 'daily' ? 'selected' : ''}>Täglich</option>
            <option value="weekly" ${existing && existing.recurrence === 'weekly' ? 'selected' : ''}>Wöchentlich</option>
            <option value="once" ${existing && existing.recurrence === 'once' ? 'selected' : ''}>Einmalig</option>
          </select>
        </div>
      </div>
      <div class="form-field">
        <label for="taskAssignInput">Für wen?</label>
        <select id="taskAssignInput" class="form-select">
          <option value="all" ${assignment === 'all' ? 'selected' : ''}>Alle Kinder (jedes darf abhaken)</option>
          <option value="who_first" ${assignment === 'who_first' ? 'selected' : ''}>Familien-Aufgabe (wer zuerst kommt)</option>
          <option value="specific" ${assignment === 'specific' ? 'selected' : ''}>Nur bestimmte Kinder</option>
        </select>
      </div>
      <div class="form-field ${assignment === 'specific' ? '' : 'hidden'}" id="taskChildrenWrap">
        <label>Kinder auswählen</label>
        <div class="checkbox-list">
          ${state.children.map((c) => `
            <label class="checkbox-chip">
              <input type="checkbox" name="assignedChild" value="${escapeHtml(c.id)}" ${selectedIds.has(c.id) ? 'checked' : ''}>
              ${escapeHtml(c.avatar)} ${escapeHtml(c.name)}
            </label>
          `).join('')}
        </div>
      </div>
      <label class="toggle-row">
        <input type="checkbox" id="taskApprovalInput" ${existing && existing.requiresApproval ? 'checked' : ''}>
        <span>Erst nach Eltern-OK Punkte gutschreiben</span>
      </label>
      <label class="toggle-row">
        <input type="checkbox" id="taskActiveInput" ${!existing || existing.active ? 'checked' : ''}>
        <span>Aufgabe ist aktiv sichtbar</span>
      </label>
      <button type="submit" class="btn-3d btn-primary btn-block">Speichern</button>
    </form>
  `);

  const body = document.getElementById('editorModalBody');
  wireEmojiPicker(body);
  document.getElementById('taskAssignInput').addEventListener('change', (e) => {
    document.getElementById('taskChildrenWrap').classList.toggle('hidden', e.target.value !== 'specific');
  });
  document.getElementById('taskForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const assignedChildIds = Array.from(body.querySelectorAll('input[name="assignedChild"]:checked')).map((i) => i.value);
    const ok = await dispatchAction({
      type: 'upsert_task',
      task: {
        id: existing ? existing.id : undefined,
        emoji: document.getElementById('taskEmojiInput').value,
        title: document.getElementById('taskTitleInput').value,
        description: document.getElementById('taskDescInput').value,
        points: Number(document.getElementById('taskPointsInput').value),
        recurrence: document.getElementById('taskRecurrenceInput').value,
        assignment: document.getElementById('taskAssignInput').value,
        assignedChildIds,
        requiresApproval: document.getElementById('taskApprovalInput').checked,
        active: document.getElementById('taskActiveInput').checked
      }
    });
    if (ok) closeEditorModal();
  });
}

function openRewardEditor(rewardId = null) {
  const existing = rewardId ? state.rewards.find((r) => r.id === rewardId) : null;
  const emoji = existing ? existing.emoji : '🎁';
  openEditorModal(existing ? 'Prämie bearbeiten' : 'Neue Prämie', `
    <form class="form-stack" id="rewardForm">
      <div class="form-field">
        <label>Symbol</label>
        <input type="hidden" id="rewardEmojiInput" value="${escapeHtml(emoji)}">
        <div class="emoji-picker" data-target="rewardEmojiInput">
          ${REWARD_EMOJIS.map((em) => `<button type="button" class="emoji-opt ${em === emoji ? 'selected' : ''}" data-emoji="${em}">${em}</button>`).join('')}
        </div>
      </div>
      <div class="form-field">
        <label for="rewardTitleInput">Titel</label>
        <input id="rewardTitleInput" class="form-input" required value="${escapeHtml(existing ? existing.title : '')}" placeholder="z. B. 30 Min. Medienzeit">
      </div>
      <div class="form-field">
        <label for="rewardDescInput">Beschreibung</label>
        <input id="rewardDescInput" class="form-input" value="${escapeHtml(existing ? existing.description : '')}">
      </div>
      <div class="form-field">
        <label for="rewardCostInput">Preis in Punkten (°P)</label>
        <input id="rewardCostInput" class="form-input" type="number" min="1" max="5000" required value="${existing ? existing.cost : 50}">
      </div>
      <label class="toggle-row">
        <input type="checkbox" id="rewardActiveInput" ${!existing || existing.active ? 'checked' : ''}>
        <span>Prämie ist im Shop sichtbar</span>
      </label>
      <button type="submit" class="btn-3d btn-primary btn-block">Speichern</button>
    </form>
  `);
  const body = document.getElementById('editorModalBody');
  wireEmojiPicker(body);
  document.getElementById('rewardForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ok = await dispatchAction({
      type: 'upsert_reward',
      reward: {
        id: existing ? existing.id : undefined,
        emoji: document.getElementById('rewardEmojiInput').value,
        title: document.getElementById('rewardTitleInput').value,
        description: document.getElementById('rewardDescInput').value,
        cost: Number(document.getElementById('rewardCostInput').value),
        active: document.getElementById('rewardActiveInput').checked
      }
    });
    if (ok) closeEditorModal();
  });
}

function openBoosterEditor(boosterId = null) {
  const existing = boosterId ? state.boosters.find((b) => b.id === boosterId) : null;
  const emoji = existing ? existing.emoji : '⚡';
  const type = existing ? existing.type : 'multiplier';

  openEditorModal(existing ? 'eCoupon bearbeiten' : 'Neuer eCoupon', `
    <form class="form-stack" id="boosterForm">
      <div class="form-field">
        <label>Symbol</label>
        <input type="hidden" id="boosterEmojiInput" value="${escapeHtml(emoji)}">
        <div class="emoji-picker" data-target="boosterEmojiInput">
          ${BOOSTER_EMOJIS.map((em) => `<button type="button" class="emoji-opt ${em === emoji ? 'selected' : ''}" data-emoji="${em}">${em}</button>`).join('')}
        </div>
      </div>
      <div class="form-field">
        <label for="boosterTitleInput">Titel</label>
        <input id="boosterTitleInput" class="form-input" required value="${escapeHtml(existing ? existing.title : '')}" placeholder="z. B. 2x Punkte-Turbo">
      </div>
      <div class="form-field">
        <label for="boosterDescInput">Beschreibung</label>
        <input id="boosterDescInput" class="form-input" value="${escapeHtml(existing ? existing.description : '')}">
      </div>
      <div class="form-row-2">
        <div class="form-field">
          <label for="boosterTypeInput">Typ</label>
          <select id="boosterTypeInput" class="form-select">
            <option value="multiplier" ${type === 'multiplier' ? 'selected' : ''}>Multiplikator (2x/3x)</option>
            <option value="daily_bonus" ${type === 'daily_bonus' ? 'selected' : ''}>Tages-Bonus</option>
            <option value="streak_bonus" ${type === 'streak_bonus' ? 'selected' : ''}>Serien-Bonus</option>
          </select>
        </div>
        <div class="form-field">
          <label for="boosterRecurrenceInput">Gültigkeit</label>
          <select id="boosterRecurrenceInput" class="form-select">
            <option value="daily" ${!existing || existing.recurrence === 'daily' ? 'selected' : ''}>Täglich</option>
            <option value="weekly" ${existing && existing.recurrence === 'weekly' ? 'selected' : ''}>Wöchentlich</option>
            <option value="once" ${existing && existing.recurrence === 'once' ? 'selected' : ''}>Einmalig</option>
          </select>
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-field" id="boosterMultWrap">
          <label for="boosterMultInput">Faktor (z. B. 2)</label>
          <input id="boosterMultInput" class="form-input" type="number" min="2" max="5" value="${existing ? existing.multiplier : 2}">
        </div>
        <div class="form-field" id="boosterThreshWrap">
          <label for="boosterThreshInput">Ziel-Anzahl</label>
          <input id="boosterThreshInput" class="form-input" type="number" min="1" max="30" value="${existing ? existing.threshold : 3}">
        </div>
      </div>
      <div class="form-field" id="boosterBonusWrap">
        <label for="boosterBonusInput">Extra-Punkte (°P)</label>
        <input id="boosterBonusInput" class="form-input" type="number" min="1" max="500" value="${existing ? existing.bonusPoints : 15}">
      </div>
      <label class="toggle-row">
        <input type="checkbox" id="boosterActiveInput" ${!existing || existing.active ? 'checked' : ''}>
        <span>eCoupon ist aktiv</span>
      </label>
      <button type="submit" class="btn-3d btn-primary btn-block">Speichern</button>
    </form>
  `);
  const body = document.getElementById('editorModalBody');
  wireEmojiPicker(body);
  const toggleFields = () => {
    const t = document.getElementById('boosterTypeInput').value;
    document.getElementById('boosterMultWrap').classList.toggle('hidden', t !== 'multiplier');
    document.getElementById('boosterThreshWrap').classList.toggle('hidden', t === 'multiplier');
    document.getElementById('boosterBonusWrap').classList.toggle('hidden', t === 'multiplier');
  };
  toggleFields();
  document.getElementById('boosterTypeInput').addEventListener('change', toggleFields);
  document.getElementById('boosterForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ok = await dispatchAction({
      type: 'upsert_booster',
      booster: {
        id: existing ? existing.id : undefined,
        emoji: document.getElementById('boosterEmojiInput').value,
        title: document.getElementById('boosterTitleInput').value,
        description: document.getElementById('boosterDescInput').value,
        type: document.getElementById('boosterTypeInput').value,
        recurrence: document.getElementById('boosterRecurrenceInput').value,
        multiplier: Number(document.getElementById('boosterMultInput').value),
        threshold: Number(document.getElementById('boosterThreshInput').value),
        bonusPoints: Number(document.getElementById('boosterBonusInput').value),
        active: document.getElementById('boosterActiveInput').checked
      }
    });
    if (ok) closeEditorModal();
  });
}

function openChildEditor(childId = null) {
  const existing = childId ? state.children.find((c) => c.id === childId) : null;
  const avatar = existing ? existing.avatar : '🦊';
  let selectedTheme = existing ? existing.theme : 'jungle';

  openEditorModal(existing ? 'Kind bearbeiten' : 'Neues Kind hinzufügen', `
    <form class="form-stack" id="childForm">
      <div class="form-field">
        <label>Avatar</label>
        <input type="hidden" id="childAvatarInput" value="${escapeHtml(avatar)}">
        <div class="emoji-picker" data-target="childAvatarInput">
          ${AVATAR_CHOICES.map((em) => `<button type="button" class="emoji-opt ${em === avatar ? 'selected' : ''}" data-emoji="${em}">${em}</button>`).join('')}
        </div>
      </div>
      <div class="form-field">
        <label for="childNameInput">Name</label>
        <input id="childNameInput" class="form-input" required value="${escapeHtml(existing ? existing.name : '')}" placeholder="z. B. Emma">
      </div>
      ${existing ? '' : `
      <div class="form-field">
        <label for="childStartPtsInput">Start-Punkte (°P)</label>
        <input id="childStartPtsInput" class="form-input" type="number" min="0" max="5000" value="0">
      </div>`}
      <div class="form-field">
        <label>Farbthema</label>
        <div class="theme-picker" id="childThemePicker">
          ${Object.values(CHILD_THEMES).map((t) => `
            <button type="button" class="theme-opt ${t.id === selectedTheme ? 'selected' : ''}" data-theme="${t.id}">
              <span class="theme-swatch" style="background:${t.swatch}"></span>
              <span>${escapeHtml(t.label)}</span>
            </button>
          `).join('')}
        </div>
      </div>
      <button type="submit" class="btn-3d btn-primary btn-block">Speichern</button>
    </form>
  `);
  const body = document.getElementById('editorModalBody');
  wireEmojiPicker(body);
  body.querySelector('#childThemePicker').addEventListener('click', (e) => {
    const btn = e.target.closest('.theme-opt');
    if (!btn) return;
    selectedTheme = btn.dataset.theme;
    body.querySelectorAll('.theme-opt').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
  });
  document.getElementById('childForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ok = await dispatchAction({
      type: 'upsert_child',
      child: {
        id: existing ? existing.id : undefined,
        avatar: document.getElementById('childAvatarInput').value,
        name: document.getElementById('childNameInput').value,
        theme: selectedTheme,
        points: existing ? existing.points : Number(document.getElementById('childStartPtsInput')?.value || 0)
      }
    });
    if (ok) closeEditorModal();
  });
}

function openAdjustPointsModal(childId) {
  const child = state.children.find((c) => c.id === childId);
  if (!child) return;
  openEditorModal(`Punkte für ${child.name}`, `
    <form class="form-stack" id="adjustForm">
      <p class="modal-desc" style="margin:0;">Aktueller Stand: <strong>${child.points} °P</strong>. Gib eine positive Zahl (Bonus) oder negative Zahl (Abzug) ein.</p>
      <div class="form-field">
        <label for="adjDeltaInput">Änderung (°P)</label>
        <input id="adjDeltaInput" class="form-input" type="number" required value="10">
      </div>
      <div class="form-field">
        <label for="adjReasonInput">Grund</label>
        <input id="adjReasonInput" class="form-input" placeholder="z. B. Tolle Hilfe im Garten">
      </div>
      <button type="submit" class="btn-3d btn-green btn-block">Anpassen</button>
    </form>
  `);
  document.getElementById('adjustForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ok = await dispatchAction({
      type: 'adjust_points',
      childId: child.id,
      delta: Number(document.getElementById('adjDeltaInput').value),
      reason: document.getElementById('adjReasonInput').value
    });
    if (ok) closeEditorModal();
  });
}

/* ---------------- Global Event Delegation ---------------- */
async function handleDelegatedClick(event) {
  const target = event.target.closest('[data-action], [data-modal-close], .dock-btn');
  if (!target) return;

  if (target.hasAttribute('data-modal-close')) {
    closeEditorModal();
    return;
  }

  if (target.classList.contains('dock-btn')) {
    activeTab = target.dataset.tab;
    renderAll();
    document.getElementById('appMain')?.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  const action = target.dataset.action;
  const activeChild = getActiveChild();

  switch (action) {
    case 'select-child':
      deviceConfig.activeChildId = target.dataset.childId;
      await saveDeviceConfig(deviceConfig);
      renderAll();
      break;
    case 'go-tab':
      activeTab = target.dataset.tab;
      renderAll();
      break;
    case 'set-task-filter':
      taskFilter = target.dataset.filter;
      renderAll();
      break;
    case 'set-parent-tab':
      parentTab = target.dataset.parentTab;
      renderAll();
      break;
    case 'open-pin-modal':
      openPinModal(() => renderAll());
      break;
    case 'lock-parent':
      sessionParentPin = '';
      deviceConfig.rememberedPin = '';
      deviceConfig.parentUnlockedUntil = 0;
      await saveDeviceConfig(deviceConfig);
      showToast('🔒 Eltern-Modus gesperrt.', 'info');
      renderAll();
      break;
    case 'complete-task':
      if (activeChild) {
        await dispatchAction({ type: 'complete_task', childId: activeChild.id, taskId: target.dataset.taskId }, { originEl: target });
      }
      break;
    case 'activate-booster':
      if (activeChild) {
        await dispatchAction({ type: 'activate_booster', childId: activeChild.id, boosterId: target.dataset.boosterId });
      }
      break;
    case 'open-redeem':
      openRedeemConfirmModal(target.dataset.rewardId);
      break;
    case 'toggle-wishlist':
      if (activeChild) {
        const rewardId = target.dataset.rewardId;
        await dispatchAction({
          type: 'set_wishlist',
          childId: activeChild.id,
          rewardId: activeChild.wishlistRewardId === rewardId ? null : rewardId
        });
      }
      break;
    case 'show-voucher':
      openVoucherShowModal(target.dataset.voucherId);
      break;
    case 'stamp-voucher':
      await dispatchAction({ type: 'stamp_voucher', voucherId: target.dataset.voucherId });
      break;
    case 'refund-voucher':
      await dispatchAction({ type: 'refund_voucher', voucherId: target.dataset.voucherId });
      break;
    case 'approve-pending':
      await dispatchAction({ type: 'approve_pending', pendingId: target.dataset.pendingId });
      break;
    case 'reject-pending':
      await dispatchAction({ type: 'reject_pending', pendingId: target.dataset.pendingId });
      break;
    case 'undo-ledger':
      await dispatchAction({ type: 'undo_ledger', ledgerId: target.dataset.ledgerId });
      break;
    case 'edit-task':
      openTaskEditor(target.dataset.taskId || null);
      break;
    case 'delete-task':
      if (confirm('Diese Aufgabe wirklich löschen?')) {
        await dispatchAction({ type: 'delete_task', taskId: target.dataset.taskId });
      }
      break;
    case 'edit-reward':
      openRewardEditor(target.dataset.rewardId || null);
      break;
    case 'delete-reward':
      if (confirm('Diese Prämie wirklich löschen?')) {
        await dispatchAction({ type: 'delete_reward', rewardId: target.dataset.rewardId });
      }
      break;
    case 'edit-booster':
      openBoosterEditor(target.dataset.boosterId || null);
      break;
    case 'delete-booster':
      if (confirm('Diesen eCoupon wirklich löschen?')) {
        await dispatchAction({ type: 'delete_booster', boosterId: target.dataset.boosterId });
      }
      break;
    case 'edit-child':
      openChildEditor(target.dataset.childId || null);
      break;
    case 'delete-child':
      if (confirm('Dieses Kind wirklich löschen?')) {
        await dispatchAction({ type: 'delete_child', childId: target.dataset.childId });
      }
      break;
    case 'adjust-points':
      openAdjustPointsModal(target.dataset.childId);
      break;
    case 'save-family-settings': {
      const familyName = document.getElementById('cfgFamilyName')?.value || '';
      const newPin = document.getElementById('cfgNewPin')?.value || '';
      const ok = await dispatchAction({ type: 'update_settings', familyName, newPin });
      if (ok && newPin.trim()) {
        sessionParentPin = newPin.trim();
        if (deviceConfig.rememberedPin) {
          deviceConfig.rememberedPin = sessionParentPin;
          await saveDeviceConfig(deviceConfig);
        }
        document.getElementById('cfgNewPin').value = '';
      }
      break;
    }
    case 'sync-create': {
      const syncUrl = normalizeBaseUrl(document.getElementById('cfgSyncUrl')?.value || '');
      let familyCode = normalizeFamilyCode(document.getElementById('cfgFamilyCode')?.value || '');
      if (!familyCode) familyCode = generateFamilyCode();
      updateSyncIndicator('syncing');
      try {
        const res = await createRemoteFamily(syncUrl, familyCode, state, sessionParentPin || '1234');
        if (!res.ok) {
          updateSyncIndicator('error');
          showToast(res.error || 'Hochladen fehlgeschlagen.', 'error');
          return;
        }
        deviceConfig.syncUrl = syncUrl;
        deviceConfig.familyCode = res.familyCode;
        await saveDeviceConfig(deviceConfig);
        state = res.state;
        await saveFamilyState(state);
        updateSyncIndicator('online');
        restartPolling();
        renderAll();
        showToast(`☁️ Familie erstellt! Code: ${res.familyCode}`, 'success');
      } catch {
        updateSyncIndicator('error');
        showToast('Sync-Server nicht erreichbar.', 'error');
      }
      break;
    }
    case 'sync-join': {
      const syncUrl = normalizeBaseUrl(document.getElementById('cfgSyncUrl')?.value || '');
      const familyCode = normalizeFamilyCode(document.getElementById('cfgFamilyCode')?.value || '');
      if (!familyCode) {
        showToast('Bitte einen Familien-Code eingeben.', 'error');
        return;
      }
      updateSyncIndicator('syncing');
      try {
        const res = await fetchRemoteFamily(syncUrl, familyCode, null);
        if (!res.ok || !res.state) {
          updateSyncIndicator('error');
          showToast(res.error || 'Familien-Code nicht gefunden.', 'error');
          return;
        }
        deviceConfig.syncUrl = syncUrl;
        deviceConfig.familyCode = familyCode;
        await saveDeviceConfig(deviceConfig);
        state = res.state;
        await saveFamilyState(state);
        updateSyncIndicator('online');
        restartPolling();
        renderAll();
        showToast(`☁️ Verbunden mit ${state.familyName}!`, 'success');
      } catch {
        updateSyncIndicator('error');
        showToast('Sync-Server nicht erreichbar.', 'error');
      }
      break;
    }
    case 'copy-invite-link': {
      const link = buildInviteUrl(deviceConfig.syncUrl, deviceConfig.familyCode);
      if (navigator.share) {
        navigator.share({ title: 'Couponia Familie', text: `Tritt unserer Couponia-Familie bei (${deviceConfig.familyCode}):`, url: link }).catch(() => {});
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(link).then(() => showToast('🔗 Einladungslink kopiert!', 'success')).catch(() => {});
      } else {
        prompt('Einladungslink kopieren:', link);
      }
      break;
    }
    case 'sync-disconnect':
      deviceConfig.familyCode = '';
      await saveDeviceConfig(deviceConfig);
      restartPolling();
      updateSyncIndicator('local');
      renderAll();
      showToast('Sync getrennt – App läuft jetzt lokal.', 'info');
      break;
    case 'export-backup': {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `couponia-backup-${getLocalDateKey()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('💾 Backup heruntergeladen.', 'success');
      break;
    }
    case 'import-backup': {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/json';
      input.onchange = async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        try {
          const parsed = JSON.parse(await file.text());
          await dispatchAction({ type: 'replace_state', state: parsed });
        } catch {
          showToast('Backup-Datei konnte nicht gelesen werden.', 'error');
        }
      };
      input.click();
      break;
    }
    default:
      break;
  }
}

async function init() {
  await requestPersistentStorage();
  deviceConfig = await loadDeviceConfig();
  setSoundEnabled(deviceConfig.soundEnabled);

  state = await loadFamilyState();
  if (!state || !Array.isArray(state.children) || state.children.length === 0) {
    state = createDefaultFamilyState('1234', 'Unsere Familie');
    await saveFamilyState(state);
  }

  // Handle 1-tap invite links (?sync=...)
  const invite = parseInviteFromLocation();
  if (invite) {
    deviceConfig.syncUrl = invite.syncUrl;
    deviceConfig.familyCode = invite.familyCode;
    await saveDeviceConfig(deviceConfig);
    clearInviteQueryParam();
    const ok = await pullRemoteState(true);
    if (ok) {
      showToast(`☁️ Verbunden mit Familie ${invite.familyCode}!`, 'success');
    }
  } else if (deviceConfig.familyCode) {
    pullRemoteState(false);
  } else {
    // Check silently if running against local dev_server.py
    const health = await checkHealth('');
    if (health.ok) {
      updateSyncIndicator('local', 'WLAN');
    } else {
      updateSyncIndicator('local');
    }
  }

  // Wire static controls
  document.addEventListener('click', handleDelegatedClick);

  document.getElementById('soundToggleBtn')?.addEventListener('click', async () => {
    deviceConfig.soundEnabled = !deviceConfig.soundEnabled;
    setSoundEnabled(deviceConfig.soundEnabled);
    await saveDeviceConfig(deviceConfig);
    renderAll();
    if (deviceConfig.soundEnabled) playCoin();
  });

  document.getElementById('parentLockBtn')?.addEventListener('click', () => {
    if (isParentUnlocked()) {
      activeTab = 'parent';
      renderAll();
    } else {
      openPinModal(() => {
        activeTab = 'parent';
        renderAll();
      });
    }
  });

  document.getElementById('syncPillBtn')?.addEventListener('click', async () => {
    if (!deviceConfig.familyCode) {
      showToast('Tipp: Unter „Eltern → Sync & PIN“ kannst du Geräte synchronisieren.', 'info');
      return;
    }
    updateSyncIndicator('syncing');
    const ok = await pullRemoteState(false);
    if (ok) showToast('✅ Synchronisiert!', 'success');
    else showToast('Sync-Server nicht erreichbar.', 'error');
  });

  document.getElementById('pinModalCloseBtn')?.addEventListener('click', closePinModal);
  document.getElementById('editorModalCloseBtn')?.addEventListener('click', closeEditorModal);

  document.getElementById('pinSubmitBtn')?.addEventListener('click', async () => {
    if (enteredPin.length < 4) return;
    await verifyAndUnlockPin(enteredPin, { showErrorOnFail: true });
  });

  document.getElementById('pinPad')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('.pin-key');
    if (!btn) return;
    const key = btn.dataset.key;
    document.getElementById('pinErrorMsg')?.classList.add('hidden');
    if (key === 'clear') {
      enteredPin = '';
    } else if (key === 'back') {
      enteredPin = enteredPin.slice(0, -1);
    } else if (enteredPin.length < 8) {
      enteredPin += key;
    }
    renderPinDots();
    if (enteredPin.length >= 4) {
      const tryPin = enteredPin;
      const shouldShowError = tryPin.length === 8 || (tryPin.length === 4 && Boolean(state.pinIsDefault));
      await verifyAndUnlockPin(tryPin, { showErrorOnFail: shouldShowError });
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && deviceConfig.familyCode) {
      pullRemoteState(false);
    }
  });

  restartPolling();
  renderAll();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
