// Stock movements — same as the desktop: search (product, barcode, reason, customer, supplier),
// operation type, category, period (today / 7 days / 30 days / custom / all), totals (movements,
// in qty + value, out qty + value, adjustments + net), details of each movement, all movements of
// one product, Excel export and printable report.
import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useApp } from '../../state';
import { Screen, Card, T, Row, Button, Input, SearchBar, Segmented, Badge, Stat, Dialog, ListItem, fmtDate, fmtMoney, Empty, showError } from '../../ui';
import { api } from '../../services/api';
import { trData } from '../../i18n';
import { exportSheets } from '../../services/excelExport';
import { reportHtml } from '../../services/print/documents';
import { sharePdf } from '../../services/print/printers';

const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function Movements() {
  const { t, theme, currency } = useApp();
  const params = useLocalSearchParams();
  const [q, setQ] = useState(params.barcode ? String(params.barcode) : '');
  const [type, setType] = useState('');
  const [cat, setCat] = useState(null);
  const [period, setPeriod] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [list, setList] = useState([]);
  const [cats, setCats] = useState([]);
  const [detail, setDetail] = useState(null);

  const load = useCallback((over = {}) => {
    const s = { q, type, cat, from, to, ...over };
    const p = { limit: 1000 };
    if (s.q.trim()) p.search = s.q.trim();
    if (s.type) p.movement_type = s.type;
    if (s.cat) p.category_id = s.cat;
    if (s.from) p.date_from = s.from;
    if (s.to) p.date_to = s.to;
    setList(api.inventory.getMovements(p) || []);
    setCats(api.inventory.getCategories() || []);
  }, [q, type, cat, from, to]);
  useFocusEffect(useCallback(() => load(), [load]));

  function choosePeriod(pd) {
    setPeriod(pd);
    if (pd === 'custom') return;
    const now = new Date();
    let f = ''; let tt = '';
    if (pd === 'today') { f = localDate(now); tt = f; }
    else if (pd === '7') { f = localDate(new Date(now - 6 * 86400000)); tt = localDate(now); }
    else if (pd === '30') { f = localDate(new Date(now - 29 * 86400000)); tt = localDate(now); }
    setFrom(f); setTo(tt);
    load({ from: f, to: tt });
  }

  function reset() {
    setQ(''); setType(''); setCat(null); setPeriod('all'); setFrom(''); setTo('');
    load({ q: '', type: '', cat: null, from: '', to: '' });
  }

  let inQty = 0; let inVal = 0; let outQty = 0; let outVal = 0; let adjCount = 0; let adjNet = 0;
  list.forEach((m) => {
    const qn = parseInt(m.quantity, 10) || 0;
    const v = Math.abs(qn) * (parseFloat(m.unit_price) || 0);
    if (m.movement_type === 'in') { inQty += Math.abs(qn); inVal += v; }
    else if (m.movement_type === 'out') { outQty += Math.abs(qn); outVal += v; }
    else { adjCount++; adjNet += qn; }
  });

  const meta = (m) => {
    const qn = parseInt(m.quantity, 10) || 0;
    if (m.movement_type === 'in') return { sign: '+', color: theme.success, label: t('in_supply') };
    if (m.movement_type === 'out') return { sign: '-', color: theme.danger, label: t('out_sale') };
    return { sign: qn > 0 ? '+' : '', color: theme.primary, label: t('manual_adj') };
  };
  const name = (m) => m.product_name || m.product_name_ar || m.product_name_fr || '—';

  const rows = () => list.map((m) => ({
    [t('th_datetime')]: fmtDate(m.created_at), [t('th_product')]: name(m), [t('barcode')]: m.product_barcode || '',
    [t('all_operations')]: meta(m).label, [t('quantity')]: `${meta(m).sign}${Math.abs(parseInt(m.quantity, 10) || 0)}`,
    [t('unit_price')]: Number(m.unit_price) || 0, [t('mov_reason_and_description')]: trData(m.reason) || '',
    [t('mov_related_party_customer_supplier')]: m.customer_name || m.supplier_name || '', [t('mov_user_who_performed_it')]: m.user_name || ''
  }));

  const run = async (fn) => { try { await fn(); } catch (err) { showError(err); } };
  const periodText = from || to ? `${from || '...'} → ${to || '...'}` : t('all');

  return (
    <Screen title={t('movements_title')} onRefresh={() => load()}>
      <SearchBar value={q} onChangeText={setQ} placeholder={t('search_movements_placeholder')} onSubmit={() => load()} />
      <Segmented value={type} onChange={(v) => { setType(v); load({ type: v }); }} options={[
        { value: '', label: t('all_operations') }, { value: 'in', label: t('in_supply') }, { value: 'out', label: t('out_sale') }, { value: 'adjustment', label: t('manual_adj') }
      ]} />
      {cats.length ? <Segmented value={cat} onChange={(v) => { setCat(v); load({ cat: v }); }} options={[{ value: null, label: t('all_categories') }, ...cats.map((c) => ({ value: c.id, label: `${c.icon || ''} ${c.name_ar}`.trim() }))]} /> : null}
      <Segmented value={period} onChange={choosePeriod} options={[
        { value: 'all', label: t('all') }, { value: 'today', label: t('today') }, { value: '7', label: t('last_7_days') }, { value: '30', label: t('last_30_days') }, { value: 'custom', label: t('custom') }
      ]} />
      {period === 'custom' ? (
        <Row>
          <Input value={from} onChangeText={setFrom} placeholder="YYYY-MM-DD" style={{ flex: 1, marginBottom: 0 }} />
          <Input value={to} onChangeText={setTo} placeholder="YYYY-MM-DD" style={{ flex: 1, marginBottom: 0 }} />
          <Button small title={t('apply')} onPress={() => load()} />
        </Row>
      ) : null}
      <Row wrap gap={6} style={{ marginVertical: 10 }}>
        <Button small variant="secondary" title={t('reset')} onPress={reset} />
        <Button small variant="secondary" icon="📊" title={t('export_excel')} onPress={() => run(() => exportSheets(`movements_${localDate()}`, [{ name: t('movements_title'), rows: rows() }]))} />
        <Button small variant="secondary" icon="🖨️" title="PDF" onPress={() => run(() => sharePdf(reportHtml({
          title: t('movements_title'), period: periodText,
          summary: [[t('total_movements'), String(list.length)], [t('total_in_qty'), `+${inQty}`], [t('total_out_qty'), `-${outQty}`], [t('total_adjustments'), String(adjCount)]],
          columns: Object.keys(rows()[0] || {}).map((k) => ({ key: k, label: k })),
          rows: rows()
        }), 'A4', `movements_${localDate()}`))} />
      </Row>

      <Row wrap gap={8} style={{ marginBottom: 12 }}>
        <Stat label={t('total_movements')} value={String(list.length)} />
        <Stat label={t('total_in_qty')} value={`+${inQty}`} color={theme.success} />
        <Stat label={t('total_out_qty')} value={`-${outQty}`} color={theme.danger} />
        <Stat label={t('total_adjustments')} value={`${adjCount} (${adjNet >= 0 ? '+' : ''}${adjNet})`} color={theme.primary} />
      </Row>
      {inVal || outVal ? <T variant="small" style={{ marginBottom: 8 }}>{t('in_supply')}: {fmtMoney(inVal, currency)} · {t('out_sale')}: {fmtMoney(outVal, currency)}</T> : null}

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {list.length ? list.slice(0, 500).map((m) => {
          const mm = meta(m);
          return (
            <ListItem key={m.id} title={name(m)}
              subtitle={`${fmtDate(m.created_at)} · ${m.user_name || '—'}${m.customer_name || m.supplier_name ? ` · ${m.customer_name || m.supplier_name}` : ''}${m.reason ? ` · ${trData(m.reason)}` : ''}`}
              right={<Badge text={`${mm.label} ${mm.sign}${Math.abs(parseInt(m.quantity, 10) || 0)}`} color={mm.color} />}
              onPress={() => setDetail(m)} />
          );
        }) : <Empty text={q || type || cat || from ? t('mov_try_changing_the_criteria_or_clearing') : t('mov_no_stock_movements_recorded_yet')} />}
      </Card>
      <T variant="muted" style={{ textAlign: 'center', marginTop: 8 }}>{t('mov_showing_stock_movement_s', [list.length])}</T>

      <Dialog visible={!!detail} onClose={() => setDetail(null)} title={detail ? t('mov_stock_movement_details', [detail.id]) : ''} footer={detail ? (
        <Row>
          <Button variant="secondary" title={t('close')} onPress={() => setDetail(null)} style={{ flex: 1 }} />
          {detail.product_barcode ? <Button title={t('mov_view_all_movements_of_this_product')} onPress={() => { const b = detail.product_barcode; setDetail(null); setQ(b); load({ q: b }); }} style={{ flex: 1.5 }} /> : null}
        </Row>
      ) : null}>
        {detail ? (
          <View>
            {[
              [t('th_product'), name(detail)],
              [t('exch_barcode_2'), detail.product_barcode || '—'],
              [t('all_operations'), meta(detail).label],
              [t('mov_quantity_in_this_movement'), `${meta(detail).sign}${Math.abs(parseInt(detail.quantity, 10) || 0)}`],
              [t('unit_price'), fmtMoney(detail.unit_price || 0, currency)],
              [t('mov_total_value'), fmtMoney(Math.abs(parseInt(detail.quantity, 10) || 0) * (parseFloat(detail.unit_price) || 0), currency)],
              [t('mov_reason_and_description'), trData(detail.reason) || '—'],
              [t('mov_reference'), detail.reference_type ? `${detail.reference_type} #${detail.reference_id || ''}` : '—'],
              [t('mov_related_party_customer_supplier'), detail.customer_name || detail.supplier_name || '—'],
              [t('mov_user_who_performed_it'), detail.user_name || t('mov_unknown')],
              [t('th_datetime'), fmtDate(detail.created_at)]
            ].map(([k, v]) => (
              <Row key={k} style={{ justifyContent: 'space-between', marginBottom: 6, alignItems: 'flex-start' }}>
                <T variant="muted" style={{ flex: 1 }}>{k}</T>
                <T style={{ flex: 1.4, fontWeight: '600', textAlign: 'right' }}>{v}</T>
              </Row>
            ))}
          </View>
        ) : null}
      </Dialog>
    </Screen>
  );
}
