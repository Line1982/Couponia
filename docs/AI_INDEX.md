# AI Index · Couponia 🎟️

> **Token-Spar-Navigation:** Lies nur die benötigten Zeilenbereiche mit `read_file(StartLine, EndLine)`.

| Datei | Zeilen | Hauptinhalt & Bereiche |
| :--- | ---: | :--- |
| [`index.html`](file:///d:/Dev/Couponia/index.html) | 129 | L1–18 Meta/PWA · L19–48 Header & Child Switcher · L50–56 Main · L58–83 Bottom Dock · L85–128 Modals & Confetti Canvas |
| [`styles.css`](file:///d:/Dev/Couponia/styles.css) | 1462 | Design-Tokens, 6 Kinder-Themes (`data-child-theme`), 3D Payback Hero, Perforierte Coupons, Barcode/Stamp, Bottom Dock, Modals, iPhone-Compact (`440px`), iPad-Breakpoints (`768px`, `1024px`) |
| [`sw.js`](file:///d:/Dev/Couponia/sw.js) | 64 | Network-First Service Worker (`couponia-cache-v1.0.0`), umgeht `/api/` und fremde Origins |
| [`js/models.js`](file:///d:/Dev/Couponia/js/models.js) | 508 | Konstanten (`CHILD_THEMES`, `AVATAR_CHOICES`, `RANKS`, `PARENT_ACTION_TYPES`), Pure-JS `sha256Hex`, `hashPin`, Datum/Perioden-Helper, `createDefaultFamilyState`, `sanitizeStateForClient` |
| [`js/domain_engine.js`](file:///d:/Dev/Couponia/js/domain_engine.js) | 702 | `getTaskStatusForChild`, `getChildBoosterStatus`, `awardTaskCompletion`, `applyFamilyAction` (alle Kinder- & Eltern-Aktionen) |
| [`js/db.js`](file:///d:/Dev/Couponia/js/db.js) | 97 | IndexedDB `CouponiaDB` (`loadFamilyState`, `saveFamilyState`, `loadDeviceConfig`, `saveDeviceConfig`, `requestPersistentStorage`) |
| [`js/sync_service.js`](file:///d:/Dev/Couponia/js/sync_service.js) | 151 | Sync-HTTP-Client (`/api/health`, `createRemoteFamily`, `fetchRemoteFamily`, `verifyRemotePin`, `sendRemoteAction`, `?sync=` Einladungslink-Parser) |
| [`js/fx_service.js`](file:///d:/Dev/Couponia/js/fx_service.js) | 164 | Web-Audio-Synthesizer (`playCoin`, `playFanfare`, `playCouponSnap`, `playStamp`, `playPending`, `playError`), `launchConfetti`, `showPointsBurst` |
| [`js/ui_render.js`](file:///d:/Dev/Couponia/js/ui_render.js) | 647 | XSS-sicheres Rendering (`escapeHtml`, `renderChildSwitcher`, `renderHero`, `renderTasksView`, `renderCouponsView`, `renderRewardsView`, `renderHistoryView`, `renderParentView`) |
| [`js/app.js`](file:///d:/Dev/Couponia/js/app.js) | 1148 | App-Controller: `dispatchAction`, Sync-Polling, PIN-Modal, CRUD-Editoren, Event-Delegation, `init` |
| [`cloudflare-worker/couponia-sync.js`](file:///d:/Dev/Couponia/cloudflare-worker/couponia-sync.js) | 794 | Cloudflare Worker + `COUPONIA_KV`, autoritative PIN-Prüfung, CORS, strukturiertes JSON-Logging |
| [`dev_server.py`](file:///d:/Dev/Couponia/dev_server.py) | 596 | Lokaler Static- & WLAN-Sync-Server (`data/local_sync.json`) |
| [`tests/test_domain_engine.mjs`](file:///d:/Dev/Couponia/tests/test_domain_engine.mjs) | 202 | Unit-Tests für Domain-Logik, Booster, Freigaben, Gutscheine, Undo & Auth |
| [`tests/test_worker_sync.mjs`](file:///d:/Dev/Couponia/tests/test_worker_sync.mjs) | 93 | Integrationstests für Cloudflare Worker mit Mock-KV |
