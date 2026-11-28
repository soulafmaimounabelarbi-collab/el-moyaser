# El Moyaser — architecture

Two apps share one shop's data:

| Part | Folder | Technology |
|---|---|---|
| Desktop program (existing, v1.0.4 + sync) | `shop-manager/` | Electron 29, Node.js, better-sqlite3 (local SQLite) |
| Mobile app (Android + iOS) | `mobile/` | React Native 0.88 with Expo SDK 58, expo-sqlite (local SQLite) |
| Shared core | `packages/core/` | Plain JavaScript, no dependencies |
| Sync server (your VPS) | `sync-server/` | Node.js 20, Express, SQLite, behind Caddy (HTTPS) |

```
 Desktop (Windows)                    Phones (Android / iOS)
 ┌──────────────────────┐             ┌──────────────────────┐
 │ UI (HTML/JS)         │             │ UI (React Native)    │
 │ controllers ─────────┼── same ─────┼─ controllers         │
 │ shared core ─────────┼── same ─────┼─ shared core         │
 │ SQLite + triggers    │             │ SQLite + triggers    │
 └──────────┬───────────┘             └──────────┬───────────┘
            │ HTTPS (only when online)            │
            └──────────────┬──────────────────────┘
                   ┌───────▼────────┐
                   │ Caddy (TLS)    │  your VPS
                   │ sync server    │
                   │ SQLite         │
                   └────────────────┘
```

## Why React Native (Expo)

* **One codebase for Android and iOS**, as required.
* **The same business logic, not a copy of it.** React Native runs JavaScript, like the
  desktop. The phone bundles the desktop's own controllers (`shop-manager/backend/controllers`)
  and migrations (`shop-manager/database/migrate.js`) unchanged. A small adapter
  (`mobile/src/db/expoAdapter.js`) gives expo-sqlite the same API as better-sqlite3, so a sale,
  a repair payment or a stock write-off follows exactly the same rules on both platforms. Flutter
  or native apps would have needed a second implementation of every rule, which is how two
  apps drift apart.
* **Mature offline storage** (expo-sqlite, synchronous API), camera barcode scanning, printing
  (AirPrint / Android print service), sharing, SMS, secure storage, all maintained by Expo.
* **Cloud builds with EAS**: no Mac needed to produce the iOS app.

Native code needed for Bluetooth printers (react-native-bluetooth-classic, react-native-star-io10)
and direct SMS (`mobile/modules/direct-sms`, Kotlin) means the app runs as a development or
production build, not inside the Expo Go app.

## How the same rules run on both sides

| Rule | Where it lives |
|---|---|
| Sales, returns, cancellations, repairs, debts, cash, stock, zakat, users | `shop-manager/backend/controllers/*.js` (both apps) |
| Database schema and in-place migrations | `shop-manager/database/schema.sql` + `migrate.js` (both apps) |
| Customer message templates (ar/fr/en) | `shop-manager/backend/i18n/customerMessages.js` (both apps) |
| Excel import validation (errors by cell, duplicate file) | `shop-manager/backend/services/productImportService.js` (both apps) |
| Sync, numbering, amount in words, cart totals, permissions | `packages/core/src` (copied into `shop-manager/backend/core` for the installer; imported directly by the phone) |
| Interface texts | desktop `i18n.js`; the phone reuses all 2,251 desktop texts (generated) + its own phone texts |

`npm run check` fails if the desktop copy of the core, the generated schema/texts, or any phone
translation is out of date.

## Sync design

### Global ids
Every shared table keeps its local integer `id` (so the existing controllers are untouched) and
gains `sync_uid` (global id) and `sync_hlc` (creation clock). Links between rows travel as
uids and are translated back to local ids on arrival. Rows that must merge when created on
two devices get a natural uid: products `p:<barcode>`, users `u:<username>`, settings `s:<key>`.

### Capture: database triggers
No controller had to be rewritten for sync. Triggers on every shared table:
1. advance a **hybrid logical clock** (milliseconds × 1000; the last two digits are the device
   index, so clocks from two devices never tie),
2. give new rows a uid,
3. append the change (table, uid, changed columns, clock, user) to `sync_outbox`,
4. append it to `audit_log` (user, device, time) — kept forever on the device.

Triggers are skipped while changes received from the server are being written.

