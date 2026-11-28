// =============================================================================
// Money calculations — the same rules as the desktop app and as the SQL functions
// in supabase/migrations/*_business.sql. The database result is authoritative;
// these functions drive the on-screen previews and are covered by unit tests.
// =============================================================================

export const round2 = (n: number): number => Math.round((Number(n) || 0) * 100 + Number.EPSILON * 100) / 100;

// ---------------------------------------------------------------------------
// Sales (desktop POSModule.updateTotals + posController.createSale)
// ---------------------------------------------------------------------------
export interface CartLine {
  quantity: number;
  unitPrice: number;
  discountPercent?: number;
}

export type DiscountType = 'percent' | 'fixed';
export type PaymentMethod = 'cash' | 'credit' | 'pending';

export interface SaleTotals {
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
}

export function lineSubtotal(l: CartLine): number {
  const d = Math.min(Math.max(l.discountPercent ?? 0, 0), 100);
  return round2(l.quantity * l.unitPrice * (1 - d / 100));
}

export function saleTotals(lines: CartLine[], discountType: DiscountType, discountValue: number, taxRate: number): SaleTotals {
  const subtotal = round2(lines.reduce((s, l) => s + lineSubtotal(l), 0));
  const v = Math.max(0, Number(discountValue) || 0);
  const discount = discountType === 'percent' ? round2((subtotal * Math.min(v, 100)) / 100) : Math.min(v, subtotal);
  const tax = taxRate > 0 ? round2(((subtotal - discount) * taxRate) / 100) : 0;
  const total = Math.max(round2(subtotal - discount + tax), 0);
  return { subtotal, discount: round2(discount), tax, total };
}

export interface SalePayment {
  paid: number;        // what goes into the cash register
  change: number;      // given back to the customer (cash only)
  remaining: number;   // becomes a customer debt
  status: 'paid' | 'partial' | 'pending';
}

/** Cash defaults to paying in full; anything given above the total is change, not income. */
export function salePayment(total: number, method: PaymentMethod, tendered?: number | null): SalePayment {
  const given = tendered === undefined || tendered === null || Number.isNaN(tendered)
    ? (method === 'cash' ? total : 0)
    : Math.max(0, tendered);
  const paid = round2(Math.min(given, total));
  const change = method === 'cash' ? round2(Math.max(given - total, 0)) : 0;
  const remaining = round2(total - paid);
  const status = method === 'pending' ? 'pending' : paid >= total ? 'paid' : paid > 0 ? 'partial' : 'pending';
  return { paid, change, remaining, status };
}

/** Refund for returning `quantity` of a sold line (line discount applies, desktop createSaleReturn). */
export function returnLineRefund(quantity: number, unitPrice: number, discountPercent = 0): number {
  return round2(quantity * unitPrice * (1 - discountPercent / 100));
}

/** Split a refund between reducing the sale's open debt and cash back. */
export function splitRefund(refund: number, method: 'cash' | 'credit_reduction', openDebt: number) {
  const fromDebt = method === 'credit_reduction' ? round2(Math.min(Math.max(openDebt, 0), refund)) : 0;
  return { fromDebt, cash: round2(refund - fromDebt) };
}

// ---------------------------------------------------------------------------
// Repairs (desktop repairController)
// ---------------------------------------------------------------------------
export type PaymentTerms = 'on_delivery' | 'advance_balance' | 'full_upfront' | 'installments' | 'credit' | 'custom';
export const PAYMENT_TERMS: PaymentTerms[] = ['on_delivery', 'advance_balance', 'full_upfront', 'installments', 'credit', 'custom'];

export interface RepairMoney {
  laborCost: number;
  partsCost: number;
  estimatedCost?: number | null;
  advancePaid: number;
}

export const repairTotal = (r: Pick<RepairMoney, 'laborCost' | 'partsCost'>) => round2(r.laborCost + r.partsCost);

/** Remaining at hand-over: total - advance (the estimate is used for display only). */
export const repairRemaining = (r: RepairMoney) => Math.max(round2(repairTotal(r) - r.advancePaid), 0);

/** Shown to customers: the total when known, otherwise the estimate. */
export function repairDue(r: RepairMoney) {
  const total = repairTotal(r);
  const base = total > 0 ? total : Math.max(r.estimatedCost ?? 0, 0);
  return Math.max(round2(base - r.advancePaid), 0);
}

