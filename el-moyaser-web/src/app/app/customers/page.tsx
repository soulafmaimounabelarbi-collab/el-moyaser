'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '@/components/providers';
import { useShop } from '@/components/shop';
import { Empty, Field, Icon, Modal, PageHeader, Spinner, errorText, useConfirm, useFormat } from '@/components/ui';
import { toast } from '@/components/toast';
import { LANGUAGES, LANGUAGE_LABELS } from '@/lib/messages';
import { printHtml, esc } from '@/lib/print';

interface Customer { id: number; full_name: string; phone: string | null; email: string | null; address: string | null; debt_limit: number; notes: string | null; message_language: string | null }

export default function Customers() {
  const { t } = useI18n();
  const { db, shop, rpc, settings } = useShop();
  const f = useFormat(settings.currency_symbol);
  const { confirm, confirmNode } = useConfirm();
  const [rows, setRows] = useState<Customer[] | null>(null);
  const [debts, setDebts] = useState<Record<number, number>>({});
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const [statementFor, setStatementFor] = useState<Customer | null>(null);

  const load = useCallback(async () => {
    const [c, d] = await Promise.all([
      db.from('customers').select('*').eq('shop_id', shop.id).order('full_name').limit(5000),
      db.from('customer_debt_balances').select('customer_id, remaining_amount, status').eq('shop_id', shop.id).neq('status', 'voided')
    ]);
    if (c.error) return toast.error(errorText(t, c.error));
    setRows((c.data ?? []) as Customer[]);
    const m: Record<number, number> = {};
    (d.data ?? []).forEach((x: { customer_id: number; remaining_amount: number }) => { m[x.customer_id] = (m[x.customer_id] ?? 0) + Number(x.remaining_amount); });
    setDebts(m);
  }, [db, shop.id, t]);
  useEffect(() => { load(); }, [load]);

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (rows ?? []).filter((c) => !term || c.full_name.toLowerCase().includes(term) || (c.phone ?? '').includes(term));
  }, [rows, q]);

  const remove = async (c: Customer) => {
    if (!(await confirm(`${t('delete')} «${c.full_name}»?`))) return;
    try { await rpc('customer_delete', { p_id: c.id }); toast.success(t('done')); load(); } catch (e) { toast.error(errorText(t, e)); }
  };

  return (
    <>
      {confirmNode}
      <PageHeader icon="users" title={t('cu_title')}>
        <button className="btn btn-primary" onClick={() => setEditing('new')}><Icon name="plus" size={16} />{t('cu_add')}</button>
      </PageHeader>
      <label htmlFor="cu-q" className="sr-only">{t('cu_search')}</label>
      <input id="cu-q" className="input mb-3 max-w-md" placeholder={t('cu_search')} value={q} onChange={(e) => setQ(e.target.value)} />
      {!rows ? <Spinner /> : list.length === 0 ? <Empty icon="users" text={t('no_data')} /> : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead><tr><th>{t('name')}</th><th>{t('phone')}</th><th>{t('msg_language')}</th><th className="text-end">{t('cu_debt_limit')}</th><th className="text-end">{t('cu_open_debt')}</th><th>{t('actions')}</th></tr></thead>
            <tbody>{list.map((c) => {
              const debt = debts[c.id] ?? 0;
              const over = Number(c.debt_limit) > 0 && debt > Number(c.debt_limit);
              return (
                <tr key={c.id}>
                  <td className="font-semibold">{c.full_name}</td>
                  <td className="ltr num">{c.phone ?? '—'}</td>
                  <td className="text-sm">{c.message_language ? LANGUAGE_LABELS[c.message_language as 'ar'] : `${LANGUAGE_LABELS[settings.default_message_language]} *`}</td>
                  <td className="num text-end">{Number(c.debt_limit) > 0 ? f.money(c.debt_limit) : '—'}</td>
                  <td className={`num text-end font-bold ${over ? 'text-danger' : debt > 0 ? 'text-warning' : ''}`}>{f.money(debt)}</td>
                  <td><div className="flex gap-1">
                    <button className="btn-icon" onClick={() => setStatementFor(c)} aria-label={`${t('cu_statement')} ${c.full_name}`} title={t('cu_statement')}><Icon name="file" size={15} /></button>
                    <button className="btn-icon" onClick={() => setEditing(c)} aria-label={`${t('edit')} ${c.full_name}`} title={t('edit')}><Icon name="edit" size={15} /></button>
                    <button className="btn-icon hover:!text-danger" onClick={() => remove(c)} aria-label={`${t('delete')} ${c.full_name}`} title={t('delete')}><Icon name="trash" size={15} /></button>
                  </div></td>
                </tr>);
            })}</tbody>
          </table>
        </div>
      )}
      {editing && <CustomerForm customer={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {statementFor && <Statement c={statementFor} onClose={() => setStatementFor(null)} />}
    </>
  );
}

