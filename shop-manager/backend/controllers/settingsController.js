const { getDb } = require('../../database/db');

const DEFAULT_SETTINGS = {
  shop_name: 'محل الصيانة',
  shop_address: '',
  shop_phone: '',
  shop_email: '',
  shop_tax_number: '',
  default_language: 'ar',
  default_theme: 'light',
  currency_symbol: 'د.ج',
  receipt_paper_size: '80mm',
  receipt_footer: 'شكراً لزيارتكم',
  low_stock_threshold: '5',
  expiring_days_threshold: '30',
  sms_provider: 'phone_link',
  sms_android_url: '',
  sms_android_key: '',
  sms_api_key: '',
  sms_auth_token: '',
  sms_sender_id: '',
  default_message_language: 'ar',
  repair_default_payment_terms: 'on_delivery',
  backup_frequency: 'daily',
  backup_path: '',
  server_mode: 'standalone',
  server_ip: '127.0.0.1',
  server_port: '3000',
  zakat_nisab_gold: '85',
  gold_price_per_gram: '6000',
  tax_rate: '0'
};

const settingsController = {
  get({ key }) {
    try {
      const db = getDb();
      const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
      return row ? row.value : null;
    } catch (err) {
      console.error('settings get error:', err);
      return null;
    }
  },

  set(d) {
    try {
      const db = getDb();

      const getSaveStmt = () => {
        try {
          return db.prepare(`
            INSERT INTO settings (key, value, updated_at) 
            VALUES (?, ?, datetime('now','localtime'))
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
          `);
        } catch (_) {
          return db.prepare(`
            INSERT INTO settings (key, value) 
            VALUES (?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
          `);
        }
      };

      if (d.settings && typeof d.settings === 'object') {
        const stmt = getSaveStmt();
        const tx = db.transaction(() => {
          for (const [k, v] of Object.entries(d.settings)) {
            if (v !== undefined && v !== null) {
              stmt.run(k, String(v));
            }
          }
        });
        tx();
        return { success: true };
      }

      if (d.key) {
        getSaveStmt().run(d.key, String(d.value !== undefined && d.value !== null ? d.value : ''));
        return { success: true };
      }

      return { success: false, error: 'بيانات غير صالحة' };
    } catch (err) {
      console.error('settings set error:', err);
      throw err;
    }
  },

  getAll() {
    try {
      const db = getDb();
      return db.prepare('SELECT key, value, description FROM settings ORDER BY id ASC').all();
    } catch (err) {
      console.error('settings getAll error:', err);
      return [];
    }
  },

  resetDefaults() {
    try {
      const db = getDb();
      const tx = db.transaction(() => {
        const stmt = db.prepare(`
          INSERT INTO settings (key, value, updated_at) 
          VALUES (?, ?, datetime('now','localtime'))
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        `);
        for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
          stmt.run(k, String(v));
        }
      });
      tx();
      return { success: true, settings: DEFAULT_SETTINGS };
    } catch (err) {
      console.error('settings resetDefaults error:', err);
      throw err;
    }
  }
};

module.exports = settingsController;
