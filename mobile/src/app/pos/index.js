// Point of sale — same functions as the desktop POS:
// product grid with categories, search + Enter (barcode / exact name, else manual sale),
// out-of-stock and expiry warnings, manual items with quick templates and cost,
// customer pick + quick add, discount (% or amount), tax, cash received + exact + bills +
// change, credit with advance, held sale with advance and agreement note,
// complete / complete & print, reprint last receipt, receipt + WhatsApp + official invoice,
// handwritten invoice photo -> official invoice or cart.
import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useApp } from '../../state';
import {
  Screen, Card, T, Row, Button, Input, NumberInput, Segmented, SearchBar, ListItem, ScannerModal, PickerModal,
  Dialog, fmtMoney, showError, notify, confirm, Divider, Badge
} from '../../ui';
import { api } from '../../services/api';
import { officialInvoiceHtml, receiptHtml } from '../../services/print/documents';
import { printReceipt, sharePdf } from '../../services/print/printers';
import { saleReceiptMessage, customerLanguage } from '../../services/messaging';
import { readInvoicePhoto } from '../../services/invoiceAi';
import WhatsAppSheet from '../../components/WhatsAppSheet';

const { cartTotals, lineSubtotal } = require('../../../../packages/core/src/calc');

let lineKey = 0;
let lastSale = null; // { sale, cashGiven } — "reprint last receipt" survives leaving the screen

