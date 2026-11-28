// This phone's sync: shop, device code, last sync, waiting changes, sync now.
// Managers also see every device of the shop and when each one last synced.
import React, { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useApp } from '../state';
import { Screen, Card, T, Row, Button, Badge, ListItem, fmtDate, showError, Section } from '../ui';
import { syncNow, getSyncClient } from '../services/sync';

export default function Devices() {
  const { t, theme, sync, refreshSync, user } = useApp();
  const [busy, setBusy] = useState(false);
  const [devices, setDevices] = useState(null);

  const loadDevices = useCallback(() => {
    if (user.role !== 'admin') return;
    getSyncClient().listDevices().then(setDevices).catch(() => setDevices(null));
  }, [user.role]);
  useFocusEffect(loadDevices);

  const s = sync || {};
  return (
    <Screen title={t('m.tile_devices')}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <T variant="h2">{s.shopName || ''}</T>
          <Badge text={s.lastError ? t('m.sync_offline') : t('m.sync_ok')} color={s.lastError ? theme.warning : theme.success} />
        </Row>
        <T variant="muted">{s.deviceName} · {t('m.device_code')}: {s.deviceCode}</T>
        <T variant="muted">{t('m.last_sync')}: {s.lastPullAt ? fmtDate(s.lastPullAt) : '—'}</T>
        <T variant="muted">{t('m.waiting_changes')}: {s.pending || 0}</T>
        {s.lastError ? <T variant="small" color={theme.warning} style={{ marginTop: 4 }}>{s.lastError}</T> : null}
        <T variant="small" style={{ marginTop: 8 }}>{t('m.offline_note')}</T>
        <Button title={busy ? t('m.please_wait') : t('m.sync_now')} disabled={busy} style={{ marginTop: 10 }} onPress={async () => {
          setBusy(true);
          try { await syncNow(); refreshSync(); loadDevices(); } catch (err) { showError(err); } finally { setBusy(false); }
        }} />
      </Card>
      {devices ? (
        <Section title={t('m.shop_devices')}>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {devices.map((d) => (
              <ListItem key={d.id} title={`${d.name} (${d.code})`} subtitle={`${d.platform || ''} · ${t('m.last_sync')}: ${d.last_pull_at ? fmtDate(d.last_pull_at) : '—'}`}
                right={d.revoked_at ? <Badge text={t('m.removed')} color={theme.danger} /> : (d.is_me ? <Badge text={t('m.this_phone')} color={theme.info} /> : null)} />
            ))}
          </Card>
          <T variant="small">{t('m.revoke_on_desktop')}</T>
        </Section>
      ) : null}
    </Screen>
  );
}
