'use strict';
// Entry point. Configuration comes from environment variables (see .env.example).
const path = require('path');
const fs = require('fs');
const { Store } = require('./store');
const { createApp } = require('./app');

const PORT = parseInt(process.env.PORT || '8080', 10);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const SETUP_KEY = process.env.SETUP_KEY || '';

if (!SETUP_KEY || SETUP_KEY.length < 16) {
  console.warn('[sync-server] SETUP_KEY is missing or shorter than 16 characters: creating new shops is disabled.');
}

fs.mkdirSync(DATA_DIR, { recursive: true });
const store = new Store(path.join(DATA_DIR, 'sync.db'));
const app = createApp({ store, setupKey: SETUP_KEY.length >= 16 ? SETUP_KEY : '' });

const server = app.listen(PORT, HOST, () => {
  console.log(`[sync-server] listening on http://${HOST}:${PORT} (data: ${DATA_DIR})`);
});

function shutdown() {
  server.close(() => {
    store.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
