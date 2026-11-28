'use strict';
// =============================================================================
// Server storage (SQLite, one file). Holds, per shop:
//   rows     the merged current state of every shared row (fields + per-field clocks)
//   changes  every change received, with device, user and time (append-only audit)
//   devices  paired devices, their codes, tokens (hashed) and last sync times
// The server applies the same rules as the devices: newest clock wins per field,
// history (ledger) rows are inserted once and never deleted.
// =============================================================================

const crypto = require('crypto');
const { TABLES } = require('../../packages/core/src/tables');
const { deviceCodeFromIndex } = require('../../packages/core/src/numbering');

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS shops (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0,
  next_device_index INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  platform TEXT,
  role TEXT NOT NULL CHECK (role IN ('primary','device')),
  token_hash TEXT NOT NULL UNIQUE,
  app_version TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen_at TEXT,
  last_push_at TEXT,
  last_pull_at TEXT,
  last_pull_seq INTEGER NOT NULL DEFAULT 0,
  revoked_at TEXT,
  UNIQUE (shop_id, code)
);

CREATE TABLE IF NOT EXISTS pair_codes (
  code_hash TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  created_by TEXT NOT NULL REFERENCES devices(id),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  used_by TEXT
);

CREATE TABLE IF NOT EXISTS rows (
  shop_id TEXT NOT NULL,
  tbl TEXT NOT NULL,
  uid TEXT NOT NULL,
  data TEXT NOT NULL,
  clocks TEXT NOT NULL,
  created_hlc INTEGER,
  deleted INTEGER NOT NULL DEFAULT 0,
  del_hlc INTEGER,
  seq INTEGER NOT NULL,
  by_device TEXT,
  by_user TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (shop_id, tbl, uid)
);
CREATE INDEX IF NOT EXISTS idx_rows_seq ON rows(shop_id, seq);

CREATE TABLE IF NOT EXISTS changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  device_code TEXT,
  user_uid TEXT,
  tbl TEXT NOT NULL,
  uid TEXT NOT NULL,
  op TEXT NOT NULL,
  fields TEXT,
  hlc INTEGER,
  result TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_changes_shop ON changes(shop_id, id);
