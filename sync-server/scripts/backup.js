#!/usr/bin/env node
// Consistent copy of the server database (safe while the server runs).
// Usage (on the VPS):  docker compose exec -u root sync node sync-server/scripts/backup.js
// Cron example (daily 03:00):  0 3 * * * cd /opt/elmoyaser/sync-server/deploy && docker compose exec -T -u root sync node sync-server/scripts/backup.js
'use strict';
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const outDir = process.env.BACKUP_DIR || '/backups';
const keep = parseInt(process.env.BACKUP_KEEP || '14', 10);
fs.mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const dest = path.join(outDir, `sync-${stamp}.db`);
const db = new Database(path.join(dataDir, 'sync.db'), { readonly: true });
db.backup(dest).then(() => {
  db.close();
  const files = fs.readdirSync(outDir).filter((f) => /^sync-.*\.db$/.test(f)).sort().reverse();
  for (const f of files.slice(keep)) fs.unlinkSync(path.join(outDir, f));
  console.log(`backup written: ${dest}`);
}).catch((err) => { console.error(err); process.exit(1); });
