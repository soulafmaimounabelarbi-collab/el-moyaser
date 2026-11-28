// Zakat — same as the desktop: fiscal year, stock valuation (selling / cost), editable amounts with
// "load" buttons (stock value, cash balance, customer debts, supplier debts), gold price and nisab
// (saved to settings), notes; live result (net base, nisab value, 2.5 %, verdict, amount due);
// save, update a saved year (asks before replacing an existing year), load a record into the form,
// delete a record, start a new calculation.
import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useApp } from '../state';
import { Screen, Card, T, Row, Button, NumberInput, Input, Segmented, ListItem, Divider, Badge, fmtMoney, fmtDate, showError, notify, confirm } from '../ui';
import { api } from '../services/api';

const RATE = 0.025;
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

export default function Zakat() {
  const { t, theme, settings, currency, user } = useApp();
  const blank = () => ({ year: String(new Date().getFullYear()), valuation: 'selling', inventory: '0', cash: '0', receivables: '0', payables: '0', notes: '' });
  const [f, setF] = useState(blank);
  const [gold, setGold] = useState(String(settings.gold_price_per_gram || 6000));
  const [grams, setGrams] = useState(String(settings.zakat_nisab_gold || 85));
  const [activeId, setActiveId] = useState(null);
  const [records, setRecords] = useState([]);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));

  const loadRecords = useCallback(() => { const r = api.zakat.getRecords() || []; setRecords(r); return r; }, []);
  useFocusEffect(loadRecords);

  function stockValue(valuation) {
    const products = api.inventory.getProducts({}) || [];
    return products.filter((p) => p.status !== 'inactive' && Number(p.quantity) > 0)
      .reduce((s, p) => s + Number(p.quantity) * (Number(valuation === 'cost' ? p.purchase_price : p.selling_price) || 0), 0);
  }
  const fillInventory = (valuation = f.valuation) => setF((x) => ({ ...x, inventory: stockValue(valuation).toFixed(2) }));
  const fillCash = () => setF((x) => ({ ...x, cash: (Number(api.cash.getBalance().current) || 0).toFixed(2) }));
  function fillDebts(which) {
    try {
      const c = api.zakat.calculate({ valuation_method: f.valuation }) || {};
      if (which === 'receivables') { set('receivables')(Number(c.customer_debts_total || 0).toFixed(2)); notify(t('zakat_customer_debts_loaded')); }
      else { set('payables')(Number(c.supplier_debts_total || 0).toFixed(2)); notify(t('zakat_supplier_debts_loaded')); }
    } catch (err) { showError(err); }
  }

  useEffect(() => { fillInventory('selling'); fillCash(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function saveCriteria() {
    const up = {};
    if (num(gold) > 0) up.gold_price_per_gram = String(num(gold));
    if (num(grams) > 0) up.zakat_nisab_gold = String(num(grams));
    if (Object.keys(up).length) { try { api.settings.set({ settings: up }); } catch (_) { /* optional */ } }
  }

  const net = Math.max(0, num(f.inventory) + num(f.cash) + num(f.receivables) - num(f.payables));
  const nisabValid = num(gold) > 0 && num(grams) > 0;
  const nisab = nisabValid ? num(gold) * num(grams) : 0;
  const due = nisabValid && net > 0 && net >= nisab;
  const amount = due ? net * RATE : 0;
  const m = (v) => fmtMoney(v, currency);

  function persist(id) {
    const data = {
      id, year_label: f.year.trim(), inventory_value: num(f.inventory), cash_amount: num(f.cash), customer_debts_total: num(f.receivables),
      supplier_debts_total: num(f.payables), net_zakatable_amount: net, nisab_value: nisab, zakat_amount: amount,
      valuation_method: f.valuation, notes: f.notes.trim(), user_id: user.id
    };
    try {
      let newId = id;
      if (id) api.zakat.updateRecord(data);
      else { const res = api.zakat.saveRecord(data); newId = res && res.id ? res.id : null; }
      saveCriteria();
      setActiveId(newId);
      notify(t('zakat_saved_success'));
      loadRecords();
    } catch (err) { showError(err); }
  }

  function save() {
    const year = f.year.trim();
    if (!year) return notify(t('required'));
    if (!nisabValid) return notify(t('zakat_enter_gold_first'));
    const list = loadRecords();
    const dup = list.find((r) => String(r.year_label).trim() === year && (!activeId || r.id !== activeId));
    if (activeId) confirm(t('zakat_confirm_update').replace('{year}', year), () => persist(activeId), { destructive: false });
    else if (dup) confirm(t('zakat_confirm_duplicate').replace('{year}', year), () => persist(dup.id), { destructive: false });
    else persist(null);
  }

  function loadIntoForm(r) {
    setActiveId(r.id);
    setF({
      year: r.year_label || '', valuation: r.valuation_method || 'selling', inventory: Number(r.inventory_value || 0).toFixed(2),
      cash: Number(r.cash_amount || 0).toFixed(2), receivables: Number(r.customer_debts_total || 0).toFixed(2),
      payables: Number(r.supplier_debts_total || 0).toFixed(2), notes: r.notes || ''
    });
    notify(t('zakat_loaded_into_form').replace('{year}', r.year_label));
  }

  function reset() {
    setActiveId(null);
    setF(blank());
    fillInventory('selling'); fillCash();
    notify(t('zakat_new_calc_started'));
  }

  function remove(r) {
    confirm(t('zakat_confirm_delete').replace('{year}', r.year_label), () => {
      try { api.zakat.deleteRecord({ id: r.id }); notify(t('zakat_deleted_success')); if (activeId === r.id) reset(); loadRecords(); } catch (err) { showError(err); }
    });
  }

  const fillBtn = (title, onPress) => <Button small variant="secondary" title={title} onPress={onPress} style={{ marginTop: -4, marginBottom: 10 }} />;

  return (
    <Screen title={t('zakat_title')} onRefresh={loadRecords} headerRight={() => <Button small variant="secondary" title={t('new_calculation')} onPress={reset} />}>
      <T variant="small" style={{ marginBottom: 8 }}>{t('zakat_subtitle')}</T>
      <Card>
        <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <T variant="h2">{t('zakat_calc')}</T>
          {activeId ? <Badge text={t('zakat_edit_badge_year').replace('{year}', f.year)} color={theme.warning} /> : null}
        </Row>
        <Input label={t('zakat_year')} value={f.year} onChangeText={set('year')} placeholder={t('zakat_year_placeholder')} />
        <T variant="muted" style={{ marginBottom: 4 }}>{t('valuation_method')}</T>
        <Segmented value={f.valuation} onChange={(v) => { set('valuation')(v); fillInventory(v); }} options={[{ value: 'selling', label: t('valuation_selling') }, { value: 'cost', label: t('valuation_cost') }]} />
        <NumberInput label={`${t('inventory_value')} (${currency})`} value={f.inventory} onChange={set('inventory')} />
        {fillBtn(`🔄 ${t('load_from_inventory')}`, () => fillInventory())}
        <NumberInput label={`${t('cash_on_hand')} (${currency})`} value={f.cash} onChange={set('cash')} />
        {fillBtn(`💵 ${t('from_cash')}`, fillCash)}
        <NumberInput label={`${t('receivables')} (${currency})`} value={f.receivables} onChange={set('receivables')} placeholder={t('receivables_hint')} />
        {fillBtn(`👥 ${t('load_customer_debts')}`, () => fillDebts('receivables'))}
        <NumberInput label={`${t('payables')} (${currency})`} value={f.payables} onChange={set('payables')} placeholder={t('payables_hint')} />
        {fillBtn(`🚚 ${t('load_supplier_debts')}`, () => fillDebts('payables'))}
        <View style={{ backgroundColor: theme.surfaceAlt, borderRadius: 10, padding: 10, marginBottom: 10 }}>
          <T style={{ fontWeight: '700' }}>{t('zakat_criteria_box_title')}</T>
          <T variant="small" style={{ marginBottom: 6 }}>{t('zakat_criteria_saved_auto')}</T>
          <Row>
            <NumberInput label={`${t('gold_price_per_g')} (${currency})`} value={gold} onChange={setGold} onEndEditing={saveCriteria} style={{ flex: 1 }} />
            <NumberInput label={t('nisab_gold_g')} value={grams} onChange={setGrams} onEndEditing={saveCriteria} style={{ flex: 1 }} />
          </Row>
        </View>
        <Input label={t('notes')} value={f.notes} onChangeText={set('notes')} placeholder={t('zakat_notes_placeholder')} multiline />
      </Card>

      <Card style={{ borderWidth: 2, borderColor: theme.primary }}>
        <T variant="muted" style={{ textAlign: 'center' }}>{t('zakat_base')}</T>
        <T variant="big" color={theme.primary} style={{ textAlign: 'center' }}>{m(net)}</T>
        <T variant="small" style={{ textAlign: 'center' }}>{t('zakat_base_formula_hint')}</T>
        <Divider />
        <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('nisab')}:</T><T style={{ fontWeight: '700' }}>{nisabValid ? m(nisab) : '—'}</T></Row>
        <Row style={{ justifyContent: 'space-between' }}><T variant="muted">{t('zakat_rate')}:</T><T style={{ fontWeight: '700' }}>2.5% ({t('quarter_tenth')})</T></Row>
        <View style={{ borderRadius: 8, padding: 10, marginVertical: 8, backgroundColor: `${!nisabValid ? theme.danger : due ? theme.warning : theme.success}1f` }}>
          <T style={{ textAlign: 'center', fontWeight: '700' }} color={!nisabValid ? theme.danger : due ? theme.warning : theme.success}>
            {!nisabValid ? t('zakat_verdict_invalid') : due ? t('above_nisab') : t('below_nisab')}
          </T>
        </View>
        <T variant="muted" style={{ textAlign: 'center' }}>{t('zakat_due_amt')}</T>
        <T variant="big" color={theme.warning} style={{ textAlign: 'center', fontSize: 32 }}>{m(amount)}</T>
        <Button big icon="✓" title={t('save_zakat')} onPress={save} style={{ marginTop: 10 }} />
      </Card>

      <T variant="h2" style={{ marginBottom: 8 }}>{t('zakat_history')}</T>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {records.length === 0 ? <View style={{ padding: 14 }}><T variant="muted">{t('noData')}</T></View> : records.map((r) => (
          <ListItem key={r.id} title={`${r.year_label}${activeId === r.id ? ' ✏️' : ''}`}
            subtitle={`${fmtDate(r.created_at, false)} · ${t('zakat_base')}: ${m(r.net_zakatable_amount)}`}
            right={(
              <Row gap={6}>
                <T style={{ fontWeight: '700' }} color={theme.warning}>{m(r.zakat_amount)}</T>
                <Button small variant="danger" title="🗑️" onPress={() => remove(r)} />
              </Row>
            )}
            onPress={() => loadIntoForm(r)} />
        ))}
      </Card>
    </Screen>
  );
}
