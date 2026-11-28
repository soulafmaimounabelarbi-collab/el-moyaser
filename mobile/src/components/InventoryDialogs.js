// Inventory windows shared by the product list and the product screen — same as the desktop:
// packaging (piece / carton / pallet), add stock, write off expired stock as a loss,
// barcode labels, categories.
import React, { useEffect, useState } from 'react';
import { View, Switch } from 'react-native';
import { useApp } from '../state';
import { Dialog, T, Row, Button, Input, NumberInput, Segmented, ListItem, fmtMoney, showError, notify, confirm } from '../ui';
import { api } from '../services/api';
import { productLabelsHtml } from '../services/print/documents';
import { printDocument, sharePdf } from '../services/print/printers';
import { trData } from '../i18n';

const unitOf = (p, t) => (p && p.unit ? trData(p.unit) : t('inv_piece'));

/**
 * Quantity entry by piece / carton / pallet. Calls onChange({ quantity, unitCost, ppc, cpp })
 * whenever the packaging changes the pieces count or the cost per piece.
 */
export function Packaging({ ppc: ppc0 = 1, cpp: cpp0 = 1, unit, onChange }) {
  const { t, currency } = useApp();
  const [mode, setMode] = useState('piece');
  const [ppc, setPpc] = useState(String(ppc0 || 1));
  const [cpp, setCpp] = useState(String(cpp0 || 1));
  const [count, setCount] = useState('1');
  const [cost, setCost] = useState('');

  const nPpc = Math.max(1, Math.round(Number(ppc) || 1));
  const nCpp = Math.max(1, Math.round(Number(cpp) || 1));
  const n = Math.max(0, Math.round(Number(count) || 0));
  const pieces = mode === 'carton' ? n * nPpc : mode === 'pallet' ? n * nCpp * nPpc : null;
  const unitCost = Number(cost) > 0 && pieces ? Number(cost) / (mode === 'carton' ? nPpc : pieces) : null;

  useEffect(() => {
    onChange && onChange({ quantity: pieces, unitCost: unitCost != null ? Math.round(unitCost * 100) / 100 : null, ppc: nPpc, cpp: nCpp, mode });
  }, [mode, ppc, cpp, count, cost]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={{ marginBottom: 6 }}>
      <T variant="muted" style={{ marginBottom: 4 }}>{t('add_stock_mode_label')}</T>
      <Segmented value={mode} onChange={setMode} options={[
        { value: 'piece', label: `📦 ${t('unit_piece')}` }, { value: 'carton', label: `📦 ${t('unit_carton')}` }, { value: 'pallet', label: `🏗️ ${t('unit_pallet')}` }
      ]} />
      <Row>
        <NumberInput label={t('pieces_per_carton')} value={ppc} onChange={setPpc} keyboardType="number-pad" style={{ flex: 1 }} />
        <NumberInput label={t('cartons_per_pallet')} value={cpp} onChange={setCpp} keyboardType="number-pad" style={{ flex: 1 }} />
      </Row>
      {mode !== 'piece' ? (
        <Row>
          <NumberInput label={mode === 'carton' ? t('carton_count') : t('pallet_count')} value={count} onChange={setCount} keyboardType="number-pad" style={{ flex: 1 }} />
          <NumberInput label={mode === 'carton' ? t('carton_purchase_price') : t('pallet_purchase_price')} value={cost} onChange={setCost} placeholder={t('inv_optional')} style={{ flex: 1 }} />
        </Row>
      ) : null}
      {pieces != null ? (
        <T style={{ fontWeight: '700', marginBottom: 6 }}>
          = {pieces} {unit}{unitCost != null ? ` · ${t('inv_unit_price')} ${fmtMoney(unitCost, currency)}` : ''}
        </T>
      ) : null}
    </View>
  );
}

