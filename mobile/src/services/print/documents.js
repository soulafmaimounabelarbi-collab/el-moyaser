// =============================================================================
// Printable documents as HTML (AirPrint / Android print service / PDF share).
// The official invoice shows the total in words, in French and Arabic, using
// the shared words module (same text as the desktop's official invoice).
// Images (logo, QR, barcode) are inlined: iOS cannot load local files in print HTML.
// =============================================================================
import QRCode from 'qrcode';
import { code128Svg } from './barcode';
import { settingsMap } from '../api';
import { getLanguage, t } from '../../i18n';

const { amountInWords } = require('../../../../packages/core/src/words');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n, cur) => `${(Number(n) || 0).toLocaleString('fr-DZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur || ''}`.trim();
const dateText = (v) => {
  let s = String(v || '');
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) s = `${s.replace(' ', 'T')}Z`;
  const d = v ? new Date(s) : new Date();
  return isNaN(d) ? String(v) : `${d.toLocaleDateString('fr-FR')} ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
};

export const PAPER = {
  A4: { width: 595, height: 842 },
  A5: { width: 420, height: 595 },
  '80mm': { width: 227, height: 842 },
  label: { width: 170, height: 113 }
};

function qrSvg(text) {
  return new Promise((resolve) => {
    QRCode.toString(String(text), { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }, (err, svg) => resolve(err ? '' : svg));
  });
}

function page(body, { dir, paper = 'A4', extraCss = '' }) {
  const p = PAPER[paper] || PAPER.A4;
  return `<!doctype html><html dir="${dir}"><head><meta charset="utf-8">
