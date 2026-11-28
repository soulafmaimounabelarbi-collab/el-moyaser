// =============================================================================
// Customer messages (WhatsApp / SMS) in the customer's chosen language.
// Ported from the desktop app (backend/i18n/customerMessages.js): same texts, same rules.
// Independent of the interface language.
// =============================================================================

export type Lang = 'ar' | 'fr' | 'en';
export const LANGUAGES: Lang[] = ['ar', 'fr', 'en'];
export const FALLBACK_LANGUAGE: Lang = 'ar';
export const LANGUAGE_LABELS: Record<Lang, string> = { ar: 'العربية', fr: 'Français', en: 'English' };

const LANGUAGE_ALIASES: Record<string, Lang> = {
  ar: 'ar', ara: 'ar', arabic: 'ar', arabe: 'ar', 'العربية': 'ar', 'عربي': 'ar', 'عربية': 'ar',
  fr: 'fr', fra: 'fr', fre: 'fr', french: 'fr', francais: 'fr', 'français': 'fr', 'فرنسية': 'fr', 'فرنسي': 'fr',
  en: 'en', eng: 'en', english: 'en', anglais: 'en', 'إنجليزية': 'en', 'انجليزية': 'en', 'إنجليزي': 'en', 'انجليزي': 'en'
};

