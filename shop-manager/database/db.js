const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const { app } = require('electron');
const { runMigrations } = require('./migrate');
const { installSync } = require('../backend/core/syncSchema');

let db;

function getDbPath() {
  if (app) {
    try {
      app.setName('el-moyaser');
    } catch (_) {}
    return path.join(app.getPath('userData'), 'el_moyaser.db');
  }
  const appDataDb = process.env.APPDATA ? path.join(process.env.APPDATA, 'el-moyaser', 'el_moyaser.db') : null;
  if (appDataDb && fs.existsSync(appDataDb)) {
    return appDataDb;
  }
  return path.join(__dirname, '..', 'el_moyaser.db');
}

function readSchema() {
  return fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
}

// Default shop_logo if missing, or refresh it when it is still the previous built-in logo
// (a logo uploaded by the shop is never replaced)
function ensureDefaultLogo(database) {
  try {
    const logoEntry = database.prepare("SELECT value FROM settings WHERE key = 'shop_logo'").get();
    const PREVIOUS_DEFAULT_LOGO_SHA1 = '5aca7994b15671544c324481d9f47ac9e2407eaf';
    const isPreviousDefault = !!(logoEntry && logoEntry.value &&
      require('crypto').createHash('sha1').update(logoEntry.value).digest('hex') === PREVIOUS_DEFAULT_LOGO_SHA1);
    if (!logoEntry || !logoEntry.value || isPreviousDefault) {
      const logoPath = path.join(__dirname, '..', 'src', 'assets', 'logo.png');
      if (fs.existsSync(logoPath)) {
        const logoData = 'data:image/png;base64,' + fs.readFileSync(logoPath).toString('base64');
        database.prepare("INSERT INTO settings (key, value, description) VALUES ('shop_logo', ?, 'شعار المحل') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(logoData);
        console.log('Default shop_logo set from assets/logo.png');
      }
    }
  } catch (e) {
    // non-fatal
  }
}

/**
 * Open (or create) a database and bring it to the current version:
 * schema + migrations shared with the phone app, then the sync columns and triggers.
 * Exported separately so tests can open several databases (one per simulated device).
 */
function openDatabase(dbPath, { verbose = null } = {}) {
  const database = new Database(dbPath, { verbose });
  database.pragma('journal_mode = WAL');
  database.pragma('foreign_keys = ON');
  database.pragma('synchronous = NORMAL');
  runMigrations(database, readSchema());
  ensureDefaultLogo(database);
  installSync(database);
  return database;
}

function initDatabase() {
  const dbPath = getDbPath();
  db = openDatabase(dbPath, { verbose: process.env.NODE_ENV === 'development' ? console.log : null });
  console.log('Database initialized at:', dbPath);
  return db;
}

function getDb() {
  if (!db) throw new Error('Database not initialized. Call initDatabase() first.');
  return db;
}

// Tests only: point every controller at another database (one per simulated device)
function useDb(database) {
  db = database;
}

function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

module.exports = { initDatabase, openDatabase, getDb, useDb, closeDb, getDbPath };
