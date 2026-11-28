const { getDb, getDbPath, closeDb, initDatabase } = require('../../database/db');
const fs = require('fs');
const path = require('path');
const { shell } = require('electron');

const backupController = {
  /**
   * استخراج مجلد النسخ الاحتياطية (حسب الإعدادات أو الافتراضي)
   */
  getBackupDirectory() {
    try {
      const db = getDb();
      const customPathRow = db.prepare("SELECT value FROM settings WHERE key = 'backup_path'").get();
      const customPath = customPathRow?.value?.trim();

      if (customPath) {
        if (!fs.existsSync(customPath)) {
          fs.mkdirSync(customPath, { recursive: true });
        }
        return customPath;
      }
    } catch (e) {
      console.warn('Could not read backup_path from settings:', e.message);
    }

    const dbPath = getDbPath();
    const defaultDir = path.join(path.dirname(dbPath), 'backups');
    if (!fs.existsSync(defaultDir)) {
      fs.mkdirSync(defaultDir, { recursive: true });
    }
    return defaultDir;
  },

  /**
   * إنشاء نسخة احتياطية جديدة (يدوية أو تلقائية)
   */
  async create({ type = 'manual' } = {}) {
    let destPath = '';
    try {
      const db = getDb();

      // التأكد من تفريغ المعاملات الحديثة في ملف قاعدة البيانات الرئيسي (WAL Checkpoint)
      try {
        db.pragma('wal_checkpoint(PASSIVE)');
      } catch (checkpointErr) {
        console.warn('WAL checkpoint before backup warning:', checkpointErr.message);
      }

      const backupDir = this.getBackupDirectory();

      // تنسيق التاريخ والوقت لاسم الملف
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const timestamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
      destPath = path.join(backupDir, `el_moyaser_backup_${timestamp}.db`);

      // عملية النسخ الاحتياطي عبر SQLite Backup API (تتطلب await لأنها ترجع Promise)
      await db.backup(destPath);

      if (!fs.existsSync(destPath)) {
        throw new Error('فشلت عملية إنشاء ملف النسخة الاحتياطية على القرص');
      }

      const stat = fs.statSync(destPath);

      // تسجيل العملية في سجل النسخ
      db.prepare(`
        INSERT INTO backup_log (backup_type, file_path, file_size, status)
        VALUES (?, ?, ?, 'success')
      `).run(type, destPath, stat.size);

      return {
        success: true,
        filePath: destPath,
        fileName: path.basename(destPath),
        fileSize: stat.size,
        backupType: type
      };
    } catch (err) {
      console.error('Backup create error:', err);
      try {
        const db = getDb();
        db.prepare(`
          INSERT INTO backup_log (backup_type, file_path, status, error_message)
          VALUES (?, ?, 'failed', ?)
        `).run(type, destPath || '', err.message || 'خطأ غير معروف');
      } catch (_) {}
      throw new Error('فشل إنشاء النسخة الاحتياطية: ' + (err.message || 'خطأ أثناء النسخ'));
    }
  },

  /**
   * استرجاع قاعدة البيانات من ملف نسخة احتياطية
   */
  async restore({ filePath } = {}) {
    if (!filePath || !fs.existsSync(filePath)) {
      throw new Error('ملف النسخة الاحتياطية المحدد غير موجود');
    }

    // التحقق من صحة الملف للتأكد من أنه قاعدة بيانات SQLite صالحة
    try {
      const buffer = Buffer.alloc(16);
      const fd = fs.openSync(filePath, 'r');
      fs.readSync(fd, buffer, 0, 16, 0);
      fs.closeSync(fd);
      const header = buffer.toString('utf8');
      if (!header.startsWith('SQLite format 3')) {
        throw new Error('الملف المحدد ليس ملف قاعدة بيانات SQLite صالح');
      }
    } catch (checkErr) {
      throw new Error('الملف غير صالح للاسترجاع: ' + checkErr.message);
    }

    const dbPath = getDbPath();

    try {
      // 1. أخذ نسخة أمان احتياطية تلقائية من قاعدة البيانات الحالية قبل التعديل
      const db = getDb();
      try {
        db.pragma('wal_checkpoint(TRUNCATE)');
      } catch (_) {}

      const backupDir = this.getBackupDirectory();
      const emergencyPath = path.join(backupDir, `safety_pre_restore_${Date.now()}.db`);
      try {
        await db.backup(emergencyPath);
      } catch (safetyErr) {
        console.warn('Safety backup warning:', safetyErr.message);
      }

      // 2. إغلاق اتصال قاعدة البيانات الحالي بأمان لفك القفل في نظام ويندوز
      closeDb();

      // 3. حذف ملفات WAL و SHM القديمة لمنع التداخل أو تلف البيانات (Data Corruption)
      const walPath = `${dbPath}-wal`;
      const shmPath = `${dbPath}-shm`;
      if (fs.existsSync(walPath)) {
        try { fs.unlinkSync(walPath); } catch (_) {}
      }
      if (fs.existsSync(shmPath)) {
        try { fs.unlinkSync(shmPath); } catch (_) {}
      }

      // 4. استبدال ملف قاعدة البيانات بالملف المسترجع
      fs.copyFileSync(filePath, dbPath);

      // 5. إعادة فتح وتهيئة قاعدة البيانات
      const newDb = initDatabase();

      // 6. تسجيل عملية الاسترجاع في السجل
      const stat = fs.statSync(filePath);
      try {
        newDb.prepare(`
          INSERT INTO backup_log (backup_type, file_path, file_size, status)
          VALUES ('manual', ?, ?, 'success')
        `).run(`[استرجاع] ${filePath}`, stat.size);
      } catch (_) {}

      return {
        success: true,
        message: 'تم استرجاع النسخة الاحتياطية بنجاح وتحديث كافة البيانات في النظام.'
      };
    } catch (err) {
      console.error('Backup restore error:', err);
      // محاولة إعادة تهيئة قاعدة البيانات في حال حدوث خطأ
      try { initDatabase(); } catch (_) {}
      throw new Error('فشل استرجاع النسخة الاحتياطية: ' + err.message);
    }
  },

  /**
   * جلب سجل النسخ الاحتياطية مع التحقق من وجود الملفات
   */
  getLogs() {
    try {
      const db = getDb();
      const logs = db.prepare('SELECT * FROM backup_log ORDER BY id DESC LIMIT 50').all();
      return logs.map(l => {
        let exists = false;
        try {
          if (l.file_path && !l.file_path.startsWith('[استرجاع]')) {
            exists = fs.existsSync(l.file_path);
          }
        } catch (_) {}
        return { ...l, file_exists: exists };
      });
    } catch (err) {
      console.error('getLogs error:', err);
      return [];
    }
  },

  /**
   * فتح المجلد في مستعرض ملفات ويندوز (Windows Explorer)
   */
  openFolder({ filePath } = {}) {
    try {
      if (filePath && fs.existsSync(filePath)) {
        shell.showItemInFolder(filePath);
        return { success: true };
      }
      const dir = this.getBackupDirectory();
      shell.openPath(dir);
      return { success: true, path: dir };
    } catch (err) {
      console.error('openFolder error:', err);
      throw new Error('تعذر فتح المجلد: ' + err.message);
    }
  }
};

module.exports = backupController;
