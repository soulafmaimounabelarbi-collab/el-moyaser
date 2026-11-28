// GENERATED from packages/core/src by scripts/copy-to-desktop.js. Edit the original, not this copy.
'use strict';
// =============================================================================
// Sync engine: turns the local outbox into a push payload, and merges rows
// received from the server. Synchronous on purpose: it runs inside one SQLite
// transaction, so no local write can slip in between "capture" and "merge".
//
// Merge rules
//   record rows  each field keeps the value with the newest clock. A field this
//                device changed and has not pushed yet is kept if its clock is
//                newer than the server's.
//   ledger rows  inserted once (by uid); later copies are ignored except the
//                `mutable` status columns. Never deleted.
//   totals       stock, debts and customer/supplier balances are rebuilt from
//                `<total>_base` + history rows, so two devices that sold the same
//                product offline both count.
//   cash         balance_after is rebuilt in clock order from each row's own
//                effect (cash_delta); shift open/close rows set the balance.
// =============================================================================

const { TABLES, TABLE_ORDER, RECOMPUTE_ORDER, baseColumn, referenceTable } = require('./tables');
const { syncedColumns, columnsOf, tableExists, codeIndex } = require('./syncSchema');

const EPS = 1e-9;
const q = (name) => `"${name}"`;

function getState(db) {
  return db.prepare('SELECT * FROM sync_state WHERE id = 1').get();
}

function setState(db, input) {
  const fields = { ...input };
  // The device code fixes the last digits of every clock this device produces
  if (fields.device_code) fields.device_index = codeIndex(fields.device_code);
  const keys = Object.keys(fields);
  if (!keys.length) return;
  db.prepare(`UPDATE sync_state SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = 1`).run(fields);
}

// ---------------------------------------------------------------------------
// Running totals
// ---------------------------------------------------------------------------

/**
 * Record, in `<total>_base`, any change to a running total that history rows do not explain
 * (e.g. a manual stock correction, a return that lowers a debt). Runs before every push and
 * before every merge. Writes go through the triggers, so a changed base is queued for upload.
 */
function captureTotals(db) {
  const dirty = db.prepare('SELECT tbl, row_id FROM sync_dirty').all();
  if (!dirty.length) return 0;
  let changed = 0;
  for (const { tbl, row_id } of dirty) {
    const cfg = TABLES[tbl];
    if (!cfg || !cfg.derived || !tableExists(db, tbl)) continue;
    for (const [col, spec] of Object.entries(cfg.derived)) {
      const base = baseColumn(col);
      const row = db.prepare(
        `SELECT ${col} AS v, ${base} AS b, ${spec.sum('?')} AS s FROM ${q(tbl)} WHERE rowid = ?`
      ).get(row_id, row_id);
      if (!row) continue;
      const next = (Number(row.v) || 0) - spec.sign * (Number(row.s) || 0);
      if (row.b === null || Math.abs(next - Number(row.b)) > EPS) {
        db.prepare(`UPDATE ${q(tbl)} SET ${base} = ? WHERE rowid = ?`).run(round(next), row_id);
        changed++;
      }
    }
  }
  db.prepare('DELETE FROM sync_dirty').run();
  return changed;
}

function round(n) {
  return Math.round(n * 1e6) / 1e6;
}

