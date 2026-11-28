// Suppliers — same as the desktop list: totals (suppliers, total owed, suppliers with a balance),
// search by company, contact, phone, e-mail or notes, balance per supplier.
import React, { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { useApp } from '../../state';
import { Screen, Card, Row, Stat, ListItem, SearchBar, Button, Badge, fmtMoney, Empty, T } from '../../ui';
import { api } from '../../services/api';

export default function Suppliers() {
  const { t, theme, currency } = useApp();
  const router = useRouter();
  const [q, setQ] = useState('');
  const [all, setAll] = useState([]);
  const load = useCallback(() => setAll(api.debt.getSuppliers({}) || []), []);
  useFocusEffect(load);
  const s = q.trim().toLowerCase();
  const list = s ? all.filter((x) => [x.company_name, x.contact_name, x.phone, x.email, x.notes].some((v) => String(v || '').toLowerCase().includes(s))) : all;
  const totalDebt = all.reduce((a, x) => a + (parseFloat(x.total_debt) || 0), 0);
  return (
    <Screen title={t('suppliers_title')} onRefresh={load} headerRight={() => <Button small title={`+ ${t('add_supplier')}`} onPress={() => router.push('/suppliers/new')} />}>
      <T variant="small" style={{ marginBottom: 8 }}>{t('suppliers_subtitle')}</T>
      <Row wrap gap={8} style={{ marginBottom: 12 }}>
        <Stat label={t('stat_total_suppliers')} value={String(all.length)} />
        <Stat label={t('stat_supplier_debts')} value={fmtMoney(totalDebt, currency)} color={theme.danger} />
        <Stat label={t('stat_suppliers_with_debts')} value={String(all.filter((x) => (parseFloat(x.total_debt) || 0) > 0).length)} color={theme.warning} />
      </Row>
      <SearchBar value={q} onChangeText={setQ} placeholder={t('sup_search_by_company_contact_phone_or')} />
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {list.length ? list.map((x) => (
          <ListItem key={x.id} title={x.company_name} subtitle={[x.contact_name, x.phone, x.email].filter(Boolean).join(' · ')}
            right={x.total_debt > 0 ? <Badge text={fmtMoney(x.total_debt, currency)} color={theme.danger} /> : null}
            onPress={() => router.push(`/suppliers/${x.id}`)} />
        )) : <Empty />}
      </Card>
    </Screen>
  );
}
