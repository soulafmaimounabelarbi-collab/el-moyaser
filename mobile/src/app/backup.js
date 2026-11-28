// Backup: automatic (daily / weekly, set in Settings), manual copy shared to Files / Drive /
// iCloud Drive, and restore from a file (after confirming; a safety copy is made first).
import React, { useCallback, useState } from 'react';
import { Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useApp } from '../state';
import { Screen, Card, T, Button, ListItem, Row, showError, notify, confirm, Section } from '../ui';
import { createBackup, listBackups, shareBackup, deleteBackup, pickBackupFile, restoreFromFile } from '../services/backup';

export default function Backup() {
  const { t, settings, refreshSettings, refreshSync } = useApp();
  const [list, setList] = useState([]);
  const load = useCallback(() => { try { setList(listBackups()); } catch (_) { setList([]); } }, []);
  useFocusEffect(load);
  const size = (b) => (b ? `${(b / 1024 / 1024).toFixed(2)} MB` : '');

  async function manual() {
    try {
      const uri = createBackup('manual');
      load();
      await shareBackup(uri);
    } catch (err) { showError(err); }
  }

  async function restore() {
    try {
      const file = await pickBackupFile();
      if (!file) return;
      confirm(t('m.restore_confirm', { name: file.name }), () => {
        try {
          restoreFromFile(file.uri);
          refreshSettings(); refreshSync(); load();
          notify(t('m.restore_done'));
        } catch (err) { showError(err); }
      });
    } catch (err) { showError(err); }
  }

  return (
    <Screen title={t('m.tile_backup')} onRefresh={load}>
      <Card>
        <T variant="muted" style={{ marginBottom: 6 }}>{Platform.OS === 'ios' ? t('m.backup_hint_ios') : t('m.backup_hint_android')}</T>
        <T variant="small" style={{ marginBottom: 10 }}>{t('m.auto_backup')}: {t(`m.backup_${settings.backup_frequency || 'daily'}`)} · {t('m.last_auto')}: {settings.backup_last_run ? settings.backup_last_run.slice(0, 16).replace('T', ' ') : '—'}</T>
        <Button big icon="💾" title={t('m.backup_now')} onPress={manual} style={{ marginBottom: 8 }} />
        <Button icon="↩️" variant="outline" title={t('m.restore_from_file')} onPress={restore} />
      </Card>
      <Section title={t('m.backups_on_phone')}>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {list.map((b) => (
            <ListItem key={b.uri} title={b.name} subtitle={size(b.size)}
              right={<Row gap={4}>
                <Button small variant="secondary" title={t('m.share')} onPress={() => shareBackup(b.uri).catch(showError)} />
                <Button small variant="secondary" title="✕" onPress={() => confirm(t('m.delete_backup_confirm', { name: b.name }), () => { try { deleteBackup(b.uri); load(); } catch (err) { showError(err); } })} />
              </Row>} />
          ))}
        </Card>
      </Section>
      <T variant="small">{t('m.backup_sync_note')}</T>
    </Screen>
  );
}
