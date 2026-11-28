'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '@/components/providers';
import { useShop } from '@/components/shop';
import { Empty, Field, Icon, Modal, PageHeader, errorText, useConfirm, useFormat } from '@/components/ui';
import { toast } from '@/components/toast';
import { MessageDialog } from '@/components/message-dialog';
import { CustomerPicker, type CustomerLite } from '@/components/customer-picker';
import { salePayment, saleTotals, type DiscountType, type PaymentMethod } from '@/lib/calc';
import { officialInvoiceHtml, printHtml, receiptHtml, type SaleDoc } from '@/lib/print';
import { renderSaleReceipt, normalizeLanguage } from '@/lib/messages';

interface Product { id: number; name_ar: string; name_fr: string | null; name_en: string | null; barcode: string | null; selling_price: number; quantity: number }
interface Line { key: string; product_id: number | null; name: string; quantity: number; unit_price: number; discount_percent: number; stock?: number }
interface SaleRow extends SaleDoc { id: number; customer_id: number | null; payment_status: string; customers?: { full_name: string; phone: string | null; message_language: string | null } | null }

const clean = (q: string) => q.replace(/[,()*%]/g, ' ').trim();

export default function POS() {
  const { t, locale } = useI18n();
  const { db, shop, rpc, settings, logoUrl, member } = useShop();
  const f = useFormat(settings.currency_symbol);
  const { confirm, confirmNode } = useConfirm();
  const searchRef = useRef<HTMLInputElement>(null);

  const [q, setQ] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [cart, setCart] = useState<Line[]>([]);
  const [customer, setCustomer] = useState<CustomerLite | null>(null);
  const [discountType, setDiscountType] = useState<DiscountType>('percent');
  const [discountValue, setDiscountValue] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [tendered, setTendered] = useState('');
  const [busy, setBusy] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [lastSaleId, setLastSaleId] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  const productName = useCallback((p: Product) => (locale === 'fr' && p.name_fr) || (locale === 'en' && p.name_en) || p.name_ar, [locale]);

  // Search (server side, RLS-scoped to this shop)
  useEffect(() => {
    const term = clean(q);
    const h = setTimeout(async () => {
      let req = db.from('products').select('id,name_ar,name_fr,name_en,barcode,selling_price,quantity')
        .eq('shop_id', shop.id).eq('is_active', true).order('name_ar').limit(60);
      if (term) req = req.or(`name_ar.ilike.%${term}%,name_fr.ilike.%${term}%,name_en.ilike.%${term}%,barcode.eq.${term}`);
      const { data } = await req;
      setResults((data ?? []) as Product[]);
    }, 200);
    return () => clearTimeout(h);
  }, [q, db, shop.id, tick]);

  const add = (p: Product) => {
    if (p.quantity <= 0) return toast.error(t('err_insufficient_stock'));
    setCart((c) => {
      const i = c.findIndex((l) => l.product_id === p.id);
      if (i >= 0) {
        if (c[i].quantity + 1 > p.quantity) { toast.error(t('err_insufficient_stock')); return c; }
        return c.map((l, j) => (j === i ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [...c, { key: `p${p.id}`, product_id: p.id, name: productName(p), quantity: 1, unit_price: Number(p.selling_price), discount_percent: 0, stock: p.quantity }];
    });
  };

  // Barcode scanners type the code and press Enter
  const onSearchKey = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = clean(q);
    if (!code) return;
    const { data } = await db.from('products').select('id,name_ar,name_fr,name_en,barcode,selling_price,quantity')
      .eq('shop_id', shop.id).eq('is_active', true).eq('barcode', code).maybeSingle();
    const hit = (data as Product | null) ?? (results.length === 1 ? results[0] : null);
    if (hit) { add(hit); setQ(''); } else toast.info(t('no_results'));
  };

  const setLine = (key: string, patch: Partial<Line>) => setCart((c) => c.map((l) => {
    if (l.key !== key) return l;
    const next = { ...l, ...patch };
    if (next.stock !== undefined && next.quantity > next.stock) { toast.error(t('err_insufficient_stock')); return l; }
    return next;
  }));

  const totals = useMemo(() => saleTotals(cart.map((l) => ({ quantity: l.quantity, unitPrice: l.unit_price, discountPercent: l.discount_percent })),
    discountType, Number(discountValue) || 0, Number(settings.tax_rate) || 0), [cart, discountType, discountValue, settings.tax_rate]);
  const pay = salePayment(totals.total, method, tendered === '' ? null : Number(tendered));

  const reset = () => { setCart([]); setCustomer(null); setDiscountValue(''); setTendered(''); setMethod('cash'); searchRef.current?.focus(); };

  const loadSale = useCallback(async (id: number) => {
    const { data, error } = await db.from('sales')
      .select('*, sale_items(*), customers(full_name, phone, message_language)').eq('id', id).single();
    if (error) throw error;
    const s = data as SaleRow & { sale_items: SaleDoc['items'] };
    return { ...s, items: s.sale_items, customer_name: s.customers?.full_name, customer_phone: s.customers?.phone } as SaleRow;
  }, [db]);

  const header = { name: settings.shop_name || shop.name, address: settings.shop_address, phone: settings.shop_phone,
    taxNumber: settings.shop_tax_number, logoUrl, footer: settings.receipt_footer };

  const printSale = (s: SaleRow, official = settings.paper_size === 'A4' || settings.paper_size === 'A5') => {
    const body = official ? officialInvoiceHtml(s, header, t, f) : receiptHtml(s, header, t, f);
    printHtml(s.invoice_number, body, { paper: official ? (settings.paper_size === 'A5' ? 'A5' : 'A4') : settings.paper_size, locale });
  };

  const checkout = async (andPrint: boolean) => {
    if (!cart.length) return toast.error(t('err_cart_empty'));
    if (pay.remaining > 0 && !customer) return toast.error(t('err_customer_required_for_debt'));
    setBusy(true);
    try {
      const res = await rpc<{ id: number; invoice_number: string }>('sale_create', {
        p: {
          customer_id: customer?.id ?? null, discount_type: discountType, discount_value: Number(discountValue) || 0,
          payment_method: method, paid_amount: tendered === '' ? null : Number(tendered),
          items: cart.map((l) => ({ product_id: l.product_id, name: l.name, quantity: l.quantity, unit_price: l.unit_price, discount_percent: l.discount_percent }))
        }
      });
      toast.success(t('pos_sale_done', { n: res.invoice_number }));
      setLastSaleId(res.id);
      if (andPrint) printSale(await loadSale(res.id));
      reset();
      setTick((n) => n + 1); // reload stock figures
    } catch (e) {
      toast.error(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {confirmNode}
      <PageHeader icon="cart" title={t('nav_pos')}>
        <button className="btn btn-secondary" onClick={() => setManualOpen(true)}><Icon name="plus" size={16} />{t('pos_manual_item')}</button>
        <button className="btn btn-secondary" disabled={!lastSaleId} onClick={async () => lastSaleId && printSale(await loadSale(lastSaleId), false)}>
          <Icon name="print" size={16} />{t('pos_last_receipt')}
        </button>
        <button className="btn btn-secondary" onClick={() => setHistoryOpen(true)}><Icon name="file" size={16} />{t('pos_history')}</button>
      </PageHeader>

      <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
        <section aria-label={t('search')}>
          <div className="relative mb-3">
            <Icon name="search" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-subtle" />
            <label htmlFor="pos-search" className="sr-only">{t('pos_search')}</label>
            <input id="pos-search" ref={searchRef} autoFocus className="input ps-10 text-base" placeholder={t('pos_search')}
              value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onSearchKey} autoComplete="off" />
          </div>
          {results.length === 0 ? <Empty icon="search" text={t('no_results')} /> : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {results.map((p) => (
                <li key={p.id}>
                  <button className="card flex h-full w-full flex-col items-start gap-1 p-3 text-start hover:border-primary disabled:opacity-50"
                    onClick={() => add(p)} disabled={p.quantity <= 0}>
                    <span className="line-clamp-2 font-bold">{productName(p)}</span>
                    {p.barcode && <span className="ltr num text-xs text-subtle">{p.barcode}</span>}
                    <span className="num mt-auto font-extrabold text-primary">{f.money(p.selling_price)}</span>
                    <span className={`text-xs font-semibold ${p.quantity > 0 ? 'text-success' : 'text-danger'}`}>
                      {p.quantity > 0 ? t('pos_in_stock', { n: p.quantity }) : t('pos_out_of_stock')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card flex flex-col p-4" aria-label={t('pos_cart')}>
          <div className="mb-3 flex items-center gap-2">
            <h2 className="flex items-center gap-2 text-lg font-bold"><Icon name="cart" />{t('pos_cart')}</h2>
            {cart.length > 0 && <button className="btn btn-ghost btn-sm ms-auto" onClick={reset}>{t('pos_clear')}</button>}
          </div>
          <CustomerPicker value={customer} onChange={setCustomer} placeholder={t('pos_walk_in')} />

          <div className="my-3 max-h-[340px] flex-1 overflow-y-auto">
            {cart.length === 0 ? <p className="py-10 text-center text-subtle">{t('pos_cart_empty')}</p> : (
              <ul className="divide-y divide-border">
                {cart.map((l) => (
                  <li key={l.key} className="py-2">
                    <div className="flex items-start gap-2">
                      <span className="flex-1 font-semibold">{l.name}</span>
                      <span className="num font-bold">{f.money(l.quantity * l.unit_price * (1 - l.discount_percent / 100))}</span>
                      <button className="btn-icon !h-7 !w-7 text-danger" aria-label={`${t('delete')} ${l.name}`} onClick={() => setCart((c) => c.filter((x) => x.key !== l.key))}><Icon name="x" size={14} /></button>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                      <button className="btn-icon !h-7 !w-7" aria-label="−" onClick={() => l.quantity > 1 && setLine(l.key, { quantity: l.quantity - 1 })}>−</button>
                      <input aria-label={t('quantity')} className="input num w-16 py-1 text-center" inputMode="numeric" value={l.quantity}
                        onChange={(e) => { const n = parseInt(e.target.value, 10); if (n > 0) setLine(l.key, { quantity: n }); }} />
                      <button className="btn-icon !h-7 !w-7" aria-label="+" onClick={() => setLine(l.key, { quantity: l.quantity + 1 })}>+</button>
                      <span className="text-subtle">×</span>
                      <input aria-label={t('pos_unit_price')} className="input num w-24 py-1" inputMode="decimal" value={l.unit_price}
                        onChange={(e) => setLine(l.key, { unit_price: Math.max(0, Number(e.target.value) || 0) })} />
                      <label className="flex items-center gap-1 text-subtle">%
                        <input aria-label={t('pos_discount')} className="input num w-14 py-1" inputMode="decimal" value={l.discount_percent || ''}
                          onChange={(e) => setLine(l.key, { discount_percent: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} />
                      </label>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2 border-t border-border pt-3 text-sm">
            <div className="flex justify-between"><span>{t('pos_subtotal')}</span><span className="num">{f.money(totals.subtotal)}</span></div>
            <div className="flex items-center gap-2">
              <span>{t('pos_discount')}</span>
              <input aria-label={t('pos_discount')} className="input num ms-auto w-24 py-1" inputMode="decimal" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} />
              <select aria-label={t('pos_discount')} className="input w-20 py-1" value={discountType} onChange={(e) => setDiscountType(e.target.value as DiscountType)}>
                <option value="percent">%</option><option value="fixed">{f.symbol}</option>
              </select>
              <span className="num w-28 text-end text-danger">−{f.money(totals.discount)}</span>
            </div>
            {totals.tax > 0 && <div className="flex justify-between"><span>{t('pos_tax')} ({settings.tax_rate}%)</span><span className="num">{f.money(totals.tax)}</span></div>}
            <div className="flex justify-between border-t border-border pt-2 text-xl font-extrabold text-success">
              <span>{t('pos_grand_total')}</span><span className="num">{f.money(totals.total)}</span>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1" role="radiogroup" aria-label={t('dt_method')}>
              {(['cash', 'credit', 'pending'] as PaymentMethod[]).map((m) => (
                <button key={m} role="radio" aria-checked={method === m} onClick={() => { setMethod(m); setTendered(''); }}
                  className={`btn ${method === m ? 'btn-primary' : 'btn-secondary'}`}>{t(`pos_${m}`)}</button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="pos-paid" className="flex-1">{t('pos_paid_amount')}</label>
              <input id="pos-paid" className="input num w-32 py-1" inputMode="decimal" placeholder={method === 'cash' ? String(totals.total) : '0'}
                value={tendered} onChange={(e) => setTendered(e.target.value)} />
              <button className="btn btn-secondary btn-sm" onClick={() => setTendered(String(totals.total))}>{t('pos_exact')}</button>
            </div>
            {pay.change > 0 && <div className="flex justify-between font-bold text-info"><span>{t('pos_change')}</span><span className="num">{f.money(pay.change)}</span></div>}
            {pay.remaining > 0 && <div className="flex justify-between font-bold text-warning"><span>{t('pos_remaining_debt')}</span><span className="num">{f.money(pay.remaining)}</span></div>}

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button className="btn btn-secondary min-h-[48px]" disabled={busy || !cart.length} onClick={() => checkout(false)}>{t('pos_checkout')}</button>
              <button className="btn btn-success min-h-[48px]" disabled={busy || !cart.length} onClick={() => checkout(true)}><Icon name="print" size={16} />{t('pos_checkout_print')}</button>
            </div>
            <p className="text-xs text-subtle">{member.full_name}</p>
          </div>
        </section>
      </div>

      <ManualItem open={manualOpen} onClose={() => setManualOpen(false)}
        onAdd={(l) => { setCart((c) => [...c, { ...l, key: `m${Date.now()}`, product_id: null, discount_percent: 0 }]); setManualOpen(false); }} />
      <SalesHistory open={historyOpen} onClose={() => setHistoryOpen(false)} loadSale={loadSale} printSale={printSale} confirm={confirm} />
    </>
  );
}

function ManualItem({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (l: { name: string; quantity: number; unit_price: number }) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('1');
  useEffect(() => { if (open) { setName(''); setPrice(''); setQty('1'); } }, [open]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !(Number(price) >= 0) || !(parseInt(qty, 10) > 0)) return toast.error(t('required'));
    onAdd({ name: name.trim(), unit_price: Number(price), quantity: parseInt(qty, 10) });
  };
  return (
    <Modal open={open} onClose={onClose} title={t('pos_manual_item')} size="sm"
      footer={<><button className="btn btn-secondary" onClick={onClose}>{t('cancel')}</button><button className="btn btn-primary" form="manual-form">{t('add')}</button></>}>
      <form id="manual-form" onSubmit={submit} className="space-y-3">
        <p className="text-sm text-subtle">{t('pos_manual_hint')}</p>
        <Field label={t('name')}>{(id) => <input id={id} className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('price')}>{(id) => <input id={id} className="input num" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />}</Field>
          <Field label={t('quantity')}>{(id) => <input id={id} className="input num" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />}</Field>
        </div>
      </form>
    </Modal>
  );
}

function SalesHistory({ open, onClose, loadSale, printSale, confirm }: {
  open: boolean; onClose: () => void; loadSale: (id: number) => Promise<SaleRow>;
  printSale: (s: SaleRow, official?: boolean) => void; confirm: (m: string, danger?: boolean) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const { db, shop, rpc, settings } = useShop();
  const f = useFormat(settings.currency_symbol);
  const [rows, setRows] = useState<SaleRow[]>([]);
  const [q, setQ] = useState('');
  const [ret, setRet] = useState<SaleRow | null>(null);
  const [wa, setWa] = useState<SaleRow | null>(null);

  const load = useCallback(async () => {
    let req = db.from('sales').select('*, customers(full_name, phone, message_language)').eq('shop_id', shop.id).order('id', { ascending: false }).limit(100);
    if (clean(q)) req = req.ilike('invoice_number', `%${clean(q)}%`);
    const { data } = await req;
    setRows(((data ?? []) as SaleRow[]).map((s) => ({ ...s, customer_name: s.customers?.full_name, customer_phone: s.customers?.phone })));
  }, [db, shop.id, q]);
  useEffect(() => { if (open) load(); }, [open, load]);

  const cancel = async (s: SaleRow) => {
    if (!(await confirm(t('pos_cancel_confirm', { n: s.invoice_number })))) return;
    try { await rpc('sale_cancel', { p_id: s.id, p_reason: '' }); toast.success(t('done')); load(); }
    catch (e) { toast.error(errorText(t, e)); }
  };

  return (
    <Modal open={open} onClose={onClose} title={t('pos_history')} size="xl">
      <label htmlFor="hist-q" className="sr-only">{t('pos_find_invoice')}</label>
      <input id="hist-q" className="input mb-3 max-w-xs" placeholder={t('pos_find_invoice')} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="overflow-x-auto">
        <table className="table">
          <thead><tr><th>{t('pos_invoice')}</th><th>{t('date')}</th><th>{t('pos_customer')}</th><th className="text-end">{t('total')}</th><th>{t('status')}</th><th>{t('actions')}</th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} className={s.cancelled_at ? 'opacity-60' : ''}>
                <td className="ltr num font-semibold">{s.invoice_number}</td>
                <td className="num">{f.datetime(s.created_at)}</td>
                <td>{s.customer_name ?? '—'}</td>
                <td className="num text-end font-bold">{f.money(s.final_amount)}</td>
                <td>{s.cancelled_at ? <span className="badge bg-danger/10 text-danger">{t('pos_cancelled')}</span>
                  : <span className="badge bg-surface-2">{t(`pos_payment_status_${s.payment_status}`)}</span>}</td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    <button className="btn btn-secondary btn-sm" onClick={async () => printSale(await loadSale(s.id), false)}>{t('pos_receipt')}</button>
                    <button className="btn btn-secondary btn-sm" onClick={async () => printSale(await loadSale(s.id), true)}>{t('pos_official_invoice')}</button>
                    <button className="btn btn-secondary btn-sm" onClick={async () => setWa(await loadSale(s.id))}>WhatsApp</button>
                    {!s.cancelled_at && <button className="btn btn-secondary btn-sm" onClick={async () => setRet(await loadSale(s.id))}>{t('pos_returns')}</button>}
                    {!s.cancelled_at && <button className="btn btn-sm text-danger hover:bg-danger/10" onClick={() => cancel(s)}>{t('pos_cancel_sale')}</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ReturnDialog sale={ret} onClose={() => setRet(null)} onDone={() => { setRet(null); load(); }} />
      {wa && (
        <MessageDialog open={!!wa} onClose={() => setWa(null)} title={t('pos_send_whatsapp')} phone={wa.customer_phone} customerName={wa.customer_name}
          customerLang={normalizeLanguage(wa.customers?.message_language)}
          build={(lang) => renderSaleReceipt(lang, wa, wa.items.map((i) => ({ name: i.product_name, quantity: i.quantity, unit_price: i.unit_price })),
            { shop_name: settings.shop_name, currency_symbol: settings.currency_symbol })} />
      )}
    </Modal>
  );
}

function ReturnDialog({ sale, onClose, onDone }: { sale: SaleRow | null; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { db, rpc, settings } = useShop();
  const f = useFormat(settings.currency_symbol);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [restock, setRestock] = useState<Record<number, boolean>>({});
  const [returned, setReturned] = useState<Record<number, number>>({});
  const [method, setMethod] = useState<'cash' | 'credit_reduction'>('cash');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const items = (sale?.items ?? []) as (SaleDoc['items'][number] & { id: number })[];

  useEffect(() => {
    if (!sale) return;
    setQty({}); setRestock({}); setReason(''); setMethod('cash');
    db.from('sale_return_items').select('sale_item_id, quantity').in('sale_item_id', items.map((i) => i.id)).then(({ data }) => {
      const m: Record<number, number> = {};
      (data ?? []).forEach((r: { sale_item_id: number; quantity: number }) => { m[r.sale_item_id] = (m[r.sale_item_id] ?? 0) + r.quantity; });
      setReturned(m);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sale]);

  const refund = items.reduce((s, i) => s + (parseInt(qty[i.id] ?? '0', 10) || 0) * i.unit_price * (1 - i.discount_percent / 100), 0);

  const submit = async () => {
    if (!sale) return;
    setBusy(true);
    try {
      const res = await rpc<{ return_number: string }>('sale_return_create', {
        p: { sale_id: sale.id, refund_method: method, reason,
             items: items.map((i) => ({ sale_item_id: i.id, quantity: parseInt(qty[i.id] ?? '0', 10) || 0, restock: restock[i.id] ?? true })) }
      });
      toast.success(t('pos_return_done', { n: res.return_number }));
      onDone();
    } catch (e) { toast.error(errorText(t, e)); } finally { setBusy(false); }
  };

  return (
    <Modal open={!!sale} onClose={onClose} title={t('pos_return_title', { n: sale?.invoice_number ?? '' })} size="lg"
      footer={<><button className="btn btn-secondary" onClick={onClose}>{t('cancel')}</button>
        <button className="btn btn-primary" disabled={busy || refund <= 0} onClick={submit}>{t('confirm')} · <span className="num">{f.money(refund)}</span></button></>}>
      <table className="table">
        <thead><tr><th>{t('pos_items')}</th><th className="text-end">{t('quantity')}</th><th>{t('pos_return_qty')}</th><th>{t('pos_restock')}</th></tr></thead>
        <tbody>{items.map((i) => {
          const avail = i.quantity - (returned[i.id] ?? 0);
          return (
            <tr key={i.id}>
              <td>{i.product_name}<div className="num text-xs text-subtle">{f.money(i.unit_price)}</div></td>
              <td className="num text-end">{i.quantity}</td>
              <td><input aria-label={`${t('pos_return_qty')} ${i.product_name}`} className="input num w-20 py-1" inputMode="numeric" disabled={avail <= 0}
                value={qty[i.id] ?? ''} onChange={(e) => { const n = Math.min(avail, Math.max(0, parseInt(e.target.value, 10) || 0)); setQty({ ...qty, [i.id]: n ? String(n) : '' }); }} />
                <span className="hint">{t('pos_returnable', { n: avail })}</span></td>
              <td><input type="checkbox" aria-label={`${t('pos_restock')} ${i.product_name}`} checked={restock[i.id] ?? true} onChange={(e) => setRestock({ ...restock, [i.id]: e.target.checked })} /></td>
            </tr>);
        })}</tbody>
      </table>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <fieldset>
          <legend className="label">{t('pos_refund_method')}</legend>
          <div className="seg">
            <label><input type="radio" name="ref-m" checked={method === 'cash'} onChange={() => setMethod('cash')} /><span>{t('pos_refund_cash')}</span></label>
            {sale?.customer_id && <label><input type="radio" name="ref-m" checked={method === 'credit_reduction'} onChange={() => setMethod('credit_reduction')} /><span>{t('pos_refund_credit')}</span></label>}
          </div>
        </fieldset>
        <Field label={t('reason')}>{(id) => <input id={id} className="input" value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      </div>
    </Modal>
  );
}
