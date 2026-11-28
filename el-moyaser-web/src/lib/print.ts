'use client';
// Browser printing: each document is built as its own HTML page with print styles for the
// paper size chosen in Settings (80mm, 58mm, A5, A4) and printed from a hidden iframe.
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { numberToArabicWords, numberToFrenchWords } from './words';
import type { Locale } from './i18n';

export type Paper = '80mm' | '58mm' | 'A5' | 'A4';

export const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function barcodeSvg(value: string, opts: { height?: number; width?: number; fontSize?: number } = {}): string {
  if (!value) return '';
  try {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svg, value, { format: 'CODE128', height: opts.height ?? 40, width: opts.width ?? 1.6, fontSize: opts.fontSize ?? 12, margin: 0, displayValue: true });
    return svg.outerHTML;
  } catch {
    return `<strong>${esc(value)}</strong>`;
  }
}

export const qrDataUrl = (value: string, size = 120) => QRCode.toDataURL(value, { margin: 1, width: size });

function pageCss(paper: Paper): string {
  const thermal = paper === '80mm' || paper === '58mm';
  const width = paper === '80mm' ? '72mm' : paper === '58mm' ? '48mm' : 'auto';
  return `
    @page { size: ${thermal ? `${paper} auto` : paper}; margin: ${thermal ? '2mm' : '12mm'}; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: Tahoma, 'Segoe UI', Arial, sans-serif; font-size: ${paper === '58mm' ? '10px' : thermal ? '11.5px' : '12.5px'}; }
    .doc { width: ${width}; margin: 0 auto; }
    .center { text-align: center; }
    .muted { color: #444; }
    .row { display: flex; justify-content: space-between; gap: 8px; padding: 2px 0; }
    .hr { border-top: 1px dashed #000; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 3px 2px; text-align: start; vertical-align: top; }
    th { border-bottom: 1px solid #000; font-size: 0.92em; }
    .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .end { text-align: end; }
    .big { font-size: 1.35em; font-weight: 800; }
    .barcode svg { max-width: 100%; height: auto; }
    .logo { max-height: ${thermal ? '42px' : '70px'}; max-width: 60%; }
  `;
}

