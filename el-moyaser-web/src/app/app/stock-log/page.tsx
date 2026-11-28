'use client';
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '@/components/providers';
import { useShop } from '@/components/shop';
import { Empty, Field, Icon, PageHeader, Spinner, errorText, useFormat } from '@/components/ui';
import { toast } from '@/components/toast';
import { downloadXlsx } from '@/lib/excel';

interface Movement {
  id: number; movement_type: 'in' | 'out' | 'adjustment'; quantity: number; reason: string; reference_type: string | null;
  unit_price: number | null; user_name: string; created_at: string; products: { name_ar: string; barcode: string | null } | null;
}

export default function StockLog() {
  const { t, locale } = useI18n();
  const { db, shop, settings } = useShop();
  const f = useFormat(settings.currency_symbol);
  const [rows, setRows] = useState<Movement[] | null>(null);
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    let req = db.from('stock_movements').select('id, movement_type, quantity, reason, reference_type, unit_price, user_name, created_at, products!inner(name_ar, barcode)')
      .eq('shop_id', shop.id).order('id', { ascending: false }).limit(500);
    if (type) req = req.eq('movement_type', type);
    if (from) req = req.gte('created_at', `${from}T00:00:00`);
    if (to) req = req.lte('created_at', `${to}T23:59:59`);
    const term = q.replace(/[,()*%]/g, ' ').trim();
    if (term) req = req.ilike('products.name_ar', `%${term}%`);
    const { data, error } = await req;
    if (error) return toast.error(errorText(t, error));
    setRows((data ?? []) as unknown as Movement[]);
  }, [db, shop.id, type, from, to, q, t]);
  useEffect(() => { const h = setTimeout(load, 250); return () => clearTimeout(h); }, [load]);

  const exportXlsx = () => downloadXlsx('stock-log', [{
    name: t('log_title'),
    rows: (rows ?? []).map((m) => ({ [t('date')]: f.datetime(m.created_at), [t('log_product')]: m.products?.name_ar, [t('inv_barcode')]: m.products?.barcode,
      [t('log_type')]: t(`log_${m.movement_type}`), [t('quantity')]: m.movement_type === 'out' ? -m.quantity : m.quantity, [t('reason')]: m.reason, [t('user')]: m.user_name }))
  }], locale === 'ar');

  const tone = { in: 'success', out: 'danger', adjustment: 'warning' } as const;
  return (
    <>
      <PageHeader icon="file" title={t('log_title')}>
        <button className="btn btn-secondary" onClick={exportXlsx} disabled={!rows?.length}><Icon name="download" size={16} />{t('export_excel')}</button>
      </PageHeader>
      <p className="mb-3 flex gap-2 rounded-xl bg-surface-2 p-3 text-sm"><Icon name="info" className="mt-0.5 shrink-0" />{t('log_append_note')}</p>
      <div className="mb-3 grid gap-2 sm:grid-cols-4">
        <Field label={t('log_product')}>{(id) => <input id={id} className="input" value={q} onChange={(e) => setQ(e.target.value)} />}</Field>
        <Field label={t('log_type')}>{(id) => <select id={id} className="input" value={type} onChange={(e) => setType(e.target.value)}><option value="">{t('all')}</option>
          {(['in', 'out', 'adjustment'] as const).map((k) => <option key={k} value={k}>{t(`log_${k}`)}</option>)}</select>}</Field>
        <Field label={t('from')}>{(id) => <input id={id} type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
        <Field label={t('to')}>{(id) => <input id={id} type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty icon="file" text={t('no_data')} /> : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead><tr><th>{t('date')}</th><th>{t('log_product')}</th><th>{t('log_type')}</th><th className="text-end">{t('quantity')}</th><th className="text-end">{t('price')}</th><th>{t('reason')}</th><th>{t('user')}</th></tr></thead>
            <tbody>{rows.map((m) => (
              <tr key={m.id}>
                <td className="num whitespace-nowrap text-sm">{f.datetime(m.created_at)}</td>
                <td className="font-semibold">{m.products?.name_ar}</td>
                <td><span className={`badge bg-${tone[m.movement_type]}/10 text-${tone[m.movement_type]}`}>{t(`log_${m.movement_type}`)}</span></td>
                <td className="num text-end font-bold">{m.movement_type === 'out' ? `−${m.quantity}` : m.movement_type === 'adjustment' && m.quantity > 0 ? `+${m.quantity}` : m.movement_type === 'in' ? `+${m.quantity}` : m.quantity}</td>
                <td className="num text-end text-sm">{m.unit_price !== null ? f.money(m.unit_price) : '—'}</td>
                <td className="text-sm">{m.reason}</td>
                <td className="text-sm">{m.user_name}</td>
              </tr>))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
