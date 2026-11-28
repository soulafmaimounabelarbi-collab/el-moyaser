const { getDb } = require('../../database/db');

const zakatController = {
  calculate(d = {}) {
    try {
      const db = getDb();
      const valuationMethod = d.valuation_method === 'cost' ? 'cost' : 'selling';

      // 1. Inventory value
      let inventoryValue = 0;
      if (d.inventory_value !== undefined && d.inventory_value !== null && d.inventory_value !== '') {
        inventoryValue = Math.max(0, parseFloat(d.inventory_value) || 0);
      } else {
        const invRow = db.prepare(`
          SELECT COALESCE(SUM(quantity * CASE WHEN ? = 'cost' THEN purchase_price ELSE selling_price END), 0) as val
          FROM products
          WHERE status != 'inactive' AND quantity > 0
        `).get(valuationMethod);
        inventoryValue = invRow ? Number(invRow.val) : 0;
      }

      // 2. Cash amount
      let cashAmount = 0;
      if (d.cash_amount !== undefined && d.cash_amount !== null && d.cash_amount !== '') {
        cashAmount = Math.max(0, parseFloat(d.cash_amount) || 0);
      } else {
        const cashRow = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
        cashAmount = cashRow ? Math.max(0, Number(cashRow.balance_after)) : 0;
      }

      // 3. Customer debts (receivables)
      let customerDebtsTotal = 0;
      if (d.customer_debts_total !== undefined && d.customer_debts_total !== null && d.customer_debts_total !== '') {
        customerDebtsTotal = Math.max(0, parseFloat(d.customer_debts_total) || 0);
      } else {
        const custDebtsRow = db.prepare(`
          SELECT COALESCE(SUM(remaining_amount), 0) as total
          FROM customer_debts
          WHERE status != 'paid' AND remaining_amount > 0
        `).get();
        customerDebtsTotal = custDebtsRow ? Number(custDebtsRow.total) : 0;
      }

      // 4. Supplier debts (payables)
      let supplierDebtsTotal = 0;
      if (d.supplier_debts_total !== undefined && d.supplier_debts_total !== null && d.supplier_debts_total !== '') {
        supplierDebtsTotal = Math.max(0, parseFloat(d.supplier_debts_total) || 0);
      } else {
        const suppDebtsRow = db.prepare(`
          SELECT COALESCE(SUM(remaining_amount), 0) as total
          FROM supplier_debts
          WHERE status != 'paid' AND remaining_amount > 0
        `).get();
        supplierDebtsTotal = suppDebtsRow ? Number(suppDebtsRow.total) : 0;
      }

      // 5. Gold price & Nisab
      let goldPrice = parseFloat(d.gold_price) || 0;
      if (!goldPrice) {
        const goldSetting = db.prepare("SELECT value FROM settings WHERE key = 'gold_price_per_gram'").get();
        goldPrice = goldSetting ? parseFloat(goldSetting.value) || 6000 : 6000;
      }

      let nisabGrams = parseFloat(d.nisab_grams || d.zakat_nisab_gold) || 0;
      if (!nisabGrams) {
        const nisabSetting = db.prepare("SELECT value FROM settings WHERE key = 'zakat_nisab_gold'").get();
        nisabGrams = nisabSetting ? parseFloat(nisabSetting.value) || 85 : 85;
      }

      const nisabValue = goldPrice * nisabGrams;
      const netZakatable = Math.max(0, (inventoryValue + cashAmount + customerDebtsTotal) - supplierDebtsTotal);
      const zakatRate = 0.025;
      const isDue = netZakatable >= nisabValue && nisabValue > 0;
      const zakatAmount = isDue ? Math.round(netZakatable * zakatRate * 100) / 100 : 0;

      return {
        success: true,
        inventory_value: Math.round(inventoryValue * 100) / 100,
        cash_amount: Math.round(cashAmount * 100) / 100,
        customer_debts_total: Math.round(customerDebtsTotal * 100) / 100,
        supplier_debts_total: Math.round(supplierDebtsTotal * 100) / 100,
        net_zakatable_amount: Math.round(netZakatable * 100) / 100,
        gold_price: goldPrice,
        nisab_grams: nisabGrams,
        nisab_value: Math.round(nisabValue * 100) / 100,
        zakat_rate: zakatRate,
        zakat_amount: zakatAmount,
        is_due: isDue,
        valuation_method: valuationMethod
      };
    } catch (err) {
      console.error('zakatController.calculate error:', err);
      throw err;
    }
  },

  getRecords() {
    try {
      const db = getDb();
      const records = db.prepare(`
        SELECT z.*, u.full_name as user_name
        FROM zakat_records z
        LEFT JOIN users u ON z.user_id = u.id
        ORDER BY z.created_at DESC, z.id DESC
      `).all();

      // Support array directly and object with .success and .data
      records.success = true;
      records.data = records;
      return records;
    } catch (err) {
      console.error('zakatController.getRecords error:', err);
      const empty = [];
      empty.success = false;
      empty.error = err.message;
      empty.data = [];
      return empty;
    }
  },

  saveRecord(d = {}) {
    try {
      const db = getDb();
      const stmt = db.prepare(`
        INSERT INTO zakat_records (
          year_label,
          inventory_value,
          cash_amount,
          customer_debts_total,
          supplier_debts_total,
          net_zakatable_amount,
          nisab_value,
          zakat_rate,
          zakat_amount,
          valuation_method,
          notes,
          user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const info = stmt.run(
        String(d.year_label || '').trim() || 'سجل زكاة',
        Number(d.inventory_value) || 0,
        Number(d.cash_amount) || 0,
        Number(d.customer_debts_total) || 0,
        Number(d.supplier_debts_total) || 0,
        Number(d.net_zakatable_amount) || 0,
        Number(d.nisab_value) || 0,
        Number(d.zakat_rate) || 0.025,
        Number(d.zakat_amount) || 0,
        d.valuation_method === 'cost' ? 'cost' : 'selling',
        d.notes ? String(d.notes).trim() : null,
        d.user_id || null
      );

      return { success: true, id: info.lastInsertRowid };
    } catch (err) {
      console.error('zakatController.saveRecord error:', err);
      throw err;
    }
  },

  updateRecord(d = {}) {
    try {
      const db = getDb();
      if (!d.id) throw new Error('معرف السجل مطلوب للتحديث');

      const stmt = db.prepare(`
        UPDATE zakat_records SET
          year_label = ?,
          inventory_value = ?,
          cash_amount = ?,
          customer_debts_total = ?,
          supplier_debts_total = ?,
          net_zakatable_amount = ?,
          nisab_value = ?,
          zakat_rate = ?,
          zakat_amount = ?,
          valuation_method = ?,
          notes = ?,
          user_id = COALESCE(?, user_id)
        WHERE id = ?
      `);

      stmt.run(
        String(d.year_label || '').trim() || 'سجل زكاة',
        Number(d.inventory_value) || 0,
        Number(d.cash_amount) || 0,
        Number(d.customer_debts_total) || 0,
        Number(d.supplier_debts_total) || 0,
        Number(d.net_zakatable_amount) || 0,
        Number(d.nisab_value) || 0,
        Number(d.zakat_rate) || 0.025,
        Number(d.zakat_amount) || 0,
        d.valuation_method === 'cost' ? 'cost' : 'selling',
        d.notes ? String(d.notes).trim() : null,
        d.user_id || null,
        d.id
      );

      return { success: true };
    } catch (err) {
      console.error('zakatController.updateRecord error:', err);
      throw err;
    }
  },

  deleteRecord(d) {
    try {
      const db = getDb();
      const id = typeof d === 'object' && d !== null ? d.id : d;
      if (!id) throw new Error('معرف السجل مطلوب');

      db.prepare('DELETE FROM zakat_records WHERE id = ?').run(id);
      return { success: true };
    } catch (err) {
      console.error('zakatController.deleteRecord error:', err);
      throw err;
    }
  }
};

module.exports = zakatController;