/** Rebuild totals for the given rows (and the parents they feed), parents after children. */
function recomputeTotals(db, affected) {
  for (const tbl of RECOMPUTE_ORDER) {
    const ids = affected[tbl];
    if (!ids || !ids.size || !tableExists(db, tbl)) continue;
    const cfg = TABLES[tbl];
    const list = [...ids].filter((v) => v !== null && v !== undefined);
    for (const id of list) {
      for (const [col, spec] of Object.entries(cfg.derived)) {
        db.prepare(
          `UPDATE ${q(tbl)} SET ${col} = ROUND(COALESCE(${baseColumn(col)}, 0) + (${spec.sign}) * ${spec.sum('?')}, 6) WHERE id = ?`
        ).run(id, id);
      }
      if (cfg.afterRecompute) db.prepare(cfg.afterRecompute).run(id);
    }
    // Totals of this table feed its parents' totals (debt remaining -> customer balance)
    for (const [parent, pcfg] of Object.entries(TABLES)) {
      for (const spec of Object.values(pcfg.derived || {})) {
        for (const ch of spec.children || []) {
          if (ch.table !== tbl) continue;
          for (const id of list) {
            const r = db.prepare(`SELECT ${ch.fk} AS p FROM ${q(tbl)} WHERE id = ?`).get(id);
            if (r && r.p !== null) addTo(affected, parent, r.p);
          }
        }
      }
    }
  }
}

function addTo(map, key, value) {
  if (value === null || value === undefined) return;
  if (!map[key]) map[key] = new Set();
  map[key].add(value);
}

/** Cash balance in clock order: shift open/close rows set it, every other row adds its own effect. */
function rebuildCashChain(db, fromHlc, fromUid = '') {
  if (!tableExists(db, 'cash_register')) return;
  const prev = db.prepare(`
    SELECT balance_after FROM cash_register
    WHERE (sync_hlc, sync_uid) < (?, ?)
    ORDER BY sync_hlc DESC, sync_uid DESC LIMIT 1
  `).get(fromHlc, fromUid);
  let balance = prev ? Number(prev.balance_after) || 0 : 0;
  const rows = db.prepare(`
    SELECT rowid AS rid, transaction_type, amount, balance_after, cash_delta FROM cash_register
    WHERE (sync_hlc, sync_uid) >= (?, ?)
    ORDER BY sync_hlc, sync_uid
  `).all(fromHlc, fromUid);
  const set = db.prepare('UPDATE cash_register SET balance_after = ? WHERE rowid = ?');
  for (const r of rows) {
    if (r.transaction_type === 'open_shift' || r.transaction_type === 'close_shift') {
      balance = Number(r.balance_after) || 0;
    } else {
      const delta = r.cash_delta === null ? Number(r.amount) || 0 : Number(r.cash_delta);
      balance = Math.round((balance + delta) * 100) / 100;
      if (Math.abs(balance - Number(r.balance_after)) > 0.0001) set.run(balance, r.rid);
    }
  }
}

/** The cash balance every controller should read: last row in clock order. */
const LAST_CASH_BALANCE_SQL =
  'SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1';

// ---------------------------------------------------------------------------
// Push
// ---------------------------------------------------------------------------

function uidOf(db, table, id) {
  if (id === null || id === undefined || !tableExists(db, table)) return null;
  const r = db.prepare(`SELECT sync_uid FROM ${q(table)} WHERE id = ?`).get(id);
  return r ? r.sync_uid : null;
}

function idOf(db, table, uid) {
  if (uid === null || uid === undefined || !tableExists(db, table)) return null;
  const r = db.prepare(`SELECT id FROM ${q(table)} WHERE sync_uid = ?`).get(uid);
  return r ? r.id : undefined; // undefined = not received yet
}

/** Local integer links -> global uids */
function encodeRow(db, table, row, cols) {
  const cfg = TABLES[table];
  const fields = {};
  for (const c of cols) {
    if (!(c in row)) continue;
    let v = row[c];
    if (cfg.fks && cfg.fks[c]) v = uidOf(db, cfg.fks[c], v);
    else if (cfg.poly && c === cfg.poly.idColumn) {
      const target = referenceTable(row[cfg.poly.typeColumn]);
      v = target ? uidOf(db, target, v) : null;
    }
    fields[c] = v;
  }
  return fields;
}

/**
 * Build the next batch to upload from the outbox.
 * @returns {{ changes: object[], maxOutboxId: number }}
 */
