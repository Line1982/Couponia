/**
 * Pure HTML rendering helpers for Sternenplan views.
 * Every user-supplied value is strictly escaped via escapeHtml() to prevent XSS.
 */

import {
  getRankForPoints,
  getRecurrenceLabel
} from './models.js';
import {
  getBonusRules,
  getChildBoosterStatus,
  getLiveStreakDays,
  getTaskStatusForChild
} from './domain_engine.js';

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatShortDateTime(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

export function renderChildSwitcher(state, activeChildId) {
  return (state.children || []).map((child) => {
    const active = child.id === activeChildId ? 'active' : '';
    return `
      <button type="button" class="child-chip ${active}" data-action="select-child" data-child-id="${escapeHtml(child.id)}">
        <span class="child-chip-avatar">${escapeHtml(child.avatar)}</span>
        <span class="child-chip-name">${escapeHtml(child.name)}</span>
        <span class="child-chip-pts">${Number(child.points) || 0} ⭐</span>
      </button>
    `;
  }).join('');
}

export function renderHero(state, activeChild, dateKey) {
  if (!activeChild) return '';
  const rank = getRankForPoints(activeChild.lifetimePoints);
  const streakDays = getLiveStreakDays(activeChild, dateKey);
  const pts = Math.max(0, Number(activeChild.points) || 0);

  const wishlistReward = activeChild.wishlistRewardId
    ? (state.rewards || []).find((r) => r.id === activeChild.wishlistRewardId && r.active)
    : null;

  const goalHtml = wishlistReward
    ? (() => {
      const cost = Math.max(1, Number(wishlistReward.cost) || 1);
      const pct = Math.min(100, Math.round((pts / cost) * 100));
      const remaining = Math.max(0, cost - pts);
      return `
        <div class="star-hero-goal">
          <div class="star-hero-goal-row">
            <span class="star-hero-goal-label">
              <span class="star-hero-goal-emoji">${escapeHtml(wishlistReward.emoji)}</span>
              <span class="star-hero-goal-title">${escapeHtml(wishlistReward.title)}</span>
            </span>
            ${remaining === 0
              ? `<button type="button" class="btn-3d btn-green btn-sm star-hero-goal-btn" data-action="open-redeem" data-reward-id="${escapeHtml(wishlistReward.id)}">Einlösen!</button>`
              : `<span class="star-hero-goal-meta">${pts}/${cost} ⭐</span>`}
          </div>
          <div class="progress-track star-hero-track">
            <div class="progress-fill" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    })()
    : '';

  return `
    <section class="star-hero-card">
      <div class="star-hero-top">
        <div class="star-hero-profile">
          <div class="star-hero-avatar">${escapeHtml(activeChild.avatar)}</div>
          <div class="star-hero-id">
            <div class="star-hero-name">${escapeHtml(activeChild.name)}</div>
            <div class="star-hero-meta">${escapeHtml(rank.current.emoji)} ${escapeHtml(rank.current.title)}${streakDays > 0 ? ` · 🔥 ${streakDays} T.` : ''}</div>
          </div>
        </div>
        <div class="star-hero-balance">
          <span class="star-hero-points">${pts}</span>
          <span class="star-hero-unit" aria-label="Sterne">⭐</span>
        </div>
      </div>
      ${goalHtml}
    </section>
  `;
}

function renderChildBonuses(state, activeChild, dateKey, weekKey) {
  const { dailyBonus, streakBonus } = getBonusRules(state);
  const items = [dailyBonus, streakBonus]
    .filter((rule) => rule && rule.active)
    .map((rule) => ({
      rule,
      st: getChildBoosterStatus(state, rule, activeChild.id, dateKey, weekKey)
    }));

  if (items.length === 0) return '';

  return `
    <section class="bonus-status-grid ${items.length === 1 ? 'single' : ''}" aria-label="Aktuelle Boni">
      ${items.map(({ rule, st }) => {
        const isDone = st.status === 'used';
        const isDaily = rule.type === 'daily_bonus';
        const label = isDaily ? 'Fleiß-Bonus' : 'Serien-Bonus';
        const emoji = isDaily ? '🎯' : '🔥';
        const pct = isDone ? 100 : st.progressPct;
        const metaText = isDaily
          ? (isDone
            ? 'Heute geschafft!'
            : st.remaining === 1
              ? `${st.progress}/${st.threshold} · Noch 1!`
              : `${st.progress}/${st.threshold} Aufgaben`)
          : (isDone
            ? 'Geschafft!'
            : st.remaining === 1
              ? `${st.progress}/${st.threshold} · Noch 1!`
              : `${st.progress}/${st.threshold} Tage`);

        return `
          <article class="bonus-status-card ${isDone ? 'is-done' : ''}">
            <div class="bonus-status-top">
              <span class="bonus-status-title">${emoji} ${label}</span>
            </div>
            <div class="bonus-progress-track">
              <div class="bonus-progress-fill" style="width:${pct}%"></div>
            </div>
            <div class="bonus-status-bottom">
              <span class="bonus-status-meta">${metaText}</span>
              <span class="bonus-status-reward">${isDone ? `✅ +${st.bonusPoints} ⭐` : `+${st.bonusPoints} ⭐`}</span>
            </div>
          </article>
        `;
      }).join('')}
    </section>
  `;
}

function renderTaskCard(task, st) {
  const isAvailable = st.status === 'available';
  const displayPts = Number(task.points);

  const cardClass = st.status === 'completed_by_me'
    ? 'is-done'
    : st.status === 'pending_by_me'
      ? 'is-pending'
      : st.status === 'claimed_by_other'
        ? 'is-claimed'
        : '';

  let hintHtml = '';
  if (task.requiresApproval) {
    hintHtml = '<span class="tag approval">👀 Eltern-OK</span>';
  } else if (task.assignment === 'who_first') {
    hintHtml = '<span class="tag who-first">⚡ Wer zuerst</span>';
  }

  let actionBtn = '';
  if (isAvailable) {
    actionBtn = `<button type="button" class="btn-3d btn-green btn-sm" data-action="complete-task" data-task-id="${escapeHtml(task.id)}">
      ${task.requiresApproval ? '✓ Melden' : '✓ Erledigt!'}
    </button>`;
  } else if (st.status === 'completed_by_me') {
    actionBtn = `<span class="tag tag-done">✅ Geschafft!</span>`;
  } else if (st.status === 'pending_by_me') {
    actionBtn = `<span class="tag tag-pending">⏳ Wartet auf Eltern</span>`;
  } else {
    actionBtn = `<span class="tag">🏃 ${escapeHtml(st.claimedByChildName)} war schneller</span>`;
  }

  return `
    <article class="task-card ${cardClass}">
      <div class="task-top">
        <div class="task-emoji-box">${escapeHtml(task.emoji)}</div>
        <div class="task-info">
          <h3 class="task-title">${escapeHtml(task.title)}</h3>
          ${task.description ? `<p class="task-desc">${escapeHtml(task.description)}</p>` : ''}
          ${hintHtml ? `<div class="tag-row">${hintHtml}</div>` : ''}
        </div>
      </div>
      <div class="task-bottom">
        <span class="points-chip">+${displayPts} ⭐</span>
        ${actionBtn}
      </div>
    </article>
  `;
}

export function renderTasksView(state, activeChild, dateKey, weekKey) {
  const assignedTasks = (state.tasks || []).filter((t) => {
    if (!t.active) return false;
    if (t.assignment === 'specific') {
      return Array.isArray(t.assignedChildIds) && t.assignedChildIds.includes(activeChild.id);
    }
    return true;
  });

  const enriched = assignedTasks.map((task) => ({
    task,
    st: getTaskStatusForChild(state, task, activeChild.id, dateKey, weekKey)
  }));

  const openTasks = enriched.filter((x) => x.st.status === 'available' || x.st.status === 'pending_by_me');
  const openOrder = { available: 0, pending_by_me: 1 };
  openTasks.sort((a, b) => (openOrder[a.st.status] ?? 9) - (openOrder[b.st.status] ?? 9));

  const doneTasks = enriched.filter((x) => x.st.status === 'completed_by_me' || x.st.status === 'claimed_by_other');
  const availableCount = openTasks.filter((x) => x.st.status === 'available').length;

  let openHtml = '';
  if (assignedTasks.length === 0) {
    openHtml = `<div class="empty-state"><span class="empty-emoji">🌟</span>Aktuell keine Aufgaben angelegt.</div>`;
  } else if (openTasks.length === 0) {
    openHtml = `<div class="empty-state empty-celebrate"><span class="empty-emoji">🌟</span>Alles erledigt!</div>`;
  } else {
    openHtml = `<div class="card-grid grid-3">
      ${openTasks.map(({ task, st }) => renderTaskCard(task, st)).join('')}
    </div>`;
  }

  const doneHtml = doneTasks.length > 0
    ? `
      <div class="done-divider"><span>Geschafft (${doneTasks.length})</span></div>
      <div class="card-grid grid-3">
        ${doneTasks.map(({ task, st }) => renderTaskCard(task, st)).join('')}
      </div>
    `
    : '';

  return `
    ${renderChildBonuses(state, activeChild, dateKey, weekKey)}
    <div class="section-header">
      <h2 class="section-title">✅ Aufgaben</h2>
      <span class="section-pill">${availableCount} offen</span>
    </div>
    ${openHtml}
    ${doneHtml}
  `;
}

function renderVoucherCard(v, isParentUnlocked) {
  const cls = v.status === 'active'
    ? 'voucher-active'
    : v.status === 'redeemed'
      ? 'voucher-redeemed'
      : 'voucher-refunded';
  const stamp = v.status === 'redeemed'
    ? `<div class="stamp-badge">✓ EINGELÖST</div>`
    : v.status === 'refunded'
      ? `<div class="stamp-badge refunded">ERSTATTET</div>`
      : '';

  return `
    <article class="voucher-card ${cls}">
      ${stamp}
      <div class="booster-top">
        <div class="booster-badge-icon">${escapeHtml(v.rewardEmoji)}</div>
        <div class="task-info">
          <h3 class="task-title">${escapeHtml(v.rewardTitle)}</h3>
          <p class="task-desc">${v.cost} ⭐ · ${escapeHtml(formatShortDateTime(v.createdAt))}</p>
        </div>
      </div>
      <div class="voucher-code-row">
        <span class="voucher-code">${escapeHtml(v.code)}</span>
        ${v.status === 'active'
          ? (isParentUnlocked
            ? `<button type="button" class="btn-3d btn-green btn-sm" data-action="stamp-voucher" data-voucher-id="${escapeHtml(v.id)}">Entwerten</button>`
            : `<button type="button" class="btn-3d btn-amber btn-sm" data-action="show-voucher" data-voucher-id="${escapeHtml(v.id)}">Zeigen</button>`)
          : `<span class="voucher-date">${escapeHtml(formatShortDateTime(v.redeemedAt))}</span>`}
      </div>
    </article>
  `;
}

export function renderRewardsView(state, activeChild, isParentUnlocked = false) {
  const rewards = (state.rewards || []).filter((r) => r.active);
  const childPts = Math.max(0, Number(activeChild.points) || 0);
  const myVouchers = (state.vouchers || []).filter((v) => v.childId === activeChild.id);
  const activeVouchers = myVouchers.filter((v) => v.status === 'active');
  const pastVouchers = myVouchers.filter((v) => v.status !== 'active').slice(0, 12);

  const activeVouchersHtml = activeVouchers.length > 0
    ? `
      <section class="vouchers-section">
        <div class="section-header">
          <h2 class="section-title">🎟️ Meine Gutscheine</h2>
          <span class="section-pill">${activeVouchers.length} offen</span>
        </div>
        <div class="card-grid grid-3">
          ${activeVouchers.map((v) => renderVoucherCard(v, isParentUnlocked)).join('')}
        </div>
      </section>
    `
    : '';

  const rewardsHtml = rewards.length === 0
    ? `<div class="empty-state"><span class="empty-emoji">🛒</span>Noch keine Prämien angelegt.</div>`
    : `<div class="card-grid grid-3">
      ${rewards.map((r) => {
        const cost = Math.max(1, Number(r.cost) || 1);
        const canAfford = childPts >= cost;
        const missing = Math.max(0, cost - childPts);
        const pct = Math.min(100, Math.round((childPts / cost) * 100));
        const isWishlist = activeChild.wishlistRewardId === r.id;
        return `
          <article class="reward-card ${isWishlist ? 'is-wishlist' : ''}">
            <div class="reward-top">
              <div class="task-top" style="flex:1;min-width:0;">
                <div class="task-emoji-box">${escapeHtml(r.emoji)}</div>
                <div class="task-info">
                  <h3 class="task-title">${escapeHtml(r.title)}</h3>
                  ${r.description ? `<p class="task-desc">${escapeHtml(r.description)}</p>` : ''}
                </div>
              </div>
              <button type="button" class="wishlist-toggle-btn ${isWishlist ? 'active' : ''}" data-action="toggle-wishlist" data-reward-id="${escapeHtml(r.id)}" title="Als Sparziel merken" aria-label="Als Sparziel merken">
                ${isWishlist ? '⭐' : '☆'}
              </button>
            </div>
            <div class="reward-progress-bar">
              <div class="reward-progress-fill" style="width:${pct}%"></div>
            </div>
            <div class="task-bottom">
              <span class="reward-cost">${cost} ⭐</span>
              ${canAfford
                ? `<button type="button" class="btn-3d btn-primary btn-sm" data-action="open-redeem" data-reward-id="${escapeHtml(r.id)}">Einlösen</button>`
                : `<span class="tag">Noch ${missing} ⭐</span>`}
            </div>
          </article>
        `;
      }).join('')}
    </div>`;

  const pastVouchersHtml = pastVouchers.length > 0
    ? `
      <details class="past-vouchers-details">
        <summary>Bereits eingelöst (${pastVouchers.length})</summary>
        <div class="card-grid grid-3" style="margin-top:10px;">
          ${pastVouchers.map((v) => renderVoucherCard(v, isParentUnlocked)).join('')}
        </div>
      </details>
    `
    : '';

  return `
    ${activeVouchersHtml}
    <div class="section-header" ${activeVouchers.length > 0 ? 'style="margin-top:8px;"' : ''}>
      <h2 class="section-title">🎁 Prämien</h2>
      <span class="section-pill">Du hast ${childPts} ⭐</span>
    </div>
    ${rewardsHtml}
    ${pastVouchersHtml}
  `;
}

export function renderHistoryView(state, activeChild, isParentUnlocked) {
  if (!activeChild) return '<div class="empty-state">Kein Kind ausgewählt.</div>';
  const rank = getRankForPoints(activeChild.lifetimePoints);
  const lifetime = Math.max(0, Number(activeChild.lifetimePoints) || 0);
  const entries = (state.ledger || []).filter((l) => l.childId === activeChild.id);

  const rankCardHtml = `
    <section class="rank-card">
      <div class="rank-card-top">
        <div class="rank-card-title">
          <span class="rank-card-emoji">${escapeHtml(rank.current.emoji)}</span>
          <div>
            <div class="rank-card-name">${escapeHtml(rank.current.title)}</div>
            <div class="rank-card-sub">Gesamt gesammelt: ${lifetime} ⭐</div>
          </div>
        </div>
        <span class="section-pill">${rank.next ? `Noch ${rank.pointsToNext} ⭐ → ${escapeHtml(rank.next.title)}` : 'Höchster Rang!'}</span>
      </div>
      <div class="reward-progress-bar">
        <div class="reward-progress-fill" style="width:${rank.progressPct}%"></div>
      </div>
    </section>
  `;

  if (entries.length === 0) {
    return `
      ${rankCardHtml}
      <div class="section-header"><h2 class="section-title">📜 Verlauf von ${escapeHtml(activeChild.name)}</h2></div>
      <div class="empty-state"><span class="empty-emoji">✨</span>Hier erscheinen alle gesammelten Sterne und eingelösten Prämien.</div>
    `;
  }

  return `
    ${rankCardHtml}
    <div class="section-header">
      <h2 class="section-title">📜 Verlauf von ${escapeHtml(activeChild.name)}</h2>
      <span class="section-pill">${entries.length} Einträge</span>
    </div>
    <div class="ledger-list">
      ${entries.map((entry) => {
        const delta = Number(entry.pointsDelta) || 0;
        const deltaCls = delta > 0 ? 'pos' : delta < 0 ? 'neg' : 'zero';
        const deltaText = delta > 0 ? `+${delta} ⭐` : `${delta} ⭐`;
        const canUndo = isParentUnlocked && entry.type === 'task_earned' && !entry.reverted;
        return `
          <div class="ledger-item ${entry.reverted ? 'reverted' : ''}">
            <div class="ledger-emoji">${escapeHtml(entry.emoji || '⭐')}</div>
            <div class="ledger-info">
              <div class="ledger-title">${escapeHtml(entry.title)}</div>
              <div class="ledger-meta">${escapeHtml(formatShortDateTime(entry.createdAt))}${entry.note ? ` · ${escapeHtml(entry.note)}` : ''}</div>
            </div>
            <span class="ledger-delta ${deltaCls}">${deltaText}</span>
            ${canUndo ? `<button type="button" class="btn-3d btn-soft btn-sm" data-action="undo-ledger" data-ledger-id="${escapeHtml(entry.id)}" title="Rückgängig">↩️</button>` : ''}
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderParentView(state, parentTab, isParentUnlocked, deviceConfig, activeChild = null) {
  if (!isParentUnlocked) {
    return `
      <section class="parent-locked-box">
        <div class="parent-locked-icon">🛡️</div>
        <h2 style="margin:0;font-size:22px;font-weight:900;">Eltern-Bereich geschützt</h2>
        <p class="modal-desc" style="max-width:340px;margin:0;">
          Hier können Mama &amp; Papa Aufgaben, Prämien, Bonus-Aktionen, Kinder, Freigaben, Verlauf und den Familien-Sync verwalten.
        </p>
        <button type="button" class="btn-3d btn-primary" data-action="open-pin-modal">🔓 Mit Eltern-PIN entsperren</button>
      </section>
    `;
  }

  const childrenMap = new Map((state.children || []).map((c) => [c.id, c]));
  const pending = state.pendingCompletions || [];
  const activeVouchers = (state.vouchers || []).filter((v) => v.status === 'active');

  const tabsHtml = `
    <div class="parent-tabs-row">
      <div class="parent-tabs">
        ${[
          ['approvals', `Freigaben (${pending.length + activeVouchers.length})`],
          ['history', 'Verlauf'],
          ['tasks', 'Aufgaben'],
          ['rewards', 'Prämien'],
          ['bonuses', 'Boni'],
          ['children', 'Kinder'],
          ['settings', 'Sync & PIN']
        ].map(([id, label]) => `
          <button type="button" class="parent-tab-btn ${parentTab === id ? 'active' : ''}" data-action="set-parent-tab" data-parent-tab="${id}">${label}</button>
        `).join('')}
      </div>
      <button type="button" class="btn-3d btn-soft btn-sm parent-lock-btn" data-action="lock-parent" title="Eltern-Modus sperren" aria-label="Eltern-Modus sperren">🔒</button>
    </div>
  `;

  let bodyHtml = '';

  if (parentTab === 'approvals') {
    bodyHtml = `
      <div class="section-header">
        <h2 class="section-title">👀 Wartet auf Eltern-OK</h2>
        <span class="section-pill">${pending.length} offen</span>
      </div>
      ${pending.length === 0
        ? `<div class="empty-state">Alles freigegeben! 🎉</div>`
        : `<div class="ledger-list">
          ${pending.map((p) => {
            const child = childrenMap.get(p.childId);
            const task = (state.tasks || []).find((t) => t.id === p.taskId);
            return `
              <div class="parent-row-card">
                <div class="parent-row-left">
                  <div class="ledger-emoji">${escapeHtml(task ? task.emoji : '⭐')}</div>
                  <div class="ledger-info">
                    <div class="ledger-title">${escapeHtml(task ? task.title : 'Aufgabe')}</div>
                    <div class="ledger-meta">${escapeHtml(child ? `${child.avatar} ${child.name}` : 'Kind')} · +${task ? task.points : 0} ⭐</div>
                  </div>
                </div>
                <div class="parent-row-actions">
                  <button type="button" class="btn-3d btn-green btn-sm" data-action="approve-pending" data-pending-id="${escapeHtml(p.id)}">✓ OK</button>
                  <button type="button" class="btn-3d btn-rose btn-sm" data-action="reject-pending" data-pending-id="${escapeHtml(p.id)}">✕</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>`}

      <div class="section-header" style="margin-top:18px;">
        <h2 class="section-title">🎟️ Offene Gutscheine</h2>
        <span class="section-pill">${activeVouchers.length} aktiv</span>
      </div>
      ${activeVouchers.length === 0
        ? `<div class="empty-state">Keine offenen Gutscheine zum Entwerten.</div>`
        : `<div class="ledger-list">
          ${activeVouchers.map((v) => {
            const child = childrenMap.get(v.childId);
            return `
              <div class="parent-row-card">
                <div class="parent-row-left">
                  <div class="ledger-emoji">${escapeHtml(v.rewardEmoji)}</div>
                  <div class="ledger-info">
                    <div class="ledger-title">${escapeHtml(v.rewardTitle)}</div>
                    <div class="ledger-meta">${escapeHtml(child ? `${child.avatar} ${child.name}` : 'Kind')} · ${escapeHtml(v.code)} · ${v.cost} ⭐</div>
                  </div>
                </div>
                <div class="parent-row-actions">
                  <button type="button" class="btn-3d btn-green btn-sm" data-action="stamp-voucher" data-voucher-id="${escapeHtml(v.id)}">✓ Einlösen</button>
                  <button type="button" class="btn-3d btn-soft btn-sm" data-action="refund-voucher" data-voucher-id="${escapeHtml(v.id)}" title="Sterne erstatten">↩️</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>`}
    `;
  } else if (parentTab === 'history') {
    bodyHtml = renderHistoryView(state, activeChild, isParentUnlocked);
  } else if (parentTab === 'tasks') {
    bodyHtml = `
      <div class="section-header">
        <h2 class="section-title">✅ Aufgaben verwalten</h2>
        <button type="button" class="btn-3d btn-primary btn-sm" data-action="edit-task">+ Neu</button>
      </div>
      <div class="ledger-list">
        ${(state.tasks || []).map((t) => `
          <div class="parent-row-card">
            <div class="parent-row-left">
              <div class="ledger-emoji">${escapeHtml(t.emoji)}</div>
              <div class="ledger-info">
                <div class="ledger-title">${escapeHtml(t.title)}</div>
                <div class="ledger-meta">+${t.points} ⭐ · ${escapeHtml(getRecurrenceLabel(t.recurrence))}${t.assignment === 'who_first' ? ' · Wer zuerst' : ''}${t.requiresApproval ? ' · Eltern-OK' : ''}${t.active ? '' : ' · (Pausiert)'}</div>
              </div>
            </div>
            <div class="parent-row-actions">
              <button type="button" class="btn-3d btn-soft btn-sm" data-action="edit-task" data-task-id="${escapeHtml(t.id)}">✏️</button>
              <button type="button" class="btn-3d btn-rose btn-sm" data-action="delete-task" data-task-id="${escapeHtml(t.id)}">🗑️</button>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  } else if (parentTab === 'rewards') {
    bodyHtml = `
      <div class="section-header">
        <h2 class="section-title">🎁 Prämien verwalten</h2>
        <button type="button" class="btn-3d btn-primary btn-sm" data-action="edit-reward">+ Neu</button>
      </div>
      <div class="ledger-list">
        ${(state.rewards || []).map((r) => `
          <div class="parent-row-card">
            <div class="parent-row-left">
              <div class="ledger-emoji">${escapeHtml(r.emoji)}</div>
              <div class="ledger-info">
                <div class="ledger-title">${escapeHtml(r.title)}</div>
                <div class="ledger-meta">${r.cost} ⭐${r.active ? '' : ' · (Pausiert)'}</div>
              </div>
            </div>
            <div class="parent-row-actions">
              <button type="button" class="btn-3d btn-soft btn-sm" data-action="edit-reward" data-reward-id="${escapeHtml(r.id)}">✏️</button>
              <button type="button" class="btn-3d btn-rose btn-sm" data-action="delete-reward" data-reward-id="${escapeHtml(r.id)}">🗑️</button>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  } else if (parentTab === 'bonuses') {
    const { dailyBonus, streakBonus } = getBonusRules(state);
    bodyHtml = `
      <div class="section-header">
        <h2 class="section-title">🌟 Bonus-Aktionen</h2>
        <span class="section-pill">Automatisch</span>
      </div>
      <div class="settings-card">
        <div class="bonus-config-head">
          <h3 style="margin:0;font-size:16px;font-weight:900;">🎯 Fleiß – mehrere Aufgaben am Tag</h3>
          <label class="toggle-row">
            <input type="checkbox" id="cfgDailyActive" ${dailyBonus.active ? 'checked' : ''}>
            <span>Aktiv</span>
          </label>
        </div>
        <p class="modal-desc" style="margin:0;">
          Vergibt automatisch Extra-Sterne, sobald ein Kind an einem Tag genügend Aufgaben erledigt.
        </p>
        <div class="form-row-2">
          <div class="form-field">
            <label for="cfgDailyThreshold">Aufgaben pro Tag</label>
            <input id="cfgDailyThreshold" class="form-input" type="number" min="1" max="30" value="${Number(dailyBonus.threshold) || 3}">
          </div>
          <div class="form-field">
            <label for="cfgDailyPoints">Extra-Sterne (⭐)</label>
            <input id="cfgDailyPoints" class="form-input" type="number" min="1" max="500" value="${Number(dailyBonus.bonusPoints) || 15}">
          </div>
        </div>
      </div>

      <div class="settings-card" style="margin-top:12px;">
        <div class="bonus-config-head">
          <h3 style="margin:0;font-size:16px;font-weight:900;">🔥 Serien-Bonus</h3>
          <label class="toggle-row">
            <input type="checkbox" id="cfgStreakActive" ${streakBonus.active ? 'checked' : ''}>
            <span>Aktiv</span>
          </label>
        </div>
        <p class="modal-desc" style="margin:0;">
          Vergibt automatisch Extra-Sterne (1× pro Woche), sobald ein Kind mehrere Tage hintereinander aktiv bleibt.
        </p>
        <div class="form-row-2">
          <div class="form-field">
            <label for="cfgStreakThreshold">Tage in Folge</label>
            <input id="cfgStreakThreshold" class="form-input" type="number" min="1" max="30" value="${Number(streakBonus.threshold) || 5}">
          </div>
          <div class="form-field">
            <label for="cfgStreakPoints">Extra-Sterne (⭐)</label>
            <input id="cfgStreakPoints" class="form-input" type="number" min="1" max="500" value="${Number(streakBonus.bonusPoints) || 25}">
          </div>
        </div>
      </div>

      <button type="button" class="btn-3d btn-primary btn-block" data-action="save-bonuses" style="margin-top:12px;">Bonus-Aktionen speichern</button>
    `;
  } else if (parentTab === 'children') {
    bodyHtml = `
      <div class="section-header">
        <h2 class="section-title">👨‍👩‍👧‍👦 Kinder verwalten</h2>
        <button type="button" class="btn-3d btn-primary btn-sm" data-action="edit-child">+ Kind</button>
      </div>
      <div class="ledger-list">
        ${(state.children || []).map((c) => `
          <div class="parent-row-card">
            <div class="parent-row-left">
              <div class="ledger-emoji">${escapeHtml(c.avatar)}</div>
              <div class="ledger-info">
                <div class="ledger-title">${escapeHtml(c.name)}</div>
                <div class="ledger-meta">${c.points} ⭐ · Gesamt: ${c.lifetimePoints} ⭐ · Serie: ${c.streakDays || 0} T.</div>
              </div>
            </div>
            <div class="parent-row-actions">
              <button type="button" class="btn-3d btn-green btn-sm" data-action="adjust-points" data-child-id="${escapeHtml(c.id)}" title="Sterne anpassen">±⭐</button>
              <button type="button" class="btn-3d btn-soft btn-sm" data-action="edit-child" data-child-id="${escapeHtml(c.id)}">✏️</button>
              ${state.children.length > 1 ? `<button type="button" class="btn-3d btn-rose btn-sm" data-action="delete-child" data-child-id="${escapeHtml(c.id)}">🗑️</button>` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="settings-card">
        <h3 style="margin:0;font-size:16px;font-weight:900;">👨‍👩‍👧‍👦 Familie &amp; Eltern-PIN</h3>
        <div class="form-field">
          <label for="cfgFamilyName">Familienname</label>
          <input id="cfgFamilyName" class="form-input" type="text" value="${escapeHtml(state.familyName || 'Unsere Familie')}">
        </div>
        <div class="form-field">
          <label for="cfgNewPin">Neue Eltern-PIN (4–8 Ziffern, leer lassen = unverändert)</label>
          <input id="cfgNewPin" class="form-input" type="password" inputmode="numeric" placeholder="z. B. 4821">
        </div>
        <button type="button" class="btn-3d btn-primary" data-action="save-family-settings">Speichern</button>
      </div>

      <div class="settings-card" style="margin-top:12px;">
        <h3 style="margin:0;font-size:16px;font-weight:900;">☁️ Geräte-Synchronisation (Cloudflare / WLAN)</h3>
        <p class="modal-desc" style="margin:0;">
          Verbinde alle iPhones &amp; iPads per Familien-Code. Ohne URL nutzt Sternenplan lokal im WLAN automatisch den Python-Dev-Server (falls aktiv).
        </p>
        <div class="form-field">
          <label for="cfgSyncUrl">Sync-URL (z. B. Cloudflare Worker)</label>
          <input id="cfgSyncUrl" class="form-input" type="url" value="${escapeHtml(deviceConfig.syncUrl || '')}" placeholder="https://couponia-sync.deinname.workers.dev">
        </div>
        <div class="form-field">
          <label for="cfgFamilyCode">Familien-Code</label>
          <input id="cfgFamilyCode" class="form-input" type="text" value="${escapeHtml(deviceConfig.familyCode || '')}" placeholder="FAM-XXXX-XXXX">
        </div>
        <div class="form-row-2">
          <button type="button" class="btn-3d btn-green" data-action="sync-create">Neu hochladen</button>
          <button type="button" class="btn-3d btn-primary" data-action="sync-join">Beitreten</button>
        </div>
        ${deviceConfig.familyCode ? `
          <div class="form-row-2">
            <button type="button" class="btn-3d btn-soft btn-sm" data-action="copy-invite-link">🔗 Einladungslink</button>
            <button type="button" class="btn-3d btn-soft btn-sm" data-action="sync-disconnect">Trennen</button>
          </div>
        ` : ''}
      </div>

      <div class="settings-card" style="margin-top:12px;">
        <h3 style="margin:0;font-size:16px;font-weight:900;">💾 Datensicherung (JSON)</h3>
        <div class="form-row-2">
          <button type="button" class="btn-3d btn-soft" data-action="export-backup">⬇️ Export</button>
          <button type="button" class="btn-3d btn-soft" data-action="import-backup">⬆️ Import</button>
        </div>
        <button type="button" class="btn-3d btn-rose btn-sm" data-action="lock-parent">🔒 Eltern-Modus sperren</button>
      </div>
    `;
  }

  return `${tabsHtml}${bodyHtml}`;
}
