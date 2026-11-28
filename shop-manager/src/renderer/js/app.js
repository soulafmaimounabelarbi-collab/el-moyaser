// =============================================
// App - Main Application Controller
// =============================================
const App = {
  currentUser: null,
  currentPage: 'dashboard',
  settings: {},

  async init() {
    // Load settings
    try {
      const settingsArr = await window.api.settings.getAll();
      settingsArr.forEach(s => { this.settings[s.key] = s.value; });
      // No built-in key: each shop enters its own Gemini key (saved in settings).
      const key = this.settings.gemini_api_key || '';
      if (key) localStorage.setItem('gemini_api_key', key);
      else localStorage.removeItem('gemini_api_key');
    } catch(e) {
      console.warn('Settings load failed:', e);
    }

    // Apply saved theme and lang
    const lang = this.settings.default_language || 'ar';
    const theme = this.settings.default_theme || 'light';
    I18n.setLang(lang);
    this.applyTheme(theme);

    // Apply global shop branding to titlebar, sidebar, and window
    this.updateGlobalUI();

    // Restore sidebar collapse state
    this.initSidebarState();

    // Setup global keyboard shortcuts
    this.initKeyboardShortcuts();

    // Login form handler
    document.getElementById('loginForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      await this.handleLogin();
    });

    console.log('App initialized with smooth UX engine');
  },

  updateGlobalUI() {
    const shopName = (this.settings && this.settings.shop_name) ? String(this.settings.shop_name).trim() : '';
    const shopPhone = (this.settings && this.settings.shop_phone) ? String(this.settings.shop_phone).trim() : '';
    const shopAddr = (this.settings && this.settings.shop_address) ? String(this.settings.shop_address).trim() : '';
    const appBaseName = t('appName', 'الميسر');

    // 1. Top Titlebar Shop Title
    const headerTitle = document.getElementById('headerMainTitle');
    if (headerTitle) {
      if (shopName) {
        headerTitle.innerHTML = `<strong style="color:var(--primary-light, #a5b4fc)">${Utils.escapeHtml(shopName)}</strong> <span style="font-size:0.75rem;opacity:0.6;font-weight:normal">| ${appBaseName}</span>`;
      } else {
        headerTitle.textContent = appBaseName;
      }
    }
    const headerBadge = document.getElementById('headerShopBadge');
    if (headerBadge) {
      headerBadge.style.display = 'none';
    }

    // 2. Sidebar Brand Card
    const sbName = document.getElementById('sidebarShopName');
    const sbSub = document.getElementById('sidebarShopSub');
    if (sbName) sbName.textContent = shopName || appBaseName;
    if (sbSub) sbSub.textContent = shopAddr || shopPhone || t('app_subtitle', 'إدارة المحل والورشة');

    // Brand Logo in sidebar & login
    const logoSrc = (this.settings && this.settings.shop_logo) ? this.settings.shop_logo : '../assets/logo.png';
    const loginLogo = document.getElementById('loginLogoImg');
    if (loginLogo && loginLogo.src !== logoSrc) loginLogo.src = logoSrc;
    const sbLogo = document.getElementById('sidebarLogoImg');
    if (sbLogo && sbLogo.src !== logoSrc) sbLogo.src = logoSrc;

    // 3. Login Screen Shop Title
    const loginTitle = document.getElementById('loginShopTitle');
    if (loginTitle) loginTitle.textContent = shopName || appBaseName;

    // 4. Window Document Title
    const titleKey = this.currentPage + '_title';
    const pageTitle = t(titleKey) || t('nav_' + this.currentPage) || this.currentPage;
    const baseApp = shopName ? `${shopName} | ${appBaseName}` : appBaseName;
    document.title = `${pageTitle} - ${baseApp}`;
  },

  async handleLogin() {
    const username = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value;
    const errEl = document.getElementById('loginError');

    if (!username || !password) {
      errEl.textContent = t('required');
      errEl.style.display = 'block';
      return;
    }

    try {
      Loading.show();
      if (!window.api || !window.api.auth) {
        throw new Error(t('app_could_not_connect_to_the_system'));
      }
      const result = await window.api.auth.login({ username, password });
      Loading.hide();

      if (result.success) {
        this.currentUser = result.user;
        // Apply user's preferred lang/theme
        if (result.user.language) I18n.setLang(result.user.language);
        if (result.user.theme) this.applyTheme(result.user.theme);

        errEl.style.display = 'none';
        this.showMainApp();
      } else {
        errEl.textContent = t('invalidCredentials');
        errEl.style.display = 'block';
      }
    } catch(e) {
      Loading.hide();
      errEl.textContent = I18n.translateMessage(e.message) || t('error');
      errEl.style.display = 'block';
    }
  },

  showMainApp() {
    document.getElementById('loginScreen').style.display = 'none';
    document.getElementById('mainApp').style.display = 'flex';

    // Update user info in titlebar
    document.getElementById('currentUserName').textContent = this.currentUser.full_name;
    document.getElementById('currentUserRole').textContent = t(`role_${this.currentUser.role}`);

    // Update global shop branding
    this.updateGlobalUI();

    // Show only the pages this account may see (chosen by the administrator)
    this.applyPermissions();

    // Start on the dashboard, or on the first page the account can open
    this.navigate(this.canSee('dashboard') ? 'dashboard' : (this.firstAllowedPage() || 'dashboard'));
    this.updateBadges();

    // Refresh badges every 60s
    setInterval(() => this.updateBadges(), 60000);
  },

  async logout() {
    Modal.confirm(tf('app_question_mark', t('logout')), async () => {
      if (this.currentUser) {
        await window.api.auth.logout({ userId: this.currentUser.id });
      }
      this.currentUser = null;
      document.getElementById('mainApp').style.display = 'none';
      document.getElementById('loginScreen').style.display = 'flex';
      document.getElementById('loginForm').reset();
      document.getElementById('loginError').style.display = 'none';
    });
  },

  async reloadSettings() {
    try {
      if (window.api && window.api.settings && window.api.settings.getAll) {
        const settingsArr = await window.api.settings.getAll();
        if (Array.isArray(settingsArr)) {
          settingsArr.forEach(s => {
            if (s && s.key) this.settings[s.key] = s.value;
          });
        }
      }
    } catch(e) { console.warn('Settings reload failed:', e); }
  },

  // ---------- Page permissions ----------
  // Same order as the sidebar. "users" is admin-only and never granted.
  PAGES: ['dashboard', 'inventory', 'inventory_movements', 'pos', 'repairs', 'customers', 'debts',
    'exchanges', 'suppliers', 'cash', 'reports', 'zakat', 'settings', 'backup'],

  isAdmin() { return this.currentUser?.role === 'admin'; },

  // null permissions = every page except Users (accounts created before permissions existed)
  canSee(page) {
    if (!this.currentUser) return false;
    if (this.isAdmin()) return true;
    if (page === 'users' || page === 'devices') return false; // manager only
    const p = this.currentUser.permissions;
    return !Array.isArray(p) || p.includes(page);
  },

  firstAllowedPage() {
    return this.PAGES.find(p => this.canSee(p)) || null;
  },

  applyPermissions() {
    document.querySelectorAll('.nav-item[data-page]').forEach(el => {
      el.style.display = this.canSee(el.dataset.page) ? '' : 'none';
    });
    document.querySelectorAll('.fast-action-pill.pos, .fast-action-pill.repairs').forEach(el => {
      el.style.display = this.canSee(el.classList.contains('pos') ? 'pos' : 'repairs') ? '' : 'none';
    });
  },

  async navigate(page, params = {}) {
    // Pages the account may not see (sidebar, shortcuts, links inside pages) are blocked here
    if (this.currentUser && !this.canSee(page)) {
      const fallback = this.firstAllowedPage();
      if (this.currentPage) Toast.warning(t('perm_no_access'));
      if (!fallback) {
        const c = document.getElementById('pageContainer');
        if (c) c.innerHTML = `<div class="page"><div class="empty-state"><div class="empty-icon">${Utils.icon('alertCircle', 36, 1.5)}</div><div class="empty-title">${t('perm_none_page')}</div></div></div>`;
        return;
      }
      if (this.currentPage && this.canSee(this.currentPage)) return; // stay where we are
      page = fallback;
    }
    this.currentPage = page;

    // Always fetch latest settings from database so every page stays in sync
    await this.reloadSettings();

    // Update global UI & document title
    this.updateGlobalUI();

    // Refresh notification badges
    this.updateBadges();

    // Update nav active state
    document.querySelectorAll('.nav-item').forEach(el => {
      el.classList.toggle('active', el.dataset.page === page);
    });

    // Render page
    const container = document.getElementById('pageContainer');
    if (!container) return;
    container.innerHTML = '';

    const modules = {
      dashboard:           (p) => DashboardModule.render(p),
      inventory:           (p) => InventoryModule.render(p),
      inventory_movements: (p) => InventoryMovementsModule.render(p),
      pos:                 (p) => POSModule.render(p),
      repairs:             (p) => RepairsModule.render(p),
      customers:           (p) => CustomersModule.render(p),
      suppliers:           (p) => SuppliersModule.render(p),
      debts:               (p) => DebtsModule.render(p),
      exchanges:           (p) => ExchangesModule.render(p),
      cash:                (p) => CashModule.render(p),
      reports:             (p) => ReportsModule.render(p),
      zakat:               (p) => ZakatModule.render(p),
      users:               (p) => UsersModule.render(p),
      settings:            (p) => SettingsModule.render(p),
      backup:              (p) => BackupModule.render(p),
      devices:             (p) => DevicesModule.render(p),
    };

    if (modules[page]) {
      try {
        await modules[page](params);
      } catch (err) {
        console.error('Module render error:', err);
      }
    } else {
      container.innerHTML = `<div class="page"><div class="empty-state"><div class="empty-icon">${Utils.icon('wrench', 36, 1.5)}</div><div class="empty-title">${t('under_development') || 'قيد التطوير'}</div></div></div>`;
    }

    I18n.applyTranslations();

    // Re-apply shop branding and titles after translations
    this.updateGlobalUI();

    // Smooth scroll to top on navigation
    const contentArea = document.getElementById('contentArea');
    if (contentArea) contentArea.scrollTo({ top: 0, behavior: 'smooth' });
  },

  async updateBadges() {
    try {
      const lowStock = await window.api.inventory.getLowStock();
      const badge = document.getElementById('lowStockBadge');
      if (badge) {
        badge.textContent = lowStock.length;
        badge.style.display = lowStock.length > 0 ? 'inline' : 'none';
      }
    } catch(e) {}

    try {
      const repairs = await window.api.repair.getRepairs({ status: 'ready' });
      const badge = document.getElementById('readyRepairsBadge');
      if (badge) {
        badge.textContent = repairs.length;
        badge.style.display = repairs.length > 0 ? 'inline' : 'none';
      }
    } catch(e) {}
  },

  toggleTheme() {
    const isDark = document.body.classList.contains('theme-dark');
    this.applyTheme(isDark ? 'light' : 'dark');
    // Save preference
    window.api.settings.set({ key: 'default_theme', value: isDark ? 'light' : 'dark' });
    if (this.currentUser) {
      window.api.auth.updateUser({ id: this.currentUser.id, theme: isDark ? 'light' : 'dark' });
    }
  },

  applyTheme(theme) {
    document.body.classList.toggle('theme-dark', theme === 'dark');
    document.body.classList.toggle('theme-light', theme === 'light');
    const btn = document.getElementById('themeToggleBtn');
    if (btn) btn.innerHTML = theme === 'dark' ? Utils.icon('sun', 18, 2) : Utils.icon('moon', 18, 2);
    if (this.currentUser && this.currentUser.theme !== theme) {
      this.currentUser.theme = theme;
      window.api?.auth?.updateUser({ id: this.currentUser.id, theme: theme }).catch(() => {});
    }
  },

  setLang(lang) {
    I18n.setLang(lang);
    this.settings.default_language = lang;
    window.api?.settings?.set({ key: 'default_language', value: lang });
    if (this.currentUser) {
      this.currentUser.language = lang;
      window.api?.auth?.updateUser({ id: this.currentUser.id, language: lang });
      // Update role text if visible
      const roleEl = document.getElementById('currentUserRole');
      if (roleEl && this.currentUser.role) {
        roleEl.textContent = t(`role_${this.currentUser.role}`);
      }
    }
    // Update global UI
    this.updateGlobalUI();
    // Re-render current page
    if (this.currentPage) {
      this.navigate(this.currentPage);
    }
    // If movements modal is open, refresh it in the new language
    if (document.getElementById('movementsTableWrap') && window.InventoryModule) {
      InventoryModule.showMovements(InventoryModule.currentMovementsQuery);
    }
  },

  // ─── Sidebar Smooth Collapse Engine ─────────────────────────────────────────
  initSidebarState() {
    const isCollapsed = localStorage.getItem('sidebar_collapsed') === 'true';
    if (isCollapsed) {
      this.setSidebarCollapsed(true);
    }
  },

  toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const isCurrentlyCollapsed = sidebar?.classList.contains('collapsed');
    this.setSidebarCollapsed(!isCurrentlyCollapsed);
  },

  setSidebarCollapsed(collapsed) {
    const sidebar = document.getElementById('sidebar');
    const appLayout = document.getElementById('appLayout');
    const toggleBtn = document.getElementById('sidebarToggleBtn');

    if (sidebar) sidebar.classList.toggle('collapsed', collapsed);
    if (appLayout) appLayout.classList.toggle('sidebar-collapsed', collapsed);
    if (toggleBtn) {
      const isRtl = document.documentElement.dir === 'rtl' || document.body.dataset.lang === 'ar';
      toggleBtn.innerHTML = collapsed 
        ? (isRtl ? '&#9664;' : '&#9654;') 
        : '<span class="toggle-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/></svg></span>';
    }
    localStorage.setItem('sidebar_collapsed', collapsed ? 'true' : 'false');
  },

  // ─── Fullscreen Toggle ──────────────────────────────────────────────────────
  toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      const btn = document.getElementById('fullscreenBtn');
      if (btn) btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>';
    } else {
      if (document.exitFullscreen) document.exitFullscreen();
      const btn = document.getElementById('fullscreenBtn');
      if (btn) btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>';
    }
  },

  // ─── Quick Page Search Helper ───────────────────────────────────────────────
  focusPageSearch() {
    const searchInputs = [
      '#posSearch', '#inventorySearch', '#repairSearch', '#debtSearch',
      '#customerSearch', '#supplierSearch', '.search-input', 'input[type="search"]'
    ];
    for (const sel of searchInputs) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) {
        el.focus();
        el.select();
        // Visual pulse
        el.style.transition = 'box-shadow 0.2s ease';
        el.style.boxShadow = '0 0 0 4px rgba(99,102,241,0.35)';
        setTimeout(() => { el.style.boxShadow = ''; }, 600);
        return true;
      }
    }
    return false;
  },

  // ─── Keyboard Shortcuts Modal ───────────────────────────────────────────────
  showShortcutsModal() {
    Modal.open(
      t('shortcuts_guide_title', 'دليل اختصارات لوحة المفاتيح السريعة'),
      `
      <div style="font-size:0.88rem;line-height:1.7">
        <p style="color:var(--text-muted);margin-bottom:14px">
          ${t('shortcuts_guide_desc', 'صُممت هذه الاختصارات لتسريع عملك اليومي في المتجر وإنجاز المبيعات والطباعة بلمح البصر:')}
        </p>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px">
          <div style="background:linear-gradient(135deg,rgba(99,102,241,0.15),rgba(99,102,241,0.05));border:1px solid rgba(99,102,241,0.35);border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
            <span style="font-weight:700;color:var(--primary)">${t('sc_print_receipt', 'طباعة الوصل المالي فوراً')}</span>
            <kbd class="shortcut-key" style="background:var(--primary);color:#fff">Ctrl + P</kbd>
          </div>
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
            <span style="font-weight:700;color:var(--primary)">${t('sc_pos', 'نقطة البيع السريعة (POS)')}</span>
            <kbd class="shortcut-key" style="background:var(--primary);color:#fff">F2</kbd>
          </div>
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
            <span style="font-weight:700;color:var(--success)">${t('sc_repairs', 'طلبات ورشة الصيانة')}</span>
            <kbd class="shortcut-key" style="background:var(--success);color:#fff">F4</kbd>
          </div>
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
            <span>${t('sc_dashboard', 'لوحة التحكم الرئيسية')}</span>
            <kbd class="shortcut-key">F1</kbd>
          </div>
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
            <span>${t('sc_inventory', 'إدارة المخزون والمنتجات')}</span>
            <kbd class="shortcut-key">F3</kbd>
          </div>
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
            <span>${t('sc_debts', 'سجل الديون والمستحقات')}</span>
            <kbd class="shortcut-key">F6</kbd>
          </div>
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
            <span>${t('sc_cash', 'الصندوق والمناوبات اليومية')}</span>
            <kbd class="shortcut-key">F7</kbd>
          </div>
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
            <span>${t('sc_reports', 'تقارير المبيعات والأرباح')}</span>
            <kbd class="shortcut-key">F9</kbd>
          </div>
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
            <span>${t('sc_sidebar', 'طي / توسيع القائمة الجانبية')}</span>
            <kbd class="shortcut-key">Ctrl + B</kbd>
          </div>
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
            <span>${t('sc_search', 'التركيز السريع على مربع البحث')}</span>
            <kbd class="shortcut-key">Ctrl + F / /</kbd>
          </div>
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
            <span>${t('sc_close', 'إغلاق أي نافذة منبثقة')}</span>
            <kbd class="shortcut-key">Esc</kbd>
          </div>
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">
            <span>${t('sc_fullscreen', 'ملء الشاشة بالكامل')}</span>
            <kbd class="shortcut-key">F11</kbd>
          </div>
        </div>
      </div>
      `,
      `<button class="btn btn-primary" onclick="Modal.close()">${t('confirm')}</button>`
    );
  },

  // ─── Global Keyboard Event Engine ───────────────────────────────────────────
  initKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
      // Don't intercept if login screen is active
      const loginScreen = document.getElementById('loginScreen');
      if (loginScreen && loginScreen.style.display !== 'none') return;

      const isInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);

      // Escape always closes any open modal
      if (e.key === 'Escape') {
        const modal = document.getElementById('globalModal');
        if (modal && modal.style.display !== 'none') {
          e.preventDefault();
          Modal.close();
          return;
        }
      }

      // Ctrl + P or Cmd + P: Print receipt or active document
      if ((e.ctrlKey || e.metaKey) && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();

        // 1. If a receipt modal is currently open on screen
        const receiptContent = document.getElementById('receiptContent');
        if (receiptContent) {
          if (typeof POSModule !== 'undefined' && POSModule.printReceipt) {
            POSModule.printReceipt();
          } else {
            window.print();
          }
          return;
        }

        // 2. If on POS page
        if (this.currentPage === 'pos' && typeof POSModule !== 'undefined') {
          if (POSModule.cart && POSModule.cart.length > 0) {
            // Cart has items: complete sale and immediately print receipt
            POSModule.completeSale(true);
          } else if (POSModule.lastSale) {
            // Cart empty: reprint last receipt
            POSModule.reprintLastReceipt();
          } else {
            Toast.info(t('app_add_products_to_the_cart_to'));
          }
          return;
        }

        // 3. If any modal has a print button
        const modalPrintBtn = document.querySelector('.modal-footer button[onclick*="print"]');
        if (modalPrintBtn) {
          modalPrintBtn.click();
          return;
        }

        Toast.info(t('app_the_ctrl_p_shortcut_prints_the'));
        return;
      }

      // Ctrl + K or Cmd + K: Shortcuts dialog
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        this.showShortcutsModal();
        return;
      }

      // Ctrl + B: Toggle sidebar
      if ((e.ctrlKey || e.metaKey) && (e.key === 'b' || e.key === 'B')) {
        e.preventDefault();
        this.toggleSidebar();
        return;
      }

      // Quick Search focus with '/' or Ctrl+F
      if (!isInput && (e.key === '/' || ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')))) {
        if (this.focusPageSearch()) {
          e.preventDefault();
          return;
        }
      }

      // Function Keys navigation (F1 - F9)
      switch (e.key) {
        case 'F1':
          e.preventDefault();
          this.navigate('dashboard');
          break;
        case 'F2':
          e.preventDefault();
          this.navigate('pos');
          break;
        case 'F3':
          e.preventDefault();
          this.navigate('inventory');
          break;
        case 'F4':
          e.preventDefault();
          this.navigate('repairs');
          break;
        case 'F6':
          e.preventDefault();
          this.navigate('debts');
          break;
        case 'F7':
          e.preventDefault();
          this.navigate('cash');
          break;
        case 'F9':
          e.preventDefault();
          this.navigate('reports');
          break;
        case 'F11':
          e.preventDefault();
          this.toggleFullscreen();
          break;
      }
    });
  }
};

// Initialize on load
window.addEventListener('DOMContentLoaded', () => App.init());
