// Product — same form as the desktop: names (AR / FR / EN), barcode (scan / generate), category,
// supplier, packaging (piece / carton / pallet), prices per piece, quantity, minimum, unit,
// expiry (with expired / expiring notice and "record expired quantity as a loss"), spare part,
// used item, notes. New product: warns when the barcode or name already exists and offers to add
// the quantity to it instead. Existing product: add stock, write off, barcode label, movements, delete.
import React, { useEffect, useMemo, useState } from 'react';
import { View, Switch } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '../../state';
import {
  Screen, Card, T, Input, NumberInput, Button, Row, ListItem, PickerModal, ScannerModal, Dialog,
  showError, notify, confirm, fmtDate, fmtMoney, Section
} from '../../ui';
import { api } from '../../services/api';
import { trData } from '../../i18n';
import { productName } from './index';
import { Packaging, AddStockDialog, WriteOffDialog, BarcodeLabelDialog } from '../../components/InventoryDialogs';

const EMPTY = {
  name_ar: '', name_fr: '', name_en: '', barcode: '', category_id: null, supplier_id: null, purchase_price: '', selling_price: '',
  quantity: '', min_quantity: '5', unit: '', expiry_date: '', is_spare_part: 0, is_used: 0, description: '',
  pieces_per_carton: 1, cartons_per_pallet: 1
};

const daysUntil = (d) => {
  const a = new Date(); a.setHours(0, 0, 0, 0);
  const b = new Date(String(d).slice(0, 10)); b.setHours(0, 0, 0, 0);
  return isNaN(b) ? null : Math.round((b - a) / 86400000);
};

