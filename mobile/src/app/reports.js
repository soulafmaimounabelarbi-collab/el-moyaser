// Reports: sales, profit and maintenance for a period, exported as PDF or Excel.
import React, { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { View } from 'react-native';
import { useApp } from '../state';
import { Screen, Card, T, Row, Button, Input, Segmented, Stat, ListItem, fmtMoney, fmtDate, showError, today } from '../ui';
import { api } from '../services/api';
import { reportHtml } from '../services/print/documents';
import { sharePdf } from '../services/print/printers';
import { exportSheets } from '../services/excelExport';

const daysAgo = (n) => { const d = new Date(Date.now() - n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export default function Reports() {
  const { t, theme, currency } = useApp();
  const [kind, setKind] = useState('sales');
  const [period, setPeriod] = useState('today');
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [data, setData] = useState(null);

  const load = useCallback((range) => {
    const p = range || { from, to };
    if (p.from > p.to) { showError(new Error(t('start_date_before_end'))); return; }
    setData({
      sales: api.report.getSalesReport(p),
      profit: api.report.getProfitReport(p),
      repairs: api.report.getRepairReport(p),
      repairList: api.repair.getRepairs({ limit: 1000 }).filter((r) => (r.created_at || '').slice(0, 10) >= p.from && (r.created_at || '').slice(0, 10) <= p.to)
    });
  }, [from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  useFocusEffect(useCallback(() => load(), [load]));

  function choosePeriod(pd) {
    setPeriod(pd);
    if (pd === 'custom') return;
    const r = { from: pd === 'week' ? daysAgo(6) : pd === 'month' ? daysAgo(29) : pd === 'year' ? daysAgo(364) : today(), to: today() };
    setFrom(r.from); setTo(r.to); load(r);
  }
  if (!data) return <Screen title={t('m.tile_reports')} />;
  const { sales, profit, repairs, repairList } = data;
  const periodText = `${from} → ${to}`;
  const m = (v) => fmtMoney(v, currency);

  const defs = {
    sales: {
      title: t('m.report_sales'),
      summary: [[t('m.sales_count'), String(sales.totalSales)], [t('m.revenue'), m(sales.totalRevenue)], [t('m.discounts'), m(sales.totalDiscount)], [t('m.credit_sales'), String(sales.creditSales)]],
      columns: [{ key: 'invoice_number', label: t('m.invoice') }, { key: 'created_at', label: t('m.date'), format: (v) => fmtDate(v) }, { key: 'customer_name', label: t('m.customer') }, { key: 'payment_method', label: t('payment_method') }, { key: 'final_amount', label: t('m.total'), num: true, format: (v) => m(v) }],
      rows: sales.sales
    },
    profit: {
      title: t('m.report_profit'),
      summary: [[t('m.revenue'), m(profit.totalRevenue)], [t('m.cost'), m(profit.totalCost)], [t('m.net_profit'), m(profit.netProfit)], [t('m.margin'), `${profit.profitMargin}%`]],
      columns: [{ key: 'name_ar', label: t('m.product') }, { key: 'qty_sold', label: t('m.quantity'), num: true }, { key: 'revenue', label: t('m.revenue'), num: true, format: (v) => m(v) }, { key: 'cost', label: t('cost'), num: true, format: (v) => m(v) }, { key: 'profit', label: t('m.net_profit'), num: true, format: (v) => m(v) }],
      rows: profit.products
    },
    repairs: {
      title: t('m.report_repairs'),
      summary: [[t('m.tickets'), String(repairs.total)], [t('m.delivered'), String(repairs.completed)], [t('m.in_progress'), String(repairs.pending)], [t('m.revenue'), m(repairs.totalRevenue)]],
      columns: [{ key: 'ticket_number', label: t('m.ticket') }, { key: 'customer_name', label: t('m.customer') }, { key: 'status', label: t('m.stage'), format: (v) => t(`m.status_${v}`) }, { key: 'total_cost', label: t('m.total'), num: true, format: (v) => m(v) }],
      rows: repairList
    }
  };
  const d = defs[kind];

  async function pdf() {
    try { await sharePdf(reportHtml({ ...d, period: periodText }), 'A4', `${d.title} ${periodText}`); } catch (err) { showError(err); }
  }
  async function excel() {
    try {
      await exportSheets(`report_${kind}_${from}_${to}`, [
        { name: t('m.summary'), rows: d.summary.map(([k, v]) => ({ [t('m.item')]: k, [t('m.value')]: v })) },
        { name: d.title, rows: d.rows.map((r) => Object.fromEntries(d.columns.map((c) => [c.label, r[c.key]]))) }
      ]);
    } catch (err) { showError(err); }
  }

  return (
    <Screen title={t('m.tile_reports')} onRefresh={load}>
      <Segmented value={kind} onChange={setKind} options={[{ value: 'sales', label: t('m.report_sales') }, { value: 'profit', label: t('m.report_profit') }, { value: 'repairs', label: t('m.report_repairs') }]} />
      <Segmented value={period} onChange={choosePeriod} options={[
        { value: 'today', label: t('today') }, { value: 'week', label: t('last_7_days') }, { value: 'month', label: t('last_30_days') }, { value: 'year', label: t('last_365_days') }, { value: 'custom', label: t('custom') }
      ]} />
      {period === 'custom' ? <Card>
        <Row>
          <Input label={t('m.from')} value={from} onChangeText={setFrom} style={{ flex: 1 }} />
          <Input label={t('m.to')} value={to} onChangeText={setTo} style={{ flex: 1 }} />
        </Row>
        <Button title={t('generate_report')} variant="secondary" onPress={() => load()} />
      </Card> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
        {d.summary.map(([k, v]) => <Stat key={k} label={k} value={v} />)}
      </View>
      <Row style={{ marginBottom: 12 }}>
        <Button icon="📄" title="PDF" style={{ flex: 1 }} onPress={pdf} />
        <Button icon="📊" title="Excel" variant="success" style={{ flex: 1 }} onPress={excel} />
      </Row>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {d.rows.slice(0, 200).map((r, i) => (
          <ListItem key={i} title={String(r[d.columns[0].key] ?? '')} subtitle={d.columns.slice(1, -1).map((c) => (c.format ? c.format(r[c.key], r) : r[c.key]) || '').join(' · ')}
            right={d.columns[d.columns.length - 1].format ? d.columns[d.columns.length - 1].format(r[d.columns[d.columns.length - 1].key]) : r[d.columns[d.columns.length - 1].key]} />
        ))}
      </Card>
      <T variant="small" color={theme.textMuted}>{periodText}</T>
    </Screen>
  );
}
