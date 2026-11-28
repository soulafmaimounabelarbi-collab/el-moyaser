// =============================================================================
// Phone sync service: same SyncClient as the desktop (packages/core).
// The device token is kept in the OS keychain/keystore (expo-secure-store).
// Sync runs every 20 s while the app is open, a couple of seconds after each
// change, and when the app comes back to the foreground. Offline, changes stay
// queued in the database and leave when the connection returns.
// =============================================================================
import { AppState, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { getDb } from '../db/database';

const { SyncClient } = require('../../../packages/core/src/syncClient');

const TOKEN_KEY = 'elmoyaser.sync.token';
let client = null;
let listeners = new Set();
let appStateSub = null;

function notify(status) {
  for (const l of listeners) {
    try { l(status); } catch (_) { /* a screen's listener never breaks sync */ }
  }
}

export function getSyncClient() {
  if (!client) {
    client = new SyncClient({
      db: getDb(),
      getToken: () => SecureStore.getItemAsync(TOKEN_KEY),
      setToken: (t) => (t ? SecureStore.setItemAsync(TOKEN_KEY, t) : SecureStore.deleteItemAsync(TOKEN_KEY)),
      fetchImpl: fetch,
      appVersion: Constants.expoConfig?.version || '1.0.0',
      platform: Platform.OS,
      onStatus: notify
    });
  }
  return client;
}

/** After a restore the database handle changes: rebuild the client on it. */
export function resetSyncClient() {
  if (client) client.stop();
  client = null;
}

export function startSync() {
  const c = getSyncClient();
  if (!c.isPaired()) return;
  c.start(20000);
  if (!appStateSub) {
    appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') c.nudge(300);
    });
  }
}

export function stopSync() {
  if (client) client.stop();
}

export function nudgeSync() {
  try { getSyncClient().nudge(1500); } catch (_) { /* not paired yet */ }
}

export function syncStatus() {
  return getSyncClient().status();
}

export function onSyncStatus(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function syncNow() {
  try { await getSyncClient().syncOnce(); } catch (_) { /* shown via status().lastError */ }
  return syncStatus();
}