<style>
  @page { size: ${p.width}pt ${p.height}pt; margin: ${paper === '80mm' || paper === 'label' ? '4pt' : '24pt'}; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, 'Segoe UI', Roboto, 'Noto Sans Arabic', Tahoma, sans-serif; color: #111; font-size: ${paper === 'A5' ? 10 : 12}px; margin: 0; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 5px 6px; border-bottom: 1px solid #ddd; text-align: start; }
  th { background: #f1f4f9; font-weight: 700; }
  .num { text-align: end; white-space: nowrap; }
  .muted { color: #555; }
  .row { display: flex; justify-content: space-between; gap: 12px; }
  .box { border: 1px solid #ccc; border-radius: 6px; padding: 8px 10px; }
  .total { font-size: 1.25em; font-weight: 800; }
  ${extraCss}
</style></head><body>${body}</body></html>`;
}

function shopHeader(s) {
  const logo = s.shop_logo && String(s.shop_logo).startsWith('data:image') ? `<img src="${s.shop_logo}" style="height:56px">` : '';
  return `<div class="row" style="align-items:center;margin-bottom:14px">
    <div><div style="font-size:1.5em;font-weight:800">${esc(s.shop_name)}</div>
      <div class="muted">${esc(s.shop_address || '')}</div>
      <div class="muted">${esc(s.shop_phone || '')}${s.shop_email ? ` · ${esc(s.shop_email)}` : ''}</div>
      ${s.shop_tax_number ? `<div class="muted">NIF / RC: ${esc(s.shop_tax_number)}</div>` : ''}</div>
    ${logo}</div>`;
}

/** Official invoice (A4 or A5) with the total in words. */
export function officialInvoiceHtml(sale, { paper = 'A4', customer } = {}) {
  const s = settingsMap();
  const cur = s.currency_symbol || 'DA';
  const code = s.currency_code || 'DZD';
  const items = sale.items || [];
  const rows = items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.product_name || i.name_ar)}</td>
    <td class="num">${i.quantity}</td><td class="num">${money(i.unit_price, '')}</td><td class="num">${money(i.subtotal, '')}</td></tr>`).join('');
  const body = `
    ${shopHeader(s)}
    <div class="row" style="margin-bottom:12px">
      <div class="box" style="flex:1"><div style="font-size:1.3em;font-weight:800">FACTURE · فاتورة</div>
        <div>N° ${esc(sale.invoice_number)}</div><div class="muted">${dateText(sale.created_at)}</div></div>
      <div class="box" style="flex:1"><div class="muted">Client · الزبون</div>
        <div style="font-weight:700">${esc((customer && customer.full_name) || sale.customer_name || '—')}</div>
        <div class="muted">${esc((customer && customer.phone) || sale.customer_phone || '')}</div></div>
    </div>
    <table><thead><tr><th>#</th><th>Désignation · البيان</th><th class="num">Qté</th><th class="num">P.U</th><th class="num">Montant</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <table style="width:55%;margin-inline-start:auto;margin-top:10px">
      <tr><td>Total · المجموع</td><td class="num">${money(sale.total_amount, cur)}</td></tr>
      ${Number(sale.discount_amount) ? `<tr><td>Remise · الخصم</td><td class="num">- ${money(sale.discount_amount, cur)}</td></tr>` : ''}
      ${Number(sale.tax_amount) ? `<tr><td>TVA · الضريبة</td><td class="num">${money(sale.tax_amount, cur)}</td></tr>` : ''}
      <tr><td class="total">Net à payer · الصافي</td><td class="num total">${money(sale.final_amount, cur)}</td></tr>
    </table>
    <div class="box" style="margin-top:14px">
      <div>Arrêtée la présente facture à la somme de : <strong>${esc(amountInWords(sale.final_amount, 'fr', code))}</strong></div>
      <div dir="rtl" style="margin-top:6px">أوقفت هذه الفاتورة على مبلغ: <strong>${esc(amountInWords(sale.final_amount, 'ar', code))}</strong></div>
    </div>
    <p class="muted" style="text-align:center;margin-top:24px">${esc(s.receipt_footer || '')}</p>`;
  return page(body, { dir: getLanguage() === 'ar' ? 'rtl' : 'ltr', paper });
}

/** Repair ticket with the customer's payment terms and a QR code of the ticket number. */
export async function repairTicketHtml(repair, { paper = 'A5' } = {}) {
  const s = settingsMap();
  const cur = s.currency_symbol || 'DA';
  const qr = await qrSvg(repair.ticket_number);
  const terms = repair.payment_terms ? t(`m.terms_${repair.payment_terms}`) : '';
  const body = `
    ${shopHeader(s)}
    <div class="row"><div><div style="font-size:1.4em;font-weight:800">${esc(t('m.repair_ticket'))}</div>
      <div style="font-size:1.2em">${esc(repair.ticket_number)}</div><div class="muted">${dateText(repair.received_at || repair.created_at)}</div></div>
      <div style="width:90px">${qr}</div></div>
    <table style="margin-top:10px">
      <tr><th>${esc(t('m.customer'))}</th><td>${esc(repair.customer_name)} — ${esc(repair.customer_phone || '')}</td></tr>
      <tr><th>${esc(t('m.device'))}</th><td>${esc([repair.device_type, repair.device_brand, repair.device_model].filter(Boolean).join(' '))}</td></tr>
      ${repair.device_serial ? `<tr><th>IMEI / S/N</th><td>${esc(repair.device_serial)}</td></tr>` : ''}
      ${repair.accessories ? `<tr><th>${esc(t('m.accessories'))}</th><td>${esc(repair.accessories)}</td></tr>` : ''}
      <tr><th>${esc(t('m.problem'))}</th><td>${esc(repair.problem_description)}</td></tr>
      ${Number(repair.estimated_cost) ? `<tr><th>${esc(t('m.estimate'))}</th><td>${money(repair.estimated_cost, cur)}</td></tr>` : ''}
      ${Number(repair.advance_paid) ? `<tr><th>${esc(t('m.advance'))}</th><td>${money(repair.advance_paid, cur)}</td></tr>` : ''}
      ${terms ? `<tr><th>${esc(t('m.payment_terms'))}</th><td>${esc(terms)}${repair.payment_terms_note ? ` — ${esc(repair.payment_terms_note)}` : ''}${repair.payment_due_date ? ` (${esc(repair.payment_due_date)})` : ''}</td></tr>` : ''}
    </table>
    <p class="muted" style="margin-top:16px">${esc(t('m.ticket_footer'))}</p>
    <div class="row" style="margin-top:30px"><div>${esc(t('m.signature_customer'))}</div><div>${esc(t('m.signature_shop'))}</div></div>`;
  return page(body, { dir: getLanguage() === 'ar' ? 'rtl' : 'ltr', paper });
}

/** Small sticker for the phone being repaired: QR + barcode of the ticket number. */
export async function deviceLabelHtml(repair) {
  const qr = await qrSvg(repair.ticket_number);
  const body = `<div style="display:flex;gap:6px;align-items:center">
      <div style="width:70px">${qr}</div>
      <div style="font-size:9px;line-height:1.3"><div style="font-weight:800;font-size:11px">${esc(repair.ticket_number)}</div>
        <div>${esc(repair.customer_name || '')}</div><div>${esc(repair.customer_phone || '')}</div>
        <div>${esc([repair.device_brand, repair.device_model].filter(Boolean).join(' '))}</div></div></div>
    <div style="margin-top:4px">${code128Svg(repair.ticket_number, { height: 26, module: 1 })}</div>`;
  return page(body, { dir: 'ltr', paper: 'label' });
}

/** Report table (sales / profit / repairs) for PDF export. */
export function reportHtml({ title, period, summary, columns, rows }) {
  const s = settingsMap();
  const head = columns.map((c) => `<th class="${c.num ? 'num' : ''}">${esc(c.label)}</th>`).join('');
  const body = rows.map((r) => `<tr>${columns.map((c) => `<td class="${c.num ? 'num' : ''}">${esc(c.format ? c.format(r[c.key], r) : r[c.key])}</td>`).join('')}</tr>`).join('');
  return page(`${shopHeader(s)}
    <h2 style="margin:0">${esc(title)}</h2><div class="muted" style="margin-bottom:10px">${esc(period)}</div>
    <div class="row" style="flex-wrap:wrap;margin-bottom:10px">${summary.map(([k, v]) => `<div class="box"><div class="muted">${esc(k)}</div><div style="font-weight:800">${esc(v)}</div></div>`).join('')}</div>
    <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`,
  { dir: getLanguage() === 'ar' ? 'rtl' : 'ltr', paper: 'A4' });
}

/**
 * Lines of the 80 mm receipt (rendered as an image for thermal printers, see ReceiptView).
 * Same content as the desktop receipt: totals, payment method, amount received, change,
 * remaining debt, cashier. `cashGiven` = cash handed over (for the change line).
 */
export function receiptModel(sale, cashGiven = null) {
  const s = settingsMap();
  const cur = s.currency_symbol || 'DA';
  const subtotal = Number(sale.total_amount) || 0;
  const discount = Number(sale.discount_amount) || 0;
  const tax = Number(sale.tax_amount) || 0;
  const final = Number(sale.final_amount) || 0;
  const paid = Number(sale.paid_amount) || 0;
  const given = cashGiven !== null && cashGiven !== undefined ? Number(cashGiven) : paid;
  const change = Math.max(0, given - final);
  const remaining = Math.max(0, final - paid);
  const method = sale.payment_method === 'card' ? t('card') : (sale.payment_method === 'credit' ? t('pos_credit_debt') : t('pos_cash'));
  const lines = [[t('pos_subtotal'), money(subtotal, cur)]];
  if (discount > 0) lines.push([t('pos_discount'), `-${money(discount, cur)}`]);
  if (tax > 0) lines.push([t('pos_tax'), `+${money(tax, cur)}`]);
  const pay = [[t('pos_payment_method'), method]];
  if (sale.payment_method === 'cash') {
    pay.push([t('pos_amount_received'), money(given, cur)]);
    if (change > 0.005) pay.push([t('pos_change_given'), money(change, cur)]);
    if (remaining > 0) pay.push([t('pos_remaining_as_debt'), money(remaining, cur)]);
  } else if (sale.payment_method === 'credit') {
    pay.push([t('pos_advance_paid'), money(paid, cur)]);
    pay.push([t('pos_remaining_as_debt'), money(remaining, cur)]);
  } else if (sale.payment_method === 'card') {
    pay.push([t('pos_paid_in_full'), money(final, cur)]);
  }
  return {
    shop: s.shop_name || '',
    address: s.shop_address || '',
    phone: s.shop_phone || '',
    number: sale.invoice_number,
    date: dateText(sale.created_at),
    customer: sale.customer_name || '',
    cashier: sale.user_name || '',
    items: (sale.items || []).map((i) => ({
      name: i.product_name || i.name_ar, manual: !i.product_id, qty: i.quantity, price: i.unit_price,
      total: i.subtotal != null ? i.subtotal : (Number(i.unit_price) || 0) * (Number(i.quantity) || 0)
    })),
    lines,
    totalLabel: t('pos_grand_total'),
    pay,
    total: subtotal,
    discount,
    final,
    paid,
    currency: cur,
    labels: { customer: t('pos_customer'), manual: t('pos_manual') },
    words: amountInWords(final, getLanguage() === 'ar' ? 'ar' : 'fr', s.currency_code || 'DZD'),
    footer: s.receipt_footer || t('receipt_thank_you')
  };
}

export function receiptHtml(sale, cashGiven = null) {
  const m = receiptModel(sale, cashGiven);
  const rows = m.items.map((i) => `<tr><td>${esc(i.name)}${i.manual ? ` <span class="muted">(${esc(m.labels.manual)})</span>` : ''}<br><span class="muted">${i.qty} × ${money(i.price, '')}</span></td><td class="num">${money(i.total, '')}</td></tr>`).join('');
  const kv = (list) => list.map(([k, v]) => `<div class="row"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('');
  return page(`<div style="text-align:center"><div style="font-weight:800;font-size:15px">${esc(m.shop)}</div>
      <div class="muted">${esc(m.address)}</div><div class="muted">${esc(m.phone)}</div>
      <div style="margin-top:4px">${esc(m.number)}</div><div class="muted">${esc(m.date)}</div>
      ${m.customer ? `<div>${esc(m.labels.customer)} <b>${esc(m.customer)}</b></div>` : ''}
      ${m.cashier ? `<div class="muted">${esc(m.cashier)}</div>` : ''}</div>
    <table style="margin-top:6px">${rows}</table>
    <div style="border-top:1px dashed #666;margin-top:4px;padding-top:4px">${kv(m.lines)}</div>
    <div class="row total" style="border-top:1px solid #444;border-bottom:1px solid #444;padding:3px 0;margin:3px 0"><span>${esc(m.totalLabel)}</span><span>${money(m.final, m.currency)}</span></div>
    ${kv(m.pay)}
    <div class="muted" style="margin-top:4px">${esc(m.words)}</div>
    <div style="text-align:center;margin-top:8px;border-top:1px dashed #666;padding-top:4px">${esc(m.footer)}</div>`,
  { dir: getLanguage() === 'ar' ? 'rtl' : 'ltr', paper: '80mm', extraCss: 'body{font-size:10px} th,td{padding:2px 0;border:0}' });
}

/** Sales return receipt (80 mm), same content as the desktop's return receipt. */
export function returnReceiptHtml(ret) {
  const s = settingsMap();
  const cur = s.currency_symbol || 'DA';
  const rows = (ret.items || []).map((i) => `<tr><td>${esc(i.product_name || i.name_ar)}<br><span class="muted">${i.quantity} × ${money(i.unit_price, '')}</span></td><td class="num">${money(i.refund_subtotal != null ? i.refund_subtotal : i.quantity * i.unit_price, '')}</td></tr>`).join('');
  const method = ret.refund_method === 'credit_reduction' ? t('pos_deducted_from_the_customers_debt') : t('pos_cash_from_the_register');
  return page(`<div style="text-align:center"><div style="font-weight:800;font-size:15px">${esc(s.shop_name || '')}</div>
      <div class="muted">${esc(s.shop_phone || '')}</div>
      <div style="font-weight:800;margin-top:4px">${esc(t('pos_sales_return_receipt'))}</div>
      <div>${esc(t('pos_return_receipt_no'))} ${esc(ret.return_number)}</div>
      <div class="muted">${esc(t('pos_original_invoice'))} ${esc(ret.invoice_number || '')}</div>
      <div class="muted">${esc(t('pos_return_date'))} ${esc(dateText(ret.created_at))}</div>
      ${ret.customer_name ? `<div>${esc(t('pos_customer'))} <b>${esc(ret.customer_name)}</b></div>` : ''}
      ${ret.user_name ? `<div class="muted">${esc(t('pos_user'))} ${esc(ret.user_name)}</div>` : ''}</div>
    <table style="margin-top:6px">${rows}</table>
    <div class="row total" style="border-top:1px solid #444;padding-top:3px;margin-top:3px"><span>${esc(t('pos_total_refunded'))}</span><span>${money(ret.total_refund_amount, cur)}</span></div>
    <div class="row"><span>${esc(t('pos_refund_method'))}</span><span>${esc(method)}</span></div>
    ${ret.reason ? `<div class="muted" style="margin-top:4px">${esc(t('pos_reason'))} ${esc(ret.reason)}</div>` : ''}
    <div style="text-align:center;margin-top:8px">${esc(t('pos_thank_you_for_your_business_2'))}</div>`,
  { dir: getLanguage() === 'ar' ? 'rtl' : 'ltr', paper: '80mm', extraCss: 'body{font-size:10px} th,td{padding:2px 0;border:0}' });
}

/** Product barcode labels (the desktop's "print barcode"): name, Code 128, price; `qty` copies. */
export function productLabelsHtml(product, qty = 1) {
  const s = settingsMap();
  const code = product.barcode || String(product.id).padStart(12, '0');
  const label = `<div style="display:inline-block;text-align:center;padding:4px;border:1px dashed #ccc;margin:2px;width:46%">
      <div style="font-size:10px;font-weight:bold">${esc(product.name_ar)}</div>
      ${code128Svg(code, { height: 36, module: 1.4 })}
      <div style="font-size:9px">${esc(code)}</div>
      <div style="font-size:11px;font-weight:bold">${money(product.selling_price, s.currency_symbol || 'DA')}</div></div>`;
  return page(Array(Math.max(1, Math.min(100, qty))).fill(label).join(''), { dir: getLanguage() === 'ar' ? 'rtl' : 'ltr', paper: 'A4', extraCss: 'svg{max-width:100%}' });
}

const STICKER_SIZES = {
  '50x30': { w: '50mm', h: '30mm', font: '10px', bar: 30, qr: '32px' },
  '40x25': { w: '40mm', h: '25mm', font: '8.5px', bar: 24, qr: '26px' },
  '58mm': { w: '54mm', h: 'auto', font: '10.5px', bar: 30, qr: '32px' }
};

/** Phone sticker for a repair ticket (desktop "print phone barcode"): size, copies, QR, problem. */
export async function repairStickerHtml(r, { size = '50x30', qty = 1, showQr = true, showProblem = true } = {}) {
  const s = STICKER_SIZES[size] || STICKER_SIZES['50x30'];
  const settings = settingsMap();
  const qr = showQr ? await qrSvg(r.ticket_number) : '';
  const device = [r.device_type, r.device_brand, r.device_model].filter(Boolean).join(' ');
  const one = `<div class="st">
      <div class="row"><b>${esc(settings.shop_name || '')}</b><span>${esc(dateText(r.received_at).split(' ')[0])}</span></div>
      <div style="font-weight:bold;text-align:center;margin:2px 0">${esc(device)}</div>
      <div class="row"><span>${esc(t('rp_t_customer'))}: ${esc(r.customer_name || t('rp_customer_fallback'))}</span><span dir="ltr">${esc(r.customer_phone || '')}</span></div>
      ${showProblem && r.problem_description ? `<div class="pb">${esc(t('rp_problem'))}: ${esc(r.problem_description)}</div>` : ''}
      <div style="display:flex;align-items:center;justify-content:center;gap:6px;margin-top:3px">
        <div style="text-align:center">${code128Svg(r.ticket_number, { height: s.bar, module: 1.2 })}<div style="font-size:8px">${esc(r.ticket_number)}</div></div>
        ${qr ? `<div style="width:${s.qr};height:${s.qr}">${qr}</div>` : ''}
      </div></div>`;
  return page(Array(Math.min(10, Math.max(1, qty))).fill(one).join(''), {
    dir: getLanguage() === 'ar' ? 'rtl' : 'ltr', paper: 'A4',
    extraCss: `body{font-size:${s.font};font-family:Tahoma,Arial,sans-serif}
      .st{width:${s.w};height:${s.h};border:1px solid #000;border-radius:4px;padding:4px;margin:0 auto 8px;overflow:hidden;page-break-inside:avoid}
      .pb{white-space:nowrap;overflow:hidden;text-overflow:ellipsis} .st svg{max-width:100%;height:auto}`
  });
}

/** Debt receipt (customer or supplier) with its payment history — the desktop's "print receipt" on a debt. */
export function debtReceiptHtml(d, type, payments = []) {
  const s = settingsMap();
  const cur = s.currency_symbol || 'DA';
  const remaining = Math.max(0, (Number(d.amount) || 0) - (Number(d.paid_amount) || 0));
  const status = remaining <= 0 ? t('fully_paid') : (Number(d.paid_amount) > 0 ? t('partially_paid') : t('unpaid'));
  const person = type === 'supplier' ? d.supplier_name : d.customer_name;
  const phone = type === 'supplier' ? d.supplier_phone : d.customer_phone;
  const kv = (k, v) => `<div class="row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
  const pays = payments.map((p, i) => `<tr><td>${i + 1}</td><td>${esc(dateText(p.created_at))}</td><td class="num">${money(p.amount, cur)}</td><td>${esc(p.user_name || '')}</td></tr>`).join('');
  return page(`<div style="text-align:center"><div style="font-weight:800;font-size:15px">${esc(s.shop_name || t('default_shop_name'))}</div>
      <div class="muted">${esc(s.shop_phone || '')}</div>
      <div style="font-weight:800;margin:4px 0">${esc(t('debt_receipt'))} — ${esc(t(type === 'supplier' ? 'receipt_supplier_debt' : 'receipt_customer_debt'))}</div>
      <div class="muted">${esc(dateText(new Date().toISOString()))}</div></div>
    <div style="margin-top:6px">
      ${kv(t(type === 'supplier' ? 'supplier' : 'customer'), person || '—')}
      ${phone ? kv(t('phone'), phone) : ''}
      ${d.invoice_number ? kv(t('invoice_number'), d.invoice_number) : ''}
      ${kv(t('original_amount'), money(d.amount, cur))}
      ${kv(t('paid_amount'), money(d.paid_amount, cur))}
      <div class="row total"><span>${esc(t('remaining_amount'))}</span><span>${money(remaining, cur)}</span></div>
      ${kv(t('status'), status)}
      ${kv(t('due_date'), d.due_date ? String(d.due_date).slice(0, 10) : t('not_specified'))}
    </div>
    ${pays ? `<div style="font-weight:700;margin-top:6px">${esc(t('payments_history'))}</div><table>${pays}</table>` : ''}`,
  { dir: getLanguage() === 'ar' ? 'rtl' : 'ltr', paper: '80mm', extraCss: 'body{font-size:10px} th,td{padding:2px 0}' });
}

/** Exchange (trade-in) receipt — same sections as the desktop: customer, device received, device handed over, difference, signatures. */
export function exchangeReceiptHtml(exc) {
  const s = settingsMap();
  const cur = s.currency_symbol || 'DA';
  const cond = { excellent: t('cond_excellent'), good: t('condition_good'), fair: t('condition_fair'), poor: t('condition_poor') }[exc.old_product_condition] || exc.old_product_condition || '';
  const diff = Number(exc.price_difference != null ? exc.price_difference : (Number(exc.new_product_price) || 0) - (Number(exc.old_product_estimated_value) || 0));
  const settle = diff > 0
    ? `${t('exch_amount_paid_by_the_customer', [money(diff, cur)])} — ${exc.payment_method === 'debt' ? t('exch_recorded_as_debt') : t('exch_paid_in_cash')}`
    : diff < 0 ? `${money(-diff, cur)} — ${t('exch_cash_refunded_to_the_customer')}` : t('exch_values_are_equal');
  const box = (title, rows) => `<div class="box" style="margin-top:8px"><div style="font-weight:800;margin-bottom:4px">${esc(title)}</div>${rows.map(([k, v]) => `<div class="row"><span class="muted">${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>`;
  return page(`${shopHeader(s)}
    <h2 style="margin:0;text-align:center">${esc(t('exch_exchange_receipt_2'))}</h2>
    <div class="row muted"><span>${esc(t('exch_operation_no'))} ${esc(exc.exchange_number)}</span><span>${esc(t('date_label'))} ${esc(dateText(exc.created_at))}</span></div>
    ${box(t('rp_customer_info'), [[t('exch_customer_name'), exc.customer_name || t('exch_walk_in_customer')], [t('exch_phone_number'), exc.customer_phone || '—']])}
    ${box(t('exch_device_received_old'), [[t('exch_device_model'), exc.old_product_description || ''], [t('status'), cond], [t('exch_amount', [cur]), money(exc.old_product_estimated_value, cur)]])}
    ${box(t('exch_device_handed_over_new'), [[t('exch_description_2'), exc.new_product_name || '—'], [t('exch_amount', [cur]), money(exc.new_product_price, cur)]])}
    <div class="box total" style="margin-top:8px">${esc(t('exch_price_difference_to_settle'))}: ${esc(settle)}</div>
    ${exc.notes ? `<div style="margin-top:6px">${esc(t('notes'))}: ${esc(exc.notes)}</div>` : ''}
    <div class="muted" style="margin-top:8px">${esc(t('exch_the_old_device_was_inspected_and'))}</div>
    <div class="row" style="margin-top:30px"><div>${esc(t('exch_customer_signature'))}</div><div>${esc(t('exch_shop_stamp_and_signature'))}</div></div>
    ${exc.user_name ? `<div class="muted">${esc(t('exch_seller_staff'))} ${esc(exc.user_name)}</div>` : ''}`,
  { dir: getLanguage() === 'ar' ? 'rtl' : 'ltr', paper: 'A5' });
}
