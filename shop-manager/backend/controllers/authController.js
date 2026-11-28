const { getDb } = require('../../database/db');
const bcrypt = require('bcryptjs');

const MIN_PASSWORD_LENGTH = 4;

const checkPassword = (password) => {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`كلمة المرور يجب أن تتكون من ${MIN_PASSWORD_LENGTH} أحرف على الأقل`);
  }
  return password;
};

// SQLite can't bind JS booleans; store 1/0
const toFlag = (v) => (v === true || v === 1 || v === '1' ? 1 : 0);

// Pages an administrator can grant to other accounts. "users" is never grantable: admins only.
const PAGES = [
  'dashboard', 'pos', 'customers', 'debts', 'exchanges', 'repairs',
  'inventory', 'inventory_movements', 'suppliers', 'cash', 'reports', 'zakat', 'settings', 'backup'
];

// Stored as a JSON array of page keys. NULL = every page except Users (the behaviour before permissions existed).
function parsePermissions(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter(p => PAGES.includes(p)) : null;
  } catch (_) {
    return null;
  }
}

// Input -> value to store. undefined = keep, null = full access, array = only those pages.
function serializePermissions(input, role) {
  if (role === 'admin') return null;
  if (input === null) return null;
  if (!Array.isArray(input)) throw new Error('صلاحيات غير صالحة');
  const pages = [...new Set(input.filter(p => PAGES.includes(p)))];
  if (!pages.length) throw new Error('اختر صفحة واحدة على الأقل لهذا المستخدم');
  return JSON.stringify(pages);
}

const authController = {
  login({ username, password }) {
    try {
      const db = getDb();
      const user = db.prepare('SELECT * FROM users WHERE username = ? AND is_active = 1').get(username);
      if (!user) {
        return { success: false, message: 'اسم المستخدم أو كلمة المرور غير صحيحة' };
      }

      const match = bcrypt.compareSync(password, user.password_hash);
      if (!match) {
        return { success: false, message: 'اسم المستخدم أو كلمة المرور غير صحيحة' };
      }

      db.prepare("UPDATE users SET last_login = datetime('now','localtime') WHERE id = ?").run(user.id);

      return {
        success: true,
        user: {
          id: user.id,
          username: user.username,
          full_name: user.full_name,
          role: user.role,
          language: user.language || 'ar',
          theme: user.theme || 'light',
          permissions: user.role === 'admin' ? null : parsePermissions(user.permissions)
        }
      };
    } catch (err) {
      console.error('Login error:', err);
      return { success: false, message: err.message };
    }
  },

  logout({ userId }) {
    return { success: true };
  },

  getUsers() {
    try {
      const db = getDb();
      return db.prepare('SELECT id, username, full_name, role, language, theme, is_active, created_at, last_login, permissions FROM users ORDER BY id ASC')
        .all()
        .map(u => ({ ...u, permissions: u.role === 'admin' ? null : parsePermissions(u.permissions) }));
    } catch (err) {
      console.error('getUsers error:', err);
      return [];
    }
  },

  createUser({ username, password, full_name, role, language = 'ar', theme = 'light', permissions = null }) {
    try {
      const db = getDb();
      checkPassword(password);
      const perms = serializePermissions(permissions, role);
      const hash = bcrypt.hashSync(password, 10);
      const info = db.prepare(`
        INSERT INTO users (username, password_hash, full_name, role, language, theme, permissions)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(username, hash, full_name, role, language, theme, perms);

      return { success: true, id: info.lastInsertRowid };
    } catch (err) {
      console.error('createUser error:', err);
      throw new Error(err.message.includes('UNIQUE') ? 'اسم المستخدم مسجل مسبقاً' : err.message);
    }
  },

  updateUser(d) {
    try {
      const db = getDb();
      const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(d.id);
      if (!existing) throw new Error('المستخدم غير موجود');

      const username = d.username !== undefined ? d.username : existing.username;
      const full_name = d.full_name !== undefined ? d.full_name : existing.full_name;
      const role = d.role !== undefined ? d.role : existing.role;
      const is_active = d.is_active !== undefined ? toFlag(d.is_active) : existing.is_active;
      const language = d.language !== undefined ? d.language : (existing.language || 'ar');
      const theme = d.theme !== undefined ? d.theme : (existing.theme || 'light');
      const permissions = d.permissions !== undefined
        ? serializePermissions(d.permissions, role)
        : (role === 'admin' ? null : existing.permissions);

      // Never leave the system without an active admin
      const wasActiveAdmin = existing.role === 'admin' && Number(existing.is_active) === 1;
      const staysActiveAdmin = role === 'admin' && Number(is_active) === 1;
      if (wasActiveAdmin && !staysActiveAdmin) {
        const others = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND is_active = 1 AND id != ?").get(d.id).c;
        if (others === 0) throw new Error('يجب أن يبقى مدير نشط واحد على الأقل في النظام');
      }

      if (d.password) {
        checkPassword(d.password);
        const hash = bcrypt.hashSync(d.password, 10);
        db.prepare(`
          UPDATE users 
          SET username = ?, password_hash = ?, full_name = ?, role = ?, is_active = ?, language = ?, theme = ?, permissions = ?
          WHERE id = ?
        `).run(username, hash, full_name, role, is_active, language, theme, permissions, d.id);
      } else {
        db.prepare(`
          UPDATE users 
          SET username = ?, full_name = ?, role = ?, is_active = ?, language = ?, theme = ?, permissions = ?
          WHERE id = ?
        `).run(username, full_name, role, is_active, language, theme, permissions, d.id);
      }
      return { success: true };
    } catch (err) {
      console.error('updateUser error:', err);
      throw err;
    }
  },

  deleteUser({ id }) {
    try {
      const db = getDb();
      // Don't delete last admin
      const admins = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin' AND is_active = 1").get();
      const target = db.prepare("SELECT role, is_active FROM users WHERE id = ?").get(id);
      if (!target) throw new Error('المستخدم غير موجود');
      if (target.role === 'admin' && Number(target.is_active) === 1 && admins.count <= 1) {
        throw new Error('لا يمكن حذف المدير الوحيد في النظام');
      }
      try {
        db.prepare('DELETE FROM users WHERE id = ?').run(id);
      } catch (fkErr) {
        if (String(fkErr.message).includes('FOREIGN KEY')) {
          throw new Error('لا يمكن حذف هذا المستخدم لأن له سجل عمليات (مبيعات، صندوق...). قم بتعطيله بدلاً من ذلك');
        }
        throw fkErr;
      }
      return { success: true };
    } catch (err) {
      console.error('deleteUser error:', err);
      throw err;
    }
  },

  changePassword({ userId, currentPassword, newPassword }) {
    try {
      const db = getDb();
      const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
      if (!user) throw new Error('المستخدم غير موجود');

      if (!bcrypt.compareSync(currentPassword, user.password_hash)) {
        throw new Error('كلمة المرور الحالية غير صحيحة');
      }

      checkPassword(newPassword);
      const hash = bcrypt.hashSync(newPassword, 10);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, userId);
      return { success: true };
    } catch (err) {
      console.error('changePassword error:', err);
      throw err;
    }
  }
};

authController.PAGES = PAGES;

module.exports = authController;