const TEMPLATES = [
  ['pos_minor_repair_formatting', 'pos_minor_repair', 500],
  ['pos_fast_charging_cable', 'pos_charging_cable', 350],
  ['pos_original_charger', 'pos_original_charger', 1200],
  ['pos_case_protective_cover', 'pos_phone_case', 400],
  ['pos_screen_protector_glass', 'pos_screen_glass', 300],
  ['pos_mobile_top_up_flexy', 'pos_top_up_flexy', 100],
  ['pos_miscellaneous_accessory', 'pos_accessory', 250],
  ['pos_general_manual_item', 'pos_general_item', 0]
];

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export default function POS() {
  const { t, theme, user, settings, currency } = useApp();
  const router = useRouter();
  const [items, setItems] = useState([]);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState(null);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [scan, setScan] = useState(false);
  const [discountType, setDiscountType] = useState('percent');
  const [discountValue, setDiscountValue] = useState('');
  const [method, setMethod] = useState('cash');
  const [cashPaid, setCashPaid] = useState('');
  const [cashEdited, setCashEdited] = useState(false);
  const [advance, setAdvance] = useState('');
  const [pendingNote, setPendingNote] = useState('');
  const [customer, setCustomer] = useState(null);
  const [pickCustomer, setPickCustomer] = useState(false);
  const [quickCustomer, setQuickCustomer] = useState(null);
  const [manual, setManual] = useState(null);
  const [handwritten, setHandwritten] = useState(false);
  const [done, setDone] = useState(null);

  const load = useCallback(() => {
    setProducts(api.pos.searchProducts({ q: '' }));
    setCategories(api.inventory.getCategories() || []);
  }, []);
  useFocusEffect(load);

  const shown = useMemo(() => {
    const list = q.trim() ? api.pos.searchProducts({ q: q.trim() }) : products;
    return category ? list.filter((p) => p.category_id === category) : list;
  }, [q, products, category]);

  const totals = cartTotals(items, { type: discountType === 'percent' ? 'percent' : 'amount', value: discountValue }, settings.tax_rate);
  const total = totals.total;
  const cashValue = cashEdited ? (Number(cashPaid) || 0) : total;
  const diff = cashValue - total;
  const advanceValue = Number(advance) || 0;

  // ---- cart ----------------------------------------------------------------
  function warnExpiry(p) {
    if (!p.expiry_date) return;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const exp = new Date(p.expiry_date); exp.setHours(0, 0, 0, 0);
    const days = Math.ceil((exp - today) / 86400000);
    const thresh = parseInt(settings.expiring_days_threshold, 10) || 30;
    if (days < 0) notify(t('alert_expired'));
    else if (days <= thresh) notify(t('alert_expiring_soon'));
  }

  function doAdd(p, allowNegative) {
    warnExpiry(p);
    setItems((list) => {
      const found = list.find((i) => i.product_id === p.id);
      if (found) {
        if (!allowNegative && !found.allow_negative && found.quantity >= found.stock) { notify(t('insufficient_stock')); return list; }
        return list.map((i) => (i === found ? { ...i, quantity: i.quantity + 1, allow_negative: i.allow_negative || allowNegative } : i));
      }
      return [...list, {
        key: ++lineKey, product_id: p.id, product_name: p.name_ar, unit_price: Number(p.selling_price) || 0,
        quantity: 1, stock: Number(p.quantity) || 0, allow_negative: allowNegative, is_manual: false
      }];
    });
  }

  function addProduct(p) {
    if (Number(p.quantity) <= 0) {
      confirm(`${t('th_product')} "${p.name_ar}" ${t('pos_not_available_in_stock_quantity', [p.quantity])}\n\n${t('pos_add_it_to_the_cart_and')}`,
        () => doAdd(p, true), { destructive: false });
      return;
    }
    doAdd(p, false);
  }

  function onSubmitSearch(value) {
    const val = String(value || '').trim();
    if (!val) return;
    const found = api.inventory.searchByBarcode({ barcode: val })
      || shown.find((p) => p.barcode === val || (p.name_ar && p.name_ar.toLowerCase() === val.toLowerCase()));
    if (found) { addProduct(found); setQ(''); return; }
    notify(`${t('th_product')} "${val}" ${t('pos_not_in_stock_opening_a_manual')}`);
    openManual(val);
  }

  function onScanned(code) {
    setScan(false);
    const p = api.inventory.searchByBarcode({ barcode: code });
    if (p) addProduct(p);
    else { notify(t('m.barcode_unknown', { code })); setQ(code); }
  }

  function setQty(key, value) {
    setItems((list) => list.map((i) => {
      if (i.key !== key) return i;
      let n = Math.max(1, parseInt(value, 10) || 1);
      if (!i.is_manual && !i.allow_negative && n > i.stock) { notify(t('insufficient_stock')); n = Math.max(1, i.stock); }
      return { ...i, quantity: n };
    }));
  }

  const remove = (key) => setItems((list) => list.filter((i) => i.key !== key));

  function clearCart() {
    if (!items.length) return;
    confirm(t('pos_clear_the_cart'), () => { setItems([]); setCashEdited(false); setCashPaid(''); });
  }

  // ---- manual item -----------------------------------------------------------
  function openManual(text = '') { setManual({ name: text, price: '', qty: '1', cost: '' }); }

  function submitManual() {
    const name = manual.name.trim();
    const price = parseFloat(manual.price);
    const qty = parseInt(manual.qty, 10) || 1;
    if (!name) return notify(t('pos_enter_the_product_or_service_name'));
    if (isNaN(price) || price < 0) return notify(t('pos_enter_a_valid_selling_price'));
    if (qty <= 0) return notify(t('pos_quantity_must_be_at_least_1'));
    setItems((list) => [...list, {
      key: ++lineKey, product_id: null, product_name: name, unit_price: price, quantity: qty,
      cost_price: parseFloat(manual.cost) || 0, stock: 0, is_manual: true
    }]);
    setManual(null);
    setQ('');
    notify(`${t('pos_item')} "${name}" ${t('pos_added_to_the_cart_manually')}`);
  }

  // ---- customer ----------------------------------------------------------------
  function saveQuickCustomer() {
    const name = (quickCustomer.name || '').trim();
    if (!name) return notify(t('required'));
    try {
      const res = api.pos.addCustomer({ full_name: name, phone: (quickCustomer.phone || '').trim() });
      const id = res && (res.id || res.lastInsertRowid);
      const c = id ? api.pos.getCustomers({}).find((x) => x.id === id) : null;
      if (c) setCustomer(c);
      setQuickCustomer(null);
      notify(t('customer_saved'));
    } catch (err) { showError(err); }
  }

  // ---- checkout ------------------------------------------------------------------
  function resetAfterSale() {
    setItems([]); setDiscountValue(''); setCashPaid(''); setCashEdited(false); setAdvance(''); setPendingNote('');
    setMethod('cash'); setCustomer(null); setQ('');
    load();
  }

  async function completeSale(andPrint) {
    if (!items.length) return notify(t('pos_the_cart_is_empty'));
    if (total <= 0) return notify(t('pos_the_amount_must_be_greater_than'));
    let paidAmount = 0;
    let cashGiven = 0;
    if (method === 'cash') {
      if (cashValue < 0 || (cashEdited && cashPaid === '')) return notify(t('pos_enter_the_amount_paid_in_cash'));
      if (cashValue < total) {
        if (!customer) return notify(t('pos_the_amount_paid_is_less_than'));
        paidAmount = cashValue;
      } else paidAmount = total;
      cashGiven = cashValue;
    } else if (method === 'credit') {
      if (!customer) return notify(t('pos_choose_a_customer_to_record_a'));
      if (advanceValue < 0) return notify(t('pos_invalid_advance_payment'));
      if (advanceValue > total) return notify(t('pos_the_advance_payment_cannot_exceed_the'));
      paidAmount = advanceValue; cashGiven = advanceValue;
    } else {
      if (advanceValue < 0) return notify(t('pos_the_amount_paid_cannot_be_negative'));
      if (advanceValue > total) return notify(t('pos_the_amount_paid_must_not_exceed'));
      paidAmount = advanceValue; cashGiven = advanceValue;
    }
    const remaining = Math.max(0, total - paidAmount);
    const limit = customer ? Number(customer.debt_limit) || 0 : 0;
    const go = async () => {
      try {
        const res = api.pos.createSale({
          customer_id: customer ? customer.id : null,
          items: items.map((i) => ({
            product_id: i.is_manual ? null : i.product_id, product_name: i.product_name, name_ar: i.product_name,
            quantity: i.quantity, unit_price: i.unit_price, discount_percent: 0, subtotal: round2(lineSubtotal(i))
          })),
          total_amount: totals.subtotal,
          discount_amount: totals.discount,
          tax_amount: totals.tax,
          final_amount: total,
          paid_amount: paidAmount,
          payment_method: method === 'pending' ? 'credit' : method,
          payment_status: method === 'pending' ? 'pending' : (paidAmount >= total ? 'paid' : (paidAmount > 0 ? 'partial' : 'pending')),
          notes: method === 'credit' ? `بيع آجل - دفعة مقدمة: ${paidAmount}`
            : method === 'pending' ? `بيع معلق - ${pendingNote.trim() || 'اتفاق مع المحل'} - مبلغ مسلّم: ${paidAmount}` : null,
          user_id: user.id,
          is_pending_sale: method === 'pending' ? 1 : 0
        });
        notify(t('sale_success'));
        const sale = (res && res.items) ? res : api.pos.getSale({ id: res.id });
        lastSale = { sale, cashGiven };
        const cust = customer;
        resetAfterSale();
        setDone({ sale, customer: cust, cashGiven });
        if (andPrint) {
          try { await printReceipt(sale, receiptHtml(sale, cashGiven), cashGiven); } catch (err) { showError(err); }
        }
      } catch (err) { showError(err); }
    };
    if (limit > 0 && remaining > 0 && (Number(customer.total_debt) || 0) + remaining > limit) {
      confirm(t('m.credit_limit_exceeded', { limit: fmtMoney(limit, currency) }), go, { destructive: false });
    } else go();
  }

  async function reprintLast() {
    if (!lastSale) return notify(t('pos_no_previous_receipt_to_print_in'));
    setDone({ sale: lastSale.sale, cashGiven: lastSale.cashGiven });
    try { await printReceipt(lastSale.sale, receiptHtml(lastSale.sale, lastSale.cashGiven), lastSale.cashGiven); } catch (err) { showError(err); }
  }

  const customers = pickCustomer ? api.pos.getCustomers({}) : [];
  const catName = (c) => c.name_ar || c.name_fr || c.name_en || c.name || '';

  return (
    <Screen title={t('m.tile_pos')} headerRight={() => (
      <Row gap={6}>
        <Button small variant="secondary" title={t('m.returns')} onPress={() => router.push('/pos/returns')} />
        <Button small variant="secondary" title={t('m.history')} onPress={() => router.push('/pos/sales')} />
      </Row>
    )}>
      <Row wrap gap={6} style={{ marginBottom: 10 }}>
        <Button small variant="warning" icon="➕" title={t('manual_sale')} onPress={() => openManual('')} />
        <Button small variant="secondary" icon="📷" title={t('pos_scan_handwritten_invoice')} onPress={() => setHandwritten(true)} />
        <Button small variant="secondary" icon="🖨️" title={t('reprint_last_receipt')} onPress={reprintLast} />
      </Row>

      <SearchBar value={q} onChangeText={setQ} placeholder={t('search_product')} onScan={() => setScan(true)} onSubmit={onSubmitSearch} />

      {categories.length ? (
        <Segmented value={category} onChange={setCategory} options={[{ value: null, label: t('all') }, ...categories.map((c) => ({ value: c.id, label: catName(c) }))]} />
      ) : null}

      {shown.length ? (
        <Row wrap gap={8} style={{ marginBottom: 12 }}>
          {shown.slice(0, 40).map((p) => (
            <Pressable key={p.id} onPress={() => addProduct(p)} style={({ pressed }) => ({
              flexBasis: '47%', flexGrow: 1, backgroundColor: theme.surface, borderRadius: 10, padding: 10,
              borderWidth: 1, borderColor: pressed ? theme.primary : theme.border, alignItems: 'center'
            })}>
              <T numberOfLines={2} style={{ fontWeight: '600', textAlign: 'center', fontSize: 14 }}>{p.name_ar}</T>
              <T color={theme.success} style={{ fontWeight: '800', marginTop: 2 }}>{fmtMoney(p.selling_price, currency)}</T>
              {Number(p.quantity) <= 0
                ? <T variant="small" color={theme.danger} style={{ fontWeight: '700', textAlign: 'center' }}>{t('pos_out_of_stock_click_to_sell')}</T>
                : <T variant="small">{t('pos_in_stock', [p.quantity])}</T>}
            </Pressable>
          ))}
        </Row>
      ) : (
        <Card style={{ alignItems: 'center' }}>
          <T variant="muted" style={{ marginBottom: 10, textAlign: 'center' }}>{q.trim() ? `${t('pos_no_product_matches')} "${q.trim()}"` : t('noData')}</T>
          <Button variant="warning" title={q.trim() ? `${t('pos_manual_sale')} "${q.trim()}"` : t('pos_manual_sale_no_barcode_no_stock')} onPress={() => openManual(q.trim())} />
        </Card>
      )}

      {/* ---- cart ---- */}
      <Card>
        <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <T variant="h2">🛒 {t('cart')}</T>
          {items.length ? <Button small variant="secondary" title={t('clear_cart')} onPress={clearCart} /> : null}
        </Row>
        {items.length === 0 ? <T variant="muted">{t('cart_empty_hint')}</T> : items.map((i) => (
          <View key={i.key} style={{
            marginBottom: 10, paddingStart: 8, borderStartWidth: i.is_manual || i.allow_negative ? 3 : 0,
            borderColor: i.is_manual ? theme.warning : theme.danger
          }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T style={{ flex: 1, fontWeight: '600' }} numberOfLines={2}>{i.product_name}</T>
              <T style={{ fontWeight: '700' }} color={theme.success}>{fmtMoney(lineSubtotal(i), currency)}</T>
            </Row>
            <Row wrap style={{ marginTop: 4 }} gap={6}>
              {i.is_manual ? <Badge text={t('manual_item')} color={theme.warning} /> : null}
              {i.allow_negative ? <Badge text={t('pos_over_stock')} color={theme.danger} /> : null}
            </Row>
            <Row style={{ marginTop: 6 }}>
              <Button small variant="secondary" title="−" onPress={() => setQty(i.key, i.quantity - 1)} />
              <NumberInput value={String(i.quantity)} onChange={(v) => setQty(i.key, v)} keyboardType="number-pad"
                style={{ width: 56, marginBottom: 0 }} />
              <Button small variant="secondary" title="+" onPress={() => setQty(i.key, i.quantity + 1)} />
              <T variant="muted" style={{ flex: 1 }}>× {fmtMoney(i.unit_price)}</T>
              <Button small variant="danger" title="✕" onPress={() => remove(i.key)} />
            </Row>
          </View>
        ))}
      </Card>

      {/* ---- totals ---- */}
      <Card>
        <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('subtotal')}</T><T style={{ fontWeight: '700' }}>{fmtMoney(totals.subtotal, currency)}</T></Row>
        <Row style={{ marginTop: 8 }}>
          <T variant="muted">{t('discount')}</T>
          <NumberInput value={discountValue} onChange={setDiscountValue} placeholder="0" style={{ flex: 1, marginBottom: 0 }} />
          <Segmented value={discountType} onChange={setDiscountType} options={[{ value: 'percent', label: '%' }, { value: 'fixed', label: currency }]} style={{ marginBottom: 0 }} />
        </Row>
        {totals.discount ? <Row style={{ justifyContent: 'space-between', marginTop: 6 }}><T variant="muted">{t('discount')}</T><T color={theme.danger} style={{ fontWeight: '700' }}>-{fmtMoney(totals.discount, currency)}</T></Row> : null}
        {totals.tax ? <Row style={{ justifyContent: 'space-between', marginTop: 4 }}><T variant="muted">{t('tax')} ({settings.tax_rate}%)</T><T color={theme.info} style={{ fontWeight: '700' }}>+{fmtMoney(totals.tax, currency)}</T></Row> : null}
        <Divider />
        <Row style={{ justifyContent: 'space-between' }}><T variant="h2">{t('grand_total')}</T><T variant="big" color={theme.success}>{fmtMoney(total, currency)}</T></Row>
      </Card>

      {/* ---- customer + payment ---- */}
      <Card>
        <Row>
          <View style={{ flex: 1 }}>
            <ListItem title={customer ? customer.full_name : t('anonymous_customer')}
              subtitle={customer ? `${customer.phone || ''}${customer.total_debt > 0 ? ` · ${t('m.balance')}: ${fmtMoney(customer.total_debt, currency)}` : ''}` : t('m.choose_customer')}
              right={customer ? <Button small variant="secondary" title="✕" onPress={() => setCustomer(null)} /> : '›'} onPress={() => setPickCustomer(true)} />
          </View>
          <Button title="+" variant="secondary" onPress={() => setQuickCustomer({ name: '', phone: '' })} />
        </Row>

        <Segmented value={method} onChange={setMethod} style={{ marginTop: 10 }} options={[
          { value: 'cash', label: `💵 ${t('cash')}` }, { value: 'credit', label: `📄 ${t('credit')}` }, { value: 'pending', label: `⏱️ ${t('pos_pending')}` }
        ]} />

        {method === 'cash' ? (
          <View>
            <Row>
              <NumberInput label={t('amount_paid')} value={cashEdited ? cashPaid : (total ? total.toFixed(2) : '')}
                onChange={(v) => { setCashEdited(true); setCashPaid(v); }} style={{ flex: 1 }} />
              <Button small variant="outline" title={t('exact_amount')} onPress={() => { setCashEdited(true); setCashPaid(total.toFixed(2)); }} style={{ marginTop: 12 }} />
            </Row>
            <Row gap={6} style={{ justifyContent: 'flex-end', marginBottom: 6 }}>
              {[500, 1000, 2000].map((b) => (
                <Button key={b} small variant="secondary" title={`+${b}`} onPress={() => { setCashEdited(true); setCashPaid(((cashEdited ? Number(cashPaid) || 0 : 0) + b).toFixed(2)); }} />
              ))}
            </Row>
            <Row style={{ justifyContent: 'space-between' }}>
              <T variant="muted">{diff >= 0 ? t('change') : t('pos_left')}</T>
              <T variant="h2" color={diff >= 0 ? theme.success : theme.warning}>{fmtMoney(Math.abs(diff), currency)}</T>
            </Row>
          </View>
        ) : null}

        {method === 'credit' ? (
          <View style={{ backgroundColor: `${theme.warning}18`, borderRadius: 8, padding: 10 }}>
            {!customer ? <T color={theme.danger} style={{ fontWeight: '700', marginBottom: 6 }}>{t('credit_customer_required')}</T> : null}
            <NumberInput label={t('credit_advance_payment')} value={advance} onChange={setAdvance} placeholder="0" />
            <Row style={{ justifyContent: 'space-between' }}>
              <T color={theme.danger} style={{ fontWeight: '700' }}>{t('credit_remaining_debt')}</T>
              <T color={theme.danger} style={{ fontWeight: '700' }}>{fmtMoney(Math.max(0, total - advanceValue), currency)}</T>
            </Row>
          </View>
        ) : null}

        {method === 'pending' ? (
          <View style={{ backgroundColor: `${theme.warning}22`, borderRadius: 8, padding: 10, borderWidth: 1.5, borderColor: theme.warning }}>
            <T style={{ fontWeight: '800', marginBottom: 6 }} color={theme.warning}>⏱️ {t('pos_pending_sale_goods_taken_by_agreement')}</T>
            {!customer && total - advanceValue > 0 ? <T color={theme.danger} style={{ fontWeight: '700', marginBottom: 6 }}>⚠️ {t('pos_choose_the_customer_to_keep_track')}</T> : null}
            <NumberInput label={t('pos_amount_paid_now_if_any')} value={advance} onChange={setAdvance} placeholder="0" />
            <Row style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <T color={theme.danger} style={{ fontWeight: '700' }}>{t('pos_remaining_amount_paid_later')}</T>
              <T color={total - advanceValue > 0 ? theme.danger : theme.success} style={{ fontWeight: '700' }}>{fmtMoney(Math.max(0, total - advanceValue), currency)}</T>
            </Row>
            <Input value={pendingNote} onChangeText={setPendingNote} placeholder={t('pos_agreement_note_e_g_will_pay')} />
            <T variant="small">💡 {t('pos_the_pending_sale_is_added_automatically')}</T>
          </View>
        ) : null}

        <Row style={{ marginTop: 12 }}>
          <Button big variant="secondary" title={t('complete_sale')} onPress={() => completeSale(false)} disabled={!items.length} style={{ flex: 1 }} />
          <Button big variant="success" icon="🖨️" title={t('complete_and_print')} onPress={() => completeSale(true)} disabled={!items.length} style={{ flex: 1.35 }} />
        </Row>
      </Card>

      <ScannerModal visible={scan} onClose={() => setScan(false)} onScanned={onScanned} />
      <PickerModal visible={pickCustomer} title={t('m.choose_customer')} items={customers} renderLabel={(c) => c.full_name} renderSub={(c) => c.phone || ''}
        onClose={() => setPickCustomer(false)} onPick={(c) => { setCustomer(c); setPickCustomer(false); }} />

      <Dialog visible={!!quickCustomer} onClose={() => setQuickCustomer(null)} title={t('rp_quick_customer_title')} footer={(
        <Row><Button title={t('cancel')} variant="secondary" onPress={() => setQuickCustomer(null)} style={{ flex: 1 }} /><Button title={t('save')} onPress={saveQuickCustomer} style={{ flex: 1 }} /></Row>
      )}>
        <Input label={`${t('customer_name')} *`} value={quickCustomer ? quickCustomer.name : ''} onChangeText={(v) => setQuickCustomer({ ...quickCustomer, name: v })} autoFocus />
        <Input label={t('phone')} value={quickCustomer ? quickCustomer.phone : ''} onChangeText={(v) => setQuickCustomer({ ...quickCustomer, phone: v })} keyboardType="phone-pad" />
      </Dialog>

      <Dialog visible={!!manual} onClose={() => setManual(null)} title={t('pos_manual_sale_no_barcode_not_in')} footer={(
        <Row><Button title={t('cancel')} variant="secondary" onPress={() => setManual(null)} style={{ flex: 1 }} /><Button title={t('pos_add_to_cart')} variant="success" onPress={submitManual} style={{ flex: 1.4 }} /></Row>
      )}>
        {manual ? (
          <View>
            <T variant="small" style={{ marginBottom: 10 }}>{t('pos_sell_any_item_or_service_here')}</T>
            <T variant="muted" style={{ marginBottom: 6 }}>{t('pos_quick_templates_click_to_fill_in')}:</T>
            <Row wrap gap={6} style={{ marginBottom: 12 }}>
              {TEMPLATES.map(([nameKey, labelKey, price]) => (
                <Button key={labelKey} small variant="secondary" title={t(labelKey)}
                  onPress={() => setManual({ ...manual, name: t(nameKey), price: price > 0 ? String(price) : manual.price })} />
              ))}
            </Row>
            <Input label={`${t('pos_product_or_service_name_description')} *`} value={manual.name} onChangeText={(v) => setManual({ ...manual, name: v })} placeholder={t('pos_e_g_charging_cable_quick_repair')} />
            <Row>
              <NumberInput label={`${t('pos_selling_price', [currency])} *`} value={manual.price} onChange={(v) => setManual({ ...manual, price: v })} style={{ flex: 1 }} />
              <NumberInput label={`${t('quantity')} *`} value={manual.qty} onChange={(v) => setManual({ ...manual, qty: v })} keyboardType="number-pad" style={{ flex: 1 }} />
            </Row>
            <NumberInput label={t('pos_approximate_cost_optional_for_net_profit')} value={manual.cost} onChange={(v) => setManual({ ...manual, cost: v })} placeholder="0" />
          </View>
        ) : null}
      </Dialog>

      <HandwrittenInvoice visible={handwritten} onClose={() => setHandwritten(false)}
        onToCart={(rows, cust) => {
          setItems((list) => [...list, ...rows.map((r) => ({
            key: ++lineKey, product_id: null, product_name: r.name, unit_price: r.unit_price, quantity: r.qty, stock: 0, is_manual: true
          }))]);
          if (cust) setCustomer(cust);
          notify(t('pos_moved_item_s_to_the_cart', [rows.length]));
        }}
        onSaved={(sale, cust) => { lastSale = { sale, cashGiven: sale.paid_amount }; load(); setDone({ sale, customer: cust, cashGiven: sale.paid_amount, official: true }); }} />

      <SaleDone done={done} onClose={() => setDone(null)} />
    </Screen>
  );
}

