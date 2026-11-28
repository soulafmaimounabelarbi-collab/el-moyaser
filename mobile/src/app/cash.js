// Cash register — same as the desktop: current balance, today's sales, shift status; open the shift
// with the counted cash and close it with the counted cash (any difference is recorded first as an
// adjustment, exactly like the desktop); deposit; withdrawal (reason required, never more than the
// balance); balance adjustment to the counted amount with a reason; statement with type, amount,
// balance after, reason, user and date. Every movement is a new entry.
import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useApp } from '../state';
import { Screen, Card, T, Row, Button, NumberInput, Input, Badge, Stat, Dialog, fmtMoney, fmtDate, showError, notify } from '../ui';
import { api } from '../services/api';
import { trData } from '../i18n';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export default function Cash() {
  const { t, theme, user, currency } = useApp();
  const [bal, setBal] = useState(null);
  const [tx, setTx] = useState([]);
  const [dlg, setDlg] = useState(null); // { kind: 'open'|'close'|'deposit'|'withdrawal'|'adjustment', amount, reason }

  const load = useCallback(() => {
    setBal(api.cash.getBalance());
    setTx(api.cash.getTransactions({ limit: 100 }) || []);
  }, []);
  useFocusEffect(load);
  if (!bal) return <Screen title={t('cash_title')} />;
  const open = !!bal.activeShiftId;
  const cur = Number(bal.current) || 0;

  const badge = (type) => {
    const map = {
      open_shift: [t('open_shift'), theme.success], close_shift: [t('close_shift'), theme.textMuted], sale: [t('tx_sale'), theme.primary],
      deposit: [t('deposit'), theme.success], withdrawal: [t('withdrawal'), theme.warning], adjustment: [t('cash_adjustment'), theme.info],
      expired_loss: [t('cash_write_off_loss'), theme.danger]
    };
    const [label, color] = map[type] || [type, theme.textMuted];
    return <Badge text={label} color={color} />;
  };

  function show(kind) {
    if (kind === 'open' && open) return notify(t('shift_already_open'));
    if (kind === 'close' && !open) return notify(t('no_open_shift'));
    const fresh = Number(api.cash.getBalance().current) || 0;
    setDlg({ kind, amount: ['open', 'close', 'adjustment'].includes(kind) ? fresh.toFixed(2) : '', reason: '' });
  }

  function save() {
    const amount = dlg.amount === '' ? null : round2(dlg.amount);
    const reason = dlg.reason.trim();
    try {
      const now = Number(api.cash.getBalance().current) || 0;
      if (dlg.kind === 'open' || dlg.kind === 'close') {
        if (amount === null || amount < 0) return notify(t('cash_enter_a_valid_amount'));
        const diff = round2(amount - now);
        if (diff !== 0) api.cash.adjust({ amount: diff, reason: dlg.kind === 'open' ? 'فرق الجرد عند فتح الوردية' : 'فرق الجرد عند إغلاق الوردية', user_id: user.id });
        if (dlg.kind === 'open') { api.cash.openShift({ opening_balance: amount, user_id: user.id }); notify(t('cash_shift_opened')); }
        else { api.cash.closeShift({ closing_balance: amount, notes: reason || 'إغلاق الوردية', user_id: user.id }); notify(t('cash_shift_closed')); }
      } else if (dlg.kind === 'adjustment') {
        if (amount === null || amount < 0) return notify(t('cash_enter_the_actual_balance'));
        if (!reason) return notify(t('cash_a_reason_for_the_adjustment_is'));
        const delta = round2(amount - now);
        if (delta === 0) return notify(t('cash_balance_matches_no_difference'));
        api.cash.adjust({ amount: delta, reason, user_id: user.id });
        notify(t('success'));
      } else {
        if (!amount || amount <= 0) return notify(t('cash_enter_an_amount_greater_than_zero'));
        if (dlg.kind === 'withdrawal') {
          if (!reason) return notify(t('cash_a_reason_is_required'));
          if (amount > now) return notify(t('cash_insufficient_balance_for_this_withdrawal'));
          api.cash.withdraw({ amount, reason, user_id: user.id });
        } else {
          api.cash.deposit({ amount, reason: reason || 'إيداع نقدي', user_id: user.id });
        }
        notify(t('success'));
      }
      setDlg(null);
      load();
    } catch (err) { showError(err); }
  }

  const titles = { open: t('open_shift'), close: t('close_shift'), deposit: `+ ${t('deposit')}`, withdrawal: `- ${t('withdrawal')}`, adjustment: t('adjust_balance') };
  const counted = dlg && dlg.amount !== '' ? round2(dlg.amount) : null;

  return (
    <Screen title={t('cash_title')} onRefresh={load}>
      <Row wrap gap={8} style={{ marginBottom: 12 }}>
        <Stat label={t('current_balance')} value={fmtMoney(cur, currency)} color={theme.success} />
        <Stat label={t('today_sales')} value={fmtMoney(bal.todaySales, currency)} />
      </Row>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <T variant="muted">{t('shift_status')}</T>
          <Badge text={open ? t('status_open') : t('status_closed')} color={open ? theme.success : theme.textMuted} />
        </Row>
        <Row wrap gap={6} style={{ marginTop: 10 }}>
          {open
            ? <Button variant="danger" icon="🔒" title={t('close_shift')} onPress={() => show('close')} />
            : <Button variant="success" icon="🔓" title={t('open_shift')} onPress={() => show('open')} />}
          <Button variant="success" icon="➕" title={t('deposit')} onPress={() => show('deposit')} />
          <Button variant="warning" icon="➖" title={t('withdrawal')} onPress={() => show('withdrawal')} />
          <Button variant="secondary" icon="⚖️" title={t('adjust_balance')} onPress={() => show('adjustment')} />
        </Row>
      </Card>

      <T variant="h2" style={{ marginBottom: 8 }}>{t('cash_statement')}</T>
      {tx.length === 0 ? <Card><T variant="muted">{t('cash_no_transactions')}</T></Card> : (
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {tx.map((x) => {
            const negative = Number(x.amount) < 0 || ['withdrawal', 'refund', 'expired_loss'].includes(x.transaction_type);
            return (
              <View key={x.id} style={{ padding: 12, borderBottomWidth: 1, borderColor: theme.border }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  {badge(x.transaction_type)}
                  <T style={{ fontWeight: '800' }} color={negative ? theme.danger : theme.success}>{fmtMoney(x.amount, currency)}</T>
                </Row>
                {x.reason ? <T style={{ marginTop: 4 }}>{trData(x.reason)}</T> : null}
                <Row style={{ justifyContent: 'space-between', marginTop: 2 }}>
                  <T variant="small">{fmtDate(x.created_at)} · {x.user_name || '—'}</T>
                  <T variant="small">{t('balance_after')}: {fmtMoney(x.balance_after, currency)}</T>
                </Row>
              </View>
            );
          })}
        </Card>
      )}

      <Dialog visible={!!dlg} onClose={() => setDlg(null)} title={dlg ? titles[dlg.kind] : ''} footer={dlg ? (
        <Row>
          <Button title={t('cancel')} variant="secondary" onPress={() => setDlg(null)} style={{ flex: 1 }} />
          <Button title={dlg.kind === 'open' ? t('open_shift') : dlg.kind === 'close' ? t('close_shift') : t('save')}
            variant={dlg.kind === 'close' ? 'danger' : dlg.kind === 'withdrawal' ? 'warning' : dlg.kind === 'adjustment' ? 'primary' : 'success'} onPress={save} style={{ flex: 1.3 }} />
        </Row>
      ) : null}>
        {dlg ? (
          <View>
            <NumberInput
              label={`${dlg.kind === 'open' ? t('cash_actual_amount_in_the_register') : dlg.kind === 'close' ? t('cash_actual_amount_in_the_register_at') : dlg.kind === 'adjustment' ? t('cash_actual_counted_balance') : t('th_amount')} *`}
              value={dlg.amount} onChange={(v) => setDlg({ ...dlg, amount: v })} />
            {dlg.kind === 'open' ? <T variant="small" style={{ marginBottom: 8 }}>{t('cash_recorded_balance_any_difference_is_recorded', [fmtMoney(cur, currency)])}</T> : null}
            {dlg.kind === 'close' ? <T variant="small" style={{ marginBottom: 8 }}>{t('cash_recorded_balance_any_difference_is_recorded_2', [fmtMoney(cur, currency)])}</T> : null}
            {dlg.kind === 'adjustment' ? <T variant="small" style={{ marginBottom: 8 }}>{t('cash_recorded_balance_only_the_difference_will', [fmtMoney(cur, currency)])}</T> : null}
            {['open', 'close', 'adjustment'].includes(dlg.kind) && counted !== null && round2(counted - cur) !== 0 ? (
              <T style={{ fontWeight: '700', marginBottom: 8 }} color={theme.warning}>{t('cash_adjustment')}: {round2(counted - cur) > 0 ? '+' : ''}{fmtMoney(round2(counted - cur), currency)}</T>
            ) : null}
            {dlg.kind !== 'open' ? (
              <Input label={dlg.kind === 'close' ? t('notes') : dlg.kind === 'adjustment' ? `${t('adjust_reason')} *` : dlg.kind === 'withdrawal' ? `${t('th_reason')} *` : t('th_reason')}
                value={dlg.reason} onChangeText={(v) => setDlg({ ...dlg, reason: v })}
                placeholder={dlg.kind === 'close' ? t('cash_close_shift') : dlg.kind === 'adjustment' ? t('cash_give_the_reason_for_the_adjustment') : dlg.kind === 'withdrawal' ? t('cash_expenses_or_other') : t('cash_cash_deposit')} />
            ) : null}
          </View>
        ) : null}
      </Dialog>
    </Screen>
  );
}
