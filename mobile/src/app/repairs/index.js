// Repairs — same as the desktop: stage filters with counts (all / each stage / cancelled),
// search, cards with device, problem, customer, phone, message language, progress, money
// (total + remaining, or estimate), warnings (waiting for pickup, late, payment overdue),
// priority, the next-step button and quick actions (view, edit, notify, print, delete).
import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useApp } from '../../state';
import { Screen, Card, T, Row, SearchBar, Segmented, Button, Badge, fmtDate, fmtMoney, ScannerModal, confirm, notify, showError } from '../../ui';
import { api, settingsMap } from '../../services/api';
import { CM } from '../../services/messaging';

export const STAGES = ['received', 'checking', 'repairing', 'ready', 'delivered'];
export const ALL_STATUSES = [...STAGES, 'cancelled'];
export const stageColor = (theme, s) => ({
  received: theme.info, checking: theme.warning, repairing: theme.warning, ready: theme.success, delivered: theme.textMuted, cancelled: theme.danger
}[s] || theme.info);
export const statusLabel = (t, s) => (t(`rpx_st_${s}`) !== `rpx_st_${s}` ? t(`rpx_st_${s}`) : t(`status_${s}`));
export const deviceName = (r) => [r.device_type, r.device_brand, r.device_model].filter(Boolean).join(' ');
export const remainingOf = (r) => {
  const base = Number(r.total_cost) > 0 ? Number(r.total_cost) : Number(r.estimated_cost) || 0;
  return Math.max(0, Math.round((base - (Number(r.advance_paid) || 0)) * 100) / 100);
};
export const isLocked = (s) => s === 'delivered' || s === 'cancelled';
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysSince = (v) => { const d = new Date(String(v || '').replace(' ', 'T')); return isNaN(d) ? 0 : Math.floor((Date.now() - d) / 86400000); };

