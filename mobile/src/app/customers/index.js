// Customers list.
import React, { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { useApp } from '../../state';
import { Screen, Card, ListItem, SearchBar, Button, Badge, fmtMoney, Empty } from '../../ui';
import { api } from '../../services/api';

export default function Customers() {
  const { t, theme, currency } = useApp();
  const router = useRouter();
  const [q, setQ] = useState('');
  const [list, setList] = useState([]);
  const load = useCallback(() => setList(api.pos.getCustomers({ search: q.trim() || undefined })), [q]);
  useFocusEffect(load);
  return (
    <Screen title={t('customers_title')} onRefresh={load} headerRight={() => <Button small title={`+ ${t('add_customer')}`} onPress={() => router.push('/customers/new')} />}>
      <SearchBar value={q} onChangeText={setQ} placeholder={t('m.search_customer')} />
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {list.length ? list.map((c) => (
          <ListItem key={c.id} title={c.full_name} subtitle={`${c.phone || '—'}${c.message_language ? ` · ${c.message_language.toUpperCase()}` : ''}${Number(c.debt_limit) > 0 ? ` · ${t('debt_limit')}: ${fmtMoney(c.debt_limit, currency)}` : ''}`}
            right={c.total_debt > 0 ? <Badge text={fmtMoney(c.total_debt, currency)} color={theme.danger} /> : null}
            onPress={() => router.push(`/customers/${c.id}`)} />
        )) : <Empty />}
      </Card>
    </Screen>
  );
}