export default function Product() {
  const { id, barcode, supplierId } = useLocalSearchParams();
  const isNew = id === 'new';
  const { t, theme, user, currency, settings } = useApp();
  const router = useRouter();
  const [f, setF] = useState({ ...EMPTY, barcode: barcode || '', unit: '', supplier_id: supplierId ? Number(supplierId) : null });
  const [cats, setCats] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [pickCat, setPickCat] = useState(false);
  const [pickSup, setPickSup] = useState(false);
  const [scan, setScan] = useState(false);
  const [pack, setPack] = useState({ ppc: 1, cpp: 1 });
  const [lossOnSave, setLossOnSave] = useState(false);
  const [moves, setMoves] = useState([]);
  const [products, setProducts] = useState([]);
  const [dup, setDup] = useState(null);
  const [addStock, setAddStock] = useState(null);
  const [writeOff, setWriteOff] = useState(null);
  const [label, setLabel] = useState(null);

  function load() {
    setCats(api.inventory.getCategories() || []);
    setSuppliers(api.debt.getSuppliers({}) || []);
    if (isNew) { setProducts(api.inventory.getProducts({}) || []); return; }
    const p = api.inventory.getProduct({ id: Number(id) });
    if (p) setF({ ...EMPTY, ...p, expiry_date: p.expiry_date ? String(p.expiry_date).slice(0, 10) : '', unit: p.unit || '' });
    setMoves(api.inventory.getMovements({ product_id: Number(id) }) || []);
  }
  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const cat = cats.find((c) => c.id === f.category_id);
  const sup = suppliers.find((s) => s.id === f.supplier_id);
  const unit = trData(f.unit) || t('inv_piece');

  // Same product already in stock? (new product only, like the desktop's live check)
  const existing = useMemo(() => {
    if (!isNew) return null;
    const bc = String(f.barcode || '').trim();
    const name = String(f.name_ar || '').trim().toLowerCase();
    if (!bc && !name) return null;
    return products.find((p) => (bc && p.barcode && String(p.barcode).trim() === bc) || (name && p.name_ar && p.name_ar.trim().toLowerCase() === name)) || null;
  }, [isNew, f.barcode, f.name_ar, products]);

  const days = f.expiry_date ? daysUntil(f.expiry_date) : null;
  const thresh = parseInt(settings.expiring_days_threshold, 10) || 30;
  const isExpired = days !== null && days < 0;
  const qtyNum = parseInt(f.quantity, 10) || 0;
  const buyNum = parseFloat(f.purchase_price) || 0;

  function onPack(p) {
    setPack({ ppc: p.ppc, cpp: p.cpp });
    if (p.quantity != null) set('quantity')(String(p.quantity));
    if (p.unitCost != null) set('purchase_price')(String(p.unitCost));
  }

  function data() {
    return {
      name_ar: f.name_ar.trim(), name_fr: (f.name_fr || '').trim(), name_en: (f.name_en || '').trim(),
      barcode: String(f.barcode || '').trim() || null, category_id: f.category_id || null, supplier_id: f.supplier_id || null,
      purchase_price: buyNum, selling_price: parseFloat(f.selling_price) || 0, quantity: qtyNum,
      min_quantity: parseInt(f.min_quantity, 10) || 5, unit: (f.unit || '').trim() || 'قطعة',
      expiry_date: f.expiry_date ? f.expiry_date.trim() : null, is_spare_part: f.is_spare_part ? 1 : 0, is_used: f.is_used ? 1 : 0,
      description: (f.description || '').trim(),
      pieces_per_carton: Math.max(1, pack.ppc || Number(f.pieces_per_carton) || 1),
      cartons_per_pallet: Math.max(1, pack.cpp || Number(f.cartons_per_pallet) || 1),
      user_id: user.id
    };
  }

  function save() {
    const d = data();
    if (!d.name_ar) return notify(t('required'));
    if (isNew && existing) { setDup({ existing, d }); return; }
    const deductLoss = isExpired && lossOnSave && d.quantity > 0;
    const doSave = () => {
      try {
        const res = isNew ? api.inventory.addProduct(d) : api.inventory.updateProduct({ ...d, id: Number(id) });
        const targetId = isNew ? res && (res.id || res.productId) : Number(id);
        let loss = null;
        if (deductLoss && targetId) {
          loss = api.inventory.writeOffExpiredStock({
            id: targetId, quantity: d.quantity, unit_price: d.purchase_price, deduct_from_cash: true,
            reason: `إنقاص كخسارة لمنتج منتهي الصلاحية (${d.name_ar})`, user_id: user.id
          });
        }
        if (loss && loss.cash_deducted) notify(t('inv_removed_piece_s_and_deducted_from_2', [loss.written_off_quantity, fmtMoney(loss.total_loss, currency)]));
        else if (isExpired) notify(t('inv_warning_the_product_was_saved_although'));
        else if (days !== null && days <= thresh) notify(`${t('inv_warning_this_product_expires_soon_day', [days])})`);
        else notify(t('product_saved'));
        if (isNew) { if (targetId) router.replace(`/inventory/${targetId}`); else router.back(); } else load();
      } catch (err) { showError(err); }
    };
    if (isExpired) {
      confirm(deductLoss ? t('inv_the_product_will_be_saved_its', [d.quantity, d.unit, fmtMoney(d.quantity * d.purchase_price, currency)]) : t('confirm_expired_product'), doSave, { destructive: false });
    } else doSave();
  }

  function addToExisting() {
    const { existing: ex, d } = dup;
    const addQty = d.quantity > 0 ? d.quantity : 1;
    try {
      const res = api.inventory.addStock({
        id: ex.id, quantity: addQty,
        purchase_price: d.purchase_price > 0 ? d.purchase_price : ex.purchase_price,
        selling_price: d.selling_price > 0 ? d.selling_price : ex.selling_price,
        expiry_date: d.expiry_date || ex.expiry_date, supplier_id: d.supplier_id || ex.supplier_id || null,
        pieces_per_carton: d.pieces_per_carton, cartons_per_pallet: d.cartons_per_pallet,
        reason: 'إضافة كمية للمخزون (منتج مسبق)', user_id: user.id
      });
      notify(t('inv_added_to_stock_total_stock', [addQty, trData(d.unit), res && res.new_quantity]));
      setDup(null);
      router.replace(`/inventory/${ex.id}`);
    } catch (err) { showError(err); }
  }

  function generate() {
    try {
      const res = api.inventory.generateBarcode({});
      set('barcode')(typeof res === 'string' ? res : (res && res.barcode) || '');
    } catch (err) { showError(err); }
  }

  function remove() {
    confirm(t('confirmDelete'), () => {
      try {
        const res = api.inventory.deleteProduct({ id: Number(id) });
        notify(res && res.deactivated ? t('inv_this_product_has_movements_so_it') : t('product_deleted'));
        router.back();
      } catch (err) { showError(err); }
    });
  }

  const product = !isNew ? { ...f, id: Number(id) } : null;

  return (
    <Screen title={isNew ? t('add_product') : `${t('edit')} - ${productName(f)}`}>
      {existing ? (
        <Card style={{ backgroundColor: `${theme.warning}1f`, borderColor: theme.warning }}>
          <T style={{ fontWeight: '700' }} color={theme.warning}>{t('inv_this_product_is_already_in_stock')}</T>
          <T variant="small">{t('exch_name')} {existing.name_ar} | {t('inv_current_stock')} {existing.quantity || 0} {trData(existing.unit) || t('inv_piece')} | {t('inv_selling_price')} {fmtMoney(existing.selling_price, currency)}</T>
          <Row style={{ marginTop: 8 }}>
            <Button small variant="success" icon="➕" title={t('inv_add_stock')} onPress={() => setAddStock({ product: existing, qty: qtyNum > 0 ? qtyNum : 1 })} />
            <Button small variant="secondary" icon="✏️" title={t('inv_edit_product')} onPress={() => router.replace(`/inventory/${existing.id}`)} />
          </Row>
        </Card>
      ) : null}

      <Card>
        <Input label={`${t('product_name')} *`} value={f.name_ar} onChangeText={set('name_ar')} placeholder={t('inv_product_name_in_arabic')} />
        <Row>
          <Input label="Nom (FR)" value={f.name_fr || ''} onChangeText={set('name_fr')} style={{ flex: 1 }} />
          <Input label="Name (EN)" value={f.name_en || ''} onChangeText={set('name_en')} style={{ flex: 1 }} />
        </Row>
        <Row>
          <Input label={t('barcode')} value={f.barcode || ''} onChangeText={set('barcode')} placeholder={t('inv_leave_empty_to_generate_automatically')} style={{ flex: 1 }} />
          <Button title="📷" variant="secondary" onPress={() => setScan(true)} style={{ marginTop: 12 }} />
          <Button title={t('inv_generate')} variant="secondary" onPress={generate} style={{ marginTop: 12 }} />
        </Row>
        <ListItem title={cat ? `${cat.icon || ''} ${productName(cat)}` : `-- ${t('inv_no_category')} --`} subtitle={t('category')}
          right={cat ? <Button small variant="secondary" title="✕" onPress={() => set('category_id')(null)} /> : '›'} onPress={() => setPickCat(true)} />
        <ListItem title={sup ? (sup.company_name || sup.name) : `-- ${t('inv_no_supplier')} --`} subtitle={t('th_supplier')}
          right={sup ? <Button small variant="secondary" title="✕" onPress={() => set('supplier_id')(null)} /> : '›'} onPress={() => setPickSup(true)} />
      </Card>

      <Card>
        <Packaging key={`${id}-${f.pieces_per_carton}-${f.cartons_per_pallet}`} ppc={f.pieces_per_carton} cpp={f.cartons_per_pallet} unit={unit} onChange={onPack} />
        <Row>
          <NumberInput label={`${t('purchase_price')} * (${t('inv_per_piece')})`} value={f.purchase_price} onChange={set('purchase_price')} style={{ flex: 1 }} />
          <NumberInput label={`${t('selling_price')} * (${t('inv_per_piece')})`} value={f.selling_price} onChange={set('selling_price')} style={{ flex: 1 }} />
        </Row>
        <Row>
          <NumberInput label={`${t('quantity')} * (${t('inv_total_pieces')})`} value={f.quantity} onChange={set('quantity')} keyboardType="number-pad" style={{ flex: 1 }} />
          <NumberInput label={t('min_quantity')} value={f.min_quantity} onChange={set('min_quantity')} keyboardType="number-pad" style={{ flex: 1 }} />
        </Row>
        {!isNew ? <T variant="small" style={{ marginBottom: 8 }}>{t('m.stock_correct_hint')}</T> : null}
        <Row>
          <Input label={t('unit')} value={f.unit || ''} onChangeText={set('unit')} placeholder={t('inv_piece')} style={{ flex: 1 }} />
          <Input label={t('expiry_date')} value={f.expiry_date || ''} onChangeText={set('expiry_date')} placeholder="YYYY-MM-DD" style={{ flex: 1 }} />
        </Row>
        {days !== null ? (
          <View style={{ borderRadius: 8, padding: 8, marginBottom: 10, borderWidth: 1,
            borderColor: isExpired ? theme.danger : days <= thresh ? theme.warning : theme.success,
            backgroundColor: `${isExpired ? theme.danger : days <= thresh ? theme.warning : theme.success}1a` }}>
            <T color={isExpired ? theme.danger : days <= thresh ? theme.warning : theme.success} style={{ fontWeight: '700' }}>
              {isExpired ? `${t('alert_expired')} (${t('inv_expired_day_s_ago', [Math.abs(days)])})`
                : days <= thresh ? `${t('alert_expiring_soon')} (${t('inv_day_s_left', [days])})` : t('inv_valid_for_day_s', [days])}
            </T>
            {isExpired ? (
              <View style={{ marginTop: 8 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <T style={{ flex: 1, fontWeight: '700' }} color={theme.danger}>{t('deduct_expired_loss_title')}</T>
                  <Switch value={lossOnSave} onValueChange={setLossOnSave} />
                </Row>
                <T variant="small">{t('deduct_expired_loss_desc')}</T>
                {lossOnSave ? <T style={{ fontWeight: '700', marginTop: 4 }} color={theme.danger}>{qtyNum} × {fmtMoney(buyNum, currency)} = {fmtMoney(qtyNum * buyNum, currency)}</T> : null}
              </View>
            ) : null}
          </View>
        ) : null}
        <Row style={{ justifyContent: 'space-between', marginBottom: 6 }}>
          <T>{t('is_spare_part')}</T>
          <Switch value={!!Number(f.is_spare_part)} onValueChange={(v) => set('is_spare_part')(v ? 1 : 0)} />
        </Row>
        <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <T>{t('used_item')}</T>
          <Switch value={!!Number(f.is_used)} onValueChange={(v) => set('is_used')(v ? 1 : 0)} />
        </Row>
        <Input label={t('notes')} value={f.description || ''} onChangeText={set('description')} multiline />
        <Button big title={t('save')} onPress={save} />
      </Card>

      {!isNew ? (
        <>
          <Row wrap gap={6} style={{ marginBottom: 12 }}>
            <Button variant="success" icon="➕" title={t('inv_add_stock')} onPress={() => setAddStock({ product, qty: 1 })} />
            {isExpired && Number(f.quantity) > 0 ? <Button variant="danger" icon="⚠️" title={t('write_off_loss')} onPress={() => setWriteOff(product)} /> : null}
            <Button variant="secondary" icon="🏷️" title={t('print_barcode')} onPress={() => setLabel(product)} />
          </Row>
          {sup ? (
            <Button variant="outline" icon="🚚" title={`${t('inv_view_this_suppliers_statement_and_products')}`} onPress={() => router.push(`/suppliers/${sup.id}`)} style={{ marginBottom: 12 }} />
          ) : null}
          <Section title={t('movements_title')}>
            <Card style={{ padding: 0, overflow: 'hidden' }}>
              {moves.slice(0, 50).map((m) => (
                <ListItem key={m.id} title={`${t(`m.move_${m.movement_type}`)} ${m.movement_type === 'out' ? '-' : (Number(m.quantity) > 0 ? '+' : '')}${m.quantity}`}
                  subtitle={`${fmtDate(m.created_at)} · ${m.user_name || ''} · ${trData(m.reason) || ''}`} />
              ))}
            </Card>
          </Section>
          <Button variant="danger" icon="🗑️" title={t('delete')} onPress={remove} />
        </>
      ) : null}

      <PickerModal visible={pickCat} title={t('category')} items={cats} renderLabel={(c) => `${c.icon || ''} ${productName(c)}`}
        onClose={() => setPickCat(false)} onPick={(c) => { set('category_id')(c.id); setPickCat(false); }} />
      <PickerModal visible={pickSup} title={t('th_supplier')} items={suppliers} renderLabel={(s) => s.company_name || s.name || ''} renderSub={(s) => s.phone || ''}
        onClose={() => setPickSup(false)} onPick={(s) => { set('supplier_id')(s.id); setPickSup(false); }} />
      <ScannerModal visible={scan} onClose={() => setScan(false)} onScanned={(code) => { setScan(false); set('barcode')(code); }} />

      <Dialog visible={!!dup} onClose={() => setDup(null)} title={t('inv_this_product_is_already_in_stock_2')} footer={dup ? (
        <View>
          <Button variant="success" title={t('inv_yes_add_to_stock')} onPress={addToExisting} style={{ marginBottom: 8 }} />
          <Row>
            <Button variant="secondary" title={t('back')} onPress={() => setDup(null)} style={{ flex: 1 }} />
            <Button variant="outline" title={t('inv_open_to_edit')} onPress={() => { const ex = dup.existing; setDup(null); router.replace(`/inventory/${ex.id}`); }} style={{ flex: 1 }} />
          </Row>
        </View>
      ) : null}>
        {dup ? (
          <View>
            <T variant="h2" style={{ textAlign: 'center' }}>{dup.existing.name_ar}</T>
            <T variant="small" style={{ textAlign: 'center', marginBottom: 10 }}>{t('inv_you_can_add_the_new_quantity')}</T>
            <Row style={{ justifyContent: 'space-between' }}><T>{t('inv_current_stock')}</T><T style={{ fontWeight: '700' }}>{dup.existing.quantity || 0}</T></Row>
            <Row style={{ justifyContent: 'space-between' }}><T color={theme.success}>{t('inv_quantity_to_add')}</T><T style={{ fontWeight: '700' }} color={theme.success}>+{dup.d.quantity || 0}</T></Row>
            <Row style={{ justifyContent: 'space-between', marginTop: 6 }}><T variant="h2">{t('inv_stock_after_adding')}</T><T variant="h2" color={theme.primary}>{(dup.existing.quantity || 0) + (dup.d.quantity || 0)}</T></Row>
          </View>
        ) : null}
      </Dialog>

      {addStock ? <AddStockDialog product={addStock.product} initialQty={addStock.qty} onClose={() => setAddStock(null)} onDone={() => { if (isNew) router.replace(`/inventory/${addStock.product.id}`); else load(); }} /> : null}
      {writeOff ? <WriteOffDialog product={writeOff} onClose={() => setWriteOff(null)} onDone={load} /> : null}
      {label ? <BarcodeLabelDialog product={label} onClose={() => setLabel(null)} /> : null}
    </Screen>
  );
}
