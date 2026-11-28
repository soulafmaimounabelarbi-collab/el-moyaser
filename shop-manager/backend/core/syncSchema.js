// GENERATED from packages/core/src by scripts/copy-to-desktop.js. Edit the original, not this copy.
'use strict';
// =============================================================================
// Sync schema: bookkeeping tables, extra columns and capture triggers.
//
// Everything here is plain SQL run through a better-sqlite3-style handle
// ({ prepare(sql).run/get/all, exec, transaction }). The mobile app passes a
// small adapter over expo-sqlite with the same shape, so both platforms run the
// exact same statements and triggers.
//
// How a local change is captured (no controller code has to know about sync):
//   AFTER INSERT/UPDATE/DELETE triggers on every shared table
//     1. advance the hybrid logical clock kept in sync_state.hlc
//     2. give new rows a global uid (sync_uid) and a creation clock (sync_hlc)
//     3. append (table, uid, op, changed columns, clock, user) to sync_outbox
//     4. append the same facts to audit_log (kept forever on this device)
//   BEFORE UPDATE/DELETE triggers on ledger tables refuse to overwrite or delete
//   money and stock history: it can only be reversed by a new entry.
// Triggers do nothing while sync_state.applying = 1 (changes received from the
// server are being written).
// =============================================================================

const { TABLES, TABLE_ORDER, SYNC_COLUMNS, baseColumn } = require('./tables');

// Clock unit: milliseconds since 1970 * 1000 (fits in a JS number). The last two digits are the
// device's index (A=00, B=01...), the two before them a counter: clocks from two devices can never be
// equal, so 'latest edit wins' always has one deterministic answer.
const NOW_HLC_SQL = "CAST((julianday('now') - 2440587.5) * 86400000.0 AS INTEGER) * 1000";
const RANDOM_UID_SQL = 'lower(hex(randomblob(16)))';
const APPLYING_OFF = '(SELECT applying FROM sync_state WHERE id = 1) = 0';
const STATE_HLC = '(SELECT hlc FROM sync_state WHERE id = 1)';
const STATE_USER = '(SELECT current_user_id FROM sync_state WHERE id = 1)';
const STATE_DEVICE = '(SELECT device_code FROM sync_state WHERE id = 1)';

// Columns that are synced but are never part of a "what changed" diff
const INTERNAL_SYNCED = { cash_register: ['cash_delta'] };

const BOOKKEEPING_SQL = `
CREATE TABLE IF NOT EXISTS sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  applying INTEGER NOT NULL DEFAULT 0,
  hlc INTEGER NOT NULL DEFAULT 0,
  device_code TEXT NOT NULL DEFAULT 'A',
  device_index INTEGER NOT NULL DEFAULT 0,
  device_id TEXT,
  device_name TEXT,
  shop_id TEXT,
  shop_name TEXT,
  server_url TEXT,
  role TEXT DEFAULT 'standalone',          -- standalone | primary | device
  cursor INTEGER NOT NULL DEFAULT 0,       -- last server sequence applied
  current_user_id INTEGER,
  last_push_at TEXT,
  last_pull_at TEXT,
  last_error TEXT,
  revoked INTEGER NOT NULL DEFAULT 0,
  schema_version INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO sync_state (id) VALUES (1);

CREATE TABLE IF NOT EXISTS sync_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tbl TEXT NOT NULL,
  row_id INTEGER,
  uid TEXT NOT NULL,
  op TEXT NOT NULL CHECK (op IN ('insert','update','delete')),
  cols TEXT NOT NULL,
  hlc INTEGER NOT NULL,
  user_id INTEGER,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sync_outbox_uid ON sync_outbox(tbl, uid);

CREATE TABLE IF NOT EXISTS sync_dirty (
  tbl TEXT NOT NULL,
  row_id INTEGER NOT NULL,
  PRIMARY KEY (tbl, row_id)
);

CREATE TABLE IF NOT EXISTS sync_inbox_pending (
  tbl TEXT NOT NULL,
  uid TEXT NOT NULL,
  payload TEXT NOT NULL,
  first_seen_at TEXT DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tbl, uid)
);

CREATE TABLE IF NOT EXISTS sync_conflicts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tbl TEXT,
  uid TEXT,
  kind TEXT NOT NULL,
  detail TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Who changed what, from which device, and when. Append-only, never synced back.
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  tbl TEXT NOT NULL,
  row_uid TEXT,
  op TEXT NOT NULL,
  cols TEXT,
  user_id INTEGER,
  user_uid TEXT,
  device_code TEXT,
  source TEXT NOT NULL DEFAULT 'local',   -- local | remote
  hlc INTEGER
);
CREATE INDEX IF NOT EXISTS idx_audit_log_at ON audit_log(at);
CREATE INDEX IF NOT EXISTS idx_audit_log_row ON audit_log(tbl, row_uid);

CREATE TRIGGER IF NOT EXISTS zsync_audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY: audit_log'); END;
CREATE TRIGGER IF NOT EXISTS zsync_audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'APPEND_ONLY: audit_log'); END;
`;

