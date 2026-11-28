'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '@/components/providers';
import { useShop } from '@/components/shop';
import { Empty, Field, Icon, Modal, PageHeader, Spinner, errorText, useFormat } from '@/components/ui';
import { toast } from '@/components/toast';
import { MessageDialog } from '@/components/message-dialog';
import { CustomerPicker, type CustomerLite } from '@/components/customer-picker';
import { normalizeLanguage, renderDebtReminder } from '@/lib/messages';
import { validatePayment } from '@/lib/calc';

type Kind = 'customer' | 'supplier';
interface Debt {
  id: number; amount: number; paid_amount: number; remaining_amount: number; status: string; notes: string | null; due_date: string | null;
  created_at: string; user_name: string; customer_id?: number; supplier_id?: number;
  customers?: { full_name: string; phone: string | null; message_language: string | null } | null;
  suppliers?: { company_name: string; phone: string | null } | null;
}
interface Payment { id: number; amount: number; method: string; notes: string | null; user_name: string; created_at: string }

export default function Debts() {
  const { t } = useI18n();
  const { db, shop, settings } = useShop();
  const f = useFormat(settings.currency_symbol);
  const [kind, setKind] = useState<Kind>('customer');
  const [rows, setRows] = useState<Debt[] | null>(null);
  const [openOnly, setOpenOnly] = useState(true);
  const [q, setQ] = useState('');
  const [payFor, setPayFor] = useState<Debt | null>(null);
  const [historyFor, setHistoryFor] = useState<Debt | null>(null);
  const [remindFor, setRemindFor] = useState<Debt | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setRows(null);
    const view = kind === 'customer' ? 'customer_debt_balances' : 'supplier_debt_balances';
    const rel = kind === 'customer' ? 'customers(full_name, phone, message_language)' : 'suppliers(company_name, phone)';
    const { data, error } = await db.from(view).select(`*, ${rel}`).eq('shop_id', shop.id).order('created_at', { ascending: false }).limit(1000);
    if (error) return toast.error(errorText(t, error));
    setRows((data ?? []) as Debt[]);
  }, [db, shop.id, kind, t]);
  useEffect(() => { load(); }, [load]);

  const name = (d: Debt) => d.customers?.full_name ?? d.suppliers?.company_name ?? '—';
  const phone = (d: Debt) => d.customers?.phone ?? d.suppliers?.phone ?? null;
  const today = new Date().toISOString().slice(0, 10);
  const list = useMemo(() => (rows ?? []).filter((d) => (!openOnly || ['pending', 'partial'].includes(d.status))
    && (!q.trim() || name(d).toLowerCase().includes(q.trim().toLowerCase()))), [rows, openOnly, q]);
  const totalOpen = list.reduce((s, d) => s + (d.status === 'voided' ? 0 : Number(d.remaining_amount)), 0);

  return (
    <>
      <PageHeader icon="card" title={t('dt_title')}>
        <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={16} />{t('dt_add_manual')}</button>
      </PageHeader>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="seg" role="radiogroup" aria-label={t('dt_title')}>
          {(['customer', 'supplier'] as Kind[]).map((k) => (
            <label key={k}><input type="radio" name="dt-kind" checked={kind === k} onChange={() => setKind(k)} /><span>{t(k === 'customer' ? 'dt_customers' : 'dt_suppliers')}</span></label>
          ))}
        </div>
        <label htmlFor="dt-q" className="sr-only">{t('search')}</label>
        <input id="dt-q" className="input max-w-xs" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />{t('dt_open_only')}</label>
        <span className="ms-auto text-sm">{t('dt_total_open')}: <strong className="num text-warning">{f.money(totalOpen)}</strong></span>
      </div>
      {!rows ? <Spinner /> : list.length === 0 ? <Empty icon="card" text={t('no_data')} /> : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead><tr><th>{t('dt_person')}</th><th>{t('date')}</th><th className="text-end">{t('dt_amount')}</th><th className="text-end">{t('dt_paid')}</th>
              <th className="text-end">{t('dt_remaining')}</th><th>{t('dt_due')}</th><th>{t('status')}</th><th>{t('actions')}</th></tr></thead>
            <tbody>{list.map((d) => {
              const overdue = d.due_date && d.due_date < today && Number(d.remaining_amount) > 0 && d.status !== 'voided';
              return (
                <tr key={d.id} className={d.status === 'voided' ? 'opacity-60' : ''}>
                  <td><div className="font-semibold">{name(d)}</div>{d.notes && <div className="text-xs text-subtle">{d.notes}</div>}</td>
                  <td className="num text-sm">{f.date(d.created_at)}</td>
                  <td className="num text-end">{f.money(d.amount)}</td>
                  <td className="num text-end text-success">{f.money(d.paid_amount)}</td>
                  <td className="num text-end font-bold">{f.money(d.remaining_amount)}</td>
                  <td className={`num text-sm ${overdue ? 'font-bold text-danger' : ''}`}>{d.due_date ? f.date(d.due_date) : '—'}{overdue && <span className="ms-1">({t('dt_overdue')})</span>}</td>
                  <td><span className="badge bg-surface-2">{t(`dt_status_${d.status}`)}</span></td>
                  <td><div className="flex gap-1">
                    {['pending', 'partial'].includes(d.status) && <button className="btn btn-success btn-sm" onClick={() => setPayFor(d)}>{t('dt_pay')}</button>}
                    <button className="btn-icon" onClick={() => setHistoryFor(d)} aria-label={t('dt_payments')} title={t('dt_payments')}><Icon name="clock" size={15} /></button>
                    {kind === 'customer' && Number(d.remaining_amount) > 0 && d.status !== 'voided' && <button className="btn-icon" onClick={() => setRemindFor(d)} aria-label={t('dt_remind')} title={t('dt_remind')}><Icon name="message" size={15} /></button>}
                  </div></td>
                </tr>);
            })}</tbody>
          </table>
        </div>
      )}
      {payFor && <PayDialog kind={kind} d={payFor} name={name(payFor)} onClose={() => setPayFor(null)} onDone={() => { setPayFor(null); load(); }} />}
      {historyFor && <History kind={kind} d={historyFor} onClose={() => setHistoryFor(null)} onChanged={load} />}
      {remindFor && (
        <MessageDialog open onClose={() => setRemindFor(null)} title={t('dt_remind')} phone={phone(remindFor)} customerName={name(remindFor)}
          customerLang={normalizeLanguage(remindFor.customers?.message_language)}
          build={(lang) => renderDebtReminder(lang, remindFor.customers?.full_name, Number(remindFor.remaining_amount), { shop_name: settings.shop_name || shop.name, currency_symbol: settings.currency_symbol })} />
      )}
      {adding && <ManualDebt kind={kind} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
    </>
  );
}

