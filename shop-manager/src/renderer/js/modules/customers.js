// Customers Module
const cuEsc = (s) => Utils.escapeHtml(String(s ?? ''));

const CustomersModule = {
  customers: [],
  searchQuery: '',

  async render() {
    document.getElementById('pageContainer').innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-title"><div class="page-title-icon">${Utils.icon('users', 22)}</div><span>${t('customers_title')}</span></div>
          <div class="page-actions">
            <button class="btn btn-primary" onclick="CustomersModule.showAddCustomer()">+ ${t('add_customer')}</button>
          </div>
        </div>
        <div class="search-bar">
          <div class="search-input-wrap" style="flex:1">
            <span class="search-icon">${Utils.icon('search', 16)}</span>
            <input type="text" class="search-input" id="cuSearch" placeholder="${t('search')}..."
              value="${cuEsc(this.searchQuery)}" oninput="CustomersModule.onSearch(this.value)">
          </div>
          <button class="btn btn-secondary btn-sm" onclick="CustomersModule.load()">${Utils.icon('refresh', 14)}</button>
        </div>
        <div class="table-wrapper" id="customersTable"><div class="empty-state"><div class="loading-spinner"></div></div></div>
      </div>`;
    await this.load();
  },

  onSearch: Utils.debounce(function (q) {
    CustomersModule.searchQuery = String(q || '').trim().toLowerCase();
    CustomersModule.renderTable();
  }, 250),

  async load() {
    try {
      this.customers = (await window.api.pos.getCustomers({})) || [];
      this.renderTable();
    } catch (e) {
      Toast.error(tf('cust_could_not_load_customers', (e.message || '')));
    }
  },

  renderTable() {
    const el = document.getElementById('customersTable');
    if (!el) return;

    const q = this.searchQuery;
    const list = q
      ? this.customers.filter(c =>
        String(c.full_name || '').toLowerCase().includes(q) ||
        String(c.phone || '').toLowerCase().includes(q))
      : this.customers;

    if (!list.length) {
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">${Utils.icon('users', 40, 1.5)}</div><div class="empty-title">${t('noData')}</div></div>`;
      return;
    }

    el.innerHTML = `
      <table class="data-table">
        <thead><tr>
          <th>${t('customer_name')}</th>
          <th>${t('phone')}</th>
          <th>${t('email')}</th>
          <th>${t('address')}</th>
          <th>${t('current_debt', 'الدين الحالي')}</th>
          <th>${t('actions')}</th>
        </tr></thead>
        <tbody>
          ${list.map(c => {
      const id = Number(c.id);
      const debt = Number(c.total_debt) || 0;
      return `
            <tr>
              <td><strong>${cuEsc(c.full_name)}</strong></td>
              <td>${cuEsc(c.phone || '—')}</td>
              <td style="color:var(--text-muted)">${cuEsc(c.email || '—')}</td>
              <td style="color:var(--text-muted)">${cuEsc(c.address || '—')}</td>
              <td style="font-weight:700;color:${debt > 0 ? 'var(--danger)' : 'var(--text-muted)'}">${debt > 0 ? Utils.currency(debt) : '—'}</td>
              <td>
                <div style="display:flex;gap:6px;flex-wrap:wrap">
                  <button class="btn btn-sm btn-primary" onclick="CustomersModule.viewProfile(${id})" title="${t('customer_profile', 'ملف الزبون الكامل')}">${Utils.icon('user', 14)}</button>
                  <button class="btn btn-sm btn-outline" onclick="CustomersModule.viewStatement(${id})" title="${t('statement', 'كشف حساب')}">${Utils.icon('clipboard', 14)}</button>
                  <button class="btn btn-sm btn-warning" onclick="CustomersModule.addDebtForCustomer(${id})" title="${ta('cust_add_a_debt_for_this_customer')}">${Utils.icon('card', 14)}</button>
                  <button class="btn btn-sm btn-secondary" onclick="CustomersModule.editCustomer(${id})" title="${t('edit')}">${Utils.icon('edit', 14)}</button>
                  <button class="btn btn-sm btn-danger" onclick="CustomersModule.deleteCustomer(${id})" title="${t('delete')}">${Utils.icon('delete', 14)}</button>
                </div>
              </td>
            </tr>`;
    }).join('')}
        </tbody>
      </table>`;
  },

  findCustomer(id) {
    return this.customers.find(c => Number(c.id) === Number(id));
  },

  async addDebtForCustomer(customerId) {
    // Navigate to debts page (customer tab) and open add-debt modal for this customer
    await App.navigate('debts');
    // Wait one tick for the page to render
    setTimeout(() => {
      if (window.DebtsModule) {
        DebtsModule.showTab('customer');
        DebtsModule.showAddDebt(customerId, 'customer');
      }
    }, 300);
  },

  showAddCustomer() { this.showForm(null); },

  editCustomer(id) {
    const c = this.findCustomer(id);
    if (!c) return Toast.error(t('cust_customer_not_found'));
    this.showForm(c);
  },

  showForm(c) {
    const p = c || {};
    Modal.open(
      c ? `${t('edit')} - ${cuEsc(c.full_name)}` : (t('add_customer') || 'إضافة زبون'),
      `
      <div class="form-row">
        <div class="form-group"><label>${t('customer_name')} *</label><input class="form-control" id="cName" value="${cuEsc(p.full_name || '')}"></div>
        <div class="form-group"><label>${t('phone')}</label><input class="form-control" id="cPhone" value="${cuEsc(p.phone || '')}"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>${t('email')}</label><input class="form-control" id="cEmail" value="${cuEsc(p.email || '')}"></div>
        <div class="form-group"><label>${t('debt_limit')}</label><input type="number" class="form-control" id="cDebtLimit" value="${Number(p.debt_limit) || 0}" min="0" step="0.01"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>${t('address')}</label><input class="form-control" id="cAddress" value="${cuEsc(p.address || '')}"></div>
        <div class="form-group">
          <label>${t('rpx_msg_language')}</label>
          <select class="form-control" id="cMsgLang">
            <option value="">${cuEsc(String(t('rpx_lang_default_opt')).replace('{v}', ({ ar: 'العربية', fr: 'Français', en: 'English' })[App.settings?.default_message_language || 'ar'] || 'العربية'))}</option>
            ${[['ar', 'العربية'], ['fr', 'Français'], ['en', 'English']].map(([v, l]) => `<option value="${v}" ${p.message_language === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-group"><label>${t('notes')}</label><textarea class="form-control" id="cNotes" rows="2">${cuEsc(p.notes || '')}</textarea></div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
       <button class="btn btn-primary" onclick="CustomersModule.save(${c ? Number(c.id) : 0})">${t('save')}</button>`
    );
  },

  readForm() {
    const val = (id) => document.getElementById(id)?.value.trim() || '';
    const limit = parseFloat(document.getElementById('cDebtLimit')?.value);
    return {
      full_name: val('cName'),
      phone: val('cPhone'),
      email: val('cEmail'),
      address: val('cAddress'),
      debt_limit: Number.isFinite(limit) ? limit : 0,
      notes: val('cNotes'),
      // '' = follow the default message language from Settings
      message_language: document.getElementById('cMsgLang')?.value || null
    };
  },

  async save(id) {
    const data = this.readForm();
    if (!data.full_name) return Toast.error(t('required'));
    if (data.email && !/^\S+@\S+\.\S+$/.test(data.email)) return Toast.error(t('cust_invalid_email_address'));
    if (data.debt_limit < 0) return Toast.error(t('cust_the_debt_limit_cannot_be_negative'));

    try {
      Loading.show();
      await window.api.pos.addCustomer(id ? { ...data, id: Number(id) } : data);
      CustomerMsg.invalidate();
      Loading.hide();
      Modal.close();
      Toast.success(t('customer_saved', 'تم حفظ الزبون'));
      await this.load();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('error'));
    }
  },

  deleteCustomer(id) {
    const c = this.findCustomer(id);
    const debt = Number(c?.total_debt) || 0;
    const msg = debt > 0
      ? `${tf('cust_this_customer_owes_delete_them_anyway', Utils.currency(debt))}`
      : t('confirmDelete');

    Modal.confirm(msg, async () => {
      try {
        Loading.show();
        // Relies on posController honouring _delete. If a dedicated deleteCustomer exists, use it instead.
        await window.api.pos.addCustomer({ id: Number(id), _delete: true });
        Loading.hide();
        Toast.success(t('cust_deleted'));
        await this.load();
      } catch (e) {
        Loading.hide();
        Toast.error(e.message || t('error'));
      }
    });
  },

  settled(res) {
    return res.status === 'fulfilled' ? res.value : null;
  },

  debtsTable(debts) {
    if (!debts || !debts.length) {
      return `<div style="color:var(--text-muted);text-align:center;padding:12px">${t('no_debts_recorded', 'لا توجد ديون مسجلة')}</div>`;
    }
    return `
      <table class="data-table" style="font-size:0.82rem">
        <thead><tr>
          <th>${t('date', 'التاريخ')}</th>
          <th>${t('amount', 'المبلغ')}</th>
          <th>${t('paid_amount', 'المدفوع')}</th>
          <th>${t('remaining_amount', 'المتبقي')}</th>
          <th>${t('status', 'الحالة')}</th>
          <th>${t('actions', 'الإجراءات')}</th>
        </tr></thead>
        <tbody>${debts.map(d => {
          const rem = Number(d.remaining_amount) || 0;
          return `
          <tr>
            <td>${Utils.date(d.created_at)}</td>
            <td>${Utils.currency(Number(d.amount) || 0)}</td>
            <td>${Utils.currency(Number(d.paid_amount) || 0)}</td>
            <td style="color:var(--danger);font-weight:700">${Utils.currency(rem)}</td>
            <td>${Utils.statusBadge(d.status)}</td>
            <td>
              <div style="display:flex;gap:4px">
                ${rem > 0 ? `<button class="btn btn-sm btn-success" onclick="Modal.close();DebtsModule.addPaymentModal(${d.id},'customer')" title="${t('pay_installment', 'تسديد دفعة')}">${Utils.icon('cash', 13)} ${t('pay_installment', 'تسديد دفعة')}</button>` : `<span style="color:var(--success);font-size:0.8rem">✓ ${t('status_paid', 'مسدد')}</span>`}
              </div>
            </td>
          </tr>`;
        }).join('')}
        </tbody>
      </table>`;
  },

  async viewProfile(customerId) {
    const id = Number(customerId);
    const c = this.findCustomer(id);

    try {
      Loading.show();
      const [repRes, debtRes, salesRes] = await Promise.allSettled([
        window.api.repair.getRepairs({ customer_id: id }),
        window.api.debt.getCustomerStatement({ customerId: id }),
        window.api.pos.getSales({ customer_id: id, limit: 50 })
      ]);
      Loading.hide();

      const repairs = this.settled(repRes) || [];
      const debtData = this.settled(debtRes) || {};
      const sales = this.settled(salesRes) || [];
      const debts = debtData.debts || [];
      const failed = [repRes, debtRes, salesRes].filter(r => r.status === 'rejected').length;
      if (failed) Toast.warning(`${tf('cust_section_s_of_the_profile_could', failed)}`);

      const totalSales = sales.reduce((s, x) => s + (Number(x.final_amount) || 0), 0);

      Modal.open(
        `${tf('cust_customer_profile', cuEsc(c?.full_name || ''))}`,
        `
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:16px">
          <div class="card" style="padding:14px;text-align:center">
            <div style="margin-bottom:6px;color:var(--primary)">${Utils.icon('user', 28, 1.5)}</div>
            <div style="font-weight:700;font-size:0.95rem">${cuEsc(c?.full_name || '—')}</div>
            <div style="color:var(--text-muted);font-size:0.8rem">${cuEsc(c?.phone || '—')}</div>
            ${c?.address ? `<div style="color:var(--text-muted);font-size:0.72rem;margin-top:2px">${cuEsc(c.address)}</div>` : ''}
          </div>
          <div class="card" style="padding:14px;text-align:center">
            <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:4px">${t('cust_total_purchases')}</div>
            <div style="font-size:1.35rem;font-weight:800;color:var(--success)">${Utils.currency(totalSales)}</div>
            <div style="font-size:0.75rem;color:var(--text-muted)">${tf('cust_invoice_s', sales.length)}</div>
          </div>
          <div class="card" style="padding:14px;text-align:center">
            <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:4px">${t('cust_repairs')}</div>
            <div style="font-size:1.35rem;font-weight:800;color:var(--primary)">${repairs.length}</div>
            <div style="font-size:0.75rem;color:var(--text-muted)">${t('cust_repair_s')}</div>
          </div>
          <div class="card" style="padding:14px;text-align:center">
            <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:4px">${t('cust_remaining_debt')}</div>
            <div style="font-size:1.35rem;font-weight:800;color:var(--danger)">${Utils.currency(Number(debtData.totalRemaining) || 0)}</div>
            <div style="font-size:0.75rem;color:var(--text-muted)">${tf('cust_of', Utils.currency(Number(debtData.totalDebt) || 0))}</div>
          </div>
        </div>

        <div class="card" style="padding:12px;margin-bottom:14px">
          <div class="card-title" style="margin-bottom:10px">${tf('cust_repair_history', repairs.length)}</div>
          ${repairs.length ? `
          <table class="data-table" style="font-size:0.82rem">
            <thead><tr><th>${t('th_ticket_number')}</th><th>${t('th_device')}</th><th>${t('status')}</th><th>${t('th_cost')}</th><th>${t('date')}</th></tr></thead>
            <tbody>${repairs.map(r => `
              <tr>
                <td><code style="font-size:0.75rem">${cuEsc(r.ticket_number)}</code></td>
                <td>${cuEsc(r.device_type)} ${cuEsc(r.device_brand || '')} ${cuEsc(r.device_model || '')}</td>
                <td>${Utils.statusBadge(r.status)}</td>
                <td style="font-weight:700;color:var(--primary)">${Number(r.total_cost) > 0 ? Utils.currency(r.total_cost) : '—'}</td>
                <td style="color:var(--text-muted);font-size:0.78rem">${Utils.date(r.received_at)}</td>
              </tr>`).join('')}
            </tbody>
          </table>` : `<div style="color:var(--text-muted);text-align:center;padding:12px">${t('cust_no_repairs_recorded_for_this_customer')}</div>`}
        </div>

        <div class="card" style="padding:12px;margin-bottom:14px">
          <div class="card-title" style="margin-bottom:10px">${tf('cust_purchase_history', sales.length)}</div>
          ${sales.length ? `
          <table class="data-table" style="font-size:0.82rem">
            <thead><tr><th>${t('th_invoice_number')}</th><th>${t('th_amount')}</th><th>${t('th_paid')}</th><th>${t('th_payment_method')}</th><th>${t('status')}</th><th>${t('date')}</th></tr></thead>
            <tbody>${sales.map(s => `
              <tr>
                <td><code style="font-size:0.75rem">${cuEsc(s.invoice_number)}</code></td>
                <td style="font-weight:700;color:var(--success)">${Utils.currency(Number(s.final_amount) || 0)}</td>
                <td>${Utils.currency(Number(s.paid_amount) || 0)}</td>
                <td>${Utils.statusBadge(s.payment_method)}</td>
                <td>${Utils.statusBadge(s.payment_status)}</td>
                <td style="color:var(--text-muted);font-size:0.78rem">${Utils.date(s.created_at)}</td>
              </tr>`).join('')}
            </tbody>
          </table>` : `<div style="color:var(--text-muted);text-align:center;padding:12px">${t('cust_no_purchases_recorded_for_this_customer')}</div>`}
        </div>

        <div class="card" style="padding:12px">
          <div class="card-title" style="margin-bottom:10px">${t('debts_title')}</div>
          ${this.debtsTable(debts)}
        </div>`,
        `<button class="btn btn-secondary" onclick="Modal.close()">${t('close')}</button>
         <button class="btn btn-primary" onclick="Modal.close();CustomersModule.editCustomer(${id})">${Utils.icon('edit', 14)} ${t('cust_edit_details')}</button>`,
        'modal-lg'
      );
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('cust_could_not_load_the_customer_profile'));
    }
  },

  async viewStatement(customerId) {
    const id = Number(customerId);
    const c = this.findCustomer(id);
    try {
      Loading.show();
      const data = (await window.api.debt.getCustomerStatement({ customerId: id })) || {};
      Loading.hide();

      Modal.open(`${tf('cust_account_statement', cuEsc(c?.full_name || ''))}`, `
        <div style="margin-bottom:12px;display:flex;gap:16px">
          <div class="card" style="flex:1;padding:12px;text-align:center">
            <div style="color:var(--text-muted);font-size:0.8rem">${t('total_debts')}</div>
            <div style="font-size:1.4rem;font-weight:800;color:var(--danger)">${Utils.currency(Number(data.totalDebt) || 0)}</div>
          </div>
          <div class="card" style="flex:1;padding:12px;text-align:center">
            <div style="color:var(--text-muted);font-size:0.8rem">${t('th_paid')}</div>
            <div style="font-size:1.4rem;font-weight:800;color:var(--success)">${Utils.currency(Number(data.totalPaid) || 0)}</div>
          </div>
          <div class="card" style="flex:1;padding:12px;text-align:center">
            <div style="color:var(--text-muted);font-size:0.8rem">${t('th_remaining')}</div>
            <div style="font-size:1.4rem;font-weight:800;color:var(--warning)">${Utils.currency(Number(data.totalRemaining) || 0)}</div>
          </div>
        </div>
        ${data.debts && data.debts.length ? this.debtsTable(data.debts) : `
        <div class="empty-state" style="padding:24px">
          <div class="empty-icon">${Utils.icon('check', 40, 1.5)}</div>
          <div class="empty-title">${t('cust_no_debts_recorded_for_this_customer')}</div>
        </div>`}`,
        `<button class="btn btn-secondary" onclick="Modal.close()">${t('close')}</button>`,
        'modal-lg'
      );
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('cust_could_not_load_the_account_statement'));
    }
  }
};