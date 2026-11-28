// Sales history — same as the desktop: invoice, customer, total, paid, payment method, status,
// date; view & print the receipt, official invoice, return goods from this invoice, cancel the
// whole invoice (stock, cash and debts reversed by new entries); link to the returns history.
import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '../../state';
import { Screen, Card, T, Input, Row, Button, fmtMoney, fmtDate, Badge, confirm, showError, notify, today } from '../../ui';
import { api } from '../../services/api';
import { SaleDone } from './index';

export default function Sales() {
  const { t, theme, user, currency } = useApp();
  const router = useRouter();
  const params = useLocalSearchParams();
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(null);

  const load = useCallback((f = from, tt = to) => {
    setList(api.pos.getSales({ fromDate: (typeof f === 'string' && f) || undefined, toDate: (typeof tt === 'string' && tt) || undefined, limit: 300 }));
    if (params.id) {
      const s = api.pos.getSale({ id: Number(params.id) });
      if (s) setOpen({ sale: s });
    }
  }, [from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  useFocusEffect(load);

  const methodLabel = (m) => (m === 'card' ? t('ui_card') : m === 'credit' ? t('ui_credit') : t('pos_cash'));
  const statusColor = (s) => (s === 'paid' ? theme.success : s === 'partial' ? theme.warning : theme.danger);
  const statusLabel = (s) => (s === 'paid' ? t('ui_paid') : s === 'partial' ? t('sup_partial') : t('pos_pending'));

  function cancel(s) {
    confirm(t('pos_cancel_invoice_the_products_go_back', [s.invoice_number]), () => {
      try {
        api.pos.cancelSale({ id: s.id, reason: 'إلغاء من قبل المستخدم', user_id: user.id });
        notify(t('pos_invoice_cancelled'));
        load();
      } catch (err) { showError(err); }
    });
  }

  return (
    <Screen title={t('sales_history_title')} onRefresh={load} headerRight={() => (
      <Button small variant="secondary" title={t('returns_history_title')} onPress={() => router.push('/pos/returns')} />
    )}>
      <Card>
        <Row>
          <Input label={t('m.from')} value={from} onChangeText={setFrom} style={{ flex: 1 }} placeholder="YYYY-MM-DD" />
          <Input label={t('m.to')} value={to} onChangeText={setTo} style={{ flex: 1 }} placeholder="YYYY-MM-DD" />
        </Row>
        <Row>
          <Button title={t('m.show')} variant="secondary" onPress={() => load()} style={{ flex: 1 }} />
          <Button title={t('all')} variant="outline" onPress={() => { setFrom(''); setTo(''); load('', ''); }} style={{ flex: 1 }} />
        </Row>
      </Card>
      {list.map((s) => {
        const cancelled = !!s.cancelled_at || (s.notes && String(s.notes).startsWith('ملغاة:'));
        return (
          <Card key={s.id} style={{ opacity: cancelled ? 0.6 : 1 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T style={{ fontWeight: '700' }} selectable>{s.invoice_number}</T>
              <T style={{ fontWeight: '800' }} color={theme.success}>{fmtMoney(s.final_amount, currency)}</T>
            </Row>
            <T variant="muted">{fmtDate(s.created_at)} · {s.customer_name || '—'}{s.user_name ? ` · ${s.user_name}` : ''}</T>
            <Row wrap gap={6} style={{ marginTop: 6 }}>
              <T variant="small">{t('th_paid')}: {fmtMoney(s.paid_amount || 0, currency)}</T>
              <Badge text={methodLabel(s.payment_method)} />
              {cancelled ? <Badge text={t('m.cancelled')} color={theme.danger} /> : <Badge text={statusLabel(s.payment_status)} color={statusColor(s.payment_status)} />}
            </Row>
            <Row wrap gap={6} style={{ marginTop: 8 }}>
              <Button small variant="secondary" icon="🖨️" title={t('print')} onPress={() => setOpen({ sale: api.pos.getSale({ id: s.id }) })} />
              {!cancelled ? <Button small variant="warning" icon="↩️" title={t('sales_returns')} onPress={() => router.push({ pathname: '/pos/returns', params: { saleId: String(s.id) } })} /> : null}
              {!cancelled ? <Button small variant="danger" icon="🗑️" title={t('cancel')} onPress={() => cancel(s)} /> : null}
            </Row>
          </Card>
        );
      })}
      {list.length === 0 ? <View style={{ padding: 20 }}><T variant="muted">{t('noData')}</T></View> : null}
      <SaleDone done={open} onClose={() => setOpen(null)} />
    </Screen>
  );
}
