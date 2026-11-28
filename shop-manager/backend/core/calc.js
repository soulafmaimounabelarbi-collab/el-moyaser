// GENERATED from packages/core/src by scripts/copy-to-desktop.js. Edit the original, not this copy.
'use strict';
// Cart totals: the same formula as the desktop point of sale (pos.js updateTotals):
// discount (amount or percent, capped at the subtotal) -> tax on the discounted amount -> total.
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function lineSubtotal(item) {
  const qty = Number(item.quantity) || 0;
  const price = Number(item.unit_price) || 0;
  const pct = Number(item.discount_percent) || 0;
  return r2(qty * price * (1 - pct / 100));
}

/**
 * @param items [{ quantity, unit_price, discount_percent? }]
 * @param discount { type: 'amount' | 'percent', value }
 * @param taxRate percent (Settings > tax)
 */
function cartTotals(items, discount = { type: 'amount', value: 0 }, taxRate = 0) {
  const subtotal = items.reduce((s, i) => s + lineSubtotal(i), 0);
  const value = Math.max(0, Number(discount && discount.value) || 0);
  const discountAmt = discount && discount.type === 'percent' ? subtotal * (Math.min(100, value) / 100) : Math.min(subtotal, value);
  const rate = Number(taxRate) || 0;
  const taxable = Math.max(0, subtotal - discountAmt);
  const taxAmt = rate > 0 ? taxable * (rate / 100) : 0;
  return { subtotal: r2(subtotal), discount: r2(discountAmt), tax: r2(taxAmt), total: r2(Math.max(0, taxable + taxAmt)) };
}

module.exports = { cartTotals, lineSubtotal };