/** Hand-over: cash collected (defaults to the remaining) and the unpaid part that becomes a debt. */
export function repairDelivery(r: RepairMoney, collected?: number | null) {
  const remaining = repairRemaining(r);
  const cash = collected === undefined || collected === null ? remaining : round2(Math.max(collected, 0));
  return { remaining, cash, unpaidDebt: Math.max(round2(remaining - cash), 0) };
}

/** Cancelling refunds the advance that really went through the register. */
export const repairCancelRefund = (advancePaid: number, recordedAdvance: number) =>
  round2(Math.max(Math.min(advancePaid, recordedAdvance), 0));

export interface TermsInput { terms: PaymentTerms | null; note?: string | null; dueDate?: string | null }

/** Validation shared by the form and the server: custom needs the note, credit needs a date. */
export function validateTerms(t: TermsInput): 'terms_note_required' | 'due_date_required' | null {
  if (t.terms === 'custom' && !(t.note ?? '').trim()) return 'terms_note_required';
  if (t.terms === 'credit' && !(t.dueDate ?? '').trim()) return 'due_date_required';
  return null;
}

// ---------------------------------------------------------------------------
// Debts — payments are append-only rows (negative = correction)
// ---------------------------------------------------------------------------
export function debtBalance(amount: number, payments: number[], voided = false) {
  const paid = round2(payments.reduce((s, p) => s + p, 0));
  const remaining = Math.max(round2(amount - paid), 0);
  const status = voided ? 'voided' : remaining <= 0 ? 'paid' : paid > 0 ? 'partial' : 'pending';
  return { paid, remaining, status } as const;
}

export function validatePayment(remaining: number, amount: number): 'amount_required' | 'debt_already_paid' | 'amount_exceeds_remaining' | null {
  if (!(amount > 0)) return 'amount_required';
  if (remaining <= 0) return 'debt_already_paid';
  if (amount > remaining) return 'amount_exceeds_remaining';
  return null;
}

// ---------------------------------------------------------------------------
// Cash register — balance = running sum of signed movements
// ---------------------------------------------------------------------------
export function cashBalance(movements: number[]) {
  return round2(movements.reduce((s, m) => s + m, 0));
}

/** Opening records the difference between counted cash and the current balance. */
export const openShiftMovement = (currentBalance: number, counted: number) => round2(counted - currentBalance);

/** Closing compares counted cash with the expected balance. */
export function closeShift(expected: number, counted: number) {
  return { expected: round2(expected), counted: round2(counted), difference: round2(counted - expected) };
}

// ---------------------------------------------------------------------------
// Trade-in (desktop exchangeController)
// ---------------------------------------------------------------------------
export function tradeIn(oldValue: number, newPrice: number, newCost?: number | null, manualProfit?: number | null) {
  const difference = round2(newPrice - oldValue); // > 0 customer pays, < 0 shop pays the customer
  const profit = manualProfit !== undefined && manualProfit !== null && !Number.isNaN(manualProfit)
    ? round2(manualProfit)
    : newCost !== undefined && newCost !== null ? round2(newPrice - newCost) : 0;
  return { difference, customerPays: Math.max(difference, 0), shopPays: Math.max(-difference, 0), profit };
}

/** Default resale price of a used device taken in (desktop: value x 1.25 unless given). */
export const usedResalePrice = (oldValue: number, resale?: number | null) =>
  resale && resale > 0 ? round2(resale) : round2(oldValue * 1.25);

// ---------------------------------------------------------------------------
// Zakat (desktop zakatController.calculate)
// ---------------------------------------------------------------------------
export interface ZakatInput {
  inventoryValue: number;
  cash: number;
  customerDebts: number;
  supplierDebts: number;
  goldPricePerGram: number;
  nisabGrams: number;
}

export const ZAKAT_RATE = 0.025;

export function zakat(z: ZakatInput) {
  const nisab = round2(z.goldPricePerGram * z.nisabGrams);
  const net = Math.max(round2(z.inventoryValue + Math.max(z.cash, 0) + z.customerDebts - z.supplierDebts), 0);
  const isDue = nisab > 0 && net >= nisab;
  return { nisab, net, isDue, amount: isDue ? round2(net * ZAKAT_RATE) : 0 };
}
