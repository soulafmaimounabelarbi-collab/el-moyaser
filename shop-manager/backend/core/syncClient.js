// GENERATED from packages/core/src by scripts/copy-to-desktop.js. Edit the original, not this copy.
'use strict';
// =============================================================================
// Sync client: talks to the El Moyaser sync server over HTTPS.
//
//   syncOnce():  push the outbox in batches (each batch is removed only after the
//                server confirms it), then pull everything newer than the last
//                cursor and merge it. A dropped connection at any point loses
//                nothing: unconfirmed batches are sent again, and the server
//                treats a repeated batch as already applied.
//
// Platform specifics are injected:
//   fetchImpl         global fetch (Electron main / Node 20 / React Native)
//   getToken/setToken where the device token lives (Electron safeStorage,
//                     expo-secure-store); never stored in the database
// =============================================================================

const engine = require('./syncEngine');

const PAIR_TAG = 'elmoyaser-pair';

class SyncError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function encodePairingPayload({ serverUrl, shopId, code, shopName }) {
  return JSON.stringify({ t: PAIR_TAG, v: 1, u: serverUrl, s: shopId, c: code, n: shopName || '' });
}

function decodePairingPayload(text) {
  let p;
  try { p = JSON.parse(text); } catch (_) { throw new SyncError('This QR code is not an El Moyaser pairing code', { code: 'bad_qr' }); }
  if (!p || p.t !== PAIR_TAG || !p.u || !p.s || !p.c) {
    throw new SyncError('This QR code is not an El Moyaser pairing code', { code: 'bad_qr' });
  }
  if (!/^https:\/\//i.test(p.u) && !/^http:\/\/(localhost|127\.0\.0\.1|10\.|192\.168\.)/i.test(p.u)) {
    throw new SyncError('The sync server must use HTTPS', { code: 'insecure_server' });
  }
  return { serverUrl: p.u.replace(/\/+$/, ''), shopId: p.s, code: p.c, shopName: p.n || '' };
}

class SyncClient {
  /**
   * @param {object} o
   * @param o.db          better-sqlite3 style handle (sync API)
   * @param o.getToken    async () => string|null
   * @param o.setToken    async (token|null) => void
   * @param o.fetchImpl   fetch implementation
   * @param o.appVersion  string
   * @param o.platform    'windows' | 'android' | 'ios'
   * @param o.onStatus    (status) => void, called after every attempt
   */
  constructor({ db, getToken, setToken, fetchImpl, appVersion = '', platform = '', onStatus = () => {} }) {
    this.db = db;
    this.getToken = getToken;
    this.setToken = setToken;
    this.fetch = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.appVersion = appVersion;
    this.platform = platform;
    this.onStatus = onStatus;
    this.running = null;
    this.timer = null;
    this.debounce = null;
    this.failures = 0;
  }

  state() {
    return engine.getState(this.db);
  }

  isPaired() {
    const s = this.state();
    return !!(s && s.shop_id && s.server_url && !s.revoked);
  }

  status() {
    const s = this.state() || {};
    return {
      paired: !!(s.shop_id && s.server_url),
      revoked: !!s.revoked,
      role: s.role,
      shopId: s.shop_id,
      shopName: s.shop_name,
      deviceCode: s.device_code,
      deviceName: s.device_name,
      serverUrl: s.server_url,
      lastPushAt: s.last_push_at,
      lastPullAt: s.last_pull_at,
      lastError: s.last_error,
      pending: engine.pendingCount(this.db),
      syncing: !!this.running
    };
  }

