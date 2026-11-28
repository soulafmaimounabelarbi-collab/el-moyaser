// Debts — same as the desktop: customer / supplier tabs, totals (total debts, settled, left to
// collect), search, status filter (unpaid / partial / paid), overdue marking, details with payment
// history, record a payment (cash / card / transfer / check), reminder in the customer's language
// (WhatsApp or SMS, editable), edit a debt (amount not below what was paid, due date, notes),
// print the debt receipt, add a manual debt. Payments are new entries; history is never edited.
import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '../state';
import { Screen, Card, T, Row, Button, Segmented, ListItem, NumberInput, Input, Badge, Stat, Dialog, PickerModal, SearchBar, fmtMoney, fmtDate, showError, notify, Empty } from '../ui';
import { api, settingsMap } from '../services/api';
import { customerLanguage, CM } from '../services/messaging';
import { debtReceiptHtml } from '../services/print/documents';
import { printDocument } from '../services/print/printers';
import { trData } from '../i18n';
import WhatsAppSheet from '../components/WhatsAppSheet';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const remainingOf = (d) => round2((Number(d.amount) || 0) - (Number(d.paid_amount) || 0));
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const methodLabel = (t, m) => (m === 'card' ? t('card') : m === 'bank' ? t('bank_transfer') : m === 'check' ? t('check') : t('cash'));

/** Record a payment on one debt. pay = { type: 'customer' | 'supplier', debt } */
export function PaymentModal({ pay, onClose, onDone }) {
  const { t, theme, user, currency } = useApp();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [notes, setNotes] = useState('');
  useEffect(() => { if (pay) { setAmount(remainingOf(pay.debt).toFixed(2)); setMethod('cash'); setNotes(''); } }, [pay]);
  if (!pay) return null;
  const max = remainingOf(pay.debt);
  const person = pay.type === 'supplier' ? pay.debt.supplier_name : pay.debt.customer_name;

  function save() {
    const a = round2(amount);
    if (!(a > 0)) return notify(t('invalid_amount'));
    if (a > max + 0.001) return notify(`${t('amount_greater_than_remaining')} (${max.toFixed(2)})`);
    try {
      api.debt.addPayment({ type: pay.type, debtId: pay.debt.id, debt_id: pay.debt.id, amount: a, payment_method: method, notes: notes.trim() || null, user_id: user.id });
      notify(t('payment_saved_success'));
      onDone();
    } catch (err) { showError(err); }
  }

  return (
    <Dialog visible onClose={onClose} title={`💵 ${pay.type === 'supplier' ? t('pay_supplier_debt') : t('pay_installment')}`} footer={(
      <Row><Button title={t('cancel')} variant="secondary" onPress={onClose} style={{ flex: 1 }} /><Button title={t('confirm_payment')} variant="success" onPress={save} style={{ flex: 1.4 }} /></Row>
    )}>
      <View style={{ backgroundColor: theme.surfaceAlt, borderRadius: 8, padding: 10, marginBottom: 10 }}>
        <T variant="muted">{t(pay.type === 'supplier' ? 'supplier' : 'customer')}: <T style={{ fontWeight: '700' }}>{person || '—'}</T></T>
        <Row style={{ justifyContent: 'space-between', marginTop: 4 }}><T variant="muted">{t('remaining_amount')}</T><T variant="h2" color={theme.danger}>{fmtMoney(max, currency)}</T></Row>
      </View>
      <NumberInput label={`${t('paid_amount')} *`} value={amount} onChange={setAmount} />
      <T variant="muted" style={{ marginBottom: 4 }}>{t('payment_method')}</T>
      <Segmented value={method} onChange={setMethod} options={['cash', 'card', 'bank', 'check'].map((m) => ({ value: m, label: methodLabel(t, m) }))} />
      <Input label={t('notes')} value={notes} onChangeText={setNotes} multiline />
    </Dialog>
  );
}

