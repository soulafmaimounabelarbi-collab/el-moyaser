// =============================================================================
// Backup and restore on the phone
//   Manual:  a copy of the database is written to the app's documents folder and
//            offered to the share sheet: Android -> Files / Google Drive / USB,
//            iOS -> "Save to Files" (On My iPhone or iCloud Drive).
//   Auto:    daily or weekly, checked when the app opens or comes back to the
//            foreground (phones do not let apps run reliably in the background).
//            The last 10 automatic copies are kept.
//   Restore: pick a backup file; the current data is first saved as a safety copy.
//            This device keeps its own identity (shop, device code), so numbering
//            stays unique and sync continues.
// =============================================================================
import * as DocumentPicker from 'expo-document-picker';
import { Buffer } from 'buffer';
import { getDb, closeAppDatabase, openAppDatabase, databasePath } from '../db/database';
import { File, documentsDir } from './files';
import { shareFile } from './messaging';
import { settingsMap, api } from './api';
import { resetSyncClient, startSync } from './sync';

const engine = require('../../../packages/core/src/syncEngine');

const KEEP_AUTO = 10;
const toUri = (p) => (String(p).startsWith('file://') ? p : `file://${p}`);

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function logBackup(type, file, status, error) {
  try {
    getDb().prepare('INSERT INTO backup_log (backup_type, file_path, file_size, status, error_message) VALUES (?, ?, ?, ?, ?)')
      .run(type, file ? file.uri : '', file && file.exists ? file.size : null, status, error || null);
  } catch (_) { /* the log is informative only */ }
}

export function createBackup(type = 'manual') {
  const dir = documentsDir('backups');
  const file = new File(dir, `el_moyaser_${type}_${stamp()}.db`);
  try {
    const bytes = getDb().raw.serializeSync();
    file.create();
    file.write(bytes);
    logBackup(type, file, 'success');
    if (type === 'auto') pruneAuto(dir);
    return file.uri;
  } catch (err) {
    logBackup(type, file, 'failed', String(err.message || err));
    throw err;
  }
}

function pruneAuto(dir) {
  const autos = dir.list().filter((f) => f instanceof File && /_auto_/.test(f.name)).sort((a, b) => (a.name < b.name ? 1 : -1));
  autos.slice(KEEP_AUTO).forEach((f) => { try { f.delete(); } catch (_) {} });
}

export function listBackups() {
  const dir = documentsDir('backups');
  return dir.list().filter((f) => f instanceof File && f.name.endsWith('.db'))
    .map((f) => ({ uri: f.uri, name: f.name, size: f.size }))
    .sort((a, b) => (a.name < b.name ? 1 : -1));
}

export async function shareBackup(uri) {
  await shareFile(uri, 'application/octet-stream', 'El Moyaser backup');
}

export function deleteBackup(uri) {
  new File(uri).delete();
}

/** Called at start and on resume: makes the automatic backup when it is due. */
export function autoBackupIfDue() {
  const s = settingsMap();
  const freq = s.backup_frequency || 'daily';
  if (freq === 'disabled') return null;
  const last = Date.parse(s.backup_last_run || '') || 0;
  const every = (freq === 'weekly' ? 7 : 1) * 24 * 3600 * 1000;
  if (Date.now() - last < every) return null;
  const uri = createBackup('auto');
  api.settings.set({ key: 'backup_last_run', value: new Date().toISOString() });
  return uri;
}

export async function pickBackupFile() {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (res.canceled || !res.assets || !res.assets.length) return null;
  return res.assets[0];
}

/** Replace the local database with a backup file (after a safety copy). */
export function restoreFromFile(uri) {
  const src = new File(uri);
  const head = Buffer.from(src.bytesSync().slice(0, 16)).toString('latin1');
  if (!head.startsWith('SQLite format 3')) throw new Error('هذا الملف ليس نسخة احتياطية صالحة');

  const current = engine.getState(getDb());
  const safety = createBackup('before_restore');

  const target = databasePath();
  closeAppDatabase();
  for (const suffix of ['-wal', '-shm']) {
    const f = new File(toUri(target + suffix));
    if (f.exists) f.delete();
  }
  const dest = new File(toUri(target));
  if (dest.exists) dest.delete();
  src.copy(dest);

  const db = openAppDatabase();
  const restored = engine.getState(db);
  if (current.shop_id && restored.shop_id && restored.shop_id !== current.shop_id) {
    // A backup of another shop must not be merged into this one: put the old data back
    closeAppDatabase();
    new File(toUri(target)).delete();
    new File(safety).copy(new File(toUri(target)));
    openAppDatabase();
    throw new Error('هذه النسخة تخص محلاً آخر');
  }
  // Keep this device's identity so its document numbers stay unique; download everything again
  engine.setState(db, {
    device_code: current.device_code, device_id: current.device_id, device_name: current.device_name,
    shop_id: current.shop_id, shop_name: current.shop_name, server_url: current.server_url,
    role: current.role, cursor: 0, revoked: current.revoked, applying: 0
  });
  resetSyncClient();
  startSync();
  return { safety };
}
