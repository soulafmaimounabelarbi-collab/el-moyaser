// Sales returns — same as the desktop: find the invoice (type, scan, or open from the sales
// history), choose quantities per item, put back in stock or not, return the whole invoice,
// refund in cash or reduce the customer's debt, print the return receipt; returns history.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Switch } from 'react-native';
import { useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useApp } from '../../state';
import {
  Screen, Card, T, Row, Button, Input, NumberInput, Segmented, ScannerModal, ListItem, SearchBar, Dialog,
  fmtMoney, fmtDate, showError, notify, confirm, Badge, Divider
} from '../../ui';
import { api } from '../../services/api';
import { returnReceiptHtml } from '../../services/print/documents';
import { printDocument, sharePdf } from '../../services/print/printers';

export default function Returns() {
  const { t, theme, user, currency } = useApp();
  const params = useLocalSearchParams();
  const [tab, setTab] = useState('new');
  const [number, setNumber] = useState('');
  const [sale, setSale] = useState(null);
  const [qty, setQty] = useState({});
  const [restock, setRestock] = useState({});
  const [method, setMethod] = useState('cash');
  const [reason, setReason] = useState('');
  const [scan, setScan] = useState(false);
  const [history, setHistory] = useState([]);
  const [search, setSearch] = useState('');
  const [receipt, setReceipt] = useState(null);

  function load(arg) {
    const s = api.pos.getSaleForReturn(arg);
    if (!s) { notify(t('m.invoice_not_found')); return; }
    setSale(s); setQty({}); setRestock({}); setMethod('cash'); setReason('');
    setNumber(s.invoice_number);
    setTab('new');
  }

  useEffect(() => { if (params.saleId) load({ id: Number(params.saleId) }); }, [params.saleId]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadHistory = useCallback(() => setHistory(api.pos.getSaleReturns({ search: search.trim() || undefined, limit: 200 })), [search]);
  useFocusEffect(loadHistory);

  const lines = sale ? (sale.items || []).map((i) => ({ ...i, left: Math.max(0, Number(i.quantity) - Number(i.returned_quantity || 0)) })) : [];
  const refund = lines.reduce((s, i) => s + (Number(qty[i.id]) || 0) * Number(i.unit_price), 0);
  const pieces = lines.reduce((s, i) => s + (Number(qty[i.id]) || 0), 0);
  const nothingLeft = lines.length > 0 && lines.every((i) => i.left <= 0);

  const setLineQty = (i, v) => setQty((q) => ({ ...q, [i.id]: Math.max(0, Math.min(i.left, parseInt(v, 10) || 0)) }));
  const returnAll = () => setQty(Object.fromEntries(lines.map((i) => [i.id, i.left])));

  function submit() {
    const items = lines.filter((i) => Number(qty[i.id]) > 0).map((i) => ({
      sale_item_id: i.id, product_id: i.product_id, product_name: i.name_ar || i.product_name,
      quantity: Number(qty[i.id]), unit_price: i.unit_price, restock: restock[i.id] !== false
    }));
    if (!items.length) return notify(t('pos_choose_a_quantity_for_at_least'));
    confirm(t('m.return_confirm', { amount: fmtMoney(refund, currency) }), () => {
      try {
        const res = api.pos.createSaleReturn({
          sale_id: sale.id, items, refund_method: method,
          reason: reason.trim() || 'إرجاع بضاعة من قبل العميل', user_id: user.id
        });
        notify(t('pos_return_completed_no', [res && res.return_number]));
        setSale(null); setNumber('');
        loadHistory();
        const full = res && res.return_id ? api.pos.getSaleReturn({ id: res.return_id }) : null;
        setReceipt(full || res);
      } catch (err) { showError(err); }
    }, { destructive: false });
  }

  const run = async (fn) => { try { await fn(); } catch (err) { showError(err); } };

  return (
    <Screen title={t('sales_returns')} onRefresh={loadHistory}>
      <Segmented value={tab} onChange={setTab} options={[{ value: 'new', label: t('sales_returns') }, { value: 'history', label: t('pos_sales_return_history') }]} />

      {tab === 'new' ? (
        <View>
          <Card>
            <T variant="muted" style={{ marginBottom: 6 }}>{t('th_invoice_number')}</T>
            <Row>
              <Input value={number} onChangeText={setNumber} placeholder="INV-..." autoCapitalize="characters" style={{ flex: 1, marginBottom: 0 }}
                onSubmitEditing={() => number.trim() && load({ invoice_number: number.trim() })} />
              <Button title="📷" variant="secondary" onPress={() => setScan(true)} />
              <Button title={t('m.find')} onPress={() => load({ invoice_number: number.trim() })} disabled={!number.trim()} />
            </Row>
          </Card>

          {sale ? (
            <Card>
              <T variant="h2">{t('th_invoice_number')}: {sale.invoice_number}</T>
              <T variant="muted">{t('th_customer')}: {sale.customer_name || t('exch_walk_in_customer')}</T>
              <T variant="muted">{t('pos_sale_date')}: {fmtDate(sale.created_at)}</T>
              <T variant="muted" style={{ marginBottom: 10 }}>{t('pos_invoice_total')}: {fmtMoney(sale.final_amount, currency)}</T>
              {sale.cancelled_at ? <T color={theme.danger}>{t('m.sale_cancelled')}</T> : nothingLeft ? (
                <T color={theme.warning}>{t('pos_every_item_on_this_invoice_has')}</T>
              ) : (
                <View>
                  <Button small variant="secondary" title={t('pos_return_the_whole_invoice')} onPress={returnAll} style={{ alignSelf: 'flex-start', marginBottom: 10 }} />
                  {lines.map((i) => (
                    <View key={i.id} style={{ marginBottom: 12, opacity: i.left > 0 ? 1 : 0.5 }}>
                      <T style={{ fontWeight: '600' }}>{i.name_ar || i.product_name}</T>
                      <T variant="small">
                        {t('pos_quantity_bought')}: {i.quantity} · {t('pos_already_returned')}: {i.returned_quantity || 0} · {t('pos_returnable')}: {i.left} · {fmtMoney(i.unit_price, currency)}
                      </T>
                      {i.left > 0 ? (
                        <Row style={{ marginTop: 4 }}>
                          <Button small variant="secondary" title="−" onPress={() => setLineQty(i, (Number(qty[i.id]) || 0) - 1)} />
                          <NumberInput value={String(qty[i.id] || 0)} onChange={(v) => setLineQty(i, v)} keyboardType="number-pad" style={{ width: 56, marginBottom: 0 }} />
                          <Button small variant="secondary" title="+" onPress={() => setLineQty(i, (Number(qty[i.id]) || 0) + 1)} />
                          <View style={{ flex: 1 }} />
                          {i.product_id ? (
                            <Row gap={4}>
                              <T variant="small">{t('pos_back_to_stock')}</T>
                              <Switch value={restock[i.id] !== false} onValueChange={(v) => setRestock((r) => ({ ...r, [i.id]: v }))} />
                            </Row>
                          ) : null}
                        </Row>
                      ) : null}
                    </View>
                  ))}
                  <Divider />
                  <T variant="muted" style={{ marginBottom: 4 }}>{t('pos_how_to_refund_the_customer')}</T>
                  <Segmented value={method} onChange={setMethod} options={[
                    { value: 'cash', label: t('pos_cash_refund_from_the_register') },
                    ...(sale.customer_id ? [{ value: 'credit_reduction', label: t('pos_reduce_the_customers_debt') }] : [])
                  ]} />
                  <Input label={t('pos_return_reason_notes')} value={reason} onChangeText={setReason} placeholder={t('pos_e_g_customer_request_faulty_product')} />
                  <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('pos_piece_s_selected_for_return', [pieces])}</T></Row>
                  <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}>
                    <T variant="h2">{t('pos_total_refunded_to_the_customer')}</T>
                    <T variant="h2" color={theme.danger}>{fmtMoney(refund, currency)}</T>
                  </Row>
                  <Button big variant="warning" title={t('pos_confirm_return')} disabled={refund <= 0 && pieces <= 0} onPress={submit} />
                </View>
              )}
            </Card>
          ) : null}
        </View>
      ) : (
        <View>
          <SearchBar value={search} onChangeText={setSearch} onSubmit={loadHistory} />
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {history.length === 0 ? <View style={{ padding: 16 }}><T variant="muted">{t('pos_no_returns_recorded_yet')}</T></View> : history.map((r) => (
              <ListItem key={r.id} title={`${r.return_number} · ${r.invoice_number}`}
                subtitle={`${fmtDate(r.created_at)} · ${r.customer_name || t('exch_walk_in_customer')}${r.reason ? ` · ${r.reason}` : ''}`}
                right={(
                  <View style={{ alignItems: 'flex-end' }}>
                    <T style={{ fontWeight: '700' }} color={theme.danger}>{fmtMoney(r.total_refund_amount, currency)}</T>
                    <Badge text={r.refund_method === 'credit_reduction' ? t('pos_deducted_from_debt') : t('cash')} color={r.refund_method === 'credit_reduction' ? theme.warning : theme.success} />
                  </View>
                )}
                onPress={() => setReceipt(api.pos.getSaleReturn({ id: r.id }))} />
            ))}
          </Card>
        </View>
      )}

      <Dialog visible={!!receipt} onClose={() => setReceipt(null)} title={receipt ? t('pos_return_receipt', [receipt.return_number]) : ''} footer={receipt ? (
        <Row>
          <Button icon="🖨️" title={t('print')} onPress={() => run(() => printDocument(returnReceiptHtml(receipt), '80mm'))} style={{ flex: 1 }} />
          <Button icon="📤" variant="secondary" title="PDF" onPress={() => run(() => sharePdf(returnReceiptHtml(receipt), '80mm', receipt.return_number))} style={{ flex: 1 }} />
        </Row>
      ) : null}>
        {receipt ? (
          <View>
            <T variant="muted">{t('pos_original_invoice')} {receipt.invoice_number}</T>
            <T variant="muted">{t('pos_return_date')} {fmtDate(receipt.created_at)}</T>
            {receipt.customer_name ? <T variant="muted">{t('pos_customer')} {receipt.customer_name}</T> : null}
            <Divider />
            {(receipt.items || []).map((i) => (
              <Row key={i.id} style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                <T style={{ flex: 1 }}>{i.product_name} ×{i.quantity}</T>
                <T>{fmtMoney(i.refund_subtotal != null ? i.refund_subtotal : i.quantity * i.unit_price, currency)}</T>
              </Row>
            ))}
            <Divider />
            <Row style={{ justifyContent: 'space-between' }}><T variant="h2">{t('pos_total_refunded')}</T><T variant="h2" color={theme.danger}>{fmtMoney(receipt.total_refund_amount, currency)}</T></Row>
            <T variant="muted">{t('pos_refund_method')} {receipt.refund_method === 'credit_reduction' ? t('pos_deducted_from_the_customers_debt') : t('pos_cash_from_the_register')}</T>
            {receipt.reason ? <T variant="muted">{t('pos_reason')} {receipt.reason}</T> : null}
          </View>
        ) : null}
      </Dialog>

      <ScannerModal visible={scan} onClose={() => setScan(false)} onScanned={(code) => { setScan(false); setNumber(code); load({ invoice_number: code }); }} />
    </Screen>
  );
}
