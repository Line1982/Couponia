# AI Index · Sternenplan ⭐

> **Token-Spar-Navigation:** Lies nur die benötigten Zeilenbereiche mit `read_file(StartLine, EndLine)`.

| Datei | Zeilen | Hauptinhalt & Bereiche |
| :--- | ---: | :--- |
| [`index.html`](file:///d:/Dev/Couponia/index.html) | 134 | L1–18 Meta/PWA · L19–43 Header & Child Switcher (ohne doppelten Eltern-Button) · L45–51 Main · L53–78 Bottom Dock (`Aufgaben`, `Booster`, `Prämien`, `Verlauf`, `Eltern`) · L80–134 Modals & Confetti Canvas |
| [`styles.css`](file:///d:/Dev/Couponia/styles.css) | 1704 | Design-Tokens, 6 Kinder-Themes (`data-child-theme`), kompakte `star-hero-card`, `done-divider`, ruhige Booster-/Gutschein-Karten, Rang-Karte, `past-vouchers-details`, Bottom Dock, Modals, iPhone-Compact (`440px`), iPad-Breakpoints (`768px`, `1024px`) |
| [`sw.js`](file:///d:/Dev/Couponia/sw.js) | 72 | Network-First Service Worker (`sternenplan-cache-v1.1.0`), umgeht `/api/` und fremde Origins |
| [`js/models.js`](file:///d:/Dev/Couponia/js/models.js) | 543 | Konstanten (`CHILD_THEMES`, `AVATAR_CHOICES`, `RANKS`, `PARENT_ACTION_TYPES`), Pure-JS `sha256Hex`, `hashPin`, `generateCouponCode` (`STR-`), Datum/Perioden-Helper, `createDefaultFamilyState`, `sanitizeStateForClient` |
| [`js/domain_engine.js`](file:///d:/Dev/Couponia/js/domain_engine.js) | 769 | `getTaskStatusForChild`, `getChildBoosterStatus`, `awardTaskCompletion`, `applyFamilyAction` (alle Kinder- & Eltern-Aktionen) |
| [`js/db.js`](file:///d:/Dev/Couponia/js/db.js) | 109 | IndexedDB `CouponiaDB` (`loadFamilyState`, `saveFamilyState`, `loadDeviceConfig`, `saveDeviceConfig`, `requestPersistentStorage`) |
| [`js/sync_service.js`](file:///d:/Dev/Couponia/js/sync_service.js) | 166 | Sync-HTTP-Client (`/api/health`, `createRemoteFamily`, `fetchRemoteFamily`, `verifyRemotePin`, `sendRemoteAction`, `?sync=` Einladungslink-Parser) |
| [`js/fx_service.js`](file:///d:/Dev/Couponia/js/fx_service.js) | 186 | Web-Audio-Synthesizer (`playCoin`, `playFanfare`, `playCouponSnap`, `playStamp`, `playPending`, `playError`), `launchConfetti`, `showPointsBurst` |
| [`js/ui_render.js`](file:///d:/Dev/Couponia/js/ui_render.js) | 700 | XSS-sicheres Rendering (`escapeHtml`, `renderChildSwitcher`, `renderHero`, `renderTasksView` ohne Filter mit `done-divider`, `renderBoostersView`, `renderRewardsView` inkl. Gutscheinen, `renderHistoryView` inkl. Rang-Karte, `renderParentView`) |
| [`js/app.js`](file:///d:/Dev/Couponia/js/app.js) | 1197 | App-Controller: `dispatchAction`, Sync-Polling, PIN-Modal, CRUD-Editoren, Event-Delegation, `init` |
| [`cloudflare-worker/couponia-sync.js`](file:///d:/Dev/Couponia/cloudflare-worker/couponia-sync.js) | 872 | Cloudflare Worker + `COUPONIA_KV`, autoritative PIN-Prüfung, CORS, strukturiertes JSON-Logging |
| [`dev_server.py`](file:///d:/Dev/Couponia/dev_server.py) | 682 | Lokaler Static- & WLAN-Sync-Server (`data/local_sync.json`) |
| [`tests/test_domain_engine.mjs`](file:///d:/Dev/Couponia/tests/test_domain_engine.mjs) | 237 | Unit-Tests für Domain-Logik, Booster, Freigaben, Gutscheine, Undo & Auth |
| [`tests/test_worker_sync.mjs`](file:///d:/Dev/Couponia/tests/test_worker_sync.mjs) | 107 | Integrationstests für Cloudflare Worker mit Mock-KV |
