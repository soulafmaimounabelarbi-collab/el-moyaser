'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '@/components/providers';
import { useShop } from '@/components/shop';
import { Empty, Field, Icon, Modal, PageHeader, Spinner, errorText, useConfirm, useFormat } from '@/components/ui';
import { toast } from '@/components/toast';
import { ImportDialog } from '@/components/import-dialog';
import { InvoiceScanDialog } from '@/components/invoice-scan';
import { labelHtml, printHtml } from '@/lib/print';

export interface Product {
  id: number; barcode: string | null; name_ar: string; name_fr: string | null; name_en: string | null; category_id: number | null;
  supplier_id: number | null; purchase_price: number; selling_price: number; quantity: number; min_quantity: number; unit: string;
  pieces_per_carton: number; expiry_date: string | null; is_spare_part: boolean; is_used: boolean; is_active: boolean; description: string | null;
}
interface Category { id: number; name_ar: string; name_fr: string | null; name_en: string | null }
interface Supplier { id: number; company_name: string }
type Filter = 'all' | 'available' | 'low' | 'out' | 'expiring' | 'expired' | 'inactive';

export default function Inventory() {
  const { t, locale } = useI18n();
  const { db, shop, rpc, settings, can } = useShop();
  const f = useFormat(settings.currency_symbol);
  const { confirm, confirmNode } = useConfirm();
  const [rows, setRows] = useState<Product[] | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [sups, setSups] = useState<Supplier[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [stockFor, setStockFor] = useState<Product | null>(null);
  const [adjustFor, setAdjustFor] = useState<Product | null>(null);
  const [catsOpen, setCatsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);

  const load = useCallback(async () => {
    const [p, c, s] = await Promise.all([
      db.from('products').select('*').eq('shop_id', shop.id).order('name_ar').limit(5000),
      db.from('categories').select('id,name_ar,name_fr,name_en').eq('shop_id', shop.id).order('sort_order').order('name_ar'),
      db.from('suppliers').select('id,company_name').eq('shop_id', shop.id).order('company_name')
    ]);
    if (p.error) return toast.error(errorText(t, p.error));
    setRows((p.data ?? []) as Product[]); setCats((c.data ?? []) as Category[]); setSups((s.data ?? []) as Supplier[]);
  }, [db, shop.id, t]);
  useEffect(() => { load(); }, [load]);

  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + settings.expiring_days_threshold * 86400000).toISOString().slice(0, 10);
  const isLow = (p: Product) => p.quantity > 0 && p.quantity <= (p.min_quantity || settings.low_stock_threshold);
  const isExpired = (p: Product) => !!p.expiry_date && p.expiry_date <= today;
  const isExpiring = (p: Product) => !!p.expiry_date && p.expiry_date > today && p.expiry_date <= soon;
  const catName = (id: number | null) => { const c = cats.find((x) => x.id === id); return c ? (locale === 'fr' && c.name_fr) || (locale === 'en' && c.name_en) || c.name_ar : '—'; };
  const pname = (p: Product) => (locale === 'fr' && p.name_fr) || (locale === 'en' && p.name_en) || p.name_ar;

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (rows ?? []).filter((p) => {
      if (filter === 'inactive' ? p.is_active : !p.is_active) return false;
      if (cat && String(p.category_id) !== cat) return false;
      if (term && ![p.name_ar, p.name_fr, p.name_en, p.barcode].some((x) => x?.toLowerCase().includes(term))) return false;
      switch (filter) {
        case 'available': return p.quantity > 0;
        case 'low': return isLow(p);
        case 'out': return p.quantity <= 0;
        case 'expiring': return isExpiring(p);
        case 'expired': return isExpired(p);
        default: return true;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, filter, cat, q]);

  const stockValue = list.reduce((s, p) => s + Math.max(p.quantity, 0) * Number(p.purchase_price), 0);

  const remove = async (p: Product) => {
    if (!(await confirm(`${t('delete')} «${p.name_ar}»?`))) return;
    try {
      const res = await rpc<string>('product_delete', { p_id: p.id });
      toast.success(res === 'deactivated' ? t('inv_deactivated') : t('done'));
      load();
    } catch (e) { toast.error(errorText(t, e)); }
  };

  const dispose = async (p: Product) => {
    if (!(await confirm(t('inv_dispose_confirm', { n: p.quantity, p: p.name_ar })))) return;
    try { await rpc('product_dispose_expired', { p_id: p.id, p_quantity: p.quantity, p_reason: '' }); toast.success(t('done')); load(); }
    catch (e) { toast.error(errorText(t, e)); }
  };

  const label = (p: Product) => {
    if (!p.barcode) return toast.error(t('inv_barcode'));
    const { body, css } = labelHtml({ title: p.name_ar, sub: f.money(p.selling_price), code: p.barcode }, '40x25', 1);
    printHtml(p.barcode, body, { paper: '80mm', locale, extraCss: css });
  };

  const filters: [Filter, string][] = [['all', 'all'], ['available', 'inv_filter_available'], ['low', 'inv_filter_low'], ['out', 'inv_filter_out'],
    ['expiring', 'inv_filter_expiring'], ['expired', 'inv_filter_expired'], ['inactive', 'inv_filter_inactive']];

  return (
    <>
      {confirmNode}
      <PageHeader icon="box" title={t('inv_title')}>
        <button className="btn btn-secondary" onClick={() => setCatsOpen(true)}><Icon name="file" size={16} />{t('inv_categories')}</button>
        <button className="btn btn-secondary" onClick={() => setImportOpen(true)}><Icon name="upload" size={16} />{t('inv_import')}</button>
        {(can('suppliers') || can('inventory')) && <button className="btn btn-secondary" onClick={() => setScanOpen(true)}><Icon name="camera" size={16} />{t('inv_scan_invoice')}</button>}
        <button className="btn btn-primary" onClick={() => setEditing('new')}><Icon name="plus" size={16} />{t('inv_add')}</button>
      </PageHeader>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Icon name="search" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-subtle" />
          <label htmlFor="inv-q" className="sr-only">{t('inv_search')}</label>
          <input id="inv-q" className="input ps-10" placeholder={t('inv_search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label htmlFor="inv-cat" className="sr-only">{t('inv_category')}</label>
        <select id="inv-cat" className="input w-auto" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">{t('inv_category')}: {t('all')}</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{catName(c.id)}</option>)}
        </select>
        <span className="text-sm text-muted">{t('inv_value')}: <strong className="num">{f.money(stockValue)}</strong></span>
      </div>
      <nav className="mb-3 flex gap-1 overflow-x-auto" aria-label={t('status')}>
        {filters.map(([k, label]) => (
          <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)} className={`btn btn-sm ${filter === k ? 'btn-primary' : 'btn-secondary'}`}>{t(label)}</button>
        ))}
      </nav>

      {!rows ? <Spinner /> : list.length === 0 ? <Empty icon="box" text={t('no_data')} /> : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead><tr><th>{t('name')}</th><th>{t('inv_barcode')}</th><th>{t('inv_category')}</th><th className="text-end">{t('inv_purchase_price')}</th>
              <th className="text-end">{t('inv_selling_price')}</th><th className="text-end">{t('quantity')}</th><th>{t('inv_expiry')}</th><th>{t('actions')}</th></tr></thead>
            <tbody>{list.map((p) => (
              <tr key={p.id}>
                <td><div className="font-semibold">{pname(p)}</div><div className="flex gap-1">
                  {p.is_spare_part && <span className="badge bg-info/10 text-info">{t('inv_spare')}</span>}
                  {p.is_used && <span className="badge bg-warning/10 text-warning">{t('inv_used')}</span>}</div></td>
                <td className="ltr num text-sm">{p.barcode ?? '—'}</td>
                <td className="text-sm">{catName(p.category_id)}</td>
                <td className="num text-end">{f.money(p.purchase_price)}</td>
                <td className="num text-end font-semibold">{f.money(p.selling_price)}</td>
                <td className="text-end"><span className={`badge num ${p.quantity <= 0 ? 'bg-danger/10 text-danger' : isLow(p) ? 'bg-warning/10 text-warning' : 'bg-success/10 text-success'}`}>{p.quantity} {p.unit}</span></td>
                <td className={`num text-sm ${isExpired(p) ? 'font-bold text-danger' : isExpiring(p) ? 'font-bold text-warning' : ''}`}>{p.expiry_date ? f.date(p.expiry_date) : '—'}</td>
                <td><div className="flex gap-1">
                  <button className="btn-icon" onClick={() => setEditing(p)} aria-label={`${t('edit')} ${p.name_ar}`} title={t('edit')}><Icon name="edit" size={15} /></button>
                  <button className="btn-icon" onClick={() => setStockFor(p)} aria-label={t('inv_add_stock')} title={t('inv_add_stock')}><Icon name="plus" size={15} /></button>
                  <button className="btn-icon" onClick={() => setAdjustFor(p)} aria-label={t('inv_adjust')} title={t('inv_adjust')}><Icon name="refresh" size={15} /></button>
                  <button className="btn-icon" onClick={() => label(p)} aria-label={t('inv_label')} title={t('inv_label')}><Icon name="barcode" size={15} /></button>
                  {isExpired(p) && p.quantity > 0 && <button className="btn-icon !text-warning" onClick={() => dispose(p)} aria-label={t('inv_dispose')} title={t('inv_dispose')}><Icon name="alert" size={15} /></button>}
                  <button className="btn-icon hover:!text-danger" onClick={() => remove(p)} aria-label={`${t('delete')} ${p.name_ar}`} title={t('delete')}><Icon name="trash" size={15} /></button>
                </div></td>
              </tr>))}
            </tbody>
          </table>
        </div>
      )}

      {editing && <ProductForm product={editing === 'new' ? null : editing} cats={cats} sups={sups} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {stockFor && <AddStock p={stockFor} sups={sups} onClose={() => setStockFor(null)} onDone={() => { setStockFor(null); load(); }} />}
      {adjustFor && <Adjust p={adjustFor} onClose={() => setAdjustFor(null)} onDone={() => { setAdjustFor(null); load(); }} />}
      <Categories open={catsOpen} cats={cats} onClose={() => setCatsOpen(false)} onChanged={load} />
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} onDone={load} />
      <InvoiceScanDialog open={scanOpen} onClose={() => setScanOpen(false)} onDone={load} />
    </>
  );
}

