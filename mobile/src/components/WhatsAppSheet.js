// Send a customer message on WhatsApp, like the desktop's "Send via WhatsApp" window:
// phone number, message language (defaults to the customer's), editable text.
// `build(lang)` returns the text for a language, so switching language rewrites it.
import React, { useEffect, useState } from 'react';
import { View, Modal, Platform } from 'react-native';
import { useApp } from '../state';
import { Card, T, Row, Button, Input, Segmented, showError, notify } from '../ui';
import { openWhatsApp, sendSms, CM } from '../services/messaging';

export default function WhatsAppSheet({ visible, onClose, title, phone: initialPhone, lang: initialLang, build, allowSms, kinds, kind: initialKind, onSent, header }) {
  const { t } = useApp();
  const [phone, setPhone] = useState('');
  const [lang, setLang] = useState('ar');
  const [text, setText] = useState('');
  const [kind, setKind] = useState(initialKind);

  useEffect(() => {
    if (!visible) return;
    const l = initialLang || 'ar';
    setPhone(initialPhone || '');
    setLang(l);
    setKind(initialKind);
    setText(build ? build(l, initialKind) : '');
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  function changeLang(l) {
    setLang(l);
    if (build) setText(build(l, kind));
  }

  function changeKind(k) {
    setKind(k);
    if (build) setText(build(lang, k));
  }

  function check() {
    if (!phone.trim()) { notify(t('rp_enter_phone')); return false; }
    if (!text.trim()) { notify(t('enter_message_error')); return false; }
    return true;
  }

  async function sendWa() {
    if (!check()) return;
    try { await openWhatsApp(phone.trim(), text.trim()); onSent && onSent('whatsapp'); onClose(); } catch (err) { showError(err); }
  }

  async function sendText() {
    if (!check()) return;
    try {
      const res = await sendSms(phone.trim(), text.trim());
      if (res !== 'cancelled') onSent && onSent('sms');
      onClose();
    } catch (err) { showError(err); }
  }

  return (
    <Modal visible={!!visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#0008', justifyContent: 'flex-end' }}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, marginBottom: 0, paddingBottom: Platform.OS === 'ios' ? 34 : 16 }}>
          <T variant="h2" style={{ marginBottom: 10 }}>{title || t('pos_send_invoice_via_whatsapp')}</T>
          {header || null}
          <Input label={`${t('pos_customer_phone_number')} *`} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
          {kinds ? (
            <View>
              <T variant="muted" style={{ marginBottom: 4 }}>{t('rpx_msg_type')}</T>
              <Segmented value={kind} onChange={changeKind} options={kinds} />
            </View>
          ) : null}
          <T variant="muted" style={{ marginBottom: 4 }}>{t('rpx_msg_language')}</T>
          <Segmented value={lang} onChange={changeLang} options={CM.LANGUAGES.map((l) => ({ value: l, label: CM.LANGUAGE_LABELS ? (CM.LANGUAGE_LABELS[l] || l) : l }))} />
          <Input label={t('rp_message_text')} value={text} onChangeText={setText} multiline style={{ minHeight: 140 }}
            textAlign={lang === 'ar' ? 'right' : 'left'} />
          <Row>
            <Button title={t('cancel')} variant="secondary" onPress={onClose} style={{ flex: 1 }} />
            {allowSms ? <Button icon="✉️" title="SMS" variant="secondary" onPress={sendText} style={{ flex: 1 }} /> : null}
            <Button icon="💬" title={t('send_whatsapp')} variant="success" onPress={sendWa} style={{ flex: 1.4 }} />
          </Row>
        </Card>
      </View>
    </Modal>
  );
}
