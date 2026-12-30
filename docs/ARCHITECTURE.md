# Systemarchitektur · Couponia 🎟️

> **Zweck:** Überblick über PWA-Aufbau, Domain-Engine, Offline-Persistenz und Multi-Device-Sync.
> 💡 *Für direkte Code-Sprünge:* Siehe [`docs/AI_INDEX.md`](file:///d:/Dev/Couponia/docs/AI_INDEX.md).

---

## 1. Zero-Build Vanilla PWA
- Reines HTML5, CSS3 und ES Modules ohne Build-Pipeline.
- **Responsive Shell:** `100dvh`, Safe-Area-Insets für Dynamic Island / Home Indicator, iPhone-Single-Column und iPad-2/3-Column-Grids (`768px` / `1024px`).
- **Service Worker (`sw.js`):** Network-First für statische Assets mit Offline-Cache; `/api/*` und fremde Origins werden niemals gecacht.

## 2. Einheitliche Domain-Engine
- Alle Zustandsänderungen laufen als reine Aktionen durch `applyFamilyAction(state, action, context)` in `js/domain_engine.js`.
- **Client-Lokalmodus:** Führt Aktionen direkt gegen IndexedDB aus.
- **Sync-Modus:** Sendet Aktionen an den Cloudflare Worker (oder `dev_server.py`). Der Server prüft `X-Parent-Pin` autoritativ für alle Eltern-Aktionen (`PARENT_ACTION_TYPES`), berechnet Punkte/Booster/Streaks neu, erhöht `state.version` und liefert den bereinigten State (`sanitizeState`, ohne `parentPinHash`) zurück.

## 3. Sicherheits- & Konsistenzmodell
- **Pure-JS SHA-256:** Funktioniert identisch auf HTTPS (GitHub Pages), `localhost` und unverschlüsseltem WLAN (`http://<LAN-IP>:8080`).
- **KV Stale-Read Guard:** Gepollte Server-Zustände überschreiben den lokalen Zustand nur, wenn `remote.version > local.version`.
- **XSS-Schutz:** Jede Benutzereingabe läuft beim HTML-Rendering durch `escapeHtml()`.
- **PIN-Schutz:** 16 administrative Aktionen erfordern `isParentAuthorized === true` (sonst HTTP `403`).
