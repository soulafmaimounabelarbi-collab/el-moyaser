// New repair ticket / edit ticket (?edit=<id>) — same form as the desktop: customer (pick or quick
// add with message language), message language for this ticket + "save as the customer's choice",
// device (type, brand, model, serial, accessories, priority, problem), costs (estimate, advance,
// technician, expected delivery; edit: labor, parts and advance shown read-only), payment terms the
// customer chose (note required for "custom", due date for credit), notes. After saving a new
// ticket: print the ticket, the phone sticker, or notify the customer.
import React, { useEffect, useState } from 'react';
import { View, Switch } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '../../state';
import { Screen, Card, T, Input, NumberInput, Segmented, Button, ListItem, PickerModal, Dialog, showError, notify, Row, fmtMoney } from '../../ui';
import { api, settingsMap } from '../../services/api';
import { CM } from '../../services/messaging';
import { isLocked } from './index';

export const TERMS = ['on_delivery', 'advance_balance', 'full_upfront', 'installments', 'credit', 'custom'];

export default function RepairForm() {
  const { edit } = useLocalSearchParams();
  const editId = edit ? Number(edit) : null;
  const { t, user, settings, currency } = useApp();
  const router = useRouter();
  const defLang = CM.normalizeLanguage(settingsMap().default_message_language) || 'ar';
  const [customers, setCustomers] = useState([]);
  const [techs, setTechs] = useState([]);
  const [customer, setCustomer] = useState(null);
  const [pick, setPick] = useState(false);
  const [pickTech, setPickTech] = useState(false);
  const [quick, setQuick] = useState(null);
  const [lang, setLang] = useState(defLang);
  const [saveLang, setSaveLang] = useState(true);
  const [orig, setOrig] = useState(null);
  const [f, setF] = useState({
    device_type: '', device_brand: '', device_model: '', device_serial: '', accessories: '', priority: 'normal',
    problem_description: '', estimated_cost: '', advance_paid: '', labor_cost: '', technician_id: null, expected_delivery: '',
    payment_terms: settings.repair_default_payment_terms || 'on_delivery', payment_terms_note: '', payment_due_date: '', technician_notes: ''
  });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));

  function loadLists() {
    const cs = api.pos.getCustomers({}) || [];
    setCustomers(cs);
    setTechs((api.auth.getUsers() || []).filter((u) => u.role === 'technician' || u.role === 'admin'));
    return cs;
  }

  useEffect(() => {
    const cs = loadLists();
    if (!editId) return;
    const r = api.repair.getRepair({ id: editId });
    if (!r) return;
    if (isLocked(r.status)) { notify(t(r.status === 'delivered' ? 'rp_locked_edit_delivered' : 'rp_locked_edit_cancelled')); router.back(); return; }
    setOrig(r);
    setCustomer(cs.find((c) => c.id === r.customer_id) || null);
    const custLang = CM.normalizeLanguage(r.customer_message_language);
    setLang(CM.normalizeLanguage(r.message_language) || custLang || defLang);
    setSaveLang(!custLang);
    setF({
      device_type: r.device_type || '', device_brand: r.device_brand || '', device_model: r.device_model || '',
      device_serial: r.device_serial || '', accessories: r.accessories || '', priority: r.priority || 'normal',
      problem_description: r.problem_description || '', estimated_cost: r.estimated_cost != null ? String(r.estimated_cost) : '',
      advance_paid: String(r.advance_paid || 0), labor_cost: String(r.labor_cost || 0), technician_id: r.technician_id || null,
      expected_delivery: r.expected_delivery || '', payment_terms: r.payment_terms || 'on_delivery',
      payment_terms_note: r.payment_terms_note || '', payment_due_date: r.payment_due_date || '', technician_notes: r.technician_notes || ''
    });
  }, [editId]); // eslint-disable-line react-hooks/exhaustive-deps

  function chooseCustomer(c) {
    setCustomer(c);
    const custLang = CM.normalizeLanguage(c && c.message_language);
    setLang(custLang || defLang);
    setSaveLang(!custLang);
  }

  function saveQuick() {
    if (!quick.name.trim()) return notify(t('required'));
    try {
      const res = api.pos.addCustomer({ full_name: quick.name.trim(), phone: quick.phone.trim() || null, message_language: quick.lang || null });
      const cs = loadLists();
      const c = cs.find((x) => x.id === (res && res.id));
      if (c) chooseCustomer(c);
      setQuick(null);
      notify(t('customer_saved'));
    } catch (err) { showError(err); }
  }

  const custLang = CM.normalizeLanguage(customer && customer.message_language);
  const tech = techs.find((u) => u.id === f.technician_id);
  const langLabel = (c) => CM.LANGUAGE_LABELS[c] || c;

  function save() {
    if (!customer) return notify(t('rp_choose_customer'));
    if (!f.device_type.trim()) return notify(t('required'));
    if (!f.problem_description.trim()) return notify(t('required'));
    const terms = {
      payment_terms: f.payment_terms,
      payment_terms_note: f.payment_terms_note.trim() || null,
      payment_due_date: ['credit', 'installments'].includes(f.payment_terms) ? (f.payment_due_date.trim() || null) : null,
      message_language: lang, save_language_to_customer: saveLang
    };
    if (terms.payment_terms === 'custom' && !terms.payment_terms_note) return notify(t('rpx_pt_err_note'));
    if (terms.payment_terms === 'credit' && !terms.payment_due_date) return notify(t('rpx_pt_err_due'));
    const common = {
      customer_id: customer.id, device_type: f.device_type.trim(), device_brand: f.device_brand.trim(), device_model: f.device_model.trim(),
      device_serial: f.device_serial.trim(), accessories: f.accessories.trim(), priority: f.priority || 'normal',
      problem_description: f.problem_description.trim(), estimated_cost: f.estimated_cost || null,
      technician_id: f.technician_id || null, expected_delivery: f.expected_delivery.trim() || null,
      technician_notes: f.technician_notes.trim() || null, ...terms
    };
    try {
      if (editId) {
        api.repair.updateRepair({ id: editId, ...common, labor_cost: parseFloat(f.labor_cost) || 0, user_id: user.id });
        notify(t('rp_changes_saved'));
        router.back();
      } else {
        const res = api.repair.createRepair({ ...common, advance_paid: parseFloat(f.advance_paid) || 0, user_id: user.id });
        notify(t('rp_saved'));
        const id = res && (res.id ?? (res.repair && res.repair.id));
        router.replace(id ? { pathname: `/repairs/${id}`, params: { saved: '1' } } : '/repairs');
      }
    } catch (err) { showError(err); }
  }

  return (
    <Screen title={editId ? t('rp_edit_title', { v: orig ? orig.ticket_number : '' }) : t('rpx_new_ticket')}>
      <Card>
        <T variant="h2" style={{ marginBottom: 8 }}>👤 {t('rp_customer_info')}</T>
        <Row>
          <View style={{ flex: 1 }}>
            <ListItem title={customer ? customer.full_name : t('rp_choose_customer_opt')} subtitle={customer ? customer.phone || '' : `${t('customer_name')} *`} right="›" onPress={() => setPick(true)} />
          </View>
          {!editId ? <Button variant="secondary" title={t('rp_new_customer_btn')} onPress={() => setQuick({ name: '', phone: '', lang: '' })} /> : null}
        </Row>
        <T variant="muted" style={{ marginTop: 10, marginBottom: 4 }}>🌐 {t('rpx_msg_language')}</T>
        <Segmented value={lang} onChange={setLang} options={CM.LANGUAGES.map((l) => ({ value: l, label: langLabel(l) }))} />
        <T variant="small">{custLang ? t('rpx_lang_hint_customer', { v: langLabel(custLang) }) : t('rpx_lang_hint_default', { v: langLabel(defLang) })}</T>
        <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
          <T style={{ flex: 1 }}>{t('rpx_lang_save')}</T>
          <Switch value={saveLang} onValueChange={setSaveLang} />
        </Row>
      </Card>

      <Card>
        <T variant="h2" style={{ marginBottom: 8 }}>📱 {t('rp_device_info')}</T>
        <Input label={`${t('device_type')} *`} value={f.device_type} onChangeText={set('device_type')} placeholder={t('rp_ph_device_type')} maxLength={100} />
        <Row>
          <Input label={t('device_brand')} value={f.device_brand} onChangeText={set('device_brand')} placeholder={t('rp_ph_brand')} style={{ flex: 1 }} maxLength={60} />
          <Input label={t('device_model')} value={f.device_model} onChangeText={set('device_model')} placeholder="iPhone 15, Galaxy S23..." style={{ flex: 1 }} maxLength={100} />
        </Row>
        <Input label={t('device_serial')} value={f.device_serial} onChangeText={set('device_serial')} placeholder={t('rp_ph_serial')} maxLength={100} />
        <Input label={t('accessories')} value={f.accessories} onChangeText={set('accessories')} placeholder={t('accessories_placeholder')} maxLength={500} />
        <T variant="muted" style={{ marginBottom: 4 }}>{t('priority')}</T>
        <Segmented value={f.priority} onChange={set('priority')} options={['low', 'normal', 'high', 'urgent'].map((p) => ({ value: p, label: t(`priority_${p}`) }))} />
        <Input label={`${t('problem')} *`} value={f.problem_description} onChangeText={set('problem_description')} placeholder={t('rp_ph_problem')} multiline maxLength={2000} />
      </Card>

      <Card>
        <T variant="h2" style={{ marginBottom: 8 }}>💵 {t('rpx_cost_section')}</T>
        <Row>
          <NumberInput label={t('estimated_cost')} value={f.estimated_cost} onChange={set('estimated_cost')} placeholder="0.00" style={{ flex: 1 }} />
          {editId
            ? <NumberInput label={t('labor_cost')} value={f.labor_cost} onChange={set('labor_cost')} style={{ flex: 1 }} />
            : <NumberInput label={t('advance_paid')} value={f.advance_paid} onChange={set('advance_paid')} placeholder="0.00" style={{ flex: 1 }} />}
        </Row>
        {editId && orig ? (
          <Row style={{ marginBottom: 10 }}>
            <View style={{ flex: 1 }}><T variant="muted">{t('parts_cost')}</T><T style={{ fontWeight: '700' }}>{fmtMoney(orig.parts_cost, currency)}</T><T variant="small">{t('rp_parts_managed')}</T></View>
            <View style={{ flex: 1 }}><T variant="muted">{t('advance_paid')}</T><T style={{ fontWeight: '700' }}>{fmtMoney(orig.advance_paid, currency)}</T><T variant="small">{t('rp_advance_managed')}</T></View>
          </Row>
        ) : null}
        <ListItem title={tech ? tech.full_name : t('rp_no_tech_opt')} subtitle={t('technician')}
          right={tech ? <Button small variant="secondary" title="✕" onPress={() => set('technician_id')(null)} /> : '›'} onPress={() => setPickTech(true)} />
        <Input label={t('rp_expected_delivery')} value={f.expected_delivery} onChangeText={set('expected_delivery')} placeholder="YYYY-MM-DD" style={{ marginTop: 10 }} />

        <T variant="h2" style={{ marginTop: 6, marginBottom: 4 }}>💳 {t('rpx_pt_title')}</T>
        <T variant="small" style={{ marginBottom: 6 }}>{t('rpx_pt_hint')}</T>
        <Segmented value={f.payment_terms} onChange={set('payment_terms')} options={TERMS.map((x) => ({ value: x, label: t(`rpx_pt_${x}`) }))} />
        <Input label={f.payment_terms === 'custom' ? `${t('rpx_pt_note_required')}` : t('rpx_pt_note')} value={f.payment_terms_note} onChangeText={set('payment_terms_note')}
          placeholder={t(`rpx_pt_ph_${f.payment_terms}`) !== `rpx_pt_ph_${f.payment_terms}` ? t(`rpx_pt_ph_${f.payment_terms}`) : ''} multiline />
        {['credit', 'installments'].includes(f.payment_terms)
          ? <Input label={t('rpx_pt_due')} value={f.payment_due_date} onChangeText={set('payment_due_date')} placeholder="YYYY-MM-DD" /> : null}
      </Card>

      <Card>
        <Input label={editId ? t('rp_tech_notes') : t('notes')} value={f.technician_notes} onChangeText={set('technician_notes')} placeholder={t('rp_ph_notes')} multiline maxLength={1000} />
      </Card>
      <Button big title={editId ? t('save') : t('rp_save_print')} onPress={save} />

      <PickerModal visible={pick} title={t('rp_choose_customer_opt')} items={customers} renderLabel={(c) => c.full_name} renderSub={(c) => c.phone || ''}
        onClose={() => setPick(false)} onPick={(c) => { chooseCustomer(c); setPick(false); }} />
      <PickerModal visible={pickTech} title={t('technician')} items={techs} renderLabel={(u) => u.full_name} renderSub={(u) => u.role}
        onClose={() => setPickTech(false)} onPick={(u) => { set('technician_id')(u.id); setPickTech(false); }} />
      <Dialog visible={!!quick} onClose={() => setQuick(null)} title={t('rp_quick_customer_title')} footer={(
        <Row><Button title={t('cancel')} variant="secondary" onPress={() => setQuick(null)} style={{ flex: 1 }} /><Button title={t('save')} onPress={saveQuick} style={{ flex: 1 }} /></Row>
      )}>
        {quick ? (
          <View>
            <Input label={`${t('customer_name')} *`} value={quick.name} onChangeText={(v) => setQuick({ ...quick, name: v })} placeholder={t('rp_ph_customer_name')} maxLength={120} />
            <Input label={t('phone')} value={quick.phone} onChangeText={(v) => setQuick({ ...quick, phone: v })} placeholder={t('rp_ph_phone')} keyboardType="phone-pad" maxLength={30} />
            <T variant="muted" style={{ marginBottom: 4 }}>{t('rpx_msg_language')}</T>
            <Segmented value={quick.lang} onChange={(v) => setQuick({ ...quick, lang: v })} options={[
              { value: '', label: t('rpx_lang_default_opt', { v: langLabel(defLang) }) }, ...CM.LANGUAGES.map((l) => ({ value: l, label: langLabel(l) }))
            ]} />
          </View>
        ) : null}
      </Dialog>
    </Screen>
  );
}
