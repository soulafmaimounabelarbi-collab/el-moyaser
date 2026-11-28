'use strict';
// =============================================================================
// HTTP API (JSON). Runs behind Caddy, which terminates HTTPS (encryption in
// transit) and forwards to this process on localhost.
//
//   POST  /v1/shops                  create a shop (needs SETUP_KEY) -> main desktop token
//   POST  /v1/pair/start             main desktop: one-time pairing code (QR)
//   POST  /v1/pair/claim             phone: exchange a code for its own device token
//   GET   /v1/devices                devices + last sync times
//   PATCH /v1/devices/:id            rename
//   POST  /v1/devices/:id/revoke     main desktop: remove a device
//   POST  /v1/sync/push              upload changes
//   GET   /v1/sync/pull?since=&limit= download merged rows newer than `since`
//   GET   /v1/audit                  change log (who, what, which device)
//   POST  /v1/ai/invoice             optional: read a supplier invoice photo
//   GET   /health
// =============================================================================

const express = require('express');
const crypto = require('crypto');
const { ClientError } = require('./store');

function timingSafeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Small fixed-window limiter per key (IP or device) */
function rateLimiter({ windowMs, max }) {
  const hits = new Map();
  setInterval(() => hits.clear(), windowMs).unref();
  return (key) => {
    const n = (hits.get(key) || 0) + 1;
    hits.set(key, n);
    if (n > max) throw new ClientError(429, 'rate_limited', 'Too many requests; wait a minute and try again');
  };
}

function createApp({ store, setupKey, ai = require('./ai'), trustProxy = true }) {
  const app = express();
  if (trustProxy) app.set('trust proxy', 'loopback');
  app.disable('x-powered-by');
  app.use(express.json({ limit: '15mb' }));
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });

  const limitSetup = rateLimiter({ windowMs: 60000, max: 10 });
  const limitPair = rateLimiter({ windowMs: 60000, max: 20 });
  const limitAi = rateLimiter({ windowMs: 60000, max: 10 });

  const wrap = (fn) => (req, res, next) => {
    try {
      const out = fn(req, res);
      if (out && typeof out.then === 'function') out.catch(next);
    } catch (e) { next(e); }
  };
  const auth = (req) => {
    const h = req.get('Authorization') || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    return store.authenticate(token, { appVersion: req.get('X-App-Version') });
  };

  app.get('/health', (req, res) => res.json({ ok: true, ai: ai.isConfigured() }));

  app.post('/v1/shops', wrap((req, res) => {
    limitSetup(req.ip);
    const { setup_key: key, shop_name: shopName, device_name: deviceName, platform } = req.body || {};
    if (!setupKey) throw new ClientError(403, 'setup_disabled', 'SETUP_KEY is not set on the server');
    if (!timingSafeEqual(key || '', setupKey)) throw new ClientError(403, 'bad_setup_key', 'Wrong setup key');
    if (!shopName || !deviceName) throw new ClientError(400, 'bad_request', 'Shop name and device name are required');
    res.status(201).json(store.createShop({
      shopName: String(shopName).slice(0, 120), deviceName: String(deviceName).slice(0, 60),
      platform, appVersion: req.get('X-App-Version')
    }));
  }));

  app.post('/v1/pair/start', wrap((req, res) => {
    res.json(store.startPairing(auth(req)));
  }));

  app.post('/v1/pair/claim', wrap((req, res) => {
    limitPair(req.ip);
    const { shop_id: shopId, code, device_name: deviceName, platform } = req.body || {};
    if (!shopId || !code) throw new ClientError(400, 'bad_request', 'shop_id and code are required');
    res.status(201).json(store.claimPairing({ shopId, code, deviceName, platform, appVersion: req.get('X-App-Version') }));
  }));

  app.get('/v1/devices', wrap((req, res) => {
    res.json({ devices: store.listDevices(auth(req)) });
  }));

  app.patch('/v1/devices/:id', wrap((req, res) => {
    res.json(store.renameDevice(auth(req), req.params.id, (req.body || {}).name));
  }));

  app.post('/v1/devices/:id/revoke', wrap((req, res) => {
    res.json(store.revokeDevice(auth(req), req.params.id));
  }));

  app.post('/v1/sync/push', wrap((req, res) => {
    const device = auth(req);
    res.json(store.push(device, (req.body || {}).changes));
  }));

  app.get('/v1/sync/pull', wrap((req, res) => {
    res.json(store.pull(auth(req), req.query.since, req.query.limit));
  }));

  app.get('/v1/audit', wrap((req, res) => {
    const device = auth(req);
    res.json({ changes: store.audit(device, { before: req.query.before, limit: req.query.limit }) });
  }));

  app.post('/v1/ai/invoice', wrap(async (req, res) => {
    const device = auth(req);
    limitAi(device.id);
    const { image_base64: imageBase64, media_type: mediaType } = req.body || {};
    const out = await ai.readInvoice({ imageBase64, mediaType });
    res.status(out.status).json(out.body);
  }));

  app.use((req, res) => res.status(404).json({ error: 'not_found', message: 'Unknown endpoint' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ClientError) return res.status(err.status).json({ error: err.code, message: err.message });
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'too_large', message: 'Request too large' });
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'bad_json', message: 'Invalid JSON' });
    console.error('[sync-server]', err);
    res.status(500).json({ error: 'server_error', message: 'Internal error' });
  });

  return app;
}

module.exports = { createApp };
