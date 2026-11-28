'use client';
import { useEffect, useState } from 'react';
import { useI18n } from './providers';
import { useShop } from './shop';
import { Field, Icon, Modal, errorText } from './ui';
import { toast } from './toast';
import { LANGUAGES, LANGUAGE_LABELS, waLink, type Lang } from '@/lib/messages';

/**
 * Customer message in the customer's language. WhatsApp = click-to-chat link (staff press send);
 * SMS = sent by the server through Twilio. The interface language is not changed.
 */
export function MessageDialog<E extends string>({ open, onClose, title, phone: initialPhone, customerName, customerLang,
  events, initialEvent, build, onSent }: {
  open: boolean; onClose: () => void; title: string; phone: string | null | undefined; customerName?: string | null;
  customerLang: Lang | null; events?: { key: E; label: string }[]; initialEvent?: E;
  build: (lang: Lang, event?: E) => string; onSent?: (channel: 'whatsapp' | 'sms') => void;
}) {
  const { t } = useI18n();
  const { settings } = useShop();
  const fallback = settings.default_message_language;
  const [lang, setLang] = useState<Lang>(customerLang ?? fallback);
  const [event, setEvent] = useState<E | undefined>(initialEvent);
  const [phone, setPhone] = useState(initialPhone ?? '');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const l = customerLang ?? fallback;
    setLang(l);
    setEvent(initialEvent);
    setPhone(initialPhone ?? '');
    setText(build(l, initialEvent));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const regenerate = (l: Lang, ev?: E) => { setLang(l); setEvent(ev); setText(build(l, ev)); };

  const openWhatsApp = () => {
    if (!phone.trim()) return toast.error(t('required'));
    window.open(waLink(phone, text, settings.whatsapp_country_code), '_blank', 'noopener');
    onSent?.('whatsapp');
  };

  const sendSms = async () => {
    if (!phone.trim()) return toast.error(t('required'));
    setBusy(true);
    try {
      const res = await fetch('/api/sms', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ shop_id: settings.shop_id, to: phone, message: text })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'generic');
      toast.success(t('msg_sms_sent'));
      onSent?.('sms');
      onClose();
    } catch (e) {
      toast.error(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={<span className="flex items-center gap-2"><Icon name="message" />{title}</span>} size="lg"
      footer={<>
        <button className="btn btn-secondary" onClick={onClose}>{t('cancel')}</button>
        <button className="btn btn-secondary" onClick={() => navigator.clipboard.writeText(text).then(() => toast.success(t('msg_copied')))}>
          <Icon name="file" size={15} />{t('msg_copy')}
        </button>
        {settings.sms_enabled && <button className="btn btn-secondary" onClick={sendSms} disabled={busy}><Icon name="phone" size={15} />{t('msg_send_sms')}</button>}
        <button className="btn btn-success" onClick={openWhatsApp}><Icon name="message" size={15} />{t('msg_open_whatsapp')}</button>
      </>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('pos_customer')}>{(id) => <input id={id} className="input" value={customerName || '—'} disabled />}</Field>
        <Field label={t('phone')}>{(id) => <input id={id} className="input ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
        {events && (
          <Field label={t('msg_type')}>
            {(id) => (
              <select id={id} className="input" value={event} onChange={(e) => regenerate(lang, e.target.value as E)}>
                {events.map((ev) => <option key={ev.key} value={ev.key}>{ev.label}</option>)}
              </select>
            )}
          </Field>
        )}
        <fieldset>
          <legend className="label flex items-center gap-1"><Icon name="globe" size={14} />{t('msg_language')}</legend>
          <div className="seg" role="radiogroup">
            {LANGUAGES.map((l) => (
              <label key={l}><input type="radio" name="msg-lang" checked={lang === l} onChange={() => regenerate(l, event)} /><span>{LANGUAGE_LABELS[l]}</span></label>
            ))}
          </div>
          <span className="hint">{customerLang ? t('msg_lang_customer', { v: LANGUAGE_LABELS[customerLang] }) : t('msg_lang_default', { v: LANGUAGE_LABELS[fallback] })}</span>
        </fieldset>
      </div>
      <Field label={t('msg_text')} className="mt-4">
        {(id) => <textarea id={id} className="input min-h-[140px]" dir={lang === 'ar' ? 'rtl' : 'ltr'} value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <p className="hint">{t('msg_whatsapp_hint')}</p>
    </Modal>
  );
}