const q = (name) => `"${name}"`;

/** 'A' -> 0, 'B' -> 1, 'AA' -> 26 */
function codeIndex(code) {
  let n = 0;
  for (const ch of String(code || 'A').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return Math.max(0, n - 1);
}

function tableExists(db, name) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

function columnsOf(db, table) {
  return db.prepare(`PRAGMA table_info(${q(table)})`).all().map((c) => c.name);
}

function addColumnIfMissing(db, table, column, type) {
  if (!columnsOf(db, table).includes(column)) {
    db.prepare(`ALTER TABLE ${q(table)} ADD COLUMN ${column} ${type}`).run();
  }
}

/**
 * Columns of a table that travel between devices.
 * Excludes the local integer id, sync bookkeeping, running totals and device-local columns;
 * includes the `<total>_base` columns.
 */
function syncedColumns(db, table) {
  const cfg = TABLES[table];
  const derived = Object.keys(cfg.derived || {});
  const local = cfg.local || [];
  return columnsOf(db, table).filter((c) =>
    c !== 'id' && !SYNC_COLUMNS.includes(c) && !derived.includes(c) && !local.includes(c)
  );
}

/** Synced columns that count as an edit when they change (excludes internal ones). */
function diffColumns(db, table) {
  const internal = INTERNAL_SYNCED[table] || [];
  return syncedColumns(db, table).filter((c) => !internal.includes(c));
}

/** Tables (and their link column) whose rows feed a running total of `table`. */
function parentLinks(childTable) {
  const links = [];
  for (const [parent, cfg] of Object.entries(TABLES)) {
    for (const spec of Object.values(cfg.derived || {})) {
      for (const ch of spec.children || []) {
        if (ch.table === childTable && !links.some((l) => l.parent === parent && l.fk === ch.fk)) {
          links.push({ parent, fk: ch.fk });
        }
      }
    }
  }
  return links;
}

function naturalUidSql(table) {
  const nat = TABLES[table].naturalUid;
  if (!nat) return RANDOM_UID_SQL;
  // Use the natural uid unless another row already holds it (e.g. "Admin" and "admin")
  return `COALESCE(
    CASE WHEN (${nat}) IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${q(table)} WHERE sync_uid = (${nat})) THEN (${nat}) END,
    ${RANDOM_UID_SQL})`;
}

function triggerSql(db, table) {
  const cfg = TABLES[table];
  const isLedger = cfg.kind === 'ledger';
  const diffCols = diffColumns(db, table);
  const derivedCols = Object.keys(cfg.derived || {});
  const links = parentLinks(table);
  const localNew = cfg.localWhere ? ` AND NOT (${cfg.localWhere('NEW')})` : '';
  const localOld = cfg.localWhere ? ` AND NOT (${cfg.localWhere('OLD')})` : '';
  const T = q(table);
  const out = [];

  const bumpClock = `UPDATE sync_state SET hlc = (MAX((hlc / 100) * 100 + 100, ${NOW_HLC_SQL}) / 100) * 100 + (device_index % 100) WHERE id = 1;`;
  const audit = (uidExpr, op, colsExpr) =>
    `INSERT INTO audit_log (tbl, row_uid, op, cols, user_id, device_code, source, hlc)
     VALUES ('${table}', ${uidExpr}, '${op}', ${colsExpr}, ${STATE_USER}, ${STATE_DEVICE}, 'local', ${STATE_HLC});`;
  const markParentsDirty = (ref) => links.map((l) =>
    `INSERT OR IGNORE INTO sync_dirty (tbl, row_id) SELECT '${l.parent}', ${ref}.${l.fk} WHERE ${ref}.${l.fk} IS NOT NULL;`
  ).join('\n');

  // ---- INSERT ----
  out.push(`
CREATE TRIGGER zsync_${table}_ai AFTER INSERT ON ${T}
WHEN ${APPLYING_OFF}${localNew}
BEGIN
  ${bumpClock}
  ${cfg.cashChain ? `UPDATE cash_register SET cash_delta = NEW.balance_after - COALESCE(
      (SELECT balance_after FROM cash_register WHERE rowid <> NEW.rowid AND sync_hlc IS NOT NULL
       ORDER BY sync_hlc DESC, sync_uid DESC LIMIT 1), 0)
    WHERE rowid = NEW.rowid;` : ''}
  UPDATE ${T} SET sync_uid = COALESCE(NEW.sync_uid, ${naturalUidSql(table)}), sync_hlc = ${STATE_HLC}
    WHERE rowid = NEW.rowid;
  INSERT INTO sync_outbox (tbl, row_id, uid, op, cols, hlc, user_id)
    VALUES ('${table}', NEW.rowid, (SELECT sync_uid FROM ${T} WHERE rowid = NEW.rowid), 'insert', '*', ${STATE_HLC}, ${STATE_USER});
  ${audit(`(SELECT sync_uid FROM ${T} WHERE rowid = NEW.rowid)`, 'insert', "'*'")}
  ${derivedCols.length ? `INSERT OR IGNORE INTO sync_dirty (tbl, row_id) VALUES ('${table}', NEW.rowid);` : ''}
  ${markParentsDirty('NEW')}
END;`);

  // ---- UPDATE ----
  const changedExpr = diffCols.length
    ? diffCols.map((c) => `CASE WHEN OLD.${q(c)} IS NOT NEW.${q(c)} THEN '${c},' ELSE '' END`).join(' || ')
    : "''";
  const watched = isLedger ? (cfg.mutable || []).filter((c) => diffCols.includes(c)) : diffCols;
  const watchedExpr = watched.length
    ? watched.map((c) => `CASE WHEN OLD.${q(c)} IS NOT NEW.${q(c)} THEN '${c},' ELSE '' END`).join(' || ')
    : "''";
  if (watched.length) {
    out.push(`
CREATE TRIGGER zsync_${table}_au AFTER UPDATE ON ${T}
WHEN ${APPLYING_OFF}${localNew} AND NEW.sync_uid IS NOT NULL AND (${watchedExpr}) <> ''
BEGIN
  ${bumpClock}
  INSERT INTO sync_outbox (tbl, row_id, uid, op, cols, hlc, user_id)
    VALUES ('${table}', NEW.rowid, NEW.sync_uid, 'update', rtrim(${watchedExpr}, ','), ${STATE_HLC}, ${STATE_USER});
  ${audit('NEW.sync_uid', 'update', `rtrim(${watchedExpr}, ',')`)}
END;`);
  }

  // Running totals: a direct change of the total, or of a row that feeds a parent's total,
  // marks the row so its *_base is recaptured before the next sync.
  const derivedChanged = derivedCols.map((c) => `OLD.${q(c)} IS NOT NEW.${q(c)}`).join(' OR ');
  if (derivedCols.length) {
    out.push(`
CREATE TRIGGER zsync_${table}_au_total AFTER UPDATE ON ${T}
WHEN ${APPLYING_OFF} AND (${derivedChanged})
BEGIN
  INSERT OR IGNORE INTO sync_dirty (tbl, row_id) VALUES ('${table}', NEW.rowid);
END;`);
  }
  if (links.length) {
    out.push(`
CREATE TRIGGER zsync_${table}_au_parent AFTER UPDATE ON ${T}
WHEN ${APPLYING_OFF}
BEGIN
  ${markParentsDirty('OLD')}
  ${markParentsDirty('NEW')}
END;`);
  }

  // ---- DELETE ----
  if (isLedger) {
    out.push(`
CREATE TRIGGER zsync_${table}_bd BEFORE DELETE ON ${T}
WHEN ${APPLYING_OFF}
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY: ${table} rows cannot be deleted; record a reversing entry instead');
END;`);
    const immutable = diffCols.filter((c) => !(cfg.mutable || []).includes(c));
    if (immutable.length) {
      out.push(`
CREATE TRIGGER zsync_${table}_bu BEFORE UPDATE ON ${T}
WHEN ${APPLYING_OFF} AND OLD.sync_uid IS NOT NULL AND (${immutable.map((c) => `OLD.${q(c)} IS NOT NEW.${q(c)}`).join(' OR ')})
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY: ${table} rows cannot be changed; record a reversing entry instead');
END;`);
    }
  } else {
    out.push(`
CREATE TRIGGER zsync_${table}_ad AFTER DELETE ON ${T}
WHEN ${APPLYING_OFF}${localOld} AND OLD.sync_uid IS NOT NULL
BEGIN
  ${bumpClock}
  INSERT INTO sync_outbox (tbl, row_id, uid, op, cols, hlc, user_id)
    VALUES ('${table}', OLD.rowid, OLD.sync_uid, 'delete', '', ${STATE_HLC}, ${STATE_USER});
  ${audit('OLD.sync_uid', 'delete', "''")}
  ${markParentsDirty('OLD')}
END;`);
  }
  return out;
}

function dropSyncTriggers(db) {
  const triggers = db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'zsync_%' AND name NOT LIKE 'zsync_audit_log_%'"
  ).all();
  for (const t of triggers) db.prepare(`DROP TRIGGER IF EXISTS ${q(t.name)}`).run();
}

