# Data model

Both apps use the same SQLite schema: `shop-manager/database/schema.sql` plus the in-place
migrations in `shop-manager/database/migrate.js`, then the sync layer from
`packages/core/src/syncSchema.js`. The sync rules per table are in `packages/core/src/tables.js`.

## Shared tables

Kind: **record** = editable, field-level latest-edit-wins, can be deleted.
**ledger** = append-only history, inserted once, never deleted, amounts never edited.

| Table | Kind | Links (sent as uids) | Running totals (not sent) | Notes |
|---|---|---|---|---|
| users | record | — | — | uid `u:<username>`; `last_login` stays on the device; `permissions` = JSON list of screens |
| categories | record | parent_id → categories | — | names in ar / fr / en |
| products | record | category_id, supplier_id | `quantity` = `quantity_base` + Σ movements | uid `p:<barcode>` when a barcode exists; names in ar / fr / en |
| product_attributes | record | product_id | — | |
| customers | record | — | `total_debt` = base + Σ customer_debts.remaining | `debt_limit` (credit limit), `message_language` (ar / fr / en / null = shop default) |
| suppliers | record | — | `total_debt` = base + Σ supplier_debts.remaining | |
| inventory_movements | **ledger** | product_id, user_id, supplier_id, customer_id, reference_id (by reference_type) | — | `movement_type` in / out / adjustment (signed), `reason`, `user_id` |
| purchases, purchase_items | record | supplier_id, user_id / purchase_id, product_id | — | |
| sales | **ledger** | customer_id, user_id | — | status columns may move forward: `cancelled_at`, `payment_status`, `notes` |
| sale_items | **ledger** | sale_id, product_id | — | `product_id` may be set later (typed line linked to a product) |
| sale_returns, sale_return_items | **ledger** | sale_id, customer_id, user_id / return_id, sale_item_id, product_id | — | |
| repairs | record | customer_id, technician_id, user_id | — | `status` received → checking → repairing → ready → delivered (or cancelled); `payment_terms` on_delivery / advance_balance / full_upfront / installments / credit / custom, `payment_terms_note`, `payment_due_date`, `message_language` |
| repair_parts, repair_status_log | record | repair_id, product_id / repair_id, user_id | — | |
| exchanges | record | customer_id, new_product_id, user_id | — | `price_difference`, `profit_loss`, `payment_method`, `old_product_resale_price` |
| cash_register | **ledger** | user_id, reference_id (by reference_type) | `balance_after` rebuilt in clock order | `cash_delta` = the row's own effect; open/close shift rows set the balance |
| shifts | record | user_id | — | |
| customer_debts | record | customer_id, sale_id | `paid_amount` = base + Σ payments, `remaining_amount` = base − Σ payments; `status` follows | |
| debt_payments | **ledger** | debt_id, user_id | — | |
| supplier_debts | record | supplier_id, purchase_id | same as customer_debts | |
| supplier_debt_payments | **ledger** | debt_id, user_id | — | |
| zakat_records | record | user_id | — | |
| settings | record | — | — | uid `s:<key>`; device-only keys (printer, SMS gateway, backup folder/frequency, server mode) never leave the device |

`reference_type` → table: sale / sale_cancel → sales, sale_return → sale_returns,
exchange / exchange_cancel → exchanges, purchase → purchases, shift → shifts,
repair_* → repairs, expired_loss → products, debt_payment → customer_debts,
supplier_debt_payment → supplier_debts.

### Columns added to every shared table
| Column | Meaning |
|---|---|
| `sync_uid` TEXT UNIQUE | global id (random hex, or natural key) |
| `sync_hlc` INTEGER | creation clock (ms × 1000; last 2 digits = device index). Existing rows: creation second × 10⁶ + id |
| `<total>_base` REAL | for running totals (see table) |
| `cash_delta` REAL | cash_register only |

## Device-only tables
| Table | Purpose |
|---|---|
| `sync_state` (1 row) | device code and index, shop id/name, server URL, role (standalone / primary / device), pull cursor, clock, current user, last push/pull, last error, revoked flag |
| `sync_outbox` | changes waiting to be sent (table, uid, op, changed columns, clock, user) |
| `sync_dirty` | rows whose running total changed and must be recaptured |
| `sync_inbox_pending` | received rows waiting for a parent row |
| `sync_conflicts` | barcode/username clashes, refused deletes — shown to the manager |
| `audit_log` | every change: table, row, op, columns, user, device, time, local/remote — append-only |
| `backup_log`, `import_log` | backups made on this device; imported Excel files (by SHA-1, for the duplicate warning) |

## Server tables (`sync-server/src/store.js`)
| Table | Purpose |
|---|---|
| `shops` | id, name, sequence counter, next device index |
| `devices` | code (A, B…), name, platform, role (primary / device), token hash, app version, last seen / push / pull, revoked_at |
| `pair_codes` | one-time pairing codes (hashed), expiry, used by |
| `rows` | merged current state per (shop, table, uid): fields JSON, per-field clocks JSON, deleted flag, sequence, last device/user |
| `changes` | every received change with device, user, clock and result — append-only (triggers) |