/** Add stock to an existing product (desktop "Add stock" window). */
export function AddStockDialog({ product, initialQty = 1, onClose, onDone }) {
  const { t, theme, user } = useApp();
  const [qty, setQty] = useState(String(initialQty || 1));
  const [buy, setBuy] = useState('');
  const [sell, setSell] = useState('');
  const [expiry, setExpiry] = useState('');
  const [reason, setReason] = useState('');
  const [pack, setPack] = useState({ ppc: null, cpp: null });

  useEffect(() => {
    if (!product) return;
    setQty(String(initialQty || 1));
    setBuy(String(product.purchase_price || 0));
    setSell(String(product.selling_price || 0));
    setExpiry(product.expiry_date ? String(product.expiry_date).slice(0, 10) : '');
    setReason(t('inv_new_stock_received'));
  }, [product && product.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!product) return null;
  const unit = unitOf(product, t);
  const cur = Number(product.quantity) || 0;
  const add = parseInt(qty, 10) || 0;

  function onPack(p) {
    setPack(p);
    if (p.quantity != null) setQty(String(p.quantity));
    if (p.unitCost != null) setBuy(String(p.unitCost));
  }

  function save() {
    if (add <= 0) return notify(t('inv_enter_a_valid_quantity_greater_than'));
    try {
      const res = api.inventory.addStock({
        id: product.id, quantity: add,
        purchase_price: parseFloat(buy) || 0, selling_price: parseFloat(sell) || 0,
        expiry_date: expiry.trim() || null,
        pieces_per_carton: pack.ppc || null, cartons_per_pallet: pack.cpp || null,
        reason: reason.trim() || 'توريد بضاعة جديدة', user_id: user.id
      });
      notify(t('inv_added_to_stock_current_stock', [add, unit, res && res.new_quantity != null ? res.new_quantity : cur + add]));
      onDone && onDone();
      onClose();
    } catch (err) { showError(err); }
  }

  return (
    <Dialog visible onClose={onClose} title={t('inv_add_stock_2', [product.name_ar])} footer={(
      <Row><Button title={t('cancel')} variant="secondary" onPress={onClose} style={{ flex: 1 }} /><Button title={t('inv_confirm_adding_to_stock')} variant="success" onPress={save} style={{ flex: 1.5 }} /></Row>
    )}>
      <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <View style={{ flex: 1 }}>
          <T style={{ fontWeight: '700' }}>{product.name_ar}</T>
          {product.barcode ? <T variant="small">{t('exch_barcode_2')} {product.barcode}</T> : null}
        </View>
        <T style={{ fontWeight: '700' }} color={cur <= Number(product.min_quantity || 0) ? theme.warning : theme.success}>{t('inv_current_stock')} {cur} {unit}</T>
      </Row>
      <Packaging ppc={product.pieces_per_carton} cpp={product.cartons_per_pallet} unit={unit} onChange={onPack} />
      <Row>
        <NumberInput label={`${t('quantity')} (${unit}) *`} value={qty} onChange={setQty} keyboardType="number-pad" style={{ flex: 1 }} />
        <View style={{ flex: 1 }}>
          <T variant="muted" style={{ marginBottom: 4 }}>{t('inv_total_stock_after_adding')}</T>
          <T variant="h2" color={theme.success}>{cur + add} {unit} (+{add})</T>
        </View>
      </Row>
      <Row>
        <NumberInput label={t('inv_unit_purchase_price_optional_update')} value={buy} onChange={setBuy} style={{ flex: 1 }} />
        <NumberInput label={t('inv_unit_selling_price_optional_update')} value={sell} onChange={setSell} style={{ flex: 1 }} />
      </Row>
      <Input label={t('inv_expiry_date_optional')} value={expiry} onChangeText={setExpiry} placeholder="YYYY-MM-DD" />
      <Input label={t('inv_reason_for_adding_note')} value={reason} onChangeText={setReason} />
    </Dialog>
  );
}

/** Remove expired stock and record it as a loss (optionally withdrawn from the cash register). */
export function WriteOffDialog({ product, onClose, onDone }) {
  const { t, theme, user, currency } = useApp();
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [fromCash, setFromCash] = useState(true);
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!product) return;
    setQty(String(product.quantity || 0));
    setPrice(String(product.purchase_price || 0));
    setFromCash(true);
    setReason(t('inv_write_off_of_expired_goods'));
  }, [product && product.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!product) return null;
  const unit = unitOf(product, t);
  const cur = Number(product.quantity) || 0;
  const n = Math.min(Math.max(0, parseInt(qty, 10) || 0), cur);
  const total = n * (parseFloat(price) || 0);

  function save() {
    if (n <= 0) return notify(t('inv_enter_a_valid_quantity_greater_than_2'));
    try {
      const res = api.inventory.writeOffExpiredStock({
        id: product.id, quantity: n, unit_price: parseFloat(price) || 0, deduct_from_cash: fromCash,
        reason: reason.trim() || 'إتلاف بضاعة منتهية الصلاحية', user_id: user.id
      });
      notify(res && res.cash_deducted
        ? t('inv_removed_piece_s_and_deducted_from', [res.written_off_quantity, fmtMoney(res.total_loss, currency)])
        : t('inv_removed_piece_s_and_recorded_them', [res ? res.written_off_quantity : n]));
      onDone && onDone();
      onClose();
    } catch (err) { showError(err); }
  }

  return (
    <Dialog visible onClose={onClose} title={t('inv_remove_expired_stock_and_record_the', [product.name_ar])} footer={(
      <Row><Button title={t('cancel')} variant="secondary" onPress={onClose} style={{ flex: 1 }} /><Button title={t('inv_confirm_removal_and_loss')} variant="danger" onPress={save} style={{ flex: 1.5 }} /></Row>
    )}>
      <View style={{ backgroundColor: `${theme.danger}14`, borderRadius: 8, padding: 10, marginBottom: 10 }}>
        <T style={{ fontWeight: '700' }} color={theme.danger}>{product.name_ar}</T>
        <T variant="small">{product.barcode ? `${t('exch_barcode_2')} ${product.barcode} · ` : ''}{t('inv_expiry_date')} {product.expiry_date ? String(product.expiry_date).slice(0, 10) : '—'}</T>
        <T style={{ fontWeight: '700' }} color={theme.danger}>{t('inv_current_stock')} {cur} {unit}</T>
      </View>
      <Row>
        <NumberInput label={`${t('inv_quantity_to_write_off')} *`} value={qty} onChange={setQty} keyboardType="number-pad" style={{ flex: 1 }} />
        <NumberInput label={t('inv_unit_cost')} value={price} onChange={setPrice} style={{ flex: 1 }} />
      </Row>
      <T variant="small" style={{ marginBottom: 8 }}>{t('inv_maximum', [cur, unit])}</T>
      <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('modal_remaining_after_loss')}</T><T style={{ fontWeight: '700' }}>{cur - n} {unit}</T></Row>
      <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}><T style={{ fontWeight: '700' }} color={theme.danger}>{t('modal_total_loss_amount')}</T><T variant="h2" color={theme.danger}>{fmtMoney(total, currency)}</T></Row>
      <Row style={{ justifyContent: 'space-between', marginBottom: 4 }}>
        <T style={{ flex: 1, fontWeight: '700' }} color={theme.danger}>{t('inv_deduct_the_loss_from_the_cash')}</T>
        <Switch value={fromCash} onValueChange={setFromCash} />
      </Row>
      <T variant="small" style={{ marginBottom: 10 }}>{t('inv_a_withdrawal_for_the_loss_amount')}</T>
      <Input label={t('inv_reason_note')} value={reason} onChangeText={setReason} />
    </Dialog>
  );
}

