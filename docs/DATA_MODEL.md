# Datenmodell · Couponia 🎟️

## `FamilyState` (IndexedDB `CouponiaDB.kv['family_state']` & KV `family:<CODE>`)

| Feld | Typ | Beschreibung |
| :--- | :--- | :--- |
| `schemaVersion` | `number` | Schema-Version (`1`) |
| `version` | `number` | Monoton steigende Versionsnummer für Sync & Stale-Read-Schutz |
| `updatedAt` | `string` | ISO-8601 Zeitstempel der letzten Änderung |
| `familyName` | `string` | Anzeigename der Familie |
| `pinSalt` | `string` | Zufälliges Salt für das PIN-Hashing |
| `parentPinHash` | `string` | SHA-256 Hash (`couponia-pin:<salt>:<pin>`) — **wird nie vom Server an Clients gesendet** |
| `pinIsDefault` | `boolean` | `true`, solange Standard-PIN `1234` aktiv ist |
| `children` | `Child[]` | Kinderprofile (`id, name, avatar, theme, points, lifetimePoints, streakDays, lastActiveDate, wishlistRewardId`) |
| `tasks` | `Task[]` | Aufgaben (`id, title, description, emoji, points, recurrence, assignment, assignedChildIds, requiresApproval, active`) |
| `rewards` | `Reward[]` | Prämien (`id, title, description, emoji, cost, active`) |
| `boosters` | `Booster[]` | Automatische Bonus-Regeln (`daily_bonus` für Fleiß-Bonus & `streak_bonus` für Serien-Bonus: `id, title, description, emoji, type, multiplier, threshold, bonusPoints, recurrence, active`) |
| `completions` | `Completion[]` | Abgeschlossene Aufgaben pro `periodKey` (`YYYY-MM-DD`, `YYYY-Www`, oder `once`) |
| `pendingCompletions` | `Pending[]` | Gemeldete Aufgaben, die auf Eltern-OK warten |
| `activeBoosters` | `ActiveBooster[]` | Ausgelöste Bonus-Status je Kind und `periodKey` (`status: used`) |
| `vouchers` | `Voucher[]` | Kassen-Coupons (`code: CPN-XXXX`, `status: active | redeemed | refunded`) |
| `ledger` | `LedgerEntry[]` | Punkte-Verlauf (max. 250 Einträge, mit `completionId` für Undo) |

## Aktionen (`applyFamilyAction`)
- **Kinder-Aktionen (ohne PIN):** `complete_task`, `activate_booster`, `redeem_reward`, `set_wishlist`
- **Eltern-Aktionen (`X-Parent-Pin` erforderlich):** `approve_pending`, `reject_pending`, `stamp_voucher`, `refund_voucher`, `undo_ledger`, `adjust_points`, `upsert_child`, `delete_child`, `upsert_task`, `delete_task`, `upsert_reward`, `delete_reward`, `upsert_booster`, `delete_booster`, `update_bonuses`, `update_settings`, `replace_state`