  async request(method, path, body, { auth = true, serverUrl } = {}) {
    if (!this.fetch) throw new SyncError('No network client available');
    const base = (serverUrl || this.state().server_url || '').replace(/\/+$/, '');
    if (!base) throw new SyncError('This device is not connected to a sync server', { code: 'not_paired' });
    const headers = { 'Content-Type': 'application/json', 'X-App-Version': this.appVersion, 'X-Platform': this.platform };
    if (auth) {
      const token = await this.getToken();
      if (!token) throw new SyncError('This device has no sync token', { code: 'no_token' });
      headers.Authorization = `Bearer ${token}`;
    }
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), 30000) : null;
    let res;
    try {
      res = await this.fetch(base + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller ? controller.signal : undefined
      });
    } catch (err) {
      throw new SyncError(`Network error: ${err.message}`, { code: 'network' });
    } finally {
      if (timeout) clearTimeout(timeout);
    }
    let data = null;
    try { data = await res.json(); } catch (_) { data = null; }
    if (!res.ok) {
      const code = data && data.error;
      if (res.status === 401 && code === 'revoked') {
        engine.setState(this.db, { revoked: 1, last_error: 'This device was removed by the manager' });
        this.stop();
      }
      throw new SyncError((data && data.message) || `Server error ${res.status}`, { status: res.status, code });
    }
    return data;
  }

  // ---------------------------------------------------------------------------
  // Shop / device setup
  // ---------------------------------------------------------------------------

  /** Desktop only: register the shop on the server and upload all existing data. */
  async createShop({ serverUrl, setupKey, shopName, deviceName }) {
    const url = serverUrl.replace(/\/+$/, '');
    const res = await this.request('POST', '/v1/shops', {
      setup_key: setupKey, shop_name: shopName, device_name: deviceName, platform: this.platform
    }, { auth: false, serverUrl: url });
    await this.setToken(res.token);
    engine.setState(this.db, {
      shop_id: res.shop_id, shop_name: shopName, server_url: url, device_id: res.device_id,
      device_code: res.device_code, device_name: deviceName, role: 'primary', cursor: 0, revoked: 0, last_error: null
    });
    engine.enqueueAll(this.db);
    return res;
  }

  /** Desktop (manager): one-time code shown as a QR for a phone to scan. */
  async startPairing() {
    const res = await this.request('POST', '/v1/pair/start', {});
    const s = this.state();
    return {
      ...res,
      payload: encodePairingPayload({ serverUrl: s.server_url, shopId: s.shop_id, code: res.code, shopName: s.shop_name })
    };
  }

  /** Phone: join the shop from a scanned QR. Clears this device's shared data, then downloads everything. */
  async claimPairing({ qrText, deviceName }) {
    const p = decodePairingPayload(qrText);
    const res = await this.request('POST', '/v1/pair/claim', {
      shop_id: p.shopId, code: p.code, device_name: deviceName, platform: this.platform
    }, { auth: false, serverUrl: p.serverUrl });
    engine.wipeSharedData(this.db);
    await this.setToken(res.token);
    engine.setState(this.db, {
      shop_id: p.shopId, shop_name: res.shop_name || p.shopName, server_url: p.serverUrl, device_id: res.device_id,
      device_code: res.device_code, device_name: deviceName, role: 'device', cursor: 0, revoked: 0, last_error: null
    });
    await this.syncOnce();
    return res;
  }

  async listDevices() {
    return (await this.request('GET', '/v1/devices')).devices;
  }

  async revokeDevice(deviceId) {
    return this.request('POST', `/v1/devices/${encodeURIComponent(deviceId)}/revoke`, {});
  }

  async renameDevice(deviceId, name) {
    return this.request('PATCH', `/v1/devices/${encodeURIComponent(deviceId)}`, { name });
  }

  /** Forget the shop on this device (local data stays; nothing is sent anymore). */
  async leave() {
    this.stop();
    await this.setToken(null);
    engine.setState(this.db, { shop_id: null, server_url: null, device_id: null, role: 'standalone', cursor: 0 });
  }

  // ---------------------------------------------------------------------------
  // Sync loop
  // ---------------------------------------------------------------------------

  async syncOnce() {
    if (this.running) return this.running;
    this.running = this._sync().finally(() => { this.running = null; });
    return this.running;
  }

  async _sync() {
    if (!this.isPaired()) return { pushed: 0, pulled: 0, skipped: true };
    let pushed = 0;
    let pulled = 0;
    try {
      // Push: each batch leaves the outbox only after the server confirmed it
      for (let guard = 0; guard < 1000; guard++) {
        const { changes, maxOutboxId } = engine.collectChanges(this.db, { limit: 300 });
        if (!changes.length) {
          if (maxOutboxId) engine.ackChanges(this.db, maxOutboxId);
          break;
        }
        await this.request('POST', '/v1/sync/push', { changes });
        engine.ackChanges(this.db, maxOutboxId);
        pushed += changes.length;
      }
      // Pull
      for (let guard = 0; guard < 10000; guard++) {
        const since = this.state().cursor || 0;
        const res = await this.request('GET', `/v1/sync/pull?since=${since}&limit=500`);
        if (res.rows && res.rows.length) {
          engine.applyRemote(this.db, res.rows);
          pulled += res.rows.length;
        }
        engine.setState(this.db, { cursor: res.next, last_pull_at: new Date().toISOString() });
        if (!res.more) break;
      }
      engine.setState(this.db, { last_error: null });
      this.failures = 0;
      return { pushed, pulled };
    } catch (err) {
      this.failures++;
      engine.setState(this.db, { last_error: err.message });
      throw err;
    } finally {
      try { this.onStatus(this.status()); } catch (_) { /* UI callback errors never break sync */ }
    }
  }

  /** Background loop with backoff after failures (max 5 minutes). */
  start(intervalMs = 20000) {
    this.stop();
    const tick = async () => {
      try { await this.syncOnce(); } catch (_) { /* recorded in last_error */ }
      const wait = this.failures ? Math.min(intervalMs * 2 ** this.failures, 300000) : intervalMs;
      this.timer = setTimeout(tick, wait);
    };
    this.timer = setTimeout(tick, 500);
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    if (this.debounce) clearTimeout(this.debounce);
    this.timer = null;
    this.debounce = null;
  }

  /** Call after a local change: syncs a couple of seconds later, batching bursts. */
  nudge(delayMs = 2000) {
    if (!this.isPaired()) return;
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => { this.syncOnce().catch(() => {}); }, delayMs);
  }
}

module.exports = { SyncClient, SyncError, encodePairingPayload, decodePairingPayload };
