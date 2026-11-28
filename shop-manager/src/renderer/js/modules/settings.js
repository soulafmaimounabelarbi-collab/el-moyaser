// =============================================
// Settings Module — وحدة إعدادات النظام الشاملة
// =============================================
const SettingsModule = {
  settings: {},
  currentTab: 'general',
  waPollTimer: null,

  async render() {
    this.clearWhatsAppTimer();

    // Bind Ctrl+S shortcut for instant saving
    if (!this._keydownBound) {
      this._keydownBound = true;
      document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
          const page = document.getElementById('settingsPage');
          if (page && page.offsetParent !== null) {
            e.preventDefault();
            this.saveAll();
          }
        }
      });
    }

    const container = document.getElementById('pageContainer');
    container.innerHTML = `
      <div class="page" id="settingsPage">
        <!-- Page Header -->
        <div class="page-header" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:20px">
          <div class="page-title" style="display:flex;align-items:center;gap:12px">
            <div class="page-title-icon" style="width:44px;height:44px;border-radius:12px;background:rgba(99,102,241,0.12);color:var(--primary);display:flex;align-items:center;justify-content:center">
              ${Utils.icon('settings', 24)}
            </div>
            <div>
              <span style="font-weight:800;font-size:1.35rem;color:var(--text-primary)">${t('settings_title') || 'إعدادات النظام'}</span>
              <p style="font-size:0.85rem;color:var(--text-secondary);margin:2px 0 0">${t('settings_subtitle') || 'تخصيص بيانات المحل، الفواتير، واتساب، والمخزون'}</p>
            </div>
          </div>
          <div class="page-actions" style="display:flex;gap:10px;flex-wrap:wrap">
            <button class="btn btn-secondary" onclick="SettingsModule.confirmResetDefaults()" title="${t('btn_reset_defaults') || 'استعادة الإعدادات الافتراضية'}">
              ${Utils.icon('refresh', 14)} <span>${t('btn_reset_defaults') || 'استعادة الافتراضي'}</span>
            </button>
            <button class="btn btn-primary btn-save-action" onclick="SettingsModule.saveAll(this)" style="display:inline-flex;align-items:center;gap:6px">
              ${Utils.icon('check', 16)} <span>${t('save_settings') || 'حفظ جميع الإعدادات'}</span>
            </button>
          </div>
        </div>

        <!-- Settings Navigation Tabs -->
        <div class="tabs" style="display:flex;gap:6px;padding:6px;background:var(--bg-secondary);border-radius:10px;border:1px solid var(--border);margin-bottom:20px;flex-wrap:wrap" id="settingsTabsBar">
          <button type="button" class="tab-btn ${this.currentTab === 'general' ? 'active' : ''}" id="tabBtn_general" onclick="SettingsModule.switchTab('general')" style="display:inline-flex;align-items:center;gap:6px">
            ${Utils.icon('store', 16)} <span>${t('tab_general') || 'بيانات المحل والفاتورة'}</span>
          </button>
          <button type="button" class="tab-btn ${this.currentTab === 'inventory' ? 'active' : ''}" id="tabBtn_inventory" onclick="SettingsModule.switchTab('inventory')" style="display:inline-flex;align-items:center;gap:6px">
            ${Utils.icon('box', 16)} <span>${t('tab_inventory') || 'المخزون والزكاة'}</span>
          </button>
          <button type="button" class="tab-btn ${this.currentTab === 'whatsapp' ? 'active' : ''}" id="tabBtn_whatsapp" onclick="SettingsModule.switchTab('whatsapp')" style="display:inline-flex;align-items:center;gap:6px">
            ${Utils.icon('messageCircle', 16)} <span>${t('tab_notifications') || 'واتساب وSMS'}</span>
          </button>
          <button type="button" class="tab-btn ${this.currentTab === 'backup' ? 'active' : ''}" id="tabBtn_backup" onclick="SettingsModule.switchTab('backup')" style="display:inline-flex;align-items:center;gap:6px">
            ${Utils.icon('database', 16)} <span>${t('tab_backup') || 'النسخ الاحتياطي والشبكة'}</span>
          </button>
        </div>

        <!-- Tab Contents Container -->
        <div id="settingsTabContent">
          <div class="empty-state"><div class="loading-spinner"></div></div>
        </div>
      </div>
    `;

    await this.load();
  },

  clearWhatsAppTimer() {
    if (this.waPollTimer) {
      clearInterval(this.waPollTimer);
      this.waPollTimer = null;
    }
  },

  async load() {
    try {
      Loading.show();
      const list = await window.api.settings.getAll();
      Loading.hide();

      const defaults = {
        shop_name: t('rp_default_shop'),
        shop_address: '',
        shop_phone: '',
        shop_email: '',
        shop_tax_number: '',
        shop_logo: '',
        default_language: 'ar',
        default_theme: 'light',
        currency_symbol: 'د.ج',
        receipt_paper_size: '80mm',
        receipt_footer: t('receipt_thank_you'),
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

      this.settings = Object.assign({}, defaults, App?.settings || {});
      if (Array.isArray(list)) {
        list.forEach(item => {
          if (item && item.key) this.settings[item.key] = item.value;
        });
      }

      // Synchronize default_language with currently active application language
      const activeLang = (typeof I18n !== 'undefined' && I18n.getLang) ? I18n.getLang() : null;
      if (activeLang) {
        this.settings.default_language = activeLang;
      }

      this.renderCurrentTab();
    } catch (e) {
      Loading.hide();
      console.error('Settings load error:', e);
      Toast.error(`${t('settings_load_error', 'فشل تحميل الإعدادات:')} ${e.message || ''}`);
    }
  },

  // Collect values currently typed into DOM before switching tabs or saving
  collectValuesFromDOM() {
    const keys = [
      'shop_name', 'shop_phone', 'shop_email', 'shop_address', 'shop_tax_number', 'shop_logo',
      'currency_symbol', 'currency_code', 'tax_rate', 'receipt_paper_size', 'receipt_footer',
      'default_language', 'default_theme',
      'low_stock_threshold', 'expiring_days_threshold', 'zakat_nisab_gold', 'gold_price_per_gram',
      'sms_provider', 'sms_android_url', 'sms_android_key', 'sms_api_key', 'sms_auth_token', 'sms_sender_id',
      'default_message_language', 'repair_default_payment_terms',
      'backup_frequency', 'backup_path',
      'server_mode', 'server_ip', 'server_port'
    ];

    keys.forEach(k => {
      const el = document.getElementById(`set_${k}`);
      if (el) {
        this.settings[k] = el.value !== undefined ? el.value.trim() : '';
      }
    });

    const themeChecked = document.querySelector('input[name="set_theme"]:checked');
    if (themeChecked) {
      this.settings['default_theme'] = themeChecked.value;
    }
  },

  async switchTab(tabName) {
    // 1. Save currently rendered inputs into memory before clearing DOM
    this.collectValuesFromDOM();

    // Auto-persist silently to database so changes are always stored
    try {
      if (this.settings && this.settings.shop_name && window.api?.settings?.set) {
        await window.api.settings.set({ settings: this.settings });
        if (window.App) Object.assign(App.settings, this.settings);
      }
    } catch (e) {
      console.warn('Auto-save on tab switch warning:', e);
    }

    // 2. Clear WhatsApp polling if switching away from WhatsApp
    if (tabName !== 'whatsapp') {
      this.clearWhatsAppTimer();
    }

    // 3. Switch active tab UI
    this.currentTab = tabName;
    const bar = document.getElementById('settingsTabsBar');
    if (bar) {
      bar.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    }
    const activeBtn = document.getElementById(`tabBtn_${tabName}`);
    if (activeBtn) activeBtn.classList.add('active');

    // 4. Render new tab with persisted values
    this.renderCurrentTab();
  },

  getTabSaveBarHtml() {
    return `
      <div class="settings-save-bar" style="margin-top:22px;display:flex;justify-content:space-between;align-items:center;padding:16px 20px;background:var(--bg-surface);border:1px solid var(--border);border-radius:12px;box-shadow:0 4px 14px rgba(0,0,0,0.05);flex-wrap:wrap;gap:14px">
        <div style="display:flex;align-items:center;gap:12px">
          <div style="width:42px;height:42px;border-radius:10px;background:rgba(99,102,241,0.12);display:flex;align-items:center;justify-content:center;color:var(--primary)">
            ${Utils.icon('save', 22)}
          </div>
          <div>
            <div style="font-weight:700;color:var(--text-primary);font-size:0.98rem">${t('confirm_save_settings', 'تأكيد وحفظ الإعدادات')}</div>
            <div style="font-size:0.8rem;color:var(--text-secondary);margin-top:2px">
              ${t('save_shortcut_hint', 'احفظ التغييرات الآن أو عبر الاختصار')} <kbd style="background:var(--bg-secondary);border:1px solid var(--border);padding:2px 6px;border-radius:4px;font-size:0.75rem;font-weight:700">Ctrl + S</kbd>
            </div>
          </div>
        </div>
        <div style="display:flex;gap:10px;align-items:center">
          <button type="button" class="btn btn-secondary btn-sm" onclick="SettingsModule.confirmResetDefaults()" title="${t('reset_defaults', 'استعادة الإعدادات الافتراضية')}">
            ${Utils.icon('refresh', 14)} <span>${t('reset_defaults', 'استعادة الافتراضي')}</span>
          </button>
          <button type="button" class="btn btn-primary btn-save-action" onclick="SettingsModule.saveAll(this)" style="display:inline-flex;align-items:center;gap:8px;padding:10px 24px;font-size:0.95rem;font-weight:700;border-radius:8px;box-shadow:0 2px 8px rgba(99,102,241,0.25)">
            ${Utils.icon('check', 18)} <span>${t('save_all_changes', 'حفظ جميع التغييرات')}</span>
          </button>
        </div>
      </div>
    `;
  },

  attachLiveListeners() {
    const content = document.getElementById('settingsTabContent');
    if (!content) return;

    const inputs = content.querySelectorAll('input, select, textarea');
    inputs.forEach(input => {
      const handler = () => {
        const id = input.id;
        if (id && id.startsWith('set_')) {
          const key = id.replace('set_', '');
          this.settings[key] = input.value !== undefined ? input.value.trim() : '';
        }
      };
      input.addEventListener('input', handler);
      input.addEventListener('change', async () => {
        handler();
        try {
          if (this.settings && this.settings.shop_name && window.api?.settings?.set) {
            await window.api.settings.set({ settings: this.settings });
            if (window.App) Object.assign(App.settings, this.settings);
          }
        } catch (_) {}
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && input.tagName !== 'TEXTAREA') {
          e.preventDefault();
          this.saveAll();
        }
      });
    });
  },

  renderCurrentTab() {
    if (this.currentTab === 'appearance' || !['general', 'inventory', 'whatsapp', 'backup'].includes(this.currentTab)) {
      this.currentTab = 'general';
    }
    const s = this.settings;
    const content = document.getElementById('settingsTabContent');
    if (!content) return;

    if (this.currentTab === 'general') {
      content.innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:18px">
          <!-- معلومات المحل الأساسية -->
          <div class="card" style="padding:16px;background:var(--bg-surface);border-radius:10px;display:flex;flex-direction:column;justify-content:space-between">
            <div>
              <div class="card-header" style="margin-bottom:14px;border-bottom:1px solid var(--border);padding-bottom:8px">
                <span class="card-title" style="font-weight:700;font-size:1.05rem">${t('shop_general_info', 'معلومات المتجر والمحل')}</span>
              </div>
              
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('shop_name', 'اسم المحل التجاري')} *</label>
                <input class="form-control" id="set_shop_name" value="${Utils.escapeHtml(s.shop_name || '')}" placeholder="${t('shop_name_placeholder', 'مثال: الميسر لخدمات الصيانة والبيع')}" required>
              </div>

              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('shop_phone', 'رقم هاتف المحل')}</label>
                <input class="form-control" id="set_shop_phone" value="${Utils.escapeHtml(s.shop_phone || '')}" placeholder="05xxxxxxxx / 06xxxxxxxx">
              </div>

              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('shop_email', 'البريد الإلكتروني للمحل')}</label>
                <input type="email" class="form-control" id="set_shop_email" value="${Utils.escapeHtml(s.shop_email || '')}" placeholder="contact@shop.com">
              </div>

              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('shop_address', 'عنوان المحل التجاري')}</label>
                <input class="form-control" id="set_shop_address" value="${Utils.escapeHtml(s.shop_address || '')}" placeholder="${t('shop_address_placeholder', 'الشارع، المدينة، الولاية')}">
              </div>

              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('shop_tax_number', 'رقم السجل التجاري / الرقم الجبائي')}</label>
                <input class="form-control" id="set_shop_tax_number" value="${Utils.escapeHtml(s.shop_tax_number || '')}" placeholder="${t('shop_tax_number_placeholder', 'رقم السجل أو التعريف الجبائي')}">
              </div>

              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">🖼️ ${t('set_app_and_shop_logo_invoice_and')}</label>
                <div style="margin-bottom:8px;text-align:center">
                  <img src="${s.shop_logo || '../assets/logo.png'}" style="max-height:84px;max-width:200px;border:1px solid var(--border);border-radius:8px;padding:4px;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,0.06)" alt="${ta('set_shop_logo')}">
                </div>
                <div style="display:flex;gap:8px;align-items:center;justify-content:center">
                  <label class="btn btn-outline btn-sm" style="cursor:pointer;margin:0">
                    📁 ${t('set_change_logo')}
                    <input type="file" id="logoFileInput" accept="image/*" style="display:none" onchange="SettingsModule.handleLogoUpload(this)">
                  </label>
                  ${s.shop_logo ? `<button type="button" class="btn btn-sm btn-outline danger" onclick="SettingsModule.removeLogo()">${t('set_restore_the_default_el_moyaser_logo')}</button>` : ''}
                </div>
                <small style="color:var(--text-muted);display:block;margin-top:4px;text-align:center">${t('set_this_logo_appears_on_the_login')}</small>
              </div>
            </div>

            <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">
              <small style="color:var(--text-muted)">${t('required_fields_hint', '* حقول إلزامية')}</small>
              <button type="button" class="btn btn-primary btn-sm btn-save-action" onclick="SettingsModule.saveAll(this)" style="display:inline-flex;align-items:center;gap:6px">
                ${Utils.icon('save', 15)} <span>${t('save_shop_info', 'حفظ بيانات المتجر')}</span>
              </button>
            </div>
          </div>

          <!-- إعدادات الفاتورة والعملة -->
          <div class="card" style="padding:16px;background:var(--bg-surface);border-radius:10px;display:flex;flex-direction:column;justify-content:space-between">
            <div>
              <div class="card-header" style="margin-bottom:14px;border-bottom:1px solid var(--border);padding-bottom:8px">
                <span class="card-title" style="font-weight:700;font-size:1.05rem">${t('receipt_print_settings', 'إعدادات الفاتورة والطباعة')}</span>
              </div>

              <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                <div class="form-group">
                  <label style="font-weight:600;font-size:0.85rem">${t('currency_symbol', 'رمز العملة المعتمَد')}</label>
                  <input class="form-control" id="set_currency_symbol" value="${Utils.escapeHtml(s.currency_symbol || t('cash_dzd'))}" placeholder="${ta('cash_dzd')}">
                </div>
                <div class="form-group">
                  <label style="font-weight:600;font-size:0.85rem">${t('currency_code_label', 'العملة (للمبلغ بالحروف في الفاتورة)')}</label>
                  <select class="form-control" id="set_currency_code">
                    ${['DZD', 'EUR', 'USD', 'MAD', 'TND'].map(c => `<option value="${c}" ${(s.currency_code || 'DZD') === c ? 'selected' : ''}>${c}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label style="font-weight:600;font-size:0.85rem">${t('tax_rate', 'نسبة الضريبة الافتراضية (%)')}</label>
                  <input type="number" class="form-control" id="set_tax_rate" min="0" max="100" step="0.1" value="${s.tax_rate !== undefined ? s.tax_rate : 0}">
                </div>
              </div>

              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('receipt_paper_size', 'مقاس ورق الطباعة الافتراضي')}</label>
                <select class="form-control" id="set_receipt_paper_size">
                  <option value="80mm" ${(s.receipt_paper_size || '80mm') === '80mm' ? 'selected' : ''}>${t('paper_80mm', 'طابعة حرارية 80 ملم (Thermal 80mm)')}</option>
                  <option value="58mm" ${s.receipt_paper_size === '58mm' ? 'selected' : ''}>${t('paper_58mm', 'طابعة حرارية 58 ملم (Thermal 58mm)')}</option>
                  <option value="A5" ${s.receipt_paper_size === 'A5' ? 'selected' : ''}>${t('paper_a5', 'ورق A5 (نصف صفحة)')}</option>
                  <option value="A4" ${s.receipt_paper_size === 'A4' ? 'selected' : ''}>${t('paper_a4', 'ورق A4 (صفحة كاملة)')}</option>
                </select>
              </div>

              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('receipt_footer', 'نص أسفل الإيصال (تذييل الفاتورة)')}</label>
                <textarea class="form-control" id="set_receipt_footer" rows="3" placeholder="${t('receipt_footer_placeholder', 'شكراً لثقتكم بنا!')}">${Utils.escapeHtml(s.receipt_footer || '')}</textarea>
              </div>

              <div style="background:var(--bg-secondary);padding:10px;border-radius:6px;font-size:0.8rem;color:var(--text-muted)">
                ${t('receipt_info_hint', 'تظهر هذه المعلومات تلقائياً في ترويسة وتذييل وصولات البيع، كشوفات الصيانة، وسجلات الديون والاستبدال.')}
              </div>
            </div>

            <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border);display:flex;justify-content:flex-end">
              <button type="button" class="btn btn-primary btn-sm btn-save-action" onclick="SettingsModule.saveAll(this)" style="display:inline-flex;align-items:center;gap:6px">
                ${Utils.icon('save', 15)} <span>${t('save_receipt_settings', 'حفظ إعدادات الفاتورة')}</span>
              </button>
            </div>
          </div>
        </div>

        ${this.getTabSaveBarHtml()}
      `;
    } else if (this.currentTab === 'inventory') {
      const cur = s.currency_symbol || t('cash_dzd');
      content.innerHTML = `
        <div style="max-width:680px">
          <div class="card" style="padding:16px;background:var(--bg-surface);border-radius:10px">
            <div class="card-header" style="margin-bottom:14px;border-bottom:1px solid var(--border);padding-bottom:8px">
              <span class="card-title" style="font-weight:700;font-size:1.05rem">${t('stock_zakat_settings', 'تنبيهات المخزون وحساب الزكاة')}</span>
            </div>

            <div style="font-weight:700;font-size:0.95rem;margin-bottom:10px;color:var(--primary)">${t('stock_alerts_title', '1. تنبيهات المخزون')}</div>
            <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px">
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('low_stock_threshold_label', 'حد تنبيه نقص المخزون (بالقطع)')}</label>
                <input type="number" class="form-control" id="set_low_stock_threshold" min="1" value="${s.low_stock_threshold || 5}">
                <small style="color:var(--text-muted)">${t('low_stock_hint', 'يظهر تنبيه في لوحة التحكم عند وصول الكمية لهذا الحد أو أقل')}</small>
              </div>
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('expiring_days_label', 'تنبيه قرب انتهاء الصلاحية (بالأيام)')}</label>
                <input type="number" class="form-control" id="set_expiring_days_threshold" min="1" value="${s.expiring_days_threshold || 30}">
                <small style="color:var(--text-muted)">${t('expiring_days_hint', 'يظهر تنبيه للمنتجات التي تنتهي صلاحيتها خلال هذه المدة')}</small>
              </div>
            </div>

            <div style="font-weight:700;font-size:0.95rem;margin-bottom:10px;color:#d97706;border-top:1px dashed var(--border);padding-top:14px">${t('zakat_criteria_title', '2. معايير حساب زكاة التجارة')}</div>
            <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('gold_nisab_label', 'نصاب الذهب الشرعي (جرام)')}</label>
                <input type="number" class="form-control" id="set_zakat_nisab_gold" min="1" value="${s.zakat_nisab_gold || 85}">
                <small style="color:var(--text-muted)">${t('gold_nisab_hint', 'المقدار الشرعي لنصاب الذهب عيار 24 هو 85 جرام')}</small>
              </div>
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('gold_price_label', 'سعر جرام الذهب التقديري')} (${cur})</label>
                <input type="number" class="form-control" id="set_gold_price_per_gram" min="1" step="10" value="${s.gold_price_per_gram || 6000}">
                <small style="color:var(--text-muted)">${t('gold_price_hint', 'يُستخدم لحساب قيمة النصاب الإجمالي تلقائياً في صفحة الزكاة')}</small>
              </div>
            </div>

            <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border);display:flex;justify-content:flex-end">
              <button type="button" class="btn btn-primary btn-sm btn-save-action" onclick="SettingsModule.saveAll(this)" style="display:inline-flex;align-items:center;gap:6px">
                ${Utils.icon('save', 15)} <span>${t('save_stock_settings', 'حفظ معايير المخزون والزكاة')}</span>
              </button>
            </div>
          </div>
        </div>

        ${this.getTabSaveBarHtml()}
      `;
    } else if (this.currentTab === 'whatsapp') {
      content.innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:18px">
          <!-- WhatsApp Card -->
          <div class="card" id="whatsappCard" style="padding:16px;background:var(--bg-surface);border-radius:10px">
            <div class="card-header" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;border-bottom:1px solid var(--border);padding-bottom:8px">
              <span class="card-title" style="font-weight:700;font-size:1.05rem">${t('wa_direct_link_title', 'ربط WhatsApp المباشر')}</span>
              <span id="waStatusBadge" class="badge badge-secondary">${t('checking_status', 'جاري الفحص...')}</span>
            </div>

            <div id="waContent" style="padding:4px 0">
              <div class="empty-state"><div class="loading-spinner"></div></div>
            </div>
          </div>

          <!-- SMS Settings Card -->
          <div class="card" style="padding:16px;background:var(--bg-surface);border-radius:10px">
            <div class="card-header" style="margin-bottom:14px;border-bottom:1px solid var(--border);padding-bottom:8px;display:flex;justify-content:space-between;align-items:center">
              <span class="card-title" style="font-weight:700;font-size:1.05rem">${t('sms_settings_title', 'إعدادات الرسائل القصيرة (SMS)')}</span>
              <span class="badge badge-success" style="font-size:0.75rem">${t('sms_free_methods_available', 'طرق مجانية متوفرة')}</span>
            </div>

            <div class="form-group">
              <label style="font-weight:600;font-size:0.85rem">${t('sms_provider_label', 'مزود وطريقة إرسال SMS')}</label>
              <select class="form-control" id="set_sms_provider" onchange="SettingsModule.onSmsProviderChange(this.value)">
                <option value="phone_link" ${(s.sms_provider || 'phone_link') === 'phone_link' ? 'selected' : ''}>${t('sms_opt_phone_link', 'تطبيق ربط الهاتف في ويندوز (Phone Link) — مجاني وسهل 100% [موصى به]')}</option>
                <option value="android_gateway" ${s.sms_provider === 'android_gateway' ? 'selected' : ''}>${t('sms_opt_android_gateway', 'بوابة هاتف أندرويد عبر الواي فاي (Android Local Gateway) — مجاني وتلقائي')}</option>
                <option value="twilio" ${s.sms_provider === 'twilio' ? 'selected' : ''}>${t('sms_opt_twilio', 'Twilio SMS Gateway — مدفوعة (بالدولار)')}</option>
                <option value="mock" ${s.sms_provider === 'mock' ? 'selected' : ''}>${t('sms_opt_mock', 'وضع تجريبي محلي (بدون إرسال فعلي)')}</option>
              </select>
            </div>

            <!-- Phone Link Details -->
            <div id="sms_sec_phone_link" style="display:${(s.sms_provider || 'phone_link') === 'phone_link' ? 'block' : 'none'};margin-top:10px">
              <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:12px;font-size:0.84rem;line-height:1.7;margin-bottom:12px">
                <div style="font-weight:700;color:var(--primary);margin-bottom:4px">${t('sms_phone_link_features_title', 'مميزات الإرسال عبر ربط الهاتف (Microsoft Phone Link):')}</div>
                ${t('sms_phone_link_feat_1', '• <strong>مجاني 100% وبدون أي اشتراك أو تكلفة إضافية.</strong>')}<br>
                ${t('sms_phone_link_feat_2', '• يستخدم تطبيق "ربط الهاتف" (Phone Link) المدمج في نظام ويندوز 10 و 11.')}<br>
                ${t('sms_phone_link_feat_3', '• عند إرسال SMS لأي زبون، يتم فتح نافذة المراسلة مع رقم الزبون ونص الرسالة جاهزاً، للإرسال مباشرة من شريحة هاتفك المربوط بالكمبيوتر.')}<br>
                ${t('sms_phone_link_feat_4', '• يعمل مع هواتف أندرويد وآيفون، ولا يحتاج لأي رصيد دولي أو خوادم خارجية.')}
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button type="button" class="btn btn-outline btn-sm" onclick="SettingsModule.testPhoneLink()">
                  ${t('sms_test_phone_link_btn', 'تجربة فتح تطبيق الرسائل في ويندوز')}
                </button>
              </div>
            </div>

            <!-- Android Gateway Details -->
            <div id="sms_sec_android_gateway" style="display:${s.sms_provider === 'android_gateway' ? 'block' : 'none'};margin-top:10px">
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('sms_android_url_label', 'عنوان IP / رابط بوابة أندرويد (على شبكة الواي فاي المحلية) *')}</label>
                <input class="form-control" id="set_sms_android_url" value="${Utils.escapeHtml(s.sms_android_url || '')}" placeholder="${t('sms_android_url_placeholder', 'مثال: http://192.168.1.50:8080')}">
                <small style="color:var(--text-muted)">${t('sms_android_url_hint', 'العنوان المعروض في شاشة تطبيق بوابة أندرويد عند تشغيله.')} ${t('sms_android_port_hint', 'إذا لم تكتب رقم المنفذ يُستخدم 8080 تلقائياً.')}</small>
              </div>
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('sms_android_key_label', 'رمز الحماية أو API Token (اختياري)')}</label>
                <input class="form-control" id="set_sms_android_key" value="${Utils.escapeHtml(s.sms_android_key || '')}" placeholder="${t('sms_android_key_placeholder', 'اتركه فارغاً إذا كان التطبيق بدون كلمة سر')}">
                <small style="color:var(--text-muted)">${t('sms_android_key_hint', 'لتطبيق SMS Gateway for Android اكتب: اسم_المستخدم:كلمة_المرور (مثال sms:abc123) كما يظهران في قسم Local Server.')}</small>
              </div>

              <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:12px;font-size:0.82rem;line-height:1.7;margin-bottom:12px">
                <div style="font-weight:700;color:var(--primary);margin-bottom:4px">${t('sms_android_guide_title', 'كيفية تشغيل بوابة أندرويد المجانية في خطوات بسيطة:')}</div>
                ${t('sms_android_step_1', '1. ثبت أي تطبيق بوابة SMS مجاني على هاتفك الأندرويد من متجر Play (مثل تطبيق <strong>SMS Gateway</strong> أو <strong>TextBee</strong> أو <strong>Traccar</strong>).')}<br>
                ${t('sms_android_step_2', '2. افتح التطبيق واضغط "Start" أو "تشغيل السيرفر".')}<br>
                ${t('sms_android_step_3', '3. تأكد أن الهاتف والكمبيوتر متصلان بنفس شبكة الواي فاي (Wi-Fi).')}<br>
                ${t('sms_android_step_4', '4. انسخ الرابط المعروض في شاشة الهاتف (مثل http://192.168.1.50:8080) وضعه في الحقل أعلاه.')}<br>
                ${t('sms_android_step_5', '5. سيتم إرسال الرسائل تلقائياً في الخلفية بدون فتح أي نوافذ وبشكل مجاني تماماً من شريحة هاتفك!')}
              </div>

              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button type="button" class="btn btn-outline btn-sm" onclick="SettingsModule.testAndroidConnection()">
                  ${t('sms_test_android_btn', 'فحص الاتصال بالهاتف')}
                </button>
                <button type="button" class="btn btn-primary btn-sm" onclick="SettingsModule.openTestSmsModal()">
                  ${Utils.icon('mail', 14)} ${t('sms_test_send_btn', 'تجربة إرسال رسالة SMS')}
                </button>
              </div>
            </div>

            <!-- Twilio Details -->
            <div id="sms_sec_twilio" style="display:${s.sms_provider === 'twilio' ? 'block' : 'none'};margin-top:10px">
              <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
                <div class="form-group">
                  <label style="font-weight:600;font-size:0.85rem">Account SID / API Key</label>
                  <input class="form-control" id="set_sms_api_key" value="${Utils.escapeHtml(s.sms_api_key || '')}" placeholder="ACxxxxxxxx">
                </div>
                <div class="form-group">
                  <label style="font-weight:600;font-size:0.85rem">Auth Token</label>
                  <input type="password" class="form-control" id="set_sms_auth_token" value="${Utils.escapeHtml(s.sms_auth_token || '')}" placeholder="••••••••">
                </div>
              </div>
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('sms_twilio_sender_label', 'رقم هاتف المرسل المعتمد (Sender ID)')}</label>
                <input class="form-control" id="set_sms_sender_id" value="${Utils.escapeHtml(s.sms_sender_id || '')}" placeholder="+1xxxxxxxxxx">
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button type="button" class="btn btn-outline btn-sm" onclick="SettingsModule.testTwilioConnection()">
                  ${t('sms_test_twilio_btn', 'فحص حساب Twilio')}
                </button>
              </div>
            </div>

            <!-- Mock Details -->
            <div id="sms_sec_mock" style="display:${s.sms_provider === 'mock' ? 'block' : 'none'};margin-top:10px">
              <div style="color:var(--text-muted);font-size:0.85rem;padding:8px 0">
                ${t('sms_mock_desc', 'الوضع التجريبي يسجل نصوص الرسائل في السجل بدون إرسال فعلي لأي هاتف.')}
              </div>
            </div>
          </div>

          <!-- Customer messages & repairs -->
          <div class="card" style="padding:16px;background:var(--bg-surface);border-radius:10px">
            <div class="card-header" style="margin-bottom:14px;border-bottom:1px solid var(--border);padding-bottom:8px">
              <span class="card-title" style="font-weight:700;font-size:1.05rem">${Utils.icon('globe', 16)} ${t('rpx_set_title')}</span>
            </div>
            <div class="form-group">
              <label style="font-weight:600;font-size:0.85rem">${t('rpx_set_default_lang')}</label>
              <select class="form-control" id="set_default_message_language">
                ${[['ar', 'العربية'], ['fr', 'Français'], ['en', 'English']].map(([v, l]) => `<option value="${v}" ${(s.default_message_language || 'ar') === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
              <small style="color:var(--text-muted);font-size:0.8rem">${t('rpx_set_default_lang_hint')}</small>
            </div>
            <div class="form-group">
              <label style="font-weight:600;font-size:0.85rem">${t('rpx_set_default_terms')}</label>
              <select class="form-control" id="set_repair_default_payment_terms">
                ${['on_delivery', 'advance_balance', 'full_upfront', 'installments', 'credit', 'custom'].map(v => `<option value="${v}" ${(s.repair_default_payment_terms || 'on_delivery') === v ? 'selected' : ''}>${t('rpx_pt_' + v)}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>

        ${this.getTabSaveBarHtml()}
      `;
      this.updateWhatsAppSection();
    } else if (this.currentTab === 'backup') {
      content.innerHTML = `
        <div style="max-width:680px">
          <div class="card" style="padding:16px;background:var(--bg-surface);border-radius:10px">
            <div class="card-header" style="margin-bottom:14px;border-bottom:1px solid var(--border);padding-bottom:8px">
              <span class="card-title" style="font-weight:700;font-size:1.05rem">${t('backup_network_title', 'إعدادات النسخ الاحتياطي والشبكة')}</span>
            </div>

            <div style="font-weight:700;font-size:0.95rem;margin-bottom:10px;color:var(--primary)">${t('backup_section_title', '1. النسخ الاحتياطي للبيانات')}</div>
            <div class="form-group">
              <label style="font-weight:600;font-size:0.85rem">${t('backup_frequency', 'تكرار النسخ الاحتياطي التلقائي')}</label>
              <select class="form-control" id="set_backup_frequency">
                <option value="daily" ${(s.backup_frequency || 'daily') === 'daily' ? 'selected' : ''}>${t('backup_daily_rec', 'نسخ يومي تلقائي عند منتصف الليل (موصى به)')}</option>
                <option value="weekly" ${s.backup_frequency === 'weekly' ? 'selected' : ''}>${t('backup_weekly', 'نسخ أسبوعي')}</option>
                <option value="disabled" ${s.backup_frequency === 'disabled' ? 'selected' : ''}>${t('backup_disabled', 'تعطيل النسخ التلقائي (يدوي فقط)')}</option>
              </select>
            </div>

            <div class="form-group" style="margin-bottom:16px">
              <label style="font-weight:600;font-size:0.85rem">${t('backup_path_label', 'مسار حفظ النسخ الاحتياطية (Backup Directory)')}</label>
              <div style="display:flex;gap:8px;align-items:center">
                <input class="form-control" id="set_backup_path" value="${Utils.escapeHtml(s.backup_path || '')}" placeholder="${t('backup_path_placeholder', 'اتركه فارغاً لاستخدام المجلد الافتراضي للنظام')}" style="flex:1">
                <button type="button" class="btn btn-outline btn-sm" onclick="SettingsModule.chooseBackupDirectory()" title="${t('browse', 'اختيار مجلد من الجهاز')}">${t('browse', 'استعراض...')}</button>
                <button type="button" class="btn btn-secondary btn-sm" onclick="window.api.backup.openFolder()" title="${t('open', 'فتح المجلد في مستعرض ويندوز')}">${t('open', 'فتح')}</button>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;flex-wrap:wrap;gap:8px">
                <small style="color:var(--text-muted)">${t('backup_default_hint', 'افتراضياً: يتم الحفظ في مجلد بيانات التطبيق الآمن.')}</small>
                <button type="button" class="btn btn-primary btn-sm" onclick="SettingsModule.createInstantBackup()" style="display:inline-flex;align-items:center;gap:6px">
                  ${Utils.icon('database', 14)} <span>${t('create_backup_now', 'إنشاء نسخة احتياطية فورية الآن')}</span>
                </button>
              </div>
            </div>

            <div style="font-weight:700;font-size:0.95rem;margin-bottom:10px;color:#2563eb;border-top:1px dashed var(--border);padding-top:14px">${t('network_mode_title', '2. وضع الربط الشبكي (Network Server Mode)')}</div>
            <div class="form-group">
              <label style="font-weight:600;font-size:0.85rem">${t('server_mode', 'وضع التشغيل')}</label>
              <select class="form-control" id="set_server_mode">
                <option value="standalone" ${(s.server_mode || 'standalone') === 'standalone' ? 'selected' : ''}>${t('mode_standalone', 'جهاز مستقل (Standalone - جهاز واحد فقط)')}</option>
                <option value="server" ${s.server_mode === 'server' ? 'selected' : ''}>${t('mode_server', 'خادم رئيسي (Server - أجهزة أخرى تتصل به)')}</option>
                <option value="client" ${s.server_mode === 'client' ? 'selected' : ''}>${t('mode_client', 'جهاز فرعي (Client - يتصل بالسيرفر الرئيسي)')}</option>
              </select>
            </div>

            <div class="form-row" style="display:grid;grid-template-columns:2fr 1fr;gap:12px">
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('server_ip_label', 'عنوان IP الخادم')}</label>
                <input class="form-control" id="set_server_ip" value="${Utils.escapeHtml(s.server_ip || '127.0.0.1')}" placeholder="192.168.1.xxx">
              </div>
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('server_port_label', 'المنفذ (Port)')}</label>
                <input type="number" class="form-control" id="set_server_port" value="${s.server_port || 3000}">
              </div>
            </div>

            <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border);display:flex;justify-content:flex-end">
              <button type="button" class="btn btn-primary btn-sm btn-save-action" onclick="SettingsModule.saveAll(this)" style="display:inline-flex;align-items:center;gap:6px">
                ${Utils.icon('save', 15)} <span>${t('save_network_settings', 'حفظ إعدادات النسخ والشبكة')}</span>
              </button>
            </div>
          </div>
        </div>

        ${this.getTabSaveBarHtml()}
      `;
    }

    // Attach live listeners for instant change capturing & Enter key submission
    this.attachLiveListeners();
  },

  // ─── WhatsApp Functions ───────────────────────────────────────────────────
  async updateWhatsAppSection() {
    const badgeEl = document.getElementById('waStatusBadge');
    const contentEl = document.getElementById('waContent');
    if (!contentEl) {
      this.clearWhatsAppTimer();
      return;
    }

    if (!window.api?.whatsapp) {
      if (badgeEl) {
        badgeEl.className = 'badge badge-secondary';
        badgeEl.textContent = t('wa_not_available', 'غير متوفر');
      }
      contentEl.innerHTML = `<div style="padding:10px;color:var(--text-muted)">${t('wa_not_configured', 'خدمة WhatsApp غير مهيأة في بيئة التشغيل الحالية.')}</div>`;
      return;
    }

    try {
      const status = await window.api.whatsapp.getStatus();

      if (status.status === 'ready') {
        this.clearWhatsAppTimer();
        if (badgeEl) {
          badgeEl.className = 'badge badge-success';
          badgeEl.innerHTML = `<span class="status-dot success"></span>${t('wa_connected_active', 'متصل ومفعل')}`;
        }

        const name = status.info?.name || t('wa_shop_default_name', 'واتساب المحل');
        const phone = status.info?.phone ? `(+${status.info.phone})` : '';

        contentEl.innerHTML = `
          <div style="background:rgba(34,197,94,0.08);border:1px solid rgba(34,197,94,0.25);border-radius:8px;padding:14px;margin-bottom:12px">
            <div style="font-weight:700;color:var(--success);font-size:1rem;margin-bottom:4px">
              ${t('wa_linked_running_bg', 'واتساب مرتبط ويعمل في الخلفية')}
            </div>
            <div style="font-size:0.85rem;color:var(--text-secondary)">
              ${t('wa_identifier_label', 'المعرف:')} <strong>${Utils.escapeHtml(name)}</strong> ${phone}
            </div>
            <div style="font-size:0.8rem;color:var(--text-muted);margin-top:6px">
              ${t('wa_connected_desc', 'جميع رسائل الصيانة والفواتير سيتم إرسالها للزبائن مباشرة وتلقائياً دون الحاجة لفتح أي صفحة أو متصفح.')}
            </div>
          </div>

          <div style="display:flex;gap:10px">
            <button class="btn btn-secondary btn-sm" onclick="SettingsModule.testWhatsAppSend()">
              ${t('wa_send_test_btn', 'إرسال رسالة تجريبية')}
            </button>
            <button class="btn btn-danger btn-sm" onclick="SettingsModule.logoutWhatsApp()">
              ${t('wa_logout_disconnect_btn', 'تسجيل الخروج / قطع الاتصال')}
            </button>
          </div>
        `;
      } else if (status.status === 'qr_ready' && status.qr) {
        if (badgeEl) {
          badgeEl.className = 'badge badge-warning';
          badgeEl.innerHTML = `<span class="status-dot warning"></span>${t('wa_waiting_qr', 'بانتظار المسح (QR)')}`;
        }

        contentEl.innerHTML = `
          <div style="text-align:center;padding:10px 0">
            <div style="font-size:0.88rem;color:var(--text-primary);font-weight:600;margin-bottom:10px">
              ${t('wa_scan_qr_title', 'امسح رمز الاستجابة السريعة بواسطة تطبيق WhatsApp على هاتفك:')}
            </div>
            <div style="background:#fff;display:inline-block;padding:12px;border-radius:12px;box-shadow:0 2px 10px rgba(0,0,0,0.1)">
              <img src="${status.qr}" alt="WhatsApp QR Code" style="width:200px;height:200px;display:block">
            </div>
            <div style="font-size:0.8rem;color:var(--text-muted);margin-top:12px;line-height:1.6">
              ${t('wa_qr_step_1', '1. افتح <strong>WhatsApp</strong> على هاتفك.')}<br>
              ${t('wa_qr_step_2', '2. اضغط على <strong>القائمة (⋮)</strong> أو <strong>الإعدادات</strong> > <strong>الأجهزة المرتبطة (Linked Devices)</strong>.')}<br>
              ${t('wa_qr_step_3', '3. اضغط على <strong>ربط جهاز (Link a Device)</strong> ثم وجّه الكاميرا نحو هذا الرمز.')}
            </div>
            <div style="margin-top:12px">
              <button class="btn btn-secondary btn-sm" onclick="SettingsModule.updateWhatsAppSection()">${Utils.icon('refresh', 14)} ${t('wa_refresh_qr', 'تحديث الرمز')}</button>
            </div>
          </div>
        `;

        if (!this.waPollTimer) {
          this.waPollTimer = setInterval(() => this.updateWhatsAppSection(), 3000);
        }
      } else if (status.status === 'authenticated') {
        if (badgeEl) {
          badgeEl.className = 'badge badge-info';
          badgeEl.innerHTML = `<span class="status-dot info"></span>${t('wa_authenticated_preparing', 'تمت المصادقة - جاري التحضير')}`;
        }

        contentEl.innerHTML = `
          <div style="text-align:center;padding:24px 0">
            <div class="loading-spinner" style="margin:0 auto 12px"></div>
            <div style="font-size:0.95rem;font-weight:600;color:var(--success)">${t('wa_login_success', 'تم تسجيل الدخول بنجاح!')}</div>
            <div style="font-size:0.85rem;color:var(--text-muted);margin-top:6px">${t('wa_syncing_chats', 'جاري مزامنة المحادثات وتجهيز الخدمة للعمل في الخلفية...')}</div>
          </div>
        `;

        if (!this.waPollTimer) {
          this.waPollTimer = setInterval(() => this.updateWhatsAppSection(), 2000);
        }
      } else if (status.status === 'initializing') {
        if (badgeEl) {
          badgeEl.className = 'badge badge-info';
          badgeEl.textContent = t('loading', 'جاري التحميل...');
        }

        contentEl.innerHTML = `
          <div style="text-align:center;padding:24px 0">
            <div class="loading-spinner" style="margin:0 auto 12px"></div>
            <div style="font-size:0.9rem;font-weight:600">${t('wa_starting_service', 'جاري تشغيل خدمة WhatsApp وتجهيز رمز QR...')}</div>
            <div style="font-size:0.8rem;color:var(--text-muted);margin-top:4px">${t('wa_wait_few_seconds', 'يرجى الانتظار بضع ثوانٍ')}</div>
          </div>
        `;

        if (!this.waPollTimer) {
          this.waPollTimer = setInterval(() => this.updateWhatsAppSection(), 3000);
        }
      } else {
        this.clearWhatsAppTimer();
        if (badgeEl) {
          badgeEl.className = 'badge badge-secondary';
          badgeEl.innerHTML = `<span class="status-dot neutral"></span>${t('wa_disconnected', 'غير متصل')}`;
        }

        contentEl.innerHTML = `
          <div style="background:var(--bg-secondary);padding:14px;border-radius:8px;margin-bottom:12px">
            <div style="font-weight:600;font-size:0.9rem;margin-bottom:6px">
              ${t('wa_link_shop_title', 'ربط واتساب المحل للإرسال المباشر')}
            </div>
            <div style="font-size:0.82rem;color:var(--text-muted);line-height:1.6">
              ${t('wa_link_shop_desc', 'عند ربط واتساب المحل، ستتمكن من إرسال إشعارات الصيانة والفواتير للزبائن مباشرة في الخلفية بضغطة زر وبدون فتح أي متصفح.')}
            </div>
          </div>
          <button class="btn btn-success" onclick="SettingsModule.connectWhatsApp()">
            ${t('wa_connect_now_btn', 'ربط واتساب المحل الآن (مسح QR)')}
          </button>
        `;
      }
    } catch (e) {
      console.error('Error fetching WA status:', e);
      if (badgeEl) {
        badgeEl.className = 'badge badge-danger';
        badgeEl.textContent = t('error', 'خطأ');
      }
    }
  },

  async connectWhatsApp() {
    try {
      Loading.show();
      await window.api.whatsapp.initialize();
      Loading.hide();
      this.updateWhatsAppSection();
    } catch (e) {
      Loading.hide();
      Toast.error(`${t('wa_start_failed', 'فشل بدء خدمة WhatsApp')}: ${e.message}`);
    }
  },

  async logoutWhatsApp() {
    Modal.confirm(t('wa_confirm_logout', 'هل تريد قطع اتصال واتساب وإلغاء تسجيل الدخول؟'), async () => {
      try {
        Loading.show();
        await window.api.whatsapp.logout();
        Loading.hide();
        Toast.success(t('wa_disconnected_success', 'تم قطع الاتصال بنجاح'));
        this.clearWhatsAppTimer();
        this.updateWhatsAppSection();
      } catch (e) {
        Loading.hide();
        Toast.error(e.message);
      }
    });
  },

  async testWhatsAppSend() {
    Modal.open(t('wa_test_modal_title', 'إرسال رسالة تجريبية عبر WhatsApp'), `
      <div class="form-group">
        <label>${t('recipient_phone_required', 'رقم هاتف المستلم *')}</label>
        <input class="form-control" id="waTestPhone" placeholder="${t('phone_example_placeholder', 'مثال: 0550123456')}">
      </div>
      <div class="form-group">
        <label>${t('message_text_label', 'نص الرسالة')}</label>
        <textarea class="form-control" id="waTestMessage" rows="3">${t('wa_test_default_msg', 'رسالة تجريبية من برنامج مدير المحل للتأكد من نجاح ربط واتساب المباشر بنجاح!')}</textarea>
      </div>
    `, `
      <button class="btn btn-secondary" onclick="Modal.close()">${t('cancel') || 'إلغاء'}</button>
      <button class="btn btn-success" onclick="SettingsModule.doSendWhatsAppTest()">${t('send_now', 'إرسال الآن')}</button>
    `);
  },

  async doSendWhatsAppTest() {
    const rawPhone = document.getElementById('waTestPhone')?.value || '';
    const phone = rawPhone.replace(/\s+/g, '').replace(/-/g, '').trim();
    const message = document.getElementById('waTestMessage')?.value?.trim();
    if (!phone) return Toast.error(t('enter_phone_error', 'يرجى إدخال رقم الهاتف'));
    if (!message) return Toast.error(t('enter_message_error', 'يرجى كتابة نص الرسالة'));

    try {
      Loading.show();
      const res = await window.api.whatsapp.sendMessage({ phone, message });
      Loading.hide();
      Modal.close();
      Toast.success(`${t('wa_test_sent_success', 'تم إرسال الرسالة التجريبية بنجاح إلى الرقم:')} ${res.phone}`);
    } catch (e) {
      Loading.hide();
      Toast.error(e.message);
    }
  },

  // ─── Theme and Language Instant Handlers ──────────────────────────────────
  onLanguageSelect(lang) {
    this.settings.default_language = lang;
    if (window.App && typeof App.setLang === 'function') {
      App.setLang(lang);
    }
  },

  onThemeSelect(theme) {
    this.settings.default_theme = theme;
    if (window.App && typeof App.applyTheme === 'function') {
      App.applyTheme(theme);
    }
    const cards = document.querySelectorAll('.theme-card');
    cards.forEach(card => {
      const radio = card.querySelector('input[name="set_theme"]');
      if (radio) {
        radio.checked = (radio.value === theme);
        card.style.borderColor = (radio.value === theme) ? 'var(--primary)' : 'var(--border)';
      }
    });
  },

  // ─── Logo Upload Handler ──────────────────────────────────────────────────
  handleLogoUpload(input) {
    const file = input.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) return Toast.error(t('set_choose_a_valid_image_file_jpg'));
    if (file.size > 2 * 1024 * 1024) return Toast.error(t('set_the_image_is_too_large_choose'));

    const reader = new FileReader();
    reader.onload = async (e) => {
      const dataUrl = e.target.result;
      this.settings.shop_logo = dataUrl;
      // Save immediately
      try {
        await window.api.settings.set({ settings: this.settings });
        if (window.App) Object.assign(App.settings, this.settings);
        Toast.success(t('set_logo_uploaded_and_saved'));
        this.renderCurrentTab();
      } catch (err) {
        Toast.error(tf('set_could_not_save_the_logo', err.message));
      }
    };
    reader.readAsDataURL(file);
  },

  async removeLogo() {
    Modal.confirm(t('set_delete_the_shop_logo'), async () => {
      this.settings.shop_logo = '';
      try {
        await window.api.settings.set({ settings: this.settings });
        if (window.App) Object.assign(App.settings, this.settings);
        Toast.success(t('set_logo_deleted'));
        this.renderCurrentTab();
      } catch (err) {
        Toast.error(tf('set_could_not_delete_the_logo', err.message));
      }
    });
  },

  // ─── SMS Testing & Helper Methods ───────────────────────────────────────────
  onSmsProviderChange(provider) {
    this.collectValuesFromDOM();
    const secPhoneLink = document.getElementById('sms_sec_phone_link');
    const secAndroid = document.getElementById('sms_sec_android_gateway');
    const secTwilio = document.getElementById('sms_sec_twilio');
    const secMock = document.getElementById('sms_sec_mock');

    if (secPhoneLink) secPhoneLink.style.display = provider === 'phone_link' ? 'block' : 'none';
    if (secAndroid) secAndroid.style.display = provider === 'android_gateway' ? 'block' : 'none';
    if (secTwilio) secTwilio.style.display = provider === 'twilio' ? 'block' : 'none';
    if (secMock) secMock.style.display = provider === 'mock' ? 'block' : 'none';
  },

  async testPhoneLink() {
    try {
      Loading.show();
      const res = await window.api.sms.send({
        phone: '0550000000',
        message: t('sms_phone_link_test_msg', 'رسالة تجريبية من برنامج الميسر للتأكد من ربط الهاتف بنجاح!'),
        provider: 'phone_link'
      });
      Loading.hide();
      Toast.success(res.message || t('sms_phone_link_opened', 'تم فتح تطبيق المراسلة في ويندوز بنجاح'));
    } catch (e) {
      Loading.hide();
      Toast.error(`${t('failed_prefix', 'فشل')}: ${e.message}`);
    }
  },

  async testAndroidConnection() {
    this.collectValuesFromDOM();
    const androidUrl = this.settings.sms_android_url || '';
    const androidKey = this.settings.sms_android_key || '';
    if (!androidUrl) {
      return Toast.error(t('sms_enter_android_url_error', 'يرجى كتابة عنوان IP أو رابط بوابة أندرويد أولاً'));
    }

    try {
      Loading.show();
      const res = await window.api.sms.testConnection({
        provider: 'android_gateway',
        androidUrl,
        androidKey
      });
      Loading.hide();
      Toast.success(res.message || t('sms_android_connected_success', 'تم الاتصال بهاتف أندرويد بنجاح!'));
    } catch (e) {
      Loading.hide();
      Toast.error(e.message);
    }
  },

  async testTwilioConnection() {
    this.collectValuesFromDOM();
    try {
      Loading.show();
      const res = await window.api.sms.testConnection({
        provider: 'twilio',
        apiKey: this.settings.sms_api_key,
        authToken: this.settings.sms_auth_token
      });
      Loading.hide();
      Toast.success(res.message);
    } catch (e) {
      Loading.hide();
      Toast.error(e.message);
    }
  },

  openTestSmsModal() {
    this.collectValuesFromDOM();
    const provider = this.settings.sms_provider || 'phone_link';
    const providerName = provider === 'android_gateway'
      ? t('sms_provider_android', 'بوابة أندرويد (مجاني)')
      : provider === 'phone_link'
        ? t('sms_provider_phone_link', 'ربط الهاتف ويندوز (مجاني)')
        : provider;

    Modal.open(t('sms_test_modal_title', 'إرسال رسالة SMS تجريبية'), `
      <div style="font-size:0.85rem;color:var(--text-muted);margin-bottom:12px">
        ${t('sms_current_provider_label', 'المزود المختار حالياً:')} <strong style="color:var(--primary)">${providerName}</strong>
      </div>
      <div class="form-group">
        <label>${t('recipient_phone_required', 'رقم هاتف المستلم *')}</label>
        <input class="form-control" id="smsTestPhone" placeholder="${t('phone_example_placeholder', 'مثال: 0550123456')}">
      </div>
      <div class="form-group">
        <label>${t('message_text_label', 'نص الرسالة')}</label>
        <textarea class="form-control" id="smsTestMessage" rows="3">${t('sms_test_default_msg', 'رسالة تجريبية من برنامج الميسر للتأكد من عمل إرسال الـ SMS المجاني بنجاح!')}</textarea>
      </div>
    `, `
      <button class="btn btn-secondary" onclick="Modal.close()">${t('cancel') || 'إلغاء'}</button>
      <button class="btn btn-primary" onclick="SettingsModule.doSendTestSms()">${t('sms_send_now_btn', 'إرسال SMS الآن')}</button>
    `);
  },

  async doSendTestSms() {
    const rawPhone = document.getElementById('smsTestPhone')?.value || '';
    const phone = rawPhone.replace(/\s+/g, '').replace(/-/g, '').trim();
    const message = document.getElementById('smsTestMessage')?.value?.trim();
    if (!phone) return Toast.error(t('enter_phone_error', 'يرجى إدخال رقم الهاتف'));
    if (!message) return Toast.error(t('enter_message_error', 'يرجى كتابة نص الرسالة'));

    this.collectValuesFromDOM();
    try {
      Loading.show();
      const res = await window.api.sms.send({
        phone,
        message,
        provider: this.settings.sms_provider
      });
      Loading.hide();
      Modal.close();
      Toast.success(res.message || t('sms_sent_success', 'تم إرسال الرسالة بنجاح'));
    } catch (e) {
      Loading.hide();
      Toast.error(e.message);
    }
  },

  async chooseBackupDirectory() {
    try {
      const res = await window.api.dialog.openFile({
        title: t('settings_choose_backup_dir_title', 'اختر مجلد حفظ النسخ الاحتياطية'),
        properties: ['openDirectory', 'createDirectory']
      });
      if (!res.canceled && res.filePaths && res.filePaths.length > 0) {
        const selected = res.filePaths[0];
        const input = document.getElementById('set_backup_path');
        if (input) input.value = selected;
        this.settings.backup_path = selected;
        Toast.success(t('settings_backup_dir_selected', 'تم اختيار مجلد النسخ الاحتياطية'));
      }
    } catch (e) {
      Toast.error(`${t('error', 'خطأ')}: ${e.message}`);
    }
  },

  confirmResetDefaults() {
    Modal.confirm(t('settings_confirm_reset_all', 'هل أنت متأكد من رغبتك في استعادة جميع الإعدادات الافتراضية للمصنع؟'), async () => {
      try {
        Loading.show();
        const res = await window.api.settings.resetDefaults();
        Loading.hide();
        if (res && res.success) {
          Toast.success(t('settings_reset_success', 'تمت استعادة الإعدادات الافتراضية بنجاح'));
          this.settings = Object.assign({}, res.settings || {});
          if (window.App) {
            Object.assign(App.settings, this.settings);
            if (this.settings.default_theme) App.applyTheme(this.settings.default_theme);
            if (this.settings.default_language) App.setLang(this.settings.default_language);
          }
          this.renderCurrentTab();
        }
      } catch (err) {
        Loading.hide();
        console.error('resetDefaults error:', err);
        Toast.error(`${t('settings_reset_failed', 'فشل استعادة الإعدادات:')} ${err.message}`);
      }
    });
  },

  // ─── Save All Settings ────────────────────────────────────────────────────
  async saveAll(triggerBtn = null) {
    // 1. Collect inputs from currently visible tab
    this.collectValuesFromDOM();

    // 2. Validate mandatory settings
    const shopName = (this.settings.shop_name || '').trim();
    if (!shopName) {
      this.switchTab('general');
      const input = document.getElementById('set_shop_name');
      if (input) input.focus();
      return Toast.error(t('settings_shop_name_required', 'اسم المحل التجاري مطلوب ولا يمكن تركه فارغاً'));
    }

    // 3. Normalize numeric settings
    this.settings.tax_rate = Math.max(0, Math.min(100, parseFloat(this.settings.tax_rate) || 0)).toString();
    this.settings.low_stock_threshold = Math.max(1, parseInt(this.settings.low_stock_threshold, 10) || 5).toString();
    this.settings.expiring_days_threshold = Math.max(1, parseInt(this.settings.expiring_days_threshold, 10) || 30).toString();
    this.settings.zakat_nisab_gold = Math.max(1, parseFloat(this.settings.zakat_nisab_gold) || 85).toString();
    this.settings.gold_price_per_gram = Math.max(1, parseFloat(this.settings.gold_price_per_gram) || 6000).toString();
    this.settings.server_port = (parseInt(this.settings.server_port, 10) || 3000).toString();
    this.settings.currency_symbol = this.settings.currency_symbol || t('cash_dzd');

    // Button loading state across visible save buttons
    const btns = document.querySelectorAll('.btn-save-action');
    btns.forEach(b => {
      b.disabled = true;
      if (!b.dataset.origHtml) b.dataset.origHtml = b.innerHTML;
      b.innerHTML = `<span class="loading-spinner" style="width:14px;height:14px;display:inline-block;vertical-align:middle;margin-inline-end:6px"></span> <span>${t('saving', 'جاري الحفظ...')}</span>`;
    });

    try {
      Loading.show();
      await window.api.settings.set({ settings: this.settings });
      Loading.hide();

      // 4. Live synchronization with global App state & user session
      if (window.App) {
        Object.assign(App.settings, this.settings);

        // Update current user record in DB if active
        if (App.currentUser) {
          App.currentUser.language = this.settings.default_language || I18n.getLang();
          App.currentUser.theme = this.settings.default_theme || 'light';
          window.api?.auth?.updateUser({
            id: App.currentUser.id,
            language: App.currentUser.language,
            theme: App.currentUser.theme
          }).catch(err => console.warn('Failed to update user prefs:', err));
        }

        // Apply theme immediately
        if (this.settings.default_theme) {
          App.applyTheme(this.settings.default_theme);
        }

        // Apply language immediately if modified
        if (this.settings.default_language && typeof I18n !== 'undefined') {
          if (this.settings.default_language !== I18n.getLang()) {
            App.setLang(this.settings.default_language);
          }
        }

        // Update global shop branding & badges
        if (typeof App.reloadSettings === 'function') {
          await App.reloadSettings();
        }
        if (typeof App.updateGlobalUI === 'function') {
          App.updateGlobalUI();
        }
        if (typeof App.updateBadges === 'function') {
          App.updateBadges();
        }
      }

      Toast.success(t('settings_saved') || 'تم حفظ جميع الإعدادات بنجاح');

      // Refresh current tab display with new persisted values
      this.renderCurrentTab();

      // Button success feedback
      btns.forEach(b => {
        b.disabled = false;
        b.style.backgroundColor = 'var(--success, #10b981)';
        b.style.borderColor = 'var(--success, #10b981)';
        b.style.color = '#ffffff';
        b.innerHTML = `${Utils.icon('check', 16)} <span>${t('saved_successfully', 'تم الحفظ بنجاح!')}</span>`;
      });

      setTimeout(() => {
        btns.forEach(b => {
          b.style.backgroundColor = '';
          b.style.borderColor = '';
          b.style.color = '';
          if (b.dataset.origHtml) b.innerHTML = b.dataset.origHtml;
        });
      }, 2500);

    } catch (e) {
      Loading.hide();
      btns.forEach(b => {
        b.disabled = false;
        b.style.backgroundColor = '';
        b.style.borderColor = '';
        b.style.color = '';
        if (b.dataset.origHtml) b.innerHTML = b.dataset.origHtml;
      });
      console.error('saveAll error:', e);
      Toast.error(`${t('settings_save_error', 'فشل حفظ الإعدادات:')} ${e.message || ''}`);
    }
  },

  // ─── Instant Manual Backup ────────────────────────────────────────────────
  async createInstantBackup() {
    try {
      Loading.show();
      const res = await window.api.backup.create({ type: 'manual' });
      Loading.hide();
      if (res && res.success) {
        Toast.success(`${t('settings_backup_instant_success', 'تم إنشاء نسخة احتياطية بنجاح:')} ${res.filename || ''}`);
      } else {
        Toast.error(t('settings_backup_instant_failed', 'فشل إنشاء النسخة الاحتياطية'));
      }
    } catch (e) {
      Loading.hide();
      Toast.error(`${t('settings_backup_instant_error', 'خطأ أثناء النسخ الاحتياطي:')} ${e.message}`);
    }
  }
};

window.SettingsModule = SettingsModule;
