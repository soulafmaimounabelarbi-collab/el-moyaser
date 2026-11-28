// Shown when the manager removed this phone from the desktop.
import React from 'react';
import { useApp } from '../state';
import { Screen, Card, T, Button, confirm } from '../ui';
import { getSyncClient } from '../services/sync';

const engine = require('../../../packages/core/src/syncEngine');

export default function Revoked() {
  const { t, refreshSync } = useApp();
  return (
    <Screen title={t('m.app_name')}>
      <Card>
        <T variant="title" style={{ marginBottom: 8 }}>{t('m.revoked_title')}</T>
        <T variant="muted" style={{ marginBottom: 16 }}>{t('m.revoked_body')}</T>
        <Button variant="danger" title={t('m.wipe_and_repair')} onPress={() => confirm(t('m.wipe_confirm'), async () => {
          const client = getSyncClient();
          engine.wipeSharedData(client.db);
          await client.leave();
          engine.setState(client.db, { revoked: 0 });
          refreshSync();
        })} />
      </Card>
    </Screen>
  );
}
