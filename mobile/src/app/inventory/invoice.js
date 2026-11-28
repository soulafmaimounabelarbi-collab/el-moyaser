// Supplier invoice: photograph it, let AI (on your server) read the lines, review and correct
// every line, then save: stock goes in and a purchase is recorded for the supplier.
// No internet: type the lines by hand (the same review screen).
import React, { useState } from 'react';
import { View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import { useApp } from '../../state';
import { Screen, Card, T, Row, Button, Input, NumberInput, ListItem, PickerModal, showError, notify, confirm, fmtMoney } from '../../ui';
import { api } from '../../services/api';
import { readInvoicePhoto } from '../../services/invoiceAi';

let k = 0;
const blank = () => ({ key: ++k, name_ar: '', barcode: '', quantity: '1', purchase_price: '', selling_price: '' });

export default function SupplierInvoice() {
  const { t, user, currency } = useApp();
  const [lines, setLines] = useState([]);
  const [number, setNumber] = useState('');
  const { supplierId } = useLocalSearchParams();
  const [supplier, setSupplier] = useState(() => (supplierId ? api.debt.getSuppliers({}).find((s) => s.id === Number(supplierId)) || null : null));
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState(false);

  async function photo(fromCamera) {
    try {
      const perm = fromCamera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return;
      const opts = { mediaTypes: ['images'], quality: 0.6, base64: true };
      const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (res.canceled || !res.assets) return;
      setBusy(true);
      const out = await readInvoicePhoto({ base64: res.assets[0].base64, mimeType: 'image/jpeg' });
      setNumber(out.invoice_number || '');
      if (out.supplier_name) {
        const s = api.debt.getSuppliers({ search: out.supplier_name })[0];
        if (s) setSupplier(s);
      }
      setLines(out.lines.map((l) => ({
        key: ++k, name_ar: l.name, barcode: l.barcode || '', quantity: String(l.quantity), purchase_price: String(l.unit_price), selling_price: ''
      })));
      notify(t('m.invoice_read', { n: out.lines.length }));
    } catch (err) {
      showError(err);
    } finally { setBusy(false); }
  }

  const setLine = (key, field) => (v) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, [field]: v } : l)));
  const total = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.purchase_price) || 0), 0);

  function save() {
    const items = lines.filter((l) => l.name_ar.trim() && Number(l.quantity) > 0).map((l) => ({
      name_ar: l.name_ar.trim(), barcode: l.barcode.trim() || undefined, quantity: Number(l.quantity),
      purchase_price: Number(l.purchase_price) || 0, selling_price: Number(l.selling_price) || undefined
    }));
    if (!items.length) return;
    confirm(t('m.invoice_save_confirm', { n: items.length, total: fmtMoney(total, currency) }), () => {
      try {
        api.inventory.importFromInvoiceOrQR({ supplier_id: supplier ? supplier.id : null, invoice_number: number || null, items, user_id: user.id });
        notify(t('m.saved'));
        setLines([]); setNumber(''); setSupplier(null);
      } catch (err) { showError(err); }
    }, { destructive: false });
  }

  return (
    <Screen title={t('m.tile_supplier_invoice')}>
      <Card>
        <T variant="muted" style={{ marginBottom: 10 }}>{t('m.invoice_hint')}</T>
        <Row>
          <Button icon="📷" title={busy ? t('m.please_wait') : t('m.take_photo')} disabled={busy} style={{ flex: 1 }} onPress={() => photo(true)} />
          <Button icon="🖼️" variant="secondary" title={t('m.gallery')} disabled={busy} onPress={() => photo(false)} />
        </Row>
      </Card>
      <Card>
        <ListItem title={supplier ? supplier.company_name : t('m.choose_supplier')} subtitle={t('m.supplier')} right="›" onPress={() => setPick(true)} />
        <Input label={t('m.invoice_number')} value={number} onChangeText={setNumber} style={{ marginTop: 10 }} />
      </Card>
      {lines.map((l, i) => (
        <Card key={l.key}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T variant="muted">#{i + 1}</T>
            <Button small variant="secondary" title="✕" onPress={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} />
          </Row>
          <Input label={t('m.name')} value={l.name_ar} onChangeText={setLine(l.key, 'name_ar')} />
          <Input label={t('m.barcode')} value={l.barcode} onChangeText={setLine(l.key, 'barcode')} />
          <Row>
            <NumberInput label={t('m.quantity')} value={l.quantity} onChange={setLine(l.key, 'quantity')} style={{ flex: 1 }} />
            <NumberInput label={t('m.purchase_price')} value={l.purchase_price} onChange={setLine(l.key, 'purchase_price')} style={{ flex: 1 }} />
            <NumberInput label={t('m.selling_price')} value={l.selling_price} onChange={setLine(l.key, 'selling_price')} style={{ flex: 1 }} />
          </Row>
        </Card>
      ))}
      <View style={{ gap: 8 }}>
        <Button variant="outline" title={t('m.add_line')} onPress={() => setLines((ls) => [...ls, blank()])} />
        {lines.length ? <Button big title={`${t('m.save')} · ${fmtMoney(total, currency)}`} onPress={save} /> : null}
      </View>
      <PickerModal visible={pick} title={t('m.choose_supplier')} items={pick ? api.debt.getSuppliers({}) : []} renderLabel={(s) => s.company_name} renderSub={(s) => s.phone || ''}
        onClose={() => setPick(false)} onPick={(s) => { setSupplier(s); setPick(false); }} />
    </Screen>
  );
}
