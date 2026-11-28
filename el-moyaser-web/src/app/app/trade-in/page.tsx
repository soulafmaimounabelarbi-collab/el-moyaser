'use client';
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '@/components/providers';
import { useShop } from '@/components/shop';
import { Empty, Field, Icon, Modal, PageHeader, Spinner, errorText, useFormat } from '@/components/ui';
import { toast } from '@/components/toast';
import { CustomerPicker, type CustomerLite } from '@/components/customer-picker';
import { tradeIn, usedResalePrice } from '@/lib/calc';

interface Exchange {
  id: number; exchange_number: string; old_product_description: string; old_product_condition: string; old_product_estimated_value: number;
  new_product_name: string | null; new_product_price: number; price_difference: number; profit_loss: number; user_name: string; created_at: string;
  customers: { full_name: string } | null;
}
interface Product { id: number; name_ar: string; selling_price: number; purchase_price: number; quantity: number }

export default function TradeIn() {
  const { t } = useI18n();
  const { db, shop, settings } = useShop();
  const f = useFormat(settings.currency_symbol);
  const [rows, setRows] = useState<Exchange[] | null>(null);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await db.from('exchanges').select('*, customers(full_name)').eq('shop_id', shop.id).order('id', { ascending: false }).limit(300);
    if (error) return toast.error(errorText(t, error));
    setRows((data ?? []) as Exchange[]);
  }, [db, shop.id, t]);
  useEffect(() => { load(); }, [load]);

  return (
    <>
      <PageHeader icon="refresh" title={t('ex_title')}>
        <button className="btn btn-primary" onClick={() => setOpen(true)}><Icon name="plus" size={16} />{t('ex_new')}</button>
      </PageHeader>
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty icon="refresh" text={t('no_data')} /> : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead><tr><th>#</th><th>{t('date')}</th><th>{t('pos_customer')}</th><th>{t('ex_old_device')}</th><th className="text-end">{t('ex_old_value')}</th>
              <th>{t('ex_new_product')}</th><th className="text-end">{t('ex_new_price')}</th><th className="text-end">{t('ex_difference')}</th><th className="text-end">{t('ex_profit')}</th></tr></thead>
            <tbody>{rows.map((x) => (
              <tr key={x.id}>
                <td className="ltr num text-sm font-semibold">{x.exchange_number}</td>
                <td className="num text-sm">{f.date(x.created_at)}</td>
                <td>{x.customers?.full_name ?? '—'}</td>
                <td>{x.old_product_description}<div className="text-xs text-subtle">{t(`ex_cond_${x.old_product_condition}`)}</div></td>
                <td className="num text-end">{f.money(x.old_product_estimated_value)}</td>
                <td>{x.new_product_name ?? '—'}</td>
                <td className="num text-end">{f.money(x.new_product_price)}</td>
                <td className={`num text-end font-bold ${x.price_difference >= 0 ? 'text-success' : 'text-danger'}`}>{f.money(x.price_difference)}</td>
                <td className={`num text-end font-bold ${x.profit_loss >= 0 ? 'text-success' : 'text-danger'}`}>{f.money(x.profit_loss)}</td>
              </tr>))}
            </tbody>
          </table>
        </div>
      )}
      {open && <ExchangeForm onClose={() => setOpen(false)} onDone={() => { setOpen(false); load(); }} />}
    </>
  );
}

