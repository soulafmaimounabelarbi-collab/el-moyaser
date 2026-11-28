const { getDb } = require('../../database/db');
const messages = require('../i18n/customerMessages');
const { nextDocNumber } = require('../core/numbering');

const STATUSES = ['received', 'checking', 'repairing', 'ready', 'delivered', 'cancelled'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

const STATUS_ALIASES = {
  // English
  'canceled': 'cancelled',
  // Arabic
  'تم الاستلام': 'received', 'تم الاستلام في المحل': 'received', 'استلام': 'received', 'مستلم في المحل': 'received',
  'قيد الفحص': 'checking', 'فحص': 'checking', 'تشخيص': 'checking',
  'قيد الإصلاح': 'repairing', 'قيد الاصلاح': 'repairing', 'اصلاح': 'repairing', 'إصلاح': 'repairing', 'صيانة': 'repairing',
  'جاهز': 'ready', 'جاهز للتسليم': 'ready', 'جاهزة': 'ready',
  'تم التسليم': 'delivered', 'تم التسليم للزبون': 'delivered', 'مستلم': 'delivered', 'مسلم': 'delivered',
  'ملغي': 'cancelled', 'ملغى': 'cancelled', 'إلغاء': 'cancelled', 'الغاء': 'cancelled',
  // French
  'reçu': 'received', 'recu': 'received', 'reception': 'received',
  'en vérification': 'checking', 'en verification': 'checking', 'vérification': 'checking',
  'verification': 'checking', 'diagnostic': 'checking', 'en diagnostic': 'checking',
  'en réparation': 'repairing', 'en reparation': 'repairing', 'réparation': 'repairing',
  'reparation': 'repairing', 'en cours': 'repairing',
  'prêt': 'ready', 'pret': 'ready', 'prête': 'ready', 'prete': 'ready',
  'livré': 'delivered', 'livre': 'delivered', 'livrée': 'delivered', 'livree': 'delivered',
  'annulé': 'cancelled', 'annule': 'cancelled', 'annulée': 'cancelled', 'annulee': 'cancelled',
};

const PRIORITY_ALIASES = {
  'منخفضة': 'low', 'منخفض': 'low', 'basse': 'low', 'bas': 'low',
  'عادية': 'normal', 'عادي': 'normal', 'normale': 'normal', 'moyen': 'normal',
  'عالية': 'high', 'عالي': 'high', 'haute': 'high', 'haut': 'high',
  'عاجلة': 'urgent', 'عاجل': 'urgent', 'urgente': 'urgent',
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function normalizeStatus(status) {
  if (status === undefined || status === null || status === '') throw new Error('الحالة مطلوبة');
  const raw = String(status).trim();
  const v = STATUSES.includes(raw.toLowerCase()) ? raw.toLowerCase()
    : (STATUS_ALIASES[raw] || STATUS_ALIASES[raw.toLowerCase()]);
  if (!v) throw new Error(`حالة غير معروفة: ${raw}`);
  return v;
}

function normalizePriority(priority) {
  if (priority === undefined || priority === null || priority === '') return 'normal';
  const raw = String(priority).trim();
  const v = PRIORITIES.includes(raw.toLowerCase()) ? raw.toLowerCase()
    : (PRIORITY_ALIASES[raw] || PRIORITY_ALIASES[raw.toLowerCase()]);
  if (!v) throw new Error(`أولوية غير معروفة: ${raw}`);
  return v;
}

function money(value, label) {
  if (value === undefined || value === null || value === '') return 0;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`قيمة غير صحيحة في ${label}`);
  if (n < 0) throw new Error(`${label} لا يمكن أن تكون سالبة`);
  return round2(n);
}

function cleanText(value, max = 1000) {
  const s = String(value ?? '').trim();
  return s ? s.slice(0, max) : null;
}

const PAYMENT_TERMS_ALIASES = {
  // English
  'on delivery': 'on_delivery', 'on pickup': 'on_delivery', 'pay on delivery': 'on_delivery', 'cash on delivery': 'on_delivery',
  'advance': 'advance_balance', 'deposit': 'advance_balance', 'advance + balance': 'advance_balance',
  'upfront': 'full_upfront', 'paid': 'full_upfront', 'prepaid': 'full_upfront', 'paid in full': 'full_upfront',
  'installment': 'installments', 'installments': 'installments',
  'credit': 'credit', 'later': 'credit', 'pay later': 'credit', 'debt': 'credit',
  'custom': 'custom', 'other': 'custom',
  // French
  'à la livraison': 'on_delivery', 'a la livraison': 'on_delivery', 'à la récupération': 'on_delivery', 'a la recuperation': 'on_delivery',
  'acompte': 'advance_balance', 'avance': 'advance_balance',
  'payé': 'full_upfront', 'paye': 'full_upfront', "d'avance": 'full_upfront', 'comptant': 'full_upfront',
  'échelonné': 'installments', 'echelonne': 'installments', 'plusieurs fois': 'installments', 'tranches': 'installments',
  'crédit': 'credit', 'différé': 'credit', 'differe': 'credit',
  'personnalisé': 'custom', 'personnalise': 'custom', 'autre': 'custom',
  // Arabic
  'عند الاستلام': 'on_delivery', 'الدفع عند الاستلام': 'on_delivery',
  'عربون': 'advance_balance', 'دفعة مقدمة': 'advance_balance', 'تسبيق': 'advance_balance',
  'مدفوع': 'full_upfront', 'مدفوع مسبقا': 'full_upfront', 'مدفوع مسبقاً': 'full_upfront', 'نقدا': 'full_upfront',
  'تقسيط': 'installments', 'بالتقسيط': 'installments', 'أقساط': 'installments',
  'دين': 'credit', 'كريدي': 'credit', 'آجل': 'credit', 'لاحقا': 'credit', 'لاحقاً': 'credit',
  'خاص': 'custom', 'أخرى': 'custom', 'اخرى': 'custom'
};

// Returns a payment-terms key, null when empty, throws when unknown.
function normalizePaymentTerms(value) {
  if (value === undefined || value === null || value === '') return null;
  const raw = String(value).trim();
  const low = raw.toLowerCase();
  if (messages.PAYMENT_TERMS.includes(low)) return low;
  const v = PAYMENT_TERMS_ALIASES[raw] || PAYMENT_TERMS_ALIASES[low];
  if (!v) throw new Error(`شروط دفع غير معروفة: ${raw}`);
  return v;
}

// Accepts YYYY-MM-DD (or a Date); returns YYYY-MM-DD, null when empty, throws when invalid.
function normalizeDate(value, label) {
  if (value === undefined || value === null || value === '') return null;
  let d;
  if (value instanceof Date) d = value;
  else {
    const s = String(value).trim();
    const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) throw new Error(`تاريخ غير صالح في ${label}`);
    d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getMonth() !== Number(m[2]) - 1) throw new Error(`تاريخ غير صالح في ${label}`);
  }
  if (isNaN(d)) throw new Error(`تاريخ غير صالح في ${label}`);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function getSetting(db, key, fallback = null) {
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row && row.value !== null && row.value !== '' ? row.value : fallback;
  } catch (_) {
    return fallback;
  }
}

