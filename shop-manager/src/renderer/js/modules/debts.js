// =============================================
// Debts Module — سجل الديون الكامل
// =============================================
const FAILED = Symbol('failed');

const DebtsModule = {
  currentTab: 'customer',
  customerDebts: [],
  supplierDebts: [],
  searchQuery: '',
  _searchTimer: null,
  _busy: new Set(),

  // ─── Helpers ────────────────────────────────────────────────────────────────
  esc(v) { return Utils.escapeHtml(v == null ? '' : String(v)); },

  money(v) { return Utils.currency(Number(v) || 0); },

  round2(n) { return Math.round((Number(n) || 0) * 100) / 100; },

  remainingOf(d) {
    return this.round2((Number(d.amount) || 0) - (Number(d.paid_amount) || 0));
  },

  // Local calendar date as YYYY-MM-DD (avoids UTC shift from new Date('YYYY-MM-DD'))
  todayStr() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  },

  isOverdue(d, today) {
    return this.remainingOf(d) > 0 && !!d.due_date && String(d.due_date).slice(0, 10) < today;
  },

  personName(d, type) {
    return (type === 'customer' ? d.customer_name : d.supplier_name) || '—';
  },

  personPhone(d, type) {
    return (type === 'customer' ? d.customer_phone : d.supplier_phone) || '';
  },

  getList(type) {
    return type === 'customer' ? this.customerDebts : this.supplierDebts;
  },

  getDebt(id, type) {
    return this.getList(type).find((x) => Number(x.id) === Number(id)) || null;
  },

  // Normalizes Algerian numbers to international format (213…) for WhatsApp.
  normalizePhone(raw) {
    let p = String(raw || '').replace(/[^\d+]/g, '');
    if (p.startsWith('+')) p = p.slice(1);
    else if (p.startsWith('00')) p = p.slice(2);
    if (p.startsWith('0')) p = '213' + p.slice(1);
    else if (p.length === 9 && ['5', '6', '7'].includes(p[0])) p = '213' + p;
    return p;
  },

  // Runs an async action with a spinner; shows a toast on failure.
  // Returns FAILED on error so callers can stop.
  async run(fn, fallbackMsg = t('debt_something_went_wrong')) {
    Loading.show();
    try {
      return await fn();
    } catch (e) {
      Toast.error(e?.message || fallbackMsg);
      return FAILED;
    } finally {
      Loading.hide();
    }
  },

  // Prevents double submission. Disables the optional button while running.
  async guard(key, fn, btn = null) {
    if (this._busy.has(key)) return;
    this._busy.add(key);
    if (btn) btn.disabled = true;
    try {
      return await fn();
    } finally {
      this._busy.delete(key);
      if (btn && btn.isConnected) btn.disabled = false;
    }
  },

  async fetchDebt(id, type) {
    if (type !== 'customer' && type !== 'supplier') return null;
    const rows = type === 'customer'
      ? await window.api.debt.getCustomerDebts({ id })
      : await window.api.debt.getSupplierDebts({ id });
    return rows && rows[0] ? { ...rows[0], _type: type } : null;
  },

  // ─── Render ─────────────────────────────────────────────────────────────────
  async render() {
    const container = document.getElementById('pageContainer');
    container.innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-title">
            <div class="page-title-icon">${Utils.icon('card', 22)}</div>
            <span data-i18n="debts_title">${t('debts_title', 'سجل الديون')}</span>
          </div>
          <div class="page-actions">
            <button class="btn btn-primary" id="addDebtBtn" onclick="DebtsModule.showAddDebt()">
              + ${t('add_debt_manual', 'إضافة دين يدوي')}
            </button>
          </div>
        </div>

        <div class="tabs">
          <button class="tab-btn active" data-tab="customer" onclick="DebtsModule.showTab('customer')">
            ${Utils.icon('users', 16)} <span data-i18n="customer_debts">${t('customer_debts', 'ديون الزبائن')}</span>
          </button>
          <button class="tab-btn" data-tab="supplier" onclick="DebtsModule.showTab('supplier')">
            ${Utils.icon('truck', 16)} <span data-i18n="supplier_debts">${t('supplier_debts', 'ديون الموردين')}</span>
          </button>
        </div>

        <div id="debtStats" style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:16px"></div>

        <div class="search-bar" style="margin-bottom:12px">
          <div class="search-input-wrap" style="flex:1">
            <span class="search-icon">${Utils.icon('search', 16)}</span>
            <input type="text" class="search-input" id="debtSearch"
              placeholder="${t('search_debt_placeholder', 'بحث باسم الزبون أو المورد...')}"
              oninput="DebtsModule.onSearch(this.value)">
          </div>
          <select class="form-control" id="debtStatusFilter" onchange="DebtsModule.renderTable()" style="width:160px">
            <option value="">${t('filter_all_statuses', 'كل الحالات')}</option>
            <option value="pending">${t('status_pending', 'غير مدفوع')}</option>
            <option value="partial">${t('status_partial', 'مدفوع جزئياً')}</option>
            <option value="paid">${t('status_paid', 'مدفوع بالكامل')}</option>
          </select>
          <button class="btn btn-secondary btn-sm" onclick="DebtsModule.reload()">${Utils.icon('refresh', 14)}</button>
        </div>

        <div class="table-wrapper" id="debtsTable"></div>
      </div>`;

    await this.loadAll();
  },

  async loadAll() {
    const [cust, supp] = await Promise.allSettled([
      window.api.debt.getCustomerDebts({}),
      window.api.debt.getSupplierDebts({}),
    ]);

    const errors = [];
    if (cust.status === 'fulfilled') this.customerDebts = cust.value || [];
    else errors.push(cust.reason);
    if (supp.status === 'fulfilled') this.supplierDebts = supp.value || [];
    else errors.push(supp.reason);

    if (errors.length) {
      Toast.error(`${t('error', 'خطأ')}: ${errors[0]?.message || t('debt_could_not_load_the_debt_history')}`);
    }

    this.renderStats();
    this.renderTable();
  },

  async reload() {
    const el = document.getElementById('debtsTable');
    if (el) el.innerHTML = `<div class="empty-state"><div class="loading-spinner"></div></div>`;
    await this.loadAll();
  },

  async refreshAll() {
    await this.reload();
    if (window.SuppliersModule?.load) await window.SuppliersModule.load();
    if (window.CustomersModule?.load) await window.CustomersModule.load();
  },

  showTab(tab) {
    if (tab !== 'customer' && tab !== 'supplier') return;
    this.currentTab = tab;
    document.querySelectorAll('.tabs .tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    const addBtn = document.getElementById('addDebtBtn');
    if (addBtn) {
      const label = tab === 'customer'
        ? t('add_customer_debt', 'إضافة دين زبون')
        : t('add_supplier_debt', 'إضافة دين مورد');
      addBtn.innerHTML = `+ ${label}`;
      addBtn.onclick = () => DebtsModule.showAddDebt(null, tab);
    }
    this.renderStats();
    this.renderTable();
  },

  // ─── Stats ──────────────────────────────────────────────────────────────────
  renderStats() {
    const el = document.getElementById('debtStats');
    if (!el) return;
    const list = this.getList(this.currentTab);

    const totalDebt = list.reduce((s, d) => s + (Number(d.amount) || 0), 0);
    const totalPaid = list.reduce((s, d) => s + (Number(d.paid_amount) || 0), 0);
    const totalLeft = list.reduce((s, d) => s + Math.max(0, this.remainingOf(d)), 0);
    const pendingCount = list.filter((d) => this.remainingOf(d) > 0).length;
    const settledCount = list.filter((d) => d.status === 'paid').length;

    el.innerHTML = `
      <div class="card" style="padding:14px;text-align:center">
        <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:4px">${t('total_debts', 'إجمالي الديون')}</div>
        <div style="font-size:1.5rem;font-weight:800;color:var(--danger)">${this.money(totalDebt)}</div>
        <div style="font-size:0.75rem;color:var(--text-muted)">${list.length} ${t('records_count', 'سجل')}</div>
      </div>
      <div class="card" style="padding:14px;text-align:center">
        <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:4px">${t('total_settled', 'تم التسديد')}</div>
        <div style="font-size:1.5rem;font-weight:800;color:var(--success)">${this.money(totalPaid)}</div>
        <div style="font-size:0.75rem;color:var(--text-muted)">${settledCount} ${t('fully_settled', 'مسدّد كاملاً')}</div>
      </div>
      <div class="card" style="padding:14px;text-align:center">
        <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:4px">${t('remaining_to_collect', 'المتبقي للتحصيل')}</div>
        <div style="font-size:1.5rem;font-weight:800;color:var(--warning)">${this.money(totalLeft)}</div>
        <div style="font-size:0.75rem;color:var(--text-muted)">${pendingCount} ${t('pending_debt', 'دين معلّق')}</div>
      </div>`;
  },

  // ─── Table ──────────────────────────────────────────────────────────────────
  onSearch(value) {
    clearTimeout(this._searchTimer);
    this._searchTimer = setTimeout(() => {
      this.searchQuery = String(value || '').trim().toLowerCase();
      this.renderTable();
    }, 300);
  },

  renderTable() {
    const el = document.getElementById('debtsTable');
    if (!el) return;

    const type = this.currentTab;
    const statusFilter = document.getElementById('debtStatusFilter')?.value || '';
    const q = this.searchQuery;

    let list = this.getList(type);

    if (q) {
      list = list.filter((d) =>
        [this.personName(d, type), this.personPhone(d, type), d.invoice_number, d.notes]
          .some((v) => String(v || '').toLowerCase().includes(q))
      );
    }
    if (statusFilter) list = list.filter((d) => d.status === statusFilter);

    if (!list.length) {
      const emptyLabel = statusFilter
        ? t('no_debts_status', 'لا توجد ديون بهذه الحالة')
        : q
        ? t('no_search_results', 'لا توجد نتائج للبحث')
        : t('no_debts_recorded', 'لا توجد ديون مسجلة');
      el.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">${Utils.icon('card', 48)}</div>
          <div class="empty-title">${emptyLabel}</div>
        </div>`;
      return;
    }

    const today = this.todayStr();
    const isCust = type === 'customer';

    el.innerHTML = `
      <table class="data-table">
        <thead><tr>
          <th>${isCust ? t('customer', 'الزبون') : t('supplier', 'المورد')}</th>
          <th>${t('phone', 'الهاتف')}</th>
          <th>${t('amount', 'المبلغ')}</th>
          <th>${t('paid_amount', 'المدفوع')}</th>
          <th>${t('remaining_amount', 'المتبقي')}</th>
          <th>${t('due_date', 'تاريخ الاستحقاق')}</th>
          <th>${t('status', 'الحالة')}</th>
          <th>${t('notes', 'ملاحظات')}</th>
          <th>${t('actions', 'الإجراءات')}</th>
        </tr></thead>
        <tbody>
          ${list.map((d) => this.rowHtml(d, type, today)).join('')}
        </tbody>
      </table>`;
  },

  rowHtml(d, type, today) {
    const id = Number(d.id);
    const remaining = this.remainingOf(d);
    const overdue = this.isOverdue(d, today);
    const phone = this.personPhone(d, type);
    const isCust = type === 'customer';

    return `
      <tr style="${overdue ? 'background:rgba(239,68,68,0.06)' : ''}">
        <td><strong>${this.esc(this.personName(d, type))}</strong></td>
        <td style="font-size:0.82rem">${this.esc(phone || '—')}</td>
        <td style="font-weight:700">${this.money(d.amount)}</td>
        <td style="color:var(--success)">${this.money(d.paid_amount)}</td>
        <td style="font-weight:800;color:${remaining > 0 ? 'var(--danger)' : 'var(--success)'}">${this.money(remaining)}</td>
        <td style="font-size:0.8rem;color:${overdue ? 'var(--danger)' : 'var(--text-muted)'}">
          ${d.due_date ? this.esc(Utils.date(d.due_date)) : '—'}
          ${overdue ? ` <span style="font-weight:bold;color:var(--danger)" title="${t('debt_overdue_warning', 'متأخر عن موعد الاستحقاق')}">!</span>` : ''}
        </td>
        <td>${Utils.statusBadge(d.status)}</td>
        <td style="font-size:0.8rem;color:var(--text-muted);max-width:120px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${this.esc(I18n.trData(d.notes) || '—')}</td>
        <td>
          <div style="display:flex;gap:4px;flex-wrap:wrap">
            <button class="btn btn-sm btn-outline" onclick="DebtsModule.viewDebt(${id},'${type}')" title="${t('view_details', 'تفاصيل وسجل الدفعات')}">${Utils.icon('eye', 14)}</button>
            ${remaining > 0 ? `<button class="btn btn-sm btn-success" onclick="DebtsModule.addPaymentModal(${id},'${type}')" title="${t('pay_installment', 'تسديد دفعة')}">${Utils.icon('cash', 14)}</button>` : ''}
            ${remaining > 0 && isCust && phone ? `<button class="btn btn-sm btn-warning" onclick="DebtsModule.openDebtReminderModal(${id})" title="${t('send_debt_reminder', 'إرسال تذكير بالدين')}">${Utils.icon('phone', 14)}</button>` : ''}
            <button class="btn btn-sm btn-secondary" onclick="DebtsModule.editDebt(${id},'${type}')" title="${t('edit')}">${Utils.icon('edit', 14)}</button>
            <button class="btn btn-sm btn-primary" onclick="DebtsModule.printReceipt(${id},'${type}')" title="${t('print_receipt', 'طباعة وصل')}">${Utils.icon('print', 14)}</button>
          </div>
        </td>
      </tr>`;
  },

  // ─── View details + payment history ─────────────────────────────────────────
  async viewDebt(debtId, type) {
    const id = Number(debtId);
    await this.run(async () => {
      const d = await this.fetchDebt(id, type);
      if (!d) return Toast.error(t('record_not_found', 'السجل غير موجود'));

      const realType = d._type || type;
      let payments = [];
      let paymentsError = null;
      try {
        payments = (await window.api.debt.getDebtPayments({ debtId: id, type: realType })) || [];
      } catch (e) {
        console.error('getDebtPayments error:', e);
        paymentsError = e;
      }

      const remaining = this.remainingOf(d);
      const personLabel = realType === 'supplier' ? t('supplier', 'المورد') : t('customer', 'الزبون');
      const personName = this.personName(d, realType);
      const personPhone = this.personPhone(d, realType) || '—';

      const emptyOrErrorHtml = paymentsError
        ? `<div style="color:var(--danger);text-align:center;padding:16px;font-size:0.9rem">
             ${Utils.icon('alertCircle', 28)}<br>
             <span style="display:block;margin-top:8px">${t('error_loading_payments', 'تعذر تحميل سجل الدفعات')}</span>
           </div>`
        : `<div style="color:var(--text-muted);text-align:center;padding:16px;font-size:0.9rem">
             ${Utils.icon('clipboard', 28)}<br>
             <span style="display:block;margin-top:8px">${t('no_payments_yet', 'لم يتم تسجيل أي دفعات حتى الآن')}</span>
           </div>`;

      const paymentsHtml = payments.length
        ? `<table class="data-table" style="font-size:0.82rem">
            <thead><tr>
              <th>#</th>
              <th>${t('paid_amount', 'المبلغ المدفوع')}</th>
              <th>${t('payment_method', 'طريقة الدفع')}</th>
              <th>${t('by_user', 'بواسطة')}</th>
              <th>${t('date_time', 'التاريخ والوقت')}</th>
              <th>${t('notes', 'ملاحظات')}</th>
            </tr></thead>
            <tbody>
              ${payments.map((p, i) => `
                <tr>
                  <td><strong>${i + 1}</strong></td>
                  <td style="font-weight:700;color:var(--success)">${this.money(p.amount)}</td>
                  <td>${this.esc(p.payment_method === 'cash' ? t('cash', 'نقداً') : (p.payment_method === 'card' ? t('card', 'بطاقة بنكية') : (p.payment_method === 'bank' ? t('bank_transfer', 'تحويل بنكي') : (p.payment_method === 'check' ? t('check', 'شيك') : (p.payment_method || t('cash', 'نقداً'))))))}</td>
                  <td style="color:var(--text-muted)">${this.esc(p.user_name || '—')}</td>
                  <td style="font-size:0.78rem;color:var(--text-muted)">${this.esc(Utils.datetime(p.created_at))}</td>
                  <td style="font-size:0.78rem">${this.esc(I18n.trData(p.notes) || '—')}</td>
                </tr>`).join('')}
            </tbody>
          </table>`
        : emptyOrErrorHtml;

      Modal.open(
        `${Utils.icon('card', 16)} ${t('debt_details_title', 'تفاصيل دين')} ${personLabel} — ${this.esc(personName)}`,
        `
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:16px">
          <div class="card" style="padding:12px;text-align:center">
            <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:4px">${t('original_amount', 'المبلغ الأصلي')}</div>
            <div style="font-size:1.3rem;font-weight:800">${this.money(d.amount)}</div>
          </div>
          <div class="card" style="padding:12px;text-align:center">
            <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:4px">${t('paid_amount', 'المدفوع')}</div>
            <div style="font-size:1.3rem;font-weight:800;color:var(--success)">${this.money(d.paid_amount)}</div>
          </div>
          <div class="card" style="padding:12px;text-align:center">
            <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:4px">${t('remaining_amount', 'المتبقي')}</div>
            <div style="font-size:1.3rem;font-weight:800;color:${remaining > 0 ? 'var(--danger)' : 'var(--success)'}">${this.money(remaining)}</div>
          </div>
        </div>

        <div class="card" style="padding:12px;margin-bottom:14px">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:0.88rem">
            <div><span style="color:var(--text-muted)">${personLabel}:</span> <strong>${this.esc(personName)}</strong></div>
            <div><span style="color:var(--text-muted)">${t('phone', 'الهاتف')}:</span> ${this.esc(personPhone)}</div>
            <div><span style="color:var(--text-muted)">${t('due_date', 'تاريخ الاستحقاق')}:</span> ${d.due_date ? this.esc(Utils.date(d.due_date)) : '—'}</div>
            <div><span style="color:var(--text-muted)">${t('status', 'الحالة')}:</span> ${Utils.statusBadge(d.status)}</div>
            ${d.invoice_number ? `<div style="grid-column:1/-1"><span style="color:var(--text-muted)">${t('invoice_number', 'رقم الفاتورة')}:</span> <code>${this.esc(d.invoice_number)}</code></div>` : ''}
            ${d.notes ? `<div style="grid-column:1/-1"><span style="color:var(--text-muted)">${t('notes', 'ملاحظات')}:</span> ${this.esc(I18n.trData(d.notes))}</div>` : ''}
          </div>
        </div>

        <div class="card" style="padding:12px">
          <div class="card-title" style="margin-bottom:10px;display:flex;align-items:center;gap:6px">
            ${Utils.icon('clipboard', 16)}
            <span>${t('payments_history', 'سجل الدفعات المسددة')}</span>
            ${paymentsError ? '' : `<span style="margin-right:auto;font-size:0.78rem;background:var(--primary-soft,rgba(99,102,241,0.1));color:var(--primary);padding:2px 8px;border-radius:10px;font-weight:700">${payments.length} ${t('payments_count', 'دفعة')}</span>`}
          </div>
          ${paymentsHtml}
        </div>`,
        `<button class="btn btn-secondary" onclick="Modal.close()">${t('close')}</button>
         ${remaining > 0 ? `<button class="btn btn-success" onclick="Modal.close();DebtsModule.addPaymentModal(${id},'${realType}')">${Utils.icon('cash', 15)} ${realType === 'supplier' ? t('pay_supplier_debt', 'تسديد دفعة للمورد') : t('pay_installment', 'تسديد دفعة')}</button>` : ''}
         <button class="btn btn-primary" onclick="DebtsModule.printReceipt(${id},'${realType}')">${Utils.icon('print', 15)} ${t('print_receipt', 'طباعة الوصل')}</button>`,
        'modal-lg'
      );
    }, t('error_loading_debt', 'فشل تحميل تفاصيل الدين'));
  },

  // ─── Payment ────────────────────────────────────────────────────────────────
  async addPaymentModal(debtId, type) {
    const id = Number(debtId);
    if (type !== 'customer' && type !== 'supplier') {
      return Toast.error(t('error', 'نوع الدين غير صالح'));
    }

    // Re-read the debt so the maximum is current, not stale.
    const d = await this.run(() => this.fetchDebt(id, type), t('error_loading_debt', 'فشل تحميل الدين'));
    if (d === FAILED) return;
    if (!d) return Toast.error(t('record_not_found', 'السجل غير موجود'));

    const remaining = this.remainingOf(d);
    if (remaining <= 0) return Toast.info(t('debt_fully_paid', 'هذا الدين مسدّد بالكامل'));

    const max = remaining.toFixed(2);
    const personLabel = type === 'supplier' ? t('supplier', 'المورد') : t('customer', 'الزبون');
    const personName = this.personName(d, type);

    Modal.open(`${Utils.icon('cash', 16)} ${t('pay_installment', 'تسديد دفعة')}`, `
      <div class="card" style="padding:10px 14px;margin-bottom:14px;background:var(--bg-secondary);border-radius:8px">
        <div style="font-size:0.85rem;color:var(--text-muted)">${personLabel}: <strong style="color:var(--text-primary)">${this.esc(personName)}</strong></div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px">
          <span style="font-size:0.82rem;color:var(--text-muted)">${t('remaining_amount', 'المتبقي')}:</span>
          <span style="font-size:1.15rem;font-weight:800;color:var(--danger)">${this.money(max)}</span>
        </div>
      </div>
      <div class="form-group">
        <label>${t('paid_amount', 'المبلغ المدفوع')} *</label>
        <input type="number" class="form-control" id="payAmt" value="${max}" min="0.01" max="${max}" step="0.01">
      </div>
      <div class="form-group">
        <label>${t('payment_method', 'طريقة الدفع')}</label>
        <select class="form-control" id="payMethod">
          <option value="cash">${t('cash', 'نقداً')}</option>
          <option value="card">${t('card', 'بطاقة بنكية')}</option>
          <option value="bank">${t('bank_transfer', 'تحويل بنكي')}</option>
          <option value="check">${t('check', 'شيك')}</option>
        </select>
      </div>
      <div class="form-group">
        <label>${t('notes', 'ملاحظات')}</label>
        <textarea class="form-control" id="payNotes" rows="2" placeholder="${t('notes', 'ملاحظات...')}"></textarea>
      </div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
       <button class="btn btn-success" id="confirmPayBtn" onclick="DebtsModule.savePayment(${id},'${type}')">
         ${Utils.icon('check', 15)} ${t('confirm_payment', 'تأكيد التسديد')}
       </button>`
    );
  },

  async savePayment(debtId, type) {
    const id = Number(debtId);
    const btn = document.getElementById('confirmPayBtn');
    await this.guard(`pay:${type}:${id}`, async () => {
      const raw = parseFloat(document.getElementById('payAmt')?.value);
      if (!(raw > 0)) return Toast.error(t('invalid_amount', 'يرجى إدخال مبلغ صحيح'));
      const amount = this.round2(raw);

      // Validate against the current balance, not the one from when the modal opened.
      const current = await this.run(() => this.fetchDebt(id, type), t('error_loading_debt', 'فشل تحميل الدين'));
      if (current === FAILED) return;
      if (!current) return Toast.error(t('record_not_found', 'السجل غير موجود'));

      const realType = current._type || type;
      const remaining = this.remainingOf(current);
      if (remaining <= 0) return Toast.info(t('debt_fully_paid', 'هذا الدين مسدّد بالكامل'));
      if (amount > remaining) return Toast.error(`${t('amount_greater_than_remaining', 'المبلغ أكبر من المتبقي')} (${remaining.toFixed(2)})`);

      const method = document.getElementById('payMethod')?.value || 'cash';
      const notes = document.getElementById('payNotes')?.value.trim() || null;

      const ok = await this.run(() => window.api.debt.addPayment({
        debtId: id,
        amount,
        payment_method: method,
        notes,
        type: realType,
        userId: App?.currentUser?.id || null,
      }), t('error_saving_payment', 'فشل تسجيل الدفعة'));
      if (ok === FAILED) return;

      Modal.close();
      Toast.success(t('payment_saved_success', 'تم تسجيل الدفعة بنجاح'));
      await this.refreshAll();
    }, btn);
  },

  // ─── Add manual debt ────────────────────────────────────────────────────────
  async showAddDebt(preselectedId = null, forcedType = null) {
    const type = forcedType || this.currentTab;
    const isCust = type === 'customer';

    const people = await this.run(
      () => (isCust ? window.api.pos.getCustomers({}) : window.api.debt.getSuppliers({})),
      t('error', 'فشل تحميل القائمة')
    );
    if (people === FAILED) return;

    const options = (people || []).map((p) => {
      const id = Number(p.id);
      const label = isCust
        ? `${p.full_name || ''}${p.phone ? ' (' + p.phone + ')' : ''}`
        : (p.company_name || '');
      return `<option value="${id}" ${Number(preselectedId) === id ? 'selected' : ''}>${this.esc(label)}</option>`;
    }).join('');

    const modalTitle = isCust
      ? t('add_customer_debt', 'إضافة دين زبون')
      : t('add_supplier_debt', 'إضافة دين مورد');
    const selectPlaceholder = isCust
      ? t('select_customer', 'اختر الزبون...')
      : t('select_supplier', 'اختر المورد...');

    Modal.open(modalTitle, `
      <div class="form-group">
        <label>${isCust ? t('customer', 'الزبون') : t('supplier', 'المورد')} *</label>
        <select class="form-control" id="manDebtPerson">
          <option value="">${selectPlaceholder}</option>
          ${options}
        </select>
      </div>
      <div class="form-group">
        <label>${t('amount', 'المبلغ')} *</label>
        <input type="number" class="form-control" id="manDebtAmt" min="0.01" step="0.01" placeholder="0.00">
      </div>
      <div class="form-group">
        <label>${t('due_date', 'تاريخ الاستحقاق')}</label>
        <input type="date" class="form-control" id="manDebtDue" min="${this.todayStr()}">
      </div>
      <div class="form-group">
        <label>${t('notes', 'ملاحظات')}</label>
        <textarea class="form-control" id="manDebtNotes" rows="2" placeholder="${t('debt_reason', 'سبب الدين...')}"></textarea>
      </div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
       <button class="btn btn-primary" id="saveManualBtn" onclick="DebtsModule.saveManualDebt('${type}')">
         ${Utils.icon('save', 15)} ${t('save', 'حفظ')}
       </button>`
    );
  },

  async saveManualDebt(type) {
    const btn = document.getElementById('saveManualBtn');
    await this.guard(`manual:${type}`, async () => {
      const personId = document.getElementById('manDebtPerson')?.value;
      const raw = parseFloat(document.getElementById('manDebtAmt')?.value);
      const due_date = document.getElementById('manDebtDue')?.value || null;
      const notes = document.getElementById('manDebtNotes')?.value.trim() || null;

      if (!personId) return Toast.error(type === 'customer' ? t('select_customer', 'يرجى اختيار الزبون') : t('select_supplier', 'يرجى اختيار المورد'));
      if (!(raw > 0)) return Toast.error(t('invalid_amount', 'المبلغ يجب أن يكون أكبر من صفر'));

      const ok = await this.run(() => window.api.debt.addManualDebt({
        type,
        customer_id: type === 'customer' ? Number(personId) : undefined,
        supplier_id: type === 'supplier' ? Number(personId) : undefined,
        amount: this.round2(raw),
        due_date,
        notes,
      }), t('error', 'فشل إضافة الدين'));
      if (ok === FAILED) return;

      Modal.close();
      Toast.success(t('debt_added_success', 'تم إضافة الدين بنجاح'));
      await this.refreshAll();
    }, btn);
  },

  // ─── Edit ───────────────────────────────────────────────────────────────────
  async editDebt(debtId, type) {
    const id = Number(debtId);
    const d = await this.run(() => this.fetchDebt(id, type), t('error_loading_debt', 'فشل تحميل الدين'));
    if (d === FAILED) return;
    if (!d) return Toast.error(t('record_not_found', 'السجل غير موجود'));

    const paid = this.round2(d.paid_amount);
    Modal.open(t('edit_debt_title', 'تعديل سجل الدين'), `
      <div class="form-group">
        <label>${t('original_amount', 'المبلغ الأصلي')} *</label>
        <input type="number" class="form-control" id="editDebtAmt" value="${Number(d.amount)}" min="${paid}" step="0.01">
      </div>
      <div class="form-group">
        <label>${t('due_date', 'تاريخ الاستحقاق')}</label>
        <input type="date" class="form-control" id="editDebtDue" value="${this.esc(String(d.due_date || '').slice(0, 10))}">
      </div>
      <div class="form-group">
        <label>${t('notes', 'ملاحظات')}</label>
        <textarea class="form-control" id="editDebtNotes" rows="2">${this.esc(d.notes || '')}</textarea>
      </div>
      <div style="background:rgba(234,179,8,0.1);border:1px solid rgba(234,179,8,0.3);padding:8px 12px;border-radius:6px;font-size:0.82rem;color:var(--text-muted)">
        ${t('cannot_be_less_than_paid', 'تنبيه: لا يمكن أن يكون المبلغ أقل من المدفوع')} (${this.money(paid)}). ${t('auto_recalculate_remaining', 'سيُعاد احتساب المتبقي تلقائياً')}.
      </div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
       <button class="btn btn-primary" id="saveEditBtn" onclick="DebtsModule.saveEditDebt(${id},'${d._type || type}')">
         ${Utils.icon('save', 15)} ${t('save_edit', 'حفظ التعديل')}
       </button>`
    );
  },

  async saveEditDebt(debtId, type) {
    const id = Number(debtId);
    const btn = document.getElementById('saveEditBtn');
    await this.guard(`edit:${type}:${id}`, async () => {
      const raw = parseFloat(document.getElementById('editDebtAmt')?.value);
      const due_date = document.getElementById('editDebtDue')?.value || null;
      const notes = document.getElementById('editDebtNotes')?.value.trim() || null;

      if (!(raw > 0)) return Toast.error(t('invalid_amount', 'المبلغ يجب أن يكون أكبر من صفر'));

      const ok = await this.run(() => window.api.debt.updateDebt({
        id,
        type,
        amount: this.round2(raw),
        due_date,
        notes,
      }), t('error', 'فشل تعديل الدين'));
      if (ok === FAILED) return;

      Modal.close();
      Toast.success(t('debt_updated_success', 'تم تعديل سجل الدين'));
      await this.refreshAll();
    }, btn);
  },

  // ─── Print receipt ──────────────────────────────────────────────────────────
  async printReceipt(debtId, type) {
    let d = this.getDebt(debtId, type);
    if (!d) {
      d = await this.run(() => this.fetchDebt(debtId, type), t('error_loading_debt', 'فشل تحميل الدين'));
      if (d === FAILED) return;
    }
    if (!d) return Toast.error(t('record_not_found', 'السجل غير موجود'));

    const shopName = this.esc(App?.settings?.shop_name || t('default_shop_name', 'محل الصيانة'));
    const shopPhone = this.esc(App?.settings?.shop_phone || '');
    const shopAddress = this.esc(App?.settings?.shop_address || '');
    const cur = this.esc(Utils.curSymbol());

    const personLabel = type === 'customer' ? t('customer', 'الزبون') : t('supplier', 'المورد');
    const personName = this.esc(this.personName(d, type));
    const personPhone = this.esc(this.personPhone(d, type) || '—');
    const invoice = this.esc(d.invoice_number || '');
    const notes = this.esc(I18n.trData(d.notes) || '');
    const debtType = type === 'customer' ? t('receipt_customer_debt', 'وصل دين زبون') : t('receipt_supplier_debt', 'وصل دين مورد');
    const statusLabel = d.status === 'paid' ? t('fully_paid', 'مسدّد بالكامل') : d.status === 'partial' ? t('partially_paid', 'مدفوع جزئياً') : t('unpaid', 'غير مدفوع');
    const remaining = this.remainingOf(d);
    const dueText = d.due_date ? this.esc(Utils.date(d.due_date)) : t('not_specified', 'غير محدد');
    const createdText = this.esc(Utils.datetime(d.created_at || new Date()));

    const paperSize = App?.settings?.receipt_paper_size || '80mm';
    let pageCss = '@page { margin: 3mm; size: 80mm auto; } body { max-width: 74mm; font-size: 11.5px; }';
    if (paperSize === '58mm') {
      pageCss = '@page { margin: 2mm; size: 58mm auto; } body { max-width: 52mm; font-size: 9.5px; } .amount-box .amount { font-size: 20px !important; }';
    } else if (paperSize === 'A5') {
      pageCss = '@page { margin: 8mm; size: A5 portrait; } body { max-width: 132mm; font-size: 13px; }';
    } else if (paperSize === 'A4') {
      pageCss = '@page { margin: 12mm; size: A4 portrait; } body { max-width: 180mm; font-size: 14px; }';
    }

    const html = `<!DOCTYPE html>
<html dir="${I18n.dir()}" lang="${I18n.getLang()}">
<head>
  <meta charset="utf-8">
  <title>${t('debt_receipt', 'وصل دين')} #${Number(d.id)}</title>
  <style>
    ${pageCss}
    * { box-sizing: border-box; }
    body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: ${I18n.dir()}; text-align: ${I18n.start()};
           margin: 0 auto; padding: 12px; color: #111; background: #fff; }
    .header { text-align: center; border-bottom: 2px dashed #666; padding-bottom: 12px; margin-bottom: 14px; }
    .header h1 { font-size: 20px; margin: 0 0 4px; }
    .header p { margin: 2px 0; color: #555; font-size: 12px; }
    .badge { display:inline-block; padding:2px 10px; border-radius:12px; font-size:11px; font-weight:700; background:#dbeafe; color:#1d4ed8; }
    .section { background:#f9f9f9; border-radius:6px; padding:12px; margin-bottom:12px; }
    .section h3 { margin:0 0 8px; font-size:13px; color:#555; border-bottom:1px solid #ddd; padding-bottom:4px; }
    .row { display:flex; justify-content:space-between; padding:4px 0; border-bottom:1px dotted #eee; }
    .row:last-child { border:none; }
    .label { color:#666; }
    .value { font-weight:600; }
    .amount-box { text-align:center; border:2px solid #333; border-radius:8px; padding:12px; margin:12px 0; }
    .amount-box .title { font-size:12px; color:#555; margin-bottom:4px; }
    .amount-box .amount { font-size:26px; font-weight:800; color:#dc2626; }
    .paid-amount { font-size:14px; color:#16a34a; font-weight:700; margin-top:4px; }
    .footer { text-align:center; margin-top:16px; border-top:2px dashed #999; padding-top:10px; font-size:11px; color:#777; }
    .signature { display:flex; justify-content:space-between; margin-top:24px; }
    .signature div { text-align:center; width:40%; border-top:1px solid #999; padding-top:4px; font-size:11px; color:#555; }
  </style>
</head>
<body>
  <div class="header">
    <h1>${shopName}</h1>
    ${shopAddress ? `<p>${shopAddress}</p>` : ''}
    ${shopPhone ? `<p>${t('phone', 'الهاتف')}: ${shopPhone}</p>` : ''}
    <p style="margin-top:6px"><span class="badge">${this.esc(debtType)}</span></p>
    <p style="font-size:12px;color:#888;margin-top:4px">
      ${t('record_number', 'رقم السجل')}: <strong>#${Number(d.id)}</strong> &nbsp;|&nbsp;
      ${t('date', 'التاريخ')}: <strong>${createdText}</strong>
    </p>
  </div>

  <div class="section">
    <h3>${t('person_data', 'بيانات')} ${personLabel}</h3>
    <div class="row"><span class="label">${t('name', 'الاسم')}</span><span class="value">${personName}</span></div>
    <div class="row"><span class="label">${t('phone', 'الهاتف')}</span><span class="value">${personPhone}</span></div>
    ${invoice ? `<div class="row"><span class="label">${t('invoice_number', 'رقم الفاتورة')}</span><span class="value">${invoice}</span></div>` : ''}
  </div>

  <div class="amount-box">
    <div class="title">${t('original_debt_amount', 'المبلغ الأصلي للدين')}</div>
    <div class="amount">${this.round2(d.amount).toFixed(2)} ${cur}</div>
    ${Number(d.paid_amount) > 0 ? `<div class="paid-amount">${t('amount_settled', 'تم تسديد')}: ${this.round2(d.paid_amount).toFixed(2)} ${cur}</div>` : ''}
  </div>

  <div class="section">
    <div class="row"><span class="label">${t('original_amount', 'المبلغ الأصلي')}</span><span class="value">${this.money(d.amount)}</span></div>
    <div class="row"><span class="label">${t('paid_amount', 'تم تسديده')}</span><span class="value" style="color:#16a34a">${this.money(d.paid_amount)}</span></div>
    <div class="row" style="font-size:15px;font-weight:800">
      <span class="label">${t('remaining_amount', 'المتبقي')}</span>
      <span class="value" style="color:#dc2626">${this.money(remaining)}</span>
    </div>
    <div class="row"><span class="label">${t('due_date', 'تاريخ الاستحقاق')}</span><span class="value">${dueText}</span></div>
    <div class="row"><span class="label">${t('status', 'الحالة')}</span><span class="value">${this.esc(statusLabel)}</span></div>
    ${notes ? `<div class="row"><span class="label">${t('notes', 'ملاحظات')}</span><span class="value">${notes}</span></div>` : ''}
  </div>

  <div class="signature">
    <div>${t('shop_signature', 'توقيع المحل')}</div>
    <div>${t('signature', 'توقيع')} ${personLabel}</div>
  </div>

  <div class="footer">
    ${t('receipt_footer_note', 'هذا الوصل دليل على الدين المسجل في نظام')} ${shopName}<br>
    ${t('print_date', 'تاريخ الطباعة')}: ${this.esc(new Date().toLocaleString())}
  </div>
</body>
</html>`;

    if (typeof Utils !== 'undefined' && Utils.printHTML) {
      Utils.printHTML(html);
      return;
    }

    const win = window.open('', '_blank');
    if (!win) {
      return Toast.error(t('print_popup_blocked', 'تعذّر فتح نافذة الطباعة. تحقق من إعدادات النوافذ المنبثقة.'));
    }
    win.document.write(html.replace('<body>', '<body onload="window.print()">'));
    win.document.close();
  },

  // ─── Reminders (SMS / WhatsApp) ─────────────────────────────────────────────
  async openDebtReminderModal(debtId) {
    let d = this.getDebt(debtId, 'customer');
    if (!d) {
      d = await this.run(() => this.fetchDebt(debtId, 'customer'), t('error_loading_debt', 'فشل تحميل الدين'));
      if (d === FAILED) return;
    }
    if (!d) return Toast.error(t('record_not_found', 'سجل الدين غير موجود'));

    const customerName = d.customer_name || t('dear_customer', 'عميلنا المحترم');
    const phone = d.customer_phone || '';
    const shopName = App?.settings?.shop_name || t('our_shop', 'محلنا');
    const remaining = this.money(this.remainingOf(d));

    // Reminder text comes from the central customer-message translations, in the customer's chosen language
    const customerLang = await CustomerMsg.customerLang(d.customer_id);
    const msgLang = customerLang || CustomerMsg.defaultLang();
    this._reminder = { name: d.customer_name || '', remaining: this.remainingOf(d) };
    const defaultMsg = CustomerMsg.debtText(msgLang, this._reminder);

    const provider = App?.settings?.sms_provider || 'phone_link';
    const providerLabels = {
      android_gateway: t('sms_provider_android', 'بوابة أندرويد (مجاني)'),
      twilio: t('sms_provider_twilio', 'خدمة Twilio'),
      mock: t('sms_provider_mock', 'تجريبي'),
    };
    const providerLabel = providerLabels[provider]
      || t('sms_provider_phone_link', 'ربط الهاتف ويندوز (مجاني)');

    Modal.open(`${Utils.icon('phone', 16)} ${t('send_debt_reminder_title', 'إرسال تذكير بالدين للزبون')}`, `
      <div class="form-group">
        <label>${t('customer', 'الزبون')}</label>
        <input class="form-control" value="${this.esc(customerName)}" disabled>
      </div>
      <div class="form-group">
        <label>${t('phone', 'رقم الهاتف')} *</label>
        <input class="form-control" id="debtReminderPhone" value="${this.esc(phone)}" placeholder="${t('phone_placeholder', 'أدخل رقم الهاتف...')}">
      </div>
      <div class="form-group">
        <label>${t('remaining_amount', 'المبلغ المتبقي')}</label>
        <input class="form-control" style="font-weight:700;color:var(--danger)" value="${remaining}" disabled>
      </div>
      ${CustomerMsg.pickerHtml('debtReminderLang', msgLang, customerLang, 'DebtsModule.refreshReminderText()')}
      <div class="form-group">
        <label>${t('reminder_message_text', 'نص رسالة التذكير')}</label>
        <textarea class="form-control" id="debtReminderText" rows="4" dir="${CustomerMsg.dir(msgLang)}">${this.esc(defaultMsg)}</textarea>
      </div>
      <div style="background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;padding:10px 14px;margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <div style="font-size:0.83rem;color:var(--text-muted);display:flex;align-items:center;gap:6px">
          <span>${t('sms_method_selected', 'طريقة إرسال الرسائل')}:</span>
          <strong style="color:var(--primary);font-weight:700">${this.esc(providerLabel)}</strong>
        </div>
        <button type="button" class="btn btn-outline btn-sm" style="display:inline-flex;align-items:center;gap:6px;padding:4px 12px;font-size:0.78rem" onclick="DebtsModule.copyDebtReminderText()">
          ${Utils.icon('clipboard', 14)} <span>${t('copy_reminder_text', 'نسخ النص ورقم الهاتف')}</span>
        </button>
      </div>`,
      `<div style="display:flex;justify-content:space-between;align-items:center;width:100%;gap:10px;flex-wrap:wrap">
        <button class="btn btn-secondary" onclick="Modal.close()">${t('cancel', 'إلغاء')}</button>
        <div style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap">
          <button class="btn btn-success" id="reminderWaBtn" onclick="DebtsModule.sendDebtReminderWhatsApp()" style="display:inline-flex;align-items:center;justify-content:center;gap:6px">
            ${Utils.icon('messageCircle', 15)} <span>${t('send_via_whatsapp', 'إرسال عبر واتساب')}</span>
          </button>
          <button class="btn btn-outline" onclick="DebtsModule.openDebtReminderWhatsAppDirect()" title="${t('open_whatsapp_direct', 'فتح محادثة واتساب فوراً')}" style="display:inline-flex;align-items:center;justify-content:center;gap:6px">
            <span>${t('open_in_whatsapp', 'فتح في تطبيق واتساب')}</span>
          </button>
          <button class="btn btn-primary" id="reminderSmsBtn" onclick="DebtsModule.sendDebtReminderSMS()" style="display:inline-flex;align-items:center;justify-content:center;gap:6px">
            ${Utils.icon('phone', 15)} <span>${t('send_free_sms', 'إرسال رسالة نصية (SMS)')}</span>
          </button>
        </div>
      </div>`,
      'modal-lg'
    );
  },

  refreshReminderText() {
    if (!this._reminder) return;
    const lang = CustomerMsg.picked('debtReminderLang');
    CustomerMsg.fill('debtReminderText', CustomerMsg.debtText(lang, this._reminder), lang);
  },

  // Reads and validates the reminder form. Returns null (with a toast) if invalid.
  readReminderForm() {
    const phone = document.getElementById('debtReminderPhone')?.value.trim() || '';
    const message = document.getElementById('debtReminderText')?.value.trim() || '';
    if (!phone) { Toast.error(t('enter_phone_required', 'يرجى إدخال رقم الهاتف')); return null; }
    if (!message) { Toast.error(t('enter_message_required', 'يرجى كتابة نص الرسالة')); return null; }
    return { phone, message };
  },

  copyDebtReminderText() {
    const phone = document.getElementById('debtReminderPhone')?.value.trim() || '';
    const text = document.getElementById('debtReminderText')?.value.trim() || '';
    if (!text) return Toast.info(t('no_text_to_copy', 'لا يوجد نص للنسخ'));
    const full = `${t('phone', 'الهاتف')}: ${phone}\n\n${text}`;
    if (!navigator.clipboard || !navigator.clipboard.writeText) {
      return Toast.info(t('clipboard_not_available', 'الحافظة غير مدعومة في هذه البيئة'));
    }
    navigator.clipboard.writeText(full)
      .then(() => Toast.success(t('reminder_copied_success', 'تم نسخ الرسالة ورقم الهاتف للحافظة')))
      .catch(() => Toast.info(t('reminder_copy_failed', 'تعذّر النسخ تلقائياً')));
  },

  async sendDebtReminderSMS() {
    const btn = document.getElementById('reminderSmsBtn');
    await this.guard('sms', async () => {
      const form = this.readReminderForm();
      if (!form) return;

      const res = await this.run(() => window.api.sms.send(form), t('sms_send_failed', 'فشل إرسال SMS'));
      if (res === FAILED) return;

      Modal.close();
      Toast.success(res?.message || t('sms_sent_success', 'تم إرسال تذكير الـ SMS بنجاح'));
    }, btn);
  },

  openWhatsAppLink(phone, message) {
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
    if (window.api?.system?.openExternal) window.api.system.openExternal(url);
    else window.open(url, '_blank');
  },

  openDebtReminderWhatsAppDirect() {
    const form = this.readReminderForm();
    if (!form) return;
    this.openWhatsAppLink(this.normalizePhone(form.phone), form.message);
    Modal.close();
    Toast.success(t('whatsapp_opened_direct', 'تم فتح محادثة WhatsApp للتذكير بالدين'));
  },

  async sendDebtReminderWhatsApp() {
    const btn = document.getElementById('reminderWaBtn');
    await this.guard('wa', async () => {
      const form = this.readReminderForm();
      if (!form) return;
      const phone = this.normalizePhone(form.phone);

      let ready = false;
      try {
        const status = await window.api.whatsapp.getStatus();
        ready = status?.status === 'ready';
      } catch (_) {
        ready = false;
      }

      if (!ready) {
        // Not connected to the background client: fall back to opening WhatsApp.
        this.openWhatsAppLink(phone, form.message);
        Modal.close();
        return Toast.info(t('whatsapp_offline_fallback', 'واتساب غير متصل في الخلفية، تم فتح المحادثة يدوياً'));
      }

      const res = await this.run(
        () => window.api.whatsapp.sendMessage({ phone, message: form.message }),
        t('whatsapp_send_error', 'خطأ في إرسال واتساب')
      );
      if (res === FAILED) return;

      Modal.close();
      Toast.success(t('whatsapp_sent_success', 'تم إرسال تذكير WhatsApp للزبون'));
    }, btn);
  },
};

window.DebtsModule = DebtsModule;