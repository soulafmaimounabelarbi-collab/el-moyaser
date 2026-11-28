const { getDb } = require('../../database/db');

const MAX_AMOUNT = 1000000000; // same limit as debtController

const checkLimit = (amount) => {
  if (!Number.isFinite(amount) || Math.abs(amount) > MAX_AMOUNT) {
    throw new Error(`المبلغ غير صالح أو كبير جداً. الحد الأقصى ${MAX_AMOUNT}`);
  }
  return amount;
};

const cashController = {
  getBalance() {
    try {
      const db = getDb();
      const lastTx = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
      const current = lastTx ? lastTx.balance_after : 0;

      const todaySales = db.prepare(`
        SELECT COALESCE(SUM(amount), 0) as total 
        FROM cash_register 
        WHERE transaction_type = 'sale' AND date(created_at, 'localtime') = date('now','localtime')
      `).get().total;

      const activeShift = db.prepare("SELECT * FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1").get();

      return {
        current,
        todaySales,
        shiftStatus: activeShift ? 'مفتوحة' : 'مغلقة',
        activeShiftId: activeShift ? activeShift.id : null
      };
    } catch (err) {
      console.error('getBalance error:', err);
      return { current: 0, todaySales: 0, shiftStatus: 'مغلقة' };
    }
  },

  getTransactions(params = {}) {
    try {
      const db = getDb();
      let sql = `
        SELECT cr.*, u.full_name as user_name
        FROM cash_register cr
        LEFT JOIN users u ON cr.user_id = u.id
        WHERE 1=1
      `;
      const args = [];
      if (params.fromDate) {
        sql += " AND date(cr.created_at, 'localtime') >= date(?)";
        args.push(params.fromDate);
      }
      if (params.toDate) {
        sql += " AND date(cr.created_at, 'localtime') <= date(?)";
        args.push(params.toDate);
      }
      sql += ' ORDER BY cr.sync_hlc DESC, cr.sync_uid DESC, cr.id DESC LIMIT ?';
      args.push(params.limit || 50);

      return db.prepare(sql).all(...args);
    } catch (err) {
      console.error('getTransactions error:', err);
      return [];
    }
  },

  openShift(d) {
    const db = getDb();
    const balance = checkLimit(parseFloat(d.opening_balance) || 0);

    const tx = db.transaction(() => {
      // Never close a shift silently: its closing balance would be lost
      const existing = db.prepare("SELECT id FROM shifts WHERE status = 'open'").get();
      if (existing) {
        throw new Error('توجد وردية مفتوحة بالفعل. أغلقها أولاً قبل فتح وردية جديدة');
      }

      const res = db.prepare(`
        INSERT INTO shifts (user_id, opening_balance, status)
        VALUES (?, ?, 'open')
      `).run(d.user_id || 1, balance);

      db.prepare(`
        INSERT INTO cash_register (transaction_type, amount, balance_after, reason, reference_id, reference_type, user_id)
        VALUES ('open_shift', ?, ?, 'فتح وردية جديدة', ?, 'shift', ?)
      `).run(balance, balance, res.lastInsertRowid, d.user_id || 1);

      return { success: true, shiftId: res.lastInsertRowid };
    });

    try {
      return tx();
    } catch (err) {
      console.error('openShift error:', err);
      throw err;
    }
  },

  closeShift(d) {
    const db = getDb();
    const tx = db.transaction(() => {
      const activeShift = db.prepare("SELECT * FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1").get();
      if (!activeShift) throw new Error('لا توجد وردية مفتوحة');

      const closingBal = parseFloat(d.closing_balance) || 0;

      db.prepare(`
        UPDATE shifts SET
          closing_balance = ?, status = 'closed', closed_at = datetime('now','localtime')
        WHERE id = ?
      `).run(closingBal, activeShift.id);

      db.prepare(`
        INSERT INTO cash_register (transaction_type, amount, balance_after, reason, reference_id, reference_type, user_id)
        VALUES ('close_shift', 0, ?, ?, ?, 'shift', ?)
      `).run(closingBal, d.notes || 'إغلاق الوردية', activeShift.id, d.user_id || activeShift.user_id);

      return { success: true };
    });

    try {
      return tx();
    } catch (err) {
      console.error('closeShift error:', err);
      throw err;
    }
  },

  adjust(d) {
    try {
      const db = getDb();
      const amount = checkLimit(parseFloat(d.amount) || 0);
      const lastTx = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
      const prevBal = lastTx ? lastTx.balance_after : 0;
      const newBal = prevBal + amount;

      db.prepare(`
        INSERT INTO cash_register (transaction_type, amount, balance_after, reason, user_id)
        VALUES ('adjustment', ?, ?, ?, ?)
      `).run(amount, newBal, d.reason || 'تسوية رصيد الصندوق', d.user_id || null);

      return { success: true, newBalance: newBal };
    } catch (err) {
      console.error('adjust error:', err);
      throw err;
    }
  },

  deposit(d) {
    try {
      const db = getDb();
      const amount = Math.abs(parseFloat(d.amount) || 0);
      if (amount <= 0) throw new Error('المبلغ يجب أن يكون أكبر من صفر');
      checkLimit(amount);

      const lastTx = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
      const prevBal = lastTx ? lastTx.balance_after : 0;
      const newBal = prevBal + amount;

      db.prepare(`
        INSERT INTO cash_register (transaction_type, amount, balance_after, reason, user_id)
        VALUES ('deposit', ?, ?, ?, ?)
      `).run(amount, newBal, d.reason || 'إيداع نقدي', d.user_id || null);

      return { success: true, newBalance: newBal };
    } catch (err) {
      console.error('deposit error:', err);
      throw err;
    }
  },

  withdraw(d) {
    try {
      const db = getDb();
      const amount = Math.abs(parseFloat(d.amount) || 0);
      if (amount <= 0) throw new Error('المبلغ يجب أن يكون أكبر من صفر');
      checkLimit(amount);

      const lastTx = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
      const prevBal = lastTx ? lastTx.balance_after : 0;
      const newBal = prevBal - amount;

      db.prepare(`
        INSERT INTO cash_register (transaction_type, amount, balance_after, reason, user_id)
        VALUES ('withdrawal', ?, ?, ?, ?)
      `).run(-amount, newBal, d.reason || 'سحب نقدي / مصاريف', d.user_id || null);

      return { success: true, newBalance: newBal };
    } catch (err) {
      console.error('withdraw error:', err);
      throw err;
    }
  }
};

module.exports = cashController;
