'use strict';
// Sync server tests over HTTP (plain Node). Run: npm test (in sync-server)
const test = require('node:test');
const assert = require('node:assert/strict');
const { Store } = require('../src/store');
const { createApp } = require('../src/app');

const KEY = 'a-long-test-setup-key-123';
let server;
let base;
let store;

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, body: await res.json() };
}

test.before(async () => {
  store = new Store(':memory:');
  const app = createApp({ store, setupKey: KEY, trustProxy: false, ai: { isConfigured: () => false, readInvoice: async () => ({ status: 503, body: { error: 'ai_not_configured' } }) } });
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); store.close(); });

let desktop;
let phone;
let shopId;

test('creating a shop needs the setup key', async () => {
  assert.equal((await call('POST', '/v1/shops', { setup_key: 'wrong', shop_name: 'S', device_name: 'PC' })).status, 403);
  const r = await call('POST', '/v1/shops', { setup_key: KEY, shop_name: 'Boutique', device_name: 'PC' });
  assert.equal(r.status, 201);
  assert.equal(r.body.device_code, 'A');
  desktop = r.body.token;
  shopId = r.body.shop_id;
});

test('a phone pairs once with a code from the main desktop', async () => {
  const code = (await call('POST', '/v1/pair/start', {}, desktop)).body.code;
  const r = await call('POST', '/v1/pair/claim', { shop_id: shopId, code, device_name: 'Redmi' });
  assert.equal(r.status, 201);
  assert.equal(r.body.device_code, 'B');
  phone = r.body.token;
  assert.equal((await call('POST', '/v1/pair/claim', { shop_id: shopId, code, device_name: 'again' })).body.error, 'code_used');
  assert.equal((await call('POST', '/v1/pair/start', {}, phone)).status, 403, 'only the main desktop pairs devices');
});

test('push / pull, newest field wins, repeated batches change nothing', async () => {
  const ins = { tbl: 'customers', uid: 'c1', op: 'insert', fields: { full_name: 'Ali', phone: '1' }, clocks: { full_name: 100, phone: 100 }, hlc: 100 };
  assert.equal((await call('POST', '/v1/sync/push', { changes: [ins] }, desktop)).body.applied, 1);
  const again = await call('POST', '/v1/sync/push', { changes: [ins] }, desktop);
  assert.equal(again.body.applied, 0, 'idempotent');
  await call('POST', '/v1/sync/push', { changes: [{ tbl: 'customers', uid: 'c1', op: 'update', fields: { phone: 'old' }, clocks: { phone: 150 }, hlc: 150 }] }, phone);
  await call('POST', '/v1/sync/push', { changes: [{ tbl: 'customers', uid: 'c1', op: 'update', fields: { phone: 'older' }, clocks: { phone: 120 }, hlc: 120 }] }, desktop);
  const pulled = await call('GET', '/v1/sync/pull?since=0', undefined, phone);
  const row = pulled.body.rows.find((r) => r.uid === 'c1');
  assert.equal(row.fields.phone, 'old');
  assert.equal(row.fields.full_name, 'Ali');
});

test('history rows are insert-only: deletes and amount edits are refused', async () => {
  const sale = { tbl: 'sales', uid: 's1', op: 'insert', fields: { invoice_number: 'INV-1-A0001', final_amount: 500 }, clocks: { invoice_number: 10, final_amount: 10 }, hlc: 10 };
  await call('POST', '/v1/sync/push', { changes: [sale] }, desktop);
  const del = await call('POST', '/v1/sync/push', { changes: [{ tbl: 'sales', uid: 's1', op: 'delete', fields: {}, clocks: {}, hlc: 20 }] }, phone);
  assert.equal(del.body.rejected, 1);
  const edit = await call('POST', '/v1/sync/push', { changes: [{ tbl: 'sales', uid: 's1', op: 'update', fields: { final_amount: 1 }, clocks: { final_amount: 30 }, hlc: 30 }] }, phone);
  assert.equal(edit.body.rejected, 1);
  const cancel = await call('POST', '/v1/sync/push', { changes: [{ tbl: 'sales', uid: 's1', op: 'update', fields: { cancelled_at: '2026-11-27' }, clocks: { cancelled_at: 40 }, hlc: 40 }] }, phone);
  assert.equal(cancel.body.applied, 1, 'cancellation is a status change');
  const row = (await call('GET', '/v1/sync/pull?since=0', undefined, desktop)).body.rows.find((r) => r.uid === 's1');
  assert.equal(row.fields.final_amount, 500);
  assert.equal(row.deleted, false);
  assert.ok(store.db.prepare("SELECT COUNT(*) c FROM changes WHERE uid = 's1' AND device_code = 'B'").get().c >= 3, 'every attempt is in the audit log');
});

test('bad input is refused', async () => {
  assert.equal((await call('POST', '/v1/sync/push', { changes: [{ tbl: 'nope', uid: 'x', op: 'insert', fields: {}, hlc: 1 }] }, phone)).status, 400);
  assert.equal((await call('POST', '/v1/sync/push', { changes: [{ tbl: 'customers', uid: 'x', op: 'insert', fields: { 'bad name': 1 }, hlc: 1 }] }, phone)).status, 400);
  assert.equal((await call('GET', '/v1/sync/pull?since=0')).status, 401);
});

test('devices list shows last sync; a revoked phone is locked out', async () => {
  const list = (await call('GET', '/v1/devices', undefined, desktop)).body.devices;
  const p = list.find((d) => d.code === 'B');
  assert.ok(p.last_pull_at);
  assert.equal((await call('POST', `/v1/devices/${p.id}/revoke`, {}, desktop)).status, 200);
  const r = await call('GET', '/v1/sync/pull?since=0', undefined, phone);
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'revoked');
  const primary = list.find((d) => d.code === 'A');
  assert.equal((await call('POST', `/v1/devices/${primary.id}/revoke`, {}, desktop)).status, 400, 'the main desktop cannot be revoked');
});

test('AI invoice endpoint reports when it is not configured', async () => {
  const r = await call('POST', '/v1/ai/invoice', { image_base64: 'aGk=', media_type: 'image/jpeg' }, desktop);
  assert.equal(r.status, 503);
});
