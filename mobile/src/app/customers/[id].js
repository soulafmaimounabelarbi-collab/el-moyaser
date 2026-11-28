// Customer — same as the desktop: details (name, phone, email, address, debt limit, message
// language, notes) and the profile: total purchases, current debt, purchase history, repair
// history, debts with payment, account statement, add a debt, reminder in the customer's language,
// delete (refused when the customer has history; warns when they still owe money).
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '../../state';
import { Screen, Card, T, Row, Input, NumberInput, Segmented, Button, ListItem, Divider, Stat, fmtMoney, fmtDate, showError, notify, confirm, Badge } from '../../ui';
import { api, settingsMap } from '../../services/api';
import { customerLanguage, CM } from '../../services/messaging';
import { PaymentModal } from '../debts';
import WhatsAppSheet from '../../components/WhatsAppSheet';

export default function Customer() {
  const { id } = useLocalSearchParams();
  const isNew = id === 'new';
  const { t, theme, currency, canSee } = useApp();
  const router = useRouter();
  const [f, setF] = useState({ full_name: '', phone: '', email: '', address: '', debt_limit: '', notes: '', message_language: '' });
  const [st, setSt] = useState(null);
  const [sales, setSales] = useState([]);
  const [repairs, setRepairs] = useState([]);
  const [pay, setPay] = useState(null);
  const [remind, setRemind] = useState(false);
  const [tab, setTab] = useState(null);

  function load() {
    if (isNew) return;
    const c = api.pos.getCustomers({}).find((x) => x.id === Number(id));
    if (c) setF({ ...c, debt_limit: c.debt_limit ? String(c.debt_limit) : '', message_language: c.message_language || '' });
    if (canSee('debts')) setSt(api.debt.getCustomerStatement({ customerId: Number(id) }));
    try { setSales(api.pos.getSales({ customer_id: Number(id), limit: 50 }) || []); } catch (_) { setSales([]); }
    try { setRepairs(api.repair.getRepairs({ customer_id: Number(id) }) || []); } catch (_) { setRepairs([]); }
  }
  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));

  function save() {
    if (!f.full_name.trim()) return notify(t('required'));
    if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return notify(t('cust_invalid_email_address'));
    if (Number(f.debt_limit) < 0) return notify(t('cust_the_debt_limit_cannot_be_negative'));
    try {
      const res = api.pos.addCustomer({ ...f, id: isNew ? undefined : Number(id), debt_limit: Number(f.debt_limit) || 0, message_language: f.message_language || null });
      notify(t('customer_saved'));
      if (isNew) router.replace(`/customers/${res.id}`); else load();
    } catch (err) { showError(err); }
  }

  function remove() {
    const debt = Number(f.total_debt) || 0;
    confirm(debt > 0 ? t('cust_this_customer_owes_delete_them_anyway', [fmtMoney(debt, currency)]) : t('confirmDelete'), () => {
      try { api.pos.addCustomer({ id: Number(id), _delete: true }); notify(t('cust_deleted')); router.back(); } catch (err) { showError(err); }
    });
  }

  const shownTab = tab || (st ? 'debts' : 'sales');
  const remaining = st ? Number(st.totalRemaining) || 0 : Number(f.total_debt) || 0;
  const totalPurchases = sales.filter((s) => !s.cancelled_at).reduce((x, s) => x + (Number(s.final_amount) || 0), 0);
  const langLabel = (c) => CM.LANGUAGE_LABELS[c] || c;
  const defLang = CM.normalizeLanguage(settingsMap().default_message_language) || 'ar';

  return (
    <Screen title={isNew ? t('add_customer') : t('cust_customer_profile', [f.full_name])}>
      {!isNew ? (
        <Row wrap gap={8} style={{ marginBottom: 12 }}>
          <Stat label={t('cust_total_purchases')} value={fmtMoney(totalPurchases, currency)} color={theme.success} />
          <Stat label={t('current_debt')} value={fmtMoney(remaining, currency)} color={remaining > 0 ? theme.danger : theme.success} />
          <Stat label={t('cust_repairs')} value={String(repairs.length)} />
          {Number(f.debt_limit) > 0 ? <Stat label={t('debt_limit')} value={fmtMoney(f.debt_limit, currency)} /> : null}
        </Row>
      ) : null}

      <Card>
        <T variant="h2" style={{ marginBottom: 8 }}>{isNew ? t('add_customer') : t('cust_edit_details')}</T>
        <Input label={`${t('customer_name')} *`} value={f.full_name} onChangeText={set('full_name')} />
        <Input label={t('phone')} value={f.phone || ''} onChangeText={set('phone')} keyboardType="phone-pad" />
        <Input label={t('email')} value={f.email || ''} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" />
        <Input label={t('address')} value={f.address || ''} onChangeText={set('address')} />
        <NumberInput label={t('debt_limit')} value={f.debt_limit} onChange={set('debt_limit')} />
        <T variant="muted" style={{ marginBottom: 4 }}>{t('rpx_msg_language')}</T>
        <Segmented value={f.message_language} onChange={set('message_language')}
          options={[{ value: '', label: t('rpx_lang_default_opt', { v: langLabel(defLang) }) }, ...CM.LANGUAGES.map((l) => ({ value: l, label: langLabel(l) }))]} />
        <Input label={t('notes')} value={f.notes || ''} onChangeText={set('notes')} multiline />
        <Button big title={t('save')} onPress={save} />
      </Card>

      {!isNew ? (
        <>
          <Row wrap gap={6} style={{ marginBottom: 12 }}>
            {canSee('debts') ? <Button variant="secondary" icon="➕" title={t('cust_add_a_debt_for_this_customer')} onPress={() => router.push({ pathname: '/debts', params: { add: 'customer', personId: String(id) } })} /> : null}
            {remaining > 0 && f.phone ? <Button variant="warning" icon="📞" title={t('send_debt_reminder')} onPress={() => setRemind(true)} /> : null}
            {canSee('repairs') ? <Button variant="secondary" icon="🔧" title={t('rpx_new_ticket')} onPress={() => router.push('/repairs/new')} /> : null}
          </Row>

          <Segmented value={shownTab} onChange={setTab} options={[
            ...(st ? [{ value: 'debts', label: `${t('debts_title')} (${st.debts.length})` }] : []),
            { value: 'sales', label: t('cust_purchase_history', [sales.length]) },
            { value: 'repairs', label: t('cust_repair_history', [repairs.length]) }
          ]} />

          {shownTab === 'debts' && st ? (
            <Card>
              <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('total_debts')}</T><T style={{ fontWeight: '700' }} color={theme.danger}>{fmtMoney(st.totalDebt, currency)}</T></Row>
              <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('th_paid')}</T><T style={{ fontWeight: '700' }} color={theme.success}>{fmtMoney(st.totalPaid, currency)}</T></Row>
              <Row style={{ justifyContent: 'space-between' }}><T variant="h2">{t('th_remaining')}</T><T variant="h2" color={remaining > 0 ? theme.warning : theme.success}>{fmtMoney(remaining, currency)}</T></Row>
              <Divider />
              {st.debts.length === 0 ? <T variant="muted">{t('cust_no_debts_recorded_for_this_customer')}</T> : st.debts.map((d) => (
                <ListItem key={d.id} title={d.invoice_number || d.notes || `#${d.id}`}
                  subtitle={`${fmtDate(d.created_at, false)} · ${t('th_paid')} ${fmtMoney(d.paid_amount)} / ${fmtMoney(d.amount)}${d.due_date ? ` · ${t('due_date')} ${String(d.due_date).slice(0, 10)}` : ''}`}
                  right={d.remaining_amount > 0 ? <Button small variant="success" title={t('pay_installment')} onPress={() => setPay({ type: 'customer', debt: { ...d, customer_name: f.full_name } })} /> : <Badge text={t('status_paid')} color={theme.success} />} />
              ))}
            </Card>
          ) : null}

          {shownTab === 'sales' ? (
            <Card style={{ padding: 0, overflow: 'hidden' }}>
              {sales.length === 0 ? <View style={{ padding: 14 }}><T variant="muted">{t('cust_no_purchases_recorded_for_this_customer')}</T></View> : sales.map((s) => (
                <ListItem key={s.id} title={s.invoice_number} subtitle={`${fmtDate(s.created_at)} · ${t('th_paid')} ${fmtMoney(s.paid_amount, currency)}`}
                  right={s.cancelled_at ? <Badge text={t('status_cancelled')} color={theme.danger} /> : fmtMoney(s.final_amount, currency)}
                  onPress={() => router.push({ pathname: '/pos/sales', params: { id: String(s.id) } })} />
              ))}
            </Card>
          ) : null}

          {shownTab === 'repairs' ? (
            <Card style={{ padding: 0, overflow: 'hidden' }}>
              {repairs.length === 0 ? <View style={{ padding: 14 }}><T variant="muted">{t('cust_no_repairs_recorded_for_this_customer')}</T></View> : repairs.map((r) => (
                <ListItem key={r.id} title={`${r.ticket_number} · ${[r.device_type, r.device_brand, r.device_model].filter(Boolean).join(' ')}`}
                  subtitle={`${fmtDate(r.received_at, false)} · ${t(`status_${r.status}`)}`} right={fmtMoney(r.total_cost || r.estimated_cost, currency)}
                  onPress={() => router.push(`/repairs/${r.id}`)} />
              ))}
            </Card>
          ) : null}

          <View style={{ marginTop: 6 }}>
            <Button variant="danger" icon="🗑️" title={t('delete')} onPress={remove} />
          </View>
        </>
      ) : null}

      <PaymentModal pay={pay} onClose={() => setPay(null)} onDone={() => { setPay(null); load(); }} />
      <WhatsAppSheet visible={remind} onClose={() => setRemind(false)} title={t('send_debt_reminder')} allowSms
        phone={f.phone || ''} lang={customerLanguage(f)}
        build={(l) => {
          const s = settingsMap();
          return CM.render('debt_reminder', l, {
            name: f.full_name || CM.text('word_dear_customer', l),
            remaining: CM.formatMoney(remaining, l, s.currency_symbol),
            shop: s.shop_name || CM.text('word_shop', l)
          });
        }} />
    </Screen>
  );
}
