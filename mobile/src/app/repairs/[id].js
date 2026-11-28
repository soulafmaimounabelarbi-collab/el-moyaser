// Repair ticket — same as the desktop's ticket window: progress steps, customer & device, costs
// (labor, parts, estimate, advance, total, remaining, payment terms, due date), stage banner,
// technician notes, history; change to any status with notes and the amount collected on delivery;
// notify the customer (message type + language + editable text, WhatsApp or SMS); print the ticket,
// the phone sticker (size, copies, QR, problem); edit; delete. After a new ticket is saved the
// desktop's "what next" options appear (print ticket, sticker, notify).
import React, { useCallback, useEffect, useState } from 'react';
import { View, Switch } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '../../state';
import { Screen, Card, T, Row, Button, Badge, Input, NumberInput, Dialog, Segmented, fmtMoney, fmtDate, showError, notify, confirm } from '../../ui';
import { api, settingsMap } from '../../services/api';
import { STAGES, ALL_STATUSES, stageColor, statusLabel, deviceName, remainingOf, isLocked } from './index';
import { repairTicketHtml, repairStickerHtml } from '../../services/print/documents';
import { printDocument, sharePdf } from '../../services/print/printers';
import { CM } from '../../services/messaging';
import { trData } from '../../i18n';
import WhatsAppSheet from '../../components/WhatsAppSheet';

const MSG_EVENTS = ['repair_received', 'repair_diagnostic', 'repair_in_progress', 'repair_ready', 'repair_delivered', 'repair_payment_reminder', 'repair_cancelled'];