function collectChanges(db, { limit = 300 } = {}) {
  captureTotals(db);
  const entries = db.prepare('SELECT * FROM sync_outbox ORDER BY id LIMIT ?').all(limit);
  if (!entries.length) return { changes: [], maxOutboxId: 0 };

  // Group by row, keeping the order in which rows first changed (parents before children)
  const groups = new Map();
  for (const e of entries) {
    const key = `${e.tbl}\u0000${e.uid}`;
    let g = groups.get(key);
    if (!g) {
      g = { tbl: e.tbl, uid: e.uid, ops: [], clocks: {}, hlc: 0, user_id: e.user_id };
      groups.set(key, g);
    }
    g.ops.push(e.op);
    g.hlc = Math.max(g.hlc, e.hlc);
    g.user_id = e.user_id ?? g.user_id;
    if (e.op === 'insert' || e.cols === '*') g.clocks['*'] = Math.max(g.clocks['*'] || 0, e.hlc);
    else for (const c of e.cols.split(',').filter(Boolean)) g.clocks[c] = Math.max(g.clocks[c] || 0, e.hlc);
  }

  const changes = [];
  for (const g of groups.values()) {
    if (!TABLES[g.tbl] || !tableExists(db, g.tbl)) continue;
    const lastOp = g.ops[g.ops.length - 1];
    const userUid = uidOf(db, 'users', g.user_id);
    if (lastOp === 'delete') {
      changes.push({ tbl: g.tbl, uid: g.uid, op: 'delete', fields: {}, clocks: {}, hlc: g.hlc, user_uid: userUid });
      continue;
    }
    const row = db.prepare(`SELECT * FROM ${q(g.tbl)} WHERE sync_uid = ?`).get(g.uid);
    if (!row) continue; // deleted after this batch was read; its delete entry follows
    const all = syncedColumns(db, g.tbl);
    const isInsert = g.ops.includes('insert');
    const cols = isInsert || g.clocks['*'] ? all : all.filter((c) => g.clocks[c]);
    const fields = encodeRow(db, g.tbl, row, cols);
    const clocks = {};
    for (const c of cols) clocks[c] = Math.max(g.clocks[c] || 0, g.clocks['*'] || 0) || g.hlc;
    changes.push({
      tbl: g.tbl,
      uid: g.uid,
      op: isInsert ? 'insert' : 'update',
      fields,
      clocks,
      hlc: g.hlc,
      created_hlc: row.sync_hlc,
      user_uid: userUid
    });
  }
  return { changes, maxOutboxId: entries[entries.length - 1].id };
}

function ackChanges(db, maxOutboxId) {
  db.prepare('DELETE FROM sync_outbox WHERE id <= ?').run(maxOutboxId);
  setState(db, { last_push_at: new Date().toISOString() });
}

function pendingCount(db) {
  return db.prepare('SELECT COUNT(*) AS c FROM sync_outbox').get().c;
}

/** Queue every shared row for upload (the desktop does this once when it creates the shop). */
function enqueueAll(db) {
  const tx = db.transaction(() => {
    for (const table of TABLE_ORDER) {
      if (!tableExists(db, table)) continue;
      const cfg = TABLES[table];
      const localFilter = cfg.localWhere ? ` AND NOT (${cfg.localWhere('t')})` : '';
      db.prepare(`
        INSERT INTO sync_outbox (tbl, row_id, uid, op, cols, hlc, user_id)
        SELECT '${table}', t.rowid, t.sync_uid, 'insert', '*', COALESCE(t.sync_hlc, 0), NULL
        FROM ${q(table)} t WHERE t.sync_uid IS NOT NULL${localFilter}
        ORDER BY t.id
      `).run();
    }
  });
  tx();
}

// ---------------------------------------------------------------------------
// Merge
// ---------------------------------------------------------------------------