/** Legacy rows: give each a uid and a creation clock (seconds*1e6 + id keeps the old order). */
function backfillRows(db, table) {
  const T = q(table);
  const cols = columnsOf(db, table);
  const hasCreated = cols.includes('created_at');
  db.prepare(`
    UPDATE ${T} SET sync_hlc = ${hasCreated
      ? "COALESCE(CAST(strftime('%s', created_at) AS INTEGER), 0) * 1000000 + (id % 1000000)"
      : 'id'}
    WHERE sync_hlc IS NULL
  `).run();

  const missing = db.prepare(`SELECT rowid AS rid FROM ${T} WHERE sync_uid IS NULL`).all();
  if (!missing.length) return;
  const nat = TABLES[table].naturalUid;
  const natStmt = nat ? db.prepare(`SELECT ${nat.replace(/NEW\./g, '')} AS u FROM ${T} WHERE rowid = ?`) : null;
  const taken = db.prepare(`SELECT 1 FROM ${T} WHERE sync_uid = ?`);
  const setUid = db.prepare(`UPDATE ${T} SET sync_uid = ? WHERE rowid = ?`);
  const randomUid = db.prepare(`SELECT ${RANDOM_UID_SQL} AS u`);
  for (const { rid } of missing) {
    let uid = natStmt ? (natStmt.get(rid) || {}).u : null;
    if (!uid || taken.get(uid)) uid = randomUid.get().u;
    setUid.run(uid, rid);
  }
}