export function printHtml(title: string, body: string, opts: { paper: Paper; locale: Locale; extraCss?: string }) {
  const dir = opts.locale === 'ar' ? 'rtl' : 'ltr';
  const html = `<!doctype html><html lang="${opts.locale}" dir="${dir}"><head><meta charset="utf-8"><title>${esc(title)}</title>
    <style>${pageCss(opts.paper)}${opts.extraCss ?? ''}</style></head><body><div class="doc">${body}</div></body></html>`;
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;inset-inline-end:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow!.document;
  doc.open();
  doc.write(html);
  doc.close();
  const cleanup = () => setTimeout(() => iframe.remove(), 500);
  iframe.contentWindow!.onafterprint = cleanup;
  // Let images (logo, QR) load before printing
  setTimeout(() => {
    iframe.contentWindow!.focus();
    iframe.contentWindow!.print();
    setTimeout(() => iframe.remove(), 60000);
  }, 350);
  return html;
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------
export interface ShopHeader { name: string; address?: string; phone?: string; taxNumber?: string; logoUrl?: string | null; footer?: string }
type T = (k: string, v?: Record<string, string | number>) => string;
type Fmt = { money: (n: number | string | null | undefined) => string; datetime: (d: string | null | undefined) => string; date: (d: string | null | undefined) => string };

export interface SaleDoc {
  invoice_number: string; created_at: string; user_name: string; customer_name?: string | null; customer_phone?: string | null;
  total_amount: number; discount_amount: number; tax_amount: number; tax_rate: number; final_amount: number; paid_amount: number;
  payment_method: string; cancelled_at?: string | null;
  items: { product_name: string; quantity: number; unit_price: number; discount_percent: number; subtotal: number }[];
}

function header(shop: ShopHeader) {
  return `<div class="center">
    ${shop.logoUrl ? `<img class="logo" src="${esc(shop.logoUrl)}" alt="">` : ''}
    <div class="big">${esc(shop.name)}</div>
    ${shop.address ? `<div class="muted">${esc(shop.address)}</div>` : ''}
    ${shop.phone ? `<div class="muted num">${esc(shop.phone)}</div>` : ''}
  </div>`;
}

export function receiptHtml(sale: SaleDoc, shop: ShopHeader, t: T, f: Fmt): string {
  return `${header(shop)}
    <div class="hr"></div>
    <div class="row"><span>${t('pos_invoice')}</span><strong class="num">${esc(sale.invoice_number)}</strong></div>
    <div class="row"><span>${t('date')}</span><span class="num">${esc(f.datetime(sale.created_at))}</span></div>
    <div class="row"><span>${t('pos_cashier')}</span><span>${esc(sale.user_name)}</span></div>
    ${sale.customer_name ? `<div class="row"><span>${t('pos_customer')}</span><span>${esc(sale.customer_name)}</span></div>` : ''}
    ${sale.cancelled_at ? `<div class="center big">${t('pos_cancelled')}</div>` : ''}
    <div class="hr"></div>
    <table><thead><tr><th>${t('pos_items')}</th><th class="end">${t('quantity')}</th><th class="end">${t('pos_line_total')}</th></tr></thead><tbody>
      ${sale.items.map((i) => `<tr><td>${esc(i.product_name)}<div class="muted num">${esc(f.money(i.unit_price))}${i.discount_percent > 0 ? ` −${i.discount_percent}%` : ''}</div></td>
        <td class="end num">${i.quantity}</td><td class="end num">${esc(f.money(i.subtotal))}</td></tr>`).join('')}
    </tbody></table>
    <div class="hr"></div>
    <div class="row"><span>${t('pos_subtotal')}</span><span class="num">${esc(f.money(sale.total_amount))}</span></div>
    ${sale.discount_amount > 0 ? `<div class="row"><span>${t('pos_discount')}</span><span class="num">−${esc(f.money(sale.discount_amount))}</span></div>` : ''}
    ${sale.tax_amount > 0 ? `<div class="row"><span>${t('pos_tax')} (${sale.tax_rate}%)</span><span class="num">${esc(f.money(sale.tax_amount))}</span></div>` : ''}
    <div class="row big"><span>${t('pos_grand_total')}</span><span class="num">${esc(f.money(sale.final_amount))}</span></div>
    <div class="row"><span>${t('pos_paid_amount')}</span><span class="num">${esc(f.money(sale.paid_amount))}</span></div>
    ${sale.final_amount - sale.paid_amount > 0.004 ? `<div class="row"><span>${t('pos_remaining_debt')}</span><span class="num">${esc(f.money(sale.final_amount - sale.paid_amount))}</span></div>` : ''}
    <div class="hr"></div>
    <div class="center barcode">${barcodeSvg(sale.invoice_number, { height: 32 })}</div>
    <div class="center">${esc(shop.footer || t('pos_thank_you'))}</div>`;
}

/** Official invoice (A4/A5): bilingual titles and the amount in words in Arabic and French, as on the desktop. */
export function officialInvoiceHtml(sale: SaleDoc, shop: ShopHeader, t: T, f: Fmt): string {
  return `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #17234B;padding-bottom:10px">
      <div>${shop.logoUrl ? `<img class="logo" src="${esc(shop.logoUrl)}" alt="">` : ''}
        <div class="big">${esc(shop.name)}</div>
        ${shop.address ? `<div>${esc(shop.address)}</div>` : ''}${shop.phone ? `<div class="num">${esc(shop.phone)}</div>` : ''}
        ${shop.taxNumber ? `<div>NIF: <span class="num">${esc(shop.taxNumber)}</span></div>` : ''}</div>
      <div class="end">
        <div class="big">فاتورة / Facture</div>
        <div>N° <strong class="num">${esc(sale.invoice_number)}</strong></div>
        <div class="num">${esc(f.date(sale.created_at))}</div>
        ${sale.customer_name ? `<div style="margin-top:6px"><strong>${t('pos_customer')}:</strong> ${esc(sale.customer_name)}${sale.customer_phone ? ` — <span class="num">${esc(sale.customer_phone)}</span>` : ''}</div>` : ''}
      </div>
    </div>
    <table style="margin-top:14px">
      <thead><tr><th>#</th><th>${t('pos_items')}</th><th class="end">${t('quantity')}</th><th class="end">${t('pos_unit_price')}</th><th class="end">${t('pos_discount')}</th><th class="end">${t('pos_line_total')}</th></tr></thead>
      <tbody>${sale.items.map((i, n) => `<tr style="border-bottom:1px solid #ddd"><td class="num">${n + 1}</td><td>${esc(i.product_name)}</td>
        <td class="end num">${i.quantity}</td><td class="end num">${esc(f.money(i.unit_price))}</td>
        <td class="end num">${i.discount_percent > 0 ? `${i.discount_percent}%` : '—'}</td><td class="end num">${esc(f.money(i.subtotal))}</td></tr>`).join('')}</tbody>
    </table>
    <div style="display:flex;gap:16px;margin-top:14px;align-items:flex-start">
      <div style="flex:1.4;border:1px solid #94a3b8;border-radius:6px;padding:10px">
        <div style="font-weight:700;border-bottom:1px dashed #cbd5e1;margin-bottom:4px">المبلغ بالحروف / Arrêté à la somme de</div>
        <div lang="ar" dir="rtl" style="font-weight:800">${esc(numberToArabicWords(sale.final_amount))}</div>
        <div lang="fr" dir="ltr" style="font-style:italic">${esc(numberToFrenchWords(sale.final_amount))}</div>
      </div>
      <div style="flex:1">
        <div class="row"><span>${t('pos_subtotal')}</span><span class="num">${esc(f.money(sale.total_amount))}</span></div>
        <div class="row"><span>${t('pos_discount')}</span><span class="num">${esc(f.money(sale.discount_amount))}</span></div>
        <div class="row"><span>${t('pos_tax')} (${sale.tax_rate}%)</span><span class="num">${esc(f.money(sale.tax_amount))}</span></div>
        <div class="row big" style="border-top:2px solid #000;padding-top:4px"><span>${t('pos_grand_total')}</span><span class="num">${esc(f.money(sale.final_amount))}</span></div>
      </div>
    </div>
    <div style="border-top:1px solid #cbd5e1;margin-top:14px;padding-top:6px;font-size:0.9em">
      <strong>شروط الدفع / Conditions :</strong> ${esc(t('pos_conditions'))}
    </div>
    <div style="display:flex;justify-content:space-between;margin-top:26px">
      <div class="center" style="width:220px"><div style="margin-bottom:40px;font-weight:700">${t('pos_signature')}</div><div style="border-top:1px solid #000"></div></div>
      <div class="center barcode" style="width:200px">${barcodeSvg(sale.invoice_number, { height: 36 })}</div>
    </div>`;
}

export interface RepairDoc {
  ticket_number: string; received_at: string; customer_name?: string | null; customer_phone?: string | null;
  device: string; accessories?: string | null; problem_description: string; estimated_cost?: number | null;
  advance_paid: number; expected_delivery?: string | null; terms?: string; payment_due_date?: string | null;
}

export async function repairTicketHtml(r: RepairDoc, shop: ShopHeader, t: T, f: Fmt): Promise<string> {
  const qr = await qrDataUrl(r.ticket_number, 110).catch(() => '');
  const rows: [string, string][] = [
    [t('pos_customer'), esc(r.customer_name || '—')],
    [t('phone'), `<span class="num">${esc(r.customer_phone || '—')}</span>`],
    [t('rp_device_info'), esc(r.device)],
    ...(r.accessories ? [[t('rp_accessories'), esc(r.accessories)] as [string, string]] : []),
    [t('rp_problem'), esc(r.problem_description)],
    [t('rp_estimated'), r.estimated_cost && r.estimated_cost > 0 ? `<span class="num">${esc(f.money(r.estimated_cost))}</span>` : '—'],
    [t('rp_advance'), `<span class="num">${esc(f.money(r.advance_paid))}</span>`],
    ...(r.terms ? [[t('pt_title'), esc(r.terms)] as [string, string]] : []),
    ...(r.payment_due_date ? [[t('pt_due'), esc(f.date(r.payment_due_date))] as [string, string]] : []),
    [t('rp_received_at'), `<span class="num">${esc(f.datetime(r.received_at))}</span>`],
    ...(r.expected_delivery ? [[t('rp_expected'), esc(f.date(r.expected_delivery))] as [string, string]] : [])
  ];
  return `${header(shop)}
    <div class="center" style="margin:6px 0;font-weight:700">${t('rp_ticket_heading')}</div>
    <div class="center barcode">${barcodeSvg(r.ticket_number, { height: 40 })}</div>
    <div class="hr"></div>
    ${rows.map(([l, v]) => `<div class="row"><strong>${l}</strong><span class="end">${v}</span></div>`).join('')}
    <div class="hr"></div>
    ${qr ? `<div class="center"><img src="${qr}" alt="" style="width:90px;height:90px"></div>` : ''}
    <div class="center">${t('rp_ticket_footer')}<br>${esc(shop.name)}</div>`;
}

export const LABEL_SIZES = {
  '50x30': { w: '50mm', h: '30mm', font: '9px', bar: 26 },
  '40x25': { w: '40mm', h: '25mm', font: '8px', bar: 20 },
  '58mm': { w: '54mm', h: 'auto', font: '10px', bar: 30 }
} as const;
export type LabelSize = keyof typeof LABEL_SIZES;

/** Phone/device sticker (repairs) or product label (inventory) */
export function labelHtml(lines: { title: string; sub?: string; small?: string; code: string }, size: LabelSize, copies: number): { body: string; css: string } {
  const s = LABEL_SIZES[size];
  const one = `<div class="label"><div class="t">${esc(lines.title)}</div>${lines.sub ? `<div class="s">${esc(lines.sub)}</div>` : ''}
    ${lines.small ? `<div class="x">${esc(lines.small)}</div>` : ''}<div class="barcode">${barcodeSvg(lines.code, { height: s.bar, width: 1.3, fontSize: 9 })}</div></div>`;
  return {
    body: Array.from({ length: Math.max(1, Math.min(copies, 50)) }, () => one).join(''),
    css: `@page { size: ${s.w} ${s.h === 'auto' ? 'auto' : s.h}; margin: 0; }
      body { font-size: ${s.font}; } .doc { width: ${s.w}; }
      .label { width: ${s.w}; height: ${s.h}; padding: 1.5mm; overflow: hidden; page-break-after: always; text-align: center; }
      .t { font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .s, .x { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }`
  };
}
