// Exchanges (trade-in) — same as the desktop: totals (operations, old devices value, new devices
// value, profit), search, list with details, receipt and delete (reversed by new entries); new
// exchange: customer (optional), device received (description, condition, estimated value, "add the
// old device to stock" with suggested resale price), product handed over (from stock, agreed price),
// difference explained (customer pays / shop refunds / equal), payment of the difference (cash or the
// customer's debt with an optional due date), estimated profit, notes, save or save & print.
import React, { useCallback, useState } from 'react';
import { View, Switch } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useApp } from '../state';
import { Screen, Card, T, Row, Button, Input, NumberInput, Segmented, ListItem, PickerModal, Badge, Divider, Stat, Dialog, SearchBar, fmtMoney, fmtDate, showError, notify, confirm, Empty } from '../ui';
import { api } from '../services/api';
import { exchangeReceiptHtml } from '../services/print/documents';
import { printDocument, sharePdf } from '../services/print/printers';

const blank = { old_product_description: '', old_product_condition: 'good', old_product_estimated_value: '', old_product_resale_price: '', new_product_price: '', payment_method: 'cash', due_date: '', notes: '', add_to_inventory: false };
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export default function Exchanges() {
  const { t, theme, user, currency } = useApp();
  const [f, setF] = useState(blank);
  const [customer, setCustomer] = useState(null);
  const [product, setProduct] = useState(null);
  const [pick, setPick] = useState(null);
  const [list, setList] = useState([]);
  const [report, setReport] = useState({});
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState(null);

  const load = useCallback(() => {
    setList(api.exchange.getExchanges({ search: q.trim() || undefined, limit: 300 }) || []);
    try { setReport(api.exchange.getReport({}) || {}); } catch (_) { setReport({}); }
  }, [q]);
  useFocusEffect(load);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));

  const oldVal = Number(f.old_product_estimated_value) || 0;
  const newPrice = Number(f.new_product_price) || 0;
  const diff = round2(newPrice - oldVal);
  const profit = product ? newPrice - (Number(product.purchase_price) || 0) : null;
  const condLabel = (c) => ({ good: t('exch_good'), excellent: t('exch_excellent'), fair: t('exch_fair'), poor: t('exch_poor_has_defects') }[c]);
  const run = async (fn) => { try { await fn(); } catch (err) { showError(err); } };

  function toggleInventory(v) {
    setF((x) => ({ ...x, add_to_inventory: v, old_product_resale_price: v && !x.old_product_resale_price && oldVal > 0 ? (oldVal * 1.25).toFixed(2) : x.old_product_resale_price }));
  }

  function save(printAfter) {
    if (!f.old_product_description.trim()) return notify(t('exch_describe_the_old_device_received'));
    if (f.old_product_estimated_value === '' || oldVal < 0) return notify(t('exch_enter_a_valid_value_for_the'));
    if (f.new_product_price === '' || newPrice < 0) return notify(t('exch_enter_a_valid_price_for_the'));
    const method = diff > 0 ? f.payment_method : 'cash';
    if (diff > 0 && method === 'debt' && !customer) return notify(t('exch_to_record_the_difference_as_a'));
    try {
      const res = api.exchange.createExchange({
        customer_id: customer ? customer.id : null,
        old_product_description: f.old_product_description.trim(), old_product_condition: f.old_product_condition || 'fair',
        old_product_estimated_value: oldVal, new_product_id: product ? product.id : null, new_product_price: newPrice,
        payment_method: method, due_date: method === 'debt' ? (f.due_date.trim() || null) : null,
        add_to_inventory: f.add_to_inventory, old_product_resale_price: f.add_to_inventory ? (Number(f.old_product_resale_price) || 0) : 0,
        notes: f.notes.trim(), user_id: user.id
      });
      notify(t('exch_exchange_recorded', [res && res.exchange_number]));
      setF(blank); setCustomer(null); setProduct(null); setCreating(false); load();
      if (printAfter && res && res.id) {
        const exc = api.exchange.getExchange(res.id);
        if (exc) run(() => printDocument(exchangeReceiptHtml(exc), 'A5'));
      }
    } catch (err) { showError(err); }
  }

  function remove(e) {
    confirm(t('m.delete_exchange_confirm', { number: e.exchange_number }), () => {
      try { api.exchange.deleteExchange(e.id, user.id); setView(null); load(); } catch (err) { showError(err); }
    });
  }

  return (
    <Screen title={t('m.tile_exchanges')} onRefresh={load} headerRight={() => <Button small title={`+ ${t('new_exchange')}`} onPress={() => setCreating(true)} />}>
      <Row wrap gap={8} style={{ marginBottom: 12 }}>
        <Stat label={t('m.history')} value={String(report.total_count || 0)} />
        <Stat label={t('exch_device_received_old')} value={fmtMoney(report.total_old_value, currency)} />
        <Stat label={t('exch_device_handed_over_new')} value={fmtMoney(report.total_new_value, currency)} />
        <Stat label={t('m.profit_loss')} value={fmtMoney(report.total_profit, currency)} color={Number(report.total_profit) >= 0 ? theme.success : theme.danger} />
      </Row>
      <SearchBar value={q} onChangeText={setQ} onSubmit={load} />
      {list.length === 0 ? <Empty /> : (
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {list.map((e) => (
            <ListItem key={e.id} title={`${e.exchange_number} · ${e.customer_name || t('exch_walk_in_customer')}`}
              subtitle={`${fmtDate(e.created_at)} · ${e.old_product_description} → ${e.new_product_name || '—'}`}
              right={<Badge text={fmtMoney(e.profit_loss, currency)} color={Number(e.profit_loss) >= 0 ? theme.success : theme.danger} />}
              onPress={() => setView(api.exchange.getExchange(e.id) || e)} />
          ))}
        </Card>
      )}

      {/* details */}
      <Dialog visible={!!view} onClose={() => setView(null)} title={view ? t('exch_exchange_receipt', [view.exchange_number]) : ''} footer={view ? (
        <Row>
          <Button icon="🖨️" title={t('print')} onPress={() => run(() => printDocument(exchangeReceiptHtml(view), 'A5'))} style={{ flex: 1 }} />
          <Button icon="📤" variant="secondary" title="PDF" onPress={() => run(() => sharePdf(exchangeReceiptHtml(view), 'A5', view.exchange_number))} style={{ flex: 0.7 }} />
          <Button icon="🗑️" variant="danger" title="" onPress={() => remove(view)} />
        </Row>
      ) : null}>
        {view ? (
          <View>
            <T variant="muted">{fmtDate(view.created_at)} · {view.customer_name || t('exch_walk_in_customer')}{view.customer_phone ? ` · ${view.customer_phone}` : ''}</T>
            <Divider />
            <T style={{ fontWeight: '700' }} color={theme.warning}>📱 {t('exch_device_received_old')}</T>
            <T>{view.old_product_description} · {condLabel(view.old_product_condition) || view.old_product_condition}</T>
            <T variant="muted">{fmtMoney(view.old_product_estimated_value, currency)}</T>
            <T style={{ fontWeight: '700', marginTop: 8 }} color={theme.info}>📦 {t('exch_device_handed_over_new')}</T>
            <T>{view.new_product_name || '—'}</T>
            <T variant="muted">{fmtMoney(view.new_product_price, currency)}</T>
            <Divider />
            <Row style={{ justifyContent: 'space-between' }}><T>{t('exch_price_difference_to_settle')}</T><T variant="h2">{fmtMoney(view.price_difference, currency)}</T></Row>
            <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('m.profit_loss')}</T><T color={Number(view.profit_loss) >= 0 ? theme.success : theme.danger}>{fmtMoney(view.profit_loss, currency)}</T></Row>
            {view.notes ? <T variant="small" style={{ marginTop: 6 }}>{view.notes}</T> : null}
          </View>
        ) : null}
      </Dialog>

      {/* new exchange */}
      <Dialog visible={creating} onClose={() => setCreating(false)} title={t('new_exchange')} footer={(
        <View>
          <Button variant="success" icon="🖨️" title={t('exch_save_and_print_receipt')} onPress={() => save(true)} style={{ marginBottom: 8 }} />
          <Row>
            <Button title={t('cancel')} variant="secondary" onPress={() => setCreating(false)} style={{ flex: 1 }} />
            <Button title={t('exch_save_operation')} onPress={() => save(false)} style={{ flex: 1.3 }} />
          </Row>
        </View>
      )}>
        <T style={{ fontWeight: '700', marginBottom: 4 }}>👤 {t('rp_customer_info')}</T>
        <ListItem title={customer ? customer.full_name : `-- ${t('exch_walk_in_customer_not_specified')} --`} subtitle={customer ? customer.phone || '' : ''}
          right={customer ? <Button small variant="secondary" title="✕" onPress={() => setCustomer(null)} /> : '›'} onPress={() => setPick('customer')} />

        <View style={{ borderStartWidth: 3, borderColor: theme.warning, paddingStart: 10, marginTop: 12 }}>
          <T style={{ fontWeight: '700', marginBottom: 6 }} color={theme.warning}>📱 {t('exch_device_received_old')}</T>
          <Input label={`${t('exch_old_device_description_and_model')} *`} value={f.old_product_description} onChangeText={set('old_product_description')} placeholder={t('exch_e_g_iphone_11_pro_64gb')} maxLength={200} />
          <T variant="muted" style={{ marginBottom: 4 }}>{t('device_condition')}</T>
          <Segmented value={f.old_product_condition} onChange={set('old_product_condition')} options={['good', 'excellent', 'fair', 'poor'].map((c) => ({ value: c, label: condLabel(c) }))} />
          <NumberInput label={`${t('exch_estimated_value_of_the_old_device', [currency])} *`} value={f.old_product_estimated_value} onChange={set('old_product_estimated_value')} placeholder="0.00" />
          <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <T style={{ flex: 1, fontWeight: '600' }}>{t('exch_add_the_old_device_to_stock')}</T>
            <Switch value={f.add_to_inventory} onValueChange={toggleInventory} />
          </Row>
          {f.add_to_inventory ? <NumberInput label={t('exch_suggested_shop_selling_price', [currency])} value={f.old_product_resale_price} onChange={set('old_product_resale_price')} placeholder={t('exch_calculated_automatically_if_left_empty')} /> : null}
        </View>

        <View style={{ borderStartWidth: 3, borderColor: theme.info, paddingStart: 10, marginTop: 8 }}>
          <T style={{ fontWeight: '700', marginBottom: 6 }} color={theme.info}>📦 {t('exch_device_or_product_handed_over_new')}</T>
          <ListItem title={product ? product.name_ar : `-- ${t('exch_choose_the_product_from_stock')} --`}
            subtitle={product ? `${t('m.stock')}: ${product.quantity} · ${fmtMoney(product.selling_price, currency)}` : t('exch_choose_from_stock_products')}
            right={product ? <Button small variant="secondary" title="✕" onPress={() => setProduct(null)} /> : '›'} onPress={() => setPick('product')} />
          <NumberInput label={`${t('exch_agreed_price_of_the_new_device', [currency])} *`} value={f.new_product_price} onChange={set('new_product_price')} placeholder="0.00" style={{ marginTop: 8 }} />
        </View>

        <View style={{ borderWidth: 2, borderColor: theme.border, borderRadius: 10, padding: 12, marginVertical: 8 }}>
          <T variant="muted">{t('exch_price_difference_and_settlement')}</T>
          <T variant="big" color={diff > 0 ? theme.success : diff < 0 ? theme.danger : theme.textMuted}>{diff > 0 ? '+' : diff < 0 ? '-' : ''}{fmtMoney(Math.abs(diff), currency)}</T>
          <T style={{ fontWeight: '700' }} color={diff > 0 ? theme.success : diff < 0 ? theme.danger : theme.textMuted}>
            {!f.old_product_estimated_value && !f.new_product_price ? t('exch_enter_the_old_device_value_and')
              : diff > 0 ? t('exch_amount_the_customer_pays_the_shop', [round2(diff).toFixed(2), currency])
                : diff < 0 ? t('exch_amount_the_shop_refunds_the_customer', [round2(-diff).toFixed(2), currency]) : t('exch_both_values_are_equal_no_difference')}
          </T>
          <T variant="small" color={profit === null ? theme.textMuted : profit >= 0 ? theme.success : theme.danger}>
            {profit === null ? t('exch_choose_a_stock_product_to_calculate') : t('exch_estimated_profit', [profit >= 0 ? '+' : '', round2(profit).toFixed(2), currency])}
          </T>
          {diff > 0 ? (
            <View style={{ marginTop: 10 }}>
              <T variant="muted" style={{ marginBottom: 4 }}>{t('exch_how_the_customer_pays_the_price')}</T>
              <Segmented value={f.payment_method} onChange={set('payment_method')} options={[
                { value: 'cash', label: t('exch_cash_recorded_in_the_register_right') }, { value: 'debt', label: t('exch_customer_debt_added_to_the_customers') }
              ]} />
              {f.payment_method === 'debt' ? <Input label={t('exch_debt_due_date_optional')} value={f.due_date} onChangeText={set('due_date')} placeholder="YYYY-MM-DD" /> : null}
            </View>
          ) : null}
        </View>
        <Input label={t('exch_additional_notes_or_conditions')} value={f.notes} onChangeText={set('notes')} placeholder={t('exch_accessories_defects_or_agreement')} multiline />
      </Dialog>

      <PickerModal visible={pick === 'customer'} title={t('m.choose_customer')} items={pick === 'customer' ? api.pos.getCustomers({}) : []} renderLabel={(c) => c.full_name} renderSub={(c) => c.phone || ''}
        onClose={() => setPick(null)} onPick={(c) => { setCustomer(c); setPick(null); }} />
      <PickerModal visible={pick === 'product'} title={t('exch_choose_from_stock_products')} items={pick === 'product' ? (api.pos.searchProducts({ q: '' }) || []).filter((p) => Number(p.quantity) > 0) : []}
        renderLabel={(p) => p.name_ar} renderSub={(p) => t('exch_available', ['', p.quantity, Number(p.selling_price || 0).toFixed(2), currency]).trim()}
        onClose={() => setPick(null)} onPick={(p) => { setProduct(p); set('new_product_price')(String(p.selling_price || '')); setPick(null); }} />
    </Screen>
  );
}
