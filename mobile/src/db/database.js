// =============================================================================
// The phone's local database. Same schema, same migrations, same sync triggers
// as the desktop (shop-manager/database/migrate.js and packages/core run
// unchanged). The file lives in the app's private data folder, which app
// updates never touch.
// =============================================================================
import * as SQLite from 'expo-sqlite';
const { wrapDatabase } = require('./expoAdapter');
import SCHEMA_SQL from '../generated/schema';

const { runMigrations } = require('../../../shop-manager/database/migrate');
const { installSync } = require('../../../packages/core/src/syncSchema');

export const DB_NAME = 'el_moyaser.db';

let db = null;

export function openAppDatabase() {
  if (db && db.open) return db;
  const expoDb = SQLite.openDatabaseSync(DB_NAME);
  db = wrapDatabase(expoDb);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  runMigrations(db, SCHEMA_SQL);
  installSync(db);
  return db;
}

export function getDb() {
  if (!db || !db.open) return openAppDatabase();
  return db;
}

export function databasePath() {
  return getDb().raw.databasePath;
}

/** Close before replacing the file (restore), then call openAppDatabase() again. */
export function closeAppDatabase() {
  if (db && db.open) db.close();
  db = null;
}
