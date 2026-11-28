// Supplier — same as the desktop's supplier statement: details (company, contact, phone, email,
// address, opening debt, notes) and three tabs: the supplier's products with stock (restock),
// statement & debts (totals, payments count, details, pay, add a manual debt) and purchase invoices
// (tap for the lines); plus "add a product for this supplier" and "scan an invoice".
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '../../state';
import { Screen, Card, T, Row, Input, NumberInput, Button, ListItem, Divider, Badge, Stat, Segmented, Dialog, fmtMoney, fmtDate, showError, notify, confirm } from '../../ui';
import { api } from '../../services/api';
import { trData } from '../../i18n';
import { PaymentModal } from '../debts';
import { AddStockDialog } from '../../components/InventoryDialogs';

export default function Supplier() {
  const { id } = useLocalSearchParams();
  const isNew = id === 'new';
  const { t, theme, currency } = useApp();
  const router = useRouter();
  const [f, setF] = useState({ company_name: '', contact_name: '', phone: '', email: '', address: '', notes: '', initial_debt: '' });
  const [st, setSt] = useState(null);
  const [tab, setTab] = useState('products');
  const [pay, setPay] = useState(null);
  const [restock, setRestock] = useState(null);
  const [purchase, setPurchase] = useState(null);

  function load() {
    if (isNew) return;
    const s = api.debt.getSuppliers({}).find((x) => x.id === Number(id));
    if (s) setF({ ...s });
    setSt(api.debt.getSupplierStatement({ supplierId: Number(id) }));
  }
  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));

  function save() {
    if (!f.company_name.trim()) return notify(t('required'));
    try {
      if (isNew) {
        const res = api.debt.addSupplier({ ...f, initial_debt: Number(f.initial_debt) || 0 });
        notify(t('m.saved'));
        router.replace(res && res.id ? `/suppliers/${res.id}` : '/suppliers');
      } else {
        api.debt.updateSupplier({ ...f, id: Number(id) });
        notify(t('m.saved'));
        load();
      }
    } catch (err) { showError(err); }
  }

  function openPurchase(pc) {
    try { setPurchase(api.debt.getPurchaseDetails({ purchaseId: pc.id })); } catch (err) { showError(err); }
  }

  const debts = (st && st.debts) || [];
  const products = (st && st.products) || [];
  const purchases = (st && st.purchases) || [];
  const stBadge = (s) => (s === 'paid' ? <Badge text={t('sup_paid')} color={theme.success} /> : s === 'partial' ? <Badge text={t('sup_partial')} color={theme.warning} /> : <Badge text={t('status_pending')} color={theme.danger} />);

  return (
    <Screen title={isNew ? t('m.new_supplier') : t('sup_supplier_details_and_statement', [f.company_name])}>
      <Card>
        <Input label={`${t('m.company')} *`} value={f.company_name} onChangeText={set('company_name')} />
        <Input label={t('m.contact')} value={f.contact_name || ''} onChangeText={set('contact_name')} />
        <Input label={t('phone')} value={f.phone || ''} onChangeText={set('phone')} keyboardType="phone-pad" />
        <Input label={t('email')} value={f.email || ''} onChangeText={set('email')} autoCapitalize="none" keyboardType="email-address" />
        <Input label={t('address')} value={f.address || ''} onChangeText={set('address')} />
        {isNew ? <NumberInput label={t('m.opening_debt')} value={f.initial_debt} onChange={set('initial_debt')} /> : null}
        <Input label={t('notes')} value={f.notes || ''} onChangeText={set('notes')} multiline />
        <Button big title={t('save')} onPress={save} />
      </Card>

      {st ? (
        <>
          <Row wrap gap={6} style={{ marginBottom: 10 }}>
            <Button small icon="➕" title={t('sup_add_a_product_for_this_supplier')} onPress={() => router.push({ pathname: '/inventory/new', params: { supplierId: String(id) } })} />
            <Button small variant="secondary" icon="📷" title={t('scan_invoice_qr')} onPress={() => router.push({ pathname: '/inventory/invoice', params: { supplierId: String(id) } })} />
          </Row>
          <Segmented value={tab} onChange={setTab} options={[
            { value: 'products', label: t('sup_supplier_products_and_stock', [products.length]) },
            { value: 'debts', label: t('sup_statement_and_debts', [debts.length]) },
            { value: 'purchases', label: t('sup_purchase_invoices', [purchases.length]) }
          ]} />

          {tab === 'products' ? (
            <Card style={{ padding: 0, overflow: 'hidden' }}>
              {products.length === 0 ? (
                <View style={{ padding: 16, alignItems: 'center' }}>
                  <T variant="muted" style={{ marginBottom: 8 }}>{t('sup_no_products_recorded_for_this_supplier')}</T>
                  <Button small title={`+ ${t('sup_add_this_suppliers_first_product')}`} onPress={() => router.push({ pathname: '/inventory/new', params: { supplierId: String(id) } })} />
                </View>
              ) : products.map((p) => (
                <ListItem key={p.id} title={p.name_ar} onPress={() => router.push(`/inventory/${p.id}`)}
                  subtitle={`${p.barcode || '—'} · ${t('current_stock')}: ${p.quantity} ${trData(p.unit) || ''} · ${fmtMoney(p.purchase_price, currency)} → ${fmtMoney(p.selling_price, currency)}`}
                  right={<Button small variant="success" title={`+ ${t('sup_restock_2')}`} onPress={() => setRestock(p)} />} />
              ))}
            </Card>
          ) : null}

          {tab === 'debts' ? (
            <View>
              <Row wrap gap={8} style={{ marginBottom: 10 }}>
                <Stat label={t('total_debts')} value={fmtMoney(st.totalDebt, currency)} />
                <Stat label={t('sup_total_paid_to_the_supplier')} value={fmtMoney(st.totalPaid, currency)} color={theme.success} />
                <Stat label={t('sup_remaining_balance_due')} value={fmtMoney(st.totalRemaining, currency)} color={theme.danger} />
              </Row>
              <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <T variant="h2">{t('sup_supplier_debt_records', [debts.length])}</T>
                <Button small title={`+ ${t('sup_add_a_manual_debt')}`} onPress={() => router.push({ pathname: '/debts', params: { tab: 'supplier', add: 'supplier', personId: String(id) } })} />
              </Row>
              <Card style={{ padding: 0, overflow: 'hidden' }}>
                {debts.length === 0 ? <View style={{ padding: 14 }}><T variant="muted">{t('sup_no_debt_records_for_this_supplier')}</T></View> : debts.map((d) => (
                  <View key={d.id} style={{ padding: 12, borderBottomWidth: 1, borderColor: theme.border }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <T style={{ fontWeight: '700' }}>#{d.id} · {d.invoice_number || '—'}</T>
                      {stBadge(d.status)}
                    </Row>
                    <T variant="small">{fmtDate(d.created_at, false)} · {t('original_amount')} {fmtMoney(d.amount, currency)} · {t('th_paid')} {fmtMoney(d.paid_amount || 0, currency)} · {t('sup_payment_s', [d.payments_count || 0])}</T>
                    {d.notes ? <T variant="small">{trData(d.notes)}</T> : null}
                    <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
                      <T style={{ fontWeight: '700' }} color={theme.danger}>{t('sup_remaining_due')}: {fmtMoney(d.remaining_amount || 0, currency)}</T>
                      <Row gap={6}>
                        <Button small variant="secondary" title={t('pd_details')} onPress={() => router.push({ pathname: '/debts', params: { tab: 'supplier' } })} />
                        {d.remaining_amount > 0 ? <Button small variant="success" title={t('sup_pay')} onPress={() => setPay({ type: 'supplier', debt: { ...d, supplier_name: f.company_name } })} /> : null}
                      </Row>
                    </Row>
                  </View>
                ))}
              </Card>
            </View>
          ) : null}

          {tab === 'purchases' ? (
            <Card style={{ padding: 0, overflow: 'hidden' }}>
              {purchases.length === 0 ? <View style={{ padding: 14 }}><T variant="muted">{t('pd_no_purchases')}</T></View> : purchases.map((pc) => (
                <ListItem key={pc.id} title={pc.invoice_number || `#${pc.id}`} onPress={() => openPurchase(pc)}
                  subtitle={`${fmtDate(pc.purchase_date || pc.created_at, false)} · ${t('pd_col_paid')} ${fmtMoney(pc.paid_amount || 0, currency)}${pc.notes ? ` · ${trData(pc.notes)}` : ''}`}
                  right={<View style={{ alignItems: 'flex-end' }}><T style={{ fontWeight: '700' }}>{fmtMoney(pc.total_amount, currency)}</T>{stBadge(pc.payment_status)}</View>} />
              ))}
            </Card>
          ) : null}

          <Button variant="danger" icon="🗑️" title={t('delete')} style={{ marginTop: 8 }} onPress={() => confirm(t('m.delete_supplier_confirm', { name: f.company_name }), () => {
            try { api.debt.deleteSupplier(Number(id)); router.back(); } catch (err) { showError(err); }
          })} />
        </>
      ) : null}

      <PaymentModal pay={pay} onClose={() => setPay(null)} onDone={() => { setPay(null); load(); }} />
      {restock ? <AddStockDialog product={restock} onClose={() => setRestock(null)} onDone={load} /> : null}
      <Dialog visible={!!purchase} onClose={() => setPurchase(null)} title={purchase ? `${t('pd_col_invoice')} ${purchase.purchase.invoice_number || `#${purchase.purchase.id}`}` : ''}>
        {purchase ? (
          <View>
            <T variant="muted">{fmtDate(purchase.purchase.purchase_date || purchase.purchase.created_at)} · {purchase.purchase.user_name || ''}</T>
            <Divider />
            {purchase.items.map((it) => (
              <Row key={it.id} style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                <T style={{ flex: 1 }}>{it.name_ar || it.product_name} ×{it.quantity}</T>
                <T>{fmtMoney(it.subtotal, currency)}</T>
              </Row>
            ))}
            <Divider />
            <Row style={{ justifyContent: 'space-between' }}><T variant="h2">{t('pd_col_total')}</T><T variant="h2">{fmtMoney(purchase.purchase.total_amount, currency)}</T></Row>
            <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('pd_col_paid')}</T><T color={theme.success}>{fmtMoney(purchase.purchase.paid_amount || 0, currency)}</T></Row>
            {purchase.debt ? <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('sup_remaining_due')}</T><T color={theme.danger}>{fmtMoney(purchase.debt.remaining_amount, currency)}</T></Row> : null}
            {purchase.purchase.notes ? <T variant="small" style={{ marginTop: 6 }}>{trData(purchase.purchase.notes)}</T> : null}
          </View>
        ) : null}
      </Dialog>
    </Screen>
  );
}
