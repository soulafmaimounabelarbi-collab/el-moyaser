// First start: join the shop by scanning the QR code shown on the desktop
// (Devices & sync > Add a phone, after the manager signs in).
import React, { useState } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { useApp } from '../state';
import { Screen, Card, T, Input, Button, ScannerModal, showError, Segmented } from '../ui';
import { getSyncClient, startSync } from '../services/sync';
import { LANGUAGES, LANGUAGE_LABELS } from '../i18n';

export default function Pair() {
  const { t, refreshSync, refreshSettings, lang, setLanguage } = useApp();
  const [scan, setScan] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState(Constants.deviceName || (Platform.OS === 'ios' ? 'iPhone' : 'Android'));
  const [busy, setBusy] = useState(false);

  async function join(qrText) {
    if (!qrText) return;
    setBusy(true);
    try {
      await getSyncClient().claimPairing({ qrText, deviceName: name.trim() || 'Phone' });
      startSync();
      refreshSettings();
      refreshSync();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title={t('m.pair_title')}>
      <Segmented value={lang} onChange={setLanguage} options={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }))} />
      <Card>
        <T variant="h2" style={{ marginBottom: 6 }}>{t('m.pair_heading')}</T>
        <T variant="muted" style={{ marginBottom: 12 }}>{t('m.pair_steps')}</T>
        <Input label={t('m.device_name')} value={name} onChangeText={setName} />
        <Button big icon="📷" title={busy ? t('m.please_wait') : t('m.scan_qr')} disabled={busy} onPress={() => setScan(true)} />
      </Card>
      <Card>
        <T variant="muted" style={{ marginBottom: 8 }}>{t('m.pair_paste')}</T>
        <Input value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} multiline placeholder='{"t":"elmoyaser-pair",...}' />
        <Button title={t('m.connect')} variant="secondary" disabled={busy || !code.trim()} onPress={() => join(code.trim())} />
      </Card>
      <T variant="small">{t('m.pair_privacy')}</T>
      <ScannerModal visible={scan} types={['qr']} onClose={() => setScan(false)} onScanned={(data) => { setScan(false); join(data); }} />
    </Screen>
  );
}
