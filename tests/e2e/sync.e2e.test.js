'use strict';
// =============================================================================
// End-to-end sync test: the real desktop controllers on two simulated devices
// (A = desktop, B = phone; the phone app runs these same controllers), the real
// sync server, offline edits on both sides, reconnect, and checks that no sale,
// payment or stock movement is lost or duplicated.
//
// Run with Electron's Node (the desktop's better-sqlite3 is built for Electron):
//   npm run test:e2e        (from the repository root)
// =============================================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.join(__dirname, '..', '..');
const DESKTOP = path.join(ROOT, 'shop-manager');
const Database = require(path.join(DESKTOP, 'node_modules', 'better-sqlite3'));
const { openDatabase, useDb } = require(path.join(DESKTOP, 'database', 'db.js'));
const pos = require(path.join(DESKTOP, 'backend', 'controllers', 'posController.js'));
const inventory = require(path.join(DESKTOP, 'backend', 'controllers', 'inventoryController.js'));
const debt = require(path.join(DESKTOP, 'backend', 'controllers', 'debtController.js'));
const cash = require(path.join(DESKTOP, 'backend', 'controllers', 'cashController.js'));
const repair = require(path.join(DESKTOP, 'backend', 'controllers', 'repairController.js'));
const { SyncClient } = require(path.join(DESKTOP, 'backend', 'core', 'syncClient.js'));
const engine = require(path.join(DESKTOP, 'backend', 'core', 'syncEngine.js'));
const { Store } = require(path.join(ROOT, 'sync-server', 'src', 'store.js'));
const { createApp } = require(path.join(ROOT, 'sync-server', 'src', 'app.js'));

const SETUP_KEY = 'test-setup-key-0123456789';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moyaser-e2e-'));
const quiet = { error: console.error };
console.error = () => {}; // controllers log expected errors (e.g. append-only refusals)

let server;
let baseUrl;
let store;

// Stand-in for expo-sqlite's synchronous API, following its documented behaviour:
// named parameters must carry their prefix ({ '@id': 1 }), getFirstSync returns null
// when there is no row, runSync returns { changes, lastInsertRowId }.
function fakeExpoSqlite(file) {
  const d = new Database(file);
  const conv = (p) => {
    if (p === undefined) return [];
    if (Array.isArray(p)) return p.map((v) => (typeof v === 'boolean' ? Number(v) : v));
    const o = {};
    for (const [k, v] of Object.entries(p)) {
      if (!/^[@:$]/.test(k)) throw new Error(`expo-sqlite named parameter without prefix: ${k}`);
      o[k.slice(1)] = typeof v === 'boolean' ? Number(v) : v;
    }
    return o;
  };
  const read = (sql, p, many) => {
    const st = d.prepare(sql);
    if (!st.reader) { st.run(conv(p)); return many ? [] : null; }
    return many ? st.all(conv(p)) : (st.get(conv(p)) ?? null);
  };
  return {
    databasePath: file,
    runSync: (sql, p) => { const r = d.prepare(sql).run(conv(p)); return { changes: r.changes, lastInsertRowId: Number(r.lastInsertRowid) }; },
    getFirstSync: (sql, p) => read(sql, p, false),
    getAllSync: (sql, p) => read(sql, p, true),
    execSync: (sql) => { d.exec(sql); },
    isInTransactionSync: () => d.inTransaction,
    closeSync: () => d.close()
  };
}

/** The phone's database path: expo adapter + the same migrations and sync triggers (mobile/src/db/database.js) */
function openPhoneDatabase(file) {
  const { wrapDatabase } = require(path.join(ROOT, 'mobile', 'src', 'db', 'expoAdapter.js'));
  const { runMigrations } = require(path.join(DESKTOP, 'database', 'migrate.js'));
  const { installSync } = require(path.join(ROOT, 'packages', 'core', 'src', 'syncSchema.js'));
  const db = wrapDatabase(fakeExpoSqlite(file));
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  runMigrations(db, fs.readFileSync(path.join(DESKTOP, 'database', 'schema.sql'), 'utf8'));
  installSync(db);
  return db;
}