export const TEMPLATES: Record<string, Record<Lang, string>> = {
  // ---- Repair lifecycle ----
  repair_received: {
    ar: 'مرحباً {name}، تم استلام جهازكم ({device}) في {shop}. رقم التذكرة: #{ticket}. سنُعلمكم بنتيجة الفحص قريباً.{advance_line}{terms_line}',
    fr: 'Bonjour {name}, votre appareil ({device}) a bien été reçu chez {shop}. Ticket n° {ticket}. Nous vous informerons du diagnostic très bientôt.{advance_line}{terms_line}',
    en: 'Hello {name}, we have received your device ({device}) at {shop}. Ticket #{ticket}. We will let you know the diagnosis soon.{advance_line}{terms_line}'
  },
  repair_diagnostic: {
    ar: 'مرحباً {name}، انتهى فحص جهازكم ({device}) - تذكرة #{ticket}. العطل: {problem}. التكلفة التقديرية: {estimate}. يرجى التواصل معنا للموافقة على الإصلاح. {shop}',
    fr: 'Bonjour {name}, le diagnostic de votre appareil ({device}) - ticket n° {ticket} - est terminé. Panne : {problem}. Coût estimé : {estimate}. Merci de nous contacter pour valider la réparation. {shop}',
    en: 'Hello {name}, the diagnosis of your device ({device}) - ticket #{ticket} - is complete. Fault: {problem}. Estimated cost: {estimate}. Please contact us to approve the repair. {shop}'
  },
  repair_in_progress: {
    ar: 'مرحباً {name}، جهازكم ({device}) - تذكرة #{ticket} - قيد الإصلاح الآن.{expected_line} سنُعلمكم فور جاهزيته. {shop}',
    fr: 'Bonjour {name}, votre appareil ({device}) - ticket n° {ticket} - est en cours de réparation.{expected_line} Nous vous préviendrons dès qu’il sera prêt. {shop}',
    en: 'Hello {name}, your device ({device}) - ticket #{ticket} - is now being repaired.{expected_line} We will notify you as soon as it is ready. {shop}'
  },
  repair_ready: {
    ar: 'مرحباً {name}، نود إعلامكم بأن جهازكم ({device}) رقم التذكرة #{ticket} جاهز للتسليم في {shop}. التكلفة: {total}.{remaining_line} شكراً لثقتكم.',
    fr: 'Bonjour {name}, votre appareil ({device}), ticket n° {ticket}, est prêt à être récupéré chez {shop}. Coût : {total}.{remaining_line} Merci de votre confiance.',
    en: 'Hello {name}, your device ({device}), ticket #{ticket}, is ready for pickup at {shop}. Cost: {total}.{remaining_line} Thank you for your trust.'
  },
  repair_delivered: {
    ar: 'مرحباً {name}، تم تسليم جهازكم ({device}) - تذكرة #{ticket}. شكراً لاختياركم {shop}، نتمنى لكم تجربة ممتازة.',
    fr: 'Bonjour {name}, votre appareil ({device}) - ticket n° {ticket} - vous a été remis. Merci d’avoir choisi {shop}, à bientôt !',
    en: 'Hello {name}, your device ({device}) - ticket #{ticket} - has been handed over. Thank you for choosing {shop}!'
  },
  repair_cancelled: {
    ar: 'مرحباً {name}، تم إلغاء تذكرة الصيانة #{ticket} الخاصة بجهازكم ({device}). للاستفسار تواصلوا مع {shop}.',
    fr: 'Bonjour {name}, le ticket de réparation n° {ticket} pour votre appareil ({device}) a été annulé. Pour toute question, contactez {shop}.',
    en: 'Hello {name}, repair ticket #{ticket} for your device ({device}) has been cancelled. For any question, please contact {shop}.'
  },
  repair_payment_reminder: {
    ar: 'مرحباً {name}، نذكّركم بلطف بأن المبلغ المتبقي على تذكرة الصيانة #{ticket} ({device}) هو {remaining}.{due_line}{terms_line} شكراً لتعاونكم. {shop}',
    fr: 'Bonjour {name}, petit rappel : le montant restant dû pour le ticket de réparation n° {ticket} ({device}) est de {remaining}.{due_line}{terms_line} Merci de votre compréhension. {shop}',
    en: 'Hello {name}, a friendly reminder that the remaining balance on repair ticket #{ticket} ({device}) is {remaining}.{due_line}{terms_line} Thank you. {shop}'
  },

  // ---- Sale invoice sent from the Point of Sale ----
  sale_receipt: {
    ar: '🧾 *فاتورة شراء من {shop}*\nرقم الفاتورة: {invoice}\nالتاريخ: {date}\n{items_block}\n💰 *الإجمالي:* {total}\nشكراً لتعاملكم معنا 🙏',
    fr: '🧾 *Facture d’achat - {shop}*\nFacture n° {invoice}\nDate : {date}\n{items_block}\n💰 *Total :* {total}\nMerci pour votre achat 🙏',
    en: '🧾 *Purchase invoice from {shop}*\nInvoice no. {invoice}\nDate: {date}\n{items_block}\n💰 *Total:* {total}\nThank you for your business 🙏'
  },

  // ---- General customer debt reminder (Debts page) ----
  debt_reminder: {
    ar: 'السلام عليكم ورحمة الله، أخي {name}، نرجو تذكيركم بلطف بأن لديكم مستحقات متبقية قدرها {remaining} لدى {shop}. نشكر لكم ثقتكم وحسن تعاونكم الدائم.',
    fr: 'Bonjour {name}, nous vous rappelons gentiment qu’il vous reste un solde dû de {remaining} chez {shop}. Merci pour votre confiance et votre fidélité.',
    en: 'Hello {name}, this is a friendly reminder that you have an outstanding balance of {remaining} at {shop}. Thank you for your trust and continued cooperation.'
  },

  // ---- Optional sentence fragments (inserted into the templates above) ----
  frag_advance: {
    ar: ' الدفعة المقدمة: {advance}.',
    fr: ' Acompte versé : {advance}.',
    en: ' Advance paid: {advance}.'
  },
  frag_remaining: {
    ar: ' المتبقي للدفع: {remaining}.',
    fr: ' Reste à payer : {remaining}.',
    en: ' Remaining to pay: {remaining}.'
  },
  frag_expected: {
    ar: ' موعد التسليم المتوقع: {expected}.',
    fr: ' Date de livraison prévue : {expected}.',
    en: ' Expected delivery: {expected}.'
  },
  frag_due: {
    ar: ' آخر أجل للدفع: {due_date}.',
    fr: ' Date limite de paiement : {due_date}.',
    en: ' Payment due by: {due_date}.'
  },
  frag_terms: {
    ar: ' شروط الدفع: {terms}.',
    fr: ' Conditions de paiement : {terms}.',
    en: ' Payment terms: {terms}.'
  },

  // ---- Words ----
  word_dear_customer: { ar: 'عميلنا العزيز', fr: 'cher client', en: 'dear customer' },
  word_cost_agreed: { ar: 'حسب الاتفاق', fr: 'selon accord', en: 'as agreed' },
  word_unset: { ar: 'سيُحدد لاحقاً', fr: 'à définir', en: 'to be confirmed' },
  word_shop: { ar: 'محلنا', fr: 'notre boutique', en: 'our shop' },
  word_products: { ar: 'المنتجات:', fr: 'Articles :', en: 'Items:' },

  // ---- Payment terms (also printed on the repair ticket) ----
  terms_on_delivery: { ar: 'الدفع كاملاً عند الاستلام', fr: 'Paiement total à la récupération', en: 'Full payment on pickup' },
  terms_advance_balance: { ar: 'عربون الآن والباقي عند الاستلام', fr: 'Acompte maintenant, solde à la récupération', en: 'Advance now, balance on pickup' },
  terms_full_upfront: { ar: 'مدفوع كاملاً مسبقاً', fr: 'Payé intégralement d’avance', en: 'Paid in full upfront' },
  terms_installments: { ar: 'الدفع بالتقسيط', fr: 'Paiement en plusieurs fois', en: 'Payment in installments' },
  terms_credit: { ar: 'الدفع لاحقاً (دين) قبل تاريخ محدد', fr: 'Paiement différé (crédit) avant une date', en: 'Pay later (credit) by a set date' },
  terms_custom: { ar: 'شروط خاصة يحددها الزبون', fr: 'Conditions définies par le client', en: 'Customer-defined terms' }
};