/** Columns this device changed and has not uploaded yet, with their clocks. */
function pendingClocks(db, table, uid) {
  const rows = db.prepare('SELECT op, cols, hlc FROM sync_outbox WHERE tbl = ? AND uid = ?').all(table, uid);
  const clocks = {};
  for (const r of rows) {
    if (r.op === 'insert' || r.cols === '*') clocks['*'] = Math.max(clocks['*'] || 0, r.hlc);
    else for (const c of r.cols.split(',').filter(Boolean)) clocks[c] = Math.max(clocks[c] || 0, r.hlc);
  }
  return clocks;
}

class MissingParent extends Error {}

/** Global uids -> local integer links. Throws MissingParent if a linked row hasn't arrived. */
function decodeFields(db, table, fields) {
  const cfg = TABLES[table];
  const out = {};
  for (const [c, v] of Object.entries(fields)) {
    if (cfg.fks && cfg.fks[c]) {
      if (v === null || v === undefined) { out[c] = null; continue; }
      const id = idOf(db, cfg.fks[c], v);
      if (id === undefined) throw new MissingParent(`${table}.${c} -> ${cfg.fks[c]} ${v}`);
      out[c] = id;
    } else if (cfg.poly && c === cfg.poly.idColumn) {
      const target = referenceTable(fields[cfg.poly.typeColumn]);
      if (!target || v === null || v === undefined) { out[c] = null; continue; }
      const id = idOf(db, target, v);
      // A history row may point at something that was later deleted: keep the history
      out[c] = id === undefined ? null : id;
    } else {
      out[c] = v;
    }
  }
  return out;
}

function logConflict(db, tbl, uid, kind, detail) {
  db.prepare('INSERT INTO sync_conflicts (tbl, uid, kind, detail) VALUES (?, ?, ?, ?)')
    .run(tbl, uid, kind, typeof detail === 'string' ? detail : JSON.stringify(detail));
}

function uniqueColumns(db, table) {
  const cols = [];
  for (const idx of db.prepare(`PRAGMA index_list(${q(table)})`).all()) {
    if (!idx.unique || idx.origin === 'pk') continue;
    const info = db.prepare(`PRAGMA index_info(${q(idx.name)})`).all();
    if (info.length === 1 && info[0].name !== 'sync_uid') cols.push(info[0].name);
  }
  return cols;
}

function insertRow(db, table, uid, fields, createdHlc) {
  const existing = columnsOf(db, table);
  const cols = Object.keys(fields).filter((c) => existing.includes(c));
  const all = [...cols, 'sync_uid', 'sync_hlc'];
  const values = [...cols.map((c) => fields[c]), uid, createdHlc || 0];
  const sql = `INSERT INTO ${q(table)} (${all.map(q).join(', ')}) VALUES (${all.map(() => '?').join(', ')})`;
  try {
    return db.prepare(sql).run(...values).lastInsertRowid;
  } catch (err) {
    if (!/UNIQUE/i.test(String(err.message))) throw err;
    // Same barcode/username created on two devices under different uids: keep both rows,
    // mark the received copy so the manager can merge or rename it.
    const uniq = uniqueColumns(db, table).filter((c) => cols.includes(c) && fields[c] !== null);
    for (const c of uniq) {
      const clash = db.prepare(`SELECT sync_uid FROM ${q(table)} WHERE ${q(c)} = ?`).get(fields[c]);
      if (clash && clash.sync_uid !== uid) {
        const renamed = `${fields[c]}#${uid.slice(0, 4)}`;
        logConflict(db, table, uid, 'unique_renamed', { column: c, value: fields[c], renamed, kept_uid: clash.sync_uid });
        values[cols.indexOf(c)] = renamed;
      }
    }
    return db.prepare(sql).run(...values).lastInsertRowid;
  }
}

/**
 * Merge rows pulled from the server.
 * @param rows [{ tbl, uid, fields, clocks, deleted, seq, created_hlc, by_device, by_user }]
 * @returns {{ applied:number, deferred:number }}
 */
