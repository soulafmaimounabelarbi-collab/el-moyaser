// Replaces shop-manager/database/db.js when the desktop controllers run on the phone
// (see metro.config.js). Controllers only call getDb().
import { getDb, closeAppDatabase } from './database';

export { getDb };
export function initDatabase() { return getDb(); }
export function closeDb() { closeAppDatabase(); }
export function getDbPath() { return getDb().raw.databasePath; }
