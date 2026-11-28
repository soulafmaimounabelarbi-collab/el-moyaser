'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useI18n } from '@/components/providers';
import { useShop } from '@/components/shop';
import { Icon, PageHeader, Spinner, Stat, StatusBadge, errorText, useFormat } from '@/components/ui';
import { toast } from '@/components/toast';

interface Summary {
  today_revenue: number; today_sales_count: number; repairs_in_progress: number; repairs_ready: number;
  low_stock: number; expiring: number; expired: number; customers: number;
  week: { day: string; total: number }[];
  recent_sales: { id: number; invoice_number: string; final_amount: number; created_at: string; cancelled_at: string | null }[];
  recent_repairs: { id: number; ticket_number: string; device_type: string; device_model: string | null; status: string; customer_name: string | null }[];
}

export default function Dashboard() {
  const { t, locale } = useI18n();
  const { rpc, settings, can } = useShop();
  const f = useFormat(settings.currency_symbol);
  const [s, setS] = useState<Summary | null>(null);

  useEffect(() => {
    if (!can('dashboard')) return;
    rpc<Summary>('dashboard_summary').then(setS).catch((e) => toast.error(errorText(t, e)));
  }, [rpc, t, can]);

  if (!s) return <Spinner />;
  const max = Math.max(1, ...s.week.map((d) => Number(d.total)));
  const dayName = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(locale === 'ar' ? 'ar-DZ' : locale, { weekday: 'short' });

  return (
    <>
      <PageHeader icon="dashboard" title={t('nav_dashboard')} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon="cash" label={t('dash_today_revenue')} value={f.money(s.today_revenue)} />
        <Stat icon="cart" tone="success" label={t('dash_today_sales')} value={f.number(s.today_sales_count)} />
        <Stat icon="wrench" tone="warning" label={t('dash_repairs_progress')} value={f.number(s.repairs_in_progress)} />
        <Stat icon="check" tone="info" label={t('dash_repairs_ready')} value={f.number(s.repairs_ready)} />
        <Stat icon="box" tone="danger" label={t('dash_low_stock')} value={f.number(s.low_stock)} />
        <Stat icon="alert" tone="warning" label={t('dash_expiring')} value={f.number(s.expiring)} />
        <Stat icon="trash" tone="danger" label={t('dash_expired')} value={f.number(s.expired)} />
        <Stat icon="users" tone="success" label={t('dash_customers')} value={f.number(s.customers)} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <section className="card p-5 lg:col-span-2" aria-labelledby="week-h">
          <h2 id="week-h" className="mb-4 font-bold">{t('dash_week')}</h2>
          {/* Bar per day; each bar also states its value for screen readers */}
          <ol className="flex h-56 items-end gap-2" aria-label={t('dash_week')}>
            {s.week.map((d) => (
              <li key={d.day} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                <span className="num text-[11px] font-bold text-muted">{Number(d.total) > 0 ? f.number(Math.round(Number(d.total))) : ''}</span>
                <span className="w-full rounded-t-lg bg-primary" style={{ height: `${Math.max(2, (Number(d.total) / max) * 100)}%` }}
                      aria-label={`${dayName(d.day)}: ${f.money(d.total)}`} role="img" />
                <span className="text-xs text-subtle">{dayName(d.day)}</span>
              </li>
            ))}
          </ol>
        </section>
        <section className="card p-5" aria-labelledby="rr-h">
          <h2 id="rr-h" className="mb-3 font-bold">{t('dash_recent_repairs')}</h2>
          {s.recent_repairs.length === 0 ? <p className="text-sm text-subtle">{t('no_data')}</p> : (
            <ul className="divide-y divide-border">
              {s.recent_repairs.map((r) => (
                <li key={r.id} className="flex items-center gap-2 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="ltr num font-bold">{r.ticket_number}</div>
                    <div className="truncate text-subtle">{[r.device_type, r.device_model].filter(Boolean).join(' ')} · {r.customer_name}</div>
                  </div>
                  <StatusBadge status={r.status} />
                </li>
              ))}
            </ul>
          )}
          {can('repairs') && <Link href="/app/repairs" className="btn btn-secondary btn-sm mt-3">{t('nav_repairs')} <Icon name="eye" size={14} /></Link>}
        </section>
      </div>

      <section className="card mt-4 p-5" aria-labelledby="rs-h">
        <h2 id="rs-h" className="mb-3 font-bold">{t('dash_recent_sales')}</h2>
        {s.recent_sales.length === 0 ? <p className="text-sm text-subtle">{t('no_data')}</p> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>{t('pos_invoice')}</th><th>{t('date')}</th><th className="text-end">{t('total')}</th></tr></thead>
              <tbody>{s.recent_sales.map((x) => (
                <tr key={x.id} className={x.cancelled_at ? 'opacity-60 line-through' : ''}>
                  <td className="ltr num font-semibold">{x.invoice_number}</td>
                  <td className="num">{f.datetime(x.created_at)}</td>
                  <td className="num text-end font-bold">{f.money(x.final_amount)}</td>
                </tr>))}</tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