function ProductForm({ product, cats, sups, onClose, onSaved }: { product: Product | null; cats: Category[]; sups: Supplier[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const { rpc } = useShop();
  const [v, setV] = useState({
    barcode: product?.barcode ?? '', name_ar: product?.name_ar ?? '', name_fr: product?.name_fr ?? '', name_en: product?.name_en ?? '',
    category_id: product?.category_id?.toString() ?? '', supplier_id: product?.supplier_id?.toString() ?? '',
    purchase_price: product?.purchase_price?.toString() ?? '', selling_price: product?.selling_price?.toString() ?? '',
    quantity: product?.quantity?.toString() ?? '0', min_quantity: product?.min_quantity?.toString() ?? '5', unit: product?.unit ?? 'قطعة',
    pieces_per_carton: product?.pieces_per_carton?.toString() ?? '1', expiry_date: product?.expiry_date ?? '', description: product?.description ?? '',
    is_spare_part: product?.is_spare_part ?? false, is_used: product?.is_used ?? false, is_active: product?.is_active ?? true, adjust_reason: ''
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  const qtyChanged = product && Number(v.quantity) !== product.quantity;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.name_ar.trim()) return toast.error(t('err_name_required'));
    if (qtyChanged && !v.adjust_reason.trim()) return toast.error(t('err_reason_required'));
    setBusy(true);
    try { await rpc('product_save', { p: { ...v, id: product?.id ?? null } }); toast.success(t('saved')); onSaved(); }
    catch (err) { toast.error(errorText(t, err)); } finally { setBusy(false); }
  };
  const genBarcode = () => setV({ ...v, barcode: `2${Date.now().toString().slice(-11)}` });

  return (
    <Modal open onClose={onClose} size="lg" title={product ? t('inv_edit') : t('inv_add')}
      footer={<><button className="btn btn-secondary" onClick={onClose}>{t('cancel')}</button><button className="btn btn-primary" form="prod-form" disabled={busy}>{t('save')}</button></>}>
      <form id="prod-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-3" noValidate>
        <Field label={`${t('inv_name_ar')} *`}>{(id) => <input id={id} className="input" dir="rtl" value={v.name_ar} onChange={set('name_ar')} required />}</Field>
        <Field label={t('inv_name_fr')}>{(id) => <input id={id} className="input" dir="ltr" value={v.name_fr} onChange={set('name_fr')} />}</Field>
        <Field label={t('inv_name_en')}>{(id) => <input id={id} className="input" dir="ltr" value={v.name_en} onChange={set('name_en')} />}</Field>
        <Field label={t('inv_barcode')}>{(id) => <div className="flex gap-1"><input id={id} className="input ltr" value={v.barcode} onChange={set('barcode')} />
          <button type="button" className="btn btn-secondary btn-sm" onClick={genBarcode} title={t('inv_generate_barcode')} aria-label={t('inv_generate_barcode')}><Icon name="barcode" size={14} /></button></div>}</Field>
        <Field label={t('inv_category')}>{(id) => <select id={id} className="input" value={v.category_id} onChange={set('category_id')}><option value="">—</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name_ar}</option>)}</select>}</Field>
        <Field label={t('inv_supplier')}>{(id) => <select id={id} className="input" value={v.supplier_id} onChange={set('supplier_id')}><option value="">—</option>{sups.map((s) => <option key={s.id} value={s.id}>{s.company_name}</option>)}</select>}</Field>
        <Field label={t('inv_purchase_price')}>{(id) => <input id={id} className="input num" inputMode="decimal" value={v.purchase_price} onChange={set('purchase_price')} />}</Field>
        <Field label={t('inv_selling_price')}>{(id) => <input id={id} className="input num" inputMode="decimal" value={v.selling_price} onChange={set('selling_price')} />}</Field>
        <Field label={t('quantity')}>{(id) => <input id={id} className="input num" inputMode="numeric" value={v.quantity} onChange={set('quantity')} />}</Field>
        {qtyChanged && <Field label={`${t('reason')} *`} className="sm:col-span-3" hint={t('log_append_note')}>{(id) => <input id={id} className="input" value={v.adjust_reason} onChange={set('adjust_reason')} />}</Field>}
        <Field label={t('inv_min_qty')}>{(id) => <input id={id} className="input num" inputMode="numeric" value={v.min_quantity} onChange={set('min_quantity')} />}</Field>
        <Field label={t('inv_unit')}>{(id) => <input id={id} className="input" value={v.unit} onChange={set('unit')} />}</Field>
        <Field label={t('inv_pcs_carton')}>{(id) => <input id={id} className="input num" inputMode="numeric" value={v.pieces_per_carton} onChange={set('pieces_per_carton')} />}</Field>
        <Field label={t('inv_expiry')}>{(id) => <input id={id} type="date" className="input" value={v.expiry_date} onChange={set('expiry_date')} />}</Field>
        <div className="flex flex-col justify-end gap-1 text-sm sm:col-span-2">
          <label className="flex items-center gap-2"><input type="checkbox" checked={v.is_spare_part} onChange={(e) => setV({ ...v, is_spare_part: e.target.checked })} />{t('inv_spare')}</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={v.is_used} onChange={(e) => setV({ ...v, is_used: e.target.checked })} />{t('inv_used')}</label>
          {product && <label className="flex items-center gap-2"><input type="checkbox" checked={v.is_active} onChange={(e) => setV({ ...v, is_active: e.target.checked })} />{t('us_active')}</label>}
        </div>
        <Field label={t('inv_description')} className="sm:col-span-3">{(id) => <textarea id={id} className="input" rows={2} value={v.description} onChange={set('description')} />}</Field>
      </form>
    </Modal>
  );
}

