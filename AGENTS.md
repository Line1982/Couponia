# AI Agent Guidelines & Token-Optimization · Couponia 🎟️

> **Mandatory AI Instruction:** When handling coding, debugging, or enhancement requests in this workspace, **always consult [`docs/AI_INDEX.md`](file:///d:/Dev/Couponia/docs/AI_INDEX.md) first**.
> Do NOT read entire large source files into context unnecessarily. Jump directly to the exact line ranges documented in the index using `read_file(StartLine, EndLine)`.

---

## 1. Documentation Map
- **Token-Spar-Index & Zeilen-Ranges:** [`docs/AI_INDEX.md`](file:///d:/Dev/Couponia/docs/AI_INDEX.md)
- **Gesamtarchitektur & Sync-Modell:** [`docs/ARCHITECTURE.md`](file:///d:/Dev/Couponia/docs/ARCHITECTURE.md)
- **Datenmodell & Aktionen:** [`docs/DATA_MODEL.md`](file:///d:/Dev/Couponia/docs/DATA_MODEL.md)
- **Cloudflare Worker Setup:** [`cloudflare-worker/README.md`](file:///d:/Dev/Couponia/cloudflare-worker/README.md)

---

## 2. Invarianten für dieses Projekt
1. **Zero-Build Vanilla PWA:** Reines modernes Vanilla JS (ES Modules), HTML5 und CSS3. Kein Node.js-Bundler, kein Vite/Webpack, kein Build-Schritt.
2. **iPhone & iPad First:** Vollbildfähige Standalone-PWA (`100dvh`), Safe-Area-Insets, Portrait & Landscape auf iPad (keine feste Orientation-Sperre).
3. **Pure-JS SHA-256:** Niemals `crypto.subtle` voraussetzen, damit Eltern-PIN-Hashing auch über unverschlüsseltes WLAN (`http://<LAN-IP>:8080`) funktioniert.
4. **Authoritative Server-Side Sync:** Cloudflare Worker (`COUPONIA_KV`) und `dev_server.py` prüfen die Eltern-PIN (`X-Parent-Pin`) serverseitig und liefern niemals `parentPinHash` an Clients aus.
5. **C:\ Drive Schutz:** Keine Caches, Builds oder großen Temp-Dateien auf `C:\` ablegen. Projekt bleibt in `D:\Dev\Couponia`.
6. **Sprache:** UI & Dokumentation auf Deutsch (`de-DE`), Code/Identifier/Kommentare strikt auf Englisch.
7. **PowerShell 5.1 Kompatibilität:** Host-Shell nutzt Windows PowerShell 5.1 (`;` statt `&&`).
8. **Git:** Niemals eigenmächtig `git commit` oder `git push` ausführen.
