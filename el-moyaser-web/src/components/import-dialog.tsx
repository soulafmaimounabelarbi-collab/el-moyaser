'use client';
import { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { useI18n } from './providers';
import { useShop } from './shop';
import { Icon, Modal, errorText, useFormat } from './ui';
import { toast } from './toast';
import { FIELD_KEYS, TEMPLATE_SAMPLE, fileHash, readGrid, validateRows, type Catalog, type Checked, type Column, type RawRow, type Sheet } from '@/lib/import/products';

type Step = 'start' | 'preview' | 'summary';
interface Summary { created: number; updated: number; imported: number; skipped: number; failed: number; details: { row: number; outcome: string; name?: string; code?: string; reason?: string }[] }

const FIELD_LABEL: Record<string, string> = {
  barcode: 'inv_barcode', name_ar: 'inv_name_ar', name_fr: 'inv_name_fr', name_en: 'inv_name_en', category: 'inv_category', supplier: 'inv_supplier',
  purchase_price: 'inv_purchase_price', selling_price: 'inv_selling_price', quantity: 'quantity', min_quantity: 'inv_min_qty', unit: 'inv_unit',
  pieces_per_carton: 'inv_pcs_carton', expiry_date: 'inv_expiry', is_spare_part: 'inv_spare', is_used: 'inv_used', description: 'inv_description'
};
const TABLE_FIELDS = ['barcode', 'name_ar', 'category', 'purchase_price', 'selling_price', 'quantity', 'expiry_date'];
const STATUS_TONE: Record<string, string> = { valid: 'success', warning: 'warning', existing: 'info', duplicate: 'primary', error: 'danger' };

export function ImportDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { db, shop, rpc, settings } = useShop();
  const f = useFormat(settings.currency_symbol);
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>('start');
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [rows, setRows] = useState<Checked[]>([]);
  const [choice, setChoice] = useState<Record<number, boolean>>({});
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [meta, setMeta] = useState<{ name: string; hash: string; previous: { created_at: string; imported: number } | null } | null>(null);
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState<number | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);
  const label = (k: string) => t(FIELD_LABEL[k] ?? k);

  const close = () => { setStep('start'); setSheet(null); setRows([]); setSummary(null); setEditing(null); onClose(); };

  const downloadTemplate = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(TEMPLATE_SAMPLE, { header: FIELD_KEYS }), 'Products');
    const info = [['column', 'English', 'Français', 'العربية'], ...FIELD_KEYS.map((k) => [k, k === 'name_ar' ? 'required' : '', k === 'name_ar' ? 'obligatoire' : '', k === 'name_ar' ? 'مطلوب' : ''])];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(info), 'Instructions');
    XLSX.writeFile(wb, 'products-import-template.xlsx');
  };

  const loadCatalog = async (): Promise<Catalog> => {
    const [p, c, s] = await Promise.all([
      db.from('products').select('id,name_ar,quantity,barcode').eq('shop_id', shop.id).limit(20000),
      db.from('categories').select('name_ar,name_fr,name_en').eq('shop_id', shop.id),
      db.from('suppliers').select('company_name,contact_name').eq('shop_id', shop.id)
    ]);
    const byBarcode = new Map(); const byName = new Map();
    (p.data ?? []).forEach((x: { id: number; name_ar: string; quantity: number; barcode: string | null }) => {
      if (x.barcode) byBarcode.set(x.barcode, x);
      byName.set(x.name_ar.trim().toLowerCase(), x);
    });
    return {
      byBarcode, byName,
      categories: (c.data ?? []).flatMap((x: Record<string, string | null>) => [x.name_ar, x.name_fr, x.name_en]).filter(Boolean).map((x) => String(x).toLowerCase()),
      suppliers: (s.data ?? []).flatMap((x: Record<string, string | null>) => [x.company_name, x.contact_name]).filter(Boolean).map((x) => String(x).toLowerCase())
    };
  };

  const onFile = async (file: File) => {
    if (!/\.xlsx?$/i.test(file.name)) return toast.error('.xlsx / .xls');
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { cellDates: true });
      const name = wb.SheetNames.find((n) => /product|produit|article|منتج|مخزون|stock/i.test(n)) ?? wb.SheetNames[0];
      const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: null });
      const sh = readGrid(grid);
      const cat = await loadCatalog();
      const hash = await fileHash(buf);
      const { data: prev } = await db.from('import_log').select('created_at, imported').eq('shop_id', shop.id).eq('kind', 'products')
        .eq('file_hash', hash).order('id', { ascending: false }).limit(1).maybeSingle();
      const checked = validateRows(sh.rows, sh.columns, cat);
      setSheet(sh); setCatalog(cat); setRows(checked); setMeta({ name: file.name, hash, previous: prev });
      setChoice(Object.fromEntries(checked.map((r) => [r.row, ['valid', 'warning', 'existing'].includes(r.status)])));
      setStep('preview');
    } catch (e) {
      toast.error((e as Error).message === 'no_header' ? t('imp_missing_cols', { v: t('inv_name_ar') }) : errorText(t, e));
    } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const revalidate = (next: RawRow[]) => {
    if (!sheet || !catalog) return;
    const before = Object.fromEntries(rows.map((r) => [r.row, r.status]));
    const checked = validateRows(next, sheet.columns, catalog);
    setRows(checked);
    setChoice((c) => {
      const out = { ...c };
      checked.forEach((r) => {
        if (before[r.row] === 'error' && r.status !== 'error' && r.status !== 'duplicate') out[r.row] = true;
        if (r.status === 'error') out[r.row] = false;
      });
      return out;
    });
  };

  const selected = rows.filter((r) => choice[r.row] && r.status !== 'error');
  const counts = useMemo(() => rows.reduce<Record<string, number>>((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {}), [rows]);
  const visible = rows.filter((r) => filter === 'all' || r.status === filter);

  const commit = async () => {
    setBusy(true);
    try {
      const payload = selected.map((r) => ({ row: r.row, ...r.parsed }));
      const res = await rpc<Summary>('products_import', { p_rows: payload, p_file_hash: meta?.hash ?? '', p_file_name: meta?.name ?? '' });
      const skippedByUser = rows.length - selected.length;
      setSummary({ ...res, skipped: res.skipped + skippedByUser });
      setStep('summary');
      onDone();
    } catch (e) { toast.error(errorText(t, e)); } finally { setBusy(false); }
  };

  const issueLine = (r: Checked) => [
    ...r.errors.map((i) => ({ tone: 'danger', text: `${i.col ? `${i.col}${r.row}` : `${t('imp_row')} ${r.row}`} ${i.field ? `${label(i.field)}: ` : ''}${t(`imp_e_${i.code}`, i.params)}` })),
    ...(r.duplicateOf ? [{ tone: 'primary', text: t('imp_d_file', { row: r.duplicateOf }) }] : []),
    ...(r.existing ? [{ tone: 'info', text: (r.parsed?.quantity ?? 0) > 0 ? t('imp_x_existing', { name: r.existing.name, qty: r.existing.quantity, add: r.parsed?.quantity ?? 0 }) : t('imp_x_existing_noqty', { name: r.existing.name }) }] : []),
    ...r.warnings.map((i) => ({ tone: 'warning', text: `${i.col ? `${i.col}${r.row}` : ''} ${i.field ? `${label(i.field)}: ` : ''}${t(`imp_e_${i.code}`, i.params)}` }))
  ];

  return (
    <Modal open={open} onClose={close} size={step === 'preview' ? 'xl' : 'lg'}
      title={<span className="flex items-center gap-2"><Icon name="upload" />{step === 'preview' ? t('imp_preview') : step === 'summary' ? t('imp_summary') : t('imp_title')}</span>}
      footer={step === 'start' ? <>
        <button className="btn btn-secondary" onClick={close}>{t('cancel')}</button>
        <button className="btn btn-secondary" onClick={downloadTemplate}><Icon name="download" size={15} />{t('imp_template')}</button>
        <button className="btn btn-primary" disabled={busy} onClick={() => fileRef.current?.click()}><Icon name="upload" size={15} />{t('imp_choose')}</button>
      </> : step === 'preview' ? <>
        <button className="btn btn-secondary me-auto" onClick={() => setStep('start')}>{t('back')}</button>
        <button className="btn btn-secondary" onClick={close}>{t('cancel')}</button>
        <button className="btn btn-primary" disabled={busy || !selected.length} onClick={commit}><Icon name="check" size={15} />{t('imp_run', { n: selected.length })}</button>
      </> : <button className="btn btn-primary" onClick={close}>{t('close')}</button>}>
      <input ref={fileRef} type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
        className="hidden" aria-label={t('imp_choose')} onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />

      {step === 'start' && (
        <div className="space-y-3">
          <p className="text-muted">{t('imp_intro')}</p>
          <p className="flex gap-2 rounded-xl bg-surface-2 p-3 text-sm"><Icon name="info" className="mt-0.5 shrink-0" />{t('imp_note')}</p>
        </div>
      )}

      {step === 'preview' && sheet && meta && (
        <div className="space-y-3">
          <p className="text-sm"><Icon name="file" size={15} className="inline" /> <strong>{meta.name}</strong> · {t('imp_rows', { n: rows.length })}</p>
          {meta.previous && <p role="alert" className="rounded-xl bg-warning/10 p-3 text-sm font-semibold text-warning">{t('imp_prev_import', { date: f.datetime(meta.previous.created_at), n: meta.previous.imported })}</p>}
          {sheet.missingRequired.length > 0 && <p role="alert" className="rounded-xl bg-danger/10 p-3 text-sm font-semibold text-danger">{t('imp_missing_cols', { v: sheet.missingRequired.map(label).join(', ') })}</p>}
          {sheet.unknownHeaders.length > 0 && <p className="rounded-xl bg-surface-2 p-3 text-sm">{t('imp_unknown_cols', { v: sheet.unknownHeaders.map((h) => `${h.header} (${h.col})`).join(', ') })}</p>}
          <div className="flex flex-wrap gap-2">
            {['all', 'valid', 'existing', 'warning', 'duplicate', 'error'].filter((k) => k === 'all' || counts[k]).map((k) => (
              <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)} className={`btn btn-sm ${filter === k ? 'btn-primary' : 'btn-secondary'}`}>
                {k === 'all' ? t('all') : t(`imp_${k}`)} <b className="num">{k === 'all' ? rows.length : counts[k]}</b>
              </button>
            ))}
          </div>

          {editing !== null && <RowEditor row={rows.find((r) => r.row === editing)!} columns={sheet.columns} label={label}
            onCancel={() => setEditing(null)}
            onApply={(values) => { const next = rows.map((r) => (r.row === editing ? { row: r.row, values } : { row: r.row, values: r.values })); setEditing(null); revalidate(next); }} />}

          <div className="max-h-[52vh] overflow-auto rounded-xl border border-border">
            <table className="table">
              <thead className="sticky top-0"><tr><th><span className="sr-only">✓</span></th><th>{t('imp_row')}</th><th></th><th>{t('status')}</th><th>{t('imp_issues')}</th>
                {TABLE_FIELDS.filter((k) => sheet.columns.some((c) => c.key === k)).map((k) => <th key={k}>{sheet.columns.find((c) => c.key === k)!.col} · {label(k)}</th>)}</tr></thead>
              <tbody>{visible.map((r) => (
                <tr key={r.row} className={r.status === 'error' ? 'bg-danger/5' : ''}>
                  <td><input type="checkbox" aria-label={`${t('imp_row')} ${r.row}`} checked={!!choice[r.row] && r.status !== 'error'} disabled={r.status === 'error'}
                    onChange={(e) => setChoice({ ...choice, [r.row]: e.target.checked })} /></td>
                  <td className="num text-subtle">{r.row}</td>
                  <td><button className="btn-icon" onClick={() => setEditing(r.row)} aria-label={`${t('imp_fix')} ${r.row}`}><Icon name="edit" size={14} /></button></td>
                  <td><span className={`badge bg-${STATUS_TONE[r.status]}/10 text-${STATUS_TONE[r.status]}`}>{t(`imp_${r.status}`)}</span></td>
                  <td className="min-w-[260px] text-xs">{issueLine(r).length ? <ul className="space-y-0.5">{issueLine(r).map((x, i) => <li key={i} className={`text-${x.tone}`}>{x.text}</li>)}</ul> : <span className="text-success">✓</span>}</td>
                  {TABLE_FIELDS.filter((k) => sheet.columns.some((c) => c.key === k)).map((k) => (
                    <td key={k} className={`whitespace-nowrap ${r.errors.some((e) => e.field === k) ? 'font-bold text-danger' : ''}`}>{r.values[k] || '—'}</td>
                  ))}
                </tr>))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {step === 'summary' && summary && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl bg-success/10 p-4 text-center"><b className="num block text-3xl text-success">{summary.imported}</b>{t('imp_imported')}
              <small className="block text-subtle">{t('imp_split', { created: summary.created, updated: summary.updated })}</small></div>
            <div className="rounded-xl bg-warning/10 p-4 text-center"><b className="num block text-3xl text-warning">{summary.skipped}</b>{t('imp_skipped')}</div>
            <div className="rounded-xl bg-danger/10 p-4 text-center"><b className="num block text-3xl text-danger">{summary.failed}</b>{t('imp_failed')}</div>
          </div>
          {summary.details.filter((d) => d.outcome === 'failed').length > 0 && (
            <ul className="space-y-1 text-sm text-danger">
              {summary.details.filter((d) => d.outcome === 'failed').map((d) => <li key={d.row}>{t('imp_row')} {d.row}: {errorText(t, { message: d.code })}</li>)}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}

function RowEditor({ row, columns, label, onCancel, onApply }: { row: Checked; columns: Column[]; label: (k: string) => string; onCancel: () => void; onApply: (v: Record<string, string>) => void }) {
  const { t } = useI18n();
  const [values, setValues] = useState<Record<string, string>>({ ...row.values });
  const keys = Array.from(new Set([...columns.map((c) => c.key), 'name_ar']));
  const errs = Object.fromEntries([...row.warnings, ...row.errors].map((e) => [e.field, e]));
  return (
    <div className="rounded-xl border-2 border-primary bg-surface-2 p-4">
      <h3 className="mb-2 font-bold">{t('imp_fix')} — {t('imp_row')} {row.row}</h3>
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {keys.map((k) => {
          const col = columns.find((c) => c.key === k)?.col;
          const e = errs[k];
          return (
            <label key={k} className="text-xs font-semibold text-muted">
              {col ? `${col}${row.row} · ` : ''}{label(k)}
              <input className={`input mt-1 ${e ? 'border-danger' : ''}`} value={values[k] ?? ''} onChange={(ev) => setValues({ ...values, [k]: ev.target.value })} />
              {e && <small className="text-danger">{t(`imp_e_${e.code}`, e.params)}</small>}
            </label>
          );
        })}
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button className="btn btn-secondary btn-sm" onClick={onCancel}>{t('cancel')}</button>
        <button className="btn btn-primary btn-sm" onClick={() => onApply(values)}>{t('imp_apply')}</button>
      </div>
    </div>
  );
}
