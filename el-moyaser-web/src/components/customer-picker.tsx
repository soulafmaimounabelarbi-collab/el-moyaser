'use client';
import { useEffect, useId, useState } from 'react';
import { useI18n } from './providers';
import { useShop } from './shop';
import { Field, Icon, Modal, errorText } from './ui';
import { toast } from './toast';
import { LANGUAGES, LANGUAGE_LABELS } from '@/lib/messages';

export interface CustomerLite { id: number; full_name: string; phone: string | null; message_language: string | null; debt_limit?: number }

/** Searchable customer field with "new customer" (name, phone, message language). */
export function CustomerPicker({ value, onChange, placeholder, required }: {
  value: CustomerLite | null; onChange: (c: CustomerLite | null) => void; placeholder: string; required?: boolean;
}) {
  const { t } = useI18n();
  const { db, shop, rpc, settings } = useShop();
  const listId = useId();
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState<CustomerLite[]>([]);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [nc, setNc] = useState({ full_name: '', phone: '', message_language: '' });

  useEffect(() => {
    const term = q.replace(/[,()*%]/g, ' ').trim();
    const h = setTimeout(async () => {
      let req = db.from('customers').select('id, full_name, phone, message_language, debt_limit').eq('shop_id', shop.id).order('full_name').limit(30);
      if (term) req = req.or(`full_name.ilike.%${term}%,phone.ilike.%${term}%`);
      const { data } = await req;
      setOpts((data ?? []) as CustomerLite[]);
    }, 200);
    return () => clearTimeout(h);
  }, [q, db, shop.id]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nc.full_name.trim()) return toast.error(t('err_name_required'));
    try {
      const id = await rpc<number>('customer_save', { p: { full_name: nc.full_name, phone: nc.phone, message_language: nc.message_language || null } });
      onChange({ id, full_name: nc.full_name.trim(), phone: nc.phone.trim() || null, message_language: nc.message_language || null });
      setAdding(false);
      setNc({ full_name: '', phone: '', message_language: '' });
    } catch (err) { toast.error(errorText(t, err)); }
  };

  return (
    <div className="flex items-end gap-2">
      <div className="relative flex-1">
        {value ? (
          <div className="input flex items-center gap-2">
            <Icon name="user" size={16} className="text-subtle" />
            <span className="flex-1 truncate font-semibold">{value.full_name}</span>
            {value.phone && <span className="ltr num text-xs text-subtle">{value.phone}</span>}
            <button type="button" className="text-subtle hover:text-danger" aria-label={t('delete')} onClick={() => onChange(null)}><Icon name="x" size={14} /></button>
          </div>
        ) : (
          <>
            <input className="input" role="combobox" aria-expanded={open} aria-controls={listId} aria-label={placeholder} required={required}
              placeholder={placeholder} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }}
              onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
            {open && opts.length > 0 && (
              <ul id={listId} role="listbox" className="card absolute inset-x-0 top-full z-20 mt-1 max-h-60 overflow-y-auto p-1">
                {opts.map((c) => (
                  <li key={c.id} role="option" aria-selected={false}>
                    <button type="button" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start hover:bg-surface-2"
                      onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(c); setQ(''); setOpen(false); }}>
                      <span className="flex-1 truncate">{c.full_name}</span>
                      {c.phone && <span className="ltr num text-xs text-subtle">{c.phone}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      <button type="button" className="btn btn-secondary" onClick={() => setAdding(true)} aria-label={t('cu_add')} title={t('cu_add')}><Icon name="plus" size={16} /></button>

      <Modal open={adding} onClose={() => setAdding(false)} title={t('cu_add')} size="sm"
        footer={<><button className="btn btn-secondary" onClick={() => setAdding(false)}>{t('cancel')}</button><button className="btn btn-primary" form="quick-cust">{t('save')}</button></>}>
        <form id="quick-cust" onSubmit={save} className="space-y-3">
          <Field label={t('name')}>{(id) => <input id={id} className="input" value={nc.full_name} onChange={(e) => setNc({ ...nc, full_name: e.target.value })} autoFocus />}</Field>
          <Field label={t('phone')}>{(id) => <input id={id} className="input ltr" value={nc.phone} onChange={(e) => setNc({ ...nc, phone: e.target.value })} />}</Field>
          <Field label={t('msg_language')}>
            {(id) => (
              <select id={id} className="input" value={nc.message_language} onChange={(e) => setNc({ ...nc, message_language: e.target.value })}>
                <option value="">{t('msg_lang_default_opt', { v: LANGUAGE_LABELS[settings.default_message_language] })}</option>
                {LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE_LABELS[l]}</option>)}
              </select>
            )}
          </Field>
        </form>
      </Modal>
    </div>
  );
}