function applyRemote(db, rows) {
  let applied = 0;
  let deferredCount = 0;
  const tx = db.transaction(() => {
    captureTotals(db);
    setState(db, { applying: 1 });
    try {
      const affected = {};
      let cashFrom = null;
      let maxClock = 0;

      // Rows that waited for a parent last time go first
      const waiting = db.prepare('SELECT payload FROM sync_inbox_pending').all().map((r) => JSON.parse(r.payload));
      db.prepare('DELETE FROM sync_inbox_pending').run();
      let queue = [...waiting, ...rows];

      for (let pass = 0; pass < 6 && queue.length; pass++) {
        const next = [];
        for (const row of queue) {
          try {
            const res = applyOne(db, row, affected);
            if (res) {
              applied++;
              if (res.cash && (cashFrom === null || res.cash.hlc < cashFrom.hlc ||
                  (res.cash.hlc === cashFrom.hlc && res.cash.uid < cashFrom.uid))) cashFrom = res.cash;
            }
            for (const c of Object.values(row.clocks || {})) maxClock = Math.max(maxClock, Number(c) || 0);
          } catch (err) {
            if (err instanceof MissingParent) next.push(row);
            else throw err;
          }
        }
        if (next.length === queue.length) { queue = next; break; }
        queue = next;
      }
      for (const row of queue) {
        db.prepare('INSERT OR REPLACE INTO sync_inbox_pending (tbl, uid, payload) VALUES (?, ?, ?)')
          .run(row.tbl, row.uid, JSON.stringify(row));
        deferredCount++;
      }

      recomputeTotals(db, affected);
      if (cashFrom) rebuildCashChain(db, cashFrom.hlc, cashFrom.uid);
      if (maxClock) db.prepare('UPDATE sync_state SET hlc = MAX(hlc, ?) WHERE id = 1').run(maxClock);
    } finally {
      setState(db, { applying: 0 });
    }
  });
  tx();
  return { applied, deferred: deferredCount };
}

function markAffected(db, table, localId, affected, decoded, previous) {
  const cfg = TABLES[table];
  if (cfg.derived) addTo(affected, table, localId);
  for (const [parent, pcfg] of Object.entries(TABLES)) {
    for (const spec of Object.values(pcfg.derived || {})) {
      for (const ch of spec.children || []) {
        if (ch.table !== table) continue;
        if (decoded && decoded[ch.fk] !== undefined) addTo(affected, parent, decoded[ch.fk]);
        if (previous && previous[ch.fk] !== undefined) addTo(affected, parent, previous[ch.fk]);
      }
    }
  }
}

function auditRemote(db, row, op, cols) {
  db.prepare(`INSERT INTO audit_log (tbl, row_uid, op, cols, user_uid, device_code, source, hlc)
              VALUES (?, ?, ?, ?, ?, ?, 'remote', ?)`)
    .run(row.tbl, row.uid, op, cols, row.by_user || null, row.by_device || null,
      Math.max(0, ...Object.values(row.clocks || {}).map(Number)) || null);
}