function makeDevice(name, platform) {
  const file = path.join(tmp, `${name}.db`);
  const db = platform === 'windows' ? openDatabase(file) : openPhoneDatabase(file);
  let token = null;
  let failNextPushResponse = false;
  const fetchImpl = async (url, opts) => {
    const res = await fetch(url, opts);
    if (failNextPushResponse && url.includes('/v1/sync/push')) {
      failNextPushResponse = false;
      throw new Error('connection dropped after the server received the batch');
    }
    return res;
  };
  const client = new SyncClient({
    db,
    platform,
    appVersion: 'test',
    fetchImpl,
    getToken: async () => token,
    setToken: async (t) => { token = t; }
  });
  const device = {
    name, db, client,
    dropNextPushResponse() { failNextPushResponse = true; },
    // Run controller code "on" this device
    run(fn) {
      useDb(db);
      const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get();
      engine.setCurrentUser(db, admin && admin.id);
      return fn(admin && admin.id);
    },
    one(sql, ...args) { return db.prepare(sql).get(...args); },
    all(sql, ...args) { return db.prepare(sql).all(...args); }
  };
  return device;
}

let A; // desktop
let B; // phone

test.before(async () => {
  store = new Store(path.join(tmp, 'server.db'), Database);
  const app = createApp({ store, setupKey: SETUP_KEY, trustProxy: false });
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  A = makeDevice('desktop', 'windows');
  B = makeDevice('phone', 'android');
});

test.after(() => {
  server.close();
  store.close();
  A.db.close();
  B.db.close();
  console.error = quiet.error;
});

const productQty = (dev, barcode) => dev.one('SELECT quantity FROM products WHERE barcode = ?', barcode).quantity;
const cashBalance = (dev) => {
  const r = dev.one('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1');
  return r ? r.balance_after : 0;
};

test('desktop creates the shop and uploads its existing data', async () => {
  A.run((uid) => {
    inventory.addProduct({ barcode: '6111', name_ar: 'شاحن سريع', name_fr: 'Chargeur rapide', name_en: 'Fast charger',
      purchase_price: 300, selling_price: 500, quantity: 10, user_id: uid });
    pos.addCustomer({ full_name: 'محمد أمين', phone: '0550000000', message_language: 'fr' });
    cash.openShift({ opening_balance: 1000, user_id: uid });
  });
  await A.client.createShop({ serverUrl: baseUrl, setupKey: SETUP_KEY, shopName: 'Test shop', deviceName: 'Caisse PC' });
  const r = await A.client.syncOnce();
  assert.ok(r.pushed > 0, 'history uploaded');
  assert.equal(engine.pendingCount(A.db), 0);
  assert.equal(A.client.status().deviceCode, 'A');
});

test('phone pairs with a one-time code and receives everything', async () => {
  const pairing = await A.client.startPairing();
  await B.client.claimPairing({ qrText: pairing.payload, deviceName: 'Samsung A54' });
  assert.equal(B.client.status().deviceCode, 'B');
  assert.equal(productQty(B, '6111'), 10);
  assert.equal(B.one("SELECT COUNT(*) c FROM customers WHERE full_name = 'محمد أمين'").c, 1);
  assert.equal(cashBalance(B), 1000);
  assert.equal(B.one("SELECT COUNT(*) c FROM users WHERE username = 'admin'").c, 1, 'accounts follow the shop');
  // A pairing code works once
  await assert.rejects(() => B.client.request('POST', '/v1/pair/claim',
    { shop_id: A.client.status().shopId, code: JSON.parse(pairing.payload).c, device_name: 'x' }, { auth: false }),
  /already used/);
});