function AddStock({ p, sups, onClose, onDone }: { p: Product; sups: Supplier[]; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { rpc } = useShop();
  const [v, setV] = useState({ quantity: '', purchase_price: String(p.purchase_price), selling_price: String(p.selling_price), supplier_id: p.supplier_id?.toString() ?? '', expiry_date: p.expiry_date ?? '', reason: '' });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await rpc('product_add_stock', { p: { ...v, id: p.id } }); toast.success(t('done')); onDone(); }
    catch (err) { toast.error(errorText(t, err)); }
  };
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={`${t('inv_add_stock')} — ${p.name_ar}`}
      footer={<><button className="btn btn-secondary" onClick={onClose}>{t('cancel')}</button><button className="btn btn-primary" form="stock-form">{t('save')}</button></>}>
      <form id="stock-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label={`${t('quantity')} *`}>{(id) => <input id={id} className="input num" inputMode="numeric" value={v.quantity} onChange={set('quantity')} autoFocus />}</Field>
        <Field label={t('inv_supplier')}>{(id) => <select id={id} className="input" value={v.supplier_id} onChange={set('supplier_id')}><option value="">—</option>{sups.map((s) => <option key={s.id} value={s.id}>{s.company_name}</option>)}</select>}</Field>
        <Field label={t('inv_purchase_price')}>{(id) => <input id={id} className="input num" inputMode="decimal" value={v.purchase_price} onChange={set('purchase_price')} />}</Field>
        <Field label={t('inv_selling_price')}>{(id) => <input id={id} className="input num" inputMode="decimal" value={v.selling_price} onChange={set('selling_price')} />}</Field>
        <Field label={t('inv_expiry')}>{(id) => <input id={id} type="date" className="input" value={v.expiry_date} onChange={set('expiry_date')} />}</Field>
        <Field label={t('reason')}>{(id) => <input id={id} className="input" value={v.reason} onChange={set('reason')} />}</Field>
      </form>
    </Modal>
  );
}

