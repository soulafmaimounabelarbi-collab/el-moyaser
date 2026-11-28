// =============================================
// Zakat Module — وحدة حساب وحفظ زكاة المال والتجارة
// =============================================
const zkEsc = (s) => (window.Utils?.escapeHtml ? Utils.escapeHtml(String(s ?? '')) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
const ZK_RATE = 0.025;

const ZakatModule = {
  records: [],
  _calc: null,
  activeRecordId: null,
  recordsLoadedSuccessfully: false,
  _criteriaTimer: null,

  async render() {
    // 1. Reload latest settings from DB to guarantee fresh criteria (gold price, nisab, currency)
    if (window.App && typeof App.reloadSettings === 'function') {
      await App.reloadSettings();
    }

    const container = document.getElementById('pageContainer');
    const cur = Utils.curSymbol();
    const goldDefault = App.settings?.gold_price_per_gram || 6000;
    const nisabDefault = App.settings?.zakat_nisab_gold || 85;

    // Load any draft saved in localStorage
    const draft = this.loadDraft();
    this.activeRecordId = draft?.activeRecordId ?? null;

    container.innerHTML = `
      <div class="page" id="zakatPage">
        <div class="page-header" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:20px">
          <div class="page-title" style="display:flex;align-items:center;gap:12px">
            <div class="page-title-icon" style="width:44px;height:44px;border-radius:12px;background:rgba(217,119,6,0.12);color:#d97706;display:flex;align-items:center;justify-content:center">
              ${Utils.icon('star', 22)}
            </div>
            <div>
              <span style="font-weight:800;font-size:1.35rem;color:var(--text-primary)">${t('zakat_title', 'حساب زكاة التجارة والمال')}</span>
              <p style="font-size:0.85rem;color:var(--text-secondary);margin:2px 0 0">${t('zakat_subtitle', 'حساب النصاب ومقدار الزكاة الشرعية وحفظ السجلات في قاعدة البيانات')}</p>
            </div>
          </div>
          <div class="page-actions" style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn-secondary btn-sm" onclick="ZakatModule.resetForm()" title="${t('new_calculation', 'حساب جديد / تفريغ')}">
              ${Utils.icon('refresh', 14)} <span>${t('new_calculation', 'حساب جديد')}</span>
            </button>
            <button class="btn btn-primary btn-sm" onclick="ZakatModule.saveRecord()" style="display:inline-flex;align-items:center;gap:6px">
              ${Utils.icon('check', 16)} <span>${t('save_zakat', 'حفظ سجل الزكاة')}</span>
            </button>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 390px;gap:20px;align-items:start">
          <!-- Form Left Column -->
          <div class="card" style="padding:20px;background:var(--bg-surface);border-radius:12px">
            <div class="card-header" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;border-bottom:1px solid var(--border);padding-bottom:10px">
              <span class="card-title" style="font-weight:700;font-size:1.05rem">${t('zakat_calc', 'بيانات وعاء الزكاة')}</span>
              <span id="zakatEditBadge" style="display:none" class="badge badge-warning">${t('zakat_edit_badge_default', 'جاري تعديل سجل محفوظ')}</span>
            </div>

            <div class="form-row" style="display:grid;grid-template-columns:2fr 1fr;gap:14px;margin-bottom:14px">
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('zakat_year', 'السنة المالية / الحول')}</label>
                <input class="form-control" id="zYear" value="${Utils.escapeHtml(draft?.year || `${new Date().getFullYear()}`)}" placeholder="${t('zakat_year_placeholder', 'مثل: 1446 هـ / 2026 م')}" oninput="ZakatModule.onInputChange()">
              </div>
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('valuation_method', 'تقييم المخزون')}</label>
                <div style="display:flex;gap:12px;margin-top:8px">
                  <label class="form-check" style="font-size:0.85rem;cursor:pointer">
                    <input type="radio" name="valuation" value="selling" ${(!draft || draft.valuation === 'selling') ? 'checked' : ''} onchange="ZakatModule.onValuationChange()"> ${t('valuation_selling', 'بسعر البيع')}
                  </label>
                  <label class="form-check" style="font-size:0.85rem;cursor:pointer">
                    <input type="radio" name="valuation" value="cost" ${draft?.valuation === 'cost' ? 'checked' : ''} onchange="ZakatModule.onValuationChange()"> ${t('valuation_cost', 'بسعر التكلفة')}
                  </label>
                </div>
              </div>
            </div>

            <!-- Assets Row 1: Inventory & Cash -->
            <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px">
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('inventory_value', 'قيمة البضاعة في المخزون')} (${cur})</label>
                <input type="number" class="form-control" id="zInventory" min="0" step="0.01" value="${Utils.escapeHtml(draft?.inventory || '0')}" oninput="ZakatModule.onInputChange()">
                <button type="button" class="btn btn-secondary btn-sm" style="margin-top:6px;width:100%;font-size:0.78rem" onclick="ZakatModule.autoFillInventory()">
                  ${Utils.icon('refresh', 13)} ${t('load_from_inventory', 'تحميل من المخزون الحالي')}
                </button>
              </div>
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('cash_on_hand', 'السيولة النقدية في الصندوق والبنك')} (${cur})</label>
                <input type="number" class="form-control" id="zCash" min="0" step="0.01" value="${Utils.escapeHtml(draft?.cash || '0')}" oninput="ZakatModule.onInputChange()">
                <button type="button" class="btn btn-secondary btn-sm" style="margin-top:6px;width:100%;font-size:0.78rem" onclick="ZakatModule.autoFillCash()">
                  ${Utils.icon('cash', 13)} ${t('from_cash', 'تحميل من رصيد الصندوق')}
                </button>
              </div>
            </div>

            <!-- Assets Row 2: Receivables & Payables -->
            <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px">
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('receivables', 'ديون مرجوة السداد لصالحنا')} (${cur})</label>
                <input type="number" class="form-control" id="zReceivables" min="0" step="0.01" value="${Utils.escapeHtml(draft?.receivables || '0')}" placeholder="${t('receivables_hint', 'الديون المرجوة على الزبائن')}" oninput="ZakatModule.onInputChange()">
                <button type="button" class="btn btn-secondary btn-sm" style="margin-top:6px;width:100%;font-size:0.78rem" onclick="ZakatModule.autoFillReceivables()">
                  ${Utils.icon('users', 13)} ${t('load_customer_debts', 'تحميل ديون الزبائن')}
                </button>
              </div>
              <div class="form-group">
                <label style="font-weight:600;font-size:0.85rem">${t('payables', 'ديون والتزامات علينا للغير')} (${cur})</label>
                <input type="number" class="form-control" id="zPayables" min="0" step="0.01" value="${Utils.escapeHtml(draft?.payables || '0')}" placeholder="${t('payables_hint', 'الديون المستحقة للموردين')}" oninput="ZakatModule.onInputChange()">
                <button type="button" class="btn btn-secondary btn-sm" style="margin-top:6px;width:100%;font-size:0.78rem" onclick="ZakatModule.autoFillPayables()">
                  ${Utils.icon('truck', 13)} ${t('load_supplier_debts', 'تحميل ديون الموردين')}
                </button>
              </div>
            </div>

            <!-- Criteria: Gold Price & Nisab -->
            <div style="background:var(--bg-secondary);padding:14px;border-radius:10px;border:1px solid var(--border);margin-bottom:14px">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
                <span style="font-weight:700;font-size:0.9rem;color:var(--text-primary)">${t('zakat_criteria_box_title', 'معايير احتساب النصاب الشرعي')}</span>
                <span style="font-size:0.75rem;color:var(--text-muted)">${t('zakat_criteria_saved_auto', 'يُحفظ تلقائياً في الإعدادات')}</span>
              </div>
              <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                <div class="form-group" style="margin:0">
                  <label style="font-weight:600;font-size:0.82rem">${t('gold_price_per_g', 'سعر جرام الذهب')} (${cur})</label>
                  <input type="number" class="form-control" id="zGoldPrice" min="0" step="10" value="${Utils.escapeHtml(draft?.goldPrice || goldDefault)}" oninput="ZakatModule.onCriteriaChange()">
                </div>
                <div class="form-group" style="margin:0">
                  <label style="font-weight:600;font-size:0.82rem">${t('nisab_gold_g', 'نصاب الذهب الشرعي (جرام)')}</label>
                  <input type="number" class="form-control" id="zNisabGold" min="0" step="1" value="${Utils.escapeHtml(draft?.nisabGold || nisabDefault)}" oninput="ZakatModule.onCriteriaChange()">
                </div>
              </div>
            </div>

            <div class="form-group" style="margin-bottom:0">
              <label style="font-weight:600;font-size:0.85rem">${t('notes', 'ملاحظات وتفاصيل إضافية')}</label>
              <textarea class="form-control" id="zNotes" rows="2" placeholder="${t('zakat_notes_placeholder', 'ملاحظات حول الحول أو المستفيدين...')}" oninput="ZakatModule.onInputChange()">${Utils.escapeHtml(draft?.notes || '')}</textarea>
            </div>
          </div>

          <!-- Summary & History Right Column -->
          <div style="display:flex;flex-direction:column;gap:16px">
            <div class="card" style="border:2px solid var(--primary);padding:16px;background:var(--bg-surface);border-radius:12px;box-shadow:0 4px 16px rgba(99,102,241,0.08)">
              <div style="text-align:center;padding:10px 0">
                <div style="font-size:0.85rem;color:var(--text-muted);font-weight:600">${t('zakat_base', 'الوعاء الزكوي الصافي')}</div>
                <div id="zNetAmount" style="font-size:2rem;font-weight:800;color:var(--primary);margin:4px 0">0.00 ${cur}</div>
                <div style="font-size:0.75rem;color:var(--text-secondary)">${t('zakat_base_formula_hint', '(المخزون + السيولة + ديوننا - التزاماتنا)')}</div>
              </div>

              <div style="border-top:1px solid var(--border);padding:12px 0">
                <div style="display:flex;justify-content:space-between;padding:4px 8px;font-size:0.85rem">
                  <span style="color:var(--text-secondary)">${t('nisab', 'قيمة النصاب الشرعي')}:</span>
                  <span id="zNisabVal" style="font-weight:700">—</span>
                </div>
                <div style="display:flex;justify-content:space-between;padding:4px 8px;font-size:0.85rem">
                  <span style="color:var(--text-secondary)">${t('zakat_rate', 'نسبة الزكاة الواجبة')}:</span>
                  <span style="font-weight:700">${(ZK_RATE * 100).toFixed(1)}% (${t('quarter_tenth', 'ربع العشر')})</span>
                </div>
              </div>

              <div id="zakatVerdict" style="text-align:center;padding:10px;font-size:0.95rem;font-weight:700;border-radius:8px;margin:6px 0"></div>

              <div style="border-top:1px solid var(--border);padding:14px 0 6px;text-align:center">
                <div style="font-size:0.85rem;color:var(--text-muted);font-weight:600">${t('zakat_due_amt', 'مقدار الزكاة الواجب إخراجها')}</div>
                <div id="zAmount" style="font-size:2.3rem;font-weight:800;color:#d97706;margin:4px 0">0.00 ${cur}</div>
              </div>

              <button class="btn btn-primary btn-full btn-save-zakat" onclick="ZakatModule.saveRecord()" style="margin-top:12px;padding:12px;font-size:0.95rem;font-weight:700;display:flex;align-items:center;justify-content:center;gap:8px">
                ${Utils.icon('check', 18)} <span>${t('save_zakat', 'حفظ سجل الزكاة في قاعدة البيانات')}</span>
              </button>
            </div>

            <!-- History Card -->
            <div class="card" style="padding:16px;background:var(--bg-surface);border-radius:12px">
              <div class="card-header" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;border-bottom:1px solid var(--border);padding-bottom:8px">
                <span class="card-title" style="font-weight:700;font-size:1rem">${t('zakat_history', 'السجلات السابقة')}</span>
                <button class="btn btn-secondary btn-sm" onclick="ZakatModule.loadHistory()">${Utils.icon('refresh', 13)}</button>
              </div>
              <div id="zakatHistory" style="max-height:360px;overflow-y:auto">
                <div class="loading-spinner" style="margin:20px auto"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    // Recalculate and load history
    this.calcZakat();
    await this.loadHistory();

    if (this.activeRecordId) {
      const r = this.records.find(item => item.id === this.activeRecordId);
      if (r) {
        this.syncEditBadge();
      } else if (this.recordsLoadedSuccessfully) {
        this.activeRecordId = null; // record was deleted elsewhere
        this.saveDraft();
        this.syncEditBadge();
      }
    }

    // If no draft exists, auto-fill from live stock and cash
    if (!draft) {
      await this.autoFillInventory();
      await this.autoFillCash();
    }
  },

  num(id, fallback = 0) {
    const el = document.getElementById(id);
    if (!el) return fallback;
    const v = parseFloat(el.value);
    return Number.isFinite(v) ? v : fallback;
  },

  valuationMethod() {
    return document.querySelector('[name="valuation"]:checked')?.value || 'selling';
  },

  setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  },

  onInputChange() {
    this.calcZakat();
    this.saveDraft();
  },

  async onValuationChange() {
    await this.autoFillInventory();
    this.calcZakat();
    this.saveDraft();
  },

  onCriteriaChange() {
    this.calcZakat();
    this.saveDraft();
    clearTimeout(this._criteriaTimer);
    this._criteriaTimer = setTimeout(() => this.saveCriteriaToSettings(), 500);
  },

  async saveCriteriaToSettings() {
    const goldPrice = this.num('zGoldPrice', 0);
    const nisabGold = this.num('zNisabGold', 0);
    const updates = {};
    if (goldPrice > 0) updates.gold_price_per_gram = String(goldPrice);
    if (nisabGold > 0) updates.zakat_nisab_gold = String(nisabGold);

    if (Object.keys(updates).length > 0) {
      if (window.App && App.settings) {
        Object.assign(App.settings, updates);
      }
      try {
        if (window.api?.settings?.set) {
          await window.api.settings.set({ settings: updates });
        }
      } catch (err) {
        console.warn('Failed to save zakat criteria to settings:', err);
      }
    }
  },

  saveDraft() {
    try {
      const draft = {
        year: document.getElementById('zYear')?.value || '',
        valuation: this.valuationMethod(),
        inventory: document.getElementById('zInventory')?.value || '',
        cash: document.getElementById('zCash')?.value || '',
        receivables: document.getElementById('zReceivables')?.value || '',
        payables: document.getElementById('zPayables')?.value || '',
        goldPrice: document.getElementById('zGoldPrice')?.value || '',
        nisabGold: document.getElementById('zNisabGold')?.value || '',
        notes: document.getElementById('zNotes')?.value || '',
        activeRecordId: this.activeRecordId
      };
      localStorage.setItem('zakat_draft', JSON.stringify(draft));
    } catch (_) {}
  },

  loadDraft() {
    try {
      const raw = localStorage.getItem('zakat_draft');
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  },

  clearDraft() {
    try {
      localStorage.removeItem('zakat_draft');
    } catch (_) {}
    this.activeRecordId = null;
  },

  syncEditBadge() {
    const badge = document.getElementById('zakatEditBadge');
    if (!badge) return;
    if (this.activeRecordId) {
      const year = document.getElementById('zYear')?.value || '';
      badge.textContent = (t('zakat_edit_badge_year', 'جاري تعديل سجل سنة: {year}')).replace('{year}', year);
      badge.style.display = 'inline-block';
    } else {
      badge.style.display = 'none';
    }
  },

  resetForm() {
    this.clearDraft();
    const curYear = `${new Date().getFullYear()}`;
    const yEl = document.getElementById('zYear');
    if (yEl) yEl.value = curYear;
    const invEl = document.getElementById('zInventory');
    if (invEl) invEl.value = '0';
    const cashEl = document.getElementById('zCash');
    if (cashEl) cashEl.value = '0';
    const recEl = document.getElementById('zReceivables');
    if (recEl) recEl.value = '0';
    const payEl = document.getElementById('zPayables');
    if (payEl) payEl.value = '0';
    const notesEl = document.getElementById('zNotes');
    if (notesEl) notesEl.value = '';

    this.syncEditBadge();

    this.autoFillInventory();
    this.autoFillCash();
    this.calcZakat();
    Toast.info(t('zakat_new_calc_started', 'تم بدء نموذج حساب جديد'));
  },

  calcZakat() {
    const inventory = this.num('zInventory');
    const cash = this.num('zCash');
    const receivables = this.num('zReceivables');
    const payables = this.num('zPayables');
    const goldPrice = this.num('zGoldPrice', 0);
    const nisabGrams = this.num('zNisabGold', 0);

    const net = Math.max(0, inventory + cash + receivables - payables);
    const nisabValid = goldPrice > 0 && nisabGrams > 0;
    const nisab = nisabValid ? goldPrice * nisabGrams : 0;
    const isObligatory = nisabValid && net > 0 && net >= nisab;
    const zakatAmt = isObligatory ? net * ZK_RATE : 0;

    const cur = Utils.curSymbol();
    const fmt = (n) => `${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;

    this.setText('zNetAmount', fmt(net));
    this.setText('zNisabVal', nisabValid ? fmt(nisab) : '—');
    this.setText('zAmount', fmt(zakatAmt));

    const verdict = document.getElementById('zakatVerdict');
    if (verdict) {
      if (!nisabValid) {
        verdict.style.background = 'rgba(239,68,68,0.1)';
        verdict.style.color = 'var(--danger)';
        verdict.innerHTML = `${Utils.icon('alert', 16, 2)} ${t('zakat_verdict_invalid', 'أدخل سعر الذهب ونصابه بقيمة أكبر من صفر')}`;
      } else if (isObligatory) {
        verdict.style.background = 'rgba(217,119,6,0.12)';
        verdict.style.color = '#d97706';
        verdict.innerHTML = `${Utils.icon('alert', 16, 2)} ${t('above_nisab', 'بلغ النصاب وحال الحول - تجب الزكاة')}`;
      } else {
        verdict.style.background = 'rgba(34,197,94,0.12)';
        verdict.style.color = 'var(--success)';
        verdict.innerHTML = `${Utils.icon('check', 16, 2)} ${t('below_nisab', 'المال دون النصاب - لا تجب الزكاة')}`;
      }
    }

    this._calc = { net, nisab, zakatAmt, nisabValid };
    return this._calc;
  },

  async autoFillInventory() {
    try {
      const products = (await window.api.inventory.getProducts({})) || [];
      const isCost = this.valuationMethod() === 'cost';
      const total = products
        .filter(p => p.status !== 'inactive' && Number(p.quantity) > 0)
        .reduce((sum, p) => {
          const unit = Number(isCost ? p.purchase_price : p.selling_price) || 0;
          return sum + Number(p.quantity) * unit;
        }, 0);
      const el = document.getElementById('zInventory');
      if (el) el.value = total.toFixed(2);
      this.calcZakat();
      this.saveDraft();
    } catch (e) {
      Toast.error(`${t('zakat_err_load_inventory', 'تعذر تحميل قيمة المخزون:')} ${e.message || ''}`);
    }
  },

  async autoFillCash() {
    try {
      const balance = await window.api.cash.getBalance();
      const el = document.getElementById('zCash');
      if (el) el.value = (Number(balance?.current) || 0).toFixed(2);
      this.calcZakat();
      this.saveDraft();
    } catch (e) {
      Toast.error(`${t('zakat_err_load_cash', 'تعذر تحميل رصيد الصندوق:')} ${e.message || ''}`);
    }
  },

  async autoFillReceivables() {
    try {
      const calc = await window.api.zakat.calculate({ valuation_method: this.valuationMethod() });
      const el = document.getElementById('zReceivables');
      if (el) el.value = Number(calc?.customer_debts_total || 0).toFixed(2);
      this.calcZakat();
      this.saveDraft();
      Toast.success(t('zakat_customer_debts_loaded', 'تم تحميل ديون الزبائن'));
    } catch (e) {
      Toast.error(`${t('zakat_err_load_debts', 'تعذر تحميل الديون:')} ${e.message || ''}`);
    }
  },

  async autoFillPayables() {
    try {
      const calc = await window.api.zakat.calculate({ valuation_method: this.valuationMethod() });
      const el = document.getElementById('zPayables');
      if (el) el.value = Number(calc?.supplier_debts_total || 0).toFixed(2);
      this.calcZakat();
      this.saveDraft();
      Toast.success(t('zakat_supplier_debts_loaded', 'تم تحميل ديون الموردين'));
    } catch (e) {
      Toast.error(`${t('zakat_err_load_supplier_debts', 'تعذر تحميل ديون الموردين:')} ${e.message || ''}`);
    }
  },

  async loadRecords() {
    try {
      this.records = (await window.api.zakat.getRecords()) || [];
      this.recordsLoadedSuccessfully = true;
      return this.records;
    } catch (e) {
      this.recordsLoadedSuccessfully = false;
      throw e;
    }
  },

  async saveRecord() {
    const year = document.getElementById('zYear').value.trim();
    if (!year) return Toast.error(t('required'));

    const calc = this.calcZakat();
    if (!calc.nisabValid) return Toast.error(t('zakat_enter_gold_first', 'أدخل سعر الذهب ونصابه أولاً'));

    try {
      await this.loadRecords();
    } catch (e) {
      return Toast.error(`${t('zakat_err_verify_history', 'تعذر التحقق من السجلات السابقة:')} ${e.message || ''}`);
    }

    // Check if updating currently loaded record or if another record for this year exists
    const duplicate = this.records.find(r => String(r.year_label).trim() === year && (!this.activeRecordId || r.id !== this.activeRecordId));

    if (this.activeRecordId) {
      Modal.confirm(
        (t('zakat_confirm_update', 'هل تريد تحديث بيانات سجل الزكاة للسنة "{year}" في قاعدة البيانات؟')).replace('{year}', zkEsc(year)),
        () => this.persist(year, calc, this.activeRecordId)
      );
    } else if (duplicate) {
      Modal.confirm(
        (t('zakat_confirm_duplicate', 'يوجد سجل زكاة مسجل للسنة "{year}" مسبقاً. هل تريد تحديثه؟')).replace('{year}', zkEsc(year)),
        () => this.persist(year, calc, duplicate.id)
      );
    } else {
      await this.persist(year, calc, null);
    }
  },

  async persist(year, calc, recordId = null) {
    const data = {
      id: recordId,
      year_label: year,
      inventory_value: this.num('zInventory'),
      cash_amount: this.num('zCash'),
      customer_debts_total: this.num('zReceivables'),
      supplier_debts_total: this.num('zPayables'),
      net_zakatable_amount: calc.net,
      nisab_value: calc.nisab,
      zakat_amount: calc.zakatAmt,
      valuation_method: this.valuationMethod(),
      notes: document.getElementById('zNotes')?.value?.trim() || '',
      user_id: App.currentUser?.id ?? null
    };

    try {
      Loading.show();

      let id = recordId;
      if (recordId) {
        await window.api.zakat.updateRecord(data);
      } else {
        const res = await window.api.zakat.saveRecord(data);
        id = res?.id ?? null;
      }

      await this.saveCriteriaToSettings();

      // Store the active record id and persist state without clearing draft
      this.activeRecordId = id;
      this.saveDraft();
      this.syncEditBadge();

      Loading.hide();
      Toast.success(t('zakat_saved_success', 'تم حفظ سجل الزكاة بنجاح في قاعدة البيانات'));

      await this.loadHistory();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('error'));
    }
  },

  loadRecordIntoForm(id) {
    const r = this.records.find(item => item.id === id);
    if (!r) return;

    this.activeRecordId = r.id;
    const yEl = document.getElementById('zYear');
    if (yEl) yEl.value = r.year_label || '';
    const invEl = document.getElementById('zInventory');
    if (invEl) invEl.value = Number(r.inventory_value || 0).toFixed(2);
    const cashEl = document.getElementById('zCash');
    if (cashEl) cashEl.value = Number(r.cash_amount || 0).toFixed(2);
    const recEl = document.getElementById('zReceivables');
    if (recEl) recEl.value = Number(r.customer_debts_total || 0).toFixed(2);
    const payEl = document.getElementById('zPayables');
    if (payEl) payEl.value = Number(r.supplier_debts_total || 0).toFixed(2);
    const notesEl = document.getElementById('zNotes');
    if (notesEl) notesEl.value = r.notes || '';

    // Valuation radio
    const valRadios = document.querySelectorAll('[name="valuation"]');
    valRadios.forEach(radio => {
      radio.checked = (radio.value === (r.valuation_method || 'selling'));
    });

    this.syncEditBadge();
    this.calcZakat();
    this.saveDraft();
    Toast.info((t('zakat_loaded_into_form', 'تم تحميل سجل السنة "{year}" في النموذج')).replace('{year}', zkEsc(r.year_label)));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  async deleteRecord(id) {
    const r = this.records.find(item => item.id === id);
    const label = r ? r.year_label : '';
    Modal.confirm((t('zakat_confirm_delete', 'هل أنت متأكد من حذف سجل الزكاة لسنة "{year}" من قاعدة البيانات؟')).replace('{year}', zkEsc(label)), async () => {
      try {
        Loading.show();
        await window.api.zakat.deleteRecord({ id });
        Loading.hide();
        Toast.success(t('zakat_deleted_success', 'تم حذف سجل الزكاة'));
        if (this.activeRecordId === id) {
          this.resetForm();
        }
        await this.loadHistory();
      } catch (e) {
        Loading.hide();
        Toast.error(`${t('zakat_err_delete', 'فشل حذف السجل:')} ${e.message || ''}`);
      }
    });
  },

  async loadHistory() {
    try {
      await this.loadRecords();
    } catch (e) {
      Toast.error(`${t('zakat_err_load_history', 'فشل تحميل سجل الزكاة:')} ${e.message || ''}`);
    }
    this.renderHistory();
  },

  renderHistory() {
    const el = document.getElementById('zakatHistory');
    if (!el) return;
    if (!this.records.length) {
      el.innerHTML = `
        <div class="empty-state" style="padding:16px;text-align:center">
          <div class="empty-icon">${Utils.icon('clipboard', 28, 1.5)}</div>
          <div class="empty-subtitle" style="font-size:0.85rem;color:var(--text-muted);margin-top:6px">${t('zakat_no_history', 'لا توجد سجلات زكاة محفوظة حتى الآن')}</div>
        </div>`;
      return;
    }

    const cur = Utils.curSymbol();
    el.innerHTML = this.records.map(r => {
      const amt = Number(r.zakat_amount) || 0;
      const net = Number(r.net_zakatable_amount) || 0;
      const isDue = amt > 0;
      const recId = Number(r.id);
      return `
        <div class="zakat-history-item" style="padding:10px 12px;border:1px solid var(--border);border-radius:8px;margin-bottom:8px;background:var(--bg-secondary);display:flex;justify-content:space-between;align-items:center;gap:10px">
          <div>
            <div style="font-weight:700;font-size:0.92rem;color:var(--text-primary)">
              ${zkEsc(r.year_label)}
              <span class="badge ${isDue ? 'badge-warning' : 'badge-success'}" style="font-size:0.72rem;margin-inline-start:6px">
                ${isDue ? t('zakat_due_badge', 'وجبت الزكاة') : t('zakat_not_due_badge', 'دون النصاب')}
              </span>
            </div>
            <div style="font-size:0.78rem;color:var(--text-muted);margin-top:2px">
              ${t('zakat_base_label', 'الوعاء:')} <strong>${net.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}</strong> &bull; ${t('date_label', 'التاريخ:')} ${Utils.date(r.created_at)}
            </div>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px">
            <span style="font-weight:800;color:${isDue ? '#d97706' : 'var(--success)'};font-size:0.95rem">
              ${amt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}
            </span>
            <div style="display:flex;gap:4px">
              <button class="btn btn-outline btn-xs" onclick="ZakatModule.loadRecordIntoForm(${recId})" title="${t('zakat_edit_details_tip', 'تعديل أو عرض التفاصيل')}">
                ${Utils.icon('edit', 12)}
              </button>
              <button class="btn btn-danger btn-xs" onclick="ZakatModule.deleteRecord(${recId})" title="${t('zakat_delete_tip', 'حذف السجل')}">
                ${Utils.icon('trash', 12)}
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }
};

window.ZakatModule = ZakatModule;