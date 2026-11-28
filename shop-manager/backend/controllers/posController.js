const { getDb } = require('../../database/db');
const { normalizeLanguage } = require('../i18n/customerMessages');
// Invoice/return numbers carry this device's code so two devices never issue the same number
const { nextDocNumber } = require('../core/numbering');

// Upper bound for any single money value. Prevents typos (e.g. a 13-digit price)
// from being saved and corrupting the cash register's running balance.
const MAX_AMOUNT = 1000000000; // same limit as debtController

const checkAmount = (value, label) => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n < 0) throw new Error(`قيمة غير صالحة: ${label}`);
  if (n > MAX_AMOUNT) throw new Error(`القيمة كبيرة جداً (${label}). الحد الأقصى ${MAX_AMOUNT}`);
  return n;
};

const posController = {
  getSales(params = {}) {
    try {
      const db = getDb();
      let sql = `
        SELECT s.*, c.full_name as customer_name, c.phone as customer_phone, u.full_name as user_name
        FROM sales s
        LEFT JOIN customers c ON s.customer_id = c.id
        LEFT JOIN users u ON s.user_id = u.id
        WHERE 1=1
      `;
      const args = [];
      if (params.customer_id) {
        sql += ' AND s.customer_id = ?';
        args.push(params.customer_id);
      }
      if (params.fromDate) {
        sql += " AND date(s.created_at, 'localtime') >= date(?)";
        args.push(params.fromDate);
      }
      if (params.toDate) {
        sql += " AND date(s.created_at, 'localtime') <= date(?)";
        args.push(params.toDate);
      }

      sql += ' ORDER BY s.id DESC LIMIT ?';
      args.push(params.limit || 100);

      return db.prepare(sql).all(...args);
    } catch (err) {
      console.error('getSales error:', err);
      return [];
    }
  },

  getSale({ id }) {
    try {
      const db = getDb();
      const sale = db.prepare(`
        SELECT s.*, c.full_name as customer_name, c.phone as customer_phone, u.full_name as user_name
        FROM sales s
        LEFT JOIN customers c ON s.customer_id = c.id
        LEFT JOIN users u ON s.user_id = u.id
        WHERE s.id = ?
      `).get(id);

      if (!sale) return null;

      if (sale.payment_status === 'pending' || (sale.notes && sale.notes.includes('بيع معلق'))) {
        sale.is_pending_sale = 1;
      }

      sale.items = db.prepare(`
        SELECT si.*, 
               COALESCE(si.product_name, p.name_ar, 'منتج مخصص') as name_ar,
               p.name_fr, p.barcode, p.unit
        FROM sale_items si
        LEFT JOIN products p ON si.product_id = p.id
        WHERE si.sale_id = ?
      `).all(id);

      return sale;
    } catch (err) {
      console.error('getSale error:', err);
      return null;
    }
  },

  createSale(d) {
    const db = getDb();
    const invoiceNumber = nextDocNumber(db, 'sale');

    // Validate money values before touching the database
    checkAmount(d.total_amount, 'المجموع');
    checkAmount(d.discount_amount, 'الخصم');
    checkAmount(d.tax_amount, 'الضريبة');
    checkAmount(d.final_amount, 'المبلغ النهائي');
    checkAmount(d.paid_amount, 'المبلغ المدفوع');
    for (const item of (d.items || [])) {
      const q = Number(item.quantity);
      if (!Number.isFinite(q) || q <= 0) throw new Error('كمية غير صالحة في أحد البنود');
      checkAmount(item.unit_price, 'سعر الوحدة');
      if (item.subtotal !== undefined && item.subtotal !== null) checkAmount(item.subtotal, 'مجموع البند');
    }

    const tx = db.transaction(() => {
      // 1. Insert sale
      const insertSale = db.prepare(`
        INSERT INTO sales (
          invoice_number, customer_id, total_amount, discount_amount, tax_amount,
          final_amount, paid_amount, payment_method, payment_status, notes, user_id
        ) VALUES (
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?
        )
      `);

      const rawMethod = String(d.payment_method || d.payment_type || 'cash').toLowerCase().trim();
      const isPending = rawMethod === 'pending' || Boolean(d.is_pending_sale) || (d.notes && String(d.notes).includes('بيع معلق'));
      const paymentMethod = ['cash', 'card', 'credit'].includes(rawMethod) ? rawMethod : (isPending ? 'credit' : 'cash');
      // When the caller doesn't send a status, derive it from the amounts instead of assuming 'paid'
      const finalAmt = Number(d.final_amount) || 0;
      const paidAmt = Number(d.paid_amount) || 0;
      const derivedStatus = paidAmt >= finalAmt ? 'paid' : (paidAmt > 0 ? 'partial' : 'pending');
      const paymentStatus = isPending ? 'pending' : (['paid', 'partial', 'pending'].includes(d.payment_status) ? d.payment_status : derivedStatus);
      let saleNotes = d.notes || null;
      if (isPending && (!saleNotes || !String(saleNotes).includes('بيع معلق'))) {
        saleNotes = (saleNotes ? `${saleNotes} - [بيع معلق]` : 'بيع معلق (اتفاق مع المحل)');
      }

      const res = insertSale.run(
        invoiceNumber,
        d.customer_id || null,
        d.total_amount || 0,
        d.discount_amount || 0,
        d.tax_amount || 0,
        d.final_amount || 0,
        d.paid_amount || 0,
        paymentMethod,
        paymentStatus,
        saleNotes,
        d.user_id || null
      );
      const saleId = res.lastInsertRowid;

      // 2. Insert items and decrement stock
      const insertItem = db.prepare(`
        INSERT INTO sale_items (sale_id, product_id, product_name, quantity, unit_price, discount_percent, subtotal)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      const updateStock = db.prepare(`
        UPDATE products SET quantity = quantity - ? WHERE id = ?
      `);
      const logMovement = db.prepare(`
        INSERT INTO inventory_movements (product_id, movement_type, quantity, reason, reference_id, reference_type, unit_price, user_id, customer_id)
        VALUES (?, 'out', ?, ?, ?, 'sale', ?, ?, ?)
      `);

      for (const item of (d.items || [])) {
        const itemQty = parseFloat(item.quantity) || 0;
        const itemPrice = parseFloat(item.unit_price) || 0;
        const itemDiscount = parseFloat(item.discount_percent) || 0;
        const itemSubtotal = item.subtotal !== undefined && item.subtotal !== null
          ? parseFloat(item.subtotal)
          : (itemQty * itemPrice * (1 - itemDiscount / 100));

        let productId = item.product_id ? parseInt(item.product_id) : null;
        const prodName = (item.product_name || item.name_ar || '').trim();

        // If product_id is missing, search existing products by name or barcode
        if (!productId && prodName) {
          const found = db.prepare('SELECT id FROM products WHERE LOWER(TRIM(name_ar)) = LOWER(TRIM(?)) OR barcode = ?').get(prodName, prodName);
          if (found) {
            productId = found.id;
          } else {
            // Auto-create product in inventory (المخزون)
            try {
              const resProd = db.prepare(`
                INSERT INTO products (name_ar, purchase_price, selling_price, quantity, min_quantity, unit, status)
                VALUES (?, ?, ?, 0, 1, 'قطعة', 'available')
              `).run(prodName, Math.round(itemPrice * 0.8 * 100) / 100, itemPrice);
              productId = resProd.lastInsertRowid;
            } catch (err) {
              console.warn('Auto create product error:', err.message);
            }
          }
        }

        insertItem.run(
          saleId,
          productId,
          prodName || 'بند يدوي',
          itemQty,
          itemPrice,
          itemDiscount,
          itemSubtotal
        );
        if (productId) {
          updateStock.run(itemQty, productId);
          logMovement.run(
            productId,
            itemQty,
            `فاتورة مبيعات ${invoiceNumber}`,
            saleId,
            itemPrice,
            d.user_id || null,
            d.customer_id || null
          );
        }
      }

      // 3. Record in Cash Register if cash or credit with advance payment
      const cashReceived = (paymentMethod === 'cash' || paymentMethod === 'credit')
        ? Math.min(Number(d.paid_amount) || 0, Number(d.final_amount) || 0)
        : 0;

      if (cashReceived > 0) {
        const lastTx = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
        const prevBal = lastTx ? lastTx.balance_after : 0;
        const newBal = prevBal + cashReceived;

        db.prepare(`
          INSERT INTO cash_register (transaction_type, amount, balance_after, reason, reference_id, reference_type, user_id)
          VALUES ('sale', ?, ?, ?, ?, 'sale', ?)
        `).run(
          cashReceived,
          newBal,
          isPending
            ? `دفعة بيع معلق فاتورة ${invoiceNumber}`
            : (paymentMethod === 'credit'
              ? `دفعة مقدمة مبيعات آجل فاتورة ${invoiceNumber}`
              : `مبيعات فاتورة ${invoiceNumber}`),
          saleId,
          d.user_id || null
        );
      }

      // 4. Handle Debts if remaining > 0
      const remaining = Math.max(0, (Number(d.final_amount) || 0) - (Number(d.paid_amount) || 0));
      if (remaining > 0 && d.customer_id) {
        db.prepare(`
          INSERT INTO customer_debts (customer_id, sale_id, amount, paid_amount, remaining_amount, status, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
          d.customer_id,
          saleId,
          d.final_amount,
          d.paid_amount || 0,
          remaining,
          (d.paid_amount || 0) > 0 ? 'partial' : 'pending',
          `دين عن فاتورة ${invoiceNumber}`
        );

        db.prepare(`
          UPDATE customers SET total_debt = total_debt + ? WHERE id = ?
        `).run(remaining, d.customer_id);
      }

      return saleId;
    });

    try {
      const saleId = tx();
      return this.getSale({ id: saleId });
    } catch (err) {
      console.error('createSale error:', err);
      throw err;
    }
  },

  cancelSale({ id, reason, user_id }) {
    const db = getDb();
    const tx = db.transaction(() => {
      const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(id);
      if (!sale) throw new Error('الفاتورة غير موجودة');
      if (sale.cancelled_at || (sale.notes && String(sale.notes).startsWith('ملغاة:'))) {
        throw new Error('هذه الفاتورة ملغاة مسبقاً');
      }

      // A sale with returns would be restocked/refunded twice; handle it through returns instead
      const returnsCount = db.prepare('SELECT COUNT(*) AS c FROM sale_returns WHERE sale_id = ?').get(id).c;
      if (returnsCount > 0) {
        throw new Error('لا يمكن إلغاء فاتورة عليها مرتجعات. استخدم الإرجاع للبنود المتبقية');
      }

      // Payments already collected on this sale's debt went into the cash register separately
      const debtRow = db.prepare('SELECT id FROM customer_debts WHERE sale_id = ?').get(id);
      if (debtRow) {
        const paymentsCount = db.prepare('SELECT COUNT(*) AS c FROM debt_payments WHERE debt_id = ?').get(debtRow.id).c;
        if (paymentsCount > 0) {
          throw new Error('لا يمكن إلغاء الفاتورة لوجود تسديدات مسجلة على دينها');
        }
      }

      // Revert stock (only for inventory products)
      const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(id);
      for (const item of items) {
        if (item.product_id) {
          db.prepare('UPDATE products SET quantity = quantity + ? WHERE id = ?').run(item.quantity, item.product_id);
          db.prepare(`
            INSERT INTO inventory_movements (product_id, movement_type, quantity, reason, reference_id, reference_type, unit_price, user_id, customer_id)
            VALUES (?, 'in', ?, ?, ?, 'sale_cancel', ?, ?, ?)
          `).run(item.product_id, item.quantity, `إلغاء فاتورة ${sale.invoice_number}`, sale.id, item.unit_price, user_id || null, sale.customer_id || null);
        }
      }

      // Revert exactly the cash that this sale put into the register
      const cashIn = db.prepare(`
        SELECT COALESCE(SUM(amount), 0) AS total
        FROM cash_register
        WHERE reference_type = 'sale' AND reference_id = ? AND transaction_type = 'sale'
      `).get(sale.id).total;
      if (cashIn > 0) {
        const lastTx = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
        const prevBal = lastTx ? lastTx.balance_after : 0;
        const newBal = prevBal - cashIn;

        db.prepare(`
          INSERT INTO cash_register (transaction_type, amount, balance_after, reason, reference_id, reference_type, user_id)
          VALUES ('refund', ?, ?, ?, ?, 'sale_cancel', ?)
        `).run(
          -cashIn,
          newBal,
          `استرجاع إلغاء فاتورة ${sale.invoice_number}`,
          sale.id,
          user_id || null
        );
      }

      // Revert customer debt if any
      const debt = db.prepare('SELECT * FROM customer_debts WHERE sale_id = ?').get(id);
      if (debt) {
        db.prepare('UPDATE customers SET total_debt = total_debt - ? WHERE id = ?').run(debt.remaining_amount, debt.customer_id);
        db.prepare('DELETE FROM customer_debts WHERE id = ?').run(debt.id);
      }

      db.prepare("UPDATE sales SET payment_status = 'pending', cancelled_at = CURRENT_TIMESTAMP, notes = ? WHERE id = ?").run(
        `ملغاة: ${reason || 'تم الإلغاء'}`,
        id
      );

      return { success: true };
    });

    try {
      return tx();
    } catch (err) {
      console.error('cancelSale error:', err);
      throw err;
    }
  },

  printReceipt({ id }) {
    return this.getSale({ id });
  },

  getCustomers(params = {}) {
    try {
      const db = getDb();
      let sql = 'SELECT * FROM customers WHERE 1=1';
      const args = [];
      if (params.search) {
        sql += ' AND (full_name LIKE ? OR phone LIKE ? OR email LIKE ?)';
        const q = `%${params.search}%`;
        args.push(q, q, q);
      }
      sql += ' ORDER BY full_name ASC';
      return db.prepare(sql).all(...args);
    } catch (err) {
      console.error('getCustomers error:', err);
      return [];
    }
  },

  addCustomer(d) {
    try {
      const db = getDb();
      if (d._delete && d.id) {
        const custId = Number(d.id);
        // Sales, payments and stock movements are append-only history shared with every device:
        // a customer that appears in them is kept (their statement must stay complete).
        const used = db.prepare(`
          SELECT
            (SELECT COUNT(*) FROM sales WHERE customer_id = @id) +
            (SELECT COUNT(*) FROM sale_returns WHERE customer_id = @id) +
            (SELECT COUNT(*) FROM customer_debts WHERE customer_id = @id) +
            (SELECT COUNT(*) FROM inventory_movements WHERE customer_id = @id) +
            (SELECT COUNT(*) FROM repairs WHERE customer_id = @id) +
            (SELECT COUNT(*) FROM exchanges WHERE customer_id = @id) AS n
        `).get({ id: custId }).n;
        if (used > 0) {
          throw new Error('لا يمكن حذف هذا الزبون لأن له فواتير أو ديون أو تذاكر صيانة مسجلة. السجل المالي لا يُحذف.');
        }
        db.prepare('DELETE FROM customers WHERE id = ?').run(custId);
        return { success: true };
      }

      const fullName = (d.full_name || d.name || '').trim();
      if (!fullName) throw new Error('اسم الزبون مطلوب');

      if (d.id) {
        db.prepare(`
          UPDATE customers SET
            full_name = ?, phone = ?, email = ?, address = ?, debt_limit = ?, notes = ?,
            message_language = ?, updated_at = datetime('now','localtime')
          WHERE id = ?
        `).run(
          fullName,
          d.phone || null,
          d.email || null,
          d.address || null,
          parseFloat(d.debt_limit) || 0,
          d.notes || null,
          d.message_language === undefined
            ? (db.prepare('SELECT message_language FROM customers WHERE id = ?').get(d.id)?.message_language ?? null)
            : normalizeLanguage(d.message_language),
          d.id
        );
        return { success: true, id: d.id };
      }

      const info = db.prepare(`
        INSERT INTO customers (full_name, phone, email, address, debt_limit, notes, message_language)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        fullName,
        d.phone || null,
        d.email || null,
        d.address || null,
        parseFloat(d.debt_limit) || 0,
        d.notes || null,
        normalizeLanguage(d.message_language)
      );
      return { success: true, id: info.lastInsertRowid };
    } catch (err) {
      console.error('addCustomer error:', err);
      throw err;
    }
  },

  searchProducts(params = {}) {
    try {
      const db = getDb();
      const q = `%${params.query || params.q || ''}%`;
      return db.prepare(`
        SELECT p.*, c.name_ar as category_name_ar
        FROM products p
        LEFT JOIN categories c ON p.category_id = c.id
        WHERE p.status != 'inactive' 
          AND (p.name_ar LIKE ? OR p.name_fr LIKE ? OR p.barcode LIKE ?)
        ORDER BY p.quantity > 0 DESC, p.name_ar ASC
        LIMIT 50
      `).all(q, q, q);
    } catch (err) {
      console.error('searchProducts error:', err);
      return [];
    }
  },

  getSaleForReturn({ invoice_number, id }) {
    try {
      const db = getDb();
      let sale = null;
      if (id) {
        sale = db.prepare(`
          SELECT s.*, c.full_name as customer_name, c.phone as customer_phone, u.full_name as user_name
          FROM sales s
          LEFT JOIN customers c ON s.customer_id = c.id
          LEFT JOIN users u ON s.user_id = u.id
          WHERE s.id = ?
        `).get(id);
      } else if (invoice_number) {
        sale = db.prepare(`
          SELECT s.*, c.full_name as customer_name, c.phone as customer_phone, u.full_name as user_name
          FROM sales s
          LEFT JOIN customers c ON s.customer_id = c.id
          LEFT JOIN users u ON s.user_id = u.id
          WHERE LOWER(TRIM(s.invoice_number)) = LOWER(TRIM(?))
        `).get(invoice_number);
      }

      if (!sale) return null;

      if (sale.payment_status === 'pending' || (sale.notes && sale.notes.includes('بيع معلق'))) {
        sale.is_pending_sale = 1;
      }

      // Get items with calculated returned quantities
      const items = db.prepare(`
        SELECT si.*, 
               COALESCE(si.product_name, p.name_ar, 'منتج مخصص') as name_ar,
               p.name_fr, p.barcode, p.unit, p.quantity as current_stock
        FROM sale_items si
        LEFT JOIN products p ON si.product_id = p.id
        WHERE si.sale_id = ?
      `).all(sale.id);

      for (const item of items) {
        const ret = db.prepare(`
          SELECT COALESCE(SUM(sri.quantity), 0) as returned_qty
          FROM sale_return_items sri
          WHERE sri.sale_item_id = ?
        `).get(item.id);
        item.returned_quantity = ret ? ret.returned_qty : 0;
        item.available_to_return = Math.max(0, item.quantity - item.returned_quantity);
      }

      sale.items = items;

      // Get previous returns for this sale
      sale.returns = db.prepare(`
        SELECT sr.*, u.full_name as user_name
        FROM sale_returns sr
        LEFT JOIN users u ON sr.user_id = u.id
        WHERE sr.sale_id = ?
        ORDER BY sr.id DESC
      `).all(sale.id);

      return sale;
    } catch (err) {
      console.error('getSaleForReturn error:', err);
      throw err;
    }
  },

  createSaleReturn(d) {
    const db = getDb();
    const tx = db.transaction(() => {
      const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(d.sale_id);
      if (!sale) throw new Error('فاتورة البيع غير موجودة');
      if (sale.cancelled_at || (sale.notes && String(sale.notes).startsWith('ملغاة:'))) {
        throw new Error('لا يمكن إرجاع بضاعة من فاتورة ملغاة');
      }

      const itemsToReturn = (d.items || []).filter(item => Number(item.quantity) > 0);
      if (itemsToReturn.length === 0) {
        throw new Error('يرجى تحديد عنصر واحد على الأقل لإرجاعه بكمية أكبر من صفر');
      }

      // Generate Return Number: RET-YYYYMMDD-XXXX
      const returnNumber = nextDocNumber(db, 'sale_return');

      let totalRefund = 0;

      // Validate quantities against available to return
      for (const item of itemsToReturn) {
        const saleItem = db.prepare('SELECT * FROM sale_items WHERE id = ?').get(item.sale_item_id);
        if (!saleItem) throw new Error(`بند الفاتورة #${item.sale_item_id} غير موجود`);
        if (Number(saleItem.sale_id) !== Number(sale.id)) {
          throw new Error(`البند #${item.sale_item_id} لا ينتمي إلى هذه الفاتورة`);
        }
        // Always restock the product that was actually sold, never one sent by the client
        item.product_id = saleItem.product_id || null;
        item.product_name = item.product_name || saleItem.product_name;

        const alreadyRet = db.prepare(`
          SELECT COALESCE(SUM(quantity), 0) as ret_qty
          FROM sale_return_items
          WHERE sale_item_id = ?
        `).get(item.sale_item_id)?.ret_qty || 0;

        const maxAvailable = saleItem.quantity - alreadyRet;
        if (Number(item.quantity) > maxAvailable) {
          throw new Error(`الكمية المراد إرجاعها للمنتج (${item.product_name || saleItem.product_name}) أكبر من الكمية المتاحة للإرجاع (${maxAvailable})`);
        }

        const unitPrice = Number(item.unit_price != null ? item.unit_price : saleItem.unit_price);
        const subtotal = Math.round(Number(item.quantity) * unitPrice * (1 - (saleItem.discount_percent || 0) / 100) * 100) / 100;
        item._subtotal = subtotal;
        item._unitPrice = unitPrice;
        totalRefund += subtotal;
      }

      // 1. Insert into sale_returns
      const insertReturn = db.prepare(`
        INSERT INTO sale_returns (
          return_number, sale_id, customer_id, total_refund_amount,
          refund_method, reason, user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      const res = insertReturn.run(
        returnNumber,
        sale.id,
        sale.customer_id || null,
        totalRefund,
        d.refund_method || 'cash',
        d.reason || 'إرجاع بضاعة من قبل العميل',
        d.user_id || null
      );
      const returnId = res.lastInsertRowid;

      // 2. Insert items and Restock
      const insertReturnItem = db.prepare(`
        INSERT INTO sale_return_items (
          return_id, sale_item_id, product_id, product_name,
          quantity, unit_price, refund_subtotal, restock
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const updateStock = db.prepare('UPDATE products SET quantity = quantity + ? WHERE id = ?');
      const logMovement = db.prepare(`
        INSERT INTO inventory_movements (
          product_id, movement_type, quantity, reason,
          reference_id, reference_type, unit_price, user_id, customer_id
        ) VALUES (?, 'in', ?, ?, ?, 'sale_return', ?, ?, ?)
      `);

      for (const item of itemsToReturn) {
        const doRestock = item.restock !== false && item.restock !== 0 ? 1 : 0;
        insertReturnItem.run(
          returnId,
          item.sale_item_id,
          item.product_id || null,
          item.product_name || 'بند مرتجع',
          Number(item.quantity),
          item._unitPrice,
          item._subtotal,
          doRestock
        );

        if (doRestock && item.product_id) {
          updateStock.run(Number(item.quantity), item.product_id);
          logMovement.run(
            item.product_id,
            Number(item.quantity),
            `استرجاع بضاعة ${returnNumber} من فاتورة ${sale.invoice_number}`,
            returnId,
            item._unitPrice,
            d.user_id || null,
            d.customer_id || sale.customer_id || null
          );
        }
      }

      // 3. Financial Settlement
      const refundMethod = d.refund_method || 'cash';
      if (refundMethod === 'credit_reduction' && sale.customer_id) {
        const debt = db.prepare('SELECT * FROM customer_debts WHERE sale_id = ?').get(sale.id);
        if (debt && debt.remaining_amount > 0) {
          const deduction = Math.min(debt.remaining_amount, totalRefund);
          const newRem = debt.remaining_amount - deduction;
          const newStatus = newRem <= 0 ? 'paid' : 'partial';
          db.prepare('UPDATE customer_debts SET remaining_amount = ?, status = ? WHERE id = ?').run(newRem, newStatus, debt.id);
          db.prepare('UPDATE customers SET total_debt = MAX(0, total_debt - ?) WHERE id = ?').run(deduction, sale.customer_id);

          const leftoverCash = totalRefund - deduction;
          if (leftoverCash > 0) {
            const lastTx = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
            const prevBal = lastTx ? lastTx.balance_after : 0;
            const newBal = prevBal - leftoverCash;
            db.prepare(`
              INSERT INTO cash_register (transaction_type, amount, balance_after, reason, reference_id, reference_type, user_id)
              VALUES ('refund', ?, ?, ?, ?, 'sale_return', ?)
            `).run(-leftoverCash, newBal, `استرجاع نقدي متبقي ${returnNumber} للفاتورة ${sale.invoice_number}`, returnId, d.user_id || null);
          }
        } else {
          const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(sale.customer_id);
          if (cust && cust.total_debt > 0) {
            const deduction = Math.min(cust.total_debt, totalRefund);
            db.prepare('UPDATE customers SET total_debt = total_debt - ? WHERE id = ?').run(deduction, cust.id);
            const leftoverCash = totalRefund - deduction;
            if (leftoverCash > 0) {
              const lastTx = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
              const prevBal = lastTx ? lastTx.balance_after : 0;
              const newBal = prevBal - leftoverCash;
              db.prepare(`
                INSERT INTO cash_register (transaction_type, amount, balance_after, reason, reference_id, reference_type, user_id)
                VALUES ('refund', ?, ?, ?, ?, 'sale_return', ?)
              `).run(-leftoverCash, newBal, `استرجاع نقدي متبقي ${returnNumber} للفاتورة ${sale.invoice_number}`, returnId, d.user_id || null);
            }
          } else {
            const lastTx = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
            const prevBal = lastTx ? lastTx.balance_after : 0;
            const newBal = prevBal - totalRefund;
            db.prepare(`
              INSERT INTO cash_register (transaction_type, amount, balance_after, reason, reference_id, reference_type, user_id)
              VALUES ('refund', ?, ?, ?, ?, 'sale_return', ?)
            `).run(-totalRefund, newBal, `استرجاع مبيعات ${returnNumber} للفاتورة ${sale.invoice_number}`, returnId, d.user_id || null);
          }
        }
      } else if (refundMethod !== 'card') {
        // Card refunds go back to the card, so they don't leave the cash drawer
        if (totalRefund > 0) {
          const lastTx = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
          const prevBal = lastTx ? lastTx.balance_after : 0;
          const newBal = prevBal - totalRefund;
          db.prepare(`
            INSERT INTO cash_register (transaction_type, amount, balance_after, reason, reference_id, reference_type, user_id)
            VALUES ('refund', ?, ?, ?, ?, 'sale_return', ?)
          `).run(-totalRefund, newBal, `استرجاع مبيعات ${returnNumber} للفاتورة ${sale.invoice_number}`, returnId, d.user_id || null);
        }
      }

      // 4. Update sales notes with return notice
      db.prepare(`
        UPDATE sales SET notes = COALESCE(notes || ' | ', '') || ? WHERE id = ?
      `).run(`استرجاع ${returnNumber} بقيمة ${totalRefund}`, sale.id);

      return {
        success: true,
        return_id: returnId,
        return_number: returnNumber,
        total_refund_amount: totalRefund
      };
    });

    try {
      const res = tx();
      return this.getSaleReturn({ id: res.return_id });
    } catch (err) {
      console.error('createSaleReturn error:', err);
      throw err;
    }
  },

  getSaleReturns(params = {}) {
    try {
      const db = getDb();
      let sql = `
        SELECT sr.*, s.invoice_number, s.created_at as sale_date,
               c.full_name as customer_name, c.phone as customer_phone,
               u.full_name as user_name
        FROM sale_returns sr
        JOIN sales s ON sr.sale_id = s.id
        LEFT JOIN customers c ON sr.customer_id = c.id
        LEFT JOIN users u ON sr.user_id = u.id
        WHERE 1=1
      `;
      const args = [];
      if (params.customer_id) {
        sql += ' AND sr.customer_id = ?';
        args.push(params.customer_id);
      }
      if (params.search) {
        sql += ' AND (sr.return_number LIKE ? OR s.invoice_number LIKE ? OR c.full_name LIKE ? OR c.phone LIKE ?)';
        const q = `%${params.search}%`;
        args.push(q, q, q, q);
      }
      sql += ' ORDER BY sr.id DESC LIMIT ?';
      args.push(params.limit || 50);

      return db.prepare(sql).all(...args);
    } catch (err) {
      console.error('getSaleReturns error:', err);
      return [];
    }
  },

  getSaleReturn({ id }) {
    try {
      const db = getDb();
      const ret = db.prepare(`
        SELECT sr.*, s.invoice_number, s.created_at as sale_date, s.payment_method as sale_payment_method,
               c.full_name as customer_name, c.phone as customer_phone, c.address as customer_address,
               u.full_name as user_name
        FROM sale_returns sr
        JOIN sales s ON sr.sale_id = s.id
        LEFT JOIN customers c ON sr.customer_id = c.id
        LEFT JOIN users u ON sr.user_id = u.id
        WHERE sr.id = ?
      `).get(id);

      if (!ret) return null;

      ret.items = db.prepare(`
        SELECT sri.*, p.barcode, p.unit
        FROM sale_return_items sri
        LEFT JOIN products p ON sri.product_id = p.id
        WHERE sri.return_id = ?
      `).all(id);

      return ret;
    } catch (err) {
      console.error('getSaleReturn error:', err);
      return null;
    }
  },

  syncFormalInvoiceToInventory({ saleId }) {
    try {
      const db = getDb();
      const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId);
      if (!sale) return { success: false, message: 'الفاتورة غير موجودة' };

      const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId);
      db.transaction(() => {
        for (const item of items) {
          let productId = item.product_id;
          const prodName = (item.product_name || '').trim();
          if (!productId && prodName) {
            let found = db.prepare('SELECT id FROM products WHERE LOWER(TRIM(name_ar)) = LOWER(TRIM(?)) OR barcode = ?').get(prodName, prodName);
            if (!found) {
              const res = db.prepare(`
                INSERT INTO products (name_ar, purchase_price, selling_price, quantity, min_quantity, unit, status)
                VALUES (?, ?, ?, 0, 1, 'قطعة', 'available')
              `).run(prodName, Math.round((item.unit_price || 0) * 0.8 * 100) / 100, item.unit_price || 0);
              productId = res.lastInsertRowid;
            } else {
              productId = found.id;
            }
            db.prepare('UPDATE sale_items SET product_id = ? WHERE id = ?').run(productId, item.id);
          }

          if (productId) {
            // Check if inventory_movement already exists
            const mov = db.prepare('SELECT id FROM inventory_movements WHERE reference_id = ? AND reference_type = "sale" AND product_id = ?').get(saleId, productId);
            if (!mov) {
              db.prepare(`
                INSERT INTO inventory_movements (product_id, movement_type, quantity, reason, reference_id, reference_type, unit_price, user_id, customer_id)
                VALUES (?, 'out', ?, ?, ?, 'sale', ?, ?, ?)
              `).run(
                productId,
                item.quantity || 1,
                `فاتورة رسمية ${sale.invoice_number}`,
                saleId,
                item.unit_price || 0,
                sale.user_id || null,
                sale.customer_id || null
              );
            }
          }
        }
      })();
      return { success: true };
    } catch (err) {
      console.error('syncFormalInvoiceToInventory error:', err);
      return { success: false, error: err.message };
    }
  }
};

module.exports = posController;