test('both devices work offline on the same data, then reconnect without losing or duplicating anything', async () => {
  const custA = A.one("SELECT id FROM customers WHERE full_name = 'محمد أمين'").id;
  const custB = B.one("SELECT id FROM customers WHERE full_name = 'محمد أمين'").id;
  const prodA = A.one("SELECT id FROM products WHERE barcode = '6111'").id;
  const prodB = B.one("SELECT id FROM products WHERE barcode = '6111'").id;

  // ---- Desktop, offline ----
  const saleA = A.run((uid) => pos.createSale({
    customer_id: null, total_amount: 1000, final_amount: 1000, paid_amount: 1000, payment_method: 'cash', user_id: uid,
    items: [{ product_id: prodA, product_name: 'شاحن سريع', quantity: 2, unit_price: 500 }]
  }));
  A.run(() => pos.addCustomer({ id: custA, full_name: 'محمد أمين', phone: '0661111111', address: null, debt_limit: 0 }));
  A.run((uid) => cash.deposit({ amount: 200, reason: 'fond de caisse', user_id: uid }));
  const repA = A.run((uid) => repair.createRepair({ customer_id: custA, device_type: 'هاتف', problem_description: 'شاشة مكسورة', labor_cost: 1500, user_id: uid }));
  A.run((uid) => inventory.addStock({ id: prodA, quantity: 5, user_id: uid }));

  // ---- Phone, offline ----
  const saleB = B.run((uid) => pos.createSale({
    customer_id: custB, total_amount: 1500, final_amount: 1500, paid_amount: 500, payment_method: 'credit', user_id: uid,
    items: [{ product_id: prodB, product_name: 'شاحن سريع', quantity: 3, unit_price: 500 }]
  }));
  // Same customer edited on the phone: a different field
  B.run(() => pos.addCustomer({ id: custB, full_name: 'محمد أمين', phone: '0550000000', address: 'Oran, Hai Essalam', debt_limit: 0 }));
  const debtB = B.one('SELECT id FROM customer_debts WHERE customer_id = ?', custB).id;
  B.run((uid) => debt.addPayment({ type: 'customer', debt_id: debtB, amount: 300, payment_method: 'cash', user_id: uid }));
  const repB = B.run((uid) => repair.createRepair({ customer_id: custB, device_type: 'tablette', problem_description: 'battery', labor_cost: 800, user_id: uid }));

  // Numbers carry the device code: never the same on two devices
  assert.match(saleA.invoice_number, /^INV-\d{8}-A\d{4}$/);
  assert.match(saleB.invoice_number, /^INV-\d{8}-B\d{4}$/);
  const ticket = (dev, r) => dev.one('SELECT ticket_number FROM repairs WHERE id = ?', r.id ?? r.repair?.id ?? r).ticket_number;
  assert.match(ticket(A, repA), /-A0001$/);
  assert.match(ticket(B, repB), /-B0001$/);

  // ---- Reconnect: the connection drops right after the phone's first upload ----
  B.dropNextPushResponse();
  await assert.rejects(() => B.client.syncOnce(), /connection dropped/);
  assert.ok(engine.pendingCount(B.db) > 0, 'unconfirmed changes stay queued');
  for (let i = 0; i < 2; i++) {
    await A.client.syncOnce();
    await B.client.syncOnce();
  }

  for (const dev of [A, B]) {
    const label = dev.name;
    assert.equal(engine.pendingCount(dev.db), 0, `${label}: outbox empty`);
    // Sales: both present, once
    const sales = dev.all('SELECT invoice_number FROM sales ORDER BY invoice_number').map((r) => r.invoice_number);
    assert.deepEqual(sales, [saleA.invoice_number, saleB.invoice_number].sort(), `${label}: both sales, no duplicate`);
    // Stock: 10 - 2 (desktop) - 3 (phone) + 5 (desktop) = 10
    assert.equal(productQty(dev, '6111'), 10, `${label}: stock adds up`);
    assert.equal(dev.one('SELECT COUNT(*) c FROM inventory_movements').c, 4, `${label}: 4 stock movements`);
    // Debt: 1500 - 500 at sale - 300 payment = 700
    const d = dev.one("SELECT d.* FROM customer_debts d JOIN customers c ON c.id = d.customer_id WHERE c.full_name = 'محمد أمين'");
    assert.equal(d.remaining_amount, 700, `${label}: debt remaining`);
    assert.equal(d.paid_amount, 800, `${label}: debt paid`);
    assert.equal(d.status, 'partial');
    const c = dev.one("SELECT * FROM customers WHERE full_name = 'محمد أمين'");
    assert.equal(c.total_debt, 700, `${label}: customer balance`);
    // Both edits kept: phone number from the desktop, address from the phone
    assert.equal(c.phone, '0661111111', `${label}: desktop edit kept`);
    assert.equal(c.address, 'Oran, Hai Essalam', `${label}: phone edit kept`);
    assert.equal(c.message_language, 'fr');
    // Cash: 1000 opening + 1000 + 500 + 200 + 300 = 3000
    assert.equal(cashBalance(dev), 3000, `${label}: cash balance`);
    assert.equal(dev.one('SELECT COUNT(*) c FROM debt_payments').c, 1, `${label}: one payment`);
    assert.equal(dev.one('SELECT COUNT(*) c FROM repairs').c, 2, `${label}: both tickets`);
  }

  // Row by row, both devices hold the same history in the same order with the same running balance
  const ledger = (dev) => dev.all('SELECT sync_uid, transaction_type, balance_after FROM cash_register ORDER BY sync_hlc, sync_uid');
  assert.deepEqual(ledger(A), ledger(B), 'identical cash ledger');
  const moves = (dev) => dev.all('SELECT sync_uid, movement_type, quantity FROM inventory_movements ORDER BY sync_uid');
  assert.deepEqual(moves(A), moves(B), 'identical stock movements');

  // Server holds each sale once even though the phone's batch arrived twice
  const shopId = A.client.status().shopId;
  assert.equal(store.db.prepare("SELECT COUNT(*) c FROM rows WHERE shop_id = ? AND tbl = 'sales'").get(shopId).c, 2);

  // Another round changes nothing
  const again = await B.client.syncOnce();
  assert.equal(again.pushed, 0);
  assert.equal(again.pulled, 0);
});

