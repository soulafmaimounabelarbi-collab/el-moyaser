// Dashboard: today's revenue and sales, repairs in progress / ready, low stock, last 7 days.
import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useApp } from '../state';
import { Screen, Stat, Card, T, Row, ListItem, fmtMoney, fmtDate, Section } from '../ui';
import { api } from '../services/api';

export default function Dashboard() {
  const { t, theme, currency } = useApp();
  const router = useRouter();
  const [d, setD] = useState(null);
  const load = useCallback(() => setD(api.report.getDashboard()), []);
  useFocusEffect(load);
  if (!d) return <Screen title={t('m.tile_dashboard')} />;
  const max = Math.max(1, ...d.weekSales.map((w) => Number(w.total) || 0));
  return (
    <Screen title={t('m.tile_dashboard')} onRefresh={load}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
        <Stat label={t('m.today_revenue')} value={fmtMoney(d.todayRevenue, currency)} color={theme.success} />
        <Stat label={t('m.today_sales')} value={String(d.todaySalesCount)} />
        <Stat label={t('m.repairs_in_progress')} value={String(d.pendingRepairs)} color={theme.info} onPress={() => router.push('/repairs')} />
        <Stat label={t('m.repairs_ready')} value={String(d.readyRepairs)} color={theme.success} onPress={() => router.push('/repairs')} />
        <Stat label={t('m.low_stock')} value={String(d.lowStockCount)} color={d.lowStockCount ? theme.danger : undefined} onPress={() => router.push({ pathname: '/inventory', params: { filter: 'low' } })} />
        <Stat label={t('total_customers')} value={String(d.totalCustomers || 0)} onPress={() => router.push('/customers')} />
        <Stat label={t('m.expiring')} value={String(d.expiringProducts)} color={d.expiringProducts ? theme.warning : undefined} onPress={() => router.push({ pathname: '/inventory', params: { filter: 'expiring' } })} />
      </View>
      {d.lowStockCount > 0 ? <Card style={{ backgroundColor: `${theme.danger}12`, borderColor: theme.danger }} onPress={() => router.push({ pathname: '/inventory', params: { filter: 'low' } })}><T color={theme.danger}>⚠️ {t('low_stock_alert_text').replace('{count}', d.lowStockCount)}</T></Card> : null}
      {d.readyRepairs > 0 ? <Card style={{ backgroundColor: `${theme.success}12`, borderColor: theme.success }} onPress={() => router.push('/repairs')}><T color={theme.success}>✅ {t('ready_repairs_alert_text').replace('{count}', d.readyRepairs)}</T></Card> : null}
      {d.expiringProducts > 0 ? <Card style={{ backgroundColor: `${theme.warning}12`, borderColor: theme.warning }} onPress={() => router.push({ pathname: '/inventory', params: { filter: 'expiring' } })}><T color={theme.warning}>⏳ {t('expiring_alert_text').replace('{count}', d.expiringProducts)}</T></Card> : null}
      <Card>
        <T variant="h2" style={{ marginBottom: 10 }}>{t('m.last_7_days')}</T>
        <Row style={{ alignItems: 'flex-end', height: 140, justifyContent: 'space-between' }} gap={6}>
          {d.weekSales.map((w) => (
            <View key={w.date} style={{ flex: 1, alignItems: 'center' }}>
              <View style={{ width: '70%', height: Math.max(3, (Number(w.total) / max) * 110), backgroundColor: theme.primary, borderRadius: 4 }} />
              <T variant="small" style={{ marginTop: 4 }}>{w.date.slice(8)}/{w.date.slice(5, 7)}</T>
            </View>
          ))}
        </Row>
        <T variant="small" style={{ marginTop: 6 }}>{t('m.week_total')}: {fmtMoney(d.weekSales.reduce((a, w) => a + (Number(w.total) || 0), 0), currency)}</T>
      </Card>
      {d.repairsByStatus && Object.keys(d.repairsByStatus).length ? (
        <Card>
          <T variant="h2" style={{ marginBottom: 8 }}>{t('repairs_status_chart')}</T>
          {(() => {
            const entries = ['received', 'checking', 'repairing', 'ready', 'delivered', 'cancelled'].map((k) => [k, Number(d.repairsByStatus[k]) || 0]);
            const top = Math.max(1, ...entries.map(([, v]) => v));
            const colors = { received: theme.info, checking: theme.warning, repairing: theme.warning, ready: theme.success, delivered: theme.textMuted, cancelled: theme.danger };
            return entries.map(([k, v]) => (
              <Row key={k} style={{ marginBottom: 6 }}>
                <T variant="small" style={{ width: 90 }}>{t(`status_${k}`)}</T>
                <View style={{ flex: 1, height: 12, backgroundColor: theme.surfaceAlt, borderRadius: 6, overflow: 'hidden' }}>
                  <View style={{ width: `${(v / top) * 100}%`, height: 12, backgroundColor: colors[k] }} />
                </View>
                <T variant="small" style={{ width: 28, textAlign: 'right' }}>{v}</T>
              </Row>
            ));
          })()}
        </Card>
      ) : null}
      <Section title={t('m.recent_sales')}>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {d.recentSales.map((s) => <ListItem key={s.id} title={s.invoice_number} subtitle={fmtDate(s.created_at)} right={fmtMoney(s.final_amount, currency)} onPress={() => router.push({ pathname: '/pos/sales', params: { id: s.id } })} />)}
        </Card>
      </Section>
      <Section title={t('m.recent_repairs')}>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {d.recentRepairs.map((r) => <ListItem key={r.id} title={`${r.ticket_number} · ${r.customer_name || ''}`} subtitle={`${r.device_type || ''} ${r.device_model || ''}`} right={t(`m.status_${r.status}`)} onPress={() => router.push(`/repairs/${r.id}`)} />)}
        </Card>
      </Section>
    </Screen>
  );
}
