# Couponia Multi-Device Sync (Cloudflare Worker + KV)

Kostenloser Sync-Dienst (Cloudflare Free Tier: 100.000 Anfragen/Tag) für alle iPhones & iPads deiner Familie.

## Einrichtung in 2 Minuten (direkt im Browser, ohne lokale Tools)

1. Kostenloses Konto unter [dash.cloudflare.com](https://dash.cloudflare.com/) öffnen.
2. Links auf **Storage & Databases → KV → Create a namespace** klicken.
   - Name: `COUPONIA_KV`
3. Links auf **Compute (Workers) → Workers & Pages → Create → Create Worker** klicken.
   - Name: `couponia-sync` → **Deploy**.
4. Im Worker auf **Edit code** klicken, den kompletten Inhalt von [`couponia-sync.js`](couponia-sync.js) einfügen und rechts oben auf **Deploy** klicken.
5. Im Worker unter **Settings → Bindings → Add → KV Namespace**:
   - Variable name: `COUPONIA_KV`
   - KV namespace: `COUPONIA_KV` auswählen → **Save**.
6. Optional unter **Settings → Variables** die Variable `ALLOWED_ORIGIN` auf `https://line1982.github.io` setzen.
7. Die angezeigte Worker-URL (z. B. `https://couponia-sync.<dein-name>.workers.dev`) kopieren.
8. In **Couponia** unter **Eltern → Sync & PIN** die URL eintragen und auf **Neu hochladen** tippen.
9. Den erzeugten **Einladungslink** per WhatsApp/AirDrop/iMessage an deine Frau & die iPads schicken – 1 Tap und alle Geräte sind synchron!
