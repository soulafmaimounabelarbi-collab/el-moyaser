'use strict';
// Unit tests for the shared core, on the real desktop schema + migrations (plain Node).
// Run: npm test (in packages/core)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const { runMigrations } = require('../../../shop-manager/database/migrate');
const { installSync } = require('../src/syncSchema');
const engine = require('../src/syncEngine');
const { nextDocNumber, deviceCodeFromIndex } = require('../src/numbering');
const { amountInWords } = require('../src/words');
const { cartTotals } = require('../src/calc');
const { canSee, ROLE_TEMPLATES } = require('../src/permissions');

const SCHEMA = fs.readFileSync(path.join(__dirname, '../../../shop-manager/database/schema.sql'), 'utf8');

function device(code = 'A') {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db, SCHEMA);
  installSync(db, { deviceCode: code });
  return db;
}

/** In-memory relay that mimics the server's merge (newest clock per field, ledger insert-once). */
function relay() {
  const rows = new Map();
  let seq = 0;
  return {
    push(changes) {
      for (const c of changes) {
        const key = `${c.tbl}|${c.uid}`;
        const r = rows.get(key);
        if (c.op === 'delete') { if (r) { r.deleted = true; r.seq = ++seq; } else rows.set(key, { tbl: c.tbl, uid: c.uid, fields: {}, clocks: {}, deleted: true, seq: ++seq }); continue; }
        if (!r) { rows.set(key, { tbl: c.tbl, uid: c.uid, fields: { ...c.fields }, clocks: { ...c.clocks }, created_hlc: c.created_hlc, seq: ++seq }); continue; }
        if (r.deleted) continue;
        let changed = false;
        for (const [k, v] of Object.entries(c.fields)) {
          if ((c.clocks[k] || 0) > (r.clocks[k] || 0)) { r.fields[k] = v; r.clocks[k] = c.clocks[k]; changed = true; }
        }
        if (changed) r.seq = ++seq;
      }
    },
    pull(since) { return [...rows.values()].filter((r) => r.seq > since).sort((a, b) => a.seq - b.seq); }
  };
}

function sync(db, server) {
  const { changes, maxOutboxId } = engine.collectChanges(db, { limit: 10000 });
  if (changes.length) server.push(changes);
  if (maxOutboxId) engine.ackChanges(db, maxOutboxId);
  const since = engine.getState(db).cursor;
  const rows = server.pull(since);
  if (rows.length) engine.applyRemote(db, rows);
  if (rows.length) engine.setState(db, { cursor: rows[rows.length - 1].seq });
}

test('every shared row gets a uid; seeded settings use their key as uid', () => {
  const db = device();
  assert.equal(db.prepare('SELECT COUNT(*) c FROM users WHERE sync_uid IS NULL').get().c, 0);
  assert.equal(db.prepare("SELECT sync_uid FROM settings WHERE key = 'shop_name'").get().sync_uid, 's:shop_name');
  assert.equal(engine.pendingCount(db), 0, 'history is not queued until the shop is created');
});

test('concurrent edits of different fields both survive; same field: latest edit wins', () => {
  const server = relay();
  const a = device('A');
  const b = device('B');
  a.prepare("INSERT INTO customers (full_name, phone) VALUES ('Karim', '0550')").run();
  sync(a, server); sync(b, server);
  a.prepare("UPDATE customers SET phone = '0661' WHERE full_name = 'Karim'").run();
  b.prepare("UPDATE customers SET address = 'Oran' WHERE full_name = 'Karim'").run();
  b.prepare("UPDATE customers SET notes = 'B first' WHERE full_name = 'Karim'").run();
  const until = Date.now() + 20; while (Date.now() < until) { /* A edits a few ms later */ }
  a.prepare("UPDATE customers SET notes = 'A later' WHERE full_name = 'Karim'").run();
  sync(b, server); sync(a, server); sync(b, server);
  for (const db of [a, b]) {
    const c = db.prepare("SELECT * FROM customers WHERE full_name = 'Karim'").get();
    assert.equal(c.phone, '0661');
    assert.equal(c.address, 'Oran');
    assert.equal(c.notes, 'A later');
  }
});