function PayDialog({ kind, d, name, onClose, onDone }: { kind: Kind; d: Debt; name: string; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { rpc, settings } = useShop();
  const f = useFormat(settings.currency_symbol);
  const [amount, setAmount] = useState(String(d.remaining_amount));
  const [method, setMethod] = useState('cash');
  const [notes, setNotes] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validatePayment(Number(d.remaining_amount), Number(amount));
    if (err) return toast.error(t(`err_${err}`));
    try { await rpc('debt_add_payment', { p: { kind, debt_id: d.id, amount: Number(amount), method, notes } }); toast.success(t('done')); onDone(); }
    catch (e2) { toast.error(errorText(t, e2)); }
  };
  return (
    <Modal open onClose={onClose} size="sm" title={`${t('dt_pay')} — ${name}`}
      footer={<><button className="btn btn-secondary" onClick={onClose}>{t('cancel')}</button><button className="btn btn-success" form="pay-form">{t('confirm')}</button></>}>
      <form id="pay-form" onSubmit={submit} className="space-y-3">
        <p className="text-sm">{t('dt_remaining')}: <strong className="num">{f.money(d.remaining_amount)}</strong></p>
        <Field label={t('amount')}>{(id) => <input id={id} className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />}</Field>
        <Field label={t('dt_method')}>{(id) => <select id={id} className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
          {['cash', 'card', 'transfer'].map((m) => <option key={m} value={m}>{t(`dt_method_${m}`)}</option>)}</select>}</Field>
        <Field label={t('notes')}>{(id) => <input id={id} className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
      </form>
    </Modal>
  );
}

function History({ kind, d, onClose, onChanged }: { kind: Kind; d: Debt; onClose: () => void; onChanged: () => void }) {
  const { t } = useI18n();
  const { db, rpc, settings, can } = useShop();
  const f = useFormat(settings.currency_symbol);
  const [rows, setRows] = useState<Payment[] | null>(null);
  const [reversing, setReversing] = useState<Payment | null>(null);
  const [reason, setReason] = useState('');
  const load = useCallback(async () => {
    const { data } = await db.from('debt_payments').select('*').eq('debt_kind', kind).eq('debt_id', d.id).order('id');
    setRows((data ?? []) as Payment[]);
  }, [db, kind, d.id]);
  useEffect(() => { load(); }, [load]);
  const reverse = async () => {
    if (!reversing || !reason.trim()) return toast.error(t('err_reason_required'));
    try { await rpc('debt_payment_reverse', { p_payment: reversing.id, p_reason: reason }); setReversing(null); setReason(''); load(); onChanged(); toast.success(t('done')); }
    catch (e) { toast.error(errorText(t, e)); }
  };
  const reversed = new Set((rows ?? []).filter((r) => r.method === 'correction').map((r) => Number(r.notes?.match(/^#(\d+)/)?.[1])));
  return (
    <Modal open onClose={onClose} title={t('dt_payments')} size="lg">
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="text-subtle">{t('no_data')}</p> : (
        <table className="table">
          <thead><tr><th>{t('date')}</th><th className="text-end">{t('amount')}</th><th>{t('dt_method')}</th><th>{t('notes')}</th><th>{t('user')}</th><th></th></tr></thead>
          <tbody>{rows.map((p) => (
            <tr key={p.id}>
              <td className="num text-sm">{f.datetime(p.created_at)}</td>
              <td className={`num text-end font-bold ${p.amount < 0 ? 'text-danger' : 'text-success'}`}>{f.money(p.amount)}</td>
              <td className="text-sm">{t(`dt_method_${p.method}`)}</td>
              <td className="text-sm">{p.notes}</td>
              <td className="text-sm">{p.user_name}</td>
              <td>{can('debts') && p.amount > 0 && !['correction', 'return_credit'].includes(p.method) && !reversed.has(p.id) &&
                <button className="btn btn-ghost btn-sm" onClick={() => setReversing(p)}><Icon name="undo" size={14} />{t('dt_reverse')}</button>}</td>
            </tr>))}
          </tbody>
        </table>
      )}
      {reversing && (
        <div className="mt-4 rounded-xl border-2 border-warning p-3">
          <p className="mb-2 text-sm">{t('dt_reverse_hint')}</p>
          <Field label={`${t('reason')} *`}>{(id) => <input id={id} className="input" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />}</Field>
          <div className="mt-2 flex justify-end gap-2">
            <button className="btn btn-secondary btn-sm" onClick={() => setReversing(null)}>{t('cancel')}</button>
            <button className="btn btn-danger btn-sm" onClick={reverse}>{t('dt_reverse')} · <span className="num">{f.money(reversing.amount)}</span></button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function ManualDebt({ kind, onClose, onDone }: { kind: Kind; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { db, shop, rpc } = useShop();
  const [customer, setCustomer] = useState<CustomerLite | null>(null);
  const [suppliers, setSuppliers] = useState<{ id: number; company_name: string }[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [v, setV] = useState({ amount: '', notes: '', due_date: '' });
  useEffect(() => { if (kind === 'supplier') db.from('suppliers').select('id, company_name').eq('shop_id', shop.id).order('company_name').then(({ data }) => setSuppliers(data ?? [])); }, [db, shop.id, kind]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const person = kind === 'customer' ? customer?.id : Number(supplierId);
    if (!person) return toast.error(t('required'));
    try { await rpc('debt_add_manual', { p: { kind, person_id: person, ...v } }); toast.success(t('done')); onDone(); }
    catch (err) { toast.error(errorText(t, err)); }
  };
  return (
    <Modal open onClose={onClose} title={`${t('dt_add_manual')} — ${t(kind === 'customer' ? 'dt_customers' : 'dt_suppliers')}`}
      footer={<><button className="btn btn-secondary" onClick={onClose}>{t('cancel')}</button><button className="btn btn-primary" form="md-form">{t('save')}</button></>}>
      <form id="md-form" onSubmit={submit} className="space-y-3">
        {kind === 'customer' ? <CustomerPicker value={customer} onChange={setCustomer} placeholder={t('pos_customer')} required />
          : <Field label={t('inv_supplier')}>{(id) => <select id={id} className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">—</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.company_name}</option>)}</select>}</Field>}
        <div className="grid grid-cols-2 gap-3">
          <Field label={`${t('amount')} *`}>{(id) => <input id={id} className="input num" inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} />}</Field>
          <Field label={t('dt_due')}>{(id) => <input id={id} type="date" className="input" value={v.due_date} onChange={(e) => setV({ ...v, due_date: e.target.value })} />}</Field>
        </div>
        <Field label={t('notes')}>{(id) => <input id={id} className="input" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} />}</Field>
      </form>
    </Modal>
  );
}
