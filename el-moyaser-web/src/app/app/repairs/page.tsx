'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '@/components/providers';
import { useShop } from '@/components/shop';
import { Empty, Field, Icon, Modal, PageHeader, Spinner, StatusBadge, errorText, useConfirm, useFormat } from '@/components/ui';
import { toast } from '@/components/toast';
import { CustomerPicker, type CustomerLite } from '@/components/customer-picker';
import { MessageDialog } from '@/components/message-dialog';
import { PAYMENT_TERMS, repairDelivery, validateTerms, type PaymentTerms } from '@/lib/calc';
import { LANGUAGES, LANGUAGE_LABELS, REPAIR_EVENTS, STATUS_EVENT, normalizeLanguage, renderRepairMessage, type Lang, type RepairEvent } from '@/lib/messages';
import { LABEL_SIZES, labelHtml, printHtml, repairTicketHtml, type LabelSize } from '@/lib/print';

const STAGES = ['received', 'checking', 'repairing', 'ready', 'delivered'] as const;
const NEXT: Record<string, string | undefined> = { received: 'checking', checking: 'repairing', repairing: 'ready', ready: 'delivered' };

interface Repair {
  id: number; ticket_number: string; customer_id: number; device_type: string; device_brand: string | null; device_model: string | null;
  device_serial: string | null; accessories: string | null; problem_description: string; technician_notes: string | null;
  status: string; priority: string; estimated_cost: number | null; labor_cost: number; parts_cost: number; total_cost: number;
  advance_paid: number; payment_terms: PaymentTerms | null; payment_terms_note: string | null; payment_due_date: string | null;
  message_language: Lang | null; sms_sent: boolean; technician_id: string | null; received_at: string; expected_delivery: string | null;
  delivered_at: string | null; updated_at: string;
  customers: { full_name: string; phone: string | null; message_language: string | null } | null;
}
interface LogRow { id: number; old_status: string | null; new_status: string; notes: string | null; user_name: string; created_at: string }

const device = (r: Pick<Repair, 'device_type' | 'device_brand' | 'device_model'>) => [r.device_type, r.device_brand, r.device_model].filter(Boolean).join(' ');