function Adjust({ p, onClose, onDone }: { p: Product; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { rpc } = useShop();
  const [qty, setQty] = useState(String(p.quantity));
  const [reason, setReason] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await rpc('product_adjust', { p_id: p.id, p_new_quantity: parseInt(qty, 10), p_reason: reason }); toast.success(t('done')); onDone(); }
    catch (err) { toast.error(errorText(t, err)); }
  };
  return (
    <Modal open onClose={onClose} size="sm" title={`${t('inv_adjust')} — ${p.name_ar}`}
      footer={<><button className="btn btn-secondary" onClick={onClose}>{t('cancel')}</button><button className="btn btn-primary" form="adj-form">{t('save')}</button></>}>
      <form id="adj-form" onSubmit={submit} className="space-y-3">
        <Field label={t('inv_adjust_new')}>{(id) => <input id={id} className="input num" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus />}</Field>
        <Field label={`${t('reason')} *`} hint={t('log_append_note')}>{(id) => <input id={id} className="input" value={reason} onChange={(e) => setReason(e.target.value)} required />}</Field>
      </form>
    </Modal>
  );
}

function Categories({ open, cats, onClose, onChanged }: { open: boolean; cats: Category[]; onClose: () => void; onChanged: () => void }) {
  const { t } = useI18n();
  const { rpc } = useShop();
  const [v, setV] = useState({ name_ar: '', name_fr: '', name_en: '' });
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await rpc('category_save', { p: v }); setV({ name_ar: '', name_fr: '', name_en: '' }); onChanged(); }
    catch (err) { toast.error(errorText(t, err)); }
  };
  const del = async (id: number) => { try { await rpc('category_delete', { p_id: id }); onChanged(); } catch (err) { toast.error(errorText(t, err)); } };
  return (
    <Modal open={open} onClose={onClose} title={t('inv_categories')}>
      <form onSubmit={add} className="mb-4 grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
        <Field label={t('inv_name_ar')}>{(id) => <input id={id} className="input" dir="rtl" value={v.name_ar} onChange={(e) => setV({ ...v, name_ar: e.target.value })} />}</Field>
        <Field label={t('inv_name_fr')}>{(id) => <input id={id} className="input" dir="ltr" value={v.name_fr} onChange={(e) => setV({ ...v, name_fr: e.target.value })} />}</Field>
        <Field label={t('inv_name_en')}>{(id) => <input id={id} className="input" dir="ltr" value={v.name_en} onChange={(e) => setV({ ...v, name_en: e.target.value })} />}</Field>
        <button className="btn btn-primary">{t('add')}</button>
      </form>
      <ul className="divide-y divide-border">
        {cats.map((c) => (
          <li key={c.id} className="flex items-center gap-3 py-2">
            <span className="flex-1 font-semibold">{c.name_ar}</span>
            <span className="text-sm text-subtle">{[c.name_fr, c.name_en].filter(Boolean).join(' · ')}</span>
            <button className="btn-icon hover:!text-danger" onClick={() => del(c.id)} aria-label={`${t('delete')} ${c.name_ar}`}><Icon name="trash" size={15} /></button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