function ExchangeForm({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { db, shop, rpc, settings } = useShop();
  const f = useFormat(settings.currency_symbol);
  const [customer, setCustomer] = useState<CustomerLite | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [v, setV] = useState({ old_product_description: '', old_product_condition: 'fair', old_product_estimated_value: '', old_product_resale_price: '',
    new_product_id: '', new_product_price: '', profit_loss: '', payment_method: 'cash', add_to_inventory: true, notes: '' });
  useEffect(() => {
    db.from('products').select('id, name_ar, selling_price, purchase_price, quantity').eq('shop_id', shop.id).eq('is_active', true).gt('quantity', 0).order('name_ar').limit(3000)
      .then(({ data }) => setProducts((data ?? []) as Product[]));
  }, [db, shop.id]);
  const prod = products.find((p) => String(p.id) === v.new_product_id);
  const price = v.new_product_price === '' ? Number(prod?.selling_price ?? 0) : Number(v.new_product_price);
  const calc = tradeIn(Number(v.old_product_estimated_value) || 0, price, prod ? Number(prod.purchase_price) : null, v.profit_loss === '' ? null : Number(v.profit_loss));
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.old_product_description.trim()) return toast.error(t('err_old_device_required'));
    try {
      const res = await rpc<{ exchange_number: string }>('exchange_create', { p: { ...v, customer_id: customer?.id ?? null, new_product_id: v.new_product_id || null } });
      toast.success(t('ex_saved', { n: res.exchange_number }));
      onDone();
    } catch (err) { toast.error(errorText(t, err)); }
  };

  return (
    <Modal open onClose={onClose} size="lg" title={t('ex_new')}
      footer={<><button className="btn btn-secondary" onClick={onClose}>{t('cancel')}</button><button className="btn btn-primary" form="ex-form">{t('save')}</button></>}>
      <form id="ex-form" onSubmit={submit} className="space-y-4" noValidate>
        <CustomerPicker value={customer} onChange={setCustomer} placeholder={t('pos_walk_in')} />
        <fieldset className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2">
          <legend className="px-1 font-bold">{t('ex_old_device')}</legend>
          <Field label={`${t('ex_old_device')} *`} className="sm:col-span-2">{(id) => <input id={id} className="input" value={v.old_product_description} onChange={set('old_product_description')} />}</Field>
          <Field label={t('ex_condition')}>{(id) => <select id={id} className="input" value={v.old_product_condition} onChange={set('old_product_condition')}>
            {['excellent', 'good', 'fair', 'poor'].map((c) => <option key={c} value={c}>{t(`ex_cond_${c}`)}</option>)}</select>}</Field>
          <Field label={t('ex_old_value')}>{(id) => <input id={id} className="input num" inputMode="decimal" value={v.old_product_estimated_value} onChange={set('old_product_estimated_value')} />}</Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={v.add_to_inventory} onChange={(e) => setV({ ...v, add_to_inventory: e.target.checked })} />{t('ex_add_inventory')}</label>
          {v.add_to_inventory && <Field label={t('ex_resale')} hint={f.money(usedResalePrice(Number(v.old_product_estimated_value) || 0, Number(v.old_product_resale_price) || null))}>
            {(id) => <input id={id} className="input num" inputMode="decimal" value={v.old_product_resale_price} onChange={set('old_product_resale_price')} />}</Field>}
        </fieldset>
        <fieldset className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2">
          <legend className="px-1 font-bold">{t('ex_new_product')}</legend>
          <Field label={t('ex_new_product')}>{(id) => <select id={id} className="input" value={v.new_product_id} onChange={set('new_product_id')}><option value="">—</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name_ar} ({p.quantity})</option>)}</select>}</Field>
          <Field label={t('ex_new_price')}>{(id) => <input id={id} className="input num" inputMode="decimal" value={v.new_product_price} placeholder={prod ? String(prod.selling_price) : ''} onChange={set('new_product_price')} />}</Field>
          <Field label={t('ex_profit')} hint={prod ? `${t('inv_purchase_price')}: ${f.money(prod.purchase_price)}` : undefined}>
            {(id) => <input id={id} className="input num" inputMode="decimal" value={v.profit_loss} placeholder={String(calc.profit)} onChange={set('profit_loss')} />}</Field>
          <Field label={t('dt_method')}>{(id) => <select id={id} className="input" value={v.payment_method} onChange={set('payment_method')}>
            <option value="cash">{t('dt_method_cash')}</option><option value="card">{t('dt_method_card')}</option></select>}</Field>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className={`rounded-xl p-4 ${calc.difference >= 0 ? 'bg-success/10' : 'bg-danger/10'}`}>
            <div className="text-sm text-muted">{calc.difference >= 0 ? t('ex_customer_pays') : t('ex_shop_pays')}</div>
            <div className="num text-2xl font-extrabold">{f.money(Math.abs(calc.difference))}</div>
          </div>
          <div className="rounded-xl bg-surface-2 p-4">
            <div className="text-sm text-muted">{t('ex_profit')}</div>
            <div className={`num text-2xl font-extrabold ${calc.profit >= 0 ? 'text-success' : 'text-danger'}`}>{f.money(calc.profit)}</div>
          </div>
        </div>
        <Field label={t('notes')}>{(id) => <textarea id={id} className="input" rows={2} value={v.notes} onChange={set('notes')} />}</Field>
      </form>
    </Modal>
  );
}
