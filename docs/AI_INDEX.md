# AI Index · Sternenplan ⭐

> **Token-Spar-Navigation:** Lies nur die benötigten Zeilenbereiche mit `read_file(StartLine, EndLine)`.

| Datei | Zeilen | Hauptinhalt & Bereiche |
| :--- | ---: | :--- |
| [`index.html`](file:///d:/Dev/Couponia/index.html) | 125 | L1–18 Meta/PWA (`styles.css?v=1.2.2`) · L19–47 Header (mit dezentem Eltern-Button rechts oben) & Child Switcher · L49–55 Main · L57–69 Kompaktes Bottom Dock (`Aufgaben`, `Prämien`) · L71–125 Modals & Confetti Canvas |
| [`styles.css`](file:///d:/Dev/Couponia/styles.css) | 1795 | Design-Tokens, dezenter `.parent-header-btn`, 6 Kinder-Themes (`data-child-theme`), kompakte `star-hero-card`, `done-divider`, `bonus-status-grid`/`bonus-status-card`, ruhige Gutschein-Karten, Rang-Karte, `past-vouchers-details`, inhaltsangepasstes 2-Button Bottom Dock (`fit-content`), Modals, iPhone-Compact (`440px`), iPad-Breakpoints (`768px`, `1024px`) |
| [`sw.js`](file:///d:/Dev/Couponia/sw.js) | 72 | Network-First Service Worker (`sternenplan-cache-v1.2.2`), umgeht `/api/` und fremde Origins |
| [`js/models.js`](file:///d:/Dev/Couponia/js/models.js) | 532 | Konstanten (`CHILD_THEMES`, `AVATAR_CHOICES`, `RANKS`, `PARENT_ACTION_TYPES` inkl. `update_bonuses`), Pure-JS `sha256Hex`, `hashPin`, `generateCouponCode` (`STR-`), Datum/Perioden-Helper, `createDefaultFamilyState` (Fleiß- & Serien-Bonus), `sanitizeStateForClient` |
| [`js/domain_engine.js`](file:///d:/Dev/Couponia/js/domain_engine.js) | 863 | `getTaskStatusForChild`, `getLiveStreakDays`, `getBonusRules`, `getChildBoosterStatus`, `awardTaskCompletion` (automatischer Fleiß-/Serien-Bonus), `applyFamilyAction` (inkl. `update_bonuses` & Bonus-Rollback bei `undo_ledger`) |
| [`js/db.js`](file:///d:/Dev/Couponia/js/db.js) | 109 | IndexedDB `CouponiaDB` (`loadFamilyState`, `saveFamilyState`, `loadDeviceConfig`, `saveDeviceConfig`, `requestPersistentStorage`) |
| [`js/sync_service.js`](file:///d:/Dev/Couponia/js/sync_service.js) | 166 | Sync-HTTP-Client (`/api/health`, `createRemoteFamily`, `fetchRemoteFamily`, `verifyRemotePin`, `sendRemoteAction`, `?sync=` Einladungslink-Parser) |
| [`js/fx_service.js`](file:///d:/Dev/Couponia/js/fx_service.js) | 186 | Web-Audio-Synthesizer (`playCoin`, `playFanfare`, `playCouponSnap`, `playStamp`, `playPending`, `playError`), `launchConfetti`, `showPointsBurst` |
| [`js/ui_render.js`](file:///d:/Dev/Couponia/js/ui_render.js) | 711 | XSS-sicheres Rendering (`escapeHtml`, `renderChildSwitcher`, `renderHero`, `renderChildBonuses`, `renderTasksView` mit Bonus-Statuskarten & `done-divider`, `renderRewardsView` inkl. Gutscheinen, `renderHistoryView` inkl. Rang-Karte, `renderParentView` inkl. `Verlauf`- & `Boni`-Tab) |
| [`js/app.js`](file:///d:/Dev/Couponia/js/app.js) | 1123 | App-Controller: `dispatchAction`, Sync-Polling, PIN-Modal, Header-Eltern-Toggle (`toggle-parent-view`), CRUD-Editoren, `save-bonuses`, Event-Delegation, `init` |
| [`cloudflare-worker/couponia-sync.js`](file:///d:/Dev/Couponia/cloudflare-worker/couponia-sync.js) | 927 | Cloudflare Worker + `COUPONIA_KV`, autoritative PIN-Prüfung, automatische Boni & `update_bonuses`, CORS, strukturiertes JSON-Logging |
| [`dev_server.py`](file:///d:/Dev/Couponia/dev_server.py) | 733 | Lokaler Static- & WLAN-Sync-Server (`data/local_sync.json`) inkl. automatischer Boni & `update_bonuses` |
| [`tests/test_domain_engine.mjs`](file:///d:/Dev/Couponia/tests/test_domain_engine.mjs) | 303 | Unit-Tests für Domain-Logik, automatischen Fleiß-/Serien-Bonus, `update_bonuses`, Freigaben, Gutscheine, Undo & Auth |
| [`tests/test_worker_sync.mjs`](file:///d:/Dev/Couponia/tests/test_worker_sync.mjs) | 138 | Integrationstests für Cloudflare Worker mit Mock-KV (inkl. `update_bonuses` & automatischem Tages-Bonus) |
