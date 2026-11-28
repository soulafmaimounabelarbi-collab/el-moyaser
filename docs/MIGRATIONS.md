# Migration plan for future updates

Every device keeps its own SQLite file that must survive app updates (desktop: `%APPDATA%\el-moyaser\el_moyaser.db`;
phones: the app's private data folder, which store updates never touch). Devices update at
different times, so for a while an old phone and a new desktop sync together. These rules keep
that safe.

## How the schema is brought up to date today
On every start, both apps run, in order:
1. `schema.sql` — `CREATE TABLE IF NOT EXISTS …` (new tables appear automatically).
2. `migrate.js` — idempotent in-place changes (`addMissing(table, columns)`, guarded rebuilds).
3. `installSync()` — adds sync columns/indexes if missing, backfills uids and totals for rows that
   have none, and **recreates all sync triggers from the current columns**, so a column added in
   step 2 is synced automatically.

## Rules for a schema change

1. **Additive only.** Add columns with a default (`ALTER TABLE … ADD COLUMN x TYPE DEFAULT …`);
   never rename or drop a column in the same release that stops using it. An old device that
   doesn't know a column ignores it on arrival (`insertRow` only writes existing columns) and the
   server keeps it, so nothing is lost while devices are on mixed versions.
2. **Put it in `migrate.js`**, never at run time inside a controller (the old `createExchange`
   `ALTER TABLE` was moved for this reason): triggers are generated at start-up.
3. **New table** → add it to `schema.sql`, then decide its sync kind in `packages/core/src/tables.js`
   (`record` or `ledger`, `fks`, `derived`, `local`), add it to `TABLE_ORDER` (parents first).
   A table not listed in `tables.js` stays on the device.
4. **New running total** → declare it under `derived` with its `sum()` and `children`; give it
   `<column>_base` (installSync adds and backfills it).
5. **Removing a column** takes two releases: release N stops reading/writing it; release N+1 (once
   every device runs N, visible in *Devices & sync* → app version) drops it with a table rebuild in
   `migrate.js`.
6. **Changing a sync rule** (record ↔ ledger, natural uid) → bump `SYNC_SCHEMA_VERSION` in
   `syncSchema.js` and handle the old value explicitly in `installSync`.
7. **Server**: the server stores fields as JSON and validates only names, so new columns need no
   server change. A new table needs the updated `packages/core/src/tables.js` on the server
   (redeploy the container) **before** the apps that send it.

## Release order
1. Deploy the server (it accepts both old and new devices).
2. Release the desktop (`npm run sync-core`, then `npm run build` in `shop-manager`).
3. Release the mobile app (EAS build → stores). Store review delays are why rule 1 matters.

## Before every release
* `npm test` at the repository root (core, server, end-to-end with the desktop controllers
  and the phone database path, generated files and translations up to date).
* Run the new version once against a **copy** of a real shop database
  (see TEST_PLAN.md, "Upgrade test").
* The desktop makes a backup before the first start of a new version (Backup screen) — keep it
  until the shop has worked a day on the new version.

## Rolling back
Schema changes are additive, so the previous app version can open a newer database. Sync
triggers are harmless to an older desktop except one thing: they refuse deletions of history
rows. To run a pre-sync desktop (≤ 1.0.4) on a migrated database, drop the triggers once:
`SELECT 'DROP TRIGGER ' || name || ';' FROM sqlite_master WHERE type='trigger' AND name LIKE 'zsync_%';`
