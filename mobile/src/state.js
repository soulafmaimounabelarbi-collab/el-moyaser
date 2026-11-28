// App-wide state: database ready, pairing, signed-in account, language, theme, settings.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { openAppDatabase } from './db/database';
import { api, settingsMap } from './services/api';
import { getSyncClient, startSync, onSyncStatus, stopSync } from './services/sync';
import { initLanguage, setLanguage as applyLanguage, getLanguage, t as translate } from './i18n';
import { themes } from './theme';

const { canSee: canSeePage } = require('../../packages/core/src/permissions');

const PREF_LANG = 'elmoyaser.pref.language';
const PREF_THEME = 'elmoyaser.pref.theme';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const system = useColorScheme();
  const [ready, setReady] = useState(false);
  const [startError, setStartError] = useState(null);
  const [user, setUser] = useState(null);
  const [lang, setLang] = useState('ar');
  const [themePref, setThemePref] = useState('system');
  const [settings, setSettings] = useState({});
  const [sync, setSync] = useState(null);

  useEffect(() => {
    try {
      openAppDatabase();
      const savedLang = SecureStore.getItem(PREF_LANG) || 'ar';
      initLanguage(savedLang);
      setLang(getLanguage());
      setThemePref(SecureStore.getItem(PREF_THEME) || 'system');
      setSettings(settingsMap());
      const client = getSyncClient();
      setSync(client.status());
      if (client.isPaired()) startSync();
      setReady(true);
    } catch (err) {
      setStartError(err);
    }
    const off = onSyncStatus((s) => {
      setSync(s);
      // Accounts, permissions and shop settings may have changed on another device
      setSettings(settingsMap());
    });
    return () => { off(); stopSync(); };
  }, []);

  const refreshSettings = useCallback(() => setSettings(settingsMap()), []);
  const refreshSync = useCallback(() => setSync(getSyncClient().status()), []);

  const login = useCallback((username, password) => {
    const res = api.auth.login({ username, password });
    if (res && res.success) setUser(res.user);
    return res;
  }, []);

  const logout = useCallback(() => {
    api.auth.logout({});
    setUser(null);
  }, []);

  // Permissions follow the account: re-read it after each sync (the manager may change them)
  useEffect(() => {
    if (!user || !sync) return;
    const fresh = api.auth.getUsers().find((u) => u.id === user.id);
    if (!fresh || !fresh.is_active) { setUser(null); return; }
    if (JSON.stringify(fresh.permissions) !== JSON.stringify(user.permissions) || fresh.role !== user.role) {
      setUser({ ...user, role: fresh.role, permissions: fresh.permissions });
    }
  }, [sync && sync.lastPullAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const setLanguage = useCallback(async (l) => {
    SecureStore.setItem(PREF_LANG, l);
    setLang(l);
    await applyLanguage(l);
  }, []);

  const setTheme = useCallback((name) => {
    SecureStore.setItem(PREF_THEME, name);
    setThemePref(name);
  }, []);

  const themeName = themePref === 'system' ? (system === 'dark' ? 'dark' : 'light') : themePref;
  const value = useMemo(() => ({
    ready, startError, user, login, logout, lang, setLanguage, themePref, setTheme,
    theme: themes[themeName], settings, refreshSettings, sync, refreshSync,
    canSee: (page) => canSeePage(user, page),
    t: translate,
    currency: settings.currency_symbol || 'د.ج'
  }), [ready, startError, user, login, logout, lang, setLanguage, themePref, setTheme, themeName, settings, refreshSettings, sync, refreshSync]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  return useContext(AppContext);
}
