/**
 * Pure HTML rendering helpers for Couponia views.
 * Every user-supplied value is strictly escaped via escapeHtml() to prevent XSS.
 */

import {
  getRankForPoints,
  getRecurrenceLabel
} from './models.js';
import {
  getChildBoosterStatus,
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
        <span class="child-chip-pts">${Number(child.points) || 0} °P</span>
      </button>
    `;
  }).join('');
}

export function renderHero(state, activeChild, dateKey, weekKey) {
  if (!activeChild) return '';
  const rank = getRankForPoints(activeChild.lifetimePoints);
  const wishlistReward = activeChild.wishlistRewardId
    ? (state.rewards || []).find((r) => r.id === activeChild.wishlistRewardId && r.active)
    : null;

  const activeBoosters = (state.boosters || []).filter((b) => b.active).map((b) => {
    const st = getChildBoosterStatus(state, b, activeChild.id, dateKey, weekKey);
    return { booster: b, status: st };
  }).filter((item) => item.status.status === 'activated');

  const wishlistHtml = wishlistReward
    ? (() => {
      const cost = Math.max(1, Number(wishlistReward.cost) || 1);
      const pts = Math.max(0, Number(activeChild.points) || 0);
      const pct = Math.min(100, Math.round((pts / cost) * 100));
      const remaining = Math.max(0, cost - pts);
      return `
        <section class="wishlist-card">
          <div class="wishlist-head">
            <div class="wishlist-title-row">
              <div class="wishlist-emoji">${escapeHtml(wishlistReward.emoji)}</div>
              <div>
                <div class="wishlist-kicker">Mein Wunschzettel</div>
                <div class="wishlist-name">${escapeHtml(wishlistReward.title)}</div>
              </div>
            </div>
            ${remaining === 0
              ? `<button type="button" class="btn-3d btn-green btn-sm" data-action="open-redeem" data-reward-id="${escapeHtml(wishlistReward.id)}">Einlösen!</button>`
              : `<button type="button" class="btn-3d btn-soft btn-sm" data-action="go-tab" data-tab="rewards">Prämien</button>`
            }
          </div>
          <div class="wishlist-progress">
            <div class="progress-track">
              <div class="progress-fill" style="width:${pct}%"></div>
            </div>
          </div>
          <div class="wishlist-foot">
            <span>${pts} / ${cost} °P (${pct}%)</span>
            <span>${remaining === 0 ? '🎉 Geschafft!' : `Noch ${remaining} °P bis zum Ziel`}</span>
          </div>
        </section>
      `;
    })()
    : `
      <section class="wishlist-card">
        <div class="wishlist-head">
          <div class="wishlist-title-row">
            <div class="wishlist-emoji">🎯</div>
            <div>
              <div class="wishlist-kicker">Sparziel wählen</div>
              <div class="wishlist-name">Noch kein Wunsch ausgewählt</div>
            </div>
          </div>
          <button type="button" class="btn-3d btn-soft btn-sm" data-action="go-tab" data-tab="rewards">Aussuchen</button>
        </div>
        <div class="wishlist-foot">
          <span>Tippe bei einer Prämie auf ☆, um sie hier zu verfolgen!</span>
        </div>
      </section>
    `;

  const boosterStripHtml = activeBoosters.length > 0
    ? `<div class="active-booster-strip">
        ${activeBoosters.map(({ booster, status }) => `
          <span class="booster-mini-pill">
            ${escapeHtml(booster.emoji)} ${escapeHtml(booster.title)}
            ${booster.type === 'multiplier' ? '(bereit!)' : `(${status.progress}/${status.threshold})`}
          </span>
        `).join('')}
      </div>`
    : '';

  return `
    <div class="hero-grid">
      <section class="payback-card">
        <div class="payback-card-top">
          <div class="payback-profile">
            <div class="payback-avatar">${escapeHtml(activeChild.avatar)}</div>
            <div>
              <div class="payback-name">${escapeHtml(activeChild.name)}</div>
              <div class="payback-label">Couponia Punktekarte</div>
            </div>
          </div>
          <div class="streak-pill">🔥 ${Number(activeChild.streakDays) || 0} ${Number(activeChild.streakDays) === 1 ? 'Tag' : 'Tage'}</div>
        </div>
        <div class="payback-points-row">
          <span class="payback-points">${Number(activeChild.points) || 0}</span>
          <span class="payback-unit">°P</span>
        </div>
        <div class="rank-bar-wrap">
          <div class="rank-meta">
            <span>${escapeHtml(rank.current.emoji)} ${escapeHtml(rank.current.title)}</span>
            <span>${rank.next ? `Noch ${rank.pointsToNext} °P → ${escapeHtml(rank.next.title)}` : 'Höchstes Level!'}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${rank.progressPct}%"></div>
          </div>
        </div>
      </section>
      ${wishlistHtml}
    </div>
    ${boosterStripHtml}
  `;
}

export function renderTasksView(state, activeChild, dateKey, weekKey, taskFilter) {
  const activeMultiplierBooster = (state.boosters || []).find((b) => {
    if (!b.active || b.type !== 'multiplier') return false;
    return getChildBoosterStatus(state, b, activeChild.id, dateKey, weekKey).status === 'activated';
  });
  const activeMultiplier = activeMultiplierBooster ? Math.max(2, Number(activeMultiplierBooster.multiplier) || 2) : 1;

  const assignedTasks = (state.tasks || []).filter((t) => {
    if (!t.active) return false;
    if (t.assignment === 'specific') {
      return Array.isArray(t.assignedChildIds) && t.assignedChildIds.includes(activeChild.id);
    }
    return true;
  });

  const filtered = taskFilter === 'all'
    ? assignedTasks
    : assignedTasks.filter((t) => t.recurrence === taskFilter);

  const enriched = filtered.map((task) => ({
    task,
    st: getTaskStatusForChild(state, task, activeChild.id, dateKey, weekKey)
  }));

  const order = { available: 0, pending_by_me: 1, claimed_by_other: 2, completed_by_me: 3 };
  enriched.sort((a, b) => (order[a.st.status] ?? 9) - (order[b.st.status] ?? 9));

  const openCount = enriched.filter((x) => x.st.status === 'available').length;

  const cardsHtml = enriched.length === 0
    ? `<div class="empty-state"><span class="empty-emoji">🌟</span>Keine Aufgaben in dieser Kategorie.</div>`
    : `<div class="card-grid grid-3">
      ${enriched.map(({ task, st }) => {
        const displayPts = activeMultiplier > 1 && st.status === 'available'
          ? Math.round(Number(task.points) * activeMultiplier)
          : Number(task.points);
        const cardClass = st.status === 'completed_by_me'
          ? 'is-done'
          : st.status === 'pending_by_me'
            ? 'is-pending'
            : st.status === 'claimed_by_other'
              ? 'is-claimed'
              : '';

        let actionBtn = '';
        if (st.status === 'available') {
          actionBtn = `<button type="button" class="btn-3d btn-green" data-action="complete-task" data-task-id="${escapeHtml(task.id)}">
            ${task.requiresApproval ? '✓ Melden' : '✓ Erledigt!'}
          </button>`;
        } else if (st.status === 'completed_by_me') {
          actionBtn = `<span class="tag" style="background:#d1fae5;color:#065f46;">✅ Geschafft!</span>`;
        } else if (st.status === 'pending_by_me') {
          actionBtn = `<span class="tag" style="background:#fef3c7;color:#92400e;">⏳ Wartet auf Eltern</span>`;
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
                <div class="tag-row">
                  <span class="tag">${escapeHtml(getRecurrenceLabel(task.recurrence))}</span>
                  ${task.assignment === 'who_first' ? '<span class="tag who-first">⚡ Wer zuerst kommt</span>' : ''}
                  ${task.requiresApproval ? '<span class="tag approval">👀 Eltern-OK</span>' : ''}
                  ${activeMultiplier > 1 && st.status === 'available' ? `<span class="tag boost">${activeMultiplier}x Turbo aktiv!</span>` : ''}
                </div>
              </div>
            </div>
            <div class="task-bottom">
              <span class="points-chip ${activeMultiplier > 1 && st.status === 'available' ? 'boosted' : ''}">+${displayPts} °P</span>
              ${actionBtn}
            </div>
          </article>
        `;
      }).join('')}
    </div>`;

  return `
    <div class="section-header">
      <h2 class="section-title">✅ Aufgaben</h2>
      <span class="section-pill">${openCount} offen</span>
    </div>
    <div class="filter-bar">
      ${[
        ['all', 'Alle'],
        ['daily', 'Täglich'],
        ['weekly', 'Wöchentlich'],
        ['once', 'Einmalig']
      ].map(([id, label]) => `
        <button type="button" class="filter-chip ${taskFilter === id ? 'active' : ''}" data-action="set-task-filter" data-filter="${id}">${label}</button>
      `).join('')}
    </div>
    ${cardsHtml}
  `;
}

export function renderCouponsView(state, activeChild, dateKey, weekKey, isParentUnlocked) {
  const boosters = (state.boosters || []).filter((b) => b.active);
  const myVouchers = (state.vouchers || []).filter((v) => v.childId === activeChild.id);
  const activeVouchers = myVouchers.filter((v) => v.status === 'active');
  const pastVouchers = myVouchers.filter((v) => v.status !== 'active').slice(0, 12);

  const boosterHtml = boosters.length === 0
    ? `<div class="empty-state"><span class="empty-emoji">⚡</span>Aktuell keine eCoupons verfügbar.</div>`
    : `<div class="card-grid grid-3">
      ${boosters.map((b) => {
        const st = getChildBoosterStatus(state, b, activeChild.id, dateKey, weekKey);
        const cls = st.status === 'activated' ? 'activated' : st.status === 'used' ? 'used' : '';
        let actionHtml = '';
        if (st.status === 'available') {
          actionHtml = `<button type="button" class="btn-3d btn-primary btn-sm" data-action="activate-booster" data-booster-id="${escapeHtml(b.id)}">Aktivieren</button>`;
        } else if (st.status === 'activated') {
          actionHtml = b.type === 'multiplier'
            ? `<span class="tag" style="background:#d1fae5;color:#065f46;">✅ Bereit für nächste Aufgabe</span>`
            : `<span class="tag" style="background:#d1fae5;color:#065f46;">Aktiv: ${st.progress}/${st.threshold}</span>`;
        } else {
          actionHtml = `<span class="tag">✓ Eingelöst</span>`;
        }
        return `
          <article class="coupon-card ${cls}">
            <div class="coupon-top">
              <div class="coupon-badge-icon">${escapeHtml(b.emoji)}</div>
              <div>
                <h3 class="task-title">${escapeHtml(b.title)}</h3>
                <p class="task-desc">${escapeHtml(b.description)}</p>
              </div>
            </div>
            <div class="task-bottom">
              <span class="tag">${escapeHtml(getRecurrenceLabel(b.recurrence || 'daily'))}</span>
              ${actionHtml}
            </div>
          </article>
        `;
      }).join('')}
    </div>`;

  const renderVoucherCard = (v) => {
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
      <article class="coupon-card ${cls}">
        ${stamp}
        <div class="coupon-top">
          <div class="coupon-badge-icon">${escapeHtml(v.rewardEmoji)}</div>
          <div>
            <h3 class="task-title">${escapeHtml(v.rewardTitle)}</h3>
            <p class="task-desc">${v.cost} °P · ${escapeHtml(formatShortDateTime(v.createdAt))}</p>
          </div>
        </div>
        <div class="coupon-barcode" aria-hidden="true"></div>
        <div class="voucher-code-row">
          <span>${escapeHtml(v.code)}</span>
          ${v.status === 'active'
            ? (isParentUnlocked
              ? `<button type="button" class="btn-3d btn-green btn-sm" data-action="stamp-voucher" data-voucher-id="${escapeHtml(v.id)}">Entwerten</button>`
              : `<button type="button" class="btn-3d btn-amber btn-sm" data-action="show-voucher" data-voucher-id="${escapeHtml(v.id)}">Zeigen</button>`)
            : `<span>${escapeHtml(formatShortDateTime(v.redeemedAt))}</span>`}
        </div>
      </article>
    `;
  };

  return `
    <div class="section-header">
      <h2 class="section-title">⚡ eCoupon-Booster</h2>
      <span class="section-pill">Wie Payback</span>
    </div>
    ${boosterHtml}

    <div class="section-header" style="margin-top:18px;">
      <h2 class="section-title">🎟️ Meine Kassen-Coupons</h2>
      <span class="section-pill">${activeVouchers.length} aktiv</span>
    </div>
    ${activeVouchers.length === 0
      ? `<div class="empty-state"><span class="empty-emoji">🎁</span>Noch keine aktiven Gutscheine. Tausche Punkte im Shop ein!</div>`
      : `<div class="card-grid">${activeVouchers.map(renderVoucherCard).join('')}</div>`}

    ${pastVouchers.length > 0 ? `
      <div class="section-header" style="margin-top:18px;">
        <h2 class="section-title">✅ Schon eingelöst</h2>
      </div>
      <div class="card-grid">${pastVouchers.map(renderVoucherCard).join('')}</div>
    ` : ''}
  `;
}

export function renderRewardsView(state, activeChild) {
  const rewards = (state.rewards || []).filter((r) => r.active);
  const childPts = Math.max(0, Number(activeChild.points) || 0);

  if (rewards.length === 0) {
    return `
      <div class="section-header"><h2 class="section-title">🎁 Prämien-Shop</h2></div>
      <div class="empty-state"><span class="empty-emoji">🛒</span>Noch keine Prämien angelegt.</div>
    `;
  }

  return `
    <div class="section-header">
      <h2 class="section-title">🎁 Prämien-Shop</h2>
      <span class="section-pill">Du hast ${childPts} °P</span>
    </div>
    <div class="card-grid grid-3">
      ${rewards.map((r) => {
        const cost = Math.max(1, Number(r.cost) || 1);
        const canAfford = childPts >= cost;
        const missing = Math.max(0, cost - childPts);
        const pct = Math.min(100, Math.round((childPts / cost) * 100));
        const isWishlist = activeChild.wishlistRewardId === r.id;
        return `
          <article class="reward-card ${isWishlist ? 'is-wishlist' : ''}">
            <div class="reward-top">
              <div class="task-top" style="flex:1;">
                <div class="task-emoji-box">${escapeHtml(r.emoji)}</div>
                <div class="task-info">
                  <h3 class="task-title">${escapeHtml(r.title)}</h3>
                  ${r.description ? `<p class="task-desc">${escapeHtml(r.description)}</p>` : ''}
                </div>
              </div>
              <button type="button" class="wishlist-toggle-btn ${isWishlist ? 'active' : ''}" data-action="toggle-wishlist" data-reward-id="${escapeHtml(r.id)}" title="Als Wunschziel merken">
                ${isWishlist ? '⭐' : '☆'}
              </button>
            </div>
            <div class="reward-progress-bar">
              <div class="reward-progress-fill" style="width:${pct}%"></div>
            </div>
            <div class="task-bottom">
              <span class="reward-cost">${cost} °P</span>
              ${canAfford
                ? `<button type="button" class="btn-3d btn-primary btn-sm" data-action="open-redeem" data-reward-id="${escapeHtml(r.id)}">Einlösen</button>`
                : `<span class="tag">Noch ${missing} °P</span>`}
            </div>
          </article>
        `;
      }).join('')}
    </div>
  `;
}

export function renderHistoryView(state, activeChild, isParentUnlocked) {
  const entries = (state.ledger || []).filter((l) => l.childId === activeChild.id);
  if (entries.length === 0) {
    return `
      <div class="section-header"><h2 class="section-title">📜 Punkte-Verlauf</h2></div>
      <div class="empty-state"><span class="empty-emoji">✨</span>Hier erscheinen alle gesammelten Punkte und eingelösten Prämien.</div>
    `;
  }

  return `
    <div class="section-header">
      <h2 class="section-title">📜 Verlauf von ${escapeHtml(activeChild.name)}</h2>
      <span class="section-pill">${entries.length} Einträge</span>
    </div>
    <div class="ledger-list">
      ${entries.map((entry) => {
        const delta = Number(entry.pointsDelta) || 0;
        const deltaCls = delta > 0 ? 'pos' : delta < 0 ? 'neg' : 'zero';
        const deltaText = delta > 0 ? `+${delta} °P` : `${delta} °P`;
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

export function renderParentView(state, parentTab, isParentUnlocked, deviceConfig) {
  if (!isParentUnlocked) {
    return `
      <section class="parent-locked-box">
        <div class="parent-locked-icon">🛡️</div>
        <h2 style="margin:0;font-size:22px;font-weight:900;">Eltern-Bereich geschützt</h2>
        <p class="modal-desc" style="max-width:340px;margin:0;">
          Hier können Mama &amp; Papa Aufgaben, Prämien, Booster, Kinder, Freigaben und den Familien-Sync verwalten.
        </p>
        <button type="button" class="btn-3d btn-primary" data-action="open-pin-modal">🔓 Mit Eltern-PIN entsperren</button>
      </section>
    `;
  }

  const childrenMap = new Map((state.children || []).map((c) => [c.id, c]));
  const pending = state.pendingCompletions || [];
  const activeVouchers = (state.vouchers || []).filter((v) => v.status === 'active');

  const tabsHtml = `
    <div class="parent-tabs">
      ${[
        ['approvals', `Freigaben (${pending.length + activeVouchers.length})`],
        ['tasks', 'Aufgaben'],
        ['rewards', 'Prämien'],
        ['boosters', 'eCoupons'],
        ['children', 'Kinder'],
        ['settings', 'Sync & PIN']
      ].map(([id, label]) => `
        <button type="button" class="parent-tab-btn ${parentTab === id ? 'active' : ''}" data-action="set-parent-tab" data-parent-tab="${id}">${label}</button>
      `).join('')}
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
                    <div class="ledger-meta">${escapeHtml(child ? `${child.avatar} ${child.name}` : 'Kind')} · +${task ? task.points : 0} °P</div>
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
        <h2 class="section-title">🎟️ Offene Kassen-Coupons</h2>
        <span class="section-pill">${activeVouchers.length} aktiv</span>
      </div>
      ${activeVouchers.length === 0
        ? `<div class="empty-state">Keine offenen Coupons zum Entwerten.</div>`
        : `<div class="ledger-list">
          ${activeVouchers.map((v) => {
            const child = childrenMap.get(v.childId);
            return `
              <div class="parent-row-card">
                <div class="parent-row-left">
                  <div class="ledger-emoji">${escapeHtml(v.rewardEmoji)}</div>
                  <div class="ledger-info">
                    <div class="ledger-title">${escapeHtml(v.rewardTitle)}</div>
                    <div class="ledger-meta">${escapeHtml(child ? `${child.avatar} ${child.name}` : 'Kind')} · ${escapeHtml(v.code)} · ${v.cost} °P</div>
                  </div>
                </div>
                <div class="parent-row-actions">
                  <button type="button" class="btn-3d btn-green btn-sm" data-action="stamp-voucher" data-voucher-id="${escapeHtml(v.id)}">✓ Einlösen</button>
                  <button type="button" class="btn-3d btn-soft btn-sm" data-action="refund-voucher" data-voucher-id="${escapeHtml(v.id)}" title="Punkte erstatten">↩️</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>`}
    `;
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
                <div class="ledger-meta">+${t.points} °P · ${escapeHtml(getRecurrenceLabel(t.recurrence))}${t.assignment === 'who_first' ? ' · Wer zuerst' : ''}${t.requiresApproval ? ' · Eltern-OK' : ''}${t.active ? '' : ' · (Pausiert)'}</div>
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
                <div class="ledger-meta">${r.cost} °P${r.active ? '' : ' · (Pausiert)'}</div>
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
  } else if (parentTab === 'boosters') {
    bodyHtml = `
      <div class="section-header">
        <h2 class="section-title">⚡ eCoupons verwalten</h2>
        <button type="button" class="btn-3d btn-primary btn-sm" data-action="edit-booster">+ Neu</button>
      </div>
      <div class="ledger-list">
        ${(state.boosters || []).map((b) => `
          <div class="parent-row-card">
            <div class="parent-row-left">
              <div class="ledger-emoji">${escapeHtml(b.emoji)}</div>
              <div class="ledger-info">
                <div class="ledger-title">${escapeHtml(b.title)}</div>
                <div class="ledger-meta">${escapeHtml(getRecurrenceLabel(b.recurrence || 'daily'))} · ${b.type === 'multiplier' ? `${b.multiplier}x Punkte` : `+${b.bonusPoints} °P ab ${b.threshold}`}${b.active ? '' : ' · (Pausiert)'}</div>
              </div>
            </div>
            <div class="parent-row-actions">
              <button type="button" class="btn-3d btn-soft btn-sm" data-action="edit-booster" data-booster-id="${escapeHtml(b.id)}">✏️</button>
              <button type="button" class="btn-3d btn-rose btn-sm" data-action="delete-booster" data-booster-id="${escapeHtml(b.id)}">🗑️</button>
            </div>
          </div>
        `).join('')}
      </div>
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
                <div class="ledger-meta">${c.points} °P · Gesamt: ${c.lifetimePoints} °P · Serie: ${c.streakDays || 0} T.</div>
              </div>
            </div>
            <div class="parent-row-actions">
              <button type="button" class="btn-3d btn-green btn-sm" data-action="adjust-points" data-child-id="${escapeHtml(c.id)}" title="Punkte anpassen">±°P</button>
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
          Verbinde alle iPhones &amp; iPads per Familien-Code. Ohne URL nutzt Couponia lokal im WLAN automatisch den Python-Dev-Server (falls aktiv).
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