export default function RepairDetail() {
  const { id, saved, notify: openNotify, deliver } = useLocalSearchParams();
  const { t, theme, user, currency } = useApp();
  const router = useRouter();
  const [r, setR] = useState(null);
  const [history, setHistory] = useState([]);
  const [statusDlg, setStatusDlg] = useState(null);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [sticker, setSticker] = useState(null);
  const [post, setPost] = useState(false);

  const load = useCallback(() => {
    const x = api.repair.getRepair({ id: Number(id) });
    setR(x);
    try { setHistory((x && x.history) || api.repair.getHistory({ id: Number(id) }) || []); } catch (_) { setHistory([]); }
    return x;
  }, [id]);
  useFocusEffect(load);

  useEffect(() => {
    if (saved) setPost(true);
    if (openNotify) setNotifyOpen(true);
    if (deliver) setStatusDlg({ status: 'delivered', notes: '', collected: '' });
  }, [saved, openNotify, deliver]);

  if (!r) return <Screen title="" />;

  const run = async (fn) => { try { await fn(); } catch (err) { showError(err); } };
  const idx = STAGES.indexOf(r.status);
  const cancelled = r.status === 'cancelled';
  const locked = isLocked(r.status);
  const remaining = remainingOf(r);
  const settings = settingsMap();
  const defLang = CM.normalizeLanguage(settings.default_message_language) || 'ar';
  const custLang = CM.normalizeLanguage(r.message_language) || CM.normalizeLanguage(r.customer_message_language) || null;
  const lang = r.effective_message_language || custLang || defLang;
  const termsText = (() => {
    if (!r.payment_terms) return r.payment_terms_note || '';
    const label = t(`rpx_pt_${r.payment_terms}`);
    if (r.payment_terms === 'custom') return r.payment_terms_note || label;
    return r.payment_terms_note ? `${label} — ${r.payment_terms_note}` : label;
  })();
  const kv = (label, value, color, bold) => (value === undefined || value === null || value === '' ? null : (
    <Row key={label} style={{ justifyContent: 'space-between', marginBottom: 4, alignItems: 'flex-start' }}>
      <T variant="muted" style={{ flex: 1 }}>{label}</T>
      <T style={{ flex: 1.4, textAlign: 'right', fontWeight: bold ? '800' : '600' }} color={color}>{value}</T>
    </Row>
  ));

  function doStatus() {
    const { status, notes, collected } = statusDlg;
    run(() => {
      const payload = { id: r.id, status, notes: notes.trim() || null, user_id: user.id };
      if (status === 'delivered' && collected !== '') payload.collected_amount = collected;
      api.repair.updateStatus(payload);
      setStatusDlg(null);
      notify(t('status_updated_success'));
      const fresh = load();
      if (status === 'ready' && fresh && fresh.customer_phone) confirm(t('rp_ask_notify'), () => setNotifyOpen(true), { destructive: false });
    });
  }

  function remove() {
    confirm(t('rpx_delete_confirm', { v: r.ticket_number }), () => run(() => {
      api.repair.deleteRepair({ id: r.id, user_id: user.id });
      notify(t('rpx_deleted'));
      router.back();
    }));
  }

  const printTicket = () => run(async () => printDocument(await repairTicketHtml(r), 'A5'));

  return (
    <Screen title={t('rp_details_title', { v: r.ticket_number })} onRefresh={load}>
      {/* progress steps */}
      <Card>
        <Row gap={4}>
          {STAGES.map((s, i) => {
            const done = !cancelled && i <= idx;
            return (
              <View key={s} style={{ flex: 1, alignItems: 'center' }}>
                <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: done ? stageColor(theme, s) : theme.surfaceAlt, borderWidth: i === idx ? 2 : 0, borderColor: theme.text }}>
                  <T style={{ fontSize: 12, fontWeight: '800' }} color={done ? '#fff' : theme.textMuted}>{done ? '✓' : i + 1}</T>
                </View>
                <T variant="small" style={{ textAlign: 'center', marginTop: 2 }} numberOfLines={2}>{statusLabel(t, s)}</T>
              </View>
            );
          })}
        </Row>
        {cancelled ? <Badge text={statusLabel(t, 'cancelled')} color={theme.danger} /> : null}
      </Card>

      <Card>
        <T variant="h2" style={{ marginBottom: 8 }}>👤 {t('rp_customer_info')}</T>
        {kv(t('rp_t_customer'), r.customer_name || '—')}
        {kv(t('rp_t_phone'), r.customer_phone)}
        {kv(t('rp_t_device'), deviceName(r) || '—')}
        {kv('S/N', r.device_serial)}
        {kv(t('rp_accessories'), r.accessories)}
        {kv(t('rp_problem_desc'), r.problem_description)}
        {kv(t('technician'), r.technician_name)}
        {kv(t('rpx_msg_language'), `🌐 ${CM.LANGUAGE_LABELS[lang] || lang}`)}
      </Card>

      <Card>
        <T variant="h2" style={{ marginBottom: 8 }}>📄 {t('rpx_cost_details')}</T>
        {kv(t('labor_cost'), fmtMoney(r.labor_cost, currency))}
        {kv(t('parts_cost'), fmtMoney(r.parts_cost, currency))}
        {Number(r.estimated_cost) > 0 ? kv(t('estimated_cost'), fmtMoney(r.estimated_cost, currency)) : null}
        {Number(r.advance_paid) > 0 ? kv(t('advance_paid'), fmtMoney(r.advance_paid, currency)) : null}
        {kv(t('total_cost'), fmtMoney(r.total_cost, currency), theme.text, true)}
        {remaining > 0 && !cancelled ? kv(t('rpx_remaining'), fmtMoney(remaining, currency), theme.danger, true) : null}
        {termsText ? kv(t('rpx_pt_title'), termsText) : null}
        {r.payment_due_date ? kv(t('rpx_pt_due'), fmtDate(r.payment_due_date, false)) : null}
      </Card>

      <Card style={{ backgroundColor: `${stageColor(theme, r.status)}18`, borderColor: stageColor(theme, r.status) }}>
        <T style={{ fontWeight: '800' }}>{t(`rpx_bt_${r.status}`)}</T>
        <T variant="muted">{r.status === 'delivered' && r.delivered_at ? t('rpx_bd_delivered_on', { v: fmtDate(r.delivered_at, false) }) : t(`rpx_bd_${r.status}`)}</T>
      </Card>

      {r.technician_notes ? <Card><T><T style={{ fontWeight: '700' }}>{t('rp_tech_notes')}: </T>{r.technician_notes}</T></Card> : null}

      <Row wrap gap={6} style={{ marginBottom: 12 }}>
        {!locked ? <Button icon="🔄" title={t('change_status')} onPress={() => setStatusDlg({ status: STAGES[idx + 1] || 'ready', notes: '', collected: '' })} /> : null}
        {!cancelled ? <Button icon="💬" variant="success" title={t('rpx_notify')} onPress={() => setNotifyOpen(true)} /> : null}
        <Button icon="🖨️" variant="secondary" title={t('rpx_print_ticket')} onPress={printTicket} />
        <Button icon="📄" variant="secondary" title="PDF" onPress={() => run(async () => sharePdf(await repairTicketHtml(r), 'A5', r.ticket_number))} />
        <Button icon="🏷️" variant="warning" title={t('print_phone_barcode')} onPress={() => setSticker({ size: '50x30', qty: '1', showQr: true, showProblem: true })} />
        {!locked ? <Button icon="✏️" variant="secondary" title={t('edit')} onPress={() => router.push({ pathname: '/repairs/new', params: { edit: String(r.id) } })} /> : null}
      </Row>

      <Card>
        <T variant="h2" style={{ marginBottom: 6 }}>📋 {t('repair_history')} ({history.length})</T>
        {history.length ? history.map((h) => (
          <View key={h.id} style={{ marginBottom: 6 }}>
            <Row gap={6}><Badge text={statusLabel(t, h.new_status)} color={stageColor(theme, h.new_status)} /><T variant="small">{fmtDate(h.created_at)}{h.user_name ? ` — ${h.user_name}` : ''}</T></Row>
            {h.notes ? <T variant="small">{trData(h.notes)}</T> : null}
          </View>
        )) : <T variant="muted">{t('rp_no_history')}</T>}
      </Card>

      {r.status !== 'delivered' ? <Button variant="danger" icon="🗑️" title={t('rpx_delete')} onPress={remove} /> : null}

      {/* change status */}
      <Dialog visible={!!statusDlg} onClose={() => setStatusDlg(null)} title={t('change_status')} footer={statusDlg ? (
        <Row><Button title={t('cancel')} variant="secondary" onPress={() => setStatusDlg(null)} style={{ flex: 1 }} /><Button title={t('save')} onPress={doStatus} style={{ flex: 1 }} /></Row>
      ) : null}>
        {statusDlg ? (
          <View>
            <Row style={{ marginBottom: 10 }}><T variant="muted">{t('rp_current_status')} </T><Badge text={statusLabel(t, r.status)} color={stageColor(theme, r.status)} /></Row>
            <Segmented value={statusDlg.status} onChange={(v) => setStatusDlg({ ...statusDlg, status: v })}
              options={ALL_STATUSES.filter((s) => s !== r.status).map((s) => ({ value: s, label: statusLabel(t, s) }))} />
            <Input label={t('notes')} value={statusDlg.notes} onChangeText={(v) => setStatusDlg({ ...statusDlg, notes: v })} placeholder={t('status_change_reason')} multiline maxLength={500} />
            {statusDlg.status === 'delivered' ? (
              <NumberInput label={`${t('rp_collected_label')} (${t('rpx_remaining')}: ${fmtMoney(remaining, currency)})`} value={statusDlg.collected}
                onChange={(v) => setStatusDlg({ ...statusDlg, collected: v })} placeholder={t('rp_collected_ph')} />
            ) : null}
          </View>
        ) : null}
      </Dialog>

      {/* notify */}
      <WhatsAppSheet visible={notifyOpen} onClose={() => setNotifyOpen(false)} title={t('rp_notify_title')} allowSms
        header={<T variant="muted" style={{ marginBottom: 6 }}>{r.customer_name || '—'}</T>}
        phone={r.customer_phone || ''} lang={lang}
        kinds={MSG_EVENTS.map((ev) => ({ value: ev, label: t(`rpx_ev_${ev}`) }))}
        kind={(CM.STATUS_EVENT && CM.STATUS_EVENT[r.status]) || 'repair_ready'}
        build={(l, ev) => CM.renderRepairMessage({ event: ev || 'repair_ready', lang: l, repair: r, settings: settingsMap() })}
        onSent={(channel) => { try { api.repair.markNotified({ id: r.id, channel, user_id: user.id }); load(); } catch (_) { /* optional */ } }} />

      {/* sticker */}
      <Dialog visible={!!sticker} onClose={() => setSticker(null)} title={t('rp_sticker_title', { v: r.ticket_number })} footer={sticker ? (
        <Row>
          <Button icon="🖨️" title={t('rp_print_sticker_now')} style={{ flex: 1.4 }} onPress={() => run(async () => printDocument(await repairStickerHtml(r, { ...sticker, qty: parseInt(sticker.qty, 10) || 1 }), 'A4'))} />
          <Button icon="📤" variant="secondary" title="PDF" style={{ flex: 1 }} onPress={() => run(async () => sharePdf(await repairStickerHtml(r, { ...sticker, qty: parseInt(sticker.qty, 10) || 1 }), 'A4', `sticker_${r.ticket_number}`))} />
        </Row>
      ) : null}>
        {sticker ? (
          <View>
            <T variant="small" style={{ marginBottom: 8 }}>{t('rp_sticker_hint')}</T>
            <T variant="muted" style={{ marginBottom: 4 }}>{t('rp_sticker_size')}</T>
            <Segmented value={sticker.size} onChange={(v) => setSticker({ ...sticker, size: v })} options={[
              { value: '50x30', label: t('rp_size_std') }, { value: '40x25', label: t('rp_size_small') }, { value: '58mm', label: t('rp_size_roll') }
            ]} />
            <NumberInput label={t('rp_copies')} value={sticker.qty} onChange={(v) => setSticker({ ...sticker, qty: v })} keyboardType="number-pad" />
            <Row style={{ justifyContent: 'space-between', marginBottom: 6 }}><T>{t('rp_include_qr')}</T><Switch value={sticker.showQr} onValueChange={(v) => setSticker({ ...sticker, showQr: v })} /></Row>
            <Row style={{ justifyContent: 'space-between' }}><T>{t('rp_show_problem')}</T><Switch value={sticker.showProblem} onValueChange={(v) => setSticker({ ...sticker, showProblem: v })} /></Row>
          </View>
        ) : null}
      </Dialog>

      {/* after a new ticket */}
      <Dialog visible={post} onClose={() => setPost(false)} title={t('rp_post_title', { v: r.ticket_number })} footer={(
        <View>
          <Button icon="📄" title={t('rp_print_customer_ticket')} onPress={() => { setPost(false); printTicket(); }} style={{ marginBottom: 8 }} />
          <Button icon="🏷️" variant="warning" title={t('rp_phone_barcode')} onPress={() => { setPost(false); setSticker({ size: '50x30', qty: '1', showQr: true, showProblem: true }); }} style={{ marginBottom: 8 }} />
          <Row>
            <Button icon="💬" variant="outline" title={t('rpx_notify')} onPress={() => { setPost(false); setNotifyOpen(true); }} style={{ flex: 1 }} />
            <Button variant="secondary" title={t('close')} onPress={() => setPost(false)} style={{ flex: 1 }} />
          </Row>
        </View>
      )}>
        <View style={{ alignItems: 'center' }}>
          <T style={{ fontSize: 40 }} color={theme.success}>✓</T>
          <T variant="h2">{t('rp_post_heading')}</T>
          <T style={{ fontWeight: '700', marginVertical: 4 }} color={theme.primary}>{deviceName(r)}</T>
          <T variant="muted">{t('rp_ticket_no_label')} {r.ticket_number}</T>
          <T variant="small" style={{ marginTop: 10 }}>{t('rp_tip_label')} {t('rp_tip_text')}</T>
        </View>
      </Dialog>
    </Screen>
  );
}
