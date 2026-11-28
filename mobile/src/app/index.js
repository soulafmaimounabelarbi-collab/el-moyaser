// Home: a search bar and large buttons (replaces the desktop's F2/F3/F4/F7/F9 shortcuts).
// Only the screens this account may see are shown.
import React, { useMemo, useState } from 'react';
import { View, Pressable, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '../state';
import { Screen, SearchBar, ListItem, T, Row, Button, Badge, fmtMoney, ScannerModal } from '../ui';
import { api } from '../services/api';

// [route, page permission, icon, label key]
const TILES = [
  ['/pos', 'pos', '🛒', 'm.tile_pos'],
  ['/repairs', 'repairs', '🔧', 'm.tile_repairs'],
  ['/inventory', 'inventory', '📦', 'm.tile_inventory'],
  ['/cash', 'cash', '💵', 'm.tile_cash'],
  ['/reports', 'reports', '📊', 'm.tile_reports'],
  ['/dashboard', 'dashboard', '🏠', 'm.tile_dashboard'],
  ['/customers', 'customers', '👥', 'm.tile_customers'],
  ['/debts', 'debts', '📒', 'm.tile_debts'],
  ['/exchanges', 'exchanges', '🔁', 'm.tile_exchanges'],
  ['/suppliers', 'suppliers', '🚚', 'm.tile_suppliers'],
  ['/inventory/movements', 'inventory_movements', '📜', 'm.tile_movements'],
  ['/inventory/import', 'inventory', '📥', 'm.tile_import'],
  ['/inventory/invoice', 'inventory', '🧾', 'm.tile_supplier_invoice'],
  ['/zakat', 'zakat', '🌙', 'm.tile_zakat'],
  ['/users', 'users', '🔐', 'm.tile_users'],
  ['/settings', 'settings', '⚙️', 'm.tile_settings'],
  ['/backup', 'backup', '💾', 'm.tile_backup'],
  ['/devices', null, '📱', 'm.tile_devices']
];

function Tile({ icon, label, onPress, theme }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      style={({ pressed }) => ({ width: '31%', aspectRatio: 1, backgroundColor: pressed ? theme.surfaceAlt : theme.surface, borderRadius: 16,
        borderWidth: 1, borderColor: theme.border, alignItems: 'center', justifyContent: 'center', padding: 6 })}>
      <Text style={{ fontSize: 34 }}>{icon}</Text>
      <Text style={{ color: theme.text, fontWeight: '700', marginTop: 6, textAlign: 'center' }} numberOfLines={2}>{label}</Text>
    </Pressable>
  );
}

export default function Home() {
  const { t, theme, user, canSee, logout, sync, currency } = useApp();
  const router = useRouter();
  const [q, setQ] = useState('');
  const [scan, setScan] = useState(false);

  const results = useMemo(() => {
    const s = q.trim();
    if (s.length < 2) return [];
    const out = [];
    if (canSee('pos') || canSee('inventory')) {
      for (const p of api.pos.searchProducts({ query: s }).slice(0, 8)) {
        out.push({ key: `p${p.id}`, title: p.name_ar, sub: `${p.barcode || ''} · ${t('m.stock')}: ${p.quantity}`, right: fmtMoney(p.selling_price, currency), go: `/inventory/${p.id}` });
      }
    }
    if (canSee('customers')) {
      for (const c of api.pos.getCustomers({ search: s }).slice(0, 6)) {
        out.push({ key: `c${c.id}`, title: `👤 ${c.full_name}`, sub: c.phone || '', right: c.total_debt > 0 ? fmtMoney(c.total_debt, currency) : '', go: `/customers/${c.id}` });
      }
    }
    if (canSee('repairs')) {
      for (const r of api.repair.getRepairs({ search: s, limit: 6 })) {
        out.push({ key: `r${r.id}`, title: `🔧 ${r.ticket_number}`, sub: `${r.customer_name || ''} · ${r.device_type || ''}`, right: '', go: `/repairs/${r.id}` });
      }
    }
    return out;
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const tiles = TILES.filter(([, page]) => page === null || canSee(page));
  const syncBadge = sync && sync.paired
    ? (sync.lastError ? <Badge text={t('m.sync_offline')} color={theme.warning} /> : <Badge text={sync.pending ? t('m.sync_pending', { n: sync.pending }) : t('m.sync_ok')} color={sync.pending ? theme.info : theme.success} />)
    : null;

  return (
    <Screen title={t('m.app_name')} headerRight={() => <Button title={t('m.logout')} small variant="secondary" onPress={logout} />}>
      <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <View>
          <T variant="h2">{user ? user.full_name : ''}</T>
          <T variant="muted">{user ? t(`m.role_${user.role}`) : ''}</T>
        </View>
        {syncBadge}
      </Row>
      <SearchBar value={q} onChangeText={setQ} placeholder={t('m.home_search')} onScan={() => setScan(true)} />
      {results.length ? (
        <View style={{ borderRadius: 12, overflow: 'hidden', marginBottom: 12, borderWidth: 1, borderColor: theme.border }}>
          {results.map((r) => <ListItem key={r.key} title={r.title} subtitle={r.sub} right={r.right} onPress={() => router.push(r.go)} />)}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-start' }}>
        {tiles.map(([route, , icon, label]) => (
          <Tile key={route} icon={icon} label={t(label)} theme={theme} onPress={() => router.push(route)} />
        ))}
      </View>
      <ScannerModal visible={scan} onClose={() => setScan(false)} onScanned={(code) => { setScan(false); setQ(code); }} />
    </Screen>
  );
}