export type RepairEvent =
  | 'repair_received' | 'repair_diagnostic' | 'repair_in_progress' | 'repair_ready'
  | 'repair_delivered' | 'repair_payment_reminder' | 'repair_cancelled';

export const REPAIR_EVENTS: RepairEvent[] = [
  'repair_received', 'repair_diagnostic', 'repair_in_progress', 'repair_ready',
  'repair_delivered', 'repair_payment_reminder', 'repair_cancelled'
];

export const STATUS_EVENT: Record<string, RepairEvent> = {
  received: 'repair_received', checking: 'repair_diagnostic', repairing: 'repair_in_progress',
  ready: 'repair_ready', delivered: 'repair_delivered', cancelled: 'repair_cancelled'
};

export function normalizeLanguage(value: unknown): Lang | null {
  if (value === undefined || value === null) return null;
  const raw = String(value).trim().toLowerCase();
  return raw ? LANGUAGE_ALIASES[raw] ?? null : null;
}

export function text(key: string, lang: Lang): string {
  const t = TEMPLATES[key];
  return t ? (t[lang] ?? t[FALLBACK_LANGUAGE] ?? '') : '';
}

function fill(template: string, vars: Record<string, unknown>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => (vars[k] === undefined || vars[k] === null ? '' : String(vars[k])));
}

export function render(key: string, lang: Lang, vars: Record<string, unknown> = {}): string {
  const l = LANGUAGES.includes(lang) ? lang : FALLBACK_LANGUAGE;
  return fill(text(key, l), vars).replace(/[ \t]{2,}/g, ' ').trim();
}

const LOCALES: Record<Lang, string> = { ar: 'ar-DZ', fr: 'fr-FR', en: 'en-US' };