export default function Repairs() {
  const { t, theme, currency, user } = useApp();
  const router = useRouter();
  const [filter, setFilter] = useState('');
  const [q, setQ] = useState('');
  const [all, setAll] = useState([]);
  const [scan, setScan] = useState(false);

  const load = useCallback(() => setAll(api.repair.getRepairs({ search: q.trim() || undefined, limit: 300 }) || []), [q]);
  useFocusEffect(load);

  const count = (s) => all.filter((r) => r.status === s).length;
  const list = filter ? all.filter((r) => r.status === filter) : all;
  const defLang = CM.normalizeLanguage(settingsMap().default_message_language) || 'ar';

  function advance(r, next) {
    if (next === 'delivered') return router.push({ pathname: `/repairs/${r.id}`, params: { deliver: '1' } });
    try {
      api.repair.updateStatus({ id: r.id, status: next, notes: null, user_id: user.id });
      notify(t('status_updated_success'));
      load();
      if (next === 'ready' && r.customer_phone) {
        confirm(t('rp_ask_notify'), () => router.push({ pathname: `/repairs/${r.id}`, params: { notify: '1' } }), { destructive: false });
      }
    } catch (err) { showError(err); }
  }

  function remove(r) {
    confirm(t('rpx_delete_confirm', { v: r.ticket_number }), () => {
      try { api.repair.deleteRepair({ id: r.id, user_id: user.id }); notify(t('rpx_deleted')); load(); } catch (err) { showError(err); }
    });
  }

  return (
    <Screen title={t('rpx_page_title')} onRefresh={load} headerRight={() => <Button small title={`+ ${t('rpx_new_ticket')}`} onPress={() => router.push('/repairs/new')} />}>
      <SearchBar value={q} onChangeText={setQ} placeholder={t('rpx_search_ph')} onScan={() => setScan(true)} onSubmit={load} />
      <Segmented value={filter} onChange={setFilter} options={[
        { value: '', label: `${t('rp_all')} ${all.length}` },
        ...STAGES.map((s) => ({ value: s, label: `${t(`rp_stage_${s}`)} ${count(s)}` })),
        ...(count('cancelled') ? [{ value: 'cancelled', label: `${t('rp_cancelled')} ${count('cancelled')}` }] : [])
      ]} />

      {list.length === 0 ? (
        <Card style={{ alignItems: 'center' }}>
          <T variant="muted" style={{ marginBottom: 10, textAlign: 'center' }}>{q ? t('rp_empty_search', { v: q }) : filter ? t('rp_empty_stage') : t('rp_empty_all')}</T>
          {filter ? <Button variant="outline" title={t('rp_show_all')} onPress={() => setFilter('')} /> : <Button title={`+ ${t('rpx_new_ticket')}`} onPress={() => router.push('/repairs/new')} />}
        </Card>
      ) : list.map((r) => {
        const idx = STAGES.indexOf(r.status);
        const next = idx >= 0 && idx < STAGES.length - 1 ? STAGES[idx + 1] : null;
        const total = Number(r.total_cost) || 0;
        const estimate = Number(r.estimated_cost) || 0;
        const remaining = Math.max(0, Math.round((total - (Number(r.advance_paid) || 0)) * 100) / 100);
        let flag = null;
        if (r.status === 'ready' && daysSince(r.updated_at || r.received_at) >= 3) flag = <Badge text={t('rp_waiting', { v: fmtDate(r.updated_at || r.received_at, false) })} color={theme.warning} />;
        else if (r.expected_delivery && ['received', 'checking', 'repairing'].includes(r.status) && String(r.expected_delivery).slice(0, 10) < today()) flag = <Badge text={t('rp_overdue')} color={theme.danger} />;
        else if (r.payment_due_date && remaining > 0 && String(r.payment_due_date).slice(0, 10) < today()) flag = <Badge text={t('rpx_payment_overdue')} color={theme.danger} />;
        const lang = (r.effective_message_language || defLang).toUpperCase();
        return (
          <Card key={r.id} onPress={() => router.push(`/repairs/${r.id}`)} style={{ padding: 12, borderStartWidth: 4, borderStartColor: stageColor(theme, r.status) }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T style={{ fontWeight: '800' }} color={theme.primary}>{r.ticket_number}</T>
              <T variant="small">{fmtDate(r.received_at, false)}</T>
            </Row>
            <T style={{ fontWeight: '700', marginTop: 4 }}>{deviceName(r) || '—'}</T>
            {r.problem_description ? <T variant="muted" numberOfLines={2}>{r.problem_description}</T> : null}
            <T variant="small" style={{ marginTop: 2 }}>👤 {r.customer_name || t('rp_no_customer')}{r.customer_phone ? ` · ${r.customer_phone}` : ''} · 🌐 {lang}</T>
            <Row style={{ marginTop: 8 }} gap={3}>
              {STAGES.map((s, i) => <View key={s} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: r.status !== 'cancelled' && i <= idx ? stageColor(theme, r.status) : theme.border }} />)}
            </Row>
            <Row wrap gap={6} style={{ marginTop: 6 }}>
              <Badge text={statusLabel(t, r.status)} color={stageColor(theme, r.status)} />
              {r.priority === 'urgent' || r.priority === 'high' ? <Badge text={t(r.priority === 'urgent' ? 'rp_p_urgent' : 'rp_p_high')} color={theme.danger} /> : null}
              {flag}
              <View style={{ flex: 1 }} />
              {total > 0 ? (
                <T style={{ fontWeight: '700' }}>{fmtMoney(total, currency)} <T variant="small" color={remaining > 0 ? theme.danger : theme.success}>{remaining > 0 ? t('rp_remaining', { v: fmtMoney(remaining, currency) }) : t('rp_fully_paid')}</T></T>
              ) : estimate > 0 ? <T variant="muted">≈ {fmtMoney(estimate, currency)} ({t('rp_estimate')})</T> : <T variant="small">{t('rp_cost_unset')}</T>}
            </Row>
            <Row wrap gap={6} style={{ marginTop: 8 }}>
              {next ? <Button small title={t(`rp_next_${r.status}`)} onPress={() => advance(r, next)} /> : null}
              {!isLocked(r.status) ? <Button small variant="secondary" icon="✏️" title="" onPress={() => router.push({ pathname: '/repairs/new', params: { edit: String(r.id) } })} /> : null}
              {r.status !== 'cancelled' ? <Button small variant={r.status === 'ready' && !r.sms_sent ? 'warning' : 'secondary'} icon="💬" title="" onPress={() => router.push({ pathname: `/repairs/${r.id}`, params: { notify: '1' } })} /> : null}
              {r.status !== 'delivered' ? <Button small variant="danger" icon="🗑️" title="" onPress={() => remove(r)} /> : null}
            </Row>
          </Card>
        );
      })}

      <ScannerModal visible={scan} onClose={() => setScan(false)} onScanned={(code) => {
        setScan(false);
        const r = api.repair.getRepairs({ search: code, limit: 1 })[0];
        if (r) router.push(`/repairs/${r.id}`); else setQ(code);
      }} />
    </Screen>
  );
}