test('history is append-only: deleting or editing a sale is refused, a cancellation reverses it', async () => {
  assert.throws(() => A.db.prepare('DELETE FROM sales').run(), /APPEND_ONLY/);
  assert.throws(() => A.db.prepare('UPDATE cash_register SET amount = 0').run(), /APPEND_ONLY/);
  assert.throws(() => A.db.prepare('DELETE FROM inventory_movements').run(), /APPEND_ONLY/);

  // The phone cancels the desktop's cash sale
  await A.client.syncOnce();
  await B.client.syncOnce();
  const saleOnB = B.one("SELECT id, invoice_number FROM sales WHERE invoice_number LIKE '%-A%'");
  B.run((uid) => pos.cancelSale({ id: saleOnB.id, reason: 'erreur', user_id: uid }));
  await B.client.syncOnce();
  await A.client.syncOnce();
  for (const dev of [A, B]) {
    const s = dev.one('SELECT cancelled_at FROM sales WHERE invoice_number = ?', saleOnB.invoice_number);
    assert.ok(s.cancelled_at, `${dev.name}: sale marked cancelled`);
    assert.equal(productQty(dev, '6111'), 12, `${dev.name}: stock returned by a new movement`);
    assert.equal(dev.one('SELECT COUNT(*) c FROM inventory_movements').c, 5);
    assert.equal(cashBalance(dev), 2000, `${dev.name}: refund recorded as a new cash entry`);
  }
});

test('every change is logged with user and device', () => {
  const local = A.one("SELECT * FROM audit_log WHERE tbl = 'sales' AND source = 'local' ORDER BY id LIMIT 1");
  assert.ok(local.user_id, 'local change has the user');
  assert.equal(local.device_code, 'A');
  const remote = A.one("SELECT * FROM audit_log WHERE tbl = 'sales' AND source = 'remote' AND device_code = 'B' LIMIT 1");
  assert.ok(remote, 'phone sale logged on the desktop with its device');
  assert.ok(remote.user_uid, 'and with the account that made it');
  const serverLog = store.db.prepare("SELECT COUNT(*) c FROM changes WHERE tbl = 'debt_payments' AND device_code = 'B'").get().c;
  assert.equal(serverLog >= 1, true, 'server audit trail');
});

test('the desktop sees devices with their last sync time and can revoke a phone', async () => {
  const devices = await A.client.listDevices();
  const phone = devices.find((d) => d.code === 'B');
  assert.equal(phone.name, 'Samsung A54');
  assert.ok(phone.last_pull_at, 'last sync time');
  await A.client.revokeDevice(phone.id);
  await assert.rejects(() => B.client.syncOnce(), /removed by the manager/);
  assert.equal(B.client.status().revoked, true);
  // A phone cannot revoke anything
  await assert.rejects(() => B.client.revokeDevice(devices.find((d) => d.code === 'A').id));
});
