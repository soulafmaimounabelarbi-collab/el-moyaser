// Settings. Shop settings (name, logo, paper, tax, currency, default customer language...) are
// shared with every device; printer, SMS mode, language and theme belong to this phone only.
import React, { useState } from 'react';
import { Image, Platform, Switch } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useApp } from '../state';
import { Screen, Card, T, Row, Button, Input, NumberInput, Segmented, ListItem, PickerModal, showError, notify, confirm, Section } from '../ui';
import { api } from '../services/api';
import { LANGUAGES, LANGUAGE_LABELS } from '../i18n';
import { availablePrinterTypes, listBluetoothPrinters, discoverStarPrinters, printerConfig, savePrinter, testPrinter } from '../services/print/printers';
import { directSmsAvailable } from '../services/messaging';

const SHARED = ['shop_name', 'shop_address', 'shop_phone', 'shop_email', 'shop_tax_number', 'shop_logo', 'receipt_paper_size', 'receipt_footer',
  'tax_rate', 'currency_code', 'currency_symbol', 'default_message_language', 'low_stock_threshold', 'expiring_days_threshold', 'repair_default_payment_terms',
  'zakat_nisab_gold', 'gold_price_per_gram', 'default_language', 'default_theme'];
const TERMS = ['on_delivery', 'advance_balance', 'full_upfront', 'installments', 'credit', 'custom'];
const CURRENCIES = { DZD: 'د.ج', EUR: '€', USD: '$', MAD: 'د.م', TND: 'د.ت' };