/** Print / share barcode labels for a product. */
export function BarcodeLabelDialog({ product, onClose }) {
  const { t, currency } = useApp();
  const [qty, setQty] = useState('1');
  if (!product) return null;
  const n = Math.min(100, Math.max(1, parseInt(qty, 10) || 1));
  const run = async (fn) => { try { await fn(); } catch (err) { showError(err); } };
  return (
    <Dialog visible onClose={onClose} title={`${t('print_barcode')} - ${product.name_ar}`} footer={(
      <Row>
        <Button icon="🖨️" title={t('print_barcode')} onPress={() => run(() => printDocument(productLabelsHtml(product, n), 'A4'))} style={{ flex: 1.4 }} />
        <Button icon="📤" variant="secondary" title="PDF" onPress={() => run(() => sharePdf(productLabelsHtml(product, n), 'A4', `labels_${product.barcode || product.id}`))} style={{ flex: 1 }} />
      </Row>
    )}>
      <View style={{ alignItems: 'center', marginBottom: 10 }}>
        <T style={{ fontWeight: '700' }}>{product.name_ar}</T>
        <T style={{ fontFamily: 'monospace', fontSize: 18, marginVertical: 4 }}>{product.barcode || String(product.id).padStart(12, '0')}</T>
        <T variant="h2">{fmtMoney(product.selling_price, currency)}</T>
      </View>
      <NumberInput label={t('inv_print_quantity')} value={qty} onChange={setQty} keyboardType="number-pad" />
    </Dialog>
  );
}