/** base = current total - what the history rows already explain */
function backfillBases(db, table) {
  const cfg = TABLES[table];
  for (const [col, spec] of Object.entries(cfg.derived || {})) {
    const base = baseColumn(col);
    db.prepare(`
      UPDATE ${q(table)} SET ${base} = COALESCE(${col}, 0) - (${spec.sign}) * ${spec.sum(`${q(table)}.id`)}
      WHERE ${base} IS NULL
    `).run();
  }
}

function backfillCashDeltas(db) {
  db.prepare(`
    UPDATE cash_register SET cash_delta = (
      SELECT d.delta FROM (
        SELECT rowid AS rid,
               balance_after - COALESCE(LAG(balance_after) OVER (ORDER BY sync_hlc, sync_uid), 0) AS delta
        FROM cash_register
      ) d WHERE d.rid = cash_register.rowid
    )
    WHERE cash_delta IS NULL
  `).run();
}

/**
 * Prepare a database for sync. Safe to run on every start: it only adds what is missing
 * and recreates the triggers from the current columns.
 * Rows that existed before (the desktop's history) get uids but are NOT queued for upload;
 * call engine.enqueueAll() once when this device creates the shop on the server.
 */
function installSync(db, { deviceCode } = {}) {
  const run = db.transaction(() => {
    db.exec(BOOKKEEPING_SQL);
    addColumnIfMissing(db, 'sync_state', 'device_index', 'INTEGER NOT NULL DEFAULT 0');
    if (deviceCode) db.prepare('UPDATE sync_state SET device_code = ?, device_index = ? WHERE id = 1').run(deviceCode, codeIndex(deviceCode));
    dropSyncTriggers(db);

    for (const table of TABLE_ORDER) {
      if (!tableExists(db, table)) continue;
      const cfg = TABLES[table];
      addColumnIfMissing(db, table, 'sync_uid', 'TEXT');
      addColumnIfMissing(db, table, 'sync_hlc', 'INTEGER');
      for (const col of Object.keys(cfg.derived || {})) addColumnIfMissing(db, table, baseColumn(col), 'REAL');
      if (cfg.cashChain) addColumnIfMissing(db, table, 'cash_delta', 'REAL');
      db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS ${q(`ux_${table}_sync_uid`)} ON ${q(table)}(sync_uid)`).run();
      db.prepare(`CREATE INDEX IF NOT EXISTS ${q(`ix_${table}_sync_hlc`)} ON ${q(table)}(sync_hlc)`).run();
    }

    for (const table of TABLE_ORDER) {
      if (!tableExists(db, table)) continue;
      backfillRows(db, table);
    }
    // Totals need children's uids/bases first: rebuild in dependency order
    for (const table of ['products', 'customer_debts', 'supplier_debts', 'customers', 'suppliers']) {
      if (tableExists(db, table)) backfillBases(db, table);
    }
    if (tableExists(db, 'cash_register')) backfillCashDeltas(db);

    for (const table of TABLE_ORDER) {
      if (!tableExists(db, table)) continue;
      for (const sql of triggerSql(db, table)) db.exec(sql);
    }
    db.prepare('UPDATE sync_state SET schema_version = ? WHERE id = 1').run(SYNC_SCHEMA_VERSION);
  });
  run();
}

const SYNC_SCHEMA_VERSION = 1;

module.exports = {
  installSync,
  syncedColumns,
  diffColumns,
  columnsOf,
  tableExists,
  parentLinks,
  dropSyncTriggers,
  NOW_HLC_SQL,
  codeIndex,
  SYNC_SCHEMA_VERSION
};
