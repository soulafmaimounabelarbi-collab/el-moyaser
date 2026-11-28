// =============================================
// Repairs Module
// - Repair Management page (cards + stage filters)
// - New / edit ticket with customer-chosen payment terms and message language
// - Customer notifications translated in the customer's language (backend: backend/i18n/customerMessages.js)
// =============================================
const RepairsModule = {
  repairs: [],
  currentFilter: '',
  searchQuery: '',
  _searchTimer: null,
  _wa: null,
  _notify: null,
  _customers: [],

  STATUSES: ['received', 'checking', 'repairing', 'ready', 'delivered'],
  ALL_STATUSES: ['received', 'checking', 'repairing', 'ready', 'delivered', 'cancelled'],
  PAYMENT_TERMS: ['on_delivery', 'advance_balance', 'full_upfront', 'installments', 'credit', 'custom'],
  MSG_LANGS: CustomerMsg.LANGS,
  MSG_EVENTS: ['repair_received', 'repair_diagnostic', 'repair_in_progress', 'repair_ready', 'repair_delivered', 'repair_payment_reminder', 'repair_cancelled'],
  STAGE_ICONS: { received: 'clock', checking: 'search', repairing: 'wrench', ready: 'checkCircle', delivered: 'check', cancelled: 'x' },

  // ---------- helpers ----------
  $(id) { return document.getElementById(id); },
  esc(v) { return Utils.escapeHtml(String(v ?? '')); },
  num(v) { return Number(v) || 0; },
  shopName() { return App.settings?.shop_name || t('rp_default_shop'); },
  deviceName(r) { return [r.device_type, r.device_brand, r.device_model].filter(Boolean).join(' '); },
  isLocked(status) { return status === 'delivered' || status === 'cancelled'; },
  defaultMsgLang() { return CustomerMsg.defaultLang(); },
  langLabel(code) { return (this.MSG_LANGS.find(l => l.code === code) || {}).label || '—'; },
  remainingOf(r) {
    const base = this.num(r.total_cost) > 0 ? this.num(r.total_cost) : this.num(r.estimated_cost);
    return Math.max(0, Math.round((base - this.num(r.advance_paid)) * 100) / 100);
  },
  termsLabel(r) {
    if (!r.payment_terms) return r.payment_terms_note || '';
    const label = t('rpx_pt_' + r.payment_terms);
    if (r.payment_terms === 'custom') return r.payment_terms_note || label;
    return r.payment_terms_note ? `${label} — ${r.payment_terms_note}` : label;
  },

  async loadStaffAndCustomers() {
    const [customers, users] = await Promise.all([
      window.api.pos.getCustomers({}),
      window.api.auth.getUsers()
    ]);
    this._customers = Array.isArray(customers) ? customers : [];
    return {
      customers: this._customers,
      techs: (Array.isArray(users) ? users : [])
        .filter(u => u.role === 'technician' || u.role === 'admin')
    };
  },

  // Translate a key and fill {placeholders}
  tr(key, vars = {}) {
    return String(t(key)).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
  },

  // Page wording lives in i18n.js under rp_* / rpx_* / rpi_*
  L(key, v) { return this.tr('rp_' + key, { v }); },
  lang() { return (typeof I18n !== 'undefined' && I18n.getLang) ? I18n.getLang() : 'ar'; },
  dir() { return this.lang() === 'ar' ? 'rtl' : 'ltr'; },

  // "today", "2 days ago"… from a SQLite timestamp
  ago(dateStr) {
    if (!dateStr) return '';
    const d = new Date(String(dateStr).replace(' ', 'T'));
    if (isNaN(d)) return '';
    const days = Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
    if (days === 0) return this.L('ago_today');
    if (days === 1) return this.L('ago_1');
    if (days === 2) return this.L('ago_2');
    return this.L(days <= 10 ? 'ago_few' : 'ago_many', days);
  },

  daysSince(dateStr) {
    const d = new Date(String(dateStr || '').replace(' ', 'T'));
    return isNaN(d) ? 0 : Math.floor((Date.now() - d.getTime()) / 86400000);
  },

  // ---------- page ----------
  async render() {
    const container = document.getElementById('pageContainer');
    container.innerHTML = `
      <div class="rp-page">
        <header class="rp-head">
          <h2 class="rp-title"><span class="rp-title-icon">${Utils.icon('wrench', 26)}</span>${t('rpx_page_title')}</h2>
          <div class="rp-search">
            ${Utils.icon('search', 17)}
            <input type="search" placeholder="${this.esc(t('rpx_search_ph'))}" aria-label="${this.esc(t('rpx_search_ph'))}"
              value="${this.esc(this.searchQuery)}" oninput="RepairsModule.onSearch(this.value)">
          </div>
          <div class="rp-head-actions">
            <button type="button" class="rp-icon-btn" title="${this.esc(this.L('refresh'))}" aria-label="${this.esc(this.L('refresh'))}" onclick="RepairsModule.load()">${Utils.icon('refresh', 17)}</button>
            <button type="button" class="rp-btn rp-btn--primary" onclick="RepairsModule.showNewRepair()">${Utils.icon('plus', 18)} <span>${t('rpx_new_ticket')}</span></button>
          </div>
        </header>

        <nav class="rp-filters" id="repairsRail" aria-label="${this.esc(this.L('col_stage'))}"></nav>

        <div id="repairsTable" class="rp-list-wrap"></div>
      </div>
    `;

    await this.load();
  },

  setFilter(btnOrStatus) {
    this.currentFilter = typeof btnOrStatus === 'string'
      ? btnOrStatus
      : (btnOrStatus?.dataset?.status || '');
    this.renderTable();
  },

  // Next step in the workflow for a given status
  nextStatus(status) {
    const i = this.STATUSES.indexOf(status);
    return i >= 0 && i < this.STATUSES.length - 1 ? this.STATUSES[i + 1] : null;
  },

  advance(id, next) {
    // Hand-over needs the collected amount, so it goes through the full status dialog
    if (next === 'delivered') return this.changeStatus(id);
    return this.doChangeStatus(id, next);
  },

  renderRail() {
    const el = this.$('repairsRail');
    if (!el) return;
    const count = (s) => this.repairs.filter(r => r.status === s).length;
    const cancelled = count('cancelled');
    const f = this.currentFilter;

    const pill = (status, label, n, icon) => `
      <button type="button" class="rp-pill" data-stage="${status || 'all'}" aria-pressed="${f === status}" onclick="RepairsModule.setFilter('${status}')">
        ${icon ? `<span class="rp-pill-icon">${icon}</span>` : ''}
        <span class="rp-pill-label">${label}</span>
        <b class="rp-pill-count">${n}</b>
      </button>`;

    el.innerHTML = `
      ${pill('', this.L('all'), this.repairs.length, '')}
      ${this.STATUSES.map((s, i) => pill(
        s,
        this.L('stage_' + s),
        count(s),
        s === 'checking' ? `<span class="rp-pill-num">${i + 1}</span>` : Utils.icon(this.STAGE_ICONS[s], 18)
      )).join('')}
      ${cancelled ? pill('cancelled', this.L('cancelled'), cancelled, Utils.icon('x', 16)) : ''}
    `;
  },

  onSearch(query) {
    clearTimeout(this._searchTimer);
    this._searchTimer = setTimeout(() => {
      this.searchQuery = (query || '').trim();
      this.load();
    }, 300);
  },

  async load() {
    try {
      const list = await window.api.repair.getRepairs({ search: this.searchQuery, limit: 300 });
      this.repairs = Array.isArray(list) ? list : [];
      this.renderTable();
    } catch (e) {
      Toast.error(e.message || t('rp_load_failed'));
    }
  },

  getFiltered() {
    if (!this.currentFilter) return this.repairs;
    return this.repairs.filter(r => r.status === this.currentFilter);
  },

  renderTable() {
    this.renderRail();
    const el = this.$('repairsTable');
    if (!el) return;
    const repairs = this.getFiltered();

    if (!repairs.length) {
      const msg = this.searchQuery
        ? this.L('empty_search', this.esc(this.searchQuery))
        : (this.currentFilter ? this.L('empty_stage') : this.L('empty_all'));
      const action = this.currentFilter
        ? `<button class="rp-btn rp-btn--ghost" onclick="RepairsModule.setFilter('')">${this.L('show_all')}</button>`
        : (!this.searchQuery ? `
            <div class="rp-empty-actions">
              <button class="rp-btn rp-btn--primary" onclick="RepairsModule.showNewRepair()">${Utils.icon('plus', 16)} ${t('rpx_new_ticket')}</button>
            </div>` : '');
      el.innerHTML = `
        <div class="rp-empty">
          <span class="rp-empty-icon">${Utils.icon('wrench', 34, 1.6)}</span>
          <p>${msg}</p>
          ${action}
        </div>`;
      return;
    }

    el.innerHTML = `<div class="rp-list" role="list">${repairs.map(r => this.rowHtml(r)).join('')}</div>`;
  },

  statusLabel(status) {
    return t('rpx_st_' + status, t('status_' + status, status));
  },

  rowHtml(r) {
    const id = Number(r.id);
    const status = r.status;
    const stageIdx = this.STATUSES.indexOf(status);
    const isCancelled = status === 'cancelled';
    const next = this.nextStatus(status);

    // Device: type as title, then brand/model without repeating it
    const title = r.device_type || '—';
    const extra = [...new Set([r.device_brand, r.device_model]
      .map(v => String(v || '').trim())
      .filter(v => v && v !== String(title).trim()))].join(' ');

    // Money
    const total = this.num(r.total_cost);
    const estimate = this.num(r.estimated_cost);
    const remaining = Math.max(0, Math.round((total - this.num(r.advance_paid)) * 100) / 100);
    let money;
    if (total > 0) {
      money = `<strong>${Utils.currency(total)}</strong>
        <small class="${remaining > 0 ? 'rp-due' : 'rp-paid'}">${remaining > 0 ? this.L('remaining', Utils.currency(remaining)) : this.L('fully_paid')}</small>`;
    } else if (estimate > 0) {
      money = `<strong class="rp-estimate">≈ ${Utils.currency(estimate)}</strong><small>${this.L('estimate')}</small>`;
    } else {
      money = `<small class="rp-muted">${this.L('cost_unset')}</small>`;
    }

    // Things that need attention
    let flag = '';
    if (status === 'ready' && this.daysSince(r.updated_at || r.received_at) >= 3) {
      flag = `<span class="rp-flag rp-flag--wait">${this.L('waiting', this.ago(r.updated_at || r.received_at))}</span>`;
    } else if (r.expected_delivery && ['received', 'checking', 'repairing'].includes(status)
      && String(r.expected_delivery).slice(0, 10) < Utils.today()) {
      flag = `<span class="rp-flag rp-flag--late">${this.L('overdue')}</span>`;
    } else if (r.payment_due_date && remaining > 0 && String(r.payment_due_date).slice(0, 10) < Utils.today()) {
      flag = `<span class="rp-flag rp-flag--late">${t('rpx_payment_overdue')}</span>`;
    }

    const when = status === 'delivered' && r.delivered_at
      ? this.L('delivered_on', this.ago(r.delivered_at))
      : this.ago(r.received_at);

    const prio = r.priority === 'urgent' || r.priority === 'high'
      ? `<span class="rp-prio">${this.L(r.priority === 'urgent' ? 'p_urgent' : 'p_high')}</span>` : '';

    const iconBtn = (icon, label, fn, cls = '') =>
      `<button type="button" class="rp-tool ${cls}" title="${this.esc(label)}" aria-label="${this.esc(label)}" onclick="RepairsModule.${fn}(${id})">${Utils.icon(icon, 16)}</button>`;

    const notifyCls = status === 'ready' && !r.sms_sent ? 'rp-tool--attention' : '';
    const lang = r.effective_message_language || this.defaultMsgLang();

    return `
      <article class="rp-card" role="listitem" data-stage="${this.esc(status)}" data-priority="${this.esc(r.priority || 'normal')}">
        <div class="rp-card-id">
          <button type="button" class="rp-ticket" onclick="RepairsModule.viewRepair(${id})" title="${this.esc(this.L('view'))}">${this.esc(r.ticket_number)}</button>
          <span class="rp-when">${Utils.date(r.received_at)}</span>
          <span class="rp-age">${this.esc(when)} ${prio}</span>
        </div>

        <div class="rp-card-device">
          <strong>${this.esc(title)}${extra ? ` <span>${this.esc(extra)}</span>` : ''}</strong>
          ${r.problem_description ? `<p title="${this.esc(r.problem_description)}">${this.esc(r.problem_description)}</p>` : ''}
          <div class="rp-card-customer">
            ${Utils.icon('user', 13)}
            ${r.customer_name ? `<span>${this.esc(r.customer_name)}</span>` : `<span class="rp-muted">${this.L('no_customer')}</span>`}
            ${r.customer_phone ? `<span class="rp-phone" dir="ltr">${this.esc(r.customer_phone)}</span>` : ''}
            <span class="rp-lang" title="${this.esc(t('rpx_msg_language'))}">${Utils.icon('globe', 12)} ${lang.toUpperCase()}</span>
          </div>
        </div>

        <div class="rp-card-progress">
          <div class="rp-segs" aria-hidden="true">
            ${this.STATUSES.map((s, i) => `<i class="${!isCancelled && i <= stageIdx ? 'on' : ''}"></i>`).join('')}
          </div>
          <span class="rp-status">${this.esc(this.statusLabel(status))}</span>
          ${flag}
        </div>

        <div class="rp-card-money">${money}</div>

        <div class="rp-card-actions">
          ${next ? `<button type="button" class="rp-next" data-next="${next}" onclick="RepairsModule.advance(${id}, '${next}')" title="${this.esc(t('status_' + next))}">${this.L('next_' + status)}</button>` : ''}
          <div class="rp-tools">
            ${iconBtn('eye', this.L('view'), 'viewRepair')}
            ${this.isLocked(status) ? '' : iconBtn('edit', this.L('edit'), 'editRepair')}
            ${isCancelled ? '' : iconBtn('messageCircle', t('rpx_notify'), 'sendSMS', notifyCls)}
            ${iconBtn('print', this.L('print'), 'printTicket')}
            ${status === 'delivered' ? '' : iconBtn('delete', t('rpx_delete'), 'deleteRepair', 'rp-tool--danger')}
          </div>
        </div>
      </article>`;
  },

  // ---------- form sections: payment terms + message language ----------
  paymentTermsHtml(r = {}) {
    const selected = r.payment_terms || App.settings?.repair_default_payment_terms || 'on_delivery';
    return `
      <fieldset class="rp-fieldset">
        <legend>${Utils.icon('card', 16)} ${t('rpx_pt_title')}</legend>
        <p class="rp-hint">${t('rpx_pt_hint')}</p>
        <div class="rp-terms" role="radiogroup" aria-label="${this.esc(t('rpx_pt_title'))}">
          ${this.PAYMENT_TERMS.map(k => `
            <label class="rp-term">
              <input type="radio" name="rTerms" value="${k}" ${k === selected ? 'checked' : ''} onchange="RepairsModule.onTermsChange()">
              <span class="rp-term-body">
                <strong>${t('rpx_pt_' + k)}</strong>
                <small>${t('rpx_ptd_' + k)}</small>
              </span>
            </label>`).join('')}
        </div>
        <div class="form-row rp-terms-extra">
          <div class="form-group" id="rTermsNoteWrap">
            <label id="rTermsNoteLabel">${t('rpx_pt_note')}</label>
            <textarea class="form-control" id="rTermsNote" rows="2" maxlength="500">${this.esc(r.payment_terms_note || '')}</textarea>
          </div>
          <div class="form-group" id="rTermsDueWrap">
            <label>${t('rpx_pt_due')}</label>
            <input type="date" class="form-control" id="rTermsDue" value="${this.esc(r.payment_due_date || '')}">
          </div>
        </div>
      </fieldset>`;
  },

  onTermsChange() {
    const v = document.querySelector('input[name="rTerms"]:checked')?.value || 'on_delivery';
    const due = this.$('rTermsDueWrap');
    const note = this.$('rTermsNote');
    const label = this.$('rTermsNoteLabel');
    if (due) due.style.display = (v === 'credit' || v === 'installments') ? '' : 'none';
    if (label) label.textContent = t(v === 'custom' ? 'rpx_pt_note_required' : 'rpx_pt_note');
    if (note) note.placeholder = t('rpx_pt_ph_' + v, '');
  },

  messageLanguageHtml(current, customerLang) {
    const sel = current || customerLang || this.defaultMsgLang();
    return `
      <div class="form-group rp-langpick">
        <label>${Utils.icon('globe', 14)} ${t('rpx_msg_language')}</label>
        <div class="rp-seg" role="radiogroup" aria-label="${this.esc(t('rpx_msg_language'))}">
          ${this.MSG_LANGS.map(l => `
            <label><input type="radio" name="rMsgLang" value="${l.code}" ${l.code === sel ? 'checked' : ''}><span>${l.label}</span></label>`).join('')}
        </div>
        <small class="rp-hint" id="rMsgLangHint">${this.langHint(customerLang)}</small>
        <label class="rp-check"><input type="checkbox" id="rLangSave" ${customerLang ? '' : 'checked'}> ${t('rpx_lang_save')}</label>
      </div>`;
  },

  langHint(customerLang) {
    return customerLang
      ? this.tr('rpx_lang_hint_customer', { v: this.langLabel(customerLang) })
      : this.tr('rpx_lang_hint_default', { v: this.langLabel(this.defaultMsgLang()) });
  },

  // Selecting a customer pre-selects their preferred message language
  onCustomerChange() {
    const id = this.$('rCustomer')?.value;
    const c = this._customers.find(x => String(x.id) === String(id));
    const lang = c?.message_language || null;
    const target = lang || this.defaultMsgLang();
    document.querySelectorAll('input[name="rMsgLang"]').forEach(i => { i.checked = i.value === target; });
    const hint = this.$('rMsgLangHint');
    if (hint) hint.textContent = this.langHint(lang);
    const save = this.$('rLangSave');
    if (save) save.checked = !lang;
  },

  readTermsAndLanguage() {
    const terms = document.querySelector('input[name="rTerms"]:checked')?.value || null;
    return {
      payment_terms: terms,
      payment_terms_note: this.$('rTermsNote')?.value.trim() || null,
      payment_due_date: (terms === 'credit' || terms === 'installments') ? (this.$('rTermsDue')?.value || null) : null,
      message_language: document.querySelector('input[name="rMsgLang"]:checked')?.value || null,
      save_language_to_customer: !!this.$('rLangSave')?.checked
    };
  },

  validateTerms(d) {
    if (d.payment_terms === 'custom' && !d.payment_terms_note) { Toast.error(t('rpx_pt_err_note')); return false; }
    if (d.payment_terms === 'credit' && !d.payment_due_date) { Toast.error(t('rpx_pt_err_due')); return false; }
    return true;
  },

  // ---------- new repair ----------
  repairFormHtml({ customers, techs, selectedCustomerId }) {
    const sel = String(selectedCustomerId ?? '');
    const selectedCustomer = customers.find(c => String(c.id) === sel);
    return `
      <div class="rp-form">
        <section class="rp-form-sec">
          <h4 class="rp-sec-title">${Utils.icon('user', 16)} ${t('rp_customer_info')}</h4>
          <div class="form-row">
            <div class="form-group" style="flex:2">
              <label>${t('customer_name')} *</label>
              <select class="form-control" id="rCustomer" onchange="RepairsModule.onCustomerChange()">
                <option value="">${t('rp_choose_customer_opt')}</option>
                ${customers.map(c => `
                  <option value="${Number(c.id)}" ${String(c.id) === sel ? 'selected' : ''}>
                    ${this.esc(c.full_name)} ${c.phone ? `(${this.esc(c.phone)})` : ''}
                  </option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label>${t('rp_or_new_customer')}</label>
              <button type="button" class="rp-btn rp-btn--ghost rp-btn--block" onclick="RepairsModule.quickAddCustomer()">${t('rp_new_customer_btn')}</button>
            </div>
          </div>
          ${this.messageLanguageHtml(null, selectedCustomer?.message_language || null)}
        </section>

        <section class="rp-form-sec">
          <h4 class="rp-sec-title">${Utils.icon('phone', 16)} ${t('rp_device_info')}</h4>
          <div class="form-row">
            <div class="form-group">
              <label>${t('device_type')} *</label>
              <input class="form-control" id="rDeviceType" maxlength="100" placeholder="${this.esc(t('rp_ph_device_type'))}">
            </div>
            <div class="form-group">
              <label>${t('device_brand')}</label>
              <input class="form-control" id="rBrand" maxlength="60" placeholder="${this.esc(t('rp_ph_brand'))}">
            </div>
            <div class="form-group">
              <label>${t('device_model')}</label>
              <input class="form-control" id="rModel" maxlength="100" placeholder="iPhone 15, Galaxy S23...">
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label>${t('device_serial')}</label>
              <input class="form-control" id="rSerial" maxlength="100" placeholder="${this.esc(t('rp_ph_serial'))}">
            </div>
            <div class="form-group">
              <label>${t('accessories')}</label>
              <input class="form-control" id="rAccessories" maxlength="500" placeholder="${this.esc(t('accessories_placeholder'))}">
            </div>
            <div class="form-group">
              <label>${t('priority')}</label>
              <select class="form-control" id="rPriority">
                <option value="low">${t('priority_low')}</option>
                <option value="normal" selected>${t('priority_normal')}</option>
                <option value="high">${t('priority_high')}</option>
                <option value="urgent">${t('priority_urgent')}</option>
              </select>
            </div>
          </div>
          <div class="form-group">
            <label>${t('problem')} *</label>
            <textarea class="form-control" id="rProblem" rows="3" maxlength="2000" placeholder="${this.esc(t('rp_ph_problem'))}"></textarea>
          </div>
        </section>

        <section class="rp-form-sec">
          <h4 class="rp-sec-title">${Utils.icon('cash', 16)} ${t('rpx_cost_section')}</h4>
          <div class="form-row">
            <div class="form-group">
              <label>${t('estimated_cost')}</label>
              <input type="number" class="form-control" id="rEstimated" min="0" step="0.01" placeholder="0.00">
            </div>
            <div class="form-group">
              <label>${t('advance_paid')}</label>
              <input type="number" class="form-control" id="rAdvance" min="0" step="0.01" placeholder="0.00">
            </div>
            <div class="form-group">
              <label>${t('technician')}</label>
              <select class="form-control" id="rTechnician">
                <option value="">${t('rp_no_tech_opt')}</option>
                ${techs.map(u => `<option value="${Number(u.id)}">${this.esc(u.full_name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label>${t('rp_expected_delivery')}</label>
              <input type="date" class="form-control" id="rExpected" min="${Utils.today()}">
            </div>
          </div>
          ${this.paymentTermsHtml()}
        </section>

        <div class="form-group">
          <label>${t('notes')}</label>
          <textarea class="form-control" id="rNotes" rows="2" maxlength="1000" placeholder="${this.esc(t('rp_ph_notes'))}"></textarea>
        </div>
      </div>`;
  },

  async showNewRepair(selectedCustomerId = null) {
    try {
      const { customers, techs } = await this.loadStaffAndCustomers();
      Modal.open(
        `<span class="rp-modal-icon">${Utils.icon('plus', 18)}</span> ${t('rpx_new_ticket')}`,
        this.repairFormHtml({ customers, techs, selectedCustomerId }),
        `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
         <button class="btn btn-primary" onclick="RepairsModule.saveRepair()">${t('rp_save_print')}</button>`,
        'modal-lg rp-modal'
      );
      this.onTermsChange();
    } catch (e) {
      Toast.error(e.message || t('error'));
    }
  },

  async saveRepair() {
    const val = (k) => this.$(k)?.value ?? '';
    const data = {
      customer_id: val('rCustomer') || null,
      device_type: val('rDeviceType').trim(),
      device_brand: val('rBrand').trim(),
      device_model: val('rModel').trim(),
      device_serial: val('rSerial').trim(),
      accessories: val('rAccessories').trim(),
      priority: val('rPriority') || 'normal',
      problem_description: val('rProblem').trim(),
      estimated_cost: val('rEstimated') || null,
      advance_paid: parseFloat(val('rAdvance')) || 0,
      technician_id: val('rTechnician') || null,
      expected_delivery: val('rExpected') || null,
      technician_notes: val('rNotes').trim() || null,
      user_id: App.currentUser?.id || null,
      ...this.readTermsAndLanguage()
    };

    if (!data.customer_id) return Toast.error(t('rp_choose_customer'));
    if (!data.device_type) return Toast.error(t('required'));
    if (!data.problem_description) return Toast.error(t('required'));
    if (!this.validateTerms(data)) return;

    try {
      Loading.show();
      const result = await window.api.repair.createRepair(data);
      if (data.save_language_to_customer) CustomerMsg.invalidate();
      Loading.hide();
      Modal.close();
      Toast.success(t('rp_saved'));
      this.printTicketData(result);
      setTimeout(() => this.showPostSaveOptions(result), 400);
      await this.load();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('error'));
    }
  },

  quickAddCustomer() {
    Modal.open(t('rp_quick_customer_title'),
      `<div class="form-group"><label>${t('customer_name')} *</label><input class="form-control" id="qcName" maxlength="120" placeholder="${this.esc(t('rp_ph_customer_name'))}"></div>
       <div class="form-group"><label>${t('phone')}</label><input class="form-control" id="qcPhone" maxlength="30" placeholder="${this.esc(t('rp_ph_phone'))}"></div>
       <div class="form-group"><label>${t('rpx_msg_language')}</label>
         <select class="form-control" id="qcLang">
           <option value="">${this.tr('rpx_lang_default_opt', { v: this.langLabel(this.defaultMsgLang()) })}</option>
           ${this.MSG_LANGS.map(l => `<option value="${l.code}">${l.label}</option>`).join('')}
         </select>
       </div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
       <button class="btn btn-primary" onclick="RepairsModule.saveQuickCustomer()">${t('save')}</button>`);
  },

  async saveQuickCustomer() {
    const name = this.$('qcName')?.value.trim();
    const phone = this.$('qcPhone')?.value.trim();
    const lang = this.$('qcLang')?.value || null;
    if (!name) return Toast.error(t('required'));
    try {
      Loading.show();
      const newCust = await window.api.pos.addCustomer({ full_name: name, phone: phone || null, message_language: lang });
      CustomerMsg.invalidate();
      Loading.hide();
      Modal.close();
      Toast.success(t('customer_saved'));
      await this.showNewRepair(newCust?.id ?? null);
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('error'));
    }
  },

  // ---------- view ----------
  async viewRepair(id) {
    let r;
    try {
      r = await window.api.repair.getRepair({ id });
    } catch (e) {
      return Toast.error(e.message || t('error'));
    }
    if (!r) return Toast.error(t('rp_not_found'));

    const history = r.history || [];
    const idx = this.STATUSES.indexOf(r.status);
    const cancelled = r.status === 'cancelled';

    const stepper = this.STATUSES.map((s, i) => {
      const state = cancelled ? '' : (i <= idx ? 'done' : '');
      const icon = state === 'done' ? Utils.icon('check', 14, 3) : String(i + 1);
      return `
        <li class="rp-step ${state} ${i === idx ? 'current' : ''}" data-stage="${s}">
          <span class="rp-step-dot">${icon}</span>
          <span class="rp-step-label">${this.statusLabel(s)}</span>
        </li>`;
    }).join('');

    const row = (label, value, cls = '') => value === undefined || value === null || value === ''
      ? '' : `<div class="rp-kv ${cls}"><span>${label}</span><strong>${value}</strong></div>`;

    const remaining = this.remainingOf(r);
    const terms = this.termsLabel(r);
    const lang = r.effective_message_language || this.defaultMsgLang();

    const bannerDesc = r.status === 'delivered' && r.delivered_at
      ? this.tr('rpx_bd_delivered_on', { v: Utils.date(r.delivered_at) })
      : t('rpx_bd_' + r.status);

    Modal.open(
      `<span class="rp-modal-icon">${Utils.icon('wrench', 18)}</span> ${this.tr('rp_details_title', { v: this.esc(r.ticket_number) })}`,
      `
      <ol class="rp-stepper ${cancelled ? 'is-cancelled' : ''}" aria-label="${this.esc(t('status'))}">${stepper}</ol>

      <div class="rp-detail-grid">
        <section class="rp-panel">
          <h4 class="rp-panel-head">${Utils.icon('user', 18)} ${t('rp_customer_info')}</h4>
          <div class="rp-panel-body">
            ${row(t('rp_t_customer'), this.esc(r.customer_name || '—'))}
            ${row(t('rp_t_phone'), r.customer_phone ? `<span dir="ltr">${this.esc(r.customer_phone)}</span>` : '')}
            ${row(t('rp_t_device'), this.esc(this.deviceName(r) || '—'))}
            ${row('S/N', this.esc(r.device_serial || ''))}
            ${row(t('rp_accessories'), this.esc(r.accessories || ''))}
            ${row(t('rp_problem_desc'), this.esc(r.problem_description))}
            ${row(t('technician'), this.esc(r.technician_name || ''))}
            ${row(t('rpx_msg_language'), `${Utils.icon('globe', 13)} ${this.esc(this.langLabel(lang))}`)}
          </div>
        </section>

        <section class="rp-panel">
          <h4 class="rp-panel-head">${Utils.icon('fileText', 18)} ${t('rpx_cost_details')}</h4>
          <div class="rp-panel-body">
            ${row(t('labor_cost'), Utils.currency(this.num(r.labor_cost)))}
            ${row(t('parts_cost'), Utils.currency(this.num(r.parts_cost)))}
            ${this.num(r.estimated_cost) > 0 ? row(t('estimated_cost'), Utils.currency(r.estimated_cost)) : ''}
            ${this.num(r.advance_paid) > 0 ? row(t('advance_paid'), Utils.currency(r.advance_paid)) : ''}
            ${row(t('total_cost'), Utils.currency(this.num(r.total_cost)), 'rp-kv--total')}
            ${remaining > 0 && !cancelled ? row(t('rpx_remaining'), Utils.currency(remaining), 'rp-kv--due') : ''}
            ${terms ? row(t('rpx_pt_title'), this.esc(terms)) : ''}
            ${r.payment_due_date ? row(t('rpx_pt_due'), Utils.date(r.payment_due_date)) : ''}
          </div>
        </section>
      </div>

      <div class="rp-banner" data-stage="${this.esc(r.status)}">
        <span class="rp-banner-icon">${Utils.icon(this.STAGE_ICONS[r.status] || 'info', 22, 2.5)}</span>
        <div>
          <strong>${t('rpx_bt_' + r.status)}</strong>
          <p>${this.esc(bannerDesc)}</p>
        </div>
      </div>

      ${r.technician_notes ? `<div class="rp-note"><strong>${t('rp_tech_notes')}:</strong> ${this.esc(r.technician_notes)}</div>` : ''}

      <details class="rp-history">
        <summary>${Utils.icon('clipboard', 15)} ${t('repair_history')} <span class="rp-muted">(${history.length})</span></summary>
        ${history.length ? history.map(h => `
          <div class="rp-history-row">
            <span>${Utils.statusBadge(h.new_status)}</span>
            <span class="rp-muted">${Utils.datetime(h.created_at)}</span>
            ${h.user_name ? `<span>— ${this.esc(h.user_name)}</span>` : ''}
            ${h.notes ? `<span>${this.esc(I18n.trData(h.notes))}</span>` : ''}
          </div>`).join('') : `<div class="rp-muted" style="padding:8px 0">${t('rp_no_history')}</div>`}
      </details>
      `,
      `<button class="btn btn-outline rp-foot-start" onclick="RepairsModule.printTicket(${Number(id)})">${Utils.icon('print', 15)} ${t('rpx_print_ticket')}</button>
       ${cancelled ? '' : `<button class="btn btn-secondary" onclick="RepairsModule.sendSMS(${Number(id)})">${Utils.icon('messageCircle', 15)} ${t('rpx_notify')}</button>`}
       ${this.isLocked(r.status) ? '' : `<button class="btn btn-secondary" onclick="RepairsModule.changeStatus(${Number(id)})">${Utils.icon('refresh', 15)} ${t('change_status')}</button>`}
       <button class="btn btn-secondary" onclick="Modal.close()">${Utils.icon('x', 15)} ${t('close')}</button>
       <button class="btn btn-primary" onclick="RepairsModule.openBarcodeModal(${Number(id)})">${Utils.icon('print', 15)} ${t('print_phone_barcode')}</button>`,
      'modal-lg rp-modal'
    );
  },

  // ---------- status ----------
  async changeStatus(id) {
    let r;
    try {
      r = await window.api.repair.getRepair({ id });
    } catch (e) {
      return Toast.error(e.message || t('error'));
    }
    if (!r) return Toast.error(t('rp_not_found'));

    const locked = this.isLocked(r.status);
    const lockMsg = t(r.status === 'delivered' ? 'rp_locked_status_delivered' : 'rp_locked_status_cancelled');

    Modal.open(
      `${t('change_status')}`,
      locked
        ? `<div style="padding:12px;background:var(--bg-secondary);border-radius:8px">${lockMsg}</div>`
        : `
        <div style="margin-bottom:12px;font-size:0.9rem">${t('rp_current_status')} ${Utils.statusBadge(r.status)}</div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:16px">
          ${this.ALL_STATUSES.filter(s => s !== r.status).map(s => `
            <button type="button" class="btn btn-outline status-option" onclick="RepairsModule.doChangeStatus(${Number(id)}, '${s}')">${Utils.statusBadge(s)}</button>`).join('')}
        </div>
        <div class="form-group">
          <label>${t('notes')}</label>
          <textarea class="form-control" id="statusNotes" rows="2" maxlength="500" placeholder="${this.esc(t('status_change_reason'))}"></textarea>
        </div>
        <div class="form-group">
          <label>${t('rp_collected_label')}</label>
          <input type="number" min="0" step="0.01" class="form-control" id="statusCollected" placeholder="${this.esc(t('rp_collected_ph'))}">
        </div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>`
    );
  },

  async doChangeStatus(id, status) {
    const notes = this.$('statusNotes')?.value.trim() || null;
    const collectedRaw = this.$('statusCollected')?.value;

    const payload = { id, status, notes, userId: App.currentUser?.id || null };
    if (status === 'delivered' && collectedRaw !== undefined && collectedRaw !== '') {
      payload.collected_amount = collectedRaw;
    }

    try {
      Loading.show();
      await window.api.repair.updateStatus(payload);
      Loading.hide();
      Modal.close();
      Toast.success(t('status_updated_success'));

      if (status === 'ready') {
        setTimeout(() => {
          Modal.confirm(t('rp_ask_notify'), () => {
            RepairsModule.sendSMS(id);
          });
        }, 300);
      }

      await this.load();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('error'));
    }
  },

  // ---------- delete ----------
  deleteRepair(id) {
    const r = this.repairs.find(x => Number(x.id) === Number(id));
    Modal.confirm(this.tr('rpx_delete_confirm', { v: r?.ticket_number || '' }), async () => {
      try {
        Loading.show();
        await window.api.repair.deleteRepair({ id });
        Loading.hide();
        Toast.success(t('rpx_deleted'));
        await this.load();
      } catch (e) {
        Loading.hide();
        Toast.error(e.message || t('error'));
      }
    });
  },

  // ---------- notifications (text built by the backend in the customer's language) ----------
  async sendSMS(id) {
    try {
      const r = await window.api.repair.getRepair({ id });
      if (!r) return Toast.error(t('rp_not_found'));
      // Ticket choice, then the customer's profile, then the default from Settings
      const customerLanguage = CustomerMsg.norm(r.message_language)
        || CustomerMsg.norm(r.customer_message_language)
        || await CustomerMsg.customerLang(r.customer_id);
      const lang = customerLanguage || CustomerMsg.defaultLang();
      const event = window.CustomerMessages.STATUS_EVENT[r.status] || 'repair_ready';
      const msg = { lang, event, customerLanguage, customerName: r.customer_name, phone: r.customer_phone || '', text: CustomerMsg.repairText(event, lang, r) };
      this._notify = { id, repair: r, lang, event };

      const provider = App.settings?.sms_provider || 'phone_link';
      const providerLabels = {
        android_gateway: t('rp_prov_android'),
        twilio: t('rp_prov_twilio'),
        mock: t('rp_prov_mock')
      };
      const providerLabel = providerLabels[provider] || t('rp_prov_phonelink');

      Modal.open(
        `<span class="rp-modal-icon">${Utils.icon('messageCircle', 18)}</span> ${t('rp_notify_title')}`,
        `
        <div class="form-row">
          <div class="form-group">
            <label>${t('rp_ph_customer_name')}</label>
            <input class="form-control" value="${this.esc(msg.customerName || '—')}" disabled>
          </div>
          <div class="form-group">
            <label>${t('rp_ph_phone')} *</label>
            <input class="form-control" id="smsPhone" dir="ltr" value="${this.esc(msg.phone)}" placeholder="${this.esc(t('rp_ph_enter_phone'))}">
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>${t('rpx_msg_type')}</label>
            <select class="form-control" id="smsEvent" onchange="RepairsModule.refreshMessage()">
              ${this.MSG_EVENTS.map(ev => `<option value="${ev}" ${ev === msg.event ? 'selected' : ''}>${t('rpx_ev_' + ev)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label>${Utils.icon('globe', 13)} ${t('rpx_msg_language')}</label>
            <div class="rp-seg rp-seg--sm" role="radiogroup">
              ${this.MSG_LANGS.map(l => `
                <label><input type="radio" name="smsLang" value="${l.code}" ${l.code === msg.lang ? 'checked' : ''} onchange="RepairsModule.refreshMessage()"><span>${l.label}</span></label>`).join('')}
            </div>
            <small class="rp-hint">${this.esc(CustomerMsg.hint(msg.customerLanguage))}</small>
          </div>
        </div>
        <div class="form-group">
          <label>${t('rp_message_text')}</label>
          <textarea class="form-control" id="smsMessage" rows="5" dir="${msg.lang === 'ar' ? 'rtl' : 'ltr'}">${this.esc(msg.text)}</textarea>
        </div>
        <div style="font-size:0.8rem;color:var(--text-muted);margin-top:-6px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <span>${t('rp_sms_method')} <strong style="color:var(--primary)">${this.esc(providerLabel)}</strong></span>
          <button type="button" class="btn btn-outline btn-sm" style="padding:2px 8px;font-size:0.75rem" onclick="RepairsModule.copySmsText()">${Utils.icon('clipboard', 13)} ${t('rp_copy_text')}</button>
        </div>`,
        `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
         <button class="btn btn-outline" onclick="RepairsModule.openWhatsAppFromForm(${Number(id)})">${t('rp_open_wa_app')}</button>
         <button class="btn btn-success" onclick="RepairsModule.sendViaWhatsApp(${Number(id)})" style="display:inline-flex;align-items:center;gap:6px">
           ${Utils.icon('messageCircle', 14)} <span>${t('rp_send_wa')}</span>
         </button>
         <button class="btn btn-primary" onclick="RepairsModule.executeSendSMS(${Number(id)})">${Utils.icon('phone', 14)} ${t('rp_send_sms')}</button>`,
        'modal-lg rp-modal'
      );
    } catch (e) {
      Toast.error(e.message || t('error'));
    }
  },

  refreshMessage() {
    if (!this._notify) return;
    const event = this.$('smsEvent')?.value || this._notify.event;
    const lang = CustomerMsg.picked('smsLang');
    CustomerMsg.fill('smsMessage', CustomerMsg.repairText(event, lang, this._notify.repair), lang);
    Object.assign(this._notify, { lang, event });
  },

  copySmsText() {
    const phone = this.$('smsPhone')?.value.trim() || '';
    const text = this.$('smsMessage')?.value.trim() || '';
    if (!text) return Toast.info(t('rp_nothing_to_copy'));
    navigator.clipboard.writeText(`${t('rp_ph_phone')}: ${phone}\n\n${text}`)
      .then(() => Toast.success(t('rp_copied')))
      .catch(() => Toast.info(t('rp_copy_failed')));
  },

  // Sends through the connected WhatsApp service. Records the notification only after a real send.
  async sendViaWhatsApp(id) {
    const phone = this.$('smsPhone')?.value.trim();
    const text = this.$('smsMessage')?.value.trim();
    if (!phone) return Toast.error(t('rp_enter_phone'));
    if (!text) return Toast.error(t('rp_empty_message'));

    this._wa = { id, phone, text };

    try {
      Loading.show();
      let waStatus = { status: 'disconnected' };
      try {
        waStatus = (await window.api.whatsapp.getStatus()) || waStatus;
      } catch (_) { }

      if (waStatus.status === 'ready') {
        await window.api.whatsapp.sendMessage({ phone, message: text });
        await window.api.repair.markNotified({
          repairId: id, channel: 'whatsapp', userId: App.currentUser?.id || null
        });
        Loading.hide();
        Modal.close();
        Toast.success(t('rp_wa_sent'));
        await this.load();
        return;
      }

      Loading.hide();
      Modal.open(
        t('rp_wa_off_title'),
        `
        <div style="text-align:center;padding:16px">
          <div style="margin-bottom:12px;color:var(--warning)">${Utils.icon('messageCircle', 48)}</div>
          <p>${t('rp_wa_off_text')}</p>
          <p style="color:var(--text-muted);font-size:0.9rem">${t('rp_wa_off_hint')}</p>
        </div>`,
        `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
         <button class="btn btn-outline" onclick="RepairsModule.goToWhatsAppSettings()">${Utils.icon('settings', 14)} ${t('rp_wa_connect')}</button>
         <button class="btn btn-success" onclick="RepairsModule.openWhatsAppChat()">${t('rp_wa_open_chat')}</button>`
      );
    } catch (e) {
      Loading.hide();
      Toast.error(t('rp_wa_error') + (e.message || ''));
    }
  },

  goToWhatsAppSettings() {
    Modal.close();
    App.navigate('settings');
  },

  openWhatsAppFromForm(id) {
    const phone = this.$('smsPhone')?.value.trim() || '';
    const text = this.$('smsMessage')?.value.trim() || '';
    if (!phone) return Toast.error(t('rp_enter_phone'));
    this._wa = { id, phone, text };
    this.openWhatsAppChat();
  },

  buildWaUrl(phone, text) {
    let p = String(phone).replace(/[^\d]/g, '');
    if (p.startsWith('00')) p = p.slice(2);
    if (p.startsWith('0')) {
      p = '213' + p.slice(1);
    } else if (p.length === 9 && ['5', '6', '7'].includes(p[0])) {
      p = '213' + p;
    }
    return `https://wa.me/${p}?text=${encodeURIComponent(text || '')}`;
  },

  // Opens the chat only. It does NOT mark the repair as notified, because opening a chat does not mean the message was sent.
  openWhatsAppChat() {
    const { phone, text } = this._wa || {};
    if (!phone) return Toast.error(t('rp_enter_phone'));

    const url = this.buildWaUrl(phone, text);
    if (window.api?.system?.openExternal) {
      window.api.system.openExternal(url);
      Modal.close();
      Toast.info(t('rp_wa_opened'));
    } else {
      navigator.clipboard?.writeText(url).catch(() => { });
      Toast.info(t('rp_wa_link_copied'));
    }
  },

  async executeSendSMS(id, provider) {
    const phone = this.$('smsPhone')?.value.trim();
    const text = this.$('smsMessage')?.value.trim();
    if (!phone) return Toast.error(t('rp_enter_phone'));
    if (!text) return Toast.error(t('rp_empty_message'));

    try {
      Loading.show();
      const result = await window.api.repair.sendSMS({
        repairId: id, phone, message: text, provider, userId: App.currentUser?.id || null
      });
      Loading.hide();
      if (result?.success) {
        Modal.close();
        Toast.success(result.message || t('sms_sent_success'));
        await this.load();
      } else {
        Toast.error(result?.message || t('rp_sms_failed'));
      }
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('rp_sms_failed'));
    }
  },

  // ---------- printing (hidden iframe: no popup window) ----------
  printHtml(html) {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();

    let removed = false;
    const cleanup = () => {
      if (removed) return;
      removed = true;
      iframe.remove();
    };

    iframe.contentWindow.onafterprint = () => setTimeout(cleanup, 300);

    setTimeout(() => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
        setTimeout(cleanup, 60000); // safety net if afterprint never fires
      } catch (err) {
        console.error('print error:', err);
        Toast.error(t('rp_print_failed'));
        cleanup();
      }
    }, 300);
  },

  buildTicketHtml(r) {
    const shop = this.shopName();
    const barcode = Utils.generateBarcodeDataUrl(r.ticket_number, {
      height: 44, width: 2, displayValue: true, fontSize: 12
    });
    const terms = this.termsLabel(r);
    const rows = [
      [t('rp_t_customer'), this.esc(r.customer_name || '—')],
      [t('rp_t_phone'), `<span dir="ltr">${this.esc(r.customer_phone || '—')}</span>`],
      [t('rp_t_device'), this.esc(this.deviceName(r))],
      ...(r.accessories ? [[t('rp_accessories'), this.esc(r.accessories)]] : []),
      [t('rp_problem'), this.esc(r.problem_description)],
      [t('rp_t_estimate'), this.num(r.estimated_cost) > 0 ? Utils.currency(r.estimated_cost) : t('rp_t_unset')],
      [t('rp_t_advance'), Utils.currency(this.num(r.advance_paid))],
      ...(terms ? [[t('rpx_pt_title'), this.esc(terms)]] : []),
      ...(r.payment_due_date ? [[t('rpx_pt_due'), Utils.date(r.payment_due_date)]] : []),
      [t('rp_t_received'), Utils.datetime(r.received_at || new Date())],
      ...(r.expected_delivery ? [[t('rp_t_expected'), Utils.date(r.expected_delivery)]] : [])
    ];

    return `
<!DOCTYPE html>
<html dir="${this.dir()}" lang="${this.lang()}">
<head>
<meta charset="utf-8">
<title>${this.tr('rp_ticket_doc_title', { v: this.esc(r.ticket_number) })}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Tahoma, Arial, sans-serif; margin: 0; padding: 20px; color: #000; }
  .ticket { max-width: 480px; margin: 0 auto; border: 2px solid #000; border-radius: 8px; padding: 16px; }
  .shop { text-align: center; font-size: 20px; font-weight: bold; margin-bottom: 4px; }
  .title { text-align: center; font-size: 14px; margin-bottom: 12px; }
  .barcode { text-align: center; margin: 10px 0; }
  .barcode img { max-width: 100%; }
  .ticket-no { text-align: center; font-size: 18px; font-weight: bold; letter-spacing: 1px; margin: 8px 0; }
  .row { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-bottom: 1px dashed #ccc; font-size: 13px; }
  .row .label { font-weight: bold; white-space: nowrap; }
  .row .value { text-align: end; }
  .footer { text-align: center; font-size: 12px; margin-top: 14px; }
  @media print { body { padding: 0; } .ticket { border: none; } }
</style>
</head>
<body>
  <div class="ticket">
    <div class="shop">${this.esc(shop)}</div>
    <div class="title">${t('rp_ticket_heading')}</div>
    <div class="barcode">${barcode ? `<img src="${barcode}" alt="barcode">` : ''}</div>
    ${barcode ? '' : `<div class="ticket-no">${this.esc(r.ticket_number)}</div>`}
    <div>
      ${rows.map(([l, v]) => `<div class="row"><span class="label">${l}:</span><span class="value">${v}</span></div>`).join('')}
    </div>
    <div class="footer">${t('rp_ticket_footer')}<br>${this.esc(shop)} - ${t('rp_thanks')}</div>
  </div>
</body>
</html>`;
  },

  printTicketData(r) {
    if (!r) return;
    this.printHtml(this.buildTicketHtml(r));
  },

  async printTicketById(id) {
    try {
      const r = await window.api.repair.getRepair({ id });
      if (r) this.printTicketData(r);
      else Toast.error(t('rp_not_found'));
    } catch (e) {
      Toast.error(e.message || t('rp_fetch_failed'));
    }
  },

  showPostSaveOptions(r) {
    const deviceName = this.deviceName(r);
    Modal.open(
      this.tr('rp_post_title', { v: this.esc(r.ticket_number) }),
      `
      <div style="text-align:center;padding:16px 8px">
        <div style="margin-bottom:12px;color:var(--success)">${Utils.icon('check', 48)}</div>
        <h4 style="margin:0 0 6px 0;font-size:1.15rem;color:var(--text)">${t('rp_post_heading')}</h4>
        <div style="font-size:1rem;font-weight:700;color:var(--primary);margin-bottom:6px">${this.esc(deviceName)}</div>
        <p style="color:var(--text-muted);font-size:0.9rem;margin:0 0 16px 0">
          ${t('rp_ticket_no_label')} <code style="font-size:0.95rem;background:var(--bg-secondary);padding:3px 8px;border-radius:4px;font-weight:bold">${this.esc(r.ticket_number)}</code>
        </p>
        <div style="background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;padding:12px;text-align:start;font-size:0.88rem;color:var(--text-muted)">
          <strong>${t('rp_tip_label')}</strong> ${t('rp_tip_text')}
        </div>
      </div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('close')}</button>
       <button class="btn btn-outline" onclick="RepairsModule.sendSMS(${Number(r.id)})">${Utils.icon('messageCircle', 14)} ${t('rpx_notify')}</button>
       <button class="btn btn-outline" onclick="RepairsModule.printTicketById(${Number(r.id)})">${Utils.icon('fileText', 14)} ${t('rp_print_customer_ticket')}</button>
       <button class="btn btn-warning" onclick="RepairsModule.openBarcodeModal(${Number(r.id)})">${Utils.icon('print', 14)} ${t('rp_phone_barcode')}</button>`
    );
  },

  // ---------- phone sticker ----------
  stickerSizes: {
    '50x30': { widthCss: '50mm', heightCss: '30mm', fontBase: '10px', barcodeH: 36, qrSize: '32px' },
    '40x25': { widthCss: '40mm', heightCss: '25mm', fontBase: '8.5px', barcodeH: 28, qrSize: '26px' },
    '58mm': { widthCss: '54mm', heightCss: 'auto', fontBase: '10.5px', barcodeH: 36, qrSize: '32px' }
  },

  async openBarcodeModal(repairId) {
    try {
      Loading.show();
      const r = await window.api.repair.getRepair({ id: repairId });
      Loading.hide();
      if (!r) return Toast.error(t('rp_not_found'));

      const barcodeDataUrl = Utils.generateBarcodeDataUrl(r.ticket_number, {
        format: 'CODE128', width: 2, height: 38, displayValue: true, fontSize: 11
      });

      let qrDataUrl = '';
      try {
        qrDataUrl = await window.api.system.generateQRCode(r.ticket_number);
      } catch (_) { }

      Modal.open(
        this.tr('rp_sticker_title', { v: this.esc(r.ticket_number) }),
        `
        <p style="color:var(--text-muted);font-size:0.9rem;margin-top:0">${t('rp_sticker_hint')}</p>

        <div class="sticker-preview" style="display:flex;justify-content:center;margin:16px 0">
          <div class="sticker-container" style="width:50mm;min-height:30mm;border:1px dashed var(--border);padding:6px;font-size:10px">
            <div class="sticker-header" style="display:flex;justify-content:space-between;font-weight:bold">
              <span>${this.esc(this.shopName())}</span>
              <span>${Utils.date(r.received_at || new Date())}</span>
            </div>
            <div class="device-name" style="font-weight:bold;text-align:center;margin:4px 0">${this.esc(this.deviceName(r))}</div>
            <div class="client-info" style="display:flex;justify-content:space-between;gap:8px">
              <span>${t('rp_t_customer')}: ${this.esc(r.customer_name || t('rp_customer_fallback'))}</span>
              <span dir="ltr">${this.esc(r.customer_phone || '')}</span>
            </div>
            <div>${t('rp_problem')}: ${this.esc(r.problem_description || t('rp_repair_fallback'))}</div>
            <div class="code-row" style="display:flex;align-items:center;justify-content:center;gap:8px;margin-top:6px">
              <div class="barcode-wrap" style="text-align:center">
                ${barcodeDataUrl ? `<img src="${barcodeDataUrl}" style="max-width:100%;display:block;" alt="barcode">` : `<strong>${this.esc(r.ticket_number)}</strong>`}
              </div>
              ${qrDataUrl ? `<div id="stickerQrWrap"><img src="${qrDataUrl}" style="width:36px;height:36px;display:block;" alt="QR"></div>` : ''}
            </div>
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label>${t('rp_sticker_size')}</label>
            <select class="form-control" id="stickerSizeSelect">
              <option value="50x30">${t('rp_size_std')}</option>
              <option value="40x25">${t('rp_size_small')}</option>
              <option value="58mm">${t('rp_size_roll')}</option>
            </select>
          </div>
          <div class="form-group">
            <label>${t('rp_copies')}</label>
            <input type="number" class="form-control" id="stickerQty" min="1" max="10" value="1">
          </div>
        </div>
        <div style="display:flex;gap:16px;flex-wrap:wrap">
          <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="stickerShowQr" checked> ${t('rp_include_qr')}</label>
          <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="stickerShowProblem" checked> ${t('rp_show_problem')}</label>
        </div>
        `,
        `<button class="btn btn-secondary" onclick="Modal.close()">${t('close')}</button>
         <button class="btn btn-primary" onclick="RepairsModule.doPrintPhoneBarcode(${Number(repairId)})">${Utils.icon('print', 14)} ${t('rp_print_sticker_now')}</button>`,
        'modal-md'
      );
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('rp_sticker_failed'));
    }
  },

  buildStickerHtml(r, { size, qty, showQr, showProblem, qrDataUrl }) {
    const s = this.stickerSizes[size] || this.stickerSizes['50x30'];
    const barcode = Utils.generateBarcodeDataUrl(r.ticket_number, {
      format: 'CODE128', width: 2, height: s.barcodeH, displayValue: true,
      fontSize: size === '40x25' ? 9 : 11
    });

    const sticker = `
      <div class="sticker-container">
        <div class="sticker-header">
          <span>${this.esc(this.shopName())}</span>
          <span>${Utils.date(r.received_at || new Date())}</span>
        </div>
        <div class="device-name">${this.esc(this.deviceName(r))}</div>
        <div class="client-info">
          <span>${t('rp_t_customer')}: ${this.esc(r.customer_name || t('rp_customer_fallback'))}</span>
          <span dir="ltr">${this.esc(r.customer_phone || '')}</span>
        </div>
        ${showProblem && r.problem_description ? `<div class="problem">${t('rp_problem')}: ${this.esc(r.problem_description)}</div>` : ''}
        <div class="code-row">
          <div class="barcode-wrap">
            ${barcode ? `<img src="${barcode}" alt="barcode">` : `<strong>${this.esc(r.ticket_number)}</strong>`}
          </div>
          ${showQr && qrDataUrl ? `<div class="qr-wrap"><img src="${qrDataUrl}" style="width:${s.qrSize};height:${s.qrSize}" alt="QR"></div>` : ''}
        </div>
      </div>`;

    const body = Array(qty).fill(sticker).join('');

    return `
<!DOCTYPE html>
<html dir="${this.dir()}" lang="${this.lang()}">
<head>
<meta charset="utf-8">
<title>${this.tr('rp_sticker_doc_title', { v: this.esc(r.ticket_number) })}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Tahoma, Arial, sans-serif; margin: 0; padding: 8px; color: #000; font-size: ${s.fontBase}; }
  .sticker-container { width: ${s.widthCss}; height: ${s.heightCss}; border: 1px solid #000; border-radius: 4px; padding: 4px; margin: 0 auto 8px; overflow: hidden; page-break-inside: avoid; }
  .sticker-header { display: flex; justify-content: space-between; font-weight: bold; }
  .device-name { font-weight: bold; text-align: center; margin: 2px 0; }
  .client-info { display: flex; justify-content: space-between; gap: 6px; }
  .problem { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .code-row { display: flex; align-items: center; justify-content: center; gap: 6px; margin-top: 4px; }
  .barcode-wrap img { max-width: 100%; display: block; }
  @page { margin: 4mm; }
  @media print { body { padding: 0; } .sticker-container { border: none; } }
</style>
</head>
<body>
${body}
</body>
</html>`;
  },

  async doPrintPhoneBarcode(repairId) {
    try {
      const r = await window.api.repair.getRepair({ id: repairId });
      if (!r) return Toast.error(t('rp_not_found'));

      const size = this.$('stickerSizeSelect')?.value || '50x30';
      const qty = Math.min(Math.max(parseInt(this.$('stickerQty')?.value, 10) || 1, 1), 10);
      const showQr = this.$('stickerShowQr')?.checked ?? true;
      const showProblem = this.$('stickerShowProblem')?.checked ?? true;

      let qrDataUrl = '';
      if (showQr) {
        try {
          qrDataUrl = await window.api.system.generateQRCode(r.ticket_number);
        } catch (_) { }
      }

      this.printHtml(this.buildStickerHtml(r, { size, qty, showQr, showProblem, qrDataUrl }));
    } catch (e) {
      Toast.error(e.message || t('rp_print_failed'));
    }
  },

  // ---------- edit ----------
  async editRepair(id) {
    try {
      const r = await window.api.repair.getRepair({ id });
      if (!r) return Toast.error(t('rp_not_found'));
      if (this.isLocked(r.status)) {
        return Toast.error(t(r.status === 'delivered' ? 'rp_locked_edit_delivered' : 'rp_locked_edit_cancelled'));
      }

      const { customers, techs } = await this.loadStaffAndCustomers();

      Modal.open(
        `<span class="rp-modal-icon">${Utils.icon('edit', 18)}</span> ${this.tr('rp_edit_title', { v: this.esc(r.ticket_number) })}`,
        `
        <div class="rp-form">
        <section class="rp-form-sec">
          <h4 class="rp-sec-title">${Utils.icon('user', 16)} ${t('rp_customer_info')}</h4>
          <div class="form-group">
            <label>${t('customer_name')}</label>
            <select class="form-control" id="rCustomer" onchange="RepairsModule.onCustomerChange()">
              ${customers.map(c => `<option value="${Number(c.id)}" ${String(c.id) === String(r.customer_id) ? 'selected' : ''}>${this.esc(c.full_name)} ${c.phone ? `(${this.esc(c.phone)})` : ''}</option>`).join('')}
            </select>
          </div>
          ${this.messageLanguageHtml(r.message_language, r.customer_message_language)}
        </section>
        <section class="rp-form-sec">
          <h4 class="rp-sec-title">${Utils.icon('phone', 16)} ${t('rp_device_info')}</h4>
          <div class="form-row">
            <div class="form-group"><label>${t('device_type')} *</label><input class="form-control" id="rDeviceType" maxlength="100" value="${this.esc(r.device_type || '')}"></div>
            <div class="form-group"><label>${t('device_brand')}</label><input class="form-control" id="rBrand" maxlength="60" value="${this.esc(r.device_brand || '')}"></div>
            <div class="form-group"><label>${t('device_model')}</label><input class="form-control" id="rModel" maxlength="100" value="${this.esc(r.device_model || '')}"></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label>${t('device_serial')}</label><input class="form-control" id="rSerial" maxlength="100" value="${this.esc(r.device_serial || '')}"></div>
            <div class="form-group"><label>${t('accessories')}</label><input class="form-control" id="rAccessories" maxlength="500" value="${this.esc(r.accessories || '')}"></div>
            <div class="form-group"><label>${t('priority')}</label>
              <select class="form-control" id="rPriority">
                ${['low', 'normal', 'high', 'urgent'].map(p => `<option value="${p}" ${r.priority === p ? 'selected' : ''}>${t('priority_' + p)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="form-group"><label>${t('problem')} *</label><textarea class="form-control" id="rProblem" rows="3" maxlength="2000">${this.esc(r.problem_description || '')}</textarea></div>
        </section>
        <section class="rp-form-sec">
          <h4 class="rp-sec-title">${Utils.icon('cash', 16)} ${t('rpx_cost_section')}</h4>
          <div class="form-row">
            <div class="form-group"><label>${t('estimated_cost')}</label><input type="number" class="form-control" id="rEstimated" min="0" step="0.01" value="${this.esc(r.estimated_cost ?? '')}"></div>
            <div class="form-group"><label>${t('labor_cost')}</label><input type="number" class="form-control" id="rLabor" min="0" step="0.01" value="${this.num(r.labor_cost)}"></div>
            <div class="form-group">
              <label>${t('parts_cost')}</label>
              <div class="form-control" style="background:var(--bg-secondary)" title="${this.esc(t('rp_parts_managed'))}">${Utils.currency(this.num(r.parts_cost))}</div>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group"><label>${t('advance_paid')}</label><input type="number" class="form-control" value="${this.num(r.advance_paid)}" disabled title="${this.esc(t('rp_advance_managed'))}"></div>
            <div class="form-group"><label>${t('technician')}</label>
              <select class="form-control" id="rTechnician">
                <option value="">${t('rp_no_tech_opt')}</option>
                ${techs.map(u => `<option value="${Number(u.id)}" ${String(u.id) === String(r.technician_id) ? 'selected' : ''}>${this.esc(u.full_name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group"><label>${t('rp_expected_delivery')}</label><input type="date" class="form-control" id="rExpected" value="${this.esc(r.expected_delivery || '')}"></div>
          </div>
          ${this.paymentTermsHtml(r)}
        </section>
        <div class="form-group"><label>${t('rp_tech_notes')}</label><textarea class="form-control" id="rNotes" rows="2" maxlength="1000">${this.esc(r.technician_notes || '')}</textarea></div>
        </div>`,
        `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
         <button class="btn btn-primary" onclick="RepairsModule.saveRepairEdit(${Number(id)})">${t('save')}</button>`,
        'modal-lg rp-modal'
      );
      this.onTermsChange();
    } catch (e) {
      Toast.error(e.message || t('error'));
    }
  },

  async saveRepairEdit(id) {
    const val = (k) => this.$(k)?.value ?? '';
    const data = {
      id,
      customer_id: val('rCustomer') || null,
      device_type: val('rDeviceType').trim(),
      device_brand: val('rBrand').trim(),
      device_model: val('rModel').trim(),
      device_serial: val('rSerial').trim(),
      accessories: val('rAccessories').trim(),
      priority: val('rPriority') || 'normal',
      problem_description: val('rProblem').trim(),
      estimated_cost: val('rEstimated') || null,
      labor_cost: parseFloat(val('rLabor')) || 0,
      // parts_cost is intentionally not sent: it is managed by the spare-parts module
      technician_id: val('rTechnician') || null,
      expected_delivery: val('rExpected') || null,
      technician_notes: val('rNotes').trim() || null,
      ...this.readTermsAndLanguage()
    };

    if (!data.device_type) return Toast.error(t('required'));
    if (!data.problem_description) return Toast.error(t('required'));
    if (!this.validateTerms(data)) return;

    try {
      Loading.show();
      await window.api.repair.updateRepair(data);
      if (data.save_language_to_customer) CustomerMsg.invalidate();
      Loading.hide();
      Modal.close();
      Toast.success(t('rp_changes_saved'));
      await this.load();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('error'));
    }
  },

  // ---------- print ticket by id (used by buttons above) ----------
  printTicket(id) {
    return this.printTicketById(id);
  },

};
