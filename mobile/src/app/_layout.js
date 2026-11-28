// Root layout: app state, the sign-in / pairing gate, and the off-screen receipt renderer.
import React, { useEffect } from 'react';
import { AppState, View, Text } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppProvider, useApp } from '../state';
import PrintHost from '../services/print/PrintHost';
import { autoBackupIfDue } from '../services/backup';
import { Loading } from '../ui';

const OPEN_ROUTES = ['pair', 'login', 'revoked'];
// First route segment -> permission page (same keys as the desktop sidebar)
const ROUTE_PAGE = {
  pos: 'pos', repairs: 'repairs', inventory: 'inventory', cash: 'cash', reports: 'reports', dashboard: 'dashboard',
  customers: 'customers', debts: 'debts', exchanges: 'exchanges', suppliers: 'suppliers', zakat: 'zakat',
  users: 'users', settings: 'settings', backup: 'backup'
};

function Gate() {
  const { ready, startError, user, sync, theme, t, canSee } = useApp();
  const router = useRouter();
  const segments = useSegments();

  useEffect(() => {
    if (!ready) return;
    const first = segments[0] || '';
    let target = null;
    if (sync && sync.revoked) target = '/revoked';
    else if (!sync || !sync.paired) target = '/pair';
    else if (!user) target = '/login';
    if (target && `/${first}` !== target) router.replace(target);
    else if (!target && OPEN_ROUTES.includes(first)) router.replace('/');
    else if (!target && user) {
      // Screens follow the account's permissions on every device, whatever the way in
      const page = first === 'inventory' && segments[1] === 'movements' ? 'inventory_movements' : (ROUTE_PAGE[first] || null);
      if (page && !canSee(page)) router.replace('/');
    }
  }, [ready, user, sync && sync.paired, sync && sync.revoked, segments[0], segments[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  // Automatic backup when due (app opened or brought back)
  useEffect(() => {
    if (!ready) return undefined;
    try { autoBackupIfDue(); } catch (_) { /* reported in the Backup screen log */ }
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') { try { autoBackupIfDue(); } catch (_) {} }
    });
    return () => sub.remove();
  }, [ready]);

  if (startError) {
    return (
      <View style={{ flex: 1, padding: 24, justifyContent: 'center', backgroundColor: '#fff' }}>
        <Text style={{ fontSize: 18, fontWeight: '700', marginBottom: 8 }}>El Moyaser</Text>
        <Text selectable>{String(startError.message || startError)}</Text>
      </View>
    );
  }
  if (!ready) return <Loading />;

  return (
    <>
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: theme.surface },
          headerTintColor: theme.text,
          contentStyle: { backgroundColor: theme.bg },
          headerTitleStyle: { fontWeight: '700' }
        }}
      >
        <Stack.Screen name="index" options={{ title: t('m.app_name') }} />
        <Stack.Screen name="pair" options={{ title: t('m.pair_title'), headerBackVisible: false }} />
        <Stack.Screen name="login" options={{ title: t('m.login_title'), headerBackVisible: false }} />
        <Stack.Screen name="revoked" options={{ title: t('m.app_name'), headerBackVisible: false }} />
      </Stack>
      <PrintHost />
    </>
  );
}

export default function RootLayout() {
  return (
    <AppProvider>
      <Gate />
    </AppProvider>
  );
}