function applyOne(db, row, affected) {
  const cfg = TABLES[row.tbl];
  if (!cfg || !tableExists(db, row.tbl)) return null;
  const T = q(row.tbl);
  const local = db.prepare(`SELECT * FROM ${T} WHERE sync_uid = ?`).get(row.uid);

  if (row.deleted) {
    if (!local) return null;
    if (cfg.kind === 'ledger') {
      logConflict(db, row.tbl, row.uid, 'ledger_delete_ignored', 'server reported a deleted history row');
      return null;
    }
    try {
      db.prepare(`DELETE FROM ${T} WHERE id = ?`).run(local.id);
      db.prepare('DELETE FROM sync_outbox WHERE tbl = ? AND uid = ?').run(row.tbl, row.uid);
      markAffected(db, row.tbl, local.id, affected, null, local);
      auditRemote(db, row, 'delete', '');
      return {};
    } catch (err) {
      // Still referenced here (e.g. a sale points at this customer): keep it and report
      logConflict(db, row.tbl, row.uid, 'delete_blocked', String(err.message));
      return null;
    }
  }

  // Drop running totals the sender should not have sent, and device-local columns
  const derived = Object.keys(cfg.derived || {});
  const localCols = cfg.local || [];
  const incoming = {};
  for (const [c, v] of Object.entries(row.fields || {})) {
    if (c === 'id' || c === 'sync_uid' || c === 'sync_hlc' || derived.includes(c) || localCols.includes(c)) continue;
    incoming[c] = v;
  }

  if (!local) {
    const decoded = decodeFields(db, row.tbl, incoming);
    const id = insertRow(db, row.tbl, row.uid, decoded, row.created_hlc);
    markAffected(db, row.tbl, id, affected, decoded, null);
    auditRemote(db, row, 'insert', '*');
    const res = {};
    if (cfg.cashChain) res.cash = { hlc: row.created_hlc || 0, uid: row.uid };
    return res;
  }

  // Existing row: newest clock wins per field; history rows only accept their status columns
  const pending = pendingClocks(db, row.tbl, row.uid);
  const allowed = cfg.kind === 'ledger' ? (cfg.mutable || []) : Object.keys(incoming);
  const take = {};
  for (const c of allowed) {
    if (!(c in incoming)) continue;
    const mine = Math.max(pending[c] || 0, pending['*'] || 0);
    const theirs = Number((row.clocks || {})[c]) || 0;
    if (mine && mine > theirs) continue;
    take[c] = incoming[c];
  }
  if (cfg.kind === 'ledger' && 'cancelled_at' in take && local.cancelled_at && !take.cancelled_at) {
    delete take.cancelled_at; // a cancellation never goes back
  }
  const decoded = decodeFields(db, row.tbl, take);
  const cols = Object.keys(decoded).filter((c) => decoded[c] !== local[c]);
  if (!cols.length) return null;
  db.prepare(`UPDATE ${T} SET ${cols.map((c) => `${q(c)} = ?`).join(', ')} WHERE id = ?`)
    .run(...cols.map((c) => decoded[c]), local.id);
  markAffected(db, row.tbl, local.id, affected, decoded, local);
  auditRemote(db, row, 'update', cols.join(','));
  return {};
}

// ---------------------------------------------------------------------------
// Device lifecycle
// ---------------------------------------------------------------------------

/** Empty every shared table before a device joins a shop (it then receives everything). */
function wipeSharedData(db) {
  const fk = db.prepare('PRAGMA foreign_keys').get();
  db.prepare('PRAGMA foreign_keys = OFF').run();
  try {
    const tx = db.transaction(() => {
      setState(db, { applying: 1 });
      for (const table of [...TABLE_ORDER].reverse()) {
        if (!tableExists(db, table)) continue;
        const cfg = TABLES[table];
        // Device-local rows (e.g. this device's printer setting) survive
        const keepLocal = cfg.localWhere ? ` WHERE NOT (${cfg.localWhere(q(table))})` : '';
        db.prepare(`DELETE FROM ${q(table)}${keepLocal}`).run();
      }
      db.prepare('DELETE FROM sync_outbox').run();
      db.prepare('DELETE FROM sync_dirty').run();
      db.prepare('DELETE FROM sync_inbox_pending').run();
      setState(db, { applying: 0, cursor: 0 });
    });
    tx();
  } finally {
    if (fk && fk.foreign_keys) db.prepare('PRAGMA foreign_keys = ON').run();
  }
}

function setCurrentUser(db, userId) {
  setState(db, { current_user_id: userId || null });
}

module.exports = {
  getState,
  setState,
  captureTotals,
  recomputeTotals,
  rebuildCashChain,
  collectChanges,
  ackChanges,
  pendingCount,
  enqueueAll,
  applyRemote,
  wipeSharedData,
  setCurrentUser,
  LAST_CASH_BALANCE_SQL
};