export default function Settings() {
  const { t, settings, refreshSettings, lang, setLanguage, themePref, setTheme, user } = useApp();
  const [f, setF] = useState(() => Object.fromEntries(SHARED.map((k) => [k, settings[k] ?? ''])));
  const [printer, setPrinter] = useState(printerConfig());
  const [devices, setDevices] = useState(null);
  const [sms, setSms] = useState(settings.sms_direct_android === '1');
  const [backupFreq, setBackupFreq] = useState(settings.backup_frequency || 'daily');
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const canEditShop = user.role === 'admin';

  function save() {
    try {
      const shared = canEditShop ? f : {};
      api.settings.set({ settings: { ...shared, sms_direct_android: sms ? '1' : '0', backup_frequency: backupFreq } });
      refreshSettings();
      notify(t('m.saved'));
    } catch (err) { showError(err); }
  }

  function resetDefaults() {
    confirm(t('settings_confirm_reset_all'), () => {
      try {
        api.settings.resetDefaults();
        refreshSettings();
        const fresh = Object.fromEntries(api.settings.getAll().map((x) => [x.key, x.value]));
        setF(Object.fromEntries(SHARED.map((k) => [k, fresh[k] ?? ''])));
        notify(t('settings_reset_success'));
      } catch (err) { showError(err); }
    });
  }

  async function pickLogo() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.5, base64: true, allowsEditing: true });
    if (!res.canceled && res.assets) set('shop_logo')(`data:image/jpeg;base64,${res.assets[0].base64}`);
  }

  async function findPrinters(type) {
    try {
      setDevices({ type, list: type === 'escpos' ? await listBluetoothPrinters() : await discoverStarPrinters() });
    } catch (err) { showError(err); }
  }

  return (
    <Screen title={t('m.tile_settings')}>
      <Section title={t('m.this_phone')}>
        <Card>
          <T variant="muted">{t('m.interface_language')}</T>
          <Segmented value={lang} onChange={setLanguage} options={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }))} />
          <T variant="muted">{t('m.theme')}</T>
          <Segmented value={themePref} onChange={setTheme} options={[{ value: 'system', label: t('m.theme_system') }, { value: 'light', label: t('m.theme_light') }, { value: 'dark', label: t('m.theme_dark') }]} />
          <T variant="muted">{t('m.printer')}</T>
          <Segmented value={printer.type} onChange={(type) => setPrinter({ ...printer, type })}
            options={availablePrinterTypes().map((p) => ({ value: p, label: t(`m.printer_${p}`) }))} />
          {printer.type !== 'system' ? (
            <ListItem title={printer.name || t('m.choose_printer')} subtitle={printer.address} right="›" onPress={() => findPrinters(printer.type)} />
          ) : <T variant="small">{Platform.OS === 'ios' ? t('m.printer_airprint_hint') : t('m.printer_system_hint')}</T>}
          <Row style={{ marginTop: 8 }}>
            <Button small variant="secondary" title={t('m.save_printer')} onPress={() => { savePrinter(printer); refreshSettings(); notify(t('m.saved')); }} />
            <Button small variant="secondary" title={t('m.test_print')} onPress={() => testPrinter().catch(showError)} />
          </Row>
          {Platform.OS === 'android' ? (
            <Row style={{ justifyContent: 'space-between', marginTop: 12 }}>
              <T style={{ flex: 1 }}>{t('m.sms_direct')}</T>
              <Switch value={sms} disabled={!directSmsAvailable()} onValueChange={setSms} />
            </Row>
          ) : <T variant="small" style={{ marginTop: 12 }}>{t('m.sms_ios_hint')}</T>}
          <T variant="muted" style={{ marginTop: 12 }}>{t('m.auto_backup')}</T>
          <Segmented value={backupFreq} onChange={setBackupFreq} options={['daily', 'weekly', 'disabled'].map((v) => ({ value: v, label: t(`m.backup_${v}`) }))} />
        </Card>
      </Section>

      <Section title={t('m.shop_settings')}>
        <Card>
          {!canEditShop ? <T variant="small" style={{ marginBottom: 8 }}>{t('m.manager_only')}</T> : null}
          <Input editable={canEditShop} label={t('m.shop_name')} value={f.shop_name} onChangeText={set('shop_name')} />
          <Input editable={canEditShop} label={t('m.address')} value={f.shop_address} onChangeText={set('shop_address')} />
          <Input editable={canEditShop} label={t('shop_email')} value={f.shop_email} onChangeText={set('shop_email')} keyboardType="email-address" autoCapitalize="none" />
          <Row>
            <Input editable={canEditShop} label={t('m.phone')} value={f.shop_phone} onChangeText={set('shop_phone')} style={{ flex: 1 }} />
            <Input editable={canEditShop} label="NIF / RC" value={f.shop_tax_number} onChangeText={set('shop_tax_number')} style={{ flex: 1 }} />
          </Row>
          <Row style={{ marginBottom: 10 }}>
            {f.shop_logo && String(f.shop_logo).startsWith('data:image') ? <Image source={{ uri: f.shop_logo }} style={{ width: 56, height: 56, borderRadius: 8 }} /> : null}
            {canEditShop ? <Button small variant="secondary" title={t('m.change_logo')} onPress={pickLogo} /> : null}
            {canEditShop && f.shop_logo ? <Button small variant="danger" title={t('delete')} onPress={() => set('shop_logo')('')} /> : null}
          </Row>
          <T variant="muted">{t('m.paper_size')}</T>
          <Segmented value={f.receipt_paper_size || '80mm'} onChange={canEditShop ? set('receipt_paper_size') : () => {}} options={['80mm', 'A5', 'A4'].map((p) => ({ value: p, label: p }))} />
          <Row>
            <NumberInput editable={canEditShop} label={t('m.tax_rate')} value={f.tax_rate} onChange={set('tax_rate')} style={{ flex: 1 }} />
            <NumberInput editable={canEditShop} label={t('m.low_stock_threshold')} value={f.low_stock_threshold} onChange={set('low_stock_threshold')} style={{ flex: 1 }} />
          </Row>
          <Row>
            <NumberInput editable={canEditShop} label={t('expiring_days_label')} value={f.expiring_days_threshold} onChange={set('expiring_days_threshold')} style={{ flex: 1 }} />
          </Row>
          <Row>
            <NumberInput editable={canEditShop} label={t('gold_price_per_g')} value={f.gold_price_per_gram} onChange={set('gold_price_per_gram')} style={{ flex: 1 }} />
            <NumberInput editable={canEditShop} label={t('nisab_gold_g')} value={f.zakat_nisab_gold} onChange={set('zakat_nisab_gold')} style={{ flex: 1 }} />
          </Row>
          <T variant="muted">{t('rpx_pt_title')}</T>
          <Segmented value={f.repair_default_payment_terms || 'on_delivery'} onChange={canEditShop ? set('repair_default_payment_terms') : () => {}} options={TERMS.map((x) => ({ value: x, label: t(`rpx_pt_${x}`) }))} />
          <T variant="muted">{t('m.currency')}</T>
          <Segmented value={f.currency_code || 'DZD'} onChange={canEditShop ? (c) => setF((x) => ({ ...x, currency_code: c, currency_symbol: CURRENCIES[c] })) : () => {}}
            options={Object.keys(CURRENCIES).map((c) => ({ value: c, label: c }))} />
          <Input editable={canEditShop} label={t('m.currency_symbol')} value={f.currency_symbol} onChangeText={set('currency_symbol')} />
          <T variant="muted">{t('m.default_message_language')}</T>
          <Segmented value={f.default_message_language || 'ar'} onChange={canEditShop ? set('default_message_language') : () => {}} options={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }))} />
          <Input editable={canEditShop} label={t('m.receipt_footer')} value={f.receipt_footer} onChangeText={set('receipt_footer')} />
          <T variant="small">{t('m.whatsapp_hint')}</T>
        </Card>
      </Section>
      <Button big title={t('m.save')} onPress={save} />
      {canEditShop ? <Button variant="outline" title={t('btn_reset_defaults')} onPress={resetDefaults} style={{ marginTop: 10 }} /> : null}

      <PickerModal visible={!!devices} title={t('m.choose_printer')} items={devices ? devices.list : []} renderLabel={(d) => d.name} renderSub={(d) => d.address}
        onClose={() => setDevices(null)} onPick={(d) => { setPrinter({ ...printer, address: d.address, name: d.name }); setDevices(null); }} />
    </Screen>
  );
}