export default function Debts() {
  const { t, theme, currency } = useApp();
  const router = useRouter();
  const params = useLocalSearchParams();
  const [tab, setTab] = useState(params.tab === 'supplier' ? 'supplier' : 'customer');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [lists, setLists] = useState({ customer: [], supplier: [] });
  const [pay, setPay] = useState(null);
  const [detail, setDetail] = useState(null);
  const [edit, setEdit] = useState(null);
  const [add, setAdd] = useState(null);
  const [pickPerson, setPickPerson] = useState(false);
  const [remind, setRemind] = useState(null);

  const load = useCallback(() => setLists({ customer: api.debt.getCustomerDebts({}) || [], supplier: api.debt.getSupplierDebts({}) || [] }), []);
  useFocusEffect(load);
  useEffect(() => {
    if (params.add) setAdd({ type: params.add === 'supplier' ? 'supplier' : 'customer', person: null, personId: params.personId ? Number(params.personId) : null, amount: '', due: '', notes: '' });
  }, [params.add, params.personId]);

  const all = lists[tab];
  const today = todayStr();
  const isOverdue = (d) => remainingOf(d) > 0 && d.due_date && String(d.due_date).slice(0, 10) < today;
  const name = (d) => (tab === 'customer' ? d.customer_name : d.supplier_name) || '—';
  const phone = (d) => (tab === 'customer' ? d.customer_phone : d.supplier_phone) || '';
  const s = q.trim().toLowerCase();
  const list = all.filter((d) => (!status || d.status === status) && (!s || [name(d), phone(d), d.invoice_number, d.notes].some((v) => String(v || '').toLowerCase().includes(s))));

  const totalDebt = all.reduce((x, d) => x + (Number(d.amount) || 0), 0);
  const totalPaid = all.reduce((x, d) => x + (Number(d.paid_amount) || 0), 0);
  const totalLeft = all.reduce((x, d) => x + Math.max(0, remainingOf(d)), 0);
  const statusBadge = (st) => (st === 'paid' ? <Badge text={t('status_paid')} color={theme.success} /> : st === 'partial' ? <Badge text={t('status_partial')} color={theme.warning} /> : <Badge text={t('status_pending')} color={theme.danger} />);

  function openDetail(d) {
    let payments = [];
    try { payments = api.debt.getDebtPayments({ debtId: d.id, type: tab }) || []; } catch (_) { payments = null; }
    setDetail({ d, type: tab, payments });
  }

  const run = async (fn) => { try { await fn(); } catch (err) { showError(err); } };
  function printDebt(d, type) {
    let payments = [];
    try { payments = api.debt.getDebtPayments({ debtId: d.id, type }) || []; } catch (_) { /* print without history */ }
    return run(() => printDocument(debtReceiptHtml(d, type, payments), '80mm'));
  }

  function saveEdit() {
    const a = round2(edit.amount);
    if (!(a > 0)) return notify(t('invalid_amount'));
    try {
      api.debt.updateDebt({ id: edit.d.id, type: edit.type, amount: a, due_date: edit.due.trim() || null, notes: edit.notes.trim() || null });
      notify(t('debt_updated_success'));
      setEdit(null); load();
    } catch (err) { showError(err); }
  }

  function saveAdd() {
    const personId = add.person ? add.person.id : add.personId;
    if (!personId) return notify(add.type === 'customer' ? t('select_customer') : t('select_supplier'));
    const a = round2(add.amount);
    if (!(a > 0)) return notify(t('invalid_amount'));
    try {
      api.debt.addManualDebt({
        type: add.type, customer_id: add.type === 'customer' ? personId : undefined, supplier_id: add.type === 'supplier' ? personId : undefined,
        amount: a, due_date: add.due.trim() || null, notes: add.notes.trim() || null
      });
      notify(t('debt_added_success'));
      setAdd(null); load();
    } catch (err) { showError(err); }
  }

  const people = add ? (add.type === 'customer' ? api.pos.getCustomers({}) : api.debt.getSuppliers({})) : [];
  const addPerson = add ? (add.person || (add.personId ? people.find((p) => p.id === add.personId) : null)) : null;

  return (
    <Screen title={t('debts_title')} onRefresh={load} headerRight={() => (
      <Button small title={`+ ${tab === 'customer' ? t('add_customer_debt') : t('add_supplier_debt')}`} onPress={() => setAdd({ type: tab, person: null, personId: null, amount: '', due: '', notes: '' })} />
    )}>
      <Segmented value={tab} onChange={setTab} options={[{ value: 'customer', label: `👥 ${t('customer_debts')}` }, { value: 'supplier', label: `🚚 ${t('supplier_debts')}` }]} />
      <Row wrap gap={8} style={{ marginBottom: 12 }}>
        <Stat label={`${t('total_debts')} (${all.length})`} value={fmtMoney(totalDebt, currency)} color={theme.danger} />
        <Stat label={`${t('total_settled')} (${all.filter((d) => d.status === 'paid').length})`} value={fmtMoney(totalPaid, currency)} color={theme.success} />
        <Stat label={`${t('remaining_to_collect')} (${all.filter((d) => remainingOf(d) > 0).length})`} value={fmtMoney(totalLeft, currency)} color={theme.warning} />
      </Row>
      <SearchBar value={q} onChangeText={setQ} placeholder={t('search_debt_placeholder')} />
      <Segmented value={status} onChange={setStatus} options={[
        { value: '', label: t('filter_all_statuses') }, { value: 'pending', label: t('status_pending') }, { value: 'partial', label: t('status_partial') }, { value: 'paid', label: t('status_paid') }
      ]} />

      {list.length === 0 ? <Empty text={status ? t('no_debts_status') : q ? t('no_search_results') : t('no_debts_recorded')} /> : list.map((d) => {
        const rem = remainingOf(d);
        const overdue = isOverdue(d);
        return (
          <Card key={`${tab}${d.id}`} style={overdue ? { backgroundColor: `${theme.danger}10`, borderColor: `${theme.danger}55` } : null} onPress={() => openDetail(d)}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T style={{ fontWeight: '700', flex: 1 }}>{name(d)}</T>
              {statusBadge(d.status)}
            </Row>
            <T variant="small">{phone(d) || '—'}{d.invoice_number ? ` · ${d.invoice_number}` : ''} · {fmtDate(d.created_at, false)}</T>
            <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
              <T variant="muted">{t('amount')}: {fmtMoney(d.amount, currency)}</T>
              <T variant="muted" color={theme.success}>{t('paid_amount')}: {fmtMoney(d.paid_amount, currency)}</T>
            </Row>
            <Row style={{ justifyContent: 'space-between' }}>
              <T variant="small" color={overdue ? theme.danger : theme.textMuted}>{t('due_date')}: {d.due_date ? String(d.due_date).slice(0, 10) : '—'}{overdue ? ` ⚠️ ${t('debt_overdue_warning')}` : ''}</T>
              <T style={{ fontWeight: '800' }} color={rem > 0 ? theme.danger : theme.success}>{fmtMoney(rem, currency)}</T>
            </Row>
            {d.notes ? <T variant="small" numberOfLines={1}>{trData(d.notes)}</T> : null}
            <Row wrap gap={6} style={{ marginTop: 8 }}>
              {rem > 0 ? <Button small variant="success" icon="💵" title={t('pay_installment')} onPress={() => setPay({ type: tab, debt: d })} /> : null}
              {rem > 0 && tab === 'customer' && d.customer_phone ? <Button small variant="warning" icon="📞" title={t('send_debt_reminder')} onPress={() => setRemind(d)} /> : null}
              <Button small variant="secondary" icon="✏️" title="" onPress={() => setEdit({ d, type: tab, amount: String(d.amount), due: d.due_date ? String(d.due_date).slice(0, 10) : '', notes: d.notes || '' })} />
              <Button small variant="secondary" icon="🖨️" title="" onPress={() => printDebt(d, tab)} />
              <Button small variant="outline" title={tab === 'customer' ? t('customer') : t('supplier')} onPress={() => router.push(tab === 'customer' ? `/customers/${d.customer_id}` : `/suppliers/${d.supplier_id}`)} />
            </Row>
          </Card>
        );
      })}

      <PaymentModal pay={pay} onClose={() => setPay(null)} onDone={() => { setPay(null); setDetail(null); load(); }} />

      {/* details + payment history */}
      <Dialog visible={!!detail} onClose={() => setDetail(null)} title={detail ? `${t('debt_details_title')} ${t(detail.type)} — ${detail.type === 'customer' ? detail.d.customer_name : detail.d.supplier_name}` : ''} footer={detail ? (
        <Row>
          {remainingOf(detail.d) > 0 ? <Button variant="success" icon="💵" title={detail.type === 'supplier' ? t('pay_supplier_debt') : t('pay_installment')} onPress={() => setPay({ type: detail.type, debt: detail.d })} style={{ flex: 1.3 }} /> : null}
          <Button icon="🖨️" title={t('print_receipt')} onPress={() => printDebt(detail.d, detail.type)} style={{ flex: 1 }} />
        </Row>
      ) : null}>
        {detail ? (
          <View>
            <Row wrap gap={8} style={{ marginBottom: 10 }}>
              <Stat label={t('original_amount')} value={fmtMoney(detail.d.amount, currency)} />
              <Stat label={t('paid_amount')} value={fmtMoney(detail.d.paid_amount, currency)} color={theme.success} />
              <Stat label={t('remaining_amount')} value={fmtMoney(remainingOf(detail.d), currency)} color={remainingOf(detail.d) > 0 ? theme.danger : theme.success} />
            </Row>
            <T variant="muted">{t('phone')}: {(detail.type === 'customer' ? detail.d.customer_phone : detail.d.supplier_phone) || '—'}</T>
            <T variant="muted">{t('due_date')}: {detail.d.due_date ? String(detail.d.due_date).slice(0, 10) : '—'}</T>
            {detail.d.invoice_number ? <T variant="muted">{t('invoice_number')}: {detail.d.invoice_number}</T> : null}
            {detail.d.notes ? <T variant="muted">{t('notes')}: {trData(detail.d.notes)}</T> : null}
            <T variant="h2" style={{ marginTop: 10, marginBottom: 6 }}>📋 {t('payments_history')} {detail.payments ? `(${detail.payments.length} ${t('payments_count')})` : ''}</T>
            {detail.payments === null ? <T color={theme.danger}>{t('error_loading_payments')}</T>
              : detail.payments.length === 0 ? <T variant="muted">{t('no_payments_yet')}</T>
                : detail.payments.map((p, i) => (
                  <ListItem key={p.id || i} title={`${i + 1}. ${fmtMoney(p.amount, currency)} · ${methodLabel(t, p.payment_method)}`}
                    subtitle={`${fmtDate(p.created_at)} · ${p.user_name || '—'}${p.notes ? ` · ${trData(p.notes)}` : ''}`} />
                ))}
          </View>
        ) : null}
      </Dialog>

      {/* edit */}
      <Dialog visible={!!edit} onClose={() => setEdit(null)} title={t('edit_debt_title')} footer={(
        <Row><Button title={t('cancel')} variant="secondary" onPress={() => setEdit(null)} style={{ flex: 1 }} /><Button title={t('save_edit')} onPress={saveEdit} style={{ flex: 1.3 }} /></Row>
      )}>
        {edit ? (
          <View>
            <NumberInput label={`${t('original_amount')} *`} value={edit.amount} onChange={(v) => setEdit({ ...edit, amount: v })} />
            <Input label={t('due_date')} value={edit.due} onChangeText={(v) => setEdit({ ...edit, due: v })} placeholder="YYYY-MM-DD" />
            <Input label={t('notes')} value={edit.notes} onChangeText={(v) => setEdit({ ...edit, notes: v })} multiline />
            <T variant="small" color={theme.warning}>{t('cannot_be_less_than_paid')} ({fmtMoney(edit.d.paid_amount, currency)}). {t('auto_recalculate_remaining')}.</T>
          </View>
        ) : null}
      </Dialog>

      {/* add manual debt */}
      <Dialog visible={!!add} onClose={() => setAdd(null)} title={add ? (add.type === 'customer' ? t('add_customer_debt') : t('add_supplier_debt')) : ''} footer={(
        <Row><Button title={t('cancel')} variant="secondary" onPress={() => setAdd(null)} style={{ flex: 1 }} /><Button title={t('save')} onPress={saveAdd} style={{ flex: 1 }} /></Row>
      )}>
        {add ? (
          <View>
            <Segmented value={add.type} onChange={(v) => setAdd({ ...add, type: v, person: null, personId: null })} options={[{ value: 'customer', label: t('customer') }, { value: 'supplier', label: t('supplier') }]} />
            <ListItem title={addPerson ? (addPerson.full_name || addPerson.company_name) : (add.type === 'customer' ? t('select_customer') : t('select_supplier'))}
              subtitle={`${t(add.type)} *`} right="›" onPress={() => setPickPerson(true)} />
            <NumberInput label={`${t('amount')} *`} value={add.amount} onChange={(v) => setAdd({ ...add, amount: v })} placeholder="0.00" style={{ marginTop: 10 }} />
            <Input label={t('due_date')} value={add.due} onChangeText={(v) => setAdd({ ...add, due: v })} placeholder="YYYY-MM-DD" />
            <Input label={t('notes')} value={add.notes} onChangeText={(v) => setAdd({ ...add, notes: v })} placeholder={t('debt_reason')} multiline />
          </View>
        ) : null}
      </Dialog>
      <PickerModal visible={pickPerson} title={add && add.type === 'supplier' ? t('select_supplier') : t('select_customer')} items={people}
        renderLabel={(p) => p.full_name || p.company_name || ''} renderSub={(p) => p.phone || ''}
        onClose={() => setPickPerson(false)} onPick={(p) => { setAdd({ ...add, person: p }); setPickPerson(false); }} />

      {/* reminder */}
      <WhatsAppSheet visible={!!remind} onClose={() => setRemind(null)} title={t('send_debt_reminder')} allowSms
        phone={remind ? remind.customer_phone : ''}
        lang={remind ? customerLanguage(api.pos.getCustomers({}).find((c) => c.id === remind.customer_id)) : 'ar'}
        build={(l) => {
          if (!remind) return '';
          const st = settingsMap();
          return CM.render('debt_reminder', l, {
            name: remind.customer_name || CM.text('word_dear_customer', l),
            remaining: CM.formatMoney(remainingOf(remind), l, st.currency_symbol),
            shop: st.shop_name || CM.text('word_shop', l)
          });
        }} />
    </Screen>
  );
}
