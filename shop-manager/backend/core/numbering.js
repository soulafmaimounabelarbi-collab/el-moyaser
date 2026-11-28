// GENERATED from packages/core/src by scripts/copy-to-desktop.js. Edit the original, not this copy.
'use strict';
// =============================================================================
// Document numbers that never repeat across devices.
//
//   INV-20251127-A0001     <prefix>-<local date>-<device code><counter>
//
// The device code is unique per shop (the server hands out A, B, C ... and never
// reuses a code, even after a device is revoked). The counter is the highest
// number this device already used that day + 1, read from the table itself, so
// it survives restarts and backup restores without a separate counter.
// =============================================================================

const PREFIXES = {
  sale: { prefix: 'INV', table: 'sales', column: 'invoice_number' },
  sale_return: { prefix: 'RET', table: 'sale_returns', column: 'return_number' },
  repair: { prefix: 'REP', table: 'repairs', column: 'ticket_number' },
  exchange: { prefix: 'EXC', table: 'exchanges', column: 'exchange_number' },
  purchase: { prefix: 'PUR', table: 'purchases', column: 'invoice_number' }
};

function localDay(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function deviceCodeOf(db) {
  try {
    const r = db.prepare('SELECT device_code FROM sync_state WHERE id = 1').get();
    if (r && r.device_code) return String(r.device_code).toUpperCase();
  } catch (_) { /* sync not installed yet: standalone desktop */ }
  return 'A';
}

/**
 * Next number for a document kind ('sale' | 'sale_return' | 'repair' | 'exchange' | 'purchase').
 * @param db better-sqlite3 style handle
 */
function nextDocNumber(db, kind, { date = new Date(), deviceCode } = {}) {
  const spec = PREFIXES[kind];
  if (!spec) throw new Error(`Unknown document kind: ${kind}`);
  const code = (deviceCode || deviceCodeOf(db)).toUpperCase();
  const stem = `${spec.prefix}-${localDay(date)}-${code}`;
  const rows = db.prepare(`SELECT ${spec.column} AS n FROM ${spec.table} WHERE ${spec.column} LIKE ?`).all(`${stem}%`);
  let max = 0;
  for (const { n } of rows) {
    const rest = String(n).slice(stem.length);
    if (/^\d+$/.test(rest)) max = Math.max(max, parseInt(rest, 10));
  }
  return `${stem}${String(max + 1).padStart(4, '0')}`;
}

/** Device codes: A..Z, then AA..ZZ */
function deviceCodeFromIndex(index) {
  let n = index;
  let s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

module.exports = { nextDocNumber, deviceCodeFromIndex, localDay, PREFIXES };
