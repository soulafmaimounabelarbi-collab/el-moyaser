const { getDb } = require('../../database/db');

// ─── Constants & validation ───────────────────────────────────────────────────
const MAX_AMOUNT = 1000000000;
const ALLOWED_METHODS = new Set(['cash', 'card', 'bank', 'check']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const toAmount = (v) => {
  const n = round2(Number(v));
  if (!Number.isFinite(n) || n <= 0 || n > MAX_AMOUNT) {
    throw new Error('المبلغ غير صالح');
  }
  return n;
};

const toId = (v, label) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${label} غير صالح`);
  return n;
};

const toDate = (v) => {
  if (!v) return null;
  const s = String(v).slice(0, 10);
  if (!DATE_RE.test(s)) throw new Error('تاريخ الاستحقاق غير صالح');
  return s;
};

const toMethod = (v) => {
  const m = String(v || 'cash');
  if (!ALLOWED_METHODS.has(m)) throw new Error('طريقة الدفع غير مدعومة');
  return m;
};

const cleanText = (v, max = 500) => {
  const s = String(v ?? '').trim();
  if (s.length > max) throw new Error(`النص أطول من ${max} حرف`);
  return s || null;
};

// ─── Table configuration (only these constants are interpolated into SQL) ───
const CUSTOMER = {
  kind: 'customer',
  debts: 'customer_debts',
  payments: 'debt_payments',
  person: 'customers',
  personCol: 'customer_id',
};
const SUPPLIER = {
  kind: 'supplier',
  debts: 'supplier_debts',
  payments: 'supplier_debt_payments',
  person: 'suppliers',
  personCol: 'supplier_id',
};

const configFor = (type) => {
  if (type === 'customer') return CUSTOMER;
  if (type === 'supplier') return SUPPLIER;
  throw new Error('نوع الدين غير صالح');
};

// Keeps customers.total_debt / suppliers.total_debt in sync with the debt rows.
const syncPersonTotal = (db, cfg, personId) => {
  db.prepare(`
    UPDATE ${cfg.person}
    SET total_debt = (
      SELECT COALESCE(SUM(remaining_amount), 0)
      FROM ${cfg.debts}
      WHERE ${cfg.personCol} = ?
    )
    WHERE id = ?
  `).run(personId, personId);
};

// Appends a cash register row with a correct running balance.
const cashAppend = (db, { type, signedAmount, reason, refId, refType, userId }) => {
  const last = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
  const prev = last ? Number(last.balance_after) : 0;
  db.prepare(`
    INSERT INTO cash_register
      (transaction_type, amount, balance_after, reason, reference_id, reference_type, user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(type, signedAmount, round2(prev + signedAmount), reason, refId, refType, userId);
};

const fail = (label, err) => {
  console.error(`debtController.${label} error:`, err);
  throw err;
};

// ─── Controller ───────────────────────────────────────────────────────────────
const debtController = {
  // ─── Debts (read) ─────────────────────────────────────────────────────────
  getCustomerDebts(params = {}) {
    try {
      const db = getDb();
      let sql = `
        SELECT cd.*, c.full_name AS customer_name, c.phone AS customer_phone, s.invoice_number
        FROM customer_debts cd
        JOIN customers c ON cd.customer_id = c.id
        LEFT JOIN sales s ON cd.sale_id = s.id
        WHERE 1=1
      `;
      const args = [];
      if (params.id) { sql += ' AND cd.id = ?'; args.push(toId(params.id, 'سجل الدين')); }
      if (params.customer_id) { sql += ' AND cd.customer_id = ?'; args.push(toId(params.customer_id, 'الزبون')); }
      if (params.status) { sql += ' AND cd.status = ?'; args.push(String(params.status)); }
      sql += ' ORDER BY cd.remaining_amount > 0 DESC, cd.id DESC';
      return db.prepare(sql).all(...args);
    } catch (err) { return fail('getCustomerDebts', err); }
  },

  getSupplierDebts(params = {}) {
    try {
      const db = getDb();
      let sql = `
        SELECT sd.*, s.company_name AS supplier_name, s.phone AS supplier_phone, p.invoice_number
        FROM supplier_debts sd
        JOIN suppliers s ON sd.supplier_id = s.id
        LEFT JOIN purchases p ON sd.purchase_id = p.id
        WHERE 1=1
      `;
      const args = [];
      if (params.id) { sql += ' AND sd.id = ?'; args.push(toId(params.id, 'سجل الدين')); }
      if (params.supplier_id) { sql += ' AND sd.supplier_id = ?'; args.push(toId(params.supplier_id, 'المورد')); }
      if (params.status) { sql += ' AND sd.status = ?'; args.push(String(params.status)); }
      sql += ' ORDER BY sd.remaining_amount > 0 DESC, sd.id DESC';
      return db.prepare(sql).all(...args);
    } catch (err) { return fail('getSupplierDebts', err); }
  },

  getDebtPayments({ debtId, type }) {
    try {
      const db = getDb();
      const cfg = configFor(type);
      return db.prepare(`
        SELECT p.*, u.full_name AS user_name
        FROM ${cfg.payments} p
        LEFT JOIN users u ON p.user_id = u.id
        WHERE p.debt_id = ?
        ORDER BY p.id ASC
      `).all(toId(debtId, 'سجل الدين'));
    } catch (err) { return fail('getDebtPayments', err); }
  },

  // ─── Suppliers ────────────────────────────────────────────────────────────
  getSuppliers(params = {}) {
    try {
      const db = getDb();
      let sql = `
        SELECT s.*,
          COALESCE((SELECT SUM(remaining_amount) FROM supplier_debts
                    WHERE supplier_id = s.id AND remaining_amount > 0), 0) AS total_debt,
          COALESCE((SELECT COUNT(*) FROM supplier_debts WHERE supplier_id = s.id), 0) AS debts_count
        FROM suppliers s
        WHERE 1=1
      `;
      const args = [];
      if (params.search) {
        sql += ' AND (s.company_name LIKE ? OR s.contact_name LIKE ? OR s.phone LIKE ? OR s.email LIKE ?)';
        const q = `%${String(params.search).slice(0, 100)}%`;
        args.push(q, q, q, q);
      }
      sql += ' ORDER BY s.company_name ASC';
      return db.prepare(sql).all(...args);
    } catch (err) { return fail('getSuppliers', err); }
  },

  addSupplier(d) {
    try {
      const db = getDb();
      const companyName = cleanText(d.company_name, 200);
      if (!companyName) throw new Error('اسم المورد أو الشركة مطلوب');

      // If id is provided, delegate to updateSupplier for backward compatibility
      if (d.id) {
        return this.updateSupplier(d);
      }

      const initDebt = d.initial_debt ? toAmount(d.initial_debt) : 0;
      const dueDate = toDate(d.due_date);

      const fields = [
        companyName,
        cleanText(d.contact_name, 200),
        cleanText(d.phone, 50),
        cleanText(d.email, 200),
        cleanText(d.address, 300),
        cleanText(d.notes, 1000),
      ];

      const tx = db.transaction(() => {
        const res = db.prepare(`
          INSERT INTO suppliers (company_name, contact_name, phone, email, address, notes)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(...fields);
        const newId = Number(res.lastInsertRowid);

        if (initDebt > 0) {
          db.prepare(`
            INSERT INTO supplier_debts
              (supplier_id, amount, paid_amount, remaining_amount, status, due_date, notes)
            VALUES (?, ?, 0, ?, 'pending', ?, ?)
          `).run(newId, initDebt, initDebt, dueDate, 'رصيد افتتاحي سابق للمورد');
          syncPersonTotal(db, SUPPLIER, newId);
        }
        return { success: true, id: newId };
      });

      return tx();
    } catch (err) { return fail('addSupplier', err); }
  },

  updateSupplier(d) {
    try {
      const db = getDb();
      const id = toId(d.id, 'المورد');
      const companyName = cleanText(d.company_name, 200);
      if (!companyName) throw new Error('اسم المورد أو الشركة مطلوب');

      if (d.initial_debt && Number(d.initial_debt) > 0) {
        throw new Error('لا يمكن إضافة رصيد افتتاحي عند تعديل مورد موجود. استخدم إضافة دين مورد.');
      }

      const fields = [
        companyName,
        cleanText(d.contact_name, 200),
        cleanText(d.phone, 50),
        cleanText(d.email, 200),
        cleanText(d.address, 300),
        cleanText(d.notes, 1000),
      ];

      const tx = db.transaction(() => {
        const exists = db.prepare('SELECT id FROM suppliers WHERE id = ?').get(id);
        if (!exists) throw new Error('المورد غير موجود');

        db.prepare(`
          UPDATE suppliers
          SET company_name=?, contact_name=?, phone=?, email=?, address=?, notes=?
          WHERE id=?
        `).run(...fields, id);
        return { success: true, id };
      });

      return tx();
    } catch (err) { return fail('updateSupplier', err); }
  },

  deleteSupplier(id) {
    try {
      const db = getDb();
      const sId = toId(typeof id === 'object' && id !== null ? id.id : id, 'المورد');

      const tx = db.transaction(() => {
        const debtsCount = db.prepare('SELECT COUNT(*) AS cnt FROM supplier_debts WHERE supplier_id = ?').get(sId).cnt;
        if (debtsCount > 0) {
          throw new Error('لا يمكن حذف المورد لوجود سجلات ديون مسجلة باسمه. يرجى تسوية أو حذف الديون أولاً.');
        }
        const purchasesCount = db.prepare('SELECT COUNT(*) AS cnt FROM purchases WHERE supplier_id = ?').get(sId).cnt;
        if (purchasesCount > 0) {
          throw new Error('لا يمكن حذف المورد لوجود فواتير مشتريات مرتبطة به.');
        }
        db.prepare('DELETE FROM suppliers WHERE id = ?').run(sId);
        return { success: true };
      });

      return tx();
    } catch (err) { return fail('deleteSupplier', err); }
  },

  // ─── Create a debt without a sale or purchase ─────────────────────────────
  addManualDebt(d) {
    try {
      const db = getDb();
      const cfg = configFor(d.type || d.person_type);
      const isCust = cfg === CUSTOMER;
      const personKey = isCust ? 'customer_id' : 'supplier_id';
      const personLabel = isCust ? 'الزبون' : 'المورد';

      const personId = toId(d[personKey] ?? d.person_id, personLabel);
      const amount = toAmount(d.amount);
      const dueDate = toDate(d.due_date);
      const notes = cleanText(d.notes, 500);

      const tx = db.transaction(() => {
        const person = db.prepare(`SELECT id FROM ${cfg.person} WHERE id = ?`).get(personId);
        if (!person) throw new Error(`${personLabel} غير موجود`);

        const res = db.prepare(`
          INSERT INTO ${cfg.debts}
            (${cfg.personCol}, amount, paid_amount, remaining_amount, due_date, status, notes)
          VALUES (?, ?, 0, ?, ?, 'pending', ?)
        `).run(personId, amount, amount, dueDate, notes);

        syncPersonTotal(db, cfg, personId);
        return { success: true, id: Number(res.lastInsertRowid) };
      });

      return tx();
    } catch (err) { return fail('addManualDebt', err); }
  },

  // ─── Update amount, due date, notes ───────────────────────────────────────
  updateDebt(d) {
    try {
      const db = getDb();
      const cfg = configFor(d.type);
      const id = toId(d.id, 'سجل الدين');
      const amount = toAmount(d.amount);
      const dueDate = toDate(d.due_date);
      const notes = cleanText(d.notes, 500);

      const tx = db.transaction(() => {
        const existing = db.prepare(`SELECT * FROM ${cfg.debts} WHERE id = ?`).get(id);
        if (!existing) throw new Error('سجل الدين غير موجود');

        const paid = round2(existing.paid_amount);
        if (amount < paid) {
          throw new Error(`المبلغ الجديد أقل من المبلغ المدفوع (${paid.toFixed(2)})`);
        }

        const remaining = round2(amount - paid);
        const status = remaining <= 0 ? 'paid' : paid > 0 ? 'partial' : 'pending';

        db.prepare(`
          UPDATE ${cfg.debts}
          SET amount=?, remaining_amount=?, status=?, due_date=?, notes=?
          WHERE id=?
        `).run(amount, remaining, status, dueDate, notes, id);

        syncPersonTotal(db, cfg, existing[cfg.personCol]);
        return { success: true };
      });

      return tx();
    } catch (err) { return fail('updateDebt', err); }
  },

  // ─── Record a payment ─────────────────────────────────────────────────────
  addPayment(d) {
    try {
      const db = getDb();
      const debtId = toId(d.debt_id ?? d.debtId ?? d.id, 'سجل الدين');

      const type = d.type || d.debt_type;
      if (type !== 'customer' && type !== 'supplier') {
        throw new Error('نوع الدين مطلوب');
      }

      const cfg = configFor(type);
      const amount = toAmount(d.amount);
      const method = toMethod(d.payment_method);
      const rawUserId = d.userId ?? d.user_id ?? null;
      let validUserId = null;
      if (rawUserId) {
        try {
          const u = db.prepare('SELECT id FROM users WHERE id = ?').get(rawUserId);
          if (u) validUserId = u.id;
        } catch (_) {}
      }
      const notes = cleanText(d.notes, 500);

      const tx = db.transaction(() => {
        // Re-read inside the transaction so the check uses current data.
        const debt = db.prepare(`SELECT * FROM ${cfg.debts} WHERE id = ?`).get(debtId);
        if (!debt) throw new Error('سجل الدين غير موجود');

        const remaining = round2(debt.amount - debt.paid_amount);
        if (remaining <= 0) throw new Error('هذا الدين مسدّد بالكامل');
        if (amount > remaining) {
          throw new Error(`المبلغ أكبر من المتبقي (${remaining.toFixed(2)})`);
        }

        const newPaid = round2(debt.paid_amount + amount);
        const newRemaining = round2(debt.amount - newPaid);
        const status = newRemaining <= 0 ? 'paid' : 'partial';
        const personId = debt[cfg.personCol];

        db.prepare(`
          UPDATE ${cfg.debts} SET paid_amount=?, remaining_amount=?, status=? WHERE id=?
        `).run(newPaid, newRemaining, status, debtId);

        db.prepare(`
          INSERT INTO ${cfg.payments} (debt_id, amount, payment_method, user_id, notes)
          VALUES (?, ?, ?, ?, ?)
        `).run(debtId, amount, method, validUserId, notes);

        syncPersonTotal(db, cfg, personId);

        if (cfg === CUSTOMER) {
          cashAppend(db, {
            type: 'deposit',
            signedAmount: amount,
            reason: `تسديد دين زبون #${personId}`,
            refId: debtId,
            refType: 'debt_payment',
            userId: validUserId,
          });
        } else {
          cashAppend(db, {
            type: 'withdrawal',
            signedAmount: -amount,
            reason: `تسديد دين مورد #${personId}`,
            refId: debtId,
            refType: 'supplier_debt_payment',
            userId: validUserId,
          });
        }

        return { success: true, remaining: newRemaining };
      });

      return tx();
    } catch (err) { return fail('addPayment', err); }
  },

  // ─── Statements ───────────────────────────────────────────────────────────
  getCustomerStatement({ customerId }) {
    try {
      const db = getDb();
      const id = toId(customerId, 'الزبون');
      const debts = db.prepare(`
        SELECT cd.*, s.invoice_number
        FROM customer_debts cd
        LEFT JOIN sales s ON cd.sale_id = s.id
        WHERE cd.customer_id = ?
        ORDER BY cd.id DESC
      `).all(id);
      const t = db.prepare(`
        SELECT COALESCE(SUM(amount),0) AS totalDebt,
               COALESCE(SUM(paid_amount),0) AS totalPaid,
               COALESCE(SUM(remaining_amount),0) AS totalRemaining
        FROM customer_debts WHERE customer_id = ?
      `).get(id);
      return {
        totalDebt: round2(t.totalDebt),
        totalPaid: round2(t.totalPaid),
        totalRemaining: round2(t.totalRemaining),
        debts,
      };
    } catch (err) { return fail('getCustomerStatement', err); }
  },

  getSupplierStatement({ supplierId }) {
    try {
      const db = getDb();
      const id = toId(supplierId, 'المورد');
      const debts = db.prepare(`
        SELECT sd.*, p.invoice_number,
          (SELECT COUNT(*) FROM supplier_debt_payments WHERE debt_id = sd.id) AS payments_count
        FROM supplier_debts sd
        LEFT JOIN purchases p ON sd.purchase_id = p.id
        WHERE sd.supplier_id = ?
        ORDER BY sd.id DESC
      `).all(id);
      const t = db.prepare(`
        SELECT COALESCE(SUM(amount),0) AS totalDebt,
               COALESCE(SUM(paid_amount),0) AS totalPaid,
               COALESCE(SUM(remaining_amount),0) AS totalRemaining
        FROM supplier_debts WHERE supplier_id = ?
      `).get(id);
      const products = db.prepare(`
        SELECT p.*, c.name_ar AS category_name_ar, c.name_fr AS category_name_fr,
               c.name_en AS category_name_en
        FROM products p
        LEFT JOIN categories c ON p.category_id = c.id
        WHERE p.supplier_id = ?
        ORDER BY p.id DESC
      `).all(id);
      const purchases = db.prepare(`
        SELECT * FROM purchases WHERE supplier_id = ? ORDER BY id DESC LIMIT 50
      `).all(id);
      return {
        totalDebt: round2(t.totalDebt),
        totalPaid: round2(t.totalPaid),
        totalRemaining: round2(t.totalRemaining),
        debts,
        products,
        purchases,
      };
    } catch (err) { return fail('getSupplierStatement', err); }
  },

  // Full details of one supply invoice: header, line items, linked debt
  getPurchaseDetails({ purchaseId }) {
    try {
      const db = getDb();
      const id = toId(purchaseId, 'رقم الفاتورة');
      const purchase = db.prepare(`
        SELECT pu.*, s.company_name AS supplier_name, s.phone AS supplier_phone,
               u.full_name AS user_name, u.username AS user_username
        FROM purchases pu
        LEFT JOIN suppliers s ON pu.supplier_id = s.id
        LEFT JOIN users u ON pu.user_id = u.id
        WHERE pu.id = ?
      `).get(id);
      if (!purchase) throw new Error('الفاتورة غير موجودة');

      const items = db.prepare(`
        SELECT pi.*, p.name_ar, p.barcode, p.unit, p.selling_price, p.quantity AS current_stock
        FROM purchase_items pi
        LEFT JOIN products p ON pi.product_id = p.id
        WHERE pi.purchase_id = ?
        ORDER BY pi.id ASC
      `).all(id);

      const debt = db.prepare(`
        SELECT id, amount, paid_amount, remaining_amount, status, due_date
        FROM supplier_debts WHERE purchase_id = ? ORDER BY id DESC LIMIT 1
      `).get(id) || null;

      const itemsTotal = round2(items.reduce((s, it) => s + (Number(it.subtotal) || 0), 0));
      const totalQty = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
      return { purchase, items, debt, itemsTotal, totalQty };
    } catch (err) { return fail('getPurchaseDetails', err); }
  },
};

module.exports = debtController;