CREATE TRIGGER IF NOT EXISTS changes_no_update BEFORE UPDATE ON changes BEGIN SELECT RAISE(ABORT, 'append-only'); END;
CREATE TRIGGER IF NOT EXISTS changes_no_delete BEFORE DELETE ON changes BEGIN SELECT RAISE(ABORT, 'append-only'); END;
`;

const FIELD_NAME = /^[a-z_][a-z0-9_]{0,63}$/;
// uids are random hex or natural keys (p:<barcode>, u:<username>, s:<setting key>)
const UID = /^[^\u0000-\u001f]{1,200}$/;
const MAX_CHANGES_PER_PUSH = 1000;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const now = () => new Date().toISOString();
const randomToken = () => crypto.randomBytes(32).toString('base64url');
const randomId = () => crypto.randomUUID();
// Pairing codes: 10 characters from an alphabet without look-alikes (~50 bits)
const PAIR_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function randomPairCode() {
  const bytes = crypto.randomBytes(10);
  let s = '';
  for (const b of bytes) s += PAIR_ALPHABET[b % PAIR_ALPHABET.length];
  return s;
}

class ClientError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

class Store {
  /**
   * @param {string} file  database path (':memory:' for tests)
   * @param {Function} [Database] better-sqlite3 constructor (injectable for tests)
   */
  constructor(file, Database = require('better-sqlite3')) {
    this.db = new Database(file);
    this.db.exec(SCHEMA);
  }

  close() { this.db.close(); }

  // ---------------------------------------------------------------------------
  // Shops and devices
  // ---------------------------------------------------------------------------

  createShop({ shopName, deviceName, platform, appVersion }) {
    const shopId = randomId();
    const deviceId = randomId();
    const token = randomToken();
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO shops (id, name, next_device_index) VALUES (?, ?, 1)').run(shopId, shopName);
      this.db.prepare(`INSERT INTO devices (id, shop_id, code, name, platform, role, token_hash, app_version)
                       VALUES (?, ?, 'A', ?, ?, 'primary', ?, ?)`)
        .run(deviceId, shopId, deviceName, platform || null, sha256(token), appVersion || null);
    })();
    return { shop_id: shopId, device_id: deviceId, device_code: 'A', token };
  }

  /** Device for a bearer token; throws 401 for unknown or revoked tokens. */
  authenticate(token, { appVersion } = {}) {
    if (!token) throw new ClientError(401, 'unauthorized', 'Missing device token');
    const device = this.db.prepare('SELECT * FROM devices WHERE token_hash = ?').get(sha256(token));
    if (!device) throw new ClientError(401, 'unauthorized', 'Unknown device');
    if (device.revoked_at) throw new ClientError(401, 'revoked', 'This device was removed by the manager');
    this.db.prepare('UPDATE devices SET last_seen_at = ?, app_version = COALESCE(?, app_version) WHERE id = ?')
      .run(now(), appVersion || null, device.id);
    return device;
  }

  startPairing(device, { ttlMinutes = 10 } = {}) {
    if (device.role !== 'primary') throw new ClientError(403, 'forbidden', 'Only the main desktop can pair new devices');
    const code = randomPairCode();
    const expires = new Date(Date.now() + ttlMinutes * 60000).toISOString();
    this.db.prepare('INSERT INTO pair_codes (code_hash, shop_id, created_by, expires_at) VALUES (?, ?, ?, ?)')
      .run(sha256(code), device.shop_id, device.id, expires);
    return { code, expires_at: expires };
  }

  claimPairing({ shopId, code, deviceName, platform, appVersion }) {
    return this.db.transaction(() => {
      const row = this.db.prepare('SELECT * FROM pair_codes WHERE code_hash = ?').get(sha256(String(code || '').toUpperCase()));
      if (!row || row.shop_id !== shopId) throw new ClientError(400, 'bad_code', 'This pairing code is not valid');
      if (row.used_at) throw new ClientError(400, 'code_used', 'This pairing code was already used');
      if (row.expires_at < now()) throw new ClientError(400, 'code_expired', 'This pairing code has expired; show a new one on the desktop');
      const shop = this.db.prepare('SELECT * FROM shops WHERE id = ?').get(shopId);
      const deviceCode = deviceCodeFromIndex(shop.next_device_index);
      const deviceId = randomId();
      const token = randomToken();
      this.db.prepare('UPDATE shops SET next_device_index = next_device_index + 1 WHERE id = ?').run(shopId);
      this.db.prepare(`INSERT INTO devices (id, shop_id, code, name, platform, role, token_hash, app_version)
                       VALUES (?, ?, ?, ?, ?, 'device', ?, ?)`)
        .run(deviceId, shopId, deviceCode, String(deviceName || 'Phone').slice(0, 60), platform || null, sha256(token), appVersion || null);
      this.db.prepare('UPDATE pair_codes SET used_at = ?, used_by = ? WHERE code_hash = ?').run(now(), deviceId, row.code_hash);
      return { device_id: deviceId, device_code: deviceCode, token, shop_name: shop.name };
    })();
  }

  listDevices(device) {
    const shop = this.db.prepare('SELECT seq FROM shops WHERE id = ?').get(device.shop_id);
    return this.db.prepare(`
      SELECT id, code, name, platform, role, app_version, created_at, last_seen_at, last_push_at, last_pull_at,
             last_pull_seq, revoked_at
      FROM devices WHERE shop_id = ? ORDER BY code`).all(device.shop_id)
      .map((d) => ({ ...d, behind: Math.max(0, shop.seq - d.last_pull_seq), is_me: d.id === device.id }));
  }

  revokeDevice(device, targetId) {
    if (device.role !== 'primary') throw new ClientError(403, 'forbidden', 'Only the main desktop can remove devices');
    const target = this.db.prepare('SELECT * FROM devices WHERE id = ? AND shop_id = ?').get(targetId, device.shop_id);
    if (!target) throw new ClientError(404, 'not_found', 'Device not found');
    if (target.role === 'primary') throw new ClientError(400, 'forbidden', 'The main desktop cannot be removed');
    this.db.prepare('UPDATE devices SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?').run(now(), targetId);
    return { ok: true };
  }

  renameDevice(device, targetId, name) {
    if (device.role !== 'primary' && device.id !== targetId) throw new ClientError(403, 'forbidden', 'Not allowed');
    const clean = String(name || '').trim().slice(0, 60);
    if (!clean) throw new ClientError(400, 'bad_name', 'A device name is required');
    const r = this.db.prepare('UPDATE devices SET name = ? WHERE id = ? AND shop_id = ?').run(clean, targetId, device.shop_id);
    if (!r.changes) throw new ClientError(404, 'not_found', 'Device not found');
    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // Sync
  // ---------------------------------------------------------------------------

  push(device, changes) {
    if (!Array.isArray(changes)) throw new ClientError(400, 'bad_request', 'changes must be an array');
    if (changes.length > MAX_CHANGES_PER_PUSH) throw new ClientError(413, 'too_many', `At most ${MAX_CHANGES_PER_PUSH} changes per push`);
    const results = { applied: 0, ignored: 0, rejected: 0 };
    this.db.transaction(() => {
      for (const ch of changes) {
        const r = this._applyChange(device, ch);
        results[r]++;
      }
      this.db.prepare('UPDATE devices SET last_push_at = ? WHERE id = ?').run(now(), device.id);
    })();
    const seq = this.db.prepare('SELECT seq FROM shops WHERE id = ?').get(device.shop_id).seq;
    return { ok: true, seq, ...results };
  }

  _nextSeq(shopId) {
    this.db.prepare('UPDATE shops SET seq = seq + 1 WHERE id = ?').run(shopId);
    return this.db.prepare('SELECT seq FROM shops WHERE id = ?').get(shopId).seq;
  }

  _validate(ch) {
    if (!ch || typeof ch !== 'object') throw new ClientError(400, 'bad_change', 'Invalid change');
    if (!TABLES[ch.tbl]) throw new ClientError(400, 'bad_table', `Unknown table ${ch.tbl}`);
    if (typeof ch.uid !== 'string' || !UID.test(ch.uid)) throw new ClientError(400, 'bad_uid', 'Invalid uid');
    if (!['insert', 'update', 'delete'].includes(ch.op)) throw new ClientError(400, 'bad_op', 'Invalid op');
    const fields = ch.fields || {};
    const clocks = ch.clocks || {};
    for (const k of Object.keys(fields)) {
      if (!FIELD_NAME.test(k)) throw new ClientError(400, 'bad_field', `Invalid field ${k}`);
      const v = fields[k];
      if (v !== null && typeof v === 'object') throw new ClientError(400, 'bad_value', `Invalid value for ${k}`);
      if (!Number.isFinite(Number(clocks[k] ?? ch.hlc))) throw new ClientError(400, 'bad_clock', `Missing clock for ${k}`);
    }
    return { fields, clocks };
  }

  _applyChange(device, ch) {
    const { fields, clocks } = this._validate(ch);
    const cfg = TABLES[ch.tbl];
    const hlc = Number(ch.hlc) || 0;
    const shopId = device.shop_id;
    const row = this.db.prepare('SELECT * FROM rows WHERE shop_id = ? AND tbl = ? AND uid = ?').get(shopId, ch.tbl, ch.uid);
    let result = 'ignored';

    const log = (res) => {
      this.db.prepare(`INSERT INTO changes (shop_id, device_id, device_code, user_uid, tbl, uid, op, fields, hlc, result)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(shopId, device.id, device.code, ch.user_uid || null, ch.tbl, ch.uid, ch.op,
          ch.op === 'delete' ? null : JSON.stringify(fields), hlc, res);
    };

    if (ch.op === 'delete') {
      if (cfg.kind === 'ledger') { log('rejected_ledger_delete'); return 'rejected'; }
      if (row && row.deleted) { log('ignored'); return 'ignored'; }
      const seq = this._nextSeq(shopId);
      if (row) {
        this.db.prepare(`UPDATE rows SET deleted = 1, del_hlc = ?, seq = ?, by_device = ?, by_user = ?, updated_at = ?
                         WHERE shop_id = ? AND tbl = ? AND uid = ?`)
          .run(hlc, seq, device.code, ch.user_uid || null, now(), shopId, ch.tbl, ch.uid);
      } else {
        this.db.prepare(`INSERT INTO rows (shop_id, tbl, uid, data, clocks, deleted, del_hlc, seq, by_device, by_user)
                         VALUES (?, ?, ?, '{}', '{}', 1, ?, ?, ?, ?)`)
          .run(shopId, ch.tbl, ch.uid, hlc, seq, device.code, ch.user_uid || null);
      }
      log('applied');
      return 'applied';
    }

    const fieldClocks = {};
    for (const k of Object.keys(fields)) fieldClocks[k] = Number(clocks[k] ?? hlc);

    if (!row) {
      const seq = this._nextSeq(shopId);
      this.db.prepare(`INSERT INTO rows (shop_id, tbl, uid, data, clocks, created_hlc, seq, by_device, by_user)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(shopId, ch.tbl, ch.uid, JSON.stringify(fields), JSON.stringify(fieldClocks),
          Number(ch.created_hlc) || hlc, seq, device.code, ch.user_uid || null);
      log('applied');
      return 'applied';
    }

    if (row.deleted) {
      // Re-created after a delete (same barcode / key): newer insert brings it back
      if (ch.op === 'insert' && cfg.kind !== 'ledger' && hlc > (row.del_hlc || 0)) {
        const seq = this._nextSeq(shopId);
        this.db.prepare(`UPDATE rows SET data = ?, clocks = ?, created_hlc = ?, deleted = 0, del_hlc = NULL, seq = ?,
                         by_device = ?, by_user = ?, updated_at = ? WHERE shop_id = ? AND tbl = ? AND uid = ?`)
          .run(JSON.stringify(fields), JSON.stringify(fieldClocks), Number(ch.created_hlc) || hlc, seq,
            device.code, ch.user_uid || null, now(), shopId, ch.tbl, ch.uid);
        log('applied_resurrect');
        return 'applied';
      }
      log('ignored_deleted');
      return 'ignored';
    }

    // Existing row: newest clock wins per field. History rows accept only their status columns.
    const data = JSON.parse(row.data);
    const stored = JSON.parse(row.clocks);
    const allowed = cfg.kind === 'ledger' ? (cfg.mutable || []) : Object.keys(fields);
    let changed = false;
    for (const k of allowed) {
      if (!(k in fields)) continue;
      if (fieldClocks[k] > (stored[k] || 0)) {
        if (ch.tbl === 'sales' && k === 'cancelled_at' && data.cancelled_at && !fields[k]) continue; // never un-cancel
        if (data[k] !== fields[k]) changed = true;
        data[k] = fields[k];
        stored[k] = fieldClocks[k];
      }
    }
    if (cfg.kind === 'ledger' && ch.op === 'update') {
      const illegal = Object.keys(fields).filter((k) => !(cfg.mutable || []).includes(k));
      if (illegal.length) { log(`rejected_ledger_edit:${illegal.join(',')}`); result = 'rejected'; }
    }
    if (changed) {
      const seq = this._nextSeq(shopId);
      this.db.prepare(`UPDATE rows SET data = ?, clocks = ?, seq = ?, by_device = ?, by_user = ?, updated_at = ?
                       WHERE shop_id = ? AND tbl = ? AND uid = ?`)
        .run(JSON.stringify(data), JSON.stringify(stored), seq, device.code, ch.user_uid || null, now(), shopId, ch.tbl, ch.uid);
      if (result !== 'rejected') { log('applied'); result = 'applied'; }
    } else if (result !== 'rejected') {
      log('ignored');
    }
    return result;
  }

  pull(device, since, limit) {
    const lim = Math.min(Math.max(parseInt(limit, 10) || 500, 1), 2000);
    const from = Math.max(parseInt(since, 10) || 0, 0);
    const rows = this.db.prepare(`SELECT * FROM rows WHERE shop_id = ? AND seq > ? ORDER BY seq LIMIT ?`)
      .all(device.shop_id, from, lim);
    const next = rows.length ? rows[rows.length - 1].seq : from;
    this.db.prepare('UPDATE devices SET last_pull_at = ?, last_pull_seq = MAX(last_pull_seq, ?) WHERE id = ?')
      .run(now(), next, device.id);
    return {
      rows: rows.map((r) => ({
        tbl: r.tbl,
        uid: r.uid,
        fields: JSON.parse(r.data),
        clocks: JSON.parse(r.clocks),
        deleted: !!r.deleted,
        created_hlc: r.created_hlc,
        seq: r.seq,
        by_device: r.by_device,
        by_user: r.by_user
      })),
      next,
      more: rows.length === lim
    };
  }

  /** Audit trail for the manager: who changed what, from which device. */
  audit(device, { before, limit = 200 } = {}) {
    const lim = Math.min(Math.max(parseInt(limit, 10) || 200, 1), 1000);
    const args = [device.shop_id];
    let where = 'shop_id = ?';
    if (before) { where += ' AND id < ?'; args.push(parseInt(before, 10)); }
    return this.db.prepare(`SELECT id, device_code, user_uid, tbl, uid, op, hlc, result, received_at
                            FROM changes WHERE ${where} ORDER BY id DESC LIMIT ?`).all(...args, lim);
  }
}

module.exports = { Store, ClientError, randomPairCode };
