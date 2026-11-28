'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from './providers';
import { useShop } from './shop';
import { Field, Icon, Modal, Spinner, errorText, useFormat } from './ui';
import { toast } from './toast';

interface Line { name: string; barcode: string | null; quantity: number; unit_cost: number; product_id: number | null }

/**
 * Supplier invoice from a photo: the server reads it with an AI vision model, the lines are shown
 * here for review, and only "Confirm purchase" writes anything (stock in, cost prices, cash, supplier debt).
 */
export function InvoiceScanDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { db, shop, rpc, settings } = useShop();
  const f = useFormat(settings.currency_symbol);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<Line[] | null>(null);
  const [suppliers, setSuppliers] = useState<{ id: number; company_name: string }[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [newSupplier, setNewSupplier] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [paid, setPaid] = useState('');

  useEffect(() => {
    if (!open) return;
    setLines(null); setSupplierId(''); setNewSupplier(''); setInvoiceNo(''); setPaid('');
    db.from('suppliers').select('id, company_name').eq('shop_id', shop.id).order('company_name').then(({ data }) => setSuppliers(data ?? []));
  }, [open, db, shop.id]);

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const body = new FormData();
      body.set('shop_id', shop.id);
      body.set('file', file);
      const res = await fetch('/api/invoice-scan', { method: 'POST', body });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || 'generic');
      // Match lines to existing products by barcode, then by Arabic name
      const { data: prods } = await db.from('products').select('id, name_ar, barcode').eq('shop_id', shop.id).limit(20000);
      const byBarcode = new Map((prods ?? []).filter((p) => p.barcode).map((p) => [p.barcode, p.id]));
      const byName = new Map((prods ?? []).map((p) => [p.name_ar.trim().toLowerCase(), p.id]));
      const found: Line[] = (out.lines as { name: string; barcode: string | null; quantity: number; unit_price: number }[]).map((l) => ({
        name: l.name, barcode: l.barcode, quantity: l.quantity, unit_cost: l.unit_price,
        product_id: (l.barcode && byBarcode.get(l.barcode)) || byName.get(l.name.toLowerCase()) || null
      }));
      if (!found.length) toast.info(t('scan_none'));
      setLines(found);
      setInvoiceNo(out.invoice_number ?? '');
      const match = suppliers.find((s) => out.supplier_name && s.company_name.toLowerCase() === String(out.supplier_name).toLowerCase());
      if (match) setSupplierId(String(match.id)); else setNewSupplier(out.supplier_name ?? '');
    } catch (e) {
      toast.error(errorText(t, e));
    } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const total = (lines ?? []).reduce((s, l) => s + l.quantity * l.unit_cost, 0);
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls!.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const confirm = async () => {
    if (!lines?.length) return;
    setBusy(true);
    try {
      let sup = supplierId ? Number(supplierId) : null;
      if (!sup) {
        if (!newSupplier.trim()) throw new Error('supplier_not_found');
        sup = await rpc<number>('supplier_save', { p: { company_name: newSupplier } });
      }
      const res = await rpc<number>('purchase_create', {
        p: { supplier_id: sup, supplier_invoice: invoiceNo, paid_amount: Number(paid) || 0,
             items: lines.map((l) => ({ product_id: l.product_id, name: l.name, barcode: l.barcode, quantity: l.quantity, unit_cost: l.unit_cost })) }
      });
      toast.success(t('su_purchase_saved', { n: String(res) }));
      onDone();
      onClose();
    } catch (e) { toast.error(errorText(t, e)); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} size="xl" title={<span className="flex items-center gap-2"><Icon name="camera" />{t('scan_title')}</span>}
      footer={<>
        <button className="btn btn-secondary" onClick={onClose}>{t('cancel')}</button>
        {lines ? <button className="btn btn-primary" disabled={busy || !lines.length} onClick={confirm}><Icon name="check" size={15} />{t('scan_confirm')}</button>
          : <button className="btn btn-primary" disabled={busy} onClick={() => fileRef.current?.click()}><Icon name="upload" size={15} />{t('scan_upload')}</button>}
      </>}>
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" capture="environment" className="hidden" aria-label={t('scan_upload')}
        onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      {busy && !lines && <Spinner label={t('scan_reading')} />}
      {!busy && !lines && <p className="text-muted">{t('scan_review')}</p>}
      {lines && (
        <div className="space-y-3">
          <p className="rounded-xl bg-info/10 p-3 text-sm font-semibold text-info">{t('scan_review')}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t('inv_supplier')}>
              {(id) => (
                <select id={id} className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">{t('new')}…</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.company_name}</option>)}
                </select>
              )}
            </Field>
            {!supplierId && <Field label={t('su_company')}>{(id) => <input id={id} className="input" value={newSupplier} onChange={(e) => setNewSupplier(e.target.value)} />}</Field>}
            <Field label={t('su_supplier_invoice')}>{(id) => <input id={id} className="input ltr" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />}</Field>
          </div>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="table">
              <thead><tr><th>{t('name')}</th><th>{t('inv_barcode')}</th><th>{t('quantity')}</th><th>{t('su_unit_cost')}</th><th className="text-end">{t('total')}</th><th></th></tr></thead>
              <tbody>{lines.map((l, i) => (
                <tr key={i}>
                  <td><input aria-label={t('name')} className="input" value={l.name} onChange={(e) => setLine(i, { name: e.target.value })} />
                    <span className={`hint ${l.product_id ? 'text-success' : 'text-warning'}`}>{l.product_id ? '✓' : t('su_new_product_name')}</span></td>
                  <td><input aria-label={t('inv_barcode')} className="input ltr w-36" value={l.barcode ?? ''} onChange={(e) => setLine(i, { barcode: e.target.value || null })} /></td>
                  <td><input aria-label={t('quantity')} className="input num w-20" inputMode="numeric" value={l.quantity} onChange={(e) => setLine(i, { quantity: Math.max(1, parseInt(e.target.value, 10) || 1) })} /></td>
                  <td><input aria-label={t('su_unit_cost')} className="input num w-28" inputMode="decimal" value={l.unit_cost} onChange={(e) => setLine(i, { unit_cost: Math.max(0, Number(e.target.value) || 0) })} /></td>
                  <td className="num text-end">{f.money(l.quantity * l.unit_cost)}</td>
                  <td><button className="btn-icon hover:!text-danger" aria-label={t('delete')} onClick={() => setLines(lines.filter((_, j) => j !== i))}><Icon name="trash" size={14} /></button></td>
                </tr>))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <Field label={t('su_paid_now')}>{(id) => <input id={id} className="input num w-40" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} />}</Field>
            <div className="text-end"><div className="num text-xl font-extrabold">{f.money(total)}</div>
              {total - (Number(paid) || 0) > 0 && <div className="text-sm text-warning">{t('su_rest_debt', { v: f.money(total - (Number(paid) || 0)) })}</div>}</div>
          </div>
        </div>
      )}
    </Modal>
  );
}
