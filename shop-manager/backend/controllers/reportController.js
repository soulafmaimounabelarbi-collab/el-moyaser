const { getDb } = require('../../database/db');
const path = require('path');
const fs = require('fs');

const reportController = {
  getDashboard() {
    try {
      const db = getDb();
      const today = new Date().toISOString().slice(0, 10);

      const todayStats = db.prepare(`
        SELECT 
          COALESCE(SUM(final_amount), 0) as todayRevenue,
          COUNT(*) as todaySalesCount
        FROM sales
        WHERE date(created_at) = date('now','localtime')
      `).get();

      const pendingRepairs = db.prepare(`
        SELECT COUNT(*) as count FROM repairs WHERE status IN ('received','checking','repairing')
      `).get().count;

      const readyRepairs = db.prepare(`
        SELECT COUNT(*) as count FROM repairs WHERE status = 'ready'
      `).get().count;

      const lowSetting = db.prepare("SELECT value FROM settings WHERE key = 'low_stock_threshold'").get();
      const lowThreshold = lowSetting ? (parseInt(lowSetting.value, 10) || 5) : 5;

      const lowStockCount = db.prepare(`
        SELECT COUNT(*) as count FROM products 
        WHERE (quantity <= COALESCE(NULLIF(min_quantity, 0), ?) OR quantity <= ?) 
          AND status != 'inactive'
      `).get(lowThreshold, lowThreshold).count;

      const totalCustomers = db.prepare(`
        SELECT COUNT(*) as count FROM customers
      `).get().count;

      const expSetting = db.prepare("SELECT value FROM settings WHERE key = 'expiring_days_threshold'").get();
      const expDays = expSetting ? (parseInt(expSetting.value) || 30) : 30;

      const expiringProducts = db.prepare(`
        SELECT COUNT(*) as count FROM products 
        WHERE expiry_date IS NOT NULL 
          AND date(expiry_date) > date('now')
          AND date(expiry_date) <= date('now', '+' || ? || ' days') 
          AND status != 'inactive'
      `).get(expDays).count;

      const recentSales = db.prepare(`
        SELECT id, invoice_number, final_amount, created_at
        FROM sales
        ORDER BY id DESC LIMIT 5
      `).all();

      const recentRepairs = db.prepare(`
        SELECT r.id, r.ticket_number, r.device_type, r.device_model, r.status, r.created_at, c.full_name as customer_name
        FROM repairs r
        LEFT JOIN customers c ON r.customer_id = c.id
        ORDER BY r.id DESC LIMIT 5
      `).all();

      // Last 7 days sales
      const weekSales = [];
      const dayNames = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const dateStr = d.toISOString().slice(0, 10);
        const dayName = dayNames[d.getDay()];

        const row = db.prepare(`
          SELECT COALESCE(SUM(final_amount), 0) as total
          FROM sales
          WHERE date(created_at) = date(?)
        `).get(dateStr);

        weekSales.push({ day: dayName, date: dateStr, total: row ? row.total : 0 });
      }

      // Repairs by status
      const statusRows = db.prepare(`
        SELECT status, COUNT(*) as count FROM repairs GROUP BY status
      `).all();
      const repairsByStatus = {};
      statusRows.forEach(r => { repairsByStatus[r.status] = r.count; });

      return {
        todayRevenue: todayStats.todayRevenue,
        todaySalesCount: todayStats.todaySalesCount,
        pendingRepairs,
        readyRepairs,
        lowStockCount,
        totalCustomers,
        expiringProducts,
        recentSales,
        recentRepairs,
        weekSales,
        repairsByStatus
      };
    } catch (err) {
      console.error('getDashboard error:', err);
      return {
        todayRevenue: 0,
        todaySalesCount: 0,
        pendingRepairs: 0,
        readyRepairs: 0,
        lowStockCount: 0,
        totalCustomers: 0,
        expiringProducts: 0,
        recentSales: [],
        recentRepairs: [],
        weekSales: [],
        repairsByStatus: {}
      };
    }
  },

  getSalesReport({ from, to } = {}) {
    try {
      const db = getDb();
      const fromDate = from || '2000-01-01';
      const toDate = to || '2099-12-31';

      const summary = db.prepare(`
        SELECT 
          COUNT(*) as totalSales,
          COALESCE(SUM(final_amount), 0) as totalRevenue,
          COALESCE(SUM(discount_amount), 0) as totalDiscount,
          COALESCE(SUM(CASE WHEN payment_status != 'paid' THEN 1 ELSE 0 END), 0) as creditSales
        FROM sales
        WHERE date(created_at) BETWEEN date(?) AND date(?)
      `).get(fromDate, toDate);

      const sales = db.prepare(`
        SELECT s.*, c.full_name as customer_name
        FROM sales s
        LEFT JOIN customers c ON s.customer_id = c.id
        WHERE date(s.created_at) BETWEEN date(?) AND date(?)
        ORDER BY s.id DESC
      `).all(fromDate, toDate);

      return {
        totalSales: summary.totalSales,
        totalRevenue: summary.totalRevenue,
        totalDiscount: summary.totalDiscount,
        creditSales: summary.creditSales,
        sales
      };
    } catch (err) {
      console.error('getSalesReport error:', err);
      return { totalSales: 0, totalRevenue: 0, totalDiscount: 0, creditSales: 0, sales: [] };
    }
  },

  getProfitReport({ from, to } = {}) {
    try {
      const db = getDb();
      const fromDate = from || '2000-01-01';
      const toDate = to || '2099-12-31';

      const products = db.prepare(`
        SELECT 
          COALESCE(p.id, 0) as id,
          COALESCE(si.product_name, p.name_ar, 'مبيعات يدوية متنوعة') as name_ar,
          SUM(si.quantity) as qty_sold,
          SUM(si.subtotal) as revenue,
          SUM(si.quantity * COALESCE(p.purchase_price, 0)) as cost,
          SUM(si.subtotal - (si.quantity * COALESCE(p.purchase_price, 0))) as profit
        FROM sale_items si
        JOIN sales s ON si.sale_id = s.id
        LEFT JOIN products p ON si.product_id = p.id
        WHERE date(s.created_at) BETWEEN date(?) AND date(?)
        GROUP BY COALESCE(p.id, si.product_name)
        ORDER BY profit DESC
      `).all(fromDate, toDate);

      const totalRevenue = products.reduce((acc, p) => acc + (p.revenue || 0), 0);
      const totalCost = products.reduce((acc, p) => acc + (p.cost || 0), 0);
      const netProfit = totalRevenue - totalCost;
      const profitMargin = totalRevenue > 0 ? ((netProfit / totalRevenue) * 100).toFixed(1) : 0;

      return {
        totalRevenue,
        totalCost,
        netProfit,
        profitMargin,
        products
      };
    } catch (err) {
      console.error('getProfitReport error:', err);
      return { totalRevenue: 0, totalCost: 0, netProfit: 0, profitMargin: 0, products: [] };
    }
  },

  getRepairReport({ from, to } = {}) {
    try {
      const db = getDb();
      const fromDate = from || '2000-01-01';
      const toDate = to || '2099-12-31';

      const stats = db.prepare(`
        SELECT 
          COUNT(*) as total,
          COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END), 0) as completed,
          COALESCE(SUM(CASE WHEN status IN ('received','checking','repairing','ready') THEN 1 ELSE 0 END), 0) as pending,
          COALESCE(SUM(CASE WHEN status = 'delivered' THEN total_cost ELSE 0 END), 0) as totalRevenue
        FROM repairs
        WHERE date(created_at) BETWEEN date(?) AND date(?)
      `).get(fromDate, toDate);

      return stats;
    } catch (err) {
      console.error('getRepairReport error:', err);
      return { total: 0, completed: 0, pending: 0, totalRevenue: 0 };
    }
  },

  async exportPDF(d) {
    return { success: true, message: 'PDF Export Ready' };
  },

  async exportExcel(d) {
    try {
      const xlsx = require('xlsx');
      const { app } = require('electron');
      const wb = xlsx.utils.book_new();

      const db = getDb();
      const rows = db.prepare('SELECT invoice_number, final_amount, payment_method, payment_status, created_at FROM sales ORDER BY id DESC LIMIT 500').all();
      const ws = xlsx.utils.json_to_sheet(rows);
      xlsx.utils.book_append_sheet(wb, ws, 'Sales');

      const desktop = app ? app.getPath('desktop') : path.join(__dirname, '../../..');
      const filePath = path.join(desktop, `report_${Date.now()}.xlsx`);
      xlsx.writeFile(wb, filePath);

      return { success: true, filePath };
    } catch (err) {
      console.error('exportExcel error:', err);
      throw err;
    }
  }
};

module.exports = reportController;