function defaultMessageLanguage(db) {
  return messages.normalizeLanguage(getSetting(db, 'default_message_language')) || messages.FALLBACK_LANGUAGE;
}

// Ticket choice, then the customer's profile, then the default from Settings.
function effectiveLanguage(db, repair) {
  return messages.normalizeLanguage(repair?.message_language)
    || messages.normalizeLanguage(repair?.customer_message_language)
    || defaultMessageLanguage(db);
}

// Money that really entered the cash register as an advance for this ticket.
// Imported tickets carry an advance on paper only, so nothing must be refunded for them.
function recordedAdvance(db, repairId) {
  const row = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS s FROM cash_register
    WHERE reference_type = 'repair_advance' AND reference_id = ?
  `).get(repairId);
  return round2(row ? row.s : 0);
}

function idOf(arg) {
  const raw = (arg !== null && typeof arg === 'object') ? (arg.id ?? arg.repairId) : arg;
  const id = parseInt(raw, 10);
  if (!id) throw new Error('معرف الصيانة غير صالح');
  return id;
}

function lastCashBalance(db) {
  const row = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
  return row ? Number(row.balance_after) || 0 : 0;
}

function addCash(db, { direction, type, amount, reason, refId, refType, userId }) {
  const prev = lastCashBalance(db);
  const next = round2(direction === 'in' ? prev + amount : prev - amount);
  db.prepare(`
    INSERT INTO cash_register (transaction_type, amount, balance_after, reason, reference_id, reference_type, user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(type, amount, next, reason, refId, refType, userId);
}

// Ticket numbers carry this device's code so two devices never issue the same number
function generateTicketNumber(db) {
  return nextDocNumber(db, 'repair');
}

function resolveExistingCustomer(db, customerId) {
  const id = parseInt(customerId, 10);
  if (!id || !db.prepare('SELECT id FROM customers WHERE id = ?').get(id)) {
    throw new Error('الزبون غير موجود');
  }
  return id;
}

// Matches an existing customer by phone only. Matching by name alone could attach a ticket to the wrong person.
function resolveCustomerForNewTicket(db, d) {
  if (d.customer_id) return resolveExistingCustomer(db, d.customer_id);

  const name = cleanText(d.customer_name, 120);
  const phone = cleanText(d.customer_phone, 30);
  if (!name) throw new Error('الزبون مطلوب لفتح تذكرة الصيانة');

  if (phone) {
    const existing = db.prepare('SELECT id FROM customers WHERE phone = ?').get(phone);
    if (existing) return existing.id;
  }
  const res = db.prepare('INSERT INTO customers (full_name, phone, message_language) VALUES (?, ?, ?)')
    .run(name, phone, messages.normalizeLanguage(d.customer_language ?? d.message_language));
  return Number(res.lastInsertRowid);
}

function getHistory(arg = {}) {
  const db = getDb();
  const id = idOf(arg);
  return db.prepare(`
    SELECT l.*, u.full_name AS user_name
    FROM repair_status_log l
    LEFT JOIN users u ON l.user_id = u.id
    WHERE l.repair_id = ?
    ORDER BY l.id ASC
  `).all(id);
}

function getRepairs(params = {}) {
  const db = getDb();
  let sql = `
    SELECT r.*, c.full_name AS customer_name, c.phone AS customer_phone,
           c.message_language AS customer_message_language, u.full_name AS technician_name
    FROM repairs r
    LEFT JOIN customers c ON r.customer_id = c.id
    LEFT JOIN users u ON r.technician_id = u.id
    WHERE 1=1`;
  const args = [];

  if (params.status) {
    sql += ' AND r.status = ?';
    args.push(normalizeStatus(params.status));
  }
  if (params.customer_id) {
    sql += ' AND r.customer_id = ?';
    args.push(parseInt(params.customer_id, 10));
  }
  if (params.technician_id) {
    sql += ' AND r.technician_id = ?';
    args.push(parseInt(params.technician_id, 10));
  }
  const search = cleanText(params.search, 100);
  if (search) {
    const q = `%${search}%`;
    sql += ` AND (r.ticket_number LIKE ? OR c.full_name LIKE ? OR c.phone LIKE ?
             OR r.device_type LIKE ? OR r.device_model LIKE ? OR r.accessories LIKE ?)`;
    args.push(q, q, q, q, q, q);
  }

  const limit = Math.min(Math.max(parseInt(params.limit, 10) || 100, 1), 500);
  sql += ' ORDER BY r.id DESC LIMIT ?';
  args.push(limit);

  const rows = db.prepare(sql).all(...args);
  const fallback = defaultMessageLanguage(db);
  for (const r of rows) {
    r.effective_message_language = messages.normalizeLanguage(r.message_language)
      || messages.normalizeLanguage(r.customer_message_language) || fallback;
  }
  return rows;
}

function getRepair(arg) {
  const db = getDb();
  const id = idOf(arg);
  const repair = db.prepare(`
    SELECT r.*, c.full_name AS customer_name, c.phone AS customer_phone,
           c.address AS customer_address, c.message_language AS customer_message_language,
           u.full_name AS technician_name
    FROM repairs r
    LEFT JOIN customers c ON r.customer_id = c.id
    LEFT JOIN users u ON r.technician_id = u.id
    WHERE r.id = ?
  `).get(id);

  if (!repair) return null;

  repair.parts = db.prepare(`
    SELECT rp.*, p.name_ar, p.name_fr, p.barcode
    FROM repair_parts rp
    JOIN products p ON rp.product_id = p.id
    WHERE rp.repair_id = ?
  `).all(id);
  repair.history = getHistory({ id });
  repair.effective_message_language = effectiveLanguage(db, repair);
  repair.recorded_advance = recordedAdvance(db, id);
  return repair;
}

function createRepair(d = {}) {
  const db = getDb();

  // ---- Validation ----
  const deviceType = cleanText(d.device_type, 100);
  if (!deviceType) throw new Error('نوع الجهاز مطلوب');

  const problem = cleanText(
    d.problem_description ?? d.issue_description ?? d.problem ?? d.description, 2000
  );
  if (!problem) throw new Error('وصف العطل مطلوب');

  const labor = money(d.labor_cost, 'أجرة الإصلاح');
  const parts = money(d.parts_cost, 'تكلفة القطع');
  const estimated = (d.estimated_cost === undefined || d.estimated_cost === '')
    ? null : money(d.estimated_cost, 'التكلفة التقديرية');
  const advance = money(d.advance_paid, 'العربون');
  const priority = normalizePriority(d.priority);
  const total = round2(labor + parts);
  const userId = d.user_id ?? d.userId ?? null;
  const techId = d.technician_id ? parseInt(d.technician_id, 10) : null;
  const paymentTerms = normalizePaymentTerms(d.payment_terms) || getSetting(db, 'repair_default_payment_terms', null);
  const paymentNote = cleanText(d.payment_terms_note, 500);
  const paymentDue = normalizeDate(d.payment_due_date, 'تاريخ استحقاق الدفع');
  if (paymentTerms === 'custom' && !paymentNote) throw new Error('اكتب شروط الدفع التي اختارها الزبون');
  if (paymentTerms === 'credit' && !paymentDue) throw new Error('حدد تاريخ الدفع المتفق عليه');
  const messageLang = messages.normalizeLanguage(d.message_language);

  const tx = db.transaction(() => {
    if (techId && !db.prepare('SELECT id FROM users WHERE id = ?').get(techId)) {
      throw new Error('الفني المحدد غير موجود');
    }

    const customerId = resolveCustomerForNewTicket(db, d);
    const ticket = generateTicketNumber(db);

    // "Remember for this customer": the ticket's language becomes the customer's preference
    if (messageLang && d.save_language_to_customer) {
      db.prepare("UPDATE customers SET message_language = ?, updated_at = datetime('now','localtime') WHERE id = ?")
        .run(messageLang, customerId);
    }

    const res = db.prepare(`
      INSERT INTO repairs (
        ticket_number, customer_id, device_type, device_brand, device_model,
        device_serial, accessories, problem_description, technician_notes, status, priority,
        estimated_cost, labor_cost, parts_cost, total_cost, advance_paid,
        technician_id, user_id, expected_delivery,
        payment_terms, payment_terms_note, payment_due_date, message_language
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'received', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      ticket,
      customerId,
      deviceType,
      cleanText(d.device_brand, 60),
      cleanText(d.device_model, 100),
      cleanText(d.device_serial, 100),
      cleanText(d.accessories, 500),
      problem,
      cleanText(d.technician_notes, 1000),
      priority,
      estimated,
      labor,
      parts,
      total,
      advance,
      techId,
      userId,
      cleanText(d.expected_delivery, 20),
      paymentTerms,
      paymentNote,
      paymentDue,
      messageLang
    );
    const repairId = Number(res.lastInsertRowid);

    db.prepare(`
      INSERT INTO repair_status_log (repair_id, old_status, new_status, notes, user_id)
      VALUES (?, NULL, 'received', 'استلام الجهاز من العميل', ?)
    `).run(repairId, userId);

    if (advance > 0) {
      addCash(db, {
        direction: 'in', type: 'deposit', amount: advance,
        reason: `عربون صيانة تذكرة ${ticket}`,
        refId: repairId, refType: 'repair_advance', userId
      });
    }

    return repairId;
  });

  const repairId = tx();
  const full = getRepair({ id: repairId });
  full.success = true;
  return full;
}

function updateRepair(d = {}) {
  const db = getDb();
  const id = idOf(d);

  const tx = db.transaction(() => {
    const cur = db.prepare('SELECT * FROM repairs WHERE id = ?').get(id);
    if (!cur) throw new Error('طلب الصيانة غير موجود');
    if (cur.status === 'delivered' || cur.status === 'cancelled') {
      throw new Error('لا يمكن تعديل تذكرة مسلّمة أو ملغاة');
    }

    const deviceType = d.device_type === undefined ? cur.device_type : cleanText(d.device_type, 100);
    if (!deviceType) throw new Error('نوع الجهاز مطلوب');

    const problem = d.problem_description === undefined
      ? cur.problem_description : cleanText(d.problem_description, 2000);
    if (!problem) throw new Error('وصف العطل مطلوب');

    const labor = d.labor_cost === undefined ? (Number(cur.labor_cost) || 0) : money(d.labor_cost, 'أجرة الإصلاح');
    const parts = d.parts_cost === undefined ? (Number(cur.parts_cost) || 0) : money(d.parts_cost, 'تكلفة القطع');
    const estimated = d.estimated_cost === undefined ? cur.estimated_cost
      : (d.estimated_cost === '' || d.estimated_cost === null ? null : money(d.estimated_cost, 'التكلفة التقديرية'));

    const customerId = d.customer_id ? resolveExistingCustomer(db, d.customer_id) : cur.customer_id;

    const techId = d.technician_id === undefined ? cur.technician_id
      : (d.technician_id ? parseInt(d.technician_id, 10) : null);
    if (techId && !db.prepare('SELECT id FROM users WHERE id = ?').get(techId)) {
      throw new Error('الفني المحدد غير موجود');
    }

    const paymentTerms = d.payment_terms === undefined ? cur.payment_terms : normalizePaymentTerms(d.payment_terms);
    const paymentNote = d.payment_terms_note === undefined ? cur.payment_terms_note : cleanText(d.payment_terms_note, 500);
    const paymentDue = d.payment_due_date === undefined ? cur.payment_due_date
      : normalizeDate(d.payment_due_date, 'تاريخ استحقاق الدفع');
    if (paymentTerms === 'custom' && !paymentNote) throw new Error('اكتب شروط الدفع التي اختارها الزبون');
    if (paymentTerms === 'credit' && !paymentDue) throw new Error('حدد تاريخ الدفع المتفق عليه');
    const messageLang = d.message_language === undefined ? cur.message_language
      : messages.normalizeLanguage(d.message_language);
    if (messageLang && d.save_language_to_customer) {
      db.prepare("UPDATE customers SET message_language = ?, updated_at = datetime('now','localtime') WHERE id = ?")
        .run(messageLang, customerId);
    }

    // advance_paid is intentionally not updated here: it is tied to cash_register entries.
    db.prepare(`
      UPDATE repairs SET
        customer_id = ?, device_type = ?, device_brand = ?, device_model = ?, device_serial = ?,
        accessories = ?, problem_description = ?, technician_notes = ?, priority = ?,
        estimated_cost = ?, labor_cost = ?, parts_cost = ?, total_cost = ?,
        technician_id = ?, expected_delivery = ?,
        payment_terms = ?, payment_terms_note = ?, payment_due_date = ?, message_language = ?,
        updated_at = datetime('now','localtime')
      WHERE id = ?
    `).run(
      customerId,
      deviceType,
      d.device_brand === undefined ? cur.device_brand : cleanText(d.device_brand, 60),
      d.device_model === undefined ? cur.device_model : cleanText(d.device_model, 100),
      d.device_serial === undefined ? cur.device_serial : cleanText(d.device_serial, 100),
      d.accessories === undefined ? cur.accessories : cleanText(d.accessories, 500),
      problem,
      d.technician_notes === undefined ? cur.technician_notes : cleanText(d.technician_notes, 1000),
      d.priority === undefined ? cur.priority : normalizePriority(d.priority),
      estimated,
      labor,
      parts,
      round2(labor + parts),
      techId,
      d.expected_delivery === undefined ? cur.expected_delivery : cleanText(d.expected_delivery, 20),
      paymentTerms,
      paymentNote,
      paymentDue,
      messageLang,
      id
    );

    return { success: true };
  });

  return tx();
}

function updateStatus(d = {}) {
  const db = getDb();
  const id = idOf(d);
  const newStatus = normalizeStatus(d.status);
  const userId = d.user_id ?? d.userId ?? null;
  const notes = cleanText(d.notes, 500);

  const tx = db.transaction(() => {
    const cur = db.prepare('SELECT * FROM repairs WHERE id = ?').get(id);
    if (!cur) throw new Error('طلب الصيانة غير موجود');
    if (cur.status === newStatus) return { success: true, unchanged: true };
    if (cur.status === 'delivered') throw new Error('لا يمكن تغيير حالة جهاز تم تسليمه');
    if (cur.status === 'cancelled') throw new Error('التذكرة ملغاة ولا يمكن تغيير حالتها');

    const deliveredAt = newStatus === 'delivered' ? new Date().toISOString() : cur.delivered_at;

    db.prepare(`
      UPDATE repairs SET
        status = ?, technician_notes = COALESCE(?, technician_notes),
        delivered_at = ?, updated_at = datetime('now','localtime')
      WHERE id = ?
    `).run(newStatus, notes, deliveredAt, id);

    db.prepare(`
      INSERT INTO repair_status_log (repair_id, old_status, new_status, notes, user_id)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, cur.status, newStatus, notes, userId);

    const advance = Number(cur.advance_paid) || 0;
    const total = Number(cur.total_cost) || 0;

    if (newStatus === 'delivered') {
      const remaining = Math.max(round2(total - advance), 0);
      const collected = (d.collected_amount === undefined || d.collected_amount === '')
        ? remaining : money(d.collected_amount, 'المبلغ المحصّل');
      if (collected > 0) {
        addCash(db, {
          direction: 'in', type: 'sale', amount: collected,
          reason: `استلام تكلفة صيانة تذكرة ${cur.ticket_number}`,
          refId: id, refType: 'repair_delivery', userId
        });
      }
    }

    // Cancelling returns the advance that was actually recorded in the cash register
    // (imported tickets may show an advance that never went through this register).
    const refundable = newStatus === 'cancelled' ? Math.min(advance, recordedAdvance(db, id)) : 0;
    if (refundable > 0) {
      addCash(db, {
        direction: 'out', type: 'withdrawal', amount: refundable,
        reason: `إرجاع عربون عند إلغاء تذكرة ${cur.ticket_number}`,
        refId: id, refType: 'repair_cancel', userId
      });
    }

    return { success: true };
  });

  return tx();
}

function deleteRepair(arg) {
  const db = getDb();
  const id = idOf(arg);

  const tx = db.transaction(() => {
    const cur = db.prepare('SELECT * FROM repairs WHERE id = ?').get(id);
    if (!cur) throw new Error('طلب الصيانة غير موجود');
    if (cur.status === 'delivered') {
      throw new Error('لا يمكن حذف تذكرة مسلّمة، لأن ذلك يُخلّ بالسجل المالي');
    }
    if (recordedAdvance(db, id) > 0 && cur.status !== 'cancelled') {
      throw new Error('لا يمكن حذف تذكرة عليها عربون، ألغِ التذكرة أولاً');
    }

    db.prepare('DELETE FROM repair_status_log WHERE repair_id = ?').run(id);
    db.prepare('DELETE FROM repair_parts WHERE repair_id = ?').run(id);
    db.prepare('DELETE FROM repairs WHERE id = ?').run(id);
    return { success: true };
  });

  return tx();
}

// Records that the customer was notified through an external channel (e.g. WhatsApp sent from the app).
function markNotified(d = {}) {
  const db = getDb();
  const id = idOf(d);
  const channel = cleanText(d.channel, 30) || 'whatsapp';
  const userId = d.userId ?? d.user_id ?? null;

  const tx = db.transaction(() => {
    const cur = db.prepare('SELECT status FROM repairs WHERE id = ?').get(id);
    if (!cur) throw new Error('طلب الصيانة غير موجود');

    db.prepare("UPDATE repairs SET sms_sent = 1, updated_at = datetime('now','localtime') WHERE id = ?").run(id);
    db.prepare(`
      INSERT INTO repair_status_log (repair_id, old_status, new_status, notes, user_id)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, cur.status, cur.status, `تم إشعار الزبون عبر ${channel}`, userId);
    return { success: true };
  });

  return tx();
}

async function sendSMS(d = {}) {
  try {
    const db = getDb();
    const id = idOf(d);

    const repair = db.prepare(`
      SELECT r.*, c.full_name AS customer_name, c.phone AS customer_phone
      FROM repairs r
      LEFT JOIN customers c ON r.customer_id = c.id
      WHERE r.id = ?
    `).get(id);
    if (!repair) throw new Error('طلب الصيانة غير موجود');

    const phone = cleanText(d.phone, 30) || repair.customer_phone;
    if (!phone) throw new Error('لا يوجد رقم هاتف مسجل لهذا الزبون');

    const message = cleanText(d.message, 1000);
    if (!message) throw new Error('نص الرسالة فارغ');

    const smsService = require('../services/smsService');
    const sendResult = await smsService.send({ phone, message, provider: d.provider });

    db.transaction(() => {
      db.prepare("UPDATE repairs SET sms_sent = 1, updated_at = datetime('now','localtime') WHERE id = ?").run(id);
      db.prepare(`
        INSERT INTO repair_status_log (repair_id, old_status, new_status, notes, user_id)
        VALUES (?, ?, ?, ?, ?)
      `).run(id, repair.status, repair.status, 'تم إرسال رسالة SMS للزبون', d.userId ?? d.user_id ?? null);
    })();

    return {
      success: true,
      message: sendResult.message,
      provider: sendResult.provider,
      phone,
      text: message,
      customerName: repair.customer_name,
      ticketNumber: repair.ticket_number
    };
  } catch (err) {
    console.error('sendSMS error:', err);
    return { success: false, message: err.message };
  }
}

// Kept as a thin wrapper so the UI can call it without losing `this`.
function printTicket(arg) {
  return getRepair(arg);
}

const repairController = {
  getRepairs,
  getRepair,
  createRepair,
  updateRepair,
  updateStatus,
  deleteRepair,
  markNotified,
  sendSMS,
  printTicket,
  getHistory,
  normalizeStatus
};

module.exports = repairController;