/** DZD symbols follow the message language; a custom symbol is kept as is. */
export function formatMoney(amount: number, lang: Lang, configuredSymbol?: string | null): string {
  const n = Number(amount) || 0;
  let sym = configuredSymbol ?? '';
  if (!sym || ['د.ج', 'دج', 'DA', 'DZD'].includes(sym)) sym = lang === 'ar' ? 'د.ج' : lang === 'fr' ? 'DA' : 'DZD';
  let num: string;
  try {
    num = n.toLocaleString(LOCALES[lang], { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  } catch {
    num = n.toFixed(2);
  }
  return `${num} ${sym}`;
}

export function formatDate(value: string | Date | null | undefined, lang: Lang): string {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(String(value).length === 10 ? `${value}T00:00:00` : String(value));
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString(LOCALES[lang], { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(value: string | Date | null | undefined, lang: Lang): string {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString(LOCALES[lang], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function paymentTermsLabel(terms: string | null | undefined, note: string | null | undefined, lang: Lang): string {
  if (!terms) return note ? String(note) : '';
  const label = text(`terms_${terms}`, lang);
  if (terms === 'custom') return note ? String(note) : label;
  return note ? `${label} (${note})` : label;
}

export interface MessageSettings { shop_name?: string | null; currency_symbol?: string | null }

export interface RepairForMessage {
  status?: string; ticket_number?: string | null; customer_name?: string | null;
  device_type?: string | null; device_brand?: string | null; device_model?: string | null;
  problem_description?: string | null; total_cost?: number | string | null; estimated_cost?: number | string | null;
  advance_paid?: number | string | null; expected_delivery?: string | null; payment_due_date?: string | null;
  payment_terms?: string | null; payment_terms_note?: string | null;
}

export function renderRepairMessage(event: RepairEvent | undefined, lang: Lang, repair: RepairForMessage, settings: MessageSettings = {}): string {
  const l = LANGUAGES.includes(lang) ? lang : FALLBACK_LANGUAGE;
  const r = repair;
  const money = (v: number) => formatMoney(v, l, settings.currency_symbol);
  const total = Number(r.total_cost) || 0;
  const estimate = Number(r.estimated_cost) || 0;
  const advance = Number(r.advance_paid) || 0;
  const base = total > 0 ? total : estimate;
  const remaining = Math.max(0, Math.round((base - advance) * 100) / 100);
  const device = [r.device_type, r.device_brand, r.device_model].filter(Boolean).join(' ');
  const terms = paymentTermsLabel(r.payment_terms, r.payment_terms_note, l);

  const vars: Record<string, string> = {
    name: r.customer_name || text('word_dear_customer', l),
    device,
    ticket: r.ticket_number || '',
    shop: settings.shop_name || text('word_shop', l),
    problem: r.problem_description || '',
    total: total > 0 ? money(total) : estimate > 0 ? `≈ ${money(estimate)}` : text('word_cost_agreed', l),
    estimate: estimate > 0 ? money(estimate) : text('word_unset', l),
    advance: money(advance),
    remaining: money(remaining),
    expected: formatDate(r.expected_delivery, l),
    due_date: formatDate(r.payment_due_date, l),
    terms
  };
  const frag = (key: string) => ' ' + render(key, l, vars);
  vars.advance_line = advance > 0 ? frag('frag_advance') : '';
  vars.remaining_line = advance > 0 && remaining > 0 ? frag('frag_remaining') : '';
  vars.expected_line = r.expected_delivery ? frag('frag_expected') : '';
  vars.due_line = r.payment_due_date ? frag('frag_due') : '';
  vars.terms_line = terms ? frag('frag_terms') : '';

  const key = event && REPAIR_EVENTS.includes(event) ? event : STATUS_EVENT[r.status ?? ''] ?? 'repair_ready';
  return render(key, l, vars);
}

export function renderDebtReminder(lang: Lang, name: string | null | undefined, remaining: number, settings: MessageSettings = {}): string {
  return render('debt_reminder', lang, {
    name: name || text('word_dear_customer', lang),
    shop: settings.shop_name || text('word_shop', lang),
    remaining: formatMoney(remaining, lang, settings.currency_symbol)
  });
}

export interface ReceiptItem { name: string; quantity: number; unit_price: number }

export function renderSaleReceipt(lang: Lang, sale: { invoice_number?: string; final_amount?: number | string; created_at?: string },
                                  items: ReceiptItem[], settings: MessageSettings = {}): string {
  const l = LANGUAGES.includes(lang) ? lang : FALLBACK_LANGUAGE;
  const money = (v: number) => formatMoney(v, l, settings.currency_symbol);
  const lines = items.map(i => `• ${i.name} (${i.quantity} × ${money(Number(i.unit_price))})`).join('\n');
  return render('sale_receipt', l, {
    shop: settings.shop_name || text('word_shop', l),
    invoice: sale.invoice_number || '',
    date: formatDateTime(sale.created_at || new Date(), l),
    items_block: lines ? `\n${text('word_products', l)}\n${lines}\n` : '',
    total: money(Number(sale.final_amount) || 0)
  });
}

/** Algerian numbers: 0XXXXXXXXX -> 213XXXXXXXXX (country code from Settings). */
export function waNumber(phone: string, countryCode = '213'): string {
  let p = String(phone).replace(/[^\d]/g, '');
  if (p.startsWith('00')) p = p.slice(2);
  if (p.startsWith('0')) p = countryCode + p.slice(1);
  else if (p.length === 9 && ['5', '6', '7'].includes(p[0])) p = countryCode + p;
  return p;
}

/** Click-to-chat link: opens WhatsApp with the message filled in; staff press send. */
export const waLink = (phone: string, message: string, countryCode = '213') =>
  `https://wa.me/${waNumber(phone, countryCode)}?text=${encodeURIComponent(message)}`;
