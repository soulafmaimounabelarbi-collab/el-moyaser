// =============================================
// Desktop sync service (main process)
// ---------------------------------------------
// Optional: with no server configured the program runs exactly as before
// (standalone, fully offline). Once the manager connects the shop to the sync
// server, every local change is queued by database triggers and sent in the
// background; changes from phones are merged in. No internet = changes wait in
// the queue, nothing is lost.
//
// The device token is encrypted with Windows DPAPI (Electron safeStorage) and
// kept in a file next to the database, never in the database itself.
// =============================================
const path = require('path');
const fs = require('fs');
const { app, safeStorage } = require('electron');
const QRCode = require('qrcode');
const { getDb } = require('../../database/db');
const { SyncClient } = require('../core/syncClient');
const engine = require('../core/syncEngine');

let client = null;
let watcher = null;
let lastStatus = null;
let statusListener = () => {};

function tokenFile() {
  return path.join(app.getPath('userData'), 'sync-token.bin');
}

async function getToken() {
  try {
    const raw = fs.readFileSync(tokenFile());
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
  } catch (_) {
    return null;
  }
}

async function setToken(token) {
  const file = tokenFile();
  if (!token) {
    try { fs.unlinkSync(file); } catch (_) {}
    return;
  }
  const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(token) : Buffer.from(token, 'utf8');
  fs.writeFileSync(file, data, { mode: 0o600 });
}

function getClient() {
  if (!client) {
    client = new SyncClient({
      db: getDb(),
      getToken,
      setToken,
      fetchImpl: fetch,
      appVersion: app.getVersion(),
      platform: 'windows',
      onStatus: (s) => { lastStatus = s; try { statusListener(s); } catch (_) {} }
    });
  }
  return client;
}

/** Only the manager account may connect the shop, pair phones or remove devices. */
function requireManager() {
  const db = getDb();
  const state = engine.getState(db);
  const user = state && state.current_user_id
    ? db.prepare('SELECT role FROM users WHERE id = ?').get(state.current_user_id)
    : null;
  if (!user || user.role !== 'admin') throw new Error('هذه العملية متاحة للمدير فقط');
}

/** Start background sync if the shop is connected. Called once at startup. */
function start({ onStatus } = {}) {
  if (onStatus) statusListener = onStatus;
  const c = getClient();
  if (!c.isPaired()) return;
  c.start(20000);
  // Send local changes a few seconds after they happen (the queue is filled by triggers)
  if (watcher) clearInterval(watcher);
  watcher = setInterval(() => {
    try {
      if (!c.running && engine.pendingCount(getDb()) > 0) c.nudge(500);
    } catch (_) {}
  }, 3000);
}

function stop() {
  if (client) client.stop();
  if (watcher) clearInterval(watcher);
  watcher = null;
}

function setCurrentUser(userId) {
  try { engine.setCurrentUser(getDb(), userId); } catch (_) {}
}

function status() {
  const c = getClient();
  return { ...c.status(), conflicts: getDb().prepare('SELECT COUNT(*) AS c FROM sync_conflicts').get().c };
}

async function createShop({ serverUrl, setupKey, shopName, deviceName }) {
  requireManager();
  const url = String(serverUrl || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\//i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(url)) {
    throw new Error('عنوان الخادم يجب أن يبدأ بـ https://');
  }
  const c = getClient();
  if (c.isPaired()) throw new Error('هذا الجهاز مرتبط بمحل بالفعل');
  await c.createShop({ serverUrl: url, setupKey, shopName, deviceName: deviceName || 'Desktop' });
  await c.syncOnce();
  start();
  return status();
}

async function startPairing() {
  requireManager();
  const res = await getClient().startPairing();
  const qr = await QRCode.toDataURL(res.payload, { margin: 1, width: 280, errorCorrectionLevel: 'M' });
  return { code: res.code, expires_at: res.expires_at, qr };
}

async function listDevices() {
  requireManager();
  return getClient().listDevices();
}

async function revokeDevice(id) {
  requireManager();
  return getClient().revokeDevice(id);
}

async function renameDevice({ id, name }) {
  requireManager();
  return getClient().renameDevice(id, name);
}

async function syncNow() {
  const c = getClient();
  if (!c.isPaired()) return status();
  try { await c.syncOnce(); } catch (_) { /* reported in status().lastError */ }
  return status();
}

function conflicts() {
  requireManager();
  return getDb().prepare('SELECT * FROM sync_conflicts ORDER BY id DESC LIMIT 200').all();
}

function auditLog({ limit = 200 } = {}) {
  requireManager();
  return getDb().prepare(`
    SELECT a.*, u.full_name AS user_name
    FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
    ORDER BY a.id DESC LIMIT ?`).all(Math.min(parseInt(limit, 10) || 200, 1000));
}

module.exports = {
  start, stop, setCurrentUser, status, createShop, startPairing, listDevices,
  revokeDevice, renameDevice, syncNow, conflicts, auditLog,
  lastStatus: () => lastStatus
};