// =============================================================================
// After a sale (also used by the sales history): receipt, print, WhatsApp, official invoice.
// =============================================================================
export function SaleDone({ done, onClose }) {
  const { t, theme, currency } = useApp();
  const [wa, setWa] = useState(false);
  if (!done) return null;
  const { sale } = done;
  const cashGiven = done.cashGiven !== undefined ? done.cashGiven : sale.paid_amount;
  const customer = done.customer || (sale.customer_id ? api.pos.getCustomers({}).find((c) => c.id === sale.customer_id) : null);
  const run = async (fn) => { try { await fn(); } catch (err) { showError(err); } };
  const final = Number(sale.final_amount) || 0;
  const paid = Number(sale.paid_amount) || 0;
  const change = Math.max(0, (Number(cashGiven) || 0) - final);
  const remaining = Math.max(0, final - paid);
  const methodLabel = sale.payment_method === 'card' ? t('card') : (sale.payment_method === 'credit' ? t('pos_credit_debt') : t('pos_cash'));

  async function official(paper) {
    // Same as the desktop: make sure every line of the official invoice is a tracked product
    try { api.pos.syncFormalInvoiceToInventory({ saleId: sale.id }); } catch (_) { /* printing still works */ }
    const fresh = api.pos.getSale({ id: sale.id }) || sale;
    await sharePdf(officialInvoiceHtml(fresh, { paper, customer }), paper, sale.invoice_number);
  }

  return (
    <Dialog visible onClose={onClose} title={t('pos_receipt', [sale.invoice_number])} footer={(
      <View>
        <Button icon="🖨️" title={t('print')} onPress={() => run(() => printReceipt(sale, receiptHtml(sale, cashGiven), cashGiven))} style={{ marginBottom: 8 }} />
        <Row style={{ marginBottom: 8 }}>
          <Button icon="📄" variant="secondary" title={`${t('pos_official_invoice')} A4`} style={{ flex: 1 }} onPress={() => run(() => official('A4'))} />
          <Button icon="📄" variant="secondary" title="A5" style={{ flex: 0.5 }} onPress={() => run(() => official('A5'))} />
        </Row>
        <Button icon="💬" variant="success" title={t('send_whatsapp')} style={{ marginBottom: 8 }} onPress={() => setWa(true)} />
        <Button title={t('m.new_sale')} variant="outline" onPress={onClose} />
      </View>
    )}>
      {(sale.items || []).map((i) => (
        <Row key={i.id || `${i.product_name}${i.quantity}`} style={{ justifyContent: 'space-between', marginBottom: 4 }}>
          <T style={{ flex: 1 }} numberOfLines={2}>{i.product_name || i.name_ar}{!i.product_id ? ` (${t('pos_manual')})` : ''} ×{i.quantity}</T>
          <T>{fmtMoney(i.subtotal, currency)}</T>
        </Row>
      ))}
      <Divider />
      {Number(sale.discount_amount) > 0 ? <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('pos_discount')}</T><T color={theme.danger}>-{fmtMoney(sale.discount_amount, currency)}</T></Row> : null}
      {Number(sale.tax_amount) > 0 ? <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('pos_tax')}</T><T>+{fmtMoney(sale.tax_amount, currency)}</T></Row> : null}
      <Row style={{ justifyContent: 'space-between', marginVertical: 4 }}><T variant="h2">{t('pos_grand_total')}</T><T variant="big">{fmtMoney(final, currency)}</T></Row>
      <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('pos_payment_method')}</T><T style={{ fontWeight: '700' }}>{methodLabel}</T></Row>
      {sale.payment_method === 'cash' ? <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('pos_amount_received')}</T><T color={theme.success}>{fmtMoney(cashGiven, currency)}</T></Row> : null}
      {sale.payment_method === 'cash' && change > 0.005 ? <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('pos_change_given')}</T><T color={theme.info} style={{ fontWeight: '700' }}>{fmtMoney(change, currency)}</T></Row> : null}
      {sale.payment_method === 'credit' ? <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('pos_advance_paid')}</T><T color={theme.success}>{fmtMoney(paid, currency)}</T></Row> : null}
      {remaining > 0 ? <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('pos_remaining_as_debt')}</T><T color={theme.danger} style={{ fontWeight: '700' }}>{fmtMoney(remaining, currency)}</T></Row> : null}
      {sale.customer_name || (customer && customer.full_name) ? <T variant="muted" style={{ marginTop: 6 }}>{t('pos_customer')} {sale.customer_name || customer.full_name}</T> : null}

      <WhatsAppSheet visible={wa} onClose={() => setWa(false)} title={t('pos_send_invoice_via_whatsapp')}
        phone={(customer && customer.phone) || sale.customer_phone || ''}
        lang={customerLanguage(customer)}
        build={(lang) => {
          const fresh = api.pos.getSale({ id: sale.id }) || sale;
          const msg = saleReceiptMessage(fresh, { ...(customer || {}), message_language: lang });
          return msg.text;
        }} />
    </Dialog>
  );
}

