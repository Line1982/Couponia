# Couponia 🎟️✨

**Das Payback-System für die Familie – Aufgaben erledigen, Punkte sammeln, eCoupons aktivieren & Belohnungen einlösen.**

Couponia ist eine bunte, verspielte **Zero-Build PWA** speziell für **iPhone & iPad**, die über GitHub Pages gehostet und per kostenlosem **Cloudflare Worker + KV** (oder lokal im WLAN über `dev_server.py`) zwischen allen Geräten der Familie synchronisiert wird.

---

## ✨ Hauptfunktionen

- **3D Payback-Punktekarte pro Kind:** Eigenes Farbthema (*Beere, Ozean, Dschungel, Sonne, Galaxie, Dino*), Avatar, Rang/Level-Fortschrittsbalken, Tages-Serie (`🔥`) und **Wunschzettel-Sparziel**.
- **Aufgaben mit Spaßfaktor:**
  - Wiederkehrend (**täglich**, **wöchentlich**, **einmalig**).
  - **Familien-Aufgaben („Wer zuerst kommt“):** Erstes Kind kassiert die Punkte.
  - **Pro Aufgabe wählbar:** Sofort-Gutschrift oder **„Wartet auf Eltern-OK“**.
- **Payback eCoupon-Booster:** Aktivieren & Extra-Punkte kassieren (`2x Punkte-Turbo`, `Fleiß-Bonus +15 °P`, `Serien-Star +25 °P`).
- **Einlösbare Kassen-Coupons:** Kinder tauschen Punkte gegen Belohnungen (Taschengeld, Medienzeit, Übernachtungsparty, …) → Eltern entwerten den Gutschein mit Stempel-Optik oder erstatten Punkte.
- **Konfetti, Sounds & Eltern-Schutz:** Web-Audio-Synthesizer (ohne Audio-Dateien), 60fps-Konfetti, schwebende `+°P`-Anzeige und **Eltern-PIN** (Standard: `1234`, auf Eltern-iPhones merkbar).
- **1-Tap Geräte-Sync:** Familien-Code + Einladungslink über Cloudflare Worker (Free Tier) oder lokal im WLAN.

---

## 🚀 Lokaler Start & WLAN-Test (iPhone / iPad)

```powershell
D:\Dev\Tools\Python312\python.exe dev_server.py
```

- **Am PC:** `http://localhost:8080`
- **Auf iPhone / iPad (gleiches WLAN):** Die im Terminal angezeigte LAN-IP in Safari öffnen → *Teilen* → *„Zum Home-Bildschirm“*.
- Der lokale Python-Server stellt automatisch denselben `/api/family/*`-Sync-Endpoint bereit (gespeichert in `data/local_sync.json`).

## ☁️ GitHub Pages & Cloudflare Sync

1. Repository auf GitHub hochladen und unter **Settings → Pages** den Branch `main` mit Ordner `/ (root)` aktivieren (`.nojekyll` liegt bereits im Repo).
   - Live-URL nach Aktivierung: `https://line1982.github.io/Couponia/`
2. Für weltweiten Sync über alle Apple-Geräte: Siehe [`cloudflare-worker/README.md`](cloudflare-worker/README.md).
3. **Standard-Eltern-PIN beim ersten Start:** `1234` (sofort unter **Eltern → Sync & PIN** änderbar).

## 🧪 Tests

```powershell
D:\Dev\Tools\nodejs\node.exe --test tests/test_domain_engine.mjs tests/test_worker_sync.mjs
D:\Dev\Tools\Python312\Scripts\ruff.exe check dev_server.py
```