/** Categories: add (AR / FR / EN / icon) and delete. */
export function CategoriesDialog({ visible, onClose, onChanged }) {
  const { t } = useApp();
  const [list, setList] = useState([]);
  const [f, setF] = useState({ name_ar: '', name_fr: '', name_en: '', icon: '' });
  const load = () => setList(api.inventory.getCategories() || []);
  useEffect(() => { if (visible) load(); }, [visible]);

  function add() {
    if (!f.name_ar.trim()) return notify(t('required'));
    try {
      api.inventory.addCategory({ name_ar: f.name_ar.trim(), name_fr: f.name_fr.trim(), name_en: f.name_en.trim(), icon: f.icon.trim() });
      notify(t('inv_category_saved'));
      setF({ name_ar: '', name_fr: '', name_en: '', icon: '' });
      load(); onChanged && onChanged();
    } catch (err) { showError(err); }
  }

  function remove(c) {
    confirm(t('confirmDelete'), () => {
      try { api.inventory.deleteCategory({ id: c.id }); notify(t('cust_deleted')); load(); onChanged && onChanged(); } catch (err) { showError(err); }
    });
  }

  return (
    <Dialog visible={visible} onClose={onClose} title={t('inv_manage_categories')}>
      <Input label={`${t('inv_category_name_arabic')} *`} value={f.name_ar} onChangeText={(v) => setF({ ...f, name_ar: v })} placeholder={t('inv_e_g')} />
      <Row>
        <Input label="Nom (FR)" value={f.name_fr} onChangeText={(v) => setF({ ...f, name_fr: v })} style={{ flex: 1 }} />
        <Input label="Name (EN)" value={f.name_en} onChangeText={(v) => setF({ ...f, name_en: v })} style={{ flex: 1 }} />
      </Row>
      <Row>
        <Input label={t('inv_icon')} value={f.icon} onChangeText={(v) => setF({ ...f, icon: v })} placeholder={t('inv_optional')} style={{ flex: 1 }} />
        <Button title={`+ ${t('inv_add_category')}`} onPress={add} style={{ marginTop: 10 }} />
      </Row>
      {list.length === 0 ? <T variant="muted">{t('inv_no_categories')}</T> : list.map((c) => (
        <ListItem key={c.id} left={<T style={{ fontSize: 20 }}>{c.icon || '📁'}</T>} title={c.name_ar}
          subtitle={`FR: ${c.name_fr || '—'} · EN: ${c.name_en || '—'}`}
          right={<Button small variant="danger" title="🗑️" onPress={() => remove(c)} />} />
      ))}
    </Dialog>
  );
}
