// =============================================
// Suppliers Module — وحدة إدارة الموردين
// =============================================
const SuppliersModule = {
  suppliers: [],
  filteredSuppliers: [],
  searchQuery: '',

  showAddSupplier() { return this.showForm(null); },

  async render() {
    const container = document.getElementById('pageContainer');
    container.innerHTML = `
      <div class="page">
        <!-- Page Header -->
        <div class="page-header">
          <div class="page-title">
            <div class="page-title-icon">${Utils.icon('truck', 22)}</div>
            <div>
              <span style="font-weight:800;font-size:1.4rem">${t('suppliers_title') || 'إدارة الموردين'}</span>
              <p style="font-size:0.85rem;color:var(--text-secondary);margin:2px 0 0">${t('suppliers_subtitle', 'إدارة بيانات الموردين، ومتابعة فواتير الشراء والديون المستحقة')}</p>
            </div>
          </div>
          <div class="page-actions">
            <button class="btn btn-primary" onclick="SuppliersModule.showForm(null)">
              <span style="font-size:1.1rem">+</span> ${t('add_supplier') || 'إضافة مورد جديد'}
            </button>
          </div>
        </div>

        <!-- Stats Row -->
        <div class="stats-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:16px">
          <div class="stat-card" style="background:var(--bg-secondary);padding:14px;border-radius:10px;border-right:4px solid var(--primary);box-shadow:0 2px 4px rgba(0,0,0,0.05)">
            <div style="font-size:0.8rem;color:var(--text-secondary);font-weight:600">${t('stat_total_suppliers', 'إجمالي الموردين')}</div>
            <div id="statSuppliersCount" style="font-size:1.6rem;font-weight:800;color:var(--text-primary);margin-top:4px">0</div>
          </div>
          <div class="stat-card" style="background:var(--bg-secondary);padding:14px;border-radius:10px;border-right:4px solid #ef4444;box-shadow:0 2px 4px rgba(0,0,0,0.05)">
            <div style="font-size:0.8rem;color:var(--text-secondary);font-weight:600">${t('stat_supplier_debts', 'إجمالي الديون المستحقة للموردين')}</div>
            <div id="statTotalDebt" style="font-size:1.6rem;font-weight:800;color:#ef4444;margin-top:4px">0.00</div>
          </div>
          <div class="stat-card" style="background:var(--bg-secondary);padding:14px;border-radius:10px;border-right:4px solid #f59e0b;box-shadow:0 2px 4px rgba(0,0,0,0.05)">
            <div style="font-size:0.8rem;color:var(--text-secondary);font-weight:600">${t('stat_suppliers_with_debts', 'موردون عليهم مستحقات حالية')}</div>
            <div id="statWithDebtCount" style="font-size:1.6rem;font-weight:800;color:#f59e0b;margin-top:4px">0</div>
          </div>
        </div>

        <!-- Filter & Search Toolbar -->
        <div class="filter-bar" style="display:flex;gap:10px;margin-bottom:14px;align-items:center;flex-wrap:wrap">
          <div style="position:relative;flex:1;min-width:240px">
            <span style="position:absolute;right:12px;top:50%;transform:translateY(-50%);color:var(--text-muted)">${Utils.icon('search', 16)}</span>
            <input 
              type="text" 
              class="form-control" 
              id="supplierSearchInput" 
              placeholder="${ta('sup_search_by_company_contact_phone_or')}" 
              style="padding-right:34px"
              oninput="SuppliersModule.onSearch(this.value)"
            >
          </div>
          <button class="btn btn-secondary" onclick="SuppliersModule.load()" title="${ta('rp_refresh')}">${Utils.icon('refresh', 14)} ${t('refresh')}</button>
        </div>

        <!-- Table Container -->
        <div class="table-wrapper" id="suppliersTable">
          <div class="empty-state"><div class="loading-spinner"></div></div>
        </div>
      </div>
    `;

    await this.load();
  },

  async load() {
    try {
      Loading.show();
      const list = await window.api.debt.getSuppliers({});
      Loading.hide();

      this.suppliers = Array.isArray(list) ? list : [];
      this.updateStats();
      this.applyFilter();
    } catch (err) {
      Loading.hide();
      console.error('Suppliers load error:', err);
      Toast.error(t('sup_could_not_load_suppliers'));
    }
  },

  updateStats() {
    const cur = Utils.curSymbol();
    const totalCount = this.suppliers.length;
    let totalDebt = 0;
    let withDebtCount = 0;

    for (const s of this.suppliers) {
      const debt = parseFloat(s.total_debt) || 0;
      totalDebt += debt;
      if (debt > 0) withDebtCount++;
    }

    const cEl = document.getElementById('statSuppliersCount');
    const dEl = document.getElementById('statTotalDebt');
    const wEl = document.getElementById('statWithDebtCount');

    if (cEl) cEl.textContent = totalCount;
    if (dEl) dEl.textContent = `${totalDebt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;
    if (wEl) wEl.textContent = withDebtCount;
  },

  onSearch(val) {
    this.searchQuery = (val || '').toLowerCase().trim();
    this.applyFilter();
  },

  applyFilter() {
    if (!this.searchQuery) {
      this.filteredSuppliers = [...this.suppliers];
    } else {
      this.filteredSuppliers = this.suppliers.filter(s => {
        const cName = (s.company_name || '').toLowerCase();
        const contact = (s.contact_name || '').toLowerCase();
        const phone = (s.phone || '').toLowerCase();
        const email = (s.email || '').toLowerCase();
        const notes = (s.notes || '').toLowerCase();
        return cName.includes(this.searchQuery) ||
               contact.includes(this.searchQuery) ||
               phone.includes(this.searchQuery) ||
               email.includes(this.searchQuery) ||
               notes.includes(this.searchQuery);
      });
    }
    this.renderTable();
  },

  renderTable() {
    const el = document.getElementById('suppliersTable');
    if (!el) return;

    if (!this.filteredSuppliers.length) {
      el.innerHTML = `
        <div class="empty-state" style="padding:40px;text-align:center">
          <div class="empty-icon" style="margin-bottom:10px">${Utils.icon('truck', 44, 1.5)}</div>
          <div class="empty-title" style="font-weight:700;font-size:1.1rem;color:var(--text-secondary)">
            ${this.searchQuery ? t('sup_no_results_match_your_search') : t('sup_no_suppliers_yet')}
          </div>
          <p style="color:var(--text-muted);font-size:0.9rem;margin-top:4px">
            ${this.searchQuery ? t('sup_try_different_words') : t('sup_click_new_supplier_to_add_your')}
          </p>
        </div>
      `;
      return;
    }

    const cur = Utils.curSymbol();

    el.innerHTML = `
      <table class="data-table" style="width:100%;border-collapse:collapse">
        <thead>
          <tr style="background:var(--bg-secondary);border-bottom:2px solid var(--border)">
            <th style="padding:10px">#</th>
            <th style="padding:10px">${t('company_name') || 'اسم الشركة / المورد'}</th>
            <th style="padding:10px">${t('contact_name') || 'مسؤول الاتصال'}</th>
            <th style="padding:10px">${t('phone') || 'رقم الهاتف'}</th>
            <th style="padding:10px">${t('address') || 'العنوان'}</th>
            <th style="padding:10px">${t('debts_due', 'الديون المستحقة')}</th>
            <th style="padding:10px">${t('notes', 'ملاحظات')}</th>
            <th style="padding:10px;text-align:center">${t('actions') || 'الإجراءات'}</th>
          </tr>
        </thead>
        <tbody>
          ${this.filteredSuppliers.map((s, idx) => {
            const debt = parseFloat(s.total_debt) || 0;
            const hasDebt = debt > 0;
            return `
              <tr style="border-bottom:1px solid var(--border)">
                <td style="padding:10px;color:var(--text-muted);font-size:0.85rem">${idx + 1}</td>
                <td style="padding:10px">
                  <strong style="font-size:0.95rem;color:var(--text-primary)">${Utils.escapeHtml(s.company_name)}</strong>
                  ${s.email ? `<div style="font-size:0.75rem;color:var(--text-muted);display:flex;align-items:center;gap:4px">${Utils.icon('mail', 12)} ${Utils.escapeHtml(s.email)}</div>` : ''}
                </td>
                <td style="padding:10px;color:var(--text-secondary)">${Utils.escapeHtml(s.contact_name || '—')}</td>
                <td style="padding:10px">
                  ${s.phone ? `
                    <div style="display:flex;align-items:center;gap:6px">
                      <span style="font-weight:600;font-family:monospace">${Utils.escapeHtml(s.phone)}</span>
                      <a href="tel:${s.phone}" title="${ta('sup_call')}" style="text-decoration:none;display:inline-flex">${Utils.icon('phone', 14)}</a>
                    </div>
                  ` : '—'}
                </td>
                <td style="padding:10px;font-size:0.85rem;color:var(--text-secondary)">${Utils.escapeHtml(s.address || '—')}</td>
                <td style="padding:10px">
                  ${hasDebt ? `
                    <button class="badge" style="background:#fee2e2;color:#b91c1c;font-weight:800;font-size:0.9rem;border:none;cursor:pointer;display:inline-flex;align-items:center;gap:4px"
                      onclick="SuppliersModule.viewStatement(${s.id}, 'debts')" title="${ta('sup_view_this_suppliers_debts')}">
                      ${debt.toLocaleString(undefined, { minimumFractionDigits: 2 })} ${cur}
                      ${Utils.icon('eye', 12)}
                    </button>
                  ` : `
                    <span class="badge" style="background:#dcfce7;color:#15803d;font-size:0.8rem">${t('sup_no_debts_0_00')}</span>
                  `}
                </td>
                <td style="padding:10px;font-size:0.8rem;color:var(--text-muted);max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${Utils.escapeHtml(s.notes || '')}">
                  ${Utils.escapeHtml(s.notes || '—')}
                </td>
                <td style="padding:10px;text-align:center">
                  <div style="display:inline-flex;gap:6px">
                    <button class="btn btn-sm ${hasDebt ? 'btn-danger' : 'btn-outline'}" 
                      onclick="SuppliersModule.viewStatement(${s.id}, 'debts')" 
                      title="${ta('sup_view_the_suppliers_debts_and_payment')}"
                      style="display:inline-flex;align-items:center;gap:4px">
                      ${Utils.icon('card', 14)} <span>${t('sup_debt_details')}</span>
                    </button>
                    <button class="btn btn-sm btn-outline" onclick="SuppliersModule.viewStatement(${s.id}, 'products')" title="${ta('sup_statement_and_products')}">${Utils.icon('clipboard', 14)}</button>
                    <button class="btn btn-sm btn-secondary" onclick="SuppliersModule.showForm(${s.id})" title="${ta('edit')}">${Utils.icon('edit', 14)}</button>
                    <button class="btn btn-sm btn-danger" onclick="SuppliersModule.deleteSupplier(${s.id}, '${Utils.escapeHtml(s.company_name)}')" title="${ta('delete')}">${Utils.icon('delete', 14)}</button>
                  </div>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    `;
  },

  // ─── Add / Edit Modal ──────────────────────────────────────────────────────
  showForm(supplierId = null) {
    const s = supplierId ? this.suppliers.find(x => x.id === supplierId) : null;
    const isEdit = !!s;
    const cur = Utils.curSymbol();

    Modal.open(isEdit ? `${tf('sup_edit_supplier', s.company_name)}` : (t('add_supplier') || 'إضافة مورد جديد'), `
      <div style="display:flex;flex-direction:column;gap:12px">
        <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div class="form-group" style="margin:0">
            <label style="font-weight:700;font-size:0.85rem">${t('company_name') || 'اسم الشركة / المورد'} *</label>
            <input class="form-control" id="sCompany" value="${s ? Utils.escapeHtml(s.company_name || '') : ''}" placeholder="${ta('sup_supplier_or_company_name')}" required>
          </div>
          <div class="form-group" style="margin:0">
            <label style="font-weight:700;font-size:0.85rem">${t('contact_name') || 'اسم مسؤول الاتصال'}</label>
            <input class="form-control" id="sContact" value="${s ? Utils.escapeHtml(s.contact_name || '') : ''}" placeholder="${ta('sup_contact_person')}">
          </div>
        </div>

        <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div class="form-group" style="margin:0">
            <label style="font-weight:700;font-size:0.85rem">${t('phone') || 'رقم الهاتف'}</label>
            <input class="form-control" id="sPhone" value="${s ? Utils.escapeHtml(s.phone || '') : ''}" placeholder="05xxxxxxxx">
          </div>
          <div class="form-group" style="margin:0">
            <label style="font-weight:700;font-size:0.85rem">${t('email') || 'البريد الإلكتروني'}</label>
            <input type="email" class="form-control" id="sEmail" value="${s ? Utils.escapeHtml(s.email || '') : ''}" placeholder="supplier@example.com">
          </div>
        </div>

        <div class="form-group" style="margin:0">
          <label style="font-weight:700;font-size:0.85rem">${t('address') || 'العنوان / المدينة'}</label>
          <input class="form-control" id="sAddress" value="${s ? Utils.escapeHtml(s.address || '') : ''}" placeholder="${ta('sup_address_or_city')}">
        </div>

        ${!isEdit ? `
          <!-- Initial Debt Option for New Supplier -->
          <div style="background:var(--bg-secondary);padding:12px;border-radius:8px;border-right:3px solid #f59e0b">
            <div style="font-weight:700;font-size:0.85rem;color:#d97706;margin-bottom:8px">${t('sup_existing_opening_debt_optional')}</div>
            <div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
              <div class="form-group" style="margin:0">
                <label style="font-size:0.8rem">${tf('sup_amount_owed_to_the_supplier', cur)}</label>
                <input type="number" class="form-control" id="sInitDebt" min="0" step="0.01" placeholder="0.00">
              </div>
              <div class="form-group" style="margin:0">
                <label style="font-size:0.8rem">${t('th_due_date')}</label>
                <input type="date" class="form-control" id="sDueDate">
              </div>
            </div>
          </div>
        ` : ''}

        <div class="form-group" style="margin:0">
          <label style="font-weight:700;font-size:0.85rem">${t('notes') || 'ملاحظات'}</label>
          <textarea class="form-control" id="sNotes" rows="2" placeholder="${ta('sup_any_extra_details_about_products_or')}">${s ? Utils.escapeHtml(s.notes || '') : ''}</textarea>
        </div>
      </div>
    `, `
      <button class="btn btn-secondary" onclick="Modal.close()">${t('cancel') || 'إلغاء'}</button>
      <button class="btn btn-primary" onclick="SuppliersModule.save(${isEdit ? s.id : 'null'})">${t('save') || 'حفظ'}</button>
    `, 'modal-md');
  },

  async save(supplierId = null) {
    const companyInput = document.getElementById('sCompany');
    const companyName = companyInput ? companyInput.value.trim() : '';

    if (!companyName) {
      if (companyInput) companyInput.focus();
      return Toast.error(t('sup_enter_the_supplier_or_company_name'));
    }

    const data = {
      id: supplierId || undefined,
      company_name: companyName,
      contact_name: (document.getElementById('sContact')?.value || '').trim(),
      phone:        (document.getElementById('sPhone')?.value || '').trim(),
      email:        (document.getElementById('sEmail')?.value || '').trim(),
      address:      (document.getElementById('sAddress')?.value || '').trim(),
      notes:        (document.getElementById('sNotes')?.value || '').trim(),
      initial_debt: parseFloat(document.getElementById('sInitDebt')?.value) || 0,
      due_date:     document.getElementById('sDueDate')?.value || null
    };

    try {
      Loading.show();
      const res = supplierId && window.api.debt.updateSupplier
        ? await window.api.debt.updateSupplier(data)
        : await window.api.debt.addSupplier(data);
      Loading.hide();

      if (res && res.success) {
        Modal.close();
        Toast.success(supplierId ? t('sup_supplier_updated') : t('sup_supplier_added'));
        await this.load();
      } else {
        Toast.error(t('sup_could_not_save_the_supplier'));
      }
    } catch (err) {
      Loading.hide();
      console.error('save supplier error:', err);
      Toast.error(tf('sup_error_saving_the_supplier', (err.message || '')));
    }
  },

  // ─── Delete Supplier ───────────────────────────────────────────────────────
  deleteSupplier(id, companyName) {
    Modal.confirm(`${t('sup_delete_the_supplier')} <strong>"${companyName}"</strong>${t('sup_question_mark')}`, async () => {
      try {
        Loading.show();
        await window.api.debt.deleteSupplier(id);
        Loading.hide();
        Toast.success(t('sup_supplier_deleted'));
        await this.load();
      } catch (err) {
        Loading.hide();
        console.error('delete supplier error:', err);
        Toast.error(tf('sup_could_not_delete_the_supplier', (err.message || '')));
      }
    });
  },

  // ─── Switch Statement Tab ─────────────────────────────────────────────────
  switchStatementTab(tab) {
    const tabs = ['Products', 'Debts', 'Purchases'];
    tabs.forEach(t => {
      const btn = document.getElementById(`supTabBtn${t}`);
      const sec = document.getElementById(`supSec${t}`);
      const active = t.toLowerCase() === tab.toLowerCase();
      if (btn) btn.classList.toggle('active', active);
      if (sec) sec.style.display = active ? 'block' : 'none';
    });
  },

  // ─── View Statement & Debt Details ─────────────────────────────────────────
  async viewStatement(supplierId, defaultTab = 'products') {
    try {
      Loading.show();
      const data = await window.api.debt.getSupplierStatement({ supplierId });
      Loading.hide();

      const cur = Utils.curSymbol();
      const supplier = this.suppliers.find(x => x.id === supplierId) || {};
      const supplierName = supplier.company_name || `${tf('inv_supplier', supplierId)}`;

      const debts = data.debts || [];
      const products = data.products || [];
      const purchases = data.purchases || [];

      const totalDebt = parseFloat(data.totalDebt) || 0;
      const totalPaid = parseFloat(data.totalPaid) || 0;
      const totalRemaining = parseFloat(data.totalRemaining) || 0;

      const isDebts = defaultTab === 'debts';
      const isPurchases = defaultTab === 'purchases';
      const isProducts = !isDebts && !isPurchases;

      Modal.open(`${tf('sup_supplier_details_and_statement', supplierName)}`, `
        <div style="display:flex;flex-direction:column;gap:14px">
          <!-- Supplier Quick Info Card -->
          <div style="background:var(--bg-secondary);padding:12px 16px;border-radius:8px;border:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
            <div>
              <strong style="font-size:1.05rem;color:var(--text-primary)">${Utils.escapeHtml(supplierName)}</strong>
              ${supplier.contact_name ? `<span style="font-size:0.85rem;color:var(--text-secondary);margin-right:8px">(${Utils.escapeHtml(supplier.contact_name)})</span>` : ''}
              <div style="font-size:0.82rem;color:var(--text-muted);margin-top:3px;display:flex;align-items:center;gap:6px">
                ${supplier.phone ? `${Utils.icon('phone', 12)} ${Utils.escapeHtml(supplier.phone)}` : ''}
                ${supplier.address ? ` | ${Utils.escapeHtml(supplier.address)}` : ''}
              </div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button class="btn btn-danger btn-sm" onclick="SuppliersModule.switchStatementTab('debts')">
                ${Utils.icon('card', 14)} ${tf('sup_debts', debts.length)}
              </button>
              <button class="btn btn-primary btn-sm" onclick="SuppliersModule.addProductForSupplier(${supplierId})">
                ${Utils.icon('plus', 14)} ${t('sup_add_a_product_for_this_supplier')}
              </button>
              <button class="btn btn-secondary btn-sm" onclick="SuppliersModule.scanInvoiceForSupplier(${supplierId})">
                ${Utils.icon('camera', 14)} ${t('scan_invoice_qr')}
              </button>
            </div>
          </div>

          <!-- Tabs -->
          <div class="tabs" style="margin:0">
            <button type="button" class="tab-btn ${isProducts ? 'active' : ''}" id="supTabBtnProducts" onclick="SuppliersModule.switchStatementTab('products')">
              ${tf('sup_supplier_products_and_stock', products.length)}
            </button>
            <button type="button" class="tab-btn ${isDebts ? 'active' : ''}" id="supTabBtnDebts" onclick="SuppliersModule.switchStatementTab('debts')">
              ${tf('sup_statement_and_debts', debts.length)}
            </button>
            <button type="button" class="tab-btn ${isPurchases ? 'active' : ''}" id="supTabBtnPurchases" onclick="SuppliersModule.switchStatementTab('purchases')">
              ${tf('sup_purchase_invoices', purchases.length)}
            </button>
          </div>

          <!-- Section 1: Products -->
          <div id="supSecProducts" style="display:${isProducts ? 'block' : 'none'}">
            <div style="max-height:360px;overflow-y:auto;border:1px solid var(--border);border-radius:8px">
              ${!products.length ? `
                <div style="text-align:center;padding:36px 16px;color:var(--text-muted)">
                  <div style="margin-bottom:6px">${Utils.icon('box', 36, 1.5)}</div>
                  <p>${t('sup_no_products_recorded_for_this_supplier')}</p>
                  <button class="btn btn-primary btn-sm" onclick="SuppliersModule.addProductForSupplier(${supplierId})">
                    + ${t('sup_add_this_suppliers_first_product')}
                  </button>
                </div>
              ` : `
                <table class="data-table" style="width:100%;margin:0;font-size:0.85rem">
                  <thead>
                    <tr style="background:var(--bg-secondary)">
                      <th>${t('th_barcode')}</th>
                      <th>${t('product_name')}</th>
                      <th>${t('th_category')}</th>
                      <th>${t('current_stock')}</th>
                      <th>${t('th_purchase_price')}</th>
                      <th>${t('th_selling_price')}</th>
                      <th style="text-align:center">${t('pd_col_actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${products.map(p => `
                      <tr style="border-bottom:1px solid var(--border)">
                        <td>
                          <code style="font-size:0.75rem;background:var(--bg-secondary);padding:2px 5px;border-radius:4px">
                            ${p.barcode || '—'}
                          </code>
                        </td>
                        <td>
                          <strong>${Utils.escapeHtml(p.name_ar)}</strong>
                        </td>
                        <td style="color:var(--text-secondary)">${Utils.escapeHtml(Utils.getCategoryName(p))}</td>
                        <td>
                          <span style="font-weight:700;color:${p.quantity <= p.min_quantity ? 'var(--warning)' : 'var(--text-primary)'}">
                            ${p.quantity} ${I18n.trData(p.unit) || ''}
                          </span>
                        </td>
                        <td style="color:var(--text-muted)">${Utils.currency ? Utils.currency(p.purchase_price) : p.purchase_price + ' ' + cur}</td>
                        <td style="font-weight:700;color:var(--success)">${Utils.currency ? Utils.currency(p.selling_price) : p.selling_price + ' ' + cur}</td>
                        <td style="text-align:center">
                          <button class="btn btn-sm btn-outline" style="color:var(--success);border-color:var(--success)" 
                            onclick="SuppliersModule.addStockForProduct(${p.id})" 
                            title="${ta('sup_restock')}">+ ${t('sup_restock_2')}</button>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              `}
            </div>
          </div>

          <!-- Section 2: Debts -->
          <div id="supSecDebts" style="display:${isDebts ? 'block' : 'none'}">
            <!-- Summary Header -->
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;text-align:center;background:var(--bg-secondary);padding:12px;border-radius:8px;margin-bottom:12px">
              <div>
                <div style="font-size:0.75rem;color:var(--text-secondary)">${t('total_debts')}</div>
                <div style="font-size:1.2rem;font-weight:800;color:var(--text-primary)">${totalDebt.toFixed(2)} ${cur}</div>
              </div>
              <div>
                <div style="font-size:0.75rem;color:var(--text-secondary)">${t('sup_total_paid_to_the_supplier')}</div>
                <div style="font-size:1.2rem;font-weight:800;color:#16a34a">${totalPaid.toFixed(2)} ${cur}</div>
              </div>
              <div>
                <div style="font-size:0.75rem;color:var(--text-secondary)">${t('sup_remaining_balance_due')}</div>
                <div style="font-size:1.2rem;font-weight:800;color:#dc2626">${totalRemaining.toFixed(2)} ${cur}</div>
              </div>
            </div>

            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
              <strong style="font-size:0.95rem;color:var(--text-primary)">${tf('sup_supplier_debt_records', debts.length)}</strong>
              <button class="btn btn-primary btn-sm" onclick="SuppliersModule.addDebtForSupplier(${supplierId})">
                + ${t('sup_add_a_manual_debt')}
              </button>
            </div>

            <!-- Debts List Table -->
            <div style="max-height:300px;overflow-y:auto;border:1px solid var(--border);border-radius:8px">
              ${!debts.length ? `
                <div style="text-align:center;padding:24px;color:var(--text-muted)">${t('sup_no_debt_records_for_this_supplier')}</div>
              ` : `
                <table class="data-table" style="width:100%;border-collapse:collapse;margin:0;font-size:0.85rem">
                  <thead>
                    <tr style="background:var(--bg-secondary)">
                      <th style="padding:8px">#</th>
                      <th style="padding:8px">${t('date')}</th>
                      <th style="padding:8px">${t('pos_invoice_2')}</th>
                      <th style="padding:8px">${t('original_amount')}</th>
                      <th style="padding:8px">${t('th_paid')}</th>
                      <th style="padding:8px">${t('sup_remaining_due')}</th>
                      <th style="padding:8px">${t('status')}</th>
                      <th style="padding:8px">${t('sup_payments')}</th>
                      <th style="padding:8px">${t('notes')}</th>
                      <th style="padding:8px;text-align:center">${t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${debts.map(d => {
                      const stMap = {
                        paid: `<span class="badge" style="background:#dcfce7;color:#15803d">${t('sup_paid')}</span>`,
                        partial: `<span class="badge" style="background:#fef3c7;color:#b45309">${t('sup_partial')}</span>`,
                        pending: `<span class="badge" style="background:#fee2e2;color:#b91c1c">${t('pos_pending')}</span>`,
                        unpaid: `<span class="badge" style="background:#fee2e2;color:#b91c1c">${t('status_pending')}</span>`
                      };
                      return `
                        <tr style="border-bottom:1px solid var(--border)">
                          <td style="padding:8px;font-size:0.8rem">#${d.id}</td>
                          <td style="padding:8px;font-size:0.8rem">${Utils.date ? Utils.date(d.created_at) : (d.created_at||'').slice(0,10)}</td>
                          <td style="padding:8px"><code>${d.invoice_number ? Utils.escapeHtml(d.invoice_number) : '—'}</code></td>
                          <td style="padding:8px;font-weight:700">${Number(d.amount).toFixed(2)} ${cur}</td>
                          <td style="padding:8px;color:#16a34a">${Number(d.paid_amount||0).toFixed(2)}</td>
                          <td style="padding:8px;font-weight:700;color:#dc2626">${Number(d.remaining_amount||0).toFixed(2)} ${cur}</td>
                          <td style="padding:8px">${stMap[d.status] || d.status}</td>
                          <td style="padding:8px">
                            <span class="badge ${d.payments_count > 0 ? 'badge-success' : 'badge-secondary'}" style="font-size:0.75rem">
                              ${tf('sup_payment_s', d.payments_count || 0)}
                            </span>
                          </td>
                          <td style="padding:8px;font-size:0.8rem;color:var(--text-muted)">${Utils.escapeHtml(I18n.trData(d.notes)||'—')}</td>
                          <td style="padding:8px;text-align:center">
                            <div style="display:inline-flex;gap:4px">
                              <button class="btn btn-sm btn-outline" onclick="SuppliersModule.viewDebtDetails(${d.id})" title="${ta('sup_view_the_debt_and_payment_history')}">
                                ${Utils.icon('eye', 14)} ${t('pd_details')}
                              </button>
                              ${d.remaining_amount > 0 ? `
                                <button class="btn btn-sm btn-success" onclick="SuppliersModule.addPaymentForSupplierDebt(${d.id}, ${d.remaining_amount})" title="${ta('pay_supplier_debt')}">
                                  ${Utils.icon('cash', 14)} ${t('sup_pay')}
                                </button>
                              ` : ''}
                            </div>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              `}
            </div>
          </div>

          <!-- Section 3: Purchases -->
          <div id="supSecPurchases" style="display:${isPurchases ? 'block' : 'none'}">
            <div style="max-height:360px;overflow-y:auto;border:1px solid var(--border);border-radius:8px">
              ${!purchases.length ? `
                <div style="text-align:center;padding:24px;color:var(--text-muted)">${t('pd_no_purchases')}</div>
              ` : `
                <table class="data-table" style="width:100%;margin:0;font-size:0.85rem">
                  <thead>
                    <tr style="background:var(--bg-secondary)">
                      <th>${t('pd_col_invoice')}</th>
                      <th>${t('pd_col_date')}</th>
                      <th>${t('pd_col_total')}</th>
                      <th>${t('pd_col_paid')}</th>
                      <th>${t('pd_col_status')}</th>
                      <th>${t('pd_col_notes')}</th>
                      <th style="text-align:center">${t('pd_col_actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${purchases.map(pc => `
                      <tr style="border-bottom:1px solid var(--border);cursor:pointer" title="${Utils.escapeHtml(t('pd_view_hint'))}"
                        onclick="SuppliersModule.viewPurchaseDetails(${pc.id}, ${supplierId})">
                        <td><code>${Utils.escapeHtml(pc.invoice_number || `#${pc.id}`)}</code></td>
                        <td style="font-size:0.8rem">${Utils.date ? Utils.date(pc.purchase_date || pc.created_at) : (pc.purchase_date || pc.created_at || '').slice(0,10)}</td>
                        <td style="font-weight:700">${Number(pc.total_amount).toFixed(2)} ${cur}</td>
                        <td style="color:#16a34a">${Number(pc.paid_amount || 0).toFixed(2)}</td>
                        <td>${this.purchaseStatusBadge(pc.payment_status)}</td>
                        <td style="font-size:0.8rem;color:var(--text-muted)">${Utils.escapeHtml(I18n.trData(pc.notes) || '—')}</td>
                        <td style="text-align:center">
                          <button class="btn btn-sm btn-outline" title="${Utils.escapeHtml(t('pd_view_hint'))}"
                            onclick="event.stopPropagation();SuppliersModule.viewPurchaseDetails(${pc.id}, ${supplierId})">
                            ${Utils.icon('eye', 14)} ${t('pd_details')}
                          </button>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              `}
            </div>
          </div>
        </div>
      `, `
        <button class="btn btn-secondary" onclick="Modal.close()">${t('close') || 'إغلاق'}</button>
      `, 'modal-lg');
    } catch (err) {
      Loading.hide();
      console.error('viewStatement error:', err);
      Toast.error(t('sup_could_not_show_the_statement'));
    }
  },

  // ─── Supply Invoice Details ────────────────────────────────────────────────
  purchaseStatusBadge(status) {
    const map = {
      paid:    [t('pd_status_paid'), '#dcfce7', '#15803d'],
      partial: [t('pd_status_partial'), '#fef3c7', '#b45309'],
      pending: [t('pd_status_pending'), '#fee2e2', '#b91c1c']
    };
    const [label, bg, fg] = map[status] || [status || '—', 'var(--bg-secondary)', 'var(--text-secondary)'];
    return `<span class="badge" style="background:${bg};color:${fg}">${Utils.escapeHtml(label)}</span>`;
  },

  async viewPurchaseDetails(purchaseId, supplierId) {
    let data;
    try {
      Loading.show();
      data = await window.api.debt.getPurchaseDetails({ purchaseId });
    } catch (err) {
      console.error('viewPurchaseDetails error:', err);
      Toast.error(t('pd_load_failed') + (err.message || ''));
      return;
    } finally {
      Loading.hide();
    }

    const { purchase: pc, items = [], debt, itemsTotal = 0, totalQty = 0 } = data || {};
    if (!pc) return Toast.error(t('pd_not_found'));

    const money = (v) => Utils.currency(Number(v) || 0);
    const esc = (v) => Utils.escapeHtml(v == null ? '' : String(v));
    const tfv = (key, vars) => String(t(key)).replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m));
    const total = Number(pc.total_amount) || 0;
    const paid = Number(pc.paid_amount) || 0;
    const remaining = Math.max(0, Math.round((total - paid) * 100) / 100);
    const mismatch = items.length && Math.abs(itemsTotal - total) > 0.01;
    const dateStr = Utils.date ? Utils.date(pc.created_at) : (pc.created_at || '').slice(0, 10);
    const backId = Number(supplierId || pc.supplier_id) || 0;

    const infoCell = (label, value) => `
      <div>
        <div style="font-size:0.75rem;color:var(--text-secondary)">${label}</div>
        <div style="font-weight:700;color:var(--text-primary);margin-top:2px">${value}</div>
      </div>`;

    Modal.open(esc(tfv('pd_title', { v: pc.invoice_number || '#' + pc.id })), `
      <div style="display:flex;flex-direction:column;gap:14px">
        <!-- Header -->
        <div style="background:var(--bg-secondary);padding:12px 16px;border-radius:8px;border:1px solid var(--border);display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px">
          ${infoCell(t('pd_col_invoice'), `<code>${esc(pc.invoice_number || '#' + pc.id)}</code>`)}
          ${infoCell(t('pd_supplier'), esc(pc.supplier_name || '—'))}
          ${infoCell(t('pd_col_date'), esc(dateStr))}
          ${infoCell(t('pd_col_status'), this.purchaseStatusBadge(pc.payment_status))}
          ${infoCell(t('pd_recorded_by'), esc(pc.user_name || pc.user_username || '—'))}
        </div>

        <!-- Totals -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;text-align:center;background:var(--bg-secondary);padding:12px;border-radius:8px">
          <div>
            <div style="font-size:0.75rem;color:var(--text-secondary)">${t('pd_col_total')}</div>
            <div style="font-size:1.15rem;font-weight:800;color:var(--text-primary)">${money(total)}</div>
          </div>
          <div>
            <div style="font-size:0.75rem;color:var(--text-secondary)">${t('pd_col_paid')}</div>
            <div style="font-size:1.15rem;font-weight:800;color:#16a34a">${money(paid)}</div>
          </div>
          <div>
            <div style="font-size:0.75rem;color:var(--text-secondary)">${t('pd_remaining')}</div>
            <div style="font-size:1.15rem;font-weight:800;color:${remaining > 0 ? '#dc2626' : 'var(--text-muted)'}">${money(remaining)}</div>
          </div>
          <div>
            <div style="font-size:0.75rem;color:var(--text-secondary)">${t('pd_items_pieces')}</div>
            <div style="font-size:1.15rem;font-weight:800;color:var(--text-primary)">${items.length} / ${totalQty}</div>
          </div>
        </div>

        ${debt ? `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 14px;border:1px solid var(--border);border-radius:8px">
            <span style="font-size:0.85rem">
              ${tfv('pd_linked_debt', { id: Number(debt.id), v: money(debt.remaining_amount) })}
            </span>
            <button class="btn btn-sm btn-outline" onclick="SuppliersModule.viewDebtDetails(${debt.id})">
              ${Utils.icon('eye', 14)} ${t('pd_view_debt')}
            </button>
          </div>` : ''}

        ${mismatch ? `
          <div class="alert alert-warning" style="margin:0;font-size:0.85rem">
            ${tfv('pd_mismatch', { items: money(itemsTotal), total: money(total) })}
          </div>` : ''}

        <!-- Items -->
        <div>
          <strong style="font-size:0.95rem;color:var(--text-primary)">${tfv('pd_items_title', { v: items.length })}</strong>
          <div style="max-height:320px;overflow-y:auto;border:1px solid var(--border);border-radius:8px;margin-top:8px">
            ${!items.length ? `
              <div style="text-align:center;padding:24px;color:var(--text-muted)">${t('pd_no_items')}</div>
            ` : `
              <table class="data-table" style="width:100%;margin:0;font-size:0.85rem">
                <thead>
                  <tr style="background:var(--bg-secondary)">
                    <th>#</th>
                    <th>${t('pd_col_barcode')}</th>
                    <th>${t('pd_col_product')}</th>
                    <th>${t('pd_col_qty')}</th>
                    <th>${t('pd_col_buy')}</th>
                    <th>${t('pd_col_subtotal')}</th>
                    <th>${t('pd_col_sell_now')}</th>
                    <th>${t('pd_col_stock_now')}</th>
                  </tr>
                </thead>
                <tbody>
                  ${items.map((it, i) => `
                    <tr style="border-bottom:1px solid var(--border)">
                      <td style="font-size:0.8rem;color:var(--text-muted)">${i + 1}</td>
                      <td><code style="font-size:0.75rem;background:var(--bg-secondary);padding:2px 5px;border-radius:4px">${esc(it.barcode || '—')}</code></td>
                      <td><strong>${it.name_ar != null ? esc(it.name_ar) : `<span style="color:var(--text-muted)">${tfv('pd_deleted_product', { v: Number(it.product_id) })}</span>`}</strong></td>
                      <td>${Number(it.quantity) || 0} ${esc(I18n.trData(it.unit) || '')}</td>
                      <td style="white-space:nowrap">${money(it.unit_price)}</td>
                      <td style="font-weight:700;white-space:nowrap">${money(it.subtotal)}</td>
                      <td style="color:var(--success)">${it.selling_price != null ? money(it.selling_price) : '—'}</td>
                      <td>${it.current_stock != null ? Number(it.current_stock) : '—'}</td>
                    </tr>
                  `).join('')}
                </tbody>
                <tfoot>
                  <tr style="background:var(--bg-secondary);font-weight:800">
                    <td colspan="3">${t('pd_total')}</td>
                    <td>${totalQty}</td>
                    <td></td>
                    <td>${money(itemsTotal)}</td>
                    <td colspan="2"></td>
                  </tr>
                </tfoot>
              </table>
            `}
          </div>
        </div>

        ${pc.notes ? `
          <div style="font-size:0.85rem;color:var(--text-secondary)">
            <strong>${t('pd_notes')}</strong> ${esc(I18n.trData(pc.notes))}
          </div>` : ''}
      </div>
    `, `
      ${backId ? `<button class="btn btn-primary" onclick="SuppliersModule.viewStatement(${backId}, 'purchases')">${t('pd_back')}</button>` : ''}
      <button class="btn btn-secondary" onclick="Modal.close()">${t('close') || 'إغلاق'}</button>
    `, 'modal-lg');
  },

  // ─── Actions for Supplier Products & Debts ──────────────────────────────────
  async addProductForSupplier(supplierId) {
    const inv = typeof InventoryModule !== 'undefined' ? InventoryModule : window.InventoryModule;
    if (inv && typeof inv.showAddProduct === 'function') {
      await inv.showAddProduct(supplierId);
    } else {
      Toast.error(t('sup_inventory_module_unavailable'));
    }
  },

  async scanInvoiceForSupplier(supplierId) {
    const inv = typeof InventoryModule !== 'undefined' ? InventoryModule : window.InventoryModule;
    if (inv && typeof inv.showInvoiceScannerModal === 'function') {
      await inv.showInvoiceScannerModal(supplierId);
    } else {
      Toast.error(t('sup_scanning_module_unavailable'));
    }
  },

  async addStockForProduct(productId) {
    const inv = typeof InventoryModule !== 'undefined' ? InventoryModule : window.InventoryModule;
    if (inv && typeof inv.showAddStock === 'function') {
      await inv.showAddStock(productId);
    } else {
      Toast.error(t('sup_inventory_module_unavailable'));
    }
  },

  addDebtForSupplier(supplierId) {
    const dm = typeof DebtsModule !== 'undefined' ? DebtsModule : window.DebtsModule;
    if (dm && typeof dm.showAddDebt === 'function') {
      dm.showAddDebt(supplierId, 'supplier');
    } else {
      Toast.error(t('sup_debts_module_unavailable'));
    }
  },

  addPaymentForSupplierDebt(debtId, remainingAmount) {
    const dm = typeof DebtsModule !== 'undefined' ? DebtsModule : window.DebtsModule;
    if (dm && typeof dm.addPaymentModal === 'function') {
      dm.addPaymentModal(debtId, remainingAmount, 'supplier');
    } else {
      Toast.error(t('sup_debts_module_unavailable'));
    }
  },

  // ─── View Debt Details ────────────────────────────────────────────────────
  async viewDebtDetails(debtId) {
    const dm = typeof DebtsModule !== 'undefined' ? DebtsModule : window.DebtsModule;
    if (dm && typeof dm.viewDebt === 'function') {
      await dm.viewDebt(debtId, 'supplier');
    } else {
      Toast.info(t('sup_debts_module_unavailable_right_now'));
    }
  }
};

window.SuppliersModule = SuppliersModule;