test('an unsent local edit is not overwritten by an older server value', () => {
  const server = relay();
  const a = device('A');
  const b = device('B');
  a.prepare("INSERT INTO customers (full_name) VALUES ('Sara')").run();
  sync(a, server); sync(b, server);
  b.prepare("UPDATE customers SET phone = 'old' WHERE full_name = 'Sara'").run();
  sync(b, server);
  const until = Date.now() + 20; while (Date.now() < until) { /* A edits a few ms later, without having seen B's edit */ }
  a.prepare("UPDATE customers SET phone = 'new' WHERE full_name = 'Sara'").run();
  // A pulls B's older edit before pushing its own
  engine.applyRemote(a, server.pull(engine.getState(a).cursor));
  assert.equal(a.prepare("SELECT phone FROM customers WHERE full_name = 'Sara'").get().phone, 'new');
});

test('stock: concurrent sales on two devices add up', () => {
  const server = relay();
  const a = device('A');
  const b = device('B');
  a.prepare("INSERT INTO products (barcode, name_ar, quantity) VALUES ('111', 'X', 10)").run();
  sync(a, server); sync(b, server);
  for (const [db, q] of [[a, 2], [b, 3]]) {
    const id = db.prepare("SELECT id FROM products WHERE barcode = '111'").get().id;
    db.prepare('UPDATE products SET quantity = quantity - ? WHERE id = ?').run(q, id);
    db.prepare("INSERT INTO inventory_movements (product_id, movement_type, quantity) VALUES (?, 'out', ?)").run(id, q);
  }
  sync(a, server); sync(b, server); sync(a, server);
  for (const db of [a, b]) assert.equal(db.prepare("SELECT quantity FROM products WHERE barcode = '111'").get().quantity, 5);
});

test('stock: a manual correction (no movement) on one device and a sale on the other', () => {
  const server = relay();
  const a = device('A');
  const b = device('B');
  a.prepare("INSERT INTO products (barcode, name_ar, quantity) VALUES ('222', 'Y', 10)").run();
  sync(a, server); sync(b, server);
  a.prepare("UPDATE products SET quantity = quantity + 4 WHERE barcode = '222'").run(); // found 4 more on the shelf
  const id = b.prepare("SELECT id FROM products WHERE barcode = '222'").get().id;
  b.prepare('UPDATE products SET quantity = quantity - 1 WHERE id = ?').run(id);
  b.prepare("INSERT INTO inventory_movements (product_id, movement_type, quantity) VALUES (?, 'out', 1)").run(id);
  sync(a, server); sync(b, server); sync(a, server);
  for (const db of [a, b]) assert.equal(db.prepare("SELECT quantity FROM products WHERE barcode = '222'").get().quantity, 13);
});

test('ledger rows cannot be deleted or edited locally; status columns can move forward', () => {
  const db = device();
  db.prepare("INSERT INTO sales (invoice_number, final_amount) VALUES ('INV-1', 100)").run();
  assert.throws(() => db.prepare('DELETE FROM sales').run(), /APPEND_ONLY/);
  assert.throws(() => db.prepare('UPDATE sales SET final_amount = 1').run(), /APPEND_ONLY/);
  db.prepare("UPDATE sales SET cancelled_at = CURRENT_TIMESTAMP, notes = 'x' WHERE invoice_number = 'INV-1'").run();
  assert.ok(db.prepare("SELECT cancelled_at FROM sales WHERE invoice_number = 'INV-1'").get().cancelled_at);
});

test('the same barcode created on two devices merges into one product', () => {
  const server = relay();
  const a = device('A');
  const b = device('B');
  a.prepare("INSERT INTO products (barcode, name_ar, quantity) VALUES ('999', 'Cable A', 0)").run();
  b.prepare("INSERT INTO products (barcode, name_ar, quantity) VALUES ('999', 'Cable B', 0)").run();
  sync(a, server); sync(b, server); sync(a, server);
  for (const db of [a, b]) assert.equal(db.prepare("SELECT COUNT(*) c FROM products WHERE barcode = '999'").get().c, 1);
});

test('a delete wins over a concurrent edit and is applied everywhere', () => {
  const server = relay();
  const a = device('A');
  const b = device('B');
  a.prepare("INSERT INTO customers (full_name) VALUES ('Temp')").run();
  sync(a, server); sync(b, server);
  a.prepare("DELETE FROM customers WHERE full_name = 'Temp'").run();
  b.prepare("UPDATE customers SET phone = '1' WHERE full_name = 'Temp'").run();
  sync(a, server); sync(b, server); sync(a, server);
  for (const db of [a, b]) assert.equal(db.prepare("SELECT COUNT(*) c FROM customers WHERE full_name = 'Temp'").get().c, 0);
});