export default function Repairs() {
  const { t, locale } = useI18n();
  const { db, shop, rpc, settings } = useShop();
  const f = useFormat(settings.currency_symbol);
  const { confirm, confirmNode } = useConfirm();
  const [rows, setRows] = useState<Repair[] | null>(null);
  const [filter, setFilter] = useState('');
  const [q, setQ] = useState('');
  const [techs, setTechs] = useState<{ user_id: string; full_name: string }[]>([]);
  const [editing, setEditing] = useState<Repair | 'new' | null>(null);
  const [viewing, setViewing] = useState<Repair | null>(null);
  const [statusFor, setStatusFor] = useState<Repair | null>(null);
  const [notifyFor, setNotifyFor] = useState<Repair | null>(null);
  const [labelFor, setLabelFor] = useState<Repair | null>(null);

  const load = useCallback(async () => {
    const term = q.replace(/[,()*%]/g, ' ').trim();
    let req = db.from('repairs').select('*, customers(full_name, phone, message_language)').eq('shop_id', shop.id).order('id', { ascending: false }).limit(300);
    if (term) {
      // customer name / phone matches become a customer_id filter
      const { data: cs } = await db.from('customers').select('id').eq('shop_id', shop.id).or(`full_name.ilike.%${term}%,phone.ilike.%${term}%`).limit(200);
      const ids = (cs ?? []).map((c: { id: number }) => c.id);
      req = req.or([`ticket_number.ilike.%${term}%`, `device_type.ilike.%${term}%`, `device_model.ilike.%${term}%`, `device_brand.ilike.%${term}%`,
        ...(ids.length ? [`customer_id.in.(${ids.join(',')})`] : [])].join(','));
    }
    const { data, error } = await req;
    if (error) return toast.error(errorText(t, error));
    setRows((data ?? []) as Repair[]);
  }, [db, shop.id, q, t]);

  useEffect(() => { const h = setTimeout(load, 250); return () => clearTimeout(h); }, [load]);
  useEffect(() => {
    db.from('shop_members').select('user_id, full_name, role').eq('shop_id', shop.id).eq('is_active', true)
      .then(({ data }) => setTechs((data ?? []).filter((m: { role: string }) => m.role !== 'cashier')));
  }, [db, shop.id]);

  const list = useMemo(() => (rows ?? []).filter((r) => !filter || r.status === filter), [rows, filter]);
  const count = (s: string) => (rows ?? []).filter((r) => r.status === s).length;

  const advance = async (r: Repair) => {
    const next = NEXT[r.status];
    if (!next) return;
    if (next === 'delivered') return setStatusFor(r);
    try {
      await rpc('repair_set_status', { p_id: r.id, p_status: next, p_notes: null, p_collected: null });
      await load();
      if (next === 'ready' && (await confirm(t('rp_ask_notify'), false))) setNotifyFor({ ...r, status: 'ready' });
    } catch (e) { toast.error(errorText(t, e)); }
  };

  const remove = async (r: Repair) => {
    if (!(await confirm(t('rp_delete_confirm', { n: r.ticket_number })))) return;
    try { await rpc('repair_delete', { p_id: r.id }); toast.success(t('done')); load(); }
    catch (e) { toast.error(errorText(t, e)); }
  };

  const printTicket = async (r: Repair) => {
    const body = await repairTicketHtml({
      ticket_number: r.ticket_number, received_at: r.received_at, customer_name: r.customers?.full_name, customer_phone: r.customers?.phone,
      device: device(r), accessories: r.accessories, problem_description: r.problem_description, estimated_cost: r.estimated_cost,
      advance_paid: Number(r.advance_paid), expected_delivery: r.expected_delivery, payment_due_date: r.payment_due_date,
      terms: r.payment_terms ? (r.payment_terms === 'custom' ? r.payment_terms_note ?? '' : `${t(`pt_${r.payment_terms}`)}${r.payment_terms_note ? ` — ${r.payment_terms_note}` : ''}`) : undefined
    }, { name: settings.shop_name || shop.name, address: settings.shop_address, phone: settings.shop_phone }, t, f);
    printHtml(r.ticket_number, body, { paper: settings.paper_size, locale });
  };

  return (
    <>
      {confirmNode}
      <PageHeader icon="wrench" title={t('rp_title')}>
        <div className="relative">
          <Icon name="search" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-subtle" />
          <label htmlFor="rp-q" className="sr-only">{t('rp_search')}</label>
          <input id="rp-q" className="input w-[min(80vw,360px)] ps-10" placeholder={t('rp_search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button className="btn btn-primary" onClick={() => setEditing('new')}><Icon name="plus" size={16} />{t('rp_new')}</button>
      </PageHeader>

      <nav className="mb-4 flex gap-2 overflow-x-auto pb-1" aria-label={t('status')}>
        <Pill active={filter === ''} onClick={() => setFilter('')} label={t('all')} n={rows?.length ?? 0} stage="all" />
        {STAGES.map((s) => <Pill key={s} active={filter === s} onClick={() => setFilter(s)} label={t(`stage_${s}`)} n={count(s)} stage={s} />)}
        {count('cancelled') > 0 && <Pill active={filter === 'cancelled'} onClick={() => setFilter('cancelled')} label={t('st_cancelled')} n={count('cancelled')} stage="cancelled" />}
      </nav>

      {!rows ? <Spinner /> : list.length === 0 ? (
        <Empty icon="wrench" text={t('rp_empty')}><button className="btn btn-primary" onClick={() => setEditing('new')}>{t('rp_new')}</button></Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((r) => <Card key={r.id} r={r} f={f} onView={() => setViewing(r)} onEdit={() => setEditing(r)} onAdvance={() => advance(r)}
            onNotify={() => setNotifyFor(r)} onPrint={() => printTicket(r)} onDelete={() => remove(r)} />)}
        </ul>
      )}

      {editing && <RepairForm repair={editing === 'new' ? null : editing} techs={techs} onClose={() => setEditing(null)}
        onSaved={async (num, id) => { setEditing(null); await load(); if (num) toast.success(t('rp_saved', { n: num }));
          if (num && id) { const { data } = await db.from('repairs').select('*, customers(full_name, phone, message_language)').eq('id', id).single(); if (data) printTicket(data as Repair); } }} />}
      {viewing && <Details r={viewing} onClose={() => setViewing(null)} onStatus={() => { setStatusFor(viewing); setViewing(null); }}
        onNotify={() => { setNotifyFor(viewing); setViewing(null); }} onPrint={() => printTicket(viewing)} onLabel={() => setLabelFor(viewing)} />}
      {statusFor && <StatusDialog r={statusFor} onClose={() => setStatusFor(null)} onDone={async (s) => { const r = statusFor; setStatusFor(null); await load();
        if (s === 'ready' && (await confirm(t('rp_ask_notify'), false))) setNotifyFor({ ...r, status: 'ready' }); }} />}
      {notifyFor && (
        <MessageDialog open onClose={() => setNotifyFor(null)} title={t('rp_notify')} phone={notifyFor.customers?.phone} customerName={notifyFor.customers?.full_name}
          customerLang={normalizeLanguage(notifyFor.message_language) ?? normalizeLanguage(notifyFor.customers?.message_language)}
          events={REPAIR_EVENTS.map((e) => ({ key: e, label: t(`ev_${e}`) }))} initialEvent={STATUS_EVENT[notifyFor.status]}
          build={(lang, ev) => renderRepairMessage(ev as RepairEvent, lang, { ...notifyFor, customer_name: notifyFor.customers?.full_name },
            { shop_name: settings.shop_name || shop.name, currency_symbol: settings.currency_symbol })}
          onSent={async (channel) => { try { await rpc('repair_mark_notified', { p_id: notifyFor.id, p_channel: channel }); load(); } catch { /* the message itself was sent */ } }} />
      )}
      {labelFor && <LabelDialog r={labelFor} onClose={() => setLabelFor(null)} />}
    </>
  );
}

function Pill({ active, onClick, label, n, stage }: { active: boolean; onClick: () => void; label: string; n: number; stage: string }) {
  const color = stage === 'all' ? 'primary' : `st-${stage}`;
  return (
    <button aria-pressed={active} onClick={onClick}
      className={`flex min-w-[120px] shrink-0 items-center gap-3 rounded-full border px-4 py-2.5 text-sm font-semibold shadow-card ${active ? `border-transparent bg-${color === 'primary' ? 'primary' : color} text-white` : 'border-border bg-surface'}`}>
      <span>{label}</span><b className="num ms-auto text-lg">{n}</b>
    </button>
  );
}

function Card({ r, f, onView, onEdit, onAdvance, onNotify, onPrint, onDelete }: {
  r: Repair; f: ReturnType<typeof useFormat>; onView: () => void; onEdit: () => void; onAdvance: () => void; onNotify: () => void; onPrint: () => void; onDelete: () => void;
}) {
  const { t } = useI18n();
  const idx = STAGES.indexOf(r.status as typeof STAGES[number]);
  const locked = r.status === 'delivered' || r.status === 'cancelled';
  const total = Number(r.total_cost);
  const remaining = Math.max(0, total - Number(r.advance_paid));
  const today = new Date().toISOString().slice(0, 10);
  const late = r.expected_delivery && ['received', 'checking', 'repairing'].includes(r.status) && r.expected_delivery < today;
  const next = NEXT[r.status];
  return (
    <li className={`card relative grid gap-4 p-4 md:grid-cols-[150px_1fr_180px_160px_auto] md:items-center ${r.priority === 'urgent' ? 'border-s-4 border-s-danger' : r.priority === 'high' ? 'border-s-4 border-s-warning' : ''}`}>
      <div>
        <button className="ltr num text-start font-extrabold hover:text-primary hover:underline" onClick={onView}>{r.ticket_number}</button>
        <div className="text-sm text-muted">{f.date(r.received_at)}</div>
        {(r.priority === 'urgent' || r.priority === 'high') && <div className="text-xs font-bold text-danger">{t(`pr_${r.priority}`)}</div>}
      </div>
      <div className="min-w-0">
        <div className="truncate font-bold">{device(r)}</div>
        <p className="truncate text-sm text-muted">{r.problem_description}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-subtle">
          <Icon name="user" size={13} /><span>{r.customers?.full_name}</span>
          {r.customers?.phone && <span className="ltr num">{r.customers.phone}</span>}
        </div>
      </div>
      <div className="flex flex-col items-center gap-2">
        <div className="flex gap-1" aria-hidden="true">{STAGES.map((s, i) => <i key={s} className={`h-1.5 w-6 rounded-full ${r.status !== 'cancelled' && i <= idx ? `bg-st-${r.status}` : 'bg-border'}`} />)}</div>
        <StatusBadge status={r.status} />
        {late && <span className="text-xs font-bold text-danger">{t('rp_overdue')}</span>}
      </div>
      <div className="text-end">
        {total > 0 ? <><div className="num font-extrabold">{f.money(total)}</div>
          <div className={`text-xs font-bold ${remaining > 0 ? 'text-warning' : 'text-success'}`}>{remaining > 0 ? `${t('rp_remaining')} ${f.money(remaining)}` : t('rp_fully_paid')}</div></>
          : r.estimated_cost ? <><div className="num font-extrabold">≈ {f.money(r.estimated_cost)}</div><div className="text-xs text-subtle">{t('rp_estimate_short')}</div></> : null}
      </div>
      <div className="flex flex-col items-end gap-2">
        {next && <button className="btn btn-sm border-border bg-surface-2" onClick={onAdvance}>{t(`next_${r.status}`)}</button>}
        <div className="flex gap-1">
          <button className="btn-icon" onClick={onView} aria-label={t('details')} title={t('details')}><Icon name="eye" size={16} /></button>
          {!locked && <button className="btn-icon" onClick={onEdit} aria-label={t('edit')} title={t('edit')}><Icon name="edit" size={16} /></button>}
          {r.status !== 'cancelled' && <button className={`btn-icon ${r.status === 'ready' && !r.sms_sent ? '!text-success' : ''}`} onClick={onNotify} aria-label={t('rp_notify')} title={t('rp_notify')}><Icon name="message" size={16} /></button>}
          <button className="btn-icon" onClick={onPrint} aria-label={t('rp_print_ticket')} title={t('rp_print_ticket')}><Icon name="print" size={16} /></button>
          {r.status !== 'delivered' && <button className="btn-icon hover:!text-danger" onClick={onDelete} aria-label={t('delete')} title={t('delete')}><Icon name="trash" size={16} /></button>}
        </div>
      </div>
    </li>
  );
}

function Details({ r, onClose, onStatus, onNotify, onPrint, onLabel }: { r: Repair; onClose: () => void; onStatus: () => void; onNotify: () => void; onPrint: () => void; onLabel: () => void }) {
  const { t } = useI18n();
  const { db, settings } = useShop();
  const f = useFormat(settings.currency_symbol);
  const [log, setLog] = useState<LogRow[]>([]);
  useEffect(() => { db.from('repair_status_log').select('*').eq('repair_id', r.id).order('id').then(({ data }) => setLog((data ?? []) as LogRow[])); }, [db, r.id]);
  const idx = STAGES.indexOf(r.status as typeof STAGES[number]);
  const lang = normalizeLanguage(r.message_language) ?? normalizeLanguage(r.customers?.message_language) ?? settings.default_message_language;
  const remaining = Math.max(0, Number(r.total_cost) - Number(r.advance_paid));
  const kv = (label: string, value: React.ReactNode, cls = '') => value ? <div className={`grid grid-cols-[minmax(110px,40%)_1fr] gap-3 border-b border-border py-2 text-sm last:border-0 ${cls}`}><span className="font-semibold text-muted">{label}</span><span className="font-semibold">{value}</span></div> : null;
  const locked = r.status === 'delivered' || r.status === 'cancelled';
  return (
    <Modal open onClose={onClose} size="lg" title={<span className="flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-full bg-primary text-primary-ink"><Icon name="wrench" size={18} /></span>{t('rp_details_title', { n: r.ticket_number })}</span>}
      footer={<>
        <button className="btn btn-secondary me-auto" onClick={onPrint}><Icon name="print" size={15} />{t('rp_print_ticket')}</button>
        {r.status !== 'cancelled' && <button className="btn btn-secondary" onClick={onNotify}><Icon name="message" size={15} />{t('rp_notify')}</button>}
        {!locked && <button className="btn btn-secondary" onClick={onStatus}><Icon name="refresh" size={15} />{t('rp_change_status')}</button>}
        <button className="btn btn-secondary" onClick={onClose}>{t('close')}</button>
        <button className="btn btn-primary" onClick={onLabel}><Icon name="barcode" size={15} />{t('rp_print_label')}</button>
      </>}>
      <ol className={`mb-6 flex ${r.status === 'cancelled' ? 'opacity-50' : ''}`} aria-label={t('status')}>
        {STAGES.map((s, i) => {
          const done = r.status !== 'cancelled' && i <= idx;
          return (
            <li key={s} className="relative flex flex-1 flex-col items-center gap-2 text-center">
              {i < STAGES.length - 1 && <span className={`absolute top-4 h-0.5 w-[calc(100%-40px)] ltr:left-[calc(50%+20px)] rtl:right-[calc(50%+20px)] ${done && i < idx ? `bg-st-${s}` : 'bg-border'}`} aria-hidden="true" />}
              <span className={`z-10 grid h-8 w-8 place-items-center rounded-full border-2 text-sm font-extrabold ${done ? `border-st-${s} bg-st-${s} text-white` : 'border-border bg-surface text-muted'}`}>
                {done ? <Icon name="check" size={14} /> : i + 1}
              </span>
              <span className={`text-xs font-semibold sm:text-sm ${done ? 'text-ink' : 'text-muted'}`}>{t(`st_${s}`)}</span>
            </li>
          );
        })}
      </ol>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-border">
          <h3 className="flex items-center gap-2 bg-primary/10 px-4 py-3 font-extrabold"><Icon name="user" className="text-primary" />{t('rp_customer_info')}</h3>
          <div className="px-4 py-1">
            {kv(t('pos_customer'), r.customers?.full_name)}
            {kv(t('phone'), r.customers?.phone && <span className="ltr num">{r.customers.phone}</span>)}
            {kv(t('rp_device_info'), device(r))}
            {kv(t('rp_serial'), r.device_serial)}
            {kv(t('rp_accessories'), r.accessories)}
            {kv(t('rp_problem'), r.problem_description)}
            {kv(t('msg_language'), LANGUAGE_LABELS[lang])}
          </div>
        </section>
        <section className="overflow-hidden rounded-xl border border-border">
          <h3 className="flex items-center gap-2 bg-primary/10 px-4 py-3 font-extrabold"><Icon name="file" className="text-primary" />{t('rp_cost_details')}</h3>
          <div className="px-4 py-1">
            {kv(t('rp_labor'), <span className="num">{f.money(r.labor_cost)}</span>)}
            {kv(t('rp_parts'), <span className="num">{f.money(r.parts_cost)}</span>)}
            {Number(r.estimated_cost) > 0 && kv(t('rp_estimated'), <span className="num">{f.money(r.estimated_cost)}</span>)}
            {Number(r.advance_paid) > 0 && kv(t('rp_advance'), <span className="num">{f.money(r.advance_paid)}</span>)}
            {kv(t('rp_total'), <span className="num text-xl font-extrabold text-primary">{f.money(r.total_cost)}</span>, 'bg-primary/5')}
            {remaining > 0 && r.status !== 'cancelled' && kv(t('rp_remaining'), <span className="num font-extrabold text-warning">{f.money(remaining)}</span>)}
            {r.payment_terms && kv(t('pt_title'), r.payment_terms === 'custom' ? r.payment_terms_note : `${t(`pt_${r.payment_terms}`)}${r.payment_terms_note ? ` — ${r.payment_terms_note}` : ''}`)}
            {r.payment_due_date && kv(t('pt_due'), f.date(r.payment_due_date))}
          </div>
        </section>
      </div>
      <div className={`mt-4 flex items-center gap-4 rounded-xl border p-4 border-st-${r.status}/20 bg-st-${r.status}/10`}>
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full bg-st-${r.status} text-white`}><Icon name={r.status === 'cancelled' ? 'x' : 'check'} size={22} /></span>
        <div><strong className={`text-st-${r.status}`}>{t(`st_${r.status}`)}</strong><p className="text-sm text-muted">{t(`rp_bd_${r.status}`)}</p></div>
      </div>
      {r.technician_notes && <p className="mt-3 rounded-xl bg-surface-2 p-3 text-sm"><strong>{t('rp_tech_notes')}:</strong> {r.technician_notes}</p>}
      <details className="mt-3 rounded-xl border border-border p-3">
        <summary className="cursor-pointer font-bold">{t('rp_history')} ({log.length})</summary>
        <ul className="mt-2 divide-y divide-border text-sm">
          {log.map((l) => <li key={l.id} className="flex flex-wrap items-center gap-2 py-2"><StatusBadge status={l.new_status} /><span className="num text-subtle">{f.datetime(l.created_at)}</span><span>— {l.user_name}</span>{l.notes && <span className="text-muted">{l.notes}</span>}</li>)}
        </ul>
      </details>
    </Modal>
  );
}

function StatusDialog({ r, onClose, onDone }: { r: Repair; onClose: () => void; onDone: (s: string) => void }) {
  const { t } = useI18n();
  const { rpc, settings } = useShop();
  const f = useFormat(settings.currency_symbol);
  const [status, setStatus] = useState(NEXT[r.status] ?? 'cancelled');
  const [notes, setNotes] = useState('');
  const [collected, setCollected] = useState('');
  const [busy, setBusy] = useState(false);
  const d = repairDelivery({ laborCost: Number(r.labor_cost), partsCost: Number(r.parts_cost), advancePaid: Number(r.advance_paid) }, collected === '' ? null : Number(collected));
  const submit = async () => {
    setBusy(true);
    try {
      await rpc('repair_set_status', { p_id: r.id, p_status: status, p_notes: notes || null, p_collected: status === 'delivered' && collected !== '' ? Number(collected) : null });
      toast.success(t('done'));
      onDone(status);
    } catch (e) { toast.error(errorText(t, e)); } finally { setBusy(false); }
  };
  const options = ['received', 'checking', 'repairing', 'ready', 'delivered', 'cancelled'].filter((s) => s !== r.status);
  return (
    <Modal open onClose={onClose} title={`${t('rp_change_status')} — ${r.ticket_number}`}
      footer={<><button className="btn btn-secondary" onClick={onClose}>{t('cancel')}</button><button className="btn btn-primary" disabled={busy} onClick={submit}>{t('confirm')}</button></>}>
      <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <legend className="label">{t('status')}</legend>
        {options.map((s) => (
          <label key={s} className={`flex cursor-pointer items-center gap-2 rounded-xl border-2 p-3 ${status === s ? `border-st-${s} bg-st-${s}/10` : 'border-border'}`}>
            <input type="radio" name="st" checked={status === s} onChange={() => setStatus(s)} /><span className="font-semibold">{t(`st_${s}`)}</span>
          </label>
        ))}
      </fieldset>
      {status === 'delivered' && (
        <Field label={t('rp_collected')} hint={t('rp_collected_hint', { v: f.money(d.remaining) })} className="mt-4">
          {(id) => <input id={id} className="input num" inputMode="decimal" value={collected} onChange={(e) => setCollected(e.target.value)} placeholder={String(d.remaining)} />}
        </Field>
      )}
      {status === 'delivered' && d.unpaidDebt > 0 && <p className="mt-2 text-sm font-bold text-warning">{t('pos_remaining_debt')}: <span className="num">{f.money(d.unpaidDebt)}</span></p>}
      <Field label={t('notes')} className="mt-4">{(id) => <textarea id={id} className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
    </Modal>
  );
}

function RepairForm({ repair, techs, onClose, onSaved }: { repair: Repair | null; techs: { user_id: string; full_name: string }[]; onClose: () => void; onSaved: (ticket?: string, id?: number) => void }) {
  const { t } = useI18n();
  const { rpc, settings } = useShop();
  const [customer, setCustomer] = useState<CustomerLite | null>(repair ? { id: repair.customer_id, full_name: repair.customers?.full_name ?? '', phone: repair.customers?.phone ?? null, message_language: repair.customers?.message_language ?? null } : null);
  const [v, setV] = useState({
    device_type: repair?.device_type ?? '', device_brand: repair?.device_brand ?? '', device_model: repair?.device_model ?? '',
    device_serial: repair?.device_serial ?? '', accessories: repair?.accessories ?? '', problem_description: repair?.problem_description ?? '',
    priority: repair?.priority ?? 'normal', estimated_cost: repair?.estimated_cost?.toString() ?? '', labor_cost: repair?.labor_cost?.toString() ?? '',
    parts_cost: repair?.parts_cost?.toString() ?? '', advance_paid: '', technician_id: repair?.technician_id ?? '', expected_delivery: repair?.expected_delivery ?? '',
    technician_notes: repair?.technician_notes ?? '',
    payment_terms: (repair?.payment_terms ?? settings.repair_default_payment_terms ?? 'on_delivery') as PaymentTerms,
    payment_terms_note: repair?.payment_terms_note ?? '', payment_due_date: repair?.payment_due_date ?? ''
  });
  const customerLang = normalizeLanguage(customer?.message_language);
  const [lang, setLang] = useState<Lang>(repair?.message_language ?? customerLang ?? settings.default_message_language);
  const [saveLang, setSaveLang] = useState(!customerLang);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });

  useEffect(() => {
    const cl = normalizeLanguage(customer?.message_language);
    if (!repair) { setLang(cl ?? settings.default_message_language); setSaveLang(!cl); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer?.id]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return toast.error(t('err_customer_required'));
    if (!v.device_type.trim()) return toast.error(t('err_device_required'));
    if (!v.problem_description.trim()) return toast.error(t('err_problem_required'));
    const due = v.payment_terms === 'credit' || v.payment_terms === 'installments' ? v.payment_due_date : '';
    const termsErr = validateTerms({ terms: v.payment_terms, note: v.payment_terms_note, dueDate: due });
    if (termsErr) return toast.error(t(`err_${termsErr}`));
    setBusy(true);
    try {
      const p = { ...v, payment_due_date: due || null, customer_id: customer.id, message_language: lang, save_language_to_customer: saveLang,
        technician_id: v.technician_id || null, expected_delivery: v.expected_delivery || null };
      if (repair) {
        const { advance_paid: _ignored, ...rest } = p;
        await rpc('repair_update', { p: { ...rest, id: repair.id } });
        onSaved();
      } else {
        const res = await rpc<{ id: number; ticket_number: string }>('repair_create', { p });
        onSaved(res.ticket_number, res.id);
      }
    } catch (err) { toast.error(errorText(t, err)); } finally { setBusy(false); }
  };

  const showDue = v.payment_terms === 'credit' || v.payment_terms === 'installments';
  return (
    <Modal open onClose={onClose} size="lg" title={repair ? t('rp_edit_title', { n: repair.ticket_number }) : t('rp_new')}
      footer={<><button className="btn btn-secondary" onClick={onClose}>{t('cancel')}</button><button className="btn btn-primary" form="rp-form" disabled={busy}>{busy ? t('saving') : t('save')}</button></>}>
      <form id="rp-form" onSubmit={submit} className="space-y-4" noValidate>
        <section className="rounded-xl border border-border p-4">
          <h3 className="mb-3 flex items-center gap-2 font-extrabold"><Icon name="user" className="text-primary" />{t('rp_customer_info')}</h3>
          <CustomerPicker value={customer} onChange={setCustomer} placeholder={t('pos_customer')} required />
          <fieldset className="mt-3">
            <legend className="label flex items-center gap-1"><Icon name="globe" size={14} />{t('msg_language')}</legend>
            <div className="seg">{LANGUAGES.map((l) => <label key={l}><input type="radio" name="rp-lang" checked={lang === l} onChange={() => setLang(l)} /><span>{LANGUAGE_LABELS[l]}</span></label>)}</div>
            <span className="hint">{customerLang ? t('msg_lang_customer', { v: LANGUAGE_LABELS[customerLang] }) : t('msg_lang_default', { v: LANGUAGE_LABELS[settings.default_message_language] })}</span>
            <label className="mt-1 flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={saveLang} onChange={(e) => setSaveLang(e.target.checked)} />{t('msg_lang_save')}</label>
          </fieldset>
        </section>

        <section className="rounded-xl border border-border p-4">
          <h3 className="mb-3 flex items-center gap-2 font-extrabold"><Icon name="phone" className="text-primary" />{t('rp_device_info')}</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={`${t('rp_device_type')} *`}>{(id) => <input id={id} className="input" value={v.device_type} onChange={set('device_type')} required />}</Field>
            <Field label={t('rp_brand')}>{(id) => <input id={id} className="input" value={v.device_brand} onChange={set('device_brand')} />}</Field>
            <Field label={t('rp_model')}>{(id) => <input id={id} className="input" value={v.device_model} onChange={set('device_model')} />}</Field>
            <Field label={t('rp_serial')}>{(id) => <input id={id} className="input ltr" value={v.device_serial} onChange={set('device_serial')} />}</Field>
            <Field label={t('rp_accessories')}>{(id) => <input id={id} className="input" value={v.accessories} onChange={set('accessories')} />}</Field>
            <Field label={t('rp_priority')}>{(id) => <select id={id} className="input" value={v.priority} onChange={set('priority')}>{['low', 'normal', 'high', 'urgent'].map((p) => <option key={p} value={p}>{t(`pr_${p}`)}</option>)}</select>}</Field>
          </div>
          <Field label={`${t('rp_problem')} *`} className="mt-3">{(id) => <textarea id={id} className="input" rows={3} value={v.problem_description} onChange={set('problem_description')} required />}</Field>
        </section>

        <section className="rounded-xl border border-border p-4">
          <h3 className="mb-3 flex items-center gap-2 font-extrabold"><Icon name="cash" className="text-primary" />{t('rp_cost_section')}</h3>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label={t('rp_estimated')}>{(id) => <input id={id} className="input num" inputMode="decimal" value={v.estimated_cost} onChange={set('estimated_cost')} />}</Field>
            <Field label={t('rp_labor')}>{(id) => <input id={id} className="input num" inputMode="decimal" value={v.labor_cost} onChange={set('labor_cost')} />}</Field>
            <Field label={t('rp_parts')}>{(id) => <input id={id} className="input num" inputMode="decimal" value={v.parts_cost} onChange={set('parts_cost')} />}</Field>
            {!repair && <Field label={t('rp_advance')}>{(id) => <input id={id} className="input num" inputMode="decimal" value={v.advance_paid} onChange={set('advance_paid')} />}</Field>}
            <Field label={t('rp_technician')}>{(id) => <select id={id} className="input" value={v.technician_id} onChange={set('technician_id')}><option value="">{t('rp_unassigned')}</option>{techs.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}</select>}</Field>
            <Field label={t('rp_expected')}>{(id) => <input id={id} type="date" className="input" value={v.expected_delivery} onChange={set('expected_delivery')} />}</Field>
          </div>
          <fieldset className="mt-4 border-t border-dashed border-border pt-3">
            <legend className="flex items-center gap-2 px-1 font-extrabold"><Icon name="card" size={16} />{t('pt_title')}</legend>
            <p className="hint mb-2">{t('pt_hint')}</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {PAYMENT_TERMS.map((k) => (
                <label key={k} className={`flex cursor-pointer gap-2 rounded-xl border-2 p-3 ${v.payment_terms === k ? 'border-primary bg-primary/5' : 'border-border'}`}>
                  <input type="radio" name="terms" className="mt-1" checked={v.payment_terms === k} onChange={() => setV({ ...v, payment_terms: k })} />
                  <span><strong className="block text-sm">{t(`pt_${k}`)}</strong><small className="text-subtle">{t(`ptd_${k}`)}</small></span>
                </label>
              ))}
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label={v.payment_terms === 'custom' ? `${t('pt_note_required')} *` : t('pt_note')}>{(id) => <textarea id={id} className="input" rows={2} value={v.payment_terms_note} onChange={set('payment_terms_note')} />}</Field>
              {showDue && <Field label={`${t('pt_due')}${v.payment_terms === 'credit' ? ' *' : ''}`}>{(id) => <input id={id} type="date" className="input" value={v.payment_due_date} onChange={set('payment_due_date')} />}</Field>}
            </div>
          </fieldset>
        </section>
        <Field label={t('rp_tech_notes')}>{(id) => <textarea id={id} className="input" rows={2} value={v.technician_notes} onChange={set('technician_notes')} />}</Field>
      </form>
    </Modal>
  );
}

function LabelDialog({ r, onClose }: { r: Repair; onClose: () => void }) {
  const { t, locale } = useI18n();
  const { settings, shop } = useShop();
  const [size, setSize] = useState<LabelSize>('50x30');
  const [copies, setCopies] = useState('1');
  const print = () => {
    const { body, css } = labelHtml({ title: device(r), sub: `${r.customers?.full_name ?? ''} ${r.customers?.phone ?? ''}`, small: `${settings.shop_name || shop.name} · ${r.problem_description}`, code: r.ticket_number }, size, parseInt(copies, 10) || 1);
    printHtml(r.ticket_number, body, { paper: '80mm', locale, extraCss: css });
  };
  return (
    <Modal open onClose={onClose} title={t('rp_print_label')} size="sm"
      footer={<><button className="btn btn-secondary" onClick={onClose}>{t('close')}</button><button className="btn btn-primary" onClick={print}><Icon name="print" size={15} />{t('print')}</button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('rp_label_size')}>{(id) => <select id={id} className="input" value={size} onChange={(e) => setSize(e.target.value as LabelSize)}>{Object.keys(LABEL_SIZES).map((s) => <option key={s} value={s}>{s}</option>)}</select>}</Field>
        <Field label={t('rp_label_copies')}>{(id) => <input id={id} className="input num" inputMode="numeric" value={copies} onChange={(e) => setCopies(e.target.value)} />}</Field>
      </div>
    </Modal>
  );
}