### Append-only history
`sales`, `sale_items`, `sale_returns`, `sale_return_items`, `debt_payments`,
`supplier_debt_payments`, `cash_register`, `inventory_movements` are **ledger** tables:
`BEFORE DELETE/UPDATE` triggers refuse to delete them or change amounts (`APPEND_ONLY` error).
A cancellation is a new reversing entry (stock `in`, cash `refund`). Only status columns move
forward (`sales.cancelled_at`, `payment_status`, `notes`; `sale_items.product_id` when a typed
line is linked to a product). The server enforces the same rule.

Three desktop paths that used to delete history were changed accordingly:
deleting an exchange now reverses the trade-in with an `out` movement; deleting a customer is
refused when they have invoices, debts, payments or tickets; exchange columns are created at
start-up instead of at run time.

### Running totals add up
Stock (`products.quantity`), debt balances (`customer_debts.paid_amount/remaining_amount`,
`supplier_debts.*`) and person balances (`customers.total_debt`, `suppliers.total_debt`) are
**not** sent. Each device keeps `<total>_base` (sent, latest-edit-wins) and recomputes
`total = base + Σ history rows`. Two phones selling the same product offline therefore both
count; a manual correction (no movement) is captured into the base before each sync.

### Cash balance
`cash_register.balance_after` is rebuilt in clock order after every merge from each row's own
effect (`cash_delta`, recorded when the row was written); shift open/close rows set the balance
to the counted amount. Controllers read the last balance in clock order
(`ORDER BY sync_hlc DESC, sync_uid DESC`), so every device shows the same live balance.

### Push / pull
* `collectChanges` groups the outbox by row and sends the current values of the changed
  columns with their clocks. A batch leaves the outbox **only after the server confirms it**.
  If the connection drops after the server stored it, the batch is sent again and the server
  treats it as already applied (same clocks / existing uid) — nothing is lost or duplicated.
* The server merges field by field (newest clock wins), stores every change in an append-only
  `changes` log, and gives each changed row a sequence number.
* `pull?since=N` returns merged rows newer than N. The device applies them: records take the
  server's value unless this device has a newer unsent edit of that field; ledger rows are
  inserted once; totals and the cash chain are rebuilt; the device's clock moves past the
  newest clock seen.
* A row whose parent hasn't arrived yet waits in `sync_inbox_pending` and is retried.
* Same barcode/username under two uids: the received copy is kept with a renamed value and
  reported in **Devices & sync → conflicts** for the manager.

### Document numbers
`INV-20261127-A0001` = prefix, local date, **device code**, counter. The server hands out
codes A, B, C… once per shop and never reuses them (a revoked phone's code stays retired).
The counter is the highest number this device used that day + 1, read from the table, so it
survives restarts and restores. Used for invoices (INV), returns (RET), repair tickets (REP),
exchanges (EXC).

### Pairing and devices
1. The manager connects the desktop once (*Devices & sync*: server address, setup key, shop
   name). The desktop becomes device **A** (main) and uploads its existing data.
2. *Add a phone* shows a QR code (one-time code, 10 minutes, ~50 bits, single use).
3. The phone scans it, gets its own token and code, **empties its shared tables** and downloads
   the shop. Staff then sign in with their usual accounts (users table is synced; passwords are
   bcrypt hashes).
4. The desktop lists devices with their last sync time and can rename or revoke them. A revoked
   phone gets `401 revoked`, stops syncing and offers to erase the shop's data.

### Security
* All traffic is HTTPS (Caddy, Let's Encrypt). The apps refuse a non-HTTPS server (except
  localhost / LAN addresses for testing).
* Device tokens: 256-bit random, stored hashed (SHA-256) on the server; on the desktop
  encrypted with Windows DPAPI (`safeStorage`), on phones in the Keychain/Keystore
  (`expo-secure-store`). Never in the database.
* Creating a shop needs the server's `SETUP_KEY`. Only the main desktop can pair or revoke.
* Permissions are enforced on every device from the synced `users.permissions`, including
  direct links on the phone (route guard), exactly like the desktop's `App.canSee`.
* The optional AI key stays on the VPS; phones send invoice photos to `/v1/ai/invoice`.

### Offline
Both apps work fully offline: all reads and writes are local. Internet is only used to sync,
open WhatsApp, and read invoices with AI. The desktop works with no server configured at all
(standalone, as before).