// =============================================================================
// Handwritten invoice: photo -> AI reads the lines -> edit -> official invoice or cart.
// The desktop reads it with its own OCR; the phone uses the AI reader on your server.
// =============================================================================
let hwKey = 0;
function HandwrittenInvoice({ visible, onClose, onToCart, onSaved }) {
  const { t, theme, user, currency } = useApp();
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [customer, setCustomer] = useState(null);
  const [pick, setPick] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [status, setStatus] = useState('paid');
  const [paid, setPaid] = useState('');
  const [note, setNote] = useState('');

  const total = rows.reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.unit_price) || 0), 0);
  const clean = () => rows.map((r) => ({ name: r.name.trim(), qty: parseInt(r.qty, 10) || 0, unit_price: Number(r.unit_price) || 0 }))
    .filter((r) => r.name || r.unit_price);

  function reset() { setRows([]); setCustomer(null); setNewName(''); setNewPhone(''); setStatus('paid'); setPaid(''); setNote(''); }
  function close() { reset(); onClose(); }

  async function photo(fromCamera) {
    try {
      const perm = fromCamera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return;
      const opts = { mediaTypes: ['images'], quality: 0.6, base64: true };
      const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (res.canceled || !res.assets) return;
      setBusy(true);
      const out = await readInvoicePhoto({ base64: res.assets[0].base64, mimeType: 'image/jpeg' });
      const lines = (out.lines || []).map((l) => ({ key: ++hwKey, name: l.name || '', qty: String(l.quantity || 1), unit_price: String(l.unit_price || 0) }));
      if (lines.length) { setRows(lines); notify(t('pos_extracted_item_s_from_the_invoice', [lines.length])); }
      else notify(t('pos_image_processed_you_can_enter_and'));
    } catch (err) { showError(err); } finally { setBusy(false); }
  }

  const setRow = (key, field) => (v) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [field]: v } : r)));

  function validRows() {
    const list = clean();
    if (!list.length) { notify(t('pos_enter_or_extract_at_least_one')); return null; }
    for (const r of list) {
      if (!r.name) { notify(t('pos_enter_the_item_name')); return null; }
      if (r.qty <= 0) { notify(`${t('pos_the_item_quantity')} "${r.name}" ${t('pos_must_be_at_least_1')}`); return null; }
    }
    return list;
  }

  function convert() {
    const list = validRows();
    if (!list) return;
    try {
      let cust = customer;
      if (newName.trim()) {
        const r = api.pos.addCustomer({ full_name: newName.trim(), phone: newPhone.trim() });
        const id = r && (r.id || r.lastInsertRowid);
        cust = id ? api.pos.getCustomers({}).find((c) => c.id === id) : cust;
      }
      const amount = round2(list.reduce((s, r) => s + r.qty * r.unit_price, 0));
      const p = Number(paid);
      let paidAmount = amount; let method = 'cash'; let payStatus = 'paid'; let pendingSale = 0;
      if (status === 'pending') { method = 'credit'; payStatus = 'pending'; pendingSale = 1; paidAmount = paid !== '' && p >= 0 ? Math.min(p, amount) : 0; }
      else if (status === 'credit') {
        method = 'credit'; paidAmount = paid !== '' && p >= 0 ? Math.min(p, amount) : 0;
        payStatus = paidAmount >= amount ? 'paid' : (paidAmount > 0 ? 'partial' : 'pending');
      }
      const res = api.pos.createSale({
        customer_id: cust ? cust.id : null,
        items: list.map((r) => ({ product_id: null, product_name: r.name, name_ar: r.name, quantity: r.qty, unit_price: r.unit_price, discount_percent: 0, subtotal: round2(r.qty * r.unit_price) })),
        total_amount: amount, discount_amount: 0, tax_amount: 0, final_amount: amount, paid_amount: paidAmount,
        payment_method: method, payment_status: payStatus, is_pending_sale: pendingSale,
        notes: `فاتورة يدوية محولة رسمياً${note.trim() ? ` - ${note.trim()}` : ''}${status === 'pending' ? ' [بيع معلق]' : ''}`,
        user_id: user.id
      });
      try { api.pos.syncFormalInvoiceToInventory({ saleId: res.id }); } catch (_) { /* optional */ }
      const sale = api.pos.getSale({ id: res.id }) || res;
      notify(t('pos_handwritten_invoice_converted_to_an_official'));
      reset(); onClose();
      onSaved(sale, cust);
    } catch (err) { showError(err); }
  }

  function toCart() {
    const list = validRows();
    if (!list) return;
    reset(); onClose();
    onToCart(list, customer);
  }

  return (
    <Dialog visible={visible} onClose={close} title={t('pos_scan_a_handwritten_invoice_and_turn')} footer={(
      <View>
        <Button icon="📄" variant="success" title={t('pos_convert_and_create_the_official_invoice')} onPress={convert} style={{ marginBottom: 8 }} />
        <Row>
          <Button title={t('cancel')} variant="secondary" onPress={close} style={{ flex: 1 }} />
          <Button icon="🛒" title={t('pos_move_to_cart')} variant="outline" onPress={toCart} style={{ flex: 1.3 }} />
        </Row>
      </View>
    )}>
      <T variant="small" style={{ marginBottom: 8 }}>{t('pos_photograph_the_handwritten_receipt_and_extract')}</T>
      <Row style={{ marginBottom: 10 }}>
        <Button icon="📷" title={t('m.take_photo')} onPress={() => photo(true)} style={{ flex: 1 }} disabled={busy} />
        <Button icon="🖼️" variant="secondary" title={t('m.gallery')} onPress={() => photo(false)} style={{ flex: 1 }} disabled={busy} />
      </Row>
      {busy ? <T color={theme.info} style={{ marginBottom: 8 }}>{t('pos_extracting_items_and_prices')}</T> : null}

      <T variant="h2" style={{ marginBottom: 6 }}>{t('pos_invoice_items')} ({rows.length})</T>
      {rows.map((r) => (
        <View key={r.key} style={{ borderBottomWidth: 1, borderColor: theme.border, paddingBottom: 6, marginBottom: 6 }}>
          <Row>
            <Input value={r.name} onChangeText={setRow(r.key, 'name')} placeholder={t('pos_description')} style={{ flex: 1, marginBottom: 4 }} />
            <Button small variant="danger" title="✕" onPress={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} />
          </Row>
          <Row>
            <NumberInput value={r.qty} onChange={setRow(r.key, 'qty')} placeholder={t('quantity')} keyboardType="number-pad" style={{ flex: 0.6, marginBottom: 0 }} />
            <NumberInput value={r.unit_price} onChange={setRow(r.key, 'unit_price')} placeholder={t('price')} style={{ flex: 1, marginBottom: 0 }} />
            <T style={{ flex: 1, textAlign: 'right', fontWeight: '700' }}>{fmtMoney((Number(r.qty) || 0) * (Number(r.unit_price) || 0))}</T>
          </Row>
        </View>
      ))}
      <Row style={{ marginBottom: 10 }}>
        <Button small variant="secondary" icon="➕" title={t('pos_add_an_item')} onPress={() => setRows((rs) => [...rs, { key: ++hwKey, name: '', qty: '1', unit_price: '' }])} />
        {rows.length ? <Button small variant="secondary" title={t('pos_clear_all')} onPress={() => setRows([])} /> : null}
      </Row>
      <T variant="small" style={{ marginBottom: 10 }}>💡 {t('pos_you_can_type_or_edit_any')}</T>
      <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}><T variant="h2">{t('pos_total_incl_tax', [''])}</T><T variant="h2" color={theme.success}>{fmtMoney(total, currency)}</T></Row>

      <T variant="h2" style={{ marginBottom: 6 }}>{t('pos_customer_and_payment')}</T>
      <ListItem title={customer ? customer.full_name : t('pos_walk_in_unregistered_customer')} subtitle={t('pos_registered_customer')}
        right={customer ? <Button small variant="secondary" title="✕" onPress={() => setCustomer(null)} /> : '›'} onPress={() => setPick(true)} />
      <Input label={t('pos_or_type_the_customer_name')} value={newName} onChangeText={setNewName} placeholder={t('pos_e_g_karim_benali')} style={{ marginTop: 8 }} />
      {newName.trim() ? <Input label={t('exch_phone_number')} value={newPhone} onChangeText={setNewPhone} keyboardType="phone-pad" /> : null}
      <T variant="muted" style={{ marginBottom: 4 }}>{t('pos_payment_status')}</T>
      <Segmented value={status} onChange={setStatus} options={[
        { value: 'paid', label: t('pos_paid_in_full_cash') }, { value: 'credit', label: t('pos_credit_sale_debt') }, { value: 'pending', label: t('pos_pending_sale_agreement_with_the_shop') }
      ]} />
      {status !== 'paid' ? (
        <View>
          <NumberInput label={t('pos_amount_paid_in_cash_dzd')} value={paid} onChange={setPaid} placeholder="0" />
          <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <T color={theme.danger}>{t('pos_remaining_pending')}</T>
            <T color={theme.danger} style={{ fontWeight: '700' }}>{fmtMoney(Math.max(0, total - (Number(paid) || 0)), currency)}</T>
          </Row>
        </View>
      ) : null}
      <Input label={t('pos_agreement_receipt_notes')} value={note} onChangeText={setNote} placeholder={t('pos_e_g_handwritten_receipt_pay_later')} />

      <PickerModal visible={pick} title={t('m.choose_customer')} items={pick ? api.pos.getCustomers({}) : []} renderLabel={(c) => c.full_name} renderSub={(c) => c.phone || ''}
        onClose={() => setPick(false)} onPick={(c) => { setCustomer(c); setPick(false); }} />
    </Dialog>
  );
}
