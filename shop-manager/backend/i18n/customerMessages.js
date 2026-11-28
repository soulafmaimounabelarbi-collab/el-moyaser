// =============================================
// Customer message translations (central)
// ---------------------------------------------
// Every text sent to a customer (WhatsApp, SMS, any future channel) is built here,
// in the customer's chosen language. This is independent of the app's interface
// language: changing one never changes the other.
//
// Add a language: add its code to LANGUAGES and a block to every template.
// Add a message: add a key to TEMPLATES with ar / fr / en text.
// Placeholders use {name}; unknown placeholders are left empty.
//
// The same file is loaded by the main process (require) and by the window
// (<script> in index.html, exposed as window.CustomerMessages), so both sides
// always use the same texts.
// =============================================
(function (root) {

const LANGUAGES = ['ar', 'fr', 'en'];
const FALLBACK_LANGUAGE = 'ar';

const LANGUAGE_LABELS = {
  ar: 'العربية',
  fr: 'Français',
  en: 'English'
};

// Words typed by people (Excel files, older data) that mean a language code
const LANGUAGE_ALIASES = {
  ar: 'ar', ara: 'ar', arabic: 'ar', arabe: 'ar', 'العربية': 'ar', 'عربي': 'ar', 'عربية': 'ar',
  fr: 'fr', fra: 'fr', fre: 'fr', french: 'fr', francais: 'fr', 'français': 'fr', 'فرنسية': 'fr', 'فرنسي': 'fr',
  en: 'en', eng: 'en', english: 'en', anglais: 'en', 'إنجليزية': 'en', 'انجليزية': 'en', 'إنجليزي': 'en', 'انجليزي': 'en'
};

const TEMPLATES = {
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

// Which message fits each repair status by default
const STATUS_EVENT = {
  received: 'repair_received',
  checking: 'repair_diagnostic',
  repairing: 'repair_in_progress',
  ready: 'repair_ready',
  delivered: 'repair_delivered',
  cancelled: 'repair_cancelled'
};

const REPAIR_EVENTS = [
  'repair_received', 'repair_diagnostic', 'repair_in_progress',
  'repair_ready', 'repair_delivered', 'repair_payment_reminder', 'repair_cancelled'
];

const PAYMENT_TERMS = ['on_delivery', 'advance_balance', 'full_upfront', 'installments', 'credit', 'custom'];

function normalizeLanguage(value) {
  if (value === undefined || value === null) return null;
  const raw = String(value).trim().toLowerCase();
  if (!raw) return null;
  return LANGUAGE_ALIASES[raw] || null;
}

function text(key, lang) {
  const tpl = TEMPLATES[key];
  if (!tpl) return '';
  return tpl[lang] ?? tpl[FALLBACK_LANGUAGE] ?? '';
}

function fill(template, vars = {}) {
  return String(template).replace(/\{(\w+)\}/g, (m, k) => {
    const v = vars[k];
    return v === undefined || v === null ? '' : String(v);
  });
}

function render(key, lang, vars = {}) {
  const l = LANGUAGES.includes(lang) ? lang : FALLBACK_LANGUAGE;
  return fill(text(key, l), vars).replace(/[ \t]{2,}/g, ' ').trim();
}

const LOCALES = { ar: 'ar-DZ', fr: 'fr-FR', en: 'en-US' };

// DZD symbols follow the message language; any custom symbol is kept as is.
function formatMoney(amount, lang, configuredSymbol) {
  const n = Number(amount) || 0;
  let sym = configuredSymbol;
  if (!sym || ['د.ج', 'دج', 'DA', 'DZD'].includes(sym)) {
    sym = lang === 'ar' ? 'د.ج' : (lang === 'fr' ? 'DA' : 'DZD');
  }
  let num;
  try {
    num = n.toLocaleString(LOCALES[lang] || 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  } catch (_) {
    num = n.toFixed(2);
  }
  return `${num} ${sym}`;
}

function formatDate(value, lang) {
  if (!value) return '';
  const d = new Date(String(value).length === 10 ? `${value}T00:00:00` : value);
  if (isNaN(d)) return String(value);
  try {
    return d.toLocaleDateString(LOCALES[lang] || 'en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  } catch (_) {
    return d.toISOString().slice(0, 10);
  }
}

function formatDateTime(value, lang) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(String(value).replace(' ', 'T'));
  if (isNaN(d)) return String(value);
  try {
    return d.toLocaleString(LOCALES[lang] || 'en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (_) {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function paymentTermsLabel(terms, note, lang) {
  if (!terms) return note ? String(note) : '';
  const label = text(`terms_${terms}`, lang);
  if (terms === 'custom') return note ? String(note) : label;
  return note ? `${label} (${note})` : label;
}

/**
 * Builds a repair message.
 * @param {object} p
 * @param {string} p.event     one of REPAIR_EVENTS
 * @param {string} p.lang      ar | fr | en
 * @param {object} p.repair    repair row (with customer_name)
 * @param {object} p.settings  { shop_name, currency_symbol }
 */
function renderRepairMessage({ event, lang, repair, settings = {} }) {
  const l = LANGUAGES.includes(lang) ? lang : FALLBACK_LANGUAGE;
  const r = repair || {};
  const money = (v) => formatMoney(v, l, settings.currency_symbol);

  const total = Number(r.total_cost) || 0;
  const estimate = Number(r.estimated_cost) || 0;
  const advance = Number(r.advance_paid) || 0;
  const base = total > 0 ? total : estimate;
  const remaining = Math.max(0, Math.round((base - advance) * 100) / 100);
  const device = [r.device_type, r.device_brand, r.device_model].filter(Boolean).join(' ');
  const terms = paymentTermsLabel(r.payment_terms, r.payment_terms_note, l);

  const vars = {
    name: r.customer_name || text('word_dear_customer', l),
    device,
    ticket: r.ticket_number || '',
    shop: settings.shop_name || text('word_shop', l),
    problem: r.problem_description || '',
    total: total > 0 ? money(total) : (estimate > 0 ? `≈ ${money(estimate)}` : text('word_cost_agreed', l)),
    estimate: estimate > 0 ? money(estimate) : text('word_unset', l),
    advance: money(advance),
    remaining: money(remaining),
    expected: formatDate(r.expected_delivery, l),
    due_date: formatDate(r.payment_due_date, l),
    terms
  };

  // Fragments keep their leading space so they read as a new sentence
  const frag = (key) => ' ' + render(key, l, vars);
  vars.advance_line = advance > 0 ? frag('frag_advance') : '';
  vars.remaining_line = advance > 0 && remaining > 0 ? frag('frag_remaining') : '';
  vars.expected_line = r.expected_delivery ? frag('frag_expected') : '';
  vars.due_line = r.payment_due_date ? frag('frag_due') : '';
  vars.terms_line = terms ? frag('frag_terms') : '';

  const key = REPAIR_EVENTS.includes(event) ? event : (STATUS_EVENT[r.status] || 'repair_ready');
  return render(key, l, vars);
}

// Sale invoice text. items: [{ name, quantity, unit_price }]
function renderSaleReceipt({ lang, sale = {}, items = [], settings = {} }) {
  const l = LANGUAGES.includes(lang) ? lang : FALLBACK_LANGUAGE;
  const money = (v) => formatMoney(v, l, settings.currency_symbol);
  const lines = items.map(i => `• ${i.name} (${i.quantity} × ${money(i.unit_price)})`).join('\n');
  return render('sale_receipt', l, {
    shop: settings.shop_name || text('word_shop', l),
    invoice: sale.invoice_number || '',
    date: formatDateTime(sale.created_at || new Date(), l),
    items_block: lines ? `\n${text('word_products', l)}\n${lines}\n` : '',
    total: money(sale.final_amount)
  });
}

const API = {
  LANGUAGES,
  LANGUAGE_LABELS,
  FALLBACK_LANGUAGE,
  TEMPLATES,
  STATUS_EVENT,
  REPAIR_EVENTS,
  PAYMENT_TERMS,
  normalizeLanguage,
  render,
  text,
  formatMoney,
  formatDate,
  formatDateTime,
  paymentTermsLabel,
  renderRepairMessage,
  renderSaleReceipt
};

if (typeof module !== 'undefined' && module.exports) module.exports = API;
if (root) root.CustomerMessages = API;
})(typeof window !== 'undefined' ? window : null);
