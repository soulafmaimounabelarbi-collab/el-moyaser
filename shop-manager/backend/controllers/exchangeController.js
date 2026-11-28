const { getDb } = require('../../database/db');
// Exchange numbers carry this device's code so two devices never issue the same number
const { nextDocNumber } = require('../core/numbering');

const MAX_AMOUNT = 1000000000; // same limit as debtController

const checkAmount = (value, label) => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n < 0) throw new Error(`قيمة غير صالحة: ${label}`);
  if (n > MAX_AMOUNT) throw new Error(`القيمة كبيرة جداً (${label}). الحد الأقصى ${MAX_AMOUNT}`);
  return n;
};

// Keeps customers.total_debt equal to the sum of the customer's open debt rows
const syncCustomerDebt = (db, customerId) => {
  db.prepare(`
    UPDATE customers
    SET total_debt = (SELECT COALESCE(SUM(remaining_amount), 0) FROM customer_debts WHERE customer_id = ?)
    WHERE id = ?
  `).run(customerId, customerId);
};

const exchangeController = {
  getExchanges(params = {}) {
    try {
      const db = getDb();
      let sql = `
        SELECT e.*, 
               c.full_name as customer_name, 
               c.phone as customer_phone,
               p.name_ar as new_product_name, 
               p.barcode as new_product_barcode,
               u.full_name as user_name
        FROM exchanges e
        LEFT JOIN customers c ON e.customer_id = c.id
        LEFT JOIN products p ON e.new_product_id = p.id
        LEFT JOIN users u ON e.user_id = u.id
        WHERE 1=1
      `;
      const args = [];
      if (params.search) {
        sql += ' AND (e.exchange_number LIKE ? OR e.old_product_description LIKE ? OR c.full_name LIKE ? OR c.phone LIKE ? OR p.name_ar LIKE ?)';
        const q = `%${params.search}%`;
        args.push(q, q, q, q, q);
      }
      sql += ' ORDER BY e.id DESC LIMIT ?';
      args.push(params.limit || 200);

      return db.prepare(sql).all(...args);
    } catch (err) {
      console.error('getExchanges error:', err);
      return [];
    }
  },

  getExchange(id) {
    try {
      const db = getDb();
      const sql = `
        SELECT e.*, 
               c.full_name as customer_name, 
               c.phone as customer_phone,
               c.address as customer_address,
               p.name_ar as new_product_name, 
               p.barcode as new_product_barcode,
               p.purchase_price as new_product_purchase_price,
               u.full_name as user_name
        FROM exchanges e
        LEFT JOIN customers c ON e.customer_id = c.id
        LEFT JOIN products p ON e.new_product_id = p.id
        LEFT JOIN users u ON e.user_id = u.id
        WHERE e.id = ?
      `;
      return db.prepare(sql).get(id) || null;
    } catch (err) {
      console.error('getExchange error:', err);
      return null;
    }
  },

  createExchange(d) {
    const db = getDb();

    // Ensure optional columns exist safely
    try { db.exec(`ALTER TABLE exchanges ADD COLUMN payment_method TEXT DEFAULT 'cash'`); } catch(e) {}
    try { db.exec(`ALTER TABLE exchanges ADD COLUMN old_product_resale_price REAL DEFAULT 0`); } catch(e) {}

    const exchangeNumber = nextDocNumber(db, 'exchange');

    const oldVal = checkAmount(parseFloat(d.old_product_estimated_value) || 0, 'قيمة الجهاز القديم');
    const newPrice = checkAmount(parseFloat(d.new_product_price) || 0, 'سعر المنتج الجديد');
    checkAmount(parseFloat(d.old_product_resale_price) || 0, 'سعر إعادة البيع');
    const diff = newPrice - oldVal; // > 0 means customer pays, < 0 means shop pays customer

    let calculatedProfit = 0;
    if (d.new_product_id) {
      const prod = db.prepare('SELECT purchase_price, quantity, name_ar FROM products WHERE id = ?').get(d.new_product_id);
      if (prod) {
        const cost = parseFloat(prod.purchase_price) || 0;
        calculatedProfit = newPrice - cost;
      }
    }
    const profitLoss = (d.profit_loss !== undefined && d.profit_loss !== null && d.profit_loss !== '') 
      ? parseFloat(d.profit_loss) 
      : calculatedProfit;
    const paymentMethod = d.payment_method || 'cash';

    const tx = db.transaction(() => {
      // 1. Insert exchange record
      const res = db.prepare(`
        INSERT INTO exchanges (
          customer_id, exchange_number, old_product_description, old_product_condition,
          old_product_estimated_value, new_product_id, new_product_price, price_difference,
          profit_loss, notes, user_id, payment_method, old_product_resale_price
        ) VALUES (
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?, ?
        )
      `).run(
        d.customer_id || null,
        exchangeNumber,
        d.old_product_description || d.old_device_name || d.description || 'جهاز مستبدل',
        d.old_product_condition || 'fair',
        oldVal,
        d.new_product_id || null,
        newPrice,
        diff,
        profitLoss,
        d.notes || null,
        d.user_id || null,
        paymentMethod,
        parseFloat(d.old_product_resale_price) || 0
      );
      const excId = res.lastInsertRowid;

      // 2. Decrement new product stock if selected
      if (d.new_product_id) {
        db.prepare('UPDATE products SET quantity = quantity - 1 WHERE id = ?').run(d.new_product_id);
        db.prepare(`
          INSERT INTO inventory_movements (product_id, movement_type, quantity, reason, reference_id, reference_type, user_id, customer_id)
          VALUES (?, 'out', 1, ?, ?, 'exchange', ?, ?)
        `).run(d.new_product_id, `عملية استبدال رقم ${exchangeNumber}`, excId, d.user_id || null, d.customer_id || null);
      }

      // 3. Optionally add old device to inventory as used product
      if (d.add_to_inventory && d.old_product_description) {
        const resalePrice = parseFloat(d.old_product_resale_price) || (oldVal > 0 ? oldVal * 1.25 : 0);
        const usedBarcode = `USED-${Date.now().toString().slice(-6)}`;
        const usedProdRes = db.prepare(`
          INSERT INTO products (
            barcode, name_ar, purchase_price, selling_price, quantity,
            min_quantity, unit, is_used, status, description
          ) VALUES (?, ?, ?, ?, 1, 1, 'قطعة', 1, 'active', ?)
        `).run(
          usedBarcode,
          `${d.old_product_description} (مستعمل)`,
          oldVal,
          resalePrice,
          `جهاز مستعمل مستلم عبر استبدال ${exchangeNumber} - الحالة: ${d.old_product_condition || 'جيد'}`
        );
        const usedProdId = usedProdRes.lastInsertRowid;
        db.prepare(`
          INSERT INTO inventory_movements (product_id, movement_type, quantity, reason, reference_id, reference_type, user_id, customer_id)
          VALUES (?, 'in', 1, ?, ?, 'exchange', ?, ?)
        `).run(usedProdId, `إضافة جهاز قديم من استبدال ${exchangeNumber}`, excId, d.user_id || null, d.customer_id || null);
      }

      // 4. Handle financial difference
      if (diff !== 0) {
        if (diff > 0 && paymentMethod === 'debt' && d.customer_id) {
          // Record as customer debt
          db.prepare(`
            INSERT INTO customer_debts (customer_id, sale_id, amount, paid_amount, remaining_amount, status, due_date, notes)
            VALUES (?, NULL, ?, 0, ?, 'pending', ?, ?)
          `).run(
            d.customer_id,
            diff,
            diff,
            d.due_date || null,
            `فرق سعر استبدال رقم ${exchangeNumber}`
          );
          syncCustomerDebt(db, d.customer_id);
        } else {
          // Record in cash register (deposit if customer paid, withdrawal if shop returned difference)
          const lastTx = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
          const prevBal = lastTx ? Number(lastTx.balance_after) : 0;
          const txType = diff > 0 ? 'deposit' : 'withdrawal';
          const cashAmount = Math.abs(diff);
          const newBal = diff > 0 ? (prevBal + cashAmount) : (prevBal - cashAmount);

          db.prepare(`
            INSERT INTO cash_register (transaction_type, amount, balance_after, reason, reference_id, reference_type, user_id)
            VALUES (?, ?, ?, ?, ?, 'exchange', ?)
          `).run(
            txType,
            cashAmount,
            newBal,
            diff > 0 ? `فرق استبدال (استلام من الزبون) ${exchangeNumber}` : `فرق استبدال (إرجاع للزبون) ${exchangeNumber}`,
            excId,
            d.user_id || null
          );
        }
      }

      return { success: true, id: excId, exchange_number: exchangeNumber };
    });

    try {
      return tx();
    } catch (err) {
      console.error('createExchange error:', err);
      throw err;
    }
  },

  deleteExchange(id, userId = null) {
    const db = getDb();
    const tx = db.transaction(() => {
      const exc = db.prepare('SELECT * FROM exchanges WHERE id = ?').get(id);
      if (!exc) throw new Error('عملية الاستبدال غير موجودة');

      // 1. Revert new product stock if one was taken
      if (exc.new_product_id) {
        db.prepare('UPDATE products SET quantity = quantity + 1 WHERE id = ?').run(exc.new_product_id);
        db.prepare(`
          INSERT INTO inventory_movements (product_id, movement_type, quantity, reason, reference_id, reference_type, user_id)
          VALUES (?, 'in', 1, ?, ?, 'exchange_cancel', ?)
        `).run(exc.new_product_id, `إلغاء استبدال ${exc.exchange_number}`, id, userId);
      }

      // 2. Revert cash difference if recorded
      const diff = parseFloat(exc.price_difference) || 0;
      if (diff !== 0 && exc.payment_method !== 'debt') {
        const lastTx = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
        const prevBal = lastTx ? Number(lastTx.balance_after) : 0;
        const revertType = diff > 0 ? 'withdrawal' : 'deposit';
        const cashAmount = Math.abs(diff);
        const newBal = diff > 0 ? (prevBal - cashAmount) : (prevBal + cashAmount);

        db.prepare(`
          INSERT INTO cash_register (transaction_type, amount, balance_after, reason, reference_id, reference_type, user_id)
          VALUES (?, ?, ?, ?, ?, 'exchange_cancel', ?)
        `).run(
          revertType,
          cashAmount,
          newBal,
          `إلغاء استبدال ${exc.exchange_number}`,
          id,
          userId
        );
      }

      // 3. Remove customer debt if created for this exchange
      if (exc.customer_id) {
        const debts = db.prepare(`
          SELECT id FROM customer_debts WHERE customer_id = ? AND notes LIKE ?
        `).all(exc.customer_id, `%${exc.exchange_number}%`);
        for (const debtRow of debts) {
          const paid = db.prepare('SELECT COUNT(*) AS c FROM debt_payments WHERE debt_id = ?').get(debtRow.id).c;
          if (paid > 0) {
            throw new Error('لا يمكن حذف الاستبدال لوجود تسديدات مسجلة على دين هذا الاستبدال');
          }
          db.prepare('DELETE FROM customer_debts WHERE id = ?').run(debtRow.id);
        }
        syncCustomerDebt(db, exc.customer_id);
      }

      // 4. Remove the trade-in device that this exchange added to inventory
      const usedMovements = db.prepare(`
        SELECT id, product_id, quantity FROM inventory_movements
        WHERE reference_type = 'exchange' AND reference_id = ? AND movement_type = 'in'
      `).all(id);
      for (const mv of usedMovements) {
        const otherMoves = db.prepare('SELECT COUNT(*) AS c FROM inventory_movements WHERE product_id = ? AND id != ?').get(mv.product_id, mv.id).c;
        const soldCount = db.prepare('SELECT COUNT(*) AS c FROM sale_items WHERE product_id = ?').get(mv.product_id).c;
        if (otherMoves > 0 || soldCount > 0) {
          throw new Error('لا يمكن حذف الاستبدال: الجهاز القديم المستلم تم بيعه أو تحريكه في المخزون');
        }
        // Stock history is append-only: reverse the trade-in with an 'out' movement and retire the product
        const qty = Number(mv.quantity) || 1;
        db.prepare("UPDATE products SET quantity = quantity - ?, status = 'inactive' WHERE id = ?").run(qty, mv.product_id);
        db.prepare(`
          INSERT INTO inventory_movements (product_id, movement_type, quantity, reason, reference_id, reference_type, user_id)
          VALUES (?, 'out', ?, ?, ?, 'exchange_cancel', ?)
        `).run(mv.product_id, qty, `إلغاء استبدال ${exc.exchange_number}`, id, userId);
      }

      // 5. Delete exchange record
      db.prepare('DELETE FROM exchanges WHERE id = ?').run(id);

      return { success: true };
    });

    try {
      return tx();
    } catch (err) {
      console.error('deleteExchange error:', err);
      throw err;
    }
  },

  getReport(params = {}) {
    try {
      const db = getDb();
      const stats = db.prepare(`
        SELECT 
          COUNT(*) as total_count,
          COALESCE(SUM(old_product_estimated_value), 0) as total_old_value,
          COALESCE(SUM(new_product_price), 0) as total_new_value,
          COALESCE(SUM(price_difference), 0) as total_difference,
          COALESCE(SUM(profit_loss), 0) as total_profit
        FROM exchanges
      `).get();

      return stats;
    } catch (err) {
      console.error('getReport error:', err);
      return {};
    }
  }
};

module.exports = exchangeController;