function CustomerForm({ customer, onClose, onSaved }: { customer: Customer | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const { rpc, settings } = useShop();
  const [v, setV] = useState({ full_name: customer?.full_name ?? '', phone: customer?.phone ?? '', email: customer?.email ?? '', address: customer?.address ?? '',
    debt_limit: customer?.debt_limit?.toString() ?? '0', notes: customer?.notes ?? '', message_language: customer?.message_language ?? '' });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.full_name.trim()) return toast.error(t('err_name_required'));
    if (v.email && !/^\S+@\S+\.\S+$/.test(v.email)) return toast.error(t('email'));
    try { await rpc('customer_save', { p: { ...v, id: customer?.id ?? null, message_language: v.message_language || null } }); toast.success(t('saved')); onSaved(); }
    catch (err) { toast.error(errorText(t, err)); }
  };
  return (
    <Modal open onClose={onClose} title={customer ? t('cu_edit') : t('cu_add')}
      footer={<><button className="btn btn-secondary" onClick={onClose}>{t('cancel')}</button><button className="btn btn-primary" form="cu-form">{t('save')}</button></>}>
      <form id="cu-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2" noValidate>
        <Field label={`${t('name')} *`}>{(id) => <input id={id} className="input" value={v.full_name} onChange={set('full_name')} required />}</Field>
        <Field label={t('phone')}>{(id) => <input id={id} className="input ltr" value={v.phone} onChange={set('phone')} />}</Field>
        <Field label={t('email')}>{(id) => <input id={id} type="email" className="input ltr" value={v.email} onChange={set('email')} />}</Field>
        <Field label={t('cu_debt_limit')} hint="0 = —">{(id) => <input id={id} className="input num" inputMode="decimal" value={v.debt_limit} onChange={set('debt_limit')} />}</Field>
        <Field label={t('address')}>{(id) => <input id={id} className="input" value={v.address} onChange={set('address')} />}</Field>
        <Field label={t('msg_language')}>{(id) => <select id={id} className="input" value={v.message_language} onChange={set('message_language')}>
          <option value="">{t('msg_lang_default_opt', { v: LANGUAGE_LABELS[settings.default_message_language] })}</option>
          {LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE_LABELS[l]}</option>)}</select>}</Field>
        <Field label={t('notes')} className="sm:col-span-2">{(id) => <textarea id={id} className="input" rows={2} value={v.notes} onChange={set('notes')} />}</Field>
      </form>
    </Modal>
  );
}

interface Entry { date: string; label: string; debit: number; credit: number }

/** Statement: debts (debit) and payments (credit) with a running balance */
function Statement({ c, onClose }: { c: Customer; onClose: () => void }) {
  const { t, locale } = useI18n();
  const { db, shop, settings } = useShop();
  const f = useFormat(settings.currency_symbol);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  useEffect(() => {
    (async () => {
      const { data: debts } = await db.from('customer_debts').select('id, amount, notes, created_at, voided_at, void_reason').eq('shop_id', shop.id).eq('customer_id', c.id);
      const ids = (debts ?? []).map((d) => d.id);
      const { data: pays } = ids.length ? await db.from('debt_payments').select('debt_id, amount, method, notes, created_at').eq('debt_kind', 'customer').in('debt_id', ids) : { data: [] };
      const list: Entry[] = [];
      (debts ?? []).forEach((d) => {
        list.push({ date: d.created_at, label: d.notes ?? t('nav_debts'), debit: Number(d.amount), credit: 0 });
        if (d.voided_at) list.push({ date: d.voided_at, label: `${t('dt_status_voided')} — ${d.void_reason ?? ''}`, debit: 0, credit: Number(d.amount) });
      });
      (pays ?? []).forEach((p) => list.push({ date: p.created_at, label: `${t(`dt_method_${p.method}`)}${p.notes ? ` — ${p.notes}` : ''}`, debit: 0, credit: Number(p.amount) }));
      list.sort((a, b) => a.date.localeCompare(b.date));
      setEntries(list);
    })();
  }, [db, shop.id, c.id, t]);

  let bal = 0;
  const withBal = (entries ?? []).map((e) => { bal += e.debit - e.credit; return { ...e, balance: bal }; });

  const print = () => {
    const body = `<div class="center"><div class="big">${esc(settings.shop_name || shop.name)}</div><div>${esc(t('cu_statement'))} — ${esc(c.full_name)}</div></div><div class="hr"></div>
      <table><thead><tr><th>${t('date')}</th><th>${t('details')}</th><th class="end">${t('cu_debit')}</th><th class="end">${t('cu_credit')}</th><th class="end">${t('cu_balance')}</th></tr></thead><tbody>
      ${withBal.map((e) => `<tr><td class="num">${esc(f.date(e.date))}</td><td>${esc(e.label)}</td><td class="end num">${e.debit ? esc(f.money(e.debit)) : ''}</td><td class="end num">${e.credit ? esc(f.money(e.credit)) : ''}</td><td class="end num">${esc(f.money(e.balance))}</td></tr>`).join('')}
      </tbody></table><div class="hr"></div><div class="row big"><span>${t('cu_balance')}</span><span class="num">${esc(f.money(bal))}</span></div>`;
    printHtml(`${t('cu_statement')} ${c.full_name}`, body, { paper: settings.paper_size === '58mm' || settings.paper_size === '80mm' ? 'A4' : settings.paper_size, locale });
  };

  return (
    <Modal open onClose={onClose} size="lg" title={`${t('cu_statement')} — ${c.full_name}`}
      footer={<><button className="btn btn-secondary" onClick={onClose}>{t('close')}</button><button className="btn btn-primary" onClick={print} disabled={!entries}><Icon name="print" size={15} />{t('print')}</button></>}>
      {!entries ? <Spinner /> : entries.length === 0 ? <p className="text-subtle">{t('no_data')}</p> : (
        <table className="table">
          <thead><tr><th>{t('date')}</th><th>{t('details')}</th><th className="text-end">{t('cu_debit')}</th><th className="text-end">{t('cu_credit')}</th><th className="text-end">{t('cu_balance')}</th></tr></thead>
          <tbody>{withBal.map((e, i) => (
            <tr key={i}><td className="num text-sm">{f.date(e.date)}</td><td className="text-sm">{e.label}</td>
              <td className="num text-end">{e.debit ? f.money(e.debit) : ''}</td><td className="num text-end text-success">{e.credit ? f.money(e.credit) : ''}</td>
              <td className="num text-end font-bold">{f.money(e.balance)}</td></tr>))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}