test('a child that arrives before its parent waits and is applied later', () => {
  const b = device('B');
  const parentUid = 'parent-cust-1';
  engine.applyRemote(b, [{ tbl: 'customer_debts', uid: 'debt-1', fields: { customer_id: parentUid, amount: 50, remaining_amount_base: 50, paid_amount_base: 0, status: 'pending' }, clocks: { customer_id: 1, amount: 1 }, created_hlc: 2 }]);
  assert.equal(b.prepare('SELECT COUNT(*) c FROM customer_debts').get().c, 0);
  assert.equal(b.prepare('SELECT COUNT(*) c FROM sync_inbox_pending').get().c, 1);
  engine.applyRemote(b, [{ tbl: 'customers', uid: parentUid, fields: { full_name: 'Late', total_debt_base: 0 }, clocks: { full_name: 1 }, created_hlc: 1 }]);
  assert.equal(b.prepare('SELECT COUNT(*) c FROM customer_debts').get().c, 1);
  assert.equal(b.prepare("SELECT total_debt FROM customers WHERE full_name = 'Late'").get().total_debt, 50);
});

test('clocks from two devices never tie, even in the same millisecond', () => {
  const a = device('A');
  const b = device('B');
  a.prepare("INSERT INTO customers (full_name) VALUES ('x')").run();
  b.prepare("INSERT INTO customers (full_name) VALUES ('x')").run();
  const ca = engine.getState(a).hlc;
  const cb = engine.getState(b).hlc;
  assert.notEqual(ca, cb);
  assert.equal(ca % 100, 0);
  assert.equal(cb % 100, 1);
});

test('document numbers carry the device code and keep counting after restarts', () => {
  const db = device('C');
  const day = new Date(2026, 10, 27);
  const n1 = nextDocNumber(db, 'sale', { date: day });
  assert.equal(n1, 'INV-20261127-C0001');
  db.prepare('INSERT INTO sales (invoice_number, final_amount) VALUES (?, 1)').run(n1);
  assert.equal(nextDocNumber(db, 'sale', { date: day }), 'INV-20261127-C0002');
  db.prepare("INSERT INTO sales (invoice_number, final_amount) VALUES ('INV-20261127-B0007', 1)").run(); // another device's
  assert.equal(nextDocNumber(db, 'sale', { date: day }), 'INV-20261127-C0002');
  assert.deepEqual([0, 1, 25, 26, 27].map(deviceCodeFromIndex), ['A', 'B', 'Z', 'AA', 'AB']);
});

test('amount in words (Arabic and French match the desktop invoice)', () => {
  assert.equal(amountInWords(1500, 'fr'), 'Mille cinq cents dinars algériens');
  assert.equal(amountInWords(2250.5, 'ar'), 'ألفان و مئتان وخمسون دينار جزائري و خمسون سنتيم');
  assert.equal(amountInWords(91, 'fr'), 'Quatre-vingt-onze dinars algériens');
  assert.equal(amountInWords(1001, 'en'), 'One thousand one Algerian dinars');
  assert.equal(amountInWords(20, 'fr', 'EUR'), 'Vingt euros');
});

test('cart totals use the desktop formula (discount capped, tax after discount)', () => {
  assert.deepEqual(cartTotals([{ quantity: 2, unit_price: 500 }], { type: 'amount', value: 5000 }, 0), { subtotal: 1000, discount: 1000, tax: 0, total: 0 });
  assert.deepEqual(cartTotals([{ quantity: 1, unit_price: 1000 }], { type: 'percent', value: 10 }, 19), { subtotal: 1000, discount: 100, tax: 171, total: 1071 });
});

test('permissions: manager sees everything, templates restrict others, users/devices are manager-only', () => {
  assert.equal(canSee({ role: 'admin' }, 'users'), true);
  const cashier = { role: 'cashier', permissions: JSON.stringify(ROLE_TEMPLATES.cashier) };
  assert.equal(canSee(cashier, 'pos'), true);
  assert.equal(canSee(cashier, 'repairs'), false);
  assert.equal(canSee({ role: 'technician', permissions: null }, 'devices'), false);
});
