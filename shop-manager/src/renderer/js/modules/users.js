// Users Management Module
const usEsc = (s) => Utils.escapeHtml(String(s ?? ''));
const US_USERNAME_RE = /^[\p{L}\p{N}_.-]{3,32}$/u;
const US_MIN_PASSWORD = 6;

const UsersModule = {
  users: [],

  // Pages an admin can grant, grouped as they appear to the user. Labels reuse the sidebar texts (nav_*).
  PERM_GROUPS: [
    ['perm_g_sales', [['pos', 'cart'], ['customers', 'users'], ['debts', 'card'], ['exchanges', 'refresh']]],
    ['perm_g_workshop', [['repairs', 'wrench']]],
    ['perm_g_stock', [['inventory', 'box'], ['inventory_movements', 'fileText'], ['suppliers', 'truck']]],
    ['perm_g_money', [['cash', 'cash'], ['reports', 'chart'], ['zakat', 'star']]],
    ['perm_g_system', [['dashboard', 'chart'], ['settings', 'settings'], ['backup', 'database']]]
  ],
  PERM_SENSITIVE: ['reports', 'cash', 'settings', 'backup'],
  PERM_PRESETS: {
    cashier: ['dashboard', 'pos', 'customers', 'debts', 'exchanges', 'cash'],
    technician: ['dashboard', 'repairs', 'customers', 'inventory']
  },

  allPages() { return this.PERM_GROUPS.flatMap(([, pages]) => pages.map(([k]) => k)); },

  // What the user can currently open: null = full access (everything except Users)
  pagesOf(u) { return Array.isArray(u.permissions) ? u.permissions : this.allPages(); },

  currentUserId() {
    return Number(App.currentUser?.id) || null;
  },

  isSelf(u) {
    return Number(u.id) === this.currentUserId();
  },

  findUser(id) {
    return this.users.find(u => Number(u.id) === Number(id));
  },

  // Active admins other than the given user id
  activeAdminCountExcept(userId = null) {
    return this.users.filter(u =>
      u.role === 'admin' && Number(u.is_active) === 1 && Number(u.id) !== Number(userId)
    ).length;
  },

  async render() {
    document.getElementById('pageContainer').innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-title">
            <div class="page-title-icon">${Utils.icon('users', 22)}</div>
            <span>${t('users_title', 'إدارة المستخدمين')}</span>
          </div>
          <div class="page-actions">
            <button class="btn btn-primary" onclick="UsersModule.showAddUser()">+ ${t('add_user', 'إضافة مستخدم جديد')}</button>
          </div>
        </div>
        <div class="table-wrapper" id="usersTable"><div class="empty-state"><div class="loading-spinner"></div></div></div>
      </div>`;
    await this.load();
  },

  async load() {
    try {
      this.users = (await window.api.auth.getUsers()) || [];
      this.renderTable();
    } catch (e) {
      Toast.error(tf('usr_could_not_load_users', (e.message || '')));
    }
  },

  roleBadge(role) {
    const map = {
      admin: `<span class="badge badge-primary">${t('role_admin', 'مدير النظام')}</span>`,
      cashier: `<span class="badge badge-success">${t('role_cashier', 'أمين صندوق')}</span>`,
      technician: `<span class="badge badge-warning">${t('role_technician', 'فني صيانة')}</span>`
    };
    return map[role] || `<span class="badge badge-secondary">${usEsc(role)}</span>`;
  },

  canDelete(u) {
    if (this.isSelf(u)) return false;
    if (u.username === 'admin') return false;
    const isActiveAdmin = u.role === 'admin' && Number(u.is_active) === 1;
    if (isActiveAdmin && this.activeAdminCountExcept(u.id) === 0) return false;
    return true;
  },

  renderTable() {
    const el = document.getElementById('usersTable');
    if (!el) return;

    if (!this.users.length) {
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">${Utils.icon('users', 40, 1.5)}</div><div class="empty-title">${t('noData')}</div></div>`;
      return;
    }

    el.innerHTML = `
      <table class="data-table">
        <thead><tr>
          <th>${t('username')}</th>
          <th>${t('full_name')}</th>
          <th>${t('role', 'الدور')}</th>
          <th>${t('status')}</th>
          <th>${t('last_login')}</th>
          <th>${t('actions')}</th>
        </tr></thead>
        <tbody>
          ${this.users.map(u => {
      const id = Number(u.id);
      return `
            <tr>
              <td><strong>${usEsc(u.username)}</strong>${this.isSelf(u) ? ` <span class="badge badge-info">${t('usr_you')}</span>` : ''}</td>
              <td>${usEsc(u.full_name)}</td>
              <td>${this.roleBadge(u.role)}<div class="perm-summary">${this.accessSummary(u)}</div></td>
              <td>${Number(u.is_active) === 1
          ? `<span class="badge badge-success">${t('status_active', 'نشط')}</span>`
          : `<span class="badge badge-danger">${t('status_inactive', 'معطل')}</span>`}</td>
              <td style="font-size:0.82rem;color:var(--text-muted)">${u.last_login ? Utils.datetime(u.last_login) : t('never_logged_in', 'لم يسجل دخول بعد')}</td>
              <td>
                <div style="display:flex;gap:6px">
                  <button class="btn btn-sm btn-secondary" onclick="UsersModule.editUser(${id})" title="${t('edit')}">${Utils.icon('edit', 14)}</button>
                  ${u.role === 'admin' ? '' : `<button class="btn btn-sm btn-outline" onclick="UsersModule.editPermissions(${id})" title="${t('perm_btn')}">${Utils.icon('eye', 14)}</button>`}
                  <button class="btn btn-sm btn-outline" onclick="UsersModule.resetPassword(${id})" title="${t('change_password', 'تغيير كلمة المرور')}">${Utils.icon('key', 14)}</button>
                  ${this.canDelete(u) ? `<button class="btn btn-sm btn-danger" onclick="UsersModule.deleteUser(${id})" title="${t('delete')}">${Utils.icon('delete', 14)}</button>` : ''}
                </div>
              </td>
            </tr>`;
    }).join('')}
        </tbody>
      </table>`;
  },

  showAddUser() { this.showUserForm(null); },

  editUser(id) {
    const user = this.findUser(id);
    if (!user) return Toast.error(t('usr_user_not_found'));
    this.showUserForm(user);
  },

  showUserForm(user) {
    const isEdit = !!user;
    Modal.open(
      isEdit ? `${t('edit')} ${usEsc(user.username)}` : t('add_user', 'إضافة مستخدم جديد'),
      `
      <div class="form-row">
        <div class="form-group">
          <label>${t('username')} *</label>
          <input class="form-control" id="uUsername" value="${usEsc(user?.username || '')}" autocomplete="off">
        </div>
        <div class="form-group">
          <label>${t('full_name')} *</label>
          <input class="form-control" id="uFullName" value="${usEsc(user?.full_name || '')}">
        </div>
      </div>
      ${!isEdit ? `
      <div class="form-group">
        <label>${t('password')} * <span style="font-size:0.8rem;color:var(--text-muted)">${tf('usr_at_least_characters', US_MIN_PASSWORD)})</span></label>
        <input type="password" class="form-control" id="uPassword" autocomplete="new-password">
      </div>` : ''}
      <div class="form-row">
        <div class="form-group">
          <label>${t('role', 'الدور الوظيفي')}</label>
          <select class="form-control" id="uRole" onchange="UsersModule.onRoleChange(this.value)">
            <option value="admin" ${user?.role === 'admin' ? 'selected' : ''}>${t('role_admin', 'مدير النظام')}</option>
            <option value="cashier" ${user?.role === 'cashier' ? 'selected' : ''}>${t('role_cashier', 'أمين صندوق')}</option>
            <option value="technician" ${user?.role === 'technician' ? 'selected' : ''}>${t('role_technician', 'فني صيانة')}</option>
          </select>
        </div>
        <div class="form-group">
          <label>${t('status')}</label>
          <select class="form-control" id="uActive">
            <option value="1" ${!user || Number(user.is_active) === 1 ? 'selected' : ''}>${t('status_active', 'نشط')}</option>
            <option value="0" ${user && Number(user.is_active) === 0 ? 'selected' : ''}>${t('status_inactive', 'معطل')}</option>
          </select>
        </div>
      </div>
      ${this.permissionsHtml(user ? this.pagesOf(user) : this.PERM_PRESETS.cashier, user?.role || 'cashier')}`,
      `
      <button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
      <button class="btn btn-primary" onclick="UsersModule.saveUser(${user ? Number(user.id) : 0})">${t('save')}</button>`,
      'modal-lg'
    );
    this.updatePermCount();
  },

  // ---------- page permissions ----------
  accessSummary(u) {
    if (u.role === 'admin') return t('perm_full_admin');
    if (!Array.isArray(u.permissions)) return t('perm_full');
    return String(t('perm_count')).replace('{n}', u.permissions.length).replace('{total}', this.allPages().length);
  },

  permissionsHtml(selected, role) {
    const on = new Set(selected || []);
    const admin = role === 'admin';
    return `
      <section class="perm-box">
        <div class="perm-head">
          <div>
            <h4>${Utils.icon('eye', 16)} ${t('perm_title')}</h4>
            <p>${t('perm_hint')}</p>
          </div>
          <div class="perm-presets" style="display:${admin ? 'none' : ''}">
            <button type="button" class="btn btn-sm btn-secondary" onclick="UsersModule.applyPreset('all')">${t('perm_preset_all')}</button>
            <button type="button" class="btn btn-sm btn-secondary" onclick="UsersModule.applyPreset('cashier')">${t('perm_preset_cashier')}</button>
            <button type="button" class="btn btn-sm btn-secondary" onclick="UsersModule.applyPreset('technician')">${t('perm_preset_technician')}</button>
            <button type="button" class="btn btn-sm btn-secondary" onclick="UsersModule.applyPreset('none')">${t('perm_preset_none')}</button>
          </div>
        </div>
        <div class="perm-admin-note" id="permAdminNote" style="display:${admin ? '' : 'none'}">${Utils.icon('info', 15)} ${t('perm_admin_note')}</div>
        <div class="perm-groups" id="permGroups" style="display:${admin ? 'none' : ''}">
          ${this.PERM_GROUPS.map(([gKey, pages]) => `
            <div class="perm-group">
              <div class="perm-group-title">${t(gKey)}</div>
              ${pages.map(([page, icon]) => `
                <label class="perm-item">
                  <input type="checkbox" data-perm-page="${page}" ${on.has(page) ? 'checked' : ''} onchange="UsersModule.updatePermCount()">
                  <span class="perm-icon">${Utils.icon(icon, 16)}</span>
                  <span class="perm-label">${t('nav_' + page)}</span>
                  ${this.PERM_SENSITIVE.includes(page) ? `<span class="perm-tag">${t('perm_sensitive')}</span>` : ''}
                </label>`).join('')}
            </div>`).join('')}
        </div>
        <div class="perm-foot" id="permFoot" style="display:${admin ? 'none' : ''}">
          <span id="permCount"></span>
          <span class="perm-locked">${Utils.icon('key', 13)} ${t('perm_users_locked')}</span>
        </div>
      </section>`;
  },

  readPermissions() {
    return [...document.querySelectorAll('[data-perm-page]')].filter(i => i.checked).map(i => i.dataset.permPage);
  },

  updatePermCount() {
    const el = document.getElementById('permCount');
    if (!el) return;
    const n = this.readPermissions().length;
    el.textContent = String(t('perm_count')).replace('{n}', n).replace('{total}', this.allPages().length);
    el.classList.toggle('perm-count-zero', n === 0);
  },

  applyPreset(name) {
    const pages = name === 'all' ? this.allPages() : (name === 'none' ? [] : this.PERM_PRESETS[name] || []);
    document.querySelectorAll('[data-perm-page]').forEach(i => { i.checked = pages.includes(i.dataset.permPage); });
    this.updatePermCount();
  },

  onRoleChange(role) {
    const admin = role === 'admin';
    ['permGroups', 'permFoot'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.display = admin ? 'none' : '';
    });
    const note = document.getElementById('permAdminNote');
    if (note) note.style.display = admin ? '' : 'none';
    document.querySelectorAll('.perm-presets').forEach(el => { el.style.display = admin ? 'none' : ''; });
  },

  editPermissions(id) {
    const user = this.findUser(id);
    if (!user) return Toast.error(t('usr_user_not_found'));
    if (user.role === 'admin') return Toast.info(t('perm_admin_note'));
    Modal.open(
      String(t('perm_modal_title')).replace('{v}', usEsc(user.full_name || user.username)),
      this.permissionsHtml(this.pagesOf(user), user.role),
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
       <button class="btn btn-primary" onclick="UsersModule.savePermissions(${Number(id)})">${t('save')}</button>`,
      'modal-lg'
    );
    this.updatePermCount();
  },

  async savePermissions(id) {
    const pages = this.readPermissions();
    if (!pages.length) return Toast.error(t('perm_need_one'));
    try {
      Loading.show();
      await window.api.auth.updateUser({ id: Number(id), permissions: pages });
      Loading.hide();
      Modal.close();
      Toast.success(t('perm_saved'));
      await this.load();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('error'));
    }
  },

  async saveUser(id) {
    const username = document.getElementById('uUsername').value.trim();
    const fullName = document.getElementById('uFullName').value.trim();
    const role = document.getElementById('uRole').value;
    const isActive = document.getElementById('uActive').value === '1' ? 1 : 0;

    if (!US_USERNAME_RE.test(username)) return Toast.error(t('usr_username_must_be_3_to_32'));
    if (!fullName) return Toast.error(t('usr_enter_the_full_name'));
    const permissions = role === 'admin' ? null : this.readPermissions();
    if (permissions && !permissions.length) return Toast.error(t('perm_need_one'));

    try {
      Loading.show();
      if (id) {
        const current = this.findUser(id);
        if (!current) throw new Error(t('usr_user_not_found'));

        if (this.isSelf(current) && (role !== current.role || isActive === 0)) {
          throw new Error(t('usr_you_cant_deactivate_your_own_account'));
        }
        const wasActiveAdmin = current.role === 'admin' && Number(current.is_active) === 1;
        const staysActiveAdmin = role === 'admin' && isActive === 1;
        if (wasActiveAdmin && !staysActiveAdmin && this.activeAdminCountExcept(id) === 0) {
          throw new Error(t('usr_at_least_one_active_admin_must'));
        }

        await window.api.auth.updateUser({ id: Number(id), username, full_name: fullName, role, is_active: isActive, permissions });
        Toast.success(t('usr_user_updated'));
      } else {
        const password = document.getElementById('uPassword').value;
        if (password.length < US_MIN_PASSWORD) throw new Error(`${tf('usr_the_password_must_be_at_least', US_MIN_PASSWORD)}`);
        await window.api.auth.createUser({ username, full_name: fullName, password, role, permissions });
        Toast.success(t('usr_user_added'));
      }
      Loading.hide();
      Modal.close();
      await this.load();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('error'));
    }
  },

  resetPassword(id) {
    const user = this.findUser(id);
    if (!user) return Toast.error(t('usr_user_not_found'));
    Modal.open(
      `${tf('usr_change_password_for', usEsc(user.username))}`,
      `
      <div class="form-group">
        <label>${t('usr_new_password')} * <span style="font-size:0.8rem;color:var(--text-muted)">${tf('usr_at_least_characters', US_MIN_PASSWORD)})</span></label>
        <input type="password" class="form-control" id="uNewPassword" autocomplete="new-password">
      </div>
      <div class="form-group">
        <label>${t('confirm_password')} *</label>
        <input type="password" class="form-control" id="uConfirmPassword" autocomplete="new-password">
      </div>`,
      `
      <button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
      <button class="btn btn-primary" onclick="UsersModule.savePassword(${Number(id)})">${t('usr_update_password')}</button>`
    );
  },

  async savePassword(id) {
    const pw = document.getElementById('uNewPassword').value;
    const confirm = document.getElementById('uConfirmPassword').value;
    if (pw.length < US_MIN_PASSWORD) return Toast.error(`${tf('usr_the_password_must_be_at_least', US_MIN_PASSWORD)}`);
    if (pw !== confirm) return Toast.error(t('usr_the_passwords_dont_match'));

    try {
      Loading.show();
      // updateUser keeps the other fields when only id and password are sent
      await window.api.auth.updateUser({ id: Number(id), password: pw });
      Loading.hide();
      Modal.close();
      Toast.success(t('usr_password_changed'));
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('error'));
    }
  },

  deleteUser(id) {
    const user = this.findUser(id);
    if (!user) return Toast.error(t('usr_user_not_found'));
    if (!this.canDelete(user)) return Toast.error(t('usr_this_user_cant_be_deleted'));

    Modal.confirm(`${t('usr_delete_the_user')} "${user.username}"${t('sup_question_mark')}`, async () => {
      try {
        Loading.show();
        await window.api.auth.deleteUser({ id: Number(id) });
        Loading.hide();
        Toast.success(t('usr_user_deleted'));
        await this.load();
      } catch (e) {
        Loading.hide();
        Toast.error(e.message || t('error'));
      }
    });
  }
};