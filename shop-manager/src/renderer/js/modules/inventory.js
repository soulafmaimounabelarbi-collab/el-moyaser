// =============================================
// Inventory Module
// =============================================

// Local-calendar helpers (avoid UTC shifts from toISOString / new Date("YYYY-MM-DD"))
const invLocalDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const invDaysUntil = (dateStr) => {
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
  const exp = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((exp - today) / 86400000);
};
const invEsc = (s) => Utils.escapeHtml(String(s ?? ''));

const InventoryModule = {
  products: [],
  categories: [],
  suppliers: [],
  currentFilter: 'all',
  searchQuery: '',
  categoryFilter: '',
  supplierFilter: '',
  currentPage: 1,
  perPage: 20,
  expiringDays: 30,
  packs: {},          // packaging-form registry, keyed by form prefix ('pf' = product form, 'as' = add stock)
  packMode: {},       // current mode per form prefix
  stockCtx: null,     // context for the add-stock modal
  scanState: { stream: null, isLiveQR: false, qrAnimId: null, watchdog: null, items: [] },
  currentBase64Image: null,

  async render(params = {}) {
    if (params && params.filter) {
      this.currentFilter = params.filter;
    }
    this.expiringDays = parseInt(App?.settings?.expiring_days_threshold) || 30;
    const container = document.getElementById('pageContainer');
    container.innerHTML = `
      <div class="page" id="inventoryPage">
        <div class="page-header">
          <div class="page-title">
            <div class="page-title-icon">${Utils.icon('box', 22)}</div>
            <span>${t('inventory_title')}</span>
          </div>
          <div class="page-actions">
            <button class="btn btn-secondary btn-sm" onclick="InventoryModule.showInvoiceScannerModal()">${Utils.icon('camera', 14)} ${t('scan_invoice_qr', 'تصوير فاتورة / QR')}</button>
            <button class="btn btn-secondary btn-sm" onclick="InventoryModule.showMovements()">${Utils.icon('clipboard', 14)} ${t('movements_title')}</button>
            <button class="btn btn-secondary btn-sm" onclick="InventoryModule.importExcel()">${Utils.icon('upload', 14)} ${t('rpi_import_btn')}</button>
            <button class="btn btn-secondary btn-sm" onclick="InventoryModule.showCategories()">${Utils.icon('folder', 14)} ${t('categories', 'الفئات')}</button>
            <button class="btn btn-primary" onclick="InventoryModule.showAddProduct()">+ ${t('add_product')}</button>
          </div>
        </div>

        <div class="tabs" id="inventoryTabs">
          ${[['all', 'filter_all'], ['available', 'filter_available'], ['low', 'filter_low'], ['out', 'filter_out'], ['expiring', 'filter_expiring_soon'], ['expired', 'filter_expired']]
        .map(([key, tk]) => `<button class="tab-btn ${this.currentFilter === key ? 'active' : ''}" onclick="InventoryModule.setFilter('${key}')">${t(tk)}</button>`).join('')}
        </div>

        <div class="search-bar" style="flex-wrap:wrap">
          <div class="search-input-wrap">
            <span class="search-icon">${Utils.icon('search', 16)}</span>
            <input type="text" class="search-input" id="invSearchInput"
              placeholder="${t('search_inventory_placeholder', 'بحث بالاسم، الباركود، أو المورد...')}"
              oninput="InventoryModule.onSearch(this.value)">
          </div>
          <select class="form-control" style="width:160px" id="catFilter" onchange="InventoryModule.onCategoryFilter(this.value)">
            <option value="">${t('category_filter_all', 'الفئة - الكل')}</option>
          </select>
          <select class="form-control" style="width:160px" id="invSupplierFilter" onchange="InventoryModule.onSupplierFilter(this.value)">
            <option value="">${t('supplier_filter_all', 'المورد - الكل')}</option>
          </select>
          <button class="btn btn-secondary btn-sm" onclick="InventoryModule.load()">${Utils.icon('refresh', 14)}</button>
        </div>

        <div id="invTopScroll" class="table-top-scroll" style="display:none" dir="${I18n.dir()}">
          <div id="invTopScrollDummy" style="height:1px;font-size:1px;line-height:1px">&nbsp;</div>
        </div>

        <div class="table-wrapper" id="inventoryTable">
          <div class="empty-state"><div class="loading-spinner"></div></div>
        </div>
        <div id="invPagination" style="display:flex;justify-content:center;gap:8px;margin-top:16px;flex-wrap:wrap"></div>
      </div>`;

    await this.loadCategories();
    await this.loadSuppliers();
    await this.load();
  },

  setExpiringDays(val) {
    const days = parseInt(val) || 30;
    this.expiringDays = days;
    if (App.settings) App.settings.expiring_days_threshold = days;
    window.api.settings.set({ key: 'expiring_days_threshold', value: days });
    this.renderTable();
  },

  setFilter(filter) {
    this.currentFilter = filter;
    this.currentPage = 1;
    const list = ['all', 'available', 'low', 'out', 'expiring', 'expired'];
    document.querySelectorAll('#inventoryTabs .tab-btn').forEach((btn, i) => btn.classList.toggle('active', i === list.indexOf(filter)));
    this.renderTable();
  },

  onSearch: Utils.debounce(function (val) {
    InventoryModule.searchQuery = val;
    InventoryModule.currentPage = 1;
    InventoryModule.renderTable();
  }, 300),

  onCategoryFilter(catId) { this.categoryFilter = catId; this.currentPage = 1; this.renderTable(); },
  onSupplierFilter(supId) { this.supplierFilter = supId; this.currentPage = 1; this.renderTable(); },

  async load() {
    try {
      this.products = await window.api.inventory.getProducts({}) || [];
      this.renderTable();
    } catch (e) {
      Toast.error(t('inv_could_not_load_products'));
    }
  },

  async loadCategories() {
    try {
      this.categories = await window.api.inventory.getCategories() || [];
      const sel = document.getElementById('catFilter');
      if (sel) {
        const cur = sel.value;
        sel.innerHTML = `<option value="">${t('category_filter_all', 'الفئة - الكل')}</option>`;
        this.categories.forEach(c => {
          const opt = document.createElement('option');
          opt.value = c.id;
          opt.textContent = Utils.getCategoryName(c);
          if (String(c.id) === String(cur)) opt.selected = true;
          sel.appendChild(opt);
        });
      }
    } catch (e) {
      console.warn('loadCategories error:', e);
    }
  },

  async loadSuppliers() {
    try {
      this.suppliers = await window.api.debt.getSuppliers({}) || [];
      const sel = document.getElementById('invSupplierFilter');
      if (sel) {
        sel.innerHTML = `<option value="">${t('supplier_filter_all', 'المورد - الكل')}</option>` +
          this.suppliers.map(s => `<option value="${s.id}">${invEsc(s.company_name || s.name || `${tf('inv_supplier', s.id)}`)}</option>`).join('');
      }
    } catch (e) {
      console.error('loadSuppliers error:', e);
    }
  },

  getFilteredProducts() {
    let list = this.products;
    const today = invLocalDate();
    const soon = invLocalDate(new Date(Date.now() + (parseInt(this.expiringDays) || 30) * 86400000));

    if (this.currentFilter === 'available') list = list.filter(p => p.quantity > p.min_quantity);
    else if (this.currentFilter === 'low') list = list.filter(p => p.quantity > 0 && p.quantity <= p.min_quantity);
    else if (this.currentFilter === 'out') list = list.filter(p => p.quantity <= 0);
    else if (this.currentFilter === 'expired') list = list.filter(p => p.expiry_date && String(p.expiry_date).slice(0, 10) <= today);
    else if (this.currentFilter === 'expiring') list = list.filter(p => p.expiry_date && String(p.expiry_date).slice(0, 10) <= soon && String(p.expiry_date).slice(0, 10) > today);

    if (this.searchQuery) {
      const q = this.searchQuery.toLowerCase();
      list = list.filter(p =>
        (p.name_ar || '').toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        (p.name_fr || '').toLowerCase().includes(q) ||
        (p.supplier_name || '').toLowerCase().includes(q));
    }
    if (this.categoryFilter) list = list.filter(p => String(p.category_id) === String(this.categoryFilter));
    if (this.supplierFilter) list = list.filter(p => String(p.supplier_id) === String(this.supplierFilter));
    return list;
  },

  renderTable() {
    const el = document.getElementById('inventoryTable');
    if (!el) return;
    const all = this.getFilteredProducts();
    const total = all.length;
    const pages = Math.max(1, Math.ceil(total / this.perPage));
    if (this.currentPage > pages) this.currentPage = pages;
    const start = (this.currentPage - 1) * this.perPage;
    const products = all.slice(start, start + this.perPage);
    const today = invLocalDate();

    const topScroll = document.getElementById('invTopScroll');
    if (!products.length) {
      if (topScroll) topScroll.style.display = 'none';
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">${Utils.icon('box', 48)}</div><div class="empty-title">${t('noData')}</div></div>`;
      document.getElementById('invPagination').innerHTML = '';
      return;
    }

    const categoryName = (id, prod) => {
      const cat = this.categories.find(c => c.id === id);
      if (cat) return Utils.getCategoryName(cat);
      if (prod && (prod.category_name_ar || prod.category_name_fr || prod.category_name_en)) return Utils.getCategoryName(prod);
      return '—';
    };

    const stockBadge = (p) => {
      if (p.expiry_date && String(p.expiry_date).slice(0, 10) <= today) return `<span class="badge badge-danger">${t('status_expired', 'منتهي الصلاحية')}</span>`;
      if (p.quantity <= 0) return `<span class="badge badge-danger">${t('status_out_of_stock', 'نافد')}</span>`;
      if (p.quantity <= p.min_quantity) return `<span class="badge badge-warning">${t('status_low', 'منخفض')}</span>`;
      return `<span class="badge badge-success">${t('status_available', 'متوفر')}</span>`;
    };

    let expiredBanner = '';
    if (this.currentFilter === 'expired') {
      const withStock = all.filter(x => x.quantity > 0);
      const qty = withStock.reduce((s, x) => s + (x.quantity || 0), 0);
      const cost = withStock.reduce((s, x) => s + (x.quantity || 0) * (x.purchase_price || 0), 0);
      if (qty > 0) {
        expiredBanner = `
          <div class="alert alert-danger" style="background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.25);border-radius:8px;padding:12px 16px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
            <div style="display:flex;align-items:center;gap:10px">
              <span style="color:var(--danger)">${Utils.icon('alert', 22)}</span>
              <div>
                <strong style="color:var(--danger)">${t('alert_expired_stock_title', 'تنبيه بضائع منتهية الصلاحية بالمخزون:')}</strong>
                <span style="font-size:0.88rem;margin-inline-start:6px">${t('inv_in_stock')} <strong>${qty}</strong> ${t('inv_piece_s_cost_value')} <strong>${Utils.currency(cost)}</strong>.</span>
              </div>
            </div>
            <span style="font-size:0.8rem;color:var(--text-muted)">${t('alert_expired_stock_hint', 'اضغط على زر "إنقاص كخسارة" لإنقاص المخزون وخصم المبلغ من الصندوق')}</span>
          </div>`;
      }
    }

    el.innerHTML = `
      ${expiredBanner}
      <table class="data-table">
        <thead>
          <tr>
            <th>${t('barcode', 'الباركود')}</th>
            <th>${t('product_name')}</th>
            <th>${t('category')}</th>
            <th>${t('selling_price')}</th>
            <th>${t('purchase_price')}</th>
            <th>${t('quantity')}</th>
            <th>${t('status')}</th>
            <th>${t('actions')}</th>
          </tr>
        </thead>
        <tbody>
          ${products.map(p => {
      const isExpiredWithStock = p.expiry_date && String(p.expiry_date).slice(0, 10) <= today && p.quantity > 0;
      const name = (I18n.getLang() === 'fr' && p.name_fr) ? p.name_fr : (p.name_ar || p.name_fr || '');
      return `
            <tr>
              <td>
                ${p.barcode
          ? `<code data-bc="${invEsc(p.barcode)}" style="font-size:0.78rem;background:var(--bg-secondary);padding:2px 6px;border-radius:4px;cursor:pointer"
                       title="${ta('inv_view_movements_for_this_barcode')}" onclick="InventoryModule.showMovements(this.dataset.bc)">${invEsc(p.barcode)}</code>`
          : '—'}
              </td>
              <td>
                <strong>${invEsc(name)}</strong>
                ${p.supplier_name ? `
                  <div style="font-size:0.75rem;color:var(--primary);margin-top:2px;cursor:pointer;display:inline-flex;align-items:center;gap:3px"
                    onclick="InventoryModule.openSupplierStatement(${Number(p.supplier_id)})" title="${ta('inv_view_this_suppliers_statement_and_products')}">
                    ${Utils.icon('truck', 12)}<strong>${invEsc(p.supplier_name)}</strong>
                  </div>` : ''}
                ${p.is_spare_part ? `<span class="badge badge-info" style="font-size:0.65rem;margin-inline-end:4px">${t('spare_part', 'قطعة غيار')}</span>` : ''}
                ${p.is_used ? `<span class="badge badge-warning" style="font-size:0.65rem;margin-inline-end:4px">${t('used', 'مستعمل')}</span>` : ''}
              </td>
              <td style="color:var(--text-secondary)">${invEsc(categoryName(p.category_id, p))}</td>
              <td style="font-weight:700;color:var(--success)">${Utils.currency(p.selling_price)}</td>
              <td style="color:var(--text-muted)">${Utils.currency(p.purchase_price)}</td>
              <td>
                <span style="font-weight:700;color:${p.quantity <= p.min_quantity ? 'var(--warning)' : 'var(--text-primary)'}">${p.quantity}</span>
                <span style="color:var(--text-muted);font-size:0.78rem"> ${invEsc(I18n.trData(p.unit) || '')}</span>
              </td>
              <td>${stockBadge(p)}</td>
              <td>
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                  ${isExpiredWithStock ? `
                    <button class="btn btn-sm btn-danger" onclick="InventoryModule.showExpiredLossModal(${Number(p.id)})" title="${ta('inv_remove_from_stock_and_record_the')}" style="display:inline-flex;align-items:center;gap:4px;font-size:0.75rem;padding:3px 8px;font-weight:700;white-space:nowrap">
                      ${Utils.icon('alert', 12)} ${t('write_off_loss', 'إنقاص كخسارة')}
                    </button>` : ''}
                  <button class="btn btn-sm btn-outline" onclick="InventoryModule.showAddStock(${Number(p.id)})" title="${ta('inv_add_stock')}" style="color:var(--success);border-color:var(--success);font-weight:bold">${Utils.icon('plus', 14)}</button>
                  <button class="btn btn-sm btn-outline" onclick="InventoryModule.showBarcode(${Number(p.id)})" title="${t('print_barcode')}">${Utils.icon('print', 14)}</button>
                  <button class="btn btn-sm btn-secondary" onclick="InventoryModule.editProduct(${Number(p.id)})" title="${t('edit')}">${Utils.icon('edit', 14)}</button>
                  <button class="btn btn-sm btn-danger" onclick="InventoryModule.deleteProduct(${Number(p.id)})" title="${t('delete')}">${Utils.icon('delete', 14)}</button>
                </div>
              </td>
            </tr>`;
    }).join('')}
        </tbody>
      </table>
      <div style="padding:12px 16px;color:var(--text-muted);font-size:0.82rem;border-top:1px solid var(--border)">
        ${t('inv_total')} <strong>${total}</strong> ${t('inv_product_s')}
      </div>`;

    const pagEl = document.getElementById('invPagination');
    if (pagEl) {
      pagEl.innerHTML = total > this.perPage
        ? Array.from({ length: pages }, (_, i) => i + 1)
          .map(i => `<button class="btn btn-sm ${i === this.currentPage ? 'btn-primary' : 'btn-secondary'}" onclick="InventoryModule.goPage(${i})">${i}</button>`).join('')
        : '';
    }
    Utils.syncHorizontalScroll('invTopScroll', 'inventoryTable');
  },

  goPage(p) { this.currentPage = p; this.renderTable(); },

  openSupplierStatement(supplierId) {
    if (!window.SuppliersModule) return;
    App.navigate('suppliers');
    setTimeout(() => SuppliersModule.viewStatement(supplierId), 200);
  },

  // ---------- Packaging (shared by product form and add-stock form) ----------

  buildPackaging(prefix, cfg) {
    this.packs[prefix] = { qtyId: cfg.qtyId, costId: cfg.costId, previewId: cfg.previewId || null, base: cfg.base || 0, unit: I18n.trData(cfg.unit) || t('inv_piece') };
    this.packMode[prefix] = 'piece';
    const ppc = cfg.ppc || 1;
    const cpp = cfg.cpp || 1;
    return `
      <div style="margin-bottom:14px">
        <label style="font-weight:700;display:block;margin-bottom:6px">${t('add_stock_mode_label', 'طريقة إدخال الكمية:')}</label>
        <div class="tabs" style="display:flex;gap:6px;padding:4px;background:var(--bg-secondary);border-radius:8px;border:1px solid var(--border)">
          <button type="button" class="tab-btn active" id="${prefix}TabPiece" onclick="InventoryModule.setPackMode('${prefix}','piece')" style="flex:1">📦 ${t('unit_piece', 'بالقطعة')}</button>
          <button type="button" class="tab-btn" id="${prefix}TabCarton" onclick="InventoryModule.setPackMode('${prefix}','carton')" style="flex:1">📦 ${t('unit_carton', 'بالكرتون')}</button>
          <button type="button" class="tab-btn" id="${prefix}TabPallet" onclick="InventoryModule.setPackMode('${prefix}','pallet')" style="flex:1">🏗️ ${t('unit_pallet', 'بالباليت')}</button>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>${t('pieces_per_carton', 'قطع في الكرتون')}</label>
          <input type="number" class="form-control" id="${prefix}Ppc" value="${ppc}" min="1" step="1" oninput="InventoryModule.recalcPack('${prefix}')"></div>
        <div class="form-group"><label>${t('cartons_per_pallet', 'كراتين في الباليت')}</label>
          <input type="number" class="form-control" id="${prefix}Cpp" value="${cpp}" min="1" step="1" oninput="InventoryModule.recalcPack('${prefix}')"></div>
      </div>
      <div id="${prefix}BoxCarton" style="display:none;background:rgba(99,102,241,0.06);border:1px solid rgba(99,102,241,0.25);border-radius:8px;padding:12px;margin-bottom:14px">
        <div class="form-row">
          <div class="form-group"><label style="font-weight:700">${t('carton_count', 'عدد الكراتين')}</label>
            <input type="number" class="form-control" id="${prefix}CartonN" value="1" min="1" step="1" oninput="InventoryModule.recalcPack('${prefix}')"></div>
          <div class="form-group"><label>${t('carton_purchase_price', 'سعر شراء الكرتون')}</label>
            <input type="number" class="form-control" id="${prefix}CartonCost" placeholder="${ta('inv_optional')}" min="0" step="0.01" oninput="InventoryModule.recalcPack('${prefix}')"></div>
        </div>
      </div>
      <div id="${prefix}BoxPallet" style="display:none;background:rgba(245,158,11,0.06);border:1px solid rgba(245,158,11,0.25);border-radius:8px;padding:12px;margin-bottom:14px">
        <div class="form-row">
          <div class="form-group"><label style="font-weight:700">${t('pallet_count', 'عدد الباليتات')}</label>
            <input type="number" class="form-control" id="${prefix}PalletN" value="1" min="1" step="1" oninput="InventoryModule.recalcPack('${prefix}')"></div>
          <div class="form-group"><label>${t('pallet_purchase_price', 'سعر شراء الباليت')}</label>
            <input type="number" class="form-control" id="${prefix}PalletCost" placeholder="${ta('inv_optional')}" min="0" step="0.01" oninput="InventoryModule.recalcPack('${prefix}')"></div>
        </div>
      </div>
      <div id="${prefix}Summary" style="font-size:0.88rem;color:var(--primary);font-weight:700;margin-bottom:10px"></div>`;
  },

  setPackMode(prefix, mode) {
    this.packMode[prefix] = mode;
    ['piece', 'carton', 'pallet'].forEach(m => {
      document.getElementById(`${prefix}Tab${m[0].toUpperCase() + m.slice(1)}`)?.classList.toggle('active', m === mode);
    });
    const boxC = document.getElementById(`${prefix}BoxCarton`);
    const boxP = document.getElementById(`${prefix}BoxPallet`);
    if (boxC) boxC.style.display = mode === 'carton' ? 'block' : 'none';
    if (boxP) boxP.style.display = mode === 'pallet' ? 'block' : 'none';
    this.recalcPack(prefix);
  },

  recalcPack(prefix) {
    const reg = this.packs[prefix];
    if (!reg) return;
    const mode = this.packMode[prefix] || 'piece';
    const num = (id, fallback = 0) => parseFloat(document.getElementById(id)?.value) || fallback;
    const ppc = Math.max(1, Math.round(num(`${prefix}Ppc`, 1)));
    const cpp = Math.max(1, Math.round(num(`${prefix}Cpp`, 1)));
    const qtyEl = document.getElementById(reg.qtyId);
    const costEl = document.getElementById(reg.costId);
    const summary = document.getElementById(`${prefix}Summary`);
    let pieces = null;

    if (mode === 'carton') {
      const cartons = Math.max(0, Math.round(num(`${prefix}CartonN`, 0)));
      const cartonCost = num(`${prefix}CartonCost`, 0);
      pieces = cartons * ppc;
      if (qtyEl) qtyEl.value = pieces;
      if (cartonCost > 0 && costEl) costEl.value = (cartonCost / ppc).toFixed(2);
      if (summary) summary.innerHTML = `${tf('inv_carton_s', cartons, ppc, reg.unit)} = <strong>${pieces} ${reg.unit}</strong>`
        + (cartonCost > 0 ? ` | ${t('inv_unit_price')} <strong>${Utils.currency((cartonCost / ppc).toFixed(2))}</strong>` : '');
    } else if (mode === 'pallet') {
      const pallets = Math.max(0, Math.round(num(`${prefix}PalletN`, 0)));
      const palletCost = num(`${prefix}PalletCost`, 0);
      const cartons = pallets * cpp;
      pieces = cartons * ppc;
      if (qtyEl) qtyEl.value = pieces;
      if (palletCost > 0 && pieces > 0 && costEl) costEl.value = (palletCost / pieces).toFixed(2);
      if (summary) summary.innerHTML = `${tf('inv_pallet_s_carton_s', pallets, cpp, ppc, reg.unit)} = <strong>${tf('inv_carton_s_2', pieces, reg.unit, cartons)})</strong>`
        + (palletCost > 0 && pieces > 0 ? ` | ${t('inv_unit_price')} <strong>${Utils.currency((palletCost / pieces).toFixed(2))}</strong>` : '');
    } else if (summary) {
      summary.innerHTML = '';
    }

    if (reg.previewId) {
      const addQty = mode === 'piece' ? (parseInt(qtyEl?.value) || 0) : (pieces || 0);
      const preview = document.getElementById(reg.previewId);
      if (preview) preview.innerHTML = `${reg.base + addQty} ${reg.unit} <span style="font-size:0.8rem;font-weight:normal;color:var(--text-secondary)">(+${addQty})</span>`;
    }
    if (prefix === 'pf') this.updateFormExpiredLossCalc();
  },

  // ---------- Product form ----------

  async showAddProduct(supplierId = null) { return this.showProductForm(null, supplierId); },

  async editProduct(id) {
    const p = await window.api.inventory.getProduct({ id });
    return this.showProductForm(p);
  },

  async showProductForm(product, preselectedSupplierId = null) {
    if (!this.categories?.length) await this.loadCategories();
    if (!this.suppliers?.length) await this.loadSuppliers();

    const isEdit = !!product;
    const p = product || {};
    const selectedSupplier = p.supplier_id || preselectedSupplierId || '';
    const catOptions = this.categories.map(c =>
      `<option value="${c.id}" ${String(p.category_id) === String(c.id) ? 'selected' : ''}>${invEsc(Utils.getCategoryName(c))}</option>`).join('');
    const supOptions = this.suppliers.map(s =>
      `<option value="${s.id}" ${String(selectedSupplier) === String(s.id) ? 'selected' : ''}>${invEsc(s.company_name || s.name || `${tf('inv_supplier', s.id)}`)}</option>`).join('');

    Modal.open(
      isEdit ? `${t('edit')} - ${invEsc(p.name_ar)}` : `${t('add_product')}`,
      `
      <input type="hidden" id="pModalIsEdit" value="${isEdit ? '1' : '0'}">
      <div id="pExistingAlert" style="display:none;margin-bottom:14px"></div>
      <div class="form-row">
        <div class="form-group">
          <label>${t('product_name')} *</label>
          <input class="form-control" id="pNameAr" value="${invEsc(p.name_ar || '')}" placeholder="${ta('inv_product_name_in_arabic')}" oninput="InventoryModule.onProductIdentityChange()">
        </div>
        <div class="form-group">
          <label>Nom (FR)</label>
          <input class="form-control" id="pNameFr" value="${invEsc(p.name_fr || '')}" placeholder="Nom en français">
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>${t('barcode')}</label>
          <div style="display:flex;gap:8px">
            <input class="form-control" id="pBarcode" value="${invEsc(p.barcode || '')}" placeholder="${ta('inv_leave_empty_to_generate_automatically')}" oninput="InventoryModule.onProductIdentityChange()">
            <button type="button" class="btn btn-secondary btn-sm" onclick="InventoryModule.autoBarcode()" style="white-space:nowrap">${t('inv_generate')}</button>
          </div>
        </div>
        <div class="form-group">
          <label>${t('category')}</label>
          <select class="form-control" id="pCategory"><option value="">-- ${t('inv_no_category')} --</option>${catOptions}</select>
        </div>
        <div class="form-group">
          <label>${t('th_supplier')}</label>
          <select class="form-control" id="pSupplier"><option value="">-- ${t('inv_no_supplier')} --</option>${supOptions}</select>
        </div>
      </div>

      ${this.buildPackaging('pf', {
        qtyId: 'pQuantity', costId: 'pPurchasePrice',
        ppc: p.pieces_per_carton || 1, cpp: p.cartons_per_pallet || 1, unit: I18n.trData(p.unit) || t('inv_piece')
      })}

      <div class="form-row">
        <div class="form-group">
          <label>${t('purchase_price')} * <span style="font-size:0.8rem;color:var(--text-muted)">${t('inv_per_piece')}</span></label>
          <input type="number" class="form-control" id="pPurchasePrice" value="${p.purchase_price || 0}" min="0" step="0.01" oninput="InventoryModule.updateFormExpiredLossCalc()">
        </div>
        <div class="form-group">
          <label>${t('selling_price')} * <span style="font-size:0.8rem;color:var(--text-muted)">${t('inv_per_piece')}</span></label>
          <input type="number" class="form-control" id="pSellingPrice" value="${p.selling_price || 0}" min="0" step="0.01">
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>${t('quantity')} * <span style="font-size:0.8rem;color:var(--text-muted)">${t('inv_total_pieces')}</span></label>
          <input type="number" class="form-control" id="pQuantity" value="${p.quantity || 0}" min="0" oninput="InventoryModule.updateFormExpiredLossCalc()">
        </div>
        <div class="form-group">
          <label>${t('min_quantity')}</label>
          <input type="number" class="form-control" id="pMinQty" value="${p.min_quantity || 5}" min="0">
        </div>
        <div class="form-group">
          <label>${t('unit')}</label>
          <input class="form-control" id="pUnit" value="${invEsc(p.unit || t('inv_piece'))}">
        </div>
      </div>
      <div class="form-row">
        <div class="form-group" style="flex:1">
          <label>${t('expiry_date')}</label>
          <input type="date" class="form-control" id="pExpiry" value="${p.expiry_date ? String(p.expiry_date).slice(0, 10) : ''}" oninput="InventoryModule.onExpiryChange(this.value)">
          <div id="pExpiryNotice" style="margin-top:6px;font-size:0.85rem;border-radius:6px;padding:6px 10px;display:none"></div>
          <div id="pExpiredLossBox" style="display:none;margin-top:10px;background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.3);border-radius:8px;padding:12px">
            <div style="display:flex;align-items:flex-start;gap:10px">
              <input type="checkbox" id="pDeductExpiredLoss" style="margin-top:3px;cursor:pointer" onchange="InventoryModule.onToggleExpiredLoss()">
              <div style="flex:1">
                <label for="pDeductExpiredLoss" style="font-weight:700;color:var(--danger);cursor:pointer;margin:0">
                  ${t('deduct_expired_loss_title', 'تسجيل الكمية المنتهية كخسارة وخصم قيمتها من الصندوق')}
                </label>
                <div style="font-size:0.82rem;color:var(--text-secondary);margin-top:3px">
                  ${t('deduct_expired_loss_desc', 'عند الحفظ سيتم تصفير الكمية المنتهية وخصم قيمتها من رصيد الصندوق.')}
                </div>
                <div id="pExpiredLossCalc" style="margin-top:8px;font-size:0.85rem;font-weight:700;color:var(--danger);display:none">
                  <span id="pLossQtySpan">0</span> × <span id="pLossPriceSpan">0</span> = <span id="pLossTotalSpan">0</span>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="form-group" style="display:flex;gap:16px;align-items:center;padding-top:24px">
          <label class="form-check"><input type="checkbox" id="pSparePart" ${p.is_spare_part ? 'checked' : ''}> ${t('is_spare_part', 'قطعة غيار')}</label>
          <label class="form-check"><input type="checkbox" id="pIsUsed" ${p.is_used ? 'checked' : ''}> ${t('used_item')}</label>
        </div>
      </div>
      <div class="form-group">
        <label>${t('notes', 'ملاحظات')}</label>
        <textarea class="form-control" id="pDesc" rows="2">${invEsc(p.description || '')}</textarea>
      </div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
       <button class="btn btn-primary" onclick="InventoryModule.saveProduct(${isEdit ? Number(p.id) : 0})">${t('save')}</button>`,
      'modal-lg'
    );

    if (p.expiry_date) setTimeout(() => this.onExpiryChange(String(p.expiry_date).slice(0, 10)), 50);
  },

  onProductIdentityChange: Utils.debounce(function () {
    if (document.getElementById('pModalIsEdit')?.value === '1') return;
    const bc = document.getElementById('pBarcode')?.value.trim();
    const name = document.getElementById('pNameAr')?.value.trim().toLowerCase();
    const alertBox = document.getElementById('pExistingAlert');
    if (!alertBox) return;

    const existing = (!bc && !name) ? null : InventoryModule.products.find(p =>
      (bc && p.barcode && String(p.barcode).trim() === bc) ||
      (name && p.name_ar && p.name_ar.trim().toLowerCase() === name));

    if (!existing) {
      alertBox.style.display = 'none';
      alertBox.innerHTML = '';
      return;
    }
    alertBox.style.display = 'block';
    alertBox.innerHTML = `
      <div style="background:rgba(245,158,11,0.12);border:1px solid var(--warning);border-radius:8px;padding:12px 14px">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
          <div>
            <div style="font-weight:700;color:var(--warning)">${t('inv_this_product_is_already_in_stock')}</div>
            <div style="font-size:0.85rem;color:var(--text-secondary);margin-top:2px">
              ${t('exch_name')} <strong>${invEsc(existing.name_ar)}</strong> |
              ${t('inv_current_stock')} <strong>${existing.quantity || 0} ${invEsc(existing.unit || t('inv_piece'))}</strong> |
              ${t('inv_selling_price')} <strong>${Utils.currency(existing.selling_price)}</strong>
            </div>
          </div>
          <div style="display:flex;gap:6px">
            <button type="button" class="btn btn-sm btn-success" onclick="InventoryModule.promptStockAddition(${Number(existing.id)})">${Utils.icon('plus', 14)} ${t('inv_add_stock')}</button>
            <button type="button" class="btn btn-sm btn-secondary" onclick="InventoryModule.editProduct(${Number(existing.id)})">${Utils.icon('edit', 14)} ${t('inv_edit_product')}</button>
          </div>
        </div>
      </div>`;
  }, 250),

  promptStockAddition(existingId) {
    const entered = parseInt(document.getElementById('pQuantity')?.value) || 1;
    this.showAddStock(existingId, entered > 0 ? entered : 1);
  },

  // ---------- Add stock ----------

  async showAddStock(productId, initialQty = 1) {
    let p = this.products.find(x => Number(x.id) === Number(productId));
    if (!p) {
      try { p = await window.api.inventory.getProduct({ id: productId }); } catch (e) { /* handled below */ }
    }
    if (!p) return Toast.error(t('inv_product_not_found'));

    const curQty = p.quantity || 0;
    const unit = I18n.trData(p.unit) || t('inv_piece');
    this.stockCtx = { id: Number(p.id), curQty, unit };

    Modal.open(
      `${tf('inv_add_stock_2', invEsc(p.name_ar))}`,
      `
      <div style="background:var(--bg-secondary);padding:14px;border-radius:8px;border:1px solid var(--border);margin-bottom:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
          <div>
            <strong style="font-size:1.1rem">${invEsc(p.name_ar)}</strong>
            ${p.barcode ? `<div style="font-size:0.8rem;color:var(--text-muted);margin-top:2px">${t('exch_barcode_2')} <code>${invEsc(p.barcode)}</code></div>` : ''}
          </div>
          <span class="badge ${curQty <= p.min_quantity ? 'badge-warning' : 'badge-success'}" style="font-size:0.9rem;padding:6px 12px">
            ${t('inv_current_stock')} <strong>${curQty}</strong> ${invEsc(unit)}
          </span>
        </div>
      </div>

      ${this.buildPackaging('as', {
        qtyId: 'addStockQty', costId: 'addStockPurchasePrice', previewId: 'addStockTotalPreview',
        base: curQty, unit,
        ppc: p.pieces_per_carton || 1, cpp: p.cartons_per_pallet || 1
      })}

      <div class="form-row">
        <div class="form-group" style="flex:1">
          <label style="font-weight:700;color:var(--primary)">${t('quantity', 'الكمية المضافة')} (${invEsc(unit)}) *</label>
          <input type="number" class="form-control" id="addStockQty" value="${initialQty || 1}" min="1" step="1"
            oninput="InventoryModule.recalcPack('as')">
        </div>
        <div class="form-group" style="flex:1">
          <label>${t('inv_total_stock_after_adding')}</label>
          <div id="addStockTotalPreview" style="padding:9px 12px;background:rgba(34,197,94,0.12);border:1px solid var(--success);border-radius:6px;font-weight:800;color:var(--success);font-size:1.05rem">
            ${curQty + (parseInt(initialQty) || 1)} ${invEsc(unit)}
          </div>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label>${t('inv_unit_purchase_price_optional_update')}</label>
          <input type="number" class="form-control" id="addStockPurchasePrice" value="${p.purchase_price || 0}" min="0" step="0.01">
        </div>
        <div class="form-group">
          <label>${t('inv_unit_selling_price_optional_update')}</label>
          <input type="number" class="form-control" id="addStockSellingPrice" value="${p.selling_price || 0}" min="0" step="0.01">
        </div>
      </div>
      <div class="form-row">
        <div class="form-group" style="flex:1">
          <label>${t('inv_expiry_date_optional')}</label>
          <input type="date" class="form-control" id="addStockExpiry" value="${p.expiry_date ? String(p.expiry_date).slice(0, 10) : ''}">
        </div>
        <div class="form-group" style="flex:1">
          <label>${t('inv_reason_for_adding_note')}</label>
          <input type="text" class="form-control" id="addStockReason" value="${ta('inv_new_stock_received')}">
        </div>
      </div>`,
      `
      <button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
      <button class="btn btn-success" onclick="InventoryModule.saveStockAddition()">${Utils.icon('save', 15)} ${t('inv_confirm_adding_to_stock')}</button>`,
      'modal-md'
    );
    this.recalcPack('as');
  },

  async saveStockAddition() {
    const ctx = this.stockCtx;
    if (!ctx) return;
    const addQty = parseInt(document.getElementById('addStockQty')?.value) || 0;
    if (addQty <= 0) return Toast.error(t('inv_enter_a_valid_quantity_greater_than'));

    try {
      Loading.show();
      const res = await window.api.inventory.addStock({
        id: ctx.id,
        quantity: addQty,
        purchase_price: parseFloat(document.getElementById('addStockPurchasePrice')?.value) || 0,
        selling_price: parseFloat(document.getElementById('addStockSellingPrice')?.value) || 0,
        expiry_date: document.getElementById('addStockExpiry')?.value || null,
        pieces_per_carton: parseInt(document.getElementById('asPpc')?.value) || null,
        cartons_per_pallet: parseInt(document.getElementById('asCpp')?.value) || null,
        reason: document.getElementById('addStockReason')?.value.trim() || 'توريد بضاعة جديدة'
      });
      Loading.hide();
      Modal.close();
      Toast.success(`${tf('inv_added_to_stock_current_stock', addQty, ctx.unit, res.new_quantity)}`);
      await this.load();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('inv_could_not_add_the_quantity'));
    }
  },

  // ---------- Expiry ----------

  onExpiryChange(val) {
    const el = document.getElementById('pExpiryNotice');
    const lossBox = document.getElementById('pExpiredLossBox');
    if (!el) return;

    const hideLoss = () => {
      if (lossBox) lossBox.style.display = 'none';
      const chk = document.getElementById('pDeductExpiredLoss');
      if (chk) chk.checked = false;
      this.onToggleExpiredLoss();
    };

    if (!val) {
      el.style.display = 'none';
      el.innerHTML = '';
      hideLoss();
      return;
    }

    const days = invDaysUntil(val);
    const thresh = parseInt(this.expiringDays) || 30;
    el.style.display = 'block';

    if (days < 0) {
      el.className = 'alert alert-danger';
      el.style.cssText = 'display:block;border:1px solid var(--danger);background:rgba(239,68,68,0.12);color:var(--danger);margin-top:6px;font-size:0.85rem;border-radius:6px;padding:6px 10px';
      el.innerHTML = `<strong>${t('alert_expired')}</strong> (${tf('inv_expired_day_s_ago', Math.abs(days))})`;
      if (lossBox) { lossBox.style.display = 'block'; this.updateFormExpiredLossCalc(); }
      return;
    }

    hideLoss();
    if (days <= thresh) {
      el.style.cssText = 'display:block;border:1px solid var(--warning);background:rgba(245,158,11,0.12);color:var(--warning);margin-top:6px;font-size:0.85rem;border-radius:6px;padding:6px 10px';
      el.innerHTML = `<strong>${t('alert_expiring_soon')}</strong> (${tf('inv_day_s_left', days)})`;
    } else {
      el.style.cssText = 'display:block;border:1px solid var(--success);background:rgba(34,197,94,0.12);color:var(--success);margin-top:6px;font-size:0.85rem;border-radius:6px;padding:6px 10px';
      el.innerHTML = `${tf('inv_valid_for_day_s', days)}`;
    }
  },

  onToggleExpiredLoss() {
    const chk = document.getElementById('pDeductExpiredLoss');
    const calc = document.getElementById('pExpiredLossCalc');
    if (!calc) return;
    calc.style.display = chk?.checked ? 'block' : 'none';
    if (chk?.checked) this.updateFormExpiredLossCalc();
  },

  updateFormExpiredLossCalc() {
    const qty = parseInt(document.getElementById('pQuantity')?.value) || 0;
    const cost = parseFloat(document.getElementById('pPurchasePrice')?.value) || 0;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('pLossQtySpan', qty);
    set('pLossPriceSpan', Utils.currency(cost));
    set('pLossTotalSpan', Utils.currency(qty * cost));
  },

  async showExpiredLossModal(productId) {
    let p = this.products.find(x => Number(x.id) === Number(productId));
    if (!p) {
      try { p = await window.api.inventory.getProduct({ id: productId }); } catch (e) { /* handled below */ }
    }
    if (!p) return Toast.error(t('inv_product_not_found'));

    const curQty = p.quantity || 0;
    if (curQty <= 0) return Toast.warning(t('inv_no_quantity_in_stock_for_this'));

    const unit = I18n.trData(p.unit) || t('inv_piece');
    const unitPrice = parseFloat(p.purchase_price) || 0;
    const prodName = (I18n.getLang() === 'fr' && p.name_fr) ? p.name_fr : (p.name_ar || p.name_fr || '');
    this.stockCtx = { id: Number(p.id), curQty, unit };

    Modal.open(
      `${tf('inv_remove_expired_stock_and_record_the', invEsc(prodName))}`,
      `
      <div style="background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.3);padding:14px;border-radius:8px;margin-bottom:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
          <div>
            <strong style="font-size:1.1rem;color:var(--danger)">${invEsc(prodName)}</strong>
            <div style="font-size:0.85rem;color:var(--text-secondary);margin-top:2px">
              ${p.barcode ? `${t('exch_barcode_2')} <code>${invEsc(p.barcode)}</code> | ` : ''}
              ${t('inv_expiry_date')} <strong style="color:var(--danger)">${p.expiry_date ? String(p.expiry_date).slice(0, 10) : '—'}</strong>
            </div>
          </div>
          <span class="badge badge-danger" style="font-size:0.9rem;padding:6px 12px">${t('inv_current_stock')} <strong>${curQty}</strong> ${invEsc(unit)}</span>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group" style="flex:1">
          <label style="font-weight:700;color:var(--danger)">${t('inv_quantity_to_write_off')} *</label>
          <input type="number" class="form-control" id="lossWriteOffQty" value="${curQty}" min="1" max="${curQty}" step="1"
            oninput="InventoryModule.updateLossModalCalc()">
          <small style="color:var(--text-muted)">${tf('inv_maximum', curQty, invEsc(unit))}</small>
        </div>
        <div class="form-group" style="flex:1">
          <label style="font-weight:700">${t('inv_unit_cost')}</label>
          <input type="number" class="form-control" id="lossUnitPrice" value="${unitPrice}" min="0" step="0.01"
            oninput="InventoryModule.updateLossModalCalc()">
        </div>
      </div>

      <div style="background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;padding:14px;margin-bottom:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <span style="font-size:0.9rem;color:var(--text-secondary)">${t('modal_remaining_after_loss')}</span>
          <strong id="lossRemainingQtyPreview">${curQty} ${invEsc(unit)}</strong>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding-top:8px;border-top:1px dashed var(--border)">
          <span style="font-size:1rem;font-weight:700;color:var(--danger)">${t('modal_total_loss_amount')}</span>
          <strong id="lossTotalAmountPreview" style="font-size:1.3rem;color:var(--danger)">${Utils.currency(curQty * unitPrice)}</strong>
        </div>
      </div>

      <div class="form-group" style="margin-bottom:14px">
        <label class="form-check" style="background:rgba(239,68,68,0.06);border:1px solid rgba(239,68,68,0.25);border-radius:6px;padding:10px 12px;cursor:pointer;display:flex;align-items:center;gap:10px">
          <input type="checkbox" id="lossDeductFromCash" checked style="width:18px;height:18px">
          <div style="flex:1">
            <strong style="color:var(--danger)">${t('inv_deduct_the_loss_from_the_cash')}</strong>
            <div style="font-size:0.8rem;color:var(--text-secondary);margin-top:2px">${t('inv_a_withdrawal_for_the_loss_amount')}</div>
          </div>
        </label>
      </div>

      <div class="form-group">
        <label>${t('inv_reason_note')}</label>
        <input type="text" class="form-control" id="lossReason" value="${ta('inv_write_off_of_expired_goods')}">
      </div>`,
      `
      <button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
      <button class="btn btn-danger" onclick="InventoryModule.confirmWriteOffLoss()">${Utils.icon('alert', 15)} ${t('inv_confirm_removal_and_loss')}</button>`,
      'modal-md'
    );
  },

  updateLossModalCalc() {
    const ctx = this.stockCtx;
    if (!ctx) return;
    const qtyInput = document.getElementById('lossWriteOffQty');
    const priceInput = document.getElementById('lossUnitPrice');
    if (!qtyInput || !priceInput) return;

    const writeOff = Math.min(Math.max(0, parseInt(qtyInput.value) || 0), ctx.curQty);
    const unitPrice = parseFloat(priceInput.value) || 0;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('lossRemainingQtyPreview', `${ctx.curQty - writeOff} ${ctx.unit}`);
    set('lossTotalAmountPreview', Utils.currency(writeOff * unitPrice));
  },

  async confirmWriteOffLoss() {
    const ctx = this.stockCtx;
    if (!ctx) return;
    const writeOffQty = parseInt(document.getElementById('lossWriteOffQty')?.value) || 0;
    if (writeOffQty <= 0) return Toast.error(t('inv_enter_a_valid_quantity_greater_than_2'));

    try {
      Loading.show();
      const res = await window.api.inventory.writeOffExpiredStock({
        id: ctx.id,
        quantity: writeOffQty,
        unit_price: parseFloat(document.getElementById('lossUnitPrice')?.value) || 0,
        deduct_from_cash: !!document.getElementById('lossDeductFromCash')?.checked,
        reason: document.getElementById('lossReason')?.value.trim() || 'إتلاف بضاعة منتهية الصلاحية'
      });
      Loading.hide();
      Modal.close();
      Toast.success(res.cash_deducted
        ? `${tf('inv_removed_piece_s_and_deducted_from', res.written_off_quantity, Utils.currency(res.total_loss))}`
        : `${tf('inv_removed_piece_s_and_recorded_them', res.written_off_quantity)}`);
      await this.load();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('inv_could_not_remove_the_stock_as'));
    }
  },

  // ---------- Product form save ----------

  async autoBarcode() {
    try {
      const bc = document.getElementById('pBarcode');
      if (bc) {
        bc.value = await window.api.inventory.generateBarcode();
        this.onProductIdentityChange();
      }
    } catch (e) {
      Toast.error(e.message || t('inv_could_not_generate_a_barcode'));
    }
  },

  async saveProduct(id) {
    const expiryVal = document.getElementById('pExpiry')?.value || null;
    const days = expiryVal ? invDaysUntil(expiryVal) : null;
    const isExpired = days !== null && days < 0;
    const isExpiringSoon = days !== null && !isExpired && days <= (parseInt(this.expiringDays) || 30);

    const data = {
      name_ar: document.getElementById('pNameAr').value.trim(),
      name_fr: document.getElementById('pNameFr').value.trim(),
      barcode: document.getElementById('pBarcode').value.trim() || null,
      category_id: document.getElementById('pCategory').value || null,
      supplier_id: document.getElementById('pSupplier')?.value || null,
      purchase_price: parseFloat(document.getElementById('pPurchasePrice').value) || 0,
      selling_price: parseFloat(document.getElementById('pSellingPrice').value) || 0,
      quantity: parseInt(document.getElementById('pQuantity').value) || 0,
      min_quantity: parseInt(document.getElementById('pMinQty').value) || 5,
      unit: document.getElementById('pUnit').value.trim() || 'قطعة',
      expiry_date: expiryVal,
      is_spare_part: document.getElementById('pSparePart').checked ? 1 : 0,
      is_used: document.getElementById('pIsUsed').checked ? 1 : 0,
      description: document.getElementById('pDesc').value.trim(),
      pieces_per_carton: Math.max(1, parseInt(document.getElementById('pfPpc')?.value) || 1),
      cartons_per_pallet: Math.max(1, parseInt(document.getElementById('pfCpp')?.value) || 1)
    };

    if (!data.name_ar) return Toast.error(t('required'));

    // Duplicate check for new products
    if (!id) {
      const existing = this.products.find(p =>
        (data.barcode && p.barcode && String(p.barcode).trim() === data.barcode) ||
        (p.name_ar && p.name_ar.trim().toLowerCase() === data.name_ar.toLowerCase()));

      if (existing) {
        const curQty = existing.quantity || 0;
        const addQty = data.quantity || 0;
        const unit = I18n.trData(data.unit || existing.unit) || t('inv_piece');
        Modal.open(
          t('inv_this_product_is_already_in_stock_2'),
          `
          <div style="text-align:center;margin-bottom:14px">
            <div style="margin-bottom:6px;display:flex;justify-content:center;color:var(--primary)">${Utils.icon('box', 40, 1.8)}</div>
            <h3 style="margin-bottom:4px">${invEsc(existing.name_ar)}</h3>
            <p style="color:var(--text-secondary);font-size:0.88rem">${t('inv_you_can_add_the_new_quantity')}</p>
          </div>
          <div style="background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;padding:14px">
            <div style="display:flex;justify-content:space-between;margin-bottom:8px"><span>${t('inv_current_stock')}</span><strong>${curQty} ${invEsc(unit)}</strong></div>
            <div style="display:flex;justify-content:space-between;margin-bottom:8px;color:var(--success)"><span>${t('inv_quantity_to_add')}</span><strong>+${addQty} ${invEsc(unit)}</strong></div>
            <hr style="border:none;border-top:1px solid var(--border);margin:8px 0">
            <div style="display:flex;justify-content:space-between;font-size:1.1rem"><span>${t('inv_stock_after_adding')}</span><strong style="color:var(--primary)">${curQty + addQty} ${invEsc(unit)}</strong></div>
          </div>`,
          `
          <button class="btn btn-secondary" onclick="Modal.close()">${t('back')}</button>
          <button class="btn btn-outline" id="dupEditBtn">${t('inv_open_to_edit')}</button>
          <button class="btn btn-success" id="dupConfirmBtn">${t('inv_yes_add_to_stock')}</button>`,
          'modal-md'
        );

        document.getElementById('dupEditBtn').onclick = () => { Modal.close(); this.editProduct(existing.id); };
        document.getElementById('dupConfirmBtn').onclick = async () => {
          try {
            Loading.show();
            const res = await window.api.inventory.addStock({
              id: existing.id,
              quantity: addQty > 0 ? addQty : 1,
              purchase_price: data.purchase_price > 0 ? data.purchase_price : existing.purchase_price,
              selling_price: data.selling_price > 0 ? data.selling_price : existing.selling_price,
              expiry_date: data.expiry_date || existing.expiry_date,
              supplier_id: data.supplier_id || existing.supplier_id || null,
              pieces_per_carton: data.pieces_per_carton,
              cartons_per_pallet: data.cartons_per_pallet,
              reason: 'إضافة كمية للمخزون (منتج مسبق)'
            });
            Loading.hide();
            Modal.close();
            Toast.success(`${tf('inv_added_to_stock_total_stock', addQty, unit, res.new_quantity)}`);
            await this.load();
          } catch (e) {
            Loading.hide();
            Toast.error(e.message || t('inv_could_not_add'));
          }
        };
        return;
      }
    }

    const deductLoss = isExpired && !!document.getElementById('pDeductExpiredLoss')?.checked && data.quantity > 0;

    const doSave = async () => {
      try {
        Loading.show();
        let res;
        if (id) res = await window.api.inventory.updateProduct({ id, ...data });
        else res = await window.api.inventory.addProduct(data);

        const targetId = id || res?.id;
        let lossResult = null;
        if (deductLoss && targetId) {
          lossResult = await window.api.inventory.writeOffExpiredStock({
            id: targetId,
            quantity: data.quantity,
            unit_price: data.purchase_price,
            deduct_from_cash: true,
            reason: `إنقاص كخسارة لمنتج منتهي الصلاحية (${data.name_ar})`
          });
        }
        Loading.hide();
        Modal.close();

        if (lossResult?.cash_deducted) {
          Toast.success(`${tf('inv_removed_piece_s_and_deducted_from_2', lossResult.written_off_quantity, Utils.currency(lossResult.total_loss))}`);
        } else if (isExpired) {
          Toast.warning(t('inv_warning_the_product_was_saved_although'));
        } else if (isExpiringSoon) {
          Toast.warning(`${tf('inv_warning_this_product_expires_soon_day', days)})`);
        } else {
          Toast.success(t('product_saved', 'تم حفظ المنتج'));
        }
        await this.load();
      } catch (e) {
        Loading.hide();
        Toast.error(e.message || t('error'));
      }
    };

    if (isExpired) {
      const msg = deductLoss
        ? `${tf('inv_the_product_will_be_saved_its', data.quantity, data.unit, Utils.currency(data.quantity * data.purchase_price))}`
        : t('confirm_expired_product');
      Modal.confirm(msg, doSave);
    } else {
      await doSave();
    }
  },

  deleteProduct(id) {
    Modal.confirm(t('confirmDelete'), async () => {
      try {
        const res = await window.api.inventory.deleteProduct({ id });
        Toast.success(res?.deactivated ? t('inv_this_product_has_movements_so_it') : t('product_deleted'));
        await this.load();
      } catch (e) {
        Toast.error(e.message || t('error'));
      }
    });
  },

  // ---------- Barcode labels ----------

  showBarcode(id) {
    const p = this.products.find(x => Number(x.id) === Number(id));
    if (!p) return;
    const barcode = p.barcode || String(p.id).padStart(12, '0');

    Modal.open(
      `${t('print_barcode')} - ${invEsc(p.name_ar)}`,
      `
      <div style="display:flex;flex-direction:column;align-items:center;gap:20px;padding:20px">
        <div class="barcode-preview">
          <div class="barcode-product-name">${invEsc(p.name_ar)}</div>
          <svg id="barcodeSVG"></svg>
          <div class="barcode-price">${Utils.currency(p.selling_price)}</div>
        </div>
        <div style="display:flex;gap:10px;align-items:center">
          <label style="font-size:0.85rem">${t('inv_print_quantity')}</label>
          <input type="number" id="barcodeQty" value="1" min="1" max="100" class="form-control" style="width:80px">
        </div>
      </div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('close')}</button>
       <button class="btn btn-primary" onclick="InventoryModule.printBarcodeLabel(${Number(p.id)})">${Utils.icon('print', 15)} ${t('print_barcode')}</button>`
    );
    setTimeout(() => this.generateBarcodeSVG('barcodeSVG', barcode), 100);
  },

  generateBarcodeSVG(svgId, barcode) {
    const svg = document.getElementById(svgId);
    if (!svg || typeof JsBarcode === 'undefined') return;
    try {
      JsBarcode(svg, String(barcode), { format: 'CODE128', width: 1.6, height: 50, displayValue: true, fontSize: 12, margin: 4 });
    } catch (e) {
      console.error('Barcode render failed:', e);
    }
  },

  printBarcodeLabel(productId) {
    const p = this.products.find(x => Number(x.id) === Number(productId));
    if (!p) return;
    const qty = Math.min(100, parseInt(document.getElementById('barcodeQty')?.value) || 1);
    const barcode = p.barcode || String(p.id).padStart(12, '0');

    const label = `
      <div style="text-align:center;padding:4px;border:1px dashed #ccc;margin:2px;display:inline-block">
        <div style="font-size:10px;font-weight:bold">${invEsc(p.name_ar)}</div>
        <svg class="bc"></svg>
        <div style="font-size:11px;font-weight:bold">${Utils.currency(p.selling_price)}</div>
      </div>`;

    const labelHtml = `<html dir="${I18n.dir()}"><head><meta charset="UTF-8">
      <style>@page{margin:3mm;} body{margin:0;padding:4px;}</style></head>
      <body>${Array(qty).fill(label).join('')}
      <script src="${new URL('../lib/JsBarcode.all.min.js', location.href).href}"></script>
      <script>
        document.querySelectorAll('.bc').forEach(s =>
          JsBarcode(s, ${JSON.stringify(String(barcode))}, { format: 'CODE128', width: 1.6, height: 40, fontSize: 11 }));
      </script></body></html>`;

    if (Utils.printHTML) { Utils.printHTML(labelHtml); return; }

    const win = window.open('', '_blank');
    if (!win) return Toast.error(t('inv_could_not_open_the_print_window'));
    win.document.write(labelHtml.replace('</body>', '<script>window.onload=()=>window.print();</script></body>'));
    win.document.close();
  },

  // ---------- Import / categories ----------

  // Excel import with preview, per-cell validation, fixes, duplicate protection and a summary
  importExcel() {
    ExcelImport.open({
      title: t('xi_title'),
      intro: t('xi_intro'),
      steps: [
        [t('rpi_step1'), t('xi_step1_d')],
        [t('rpi_step2'), t('rpi_step2_d')],
        [t('rpi_step3'), t('xi_step3_d')]
      ],
      note: t('xi_note'),
      templateName: 'products-import-template.xlsx',
      api: {
        template: (d) => window.api.inventory.exportTemplate(d),
        preview: (d) => window.api.inventory.importPreview(d),
        validate: (d) => window.api.inventory.importValidate(d),
        commit: (d) => window.api.inventory.importCommit(d)
      },
      tableFields: ['barcode', 'name_ar', 'category', 'purchase_price', 'selling_price', 'quantity', 'unit', 'expiry_date'],
      requiredFields: ['name_ar'],
      fieldLabel: (f) => t('xi_f_' + f, f),
      onDone: () => this.load()
    });
  },

  async showCategories() {
    const cats = await window.api.inventory.getCategories();
    const listHTML = cats.map(c => `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:10px;border:1px solid var(--border);border-radius:8px;margin-bottom:8px">
        <div style="display:flex;align-items:center;gap:10px">
          <span style="display:inline-flex;align-items:center;color:var(--primary)">${c.icon ? invEsc(c.icon) : Utils.icon('folder', 22)}</span>
          <div>
            <div style="font-weight:700">${invEsc(Utils.getCategoryName(c))}</div>
            <div style="font-size:0.78rem;color:var(--text-muted);display:flex;gap:8px;flex-wrap:wrap">
              <span><strong>AR:</strong> ${invEsc(c.name_ar || '—')}</span>
              <span><strong>FR:</strong> ${invEsc(c.name_fr || '—')}</span>
              <span><strong>EN:</strong> ${invEsc(c.name_en || '—')}</span>
            </div>
          </div>
        </div>
        <button class="btn btn-sm btn-danger" onclick="InventoryModule.deleteCategory(${Number(c.id)})">${Utils.icon('delete', 14)}</button>
      </div>`).join('');

    Modal.open(
      t('inv_manage_categories'),
      `
      <div style="margin-bottom:16px;padding:16px;background:var(--bg-secondary);border-radius:8px">
        <div class="form-row">
          <div class="form-group"><label>${t('inv_category_name_arabic')} *</label><input class="form-control" id="catNameAr" placeholder="${ta('inv_e_g')}"></div>
          <div class="form-group"><label>Nom (FR)</label><input class="form-control" id="catNameFr" placeholder="Ex: Smartphones"></div>
          <div class="form-group"><label>Name (EN)</label><input class="form-control" id="catNameEn" placeholder="Ex: Smartphones"></div>
          <div class="form-group"><label>${t('inv_icon')}</label><input class="form-control" id="catIcon" placeholder="${ta('inv_optional')}"></div>
        </div>
        <button class="btn btn-primary btn-sm" onclick="InventoryModule.addCategory()">+ ${t('inv_add_category')}</button>
      </div>
      <div id="catList">${listHTML || `<div class="empty-state"><div class="empty-subtitle">${t('inv_no_categories')}</div></div>`}</div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('close')}</button>`,
      'modal-lg'
    );
  },

  async addCategory() {
    const data = {
      name_ar: document.getElementById('catNameAr').value.trim(),
      name_fr: document.getElementById('catNameFr').value.trim(),
      name_en: document.getElementById('catNameEn').value.trim(),
      icon: document.getElementById('catIcon').value.trim() || ''
    };
    if (!data.name_ar) return Toast.error(t('required'));
    try {
      await window.api.inventory.addCategory(data);
      Toast.success(t('inv_category_saved'));
      await this.loadCategories();
      this.showCategories();
    } catch (e) {
      Toast.error(e.message);
    }
  },

  deleteCategory(id) {
    Modal.confirm(t('confirmDelete'), async () => {
      try {
        await window.api.inventory.deleteCategory({ id });
        Toast.success(t('cust_deleted'));
        await this.loadCategories();
        this.showCategories();
      } catch (e) {
        Toast.error(e.message || t('error'));
      }
    });
  },

  showMovements(initialBarcode = '') {
    App.navigate('inventory_movements', { barcode: initialBarcode || '' });
  },

  // ---------- Invoice & QR scanner ----------

  playScanBeep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.value = 0.25;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      setTimeout(() => { osc.stop(); ctx.close(); }, 180);
    } catch (e) { /* audio is optional */ }
  },

  async showInvoiceScannerModal(preselectedSupplierId = null) {
    if (!this.suppliers?.length) await this.loadSuppliers();
    const supOptions = this.suppliers.map(s =>
      `<option value="${s.id}" ${String(preselectedSupplierId) === String(s.id) ? 'selected' : ''}>${invEsc(s.company_name || s.name || `${tf('inv_supplier', s.id)}`)}</option>`).join('');

    Modal.open(
      t('inv_add_products_by_scanning_an_invoice'),
      `
      <div style="display:flex;flex-direction:column;gap:14px">
        <div style="background:var(--bg-secondary);padding:14px;border-radius:8px;border:1px solid var(--border)">
          <div class="form-row" style="margin:0">
            <div class="form-group" style="margin:0;flex:1">
              <label style="font-weight:700">${t('inv_supplier_optional')}</label>
              <select class="form-control" id="scanSupplierSelect"><option value="">-- ${t('inv_no_supplier')} --</option>${supOptions}</select>
            </div>
            <div class="form-group" style="margin:0;flex:1">
              <label style="font-weight:700">${t('inv_invoice_no_optional')}</label>
              <input type="text" class="form-control" id="scanInvoiceNumber" placeholder="${ta('inv_e_g_inv_2026_001')}">
            </div>
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;background:var(--bg-secondary);padding:10px 14px;border-radius:8px;border:1px solid var(--border);font-size:0.85rem">
          <div style="display:flex;align-items:center;gap:8px">
            <span style="font-size:1.2rem">✨</span>
            <div>
              <div style="font-weight:700">${t('inv_ai_engine_google_gemini_ai')}</div>
              <div id="geminiKeyStatus" style="font-size:0.78rem;color:var(--text-muted);font-weight:700">
                ${t('inv_checking')}
              </div>
            </div>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="btnGeminiKeyInv" onclick="InventoryModule.openGeminiKeyModal()" style="padding:4px 10px;font-size:0.8rem;cursor:pointer">
            ${t('inv_edit_key')}
          </button>
        </div>

        <div class="tabs" style="margin:0">
          <button type="button" class="tab-btn active" id="tabBtnCamera" onclick="InventoryModule.switchScanTab('camera')">${t('inv_live_camera_photo_qr_scan')}</button>
          <button type="button" class="tab-btn" id="tabBtnFile" onclick="InventoryModule.switchScanTab('file')">${t('inv_upload_an_image')}</button>
        </div>

        <div id="scanCameraSection" style="display:flex;flex-direction:column;gap:10px">
          <div style="position:relative;background:#0f172a;border-radius:8px;overflow:hidden;border:2px solid var(--border);text-align:center;min-height:220px;display:flex;align-items:center;justify-content:center">
            <video id="scanVideo" autoplay playsinline muted style="width:100%;max-height:260px;object-fit:cover;display:none"></video>
            <canvas id="scanHiddenCanvas" style="display:none"></canvas>
            <div id="cameraPlaceholder" style="color:var(--text-muted);padding:30px 16px">
              <div style="display:flex;justify-content:center;margin-bottom:8px;color:var(--primary)">${Utils.icon('camera', 40)}</div>
              <div>${t('inv_click')} "${t('inv_start_camera')}" ${t('inv_to_begin')}</div>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between">
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="btn btn-secondary btn-sm" id="btnToggleCam" onclick="InventoryModule.toggleWebcam()">${t('inv_start_camera')}</button>
              <button type="button" class="btn btn-primary btn-sm" id="btnCapturePhoto" onclick="InventoryModule.capturePhotoForOCR()" disabled>${t('inv_capture_the_invoice_ocr')}</button>
              <button type="button" class="btn btn-outline btn-sm" id="btnLiveQR" onclick="InventoryModule.toggleLiveQRScanning()" disabled style="color:var(--success);border-color:var(--success)">${t('inv_auto_qr_scan')}</button>
            </div>
            <div id="scanCamStatus" style="font-size:0.82rem;color:var(--text-secondary)">${t('inv_camera_off')}</div>
          </div>
        </div>

        <div id="scanFileSection" style="display:none;flex-direction:column;gap:10px">
          <div style="border:2px dashed var(--border);border-radius:8px;padding:24px;text-align:center;cursor:pointer;background:var(--bg-secondary)"
            onclick="document.getElementById('scanFileInput').click()"
            ondragover="event.preventDefault();this.style.borderColor='var(--primary)'"
            ondragleave="this.style.borderColor='var(--border)'"
            ondrop="event.preventDefault();this.style.borderColor='var(--border)';InventoryModule.onFileDrop(event)">
            <input type="file" id="scanFileInput" accept="image/*" style="display:none" onchange="InventoryModule.onFileInputChange(this)">
            <div style="display:flex;justify-content:center;margin-bottom:6px;color:var(--primary)">${Utils.icon('fileText', 40)}</div>
            <strong>${t('inv_click_to_choose_the_invoice_or')}</strong>
            <p style="font-size:0.82rem;color:var(--text-muted);margin:4px 0 0">JPG, PNG, WEBP, BMP — ${t('inv_you_can_also_drag_and_drop')}</p>
          </div>
          <div id="scanFilePreviewWrap" style="display:none;text-align:center;background:var(--bg-secondary);padding:10px;border-radius:8px;border:1px solid var(--border)">
            <img id="scanFileImg" style="max-height:220px;max-width:100%;border-radius:6px;object-fit:contain">
            <div style="margin-top:8px">
              <button type="button" class="btn btn-primary btn-sm" onclick="InventoryModule.processCurrentImage()">${t('inv_extract_products_from_the_image')}</button>
            </div>
          </div>
        </div>

        <div id="scanLoadingBox" style="display:none;padding:12px;background:rgba(59,130,246,0.1);border:1px solid var(--primary);border-radius:8px;text-align:center">
          <div class="loading-spinner" style="margin:0 auto 8px"></div>
          <div id="scanLoadingText" style="font-weight:700;color:var(--primary);font-size:0.9rem">${t('inv_processing')}</div>
          <div id="scanLoadingSub" style="font-size:0.8rem;color:var(--text-secondary);margin-top:2px"></div>
        </div>

        <div id="scannedProductsSection" style="display:none;margin-top:14px">
          <div class="scanned-table-card">
            <div class="scanned-toolbar">
              <div class="title">${t('inv_extracted_products')} (<span id="count">0</span>)</div>

              <label class="field">
                ${t('inv_margin')}:
                <input id="margin" type="number" value="20" min="0" step="0.5" class="form-control" style="width:85px">
              </label>

              <button type="button" class="btn btn-primary btn-sm" id="applyBtn" onclick="InventoryModule.applyScanMargin()">${t('inv_calculate_selling_price')}</button>
              <button type="button" class="btn btn-outline btn-sm" id="addRowBtn" onclick="InventoryModule.addManualScannedRow()">+ ${t('inv_add_a_line')}</button>

            </div>

            <div class="scanned-table-wrap" style="max-height:340px;overflow-y:auto">
              <table style="width:100%;border-collapse:collapse;min-width:750px">
                <thead>
                  <tr style="background:var(--bg-secondary);position:sticky;top:0;z-index:2">
                    <th style="padding:10px 8px;border-bottom:1px solid var(--border);text-align:${I18n.start()}">${t('product_name')} *</th>
                    <th style="padding:10px 8px;border-bottom:1px solid var(--border);text-align:right;width:150px">${t('inv_barcode_code')}</th>
                    <th class="center" style="padding:10px 8px;border-bottom:1px solid var(--border);text-align:center;width:75px">${t('quantity')}</th>
                    <th class="center" style="padding:10px 8px;border-bottom:1px solid var(--border);text-align:center;width:60px">${t('inv_generate')}</th>
                    <th style="padding:10px 8px;border-bottom:1px solid var(--border);text-align:right;width:130px">${t('inv_purchase_price')}</th>
                    <th style="padding:10px 8px;border-bottom:1px solid var(--border);text-align:right;width:130px">${t('th_selling_price')}</th>
                    <th class="center" style="padding:10px 8px;border-bottom:1px solid var(--border);text-align:center;width:55px">${t('delete')}</th>
                  </tr>
                </thead>
                <tbody id="rows"></tbody>
              </table>
            </div>

            <div class="scanned-footer">
              <span>${t('inv_total_cost')} <strong id="totalBuy">0.00</strong></span>
              <span>${t('inv_total_sales')} <strong id="totalSell">0.00</strong></span>
              <span>${t('inv_expected_profit')} <strong id="totalProfit" style="color:var(--success)">0.00</strong></span>
            </div>
            <div class="scanned-hint">
              ${t('inv_names_that_look_garbled_only_symbols')}
            </div>
          </div>
        </div>
      </div>`,
      `
      <button class="btn btn-secondary" onclick="InventoryModule.closeInvoiceModal()">${t('cancel')}</button>
      <button class="btn btn-success" id="btnSaveScannedImport" onclick="InventoryModule.saveScannedInvoice()" disabled>${t('inv_import_and_save_products_to_stock')}</button>`,
      'modal-xl'
    );

    this.scanState.items = [];
    this.currentBase64Image = null;

    // Update Gemini key status display
    const geminiKey = localStorage.getItem('gemini_api_key') || '';
    const st = document.getElementById('geminiKeyStatus');
    const btn = document.getElementById('btnGeminiKeyInv');
   
    if (st) {
  if (geminiKey) {
    st.textContent = t('inv_key_saved_it_will_be_checked');
    st.style.color = 'var(--success)';
  } else {
    st.textContent = t('inv_no_key_tesseract_ocr_will_be');
    st.style.color = 'var(--text-muted)';
  }
}

if (btn) {
  btn.textContent = geminiKey ? t('inv_edit_key') : t('inv_enter_gemini_key');
}
  },

  closeInvoiceModal() {
    this.stopWebcam();
    Modal.close();
  },

  openGeminiKeyModal() {
    const current = localStorage.getItem('gemini_api_key') || '';
    const old = document.getElementById('invGeminiKeyOverlay');
    if (old) old.remove();

    const overlay = document.createElement('div');
    overlay.id = 'invGeminiKeyOverlay';
    overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:999999;display:flex;align-items:center;justify-content:center;direction:rtl;backdrop-filter:blur(2px)';
    overlay.innerHTML = `
      <div style="background:var(--bg-surface,#1e293b);border:1px solid var(--border,#334155);border-radius:12px;padding:22px;width:90%;max-width:480px;box-shadow:0 25px 50px -12px rgba(0,0,0,0.7);color:var(--text-primary,#f8fafc)">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;border-bottom:1px solid var(--border,#334155);padding-bottom:10px">
          <div style="display:flex;align-items:center;gap:8px;font-weight:800;font-size:1.05rem">
            <span style="font-size:1.3rem">✨</span>
            <span>${t('inv_ai_key_google_gemini_ai')}</span>
          </div>
          <button type="button" onclick="document.getElementById('invGeminiKeyOverlay')?.remove()" style="background:transparent;border:none;color:var(--text-muted);font-size:1.3rem;cursor:pointer;line-height:1">&times;</button>
        </div>
        <p style="font-size:0.82rem;color:var(--text-secondary,#94a3b8);line-height:1.5;margin:0 0 14px">
          ${t('inv_a_google_gemini_key_lets_the')}
          <br><br>
          <strong>${t('inv_use_a_gemini_key_from_google')}</strong><br>
          ${t('inv_get_a_free_key_at')} <a href="#" onclick="window.api?.system?.openExternal('https://aistudio.google.com/apikey');return false" style="color:var(--primary);text-decoration:underline">aistudio.google.com/apikey</a>
        </p>
        <div class="form-group" style="margin-bottom:14px">
          <label style="font-size:0.8rem;font-weight:700;display:block;margin-bottom:6px">${t('inv_api_key')}:</label>
          <input
            type="password"
            id="invGeminiKeyInput"
            class="form-control"
            placeholder="${ta('inv_enter_the_gemini_api_key')}"
            autocomplete="off"
            style="width:100%;font-family:monospace;direction:ltr;font-size:0.85rem;padding:8px 10px;box-sizing:border-box"
          >
          <small id="invGeminiKeyValidation" style="display:block;margin-top:4px;font-size:0.78rem;color:var(--text-muted)"></small>
        </div>
        <div style="display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-top:16px">
          <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('invGeminiKeyOverlay')?.remove()">${t('cancel')}</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="InventoryModule.saveGeminiApiKeyFromModal()" style="font-weight:700">${t('inv_save_and_enable')}</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    setTimeout(() => {
      const inp = document.getElementById('invGeminiKeyInput');
      const hint = document.getElementById('invGeminiKeyValidation');

      if (!inp) return;

      inp.value = current;
      inp.focus();

      inp.addEventListener('input', () => {
        if (!hint) return;

        hint.textContent = inp.value.trim()
          ? t('inv_the_key_will_be_checked_when')
          : '';

        hint.style.color = 'var(--text-muted)';
      });
    }, 100);
  },

  useDefaultGeminiKey() {
    // No default key — user must provide their own
    Toast.info(t('inv_get_a_free_gemini_api_key'));
  },

  async saveGeminiApiKeyFromModal() {
    const inp = document.getElementById('invGeminiKeyInput');
    const key = inp ? inp.value.trim() : '';

    try {
      await window.api.settings.set({
        key: 'gemini_api_key',
        value: key
      });

      if (key) {
        localStorage.setItem('gemini_api_key', key);
        Toast.success(t('inv_key_saved_it_will_be_checked_2'));
      } else {
        localStorage.removeItem('gemini_api_key');
        Toast.info(t('inv_key_removed_tesseract_ocr_will_be'));
      }

      document.getElementById('invGeminiKeyOverlay')?.remove();

      const st = document.getElementById('geminiKeyStatus');
      const btn = document.getElementById('btnGeminiKeyInv');

      if (st) {
        st.textContent = key
          ? t('inv_key_saved_it_will_be_checked')
          : t('inv_no_key_tesseract_ocr_will_be');

        st.style.color = key ? 'var(--success)' : 'var(--text-muted)';
      }

      if (btn) {
        btn.textContent = key ? t('inv_edit_key') : t('inv_enter_gemini_key');
      }
    } catch (err) {
      Toast.error(tf('inv_could_not_save_the_key', (err.message || t('inv_unknown_error'))));
    }
  },

  promptGeminiApiKey() {
    this.openGeminiKeyModal();
  },

  switchScanTab(tab) {
    const isCam = tab === 'camera';
    document.getElementById('tabBtnCamera')?.classList.toggle('active', isCam);
    document.getElementById('tabBtnFile')?.classList.toggle('active', !isCam);
    const camSec = document.getElementById('scanCameraSection');
    const fileSec = document.getElementById('scanFileSection');
    if (camSec) camSec.style.display = isCam ? 'flex' : 'none';
    if (fileSec) fileSec.style.display = isCam ? 'none' : 'flex';
    if (!isCam) this.stopWebcam();
  },

  async toggleWebcam() {
    if (this.scanState.stream) this.stopWebcam();
    else await this.startWebcam();
  },

  async startWebcam() {
    const video = document.getElementById('scanVideo');
    const status = document.getElementById('scanCamStatus');
    try {
      if (status) status.textContent = t('inv_connecting_to_the_camera');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
      this.scanState.stream = stream;
      if (video) { video.srcObject = stream; video.style.display = 'block'; }
      document.getElementById('cameraPlaceholder')?.style.setProperty('display', 'none');
      const toggle = document.getElementById('btnToggleCam');
      if (toggle) toggle.textContent = t('inv_stop_camera');
      document.getElementById('btnCapturePhoto').disabled = false;
      document.getElementById('btnLiveQR').disabled = false;
      if (status) status.textContent = t('inv_camera_on');

      // Stop the camera automatically if the modal was closed another way (X, backdrop, Esc)
      clearInterval(this.scanState.watchdog);
      this.scanState.watchdog = setInterval(() => {
        if (!document.getElementById('scanVideo')) this.stopWebcam();
      }, 1000);
    } catch (err) {
      console.error('Camera access error:', err);
      if (status) status.textContent = t('inv_could_not_access_the_camera');
      Toast.error(t('inv_could_not_start_the_camera_check'));
    }
  },

  stopWebcam() {
    if (this.scanState.qrAnimId) cancelAnimationFrame(this.scanState.qrAnimId);
    clearInterval(this.scanState.watchdog);
    this.scanState.qrAnimId = null;
    this.scanState.watchdog = null;
    this.scanState.isLiveQR = false;

    if (this.scanState.stream) {
      this.scanState.stream.getTracks().forEach(track => track.stop());
      this.scanState.stream = null;
    }

    const video = document.getElementById('scanVideo');
    if (video) { video.srcObject = null; video.style.display = 'none'; }
    const placeholder = document.getElementById('cameraPlaceholder');
    if (placeholder) placeholder.style.display = 'block';
    const toggle = document.getElementById('btnToggleCam');
    if (toggle) toggle.textContent = t('inv_start_camera');
    const capture = document.getElementById('btnCapturePhoto');
    if (capture) capture.disabled = true;
    const live = document.getElementById('btnLiveQR');
    if (live) { live.disabled = true; live.textContent = t('inv_auto_qr_scan'); }
    const status = document.getElementById('scanCamStatus');
    if (status) status.textContent = t('inv_camera_off');
  },

  toggleLiveQRScanning() {
    if (!this.scanState.stream) return;
    const btn = document.getElementById('btnLiveQR');
    const status = document.getElementById('scanCamStatus');

    if (!this.scanState.isLiveQR) {
      this.scanState.isLiveQR = true;
      if (btn) btn.textContent = t('inv_stop_qr_scan');
      if (status) status.textContent = t('inv_scanning_the_qr_code_in_front');
      this.runLiveQRLoop();
    } else {
      this.scanState.isLiveQR = false;
      if (btn) btn.textContent = t('inv_auto_qr_scan');
      if (status) status.textContent = t('inv_camera_on');
      if (this.scanState.qrAnimId) cancelAnimationFrame(this.scanState.qrAnimId);
      this.scanState.qrAnimId = null;
    }
  },

  async runLiveQRLoop() {
    const video = document.getElementById('scanVideo');
    const canvas = document.getElementById('scanHiddenCanvas');
    if (!video || !canvas || !this.scanState.isLiveQR) return;

    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

      try {
        const qr = await window.api.inventory.decodeQR({ data: imgData.data, width: canvas.width, height: canvas.height });
        if (qr?.data) {
          this.playScanBeep();
          this.toggleLiveQRScanning();
          Toast.success(t('inv_qr_code_found'));
          this.handleDecodedQRData(qr.data);
          return;
        }
      } catch (e) {
        console.error('decodeQR error:', e);
      }
    }
    this.scanState.qrAnimId = requestAnimationFrame(() => this.runLiveQRLoop());
  },

  capturePhotoForOCR() {
    const video = document.getElementById('scanVideo');
    const canvas = document.getElementById('scanHiddenCanvas');
    if (!video || !canvas || !video.videoWidth) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    this.processImageBlobOrBase64(canvas.toDataURL('image/jpeg', 0.92));
  },

  onFileInputChange(input) {
    if (input.files?.[0]) this.handleFileSelected(input.files[0]);
  },

  onFileDrop(event) {
    if (event.dataTransfer.files?.[0]) this.handleFileSelected(event.dataTransfer.files[0]);
  },

  handleFileSelected(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      this.currentBase64Image = e.target.result;
      const wrap = document.getElementById('scanFilePreviewWrap');
      const img = document.getElementById('scanFileImg');
      if (img && wrap) { img.src = this.currentBase64Image; wrap.style.display = 'block'; }
      // Processing starts only when the user presses the button, so it doesn't run twice
    };
    reader.readAsDataURL(file);
  },

  processCurrentImage() {
    if (this.currentBase64Image) this.processImageBlobOrBase64(this.currentBase64Image);
  },

  /**
   * preprocessForOCR: improves Tesseract accuracy on invoices that contain
   * product photo thumbnails (like Maison Déco invoices).
   *
   * Steps:
   *  1. Upscale to at least 2000 px wide (Tesseract reads larger text better).
   *  2. Convert to grayscale.
   *  3. Apply contrast stretch (stretch histogram to [0-255]).
   *  4. White-out any pixel that was originally "colorful" (high saturation)
   *     — these are product photos, not invoice text.
   *
   * Returns a new base64 PNG data-URL.
   */
  async preprocessForOCR(dataUrl) {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = dataUrl; });

    // Upscale for better OCR (target ≥ 2000px wide)
    const scale = img.width < 2000 ? Math.ceil(2000 / img.width) : 1;
    const W = img.width * scale;
    const H = img.height * scale;

    const src = document.createElement('canvas');
    src.width = W; src.height = H;
    const sCtx = src.getContext('2d');
    sCtx.drawImage(img, 0, 0, W, H);
    const data = sCtx.getImageData(0, 0, W, H);
    const d = data.data;

    // --- Pass 1: convert to gray; identify colorful pixels (photos) ---
    const gray = new Uint8Array(W * H);
    const isPhoto = new Uint8Array(W * H); // 1 = likely a product photo pixel

    for (let i = 0; i < W * H; i++) {
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      gray[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);

      // Saturation heuristic: max-min > 40 → colorful → photo
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      isPhoto[i] = (max - min) > 40 ? 1 : 0;
    }

    // --- Pass 2: contrast stretch on gray values of non-photo pixels ---
    let lo = 255, hi = 0;
    for (let i = 0; i < W * H; i++) {
      if (!isPhoto[i]) { if (gray[i] < lo) lo = gray[i]; if (gray[i] > hi) hi = gray[i]; }
    }
    const range = hi - lo || 1;

    // --- Pass 3: write output --- photos → white, text → stretched gray ---
    for (let i = 0; i < W * H; i++) {
      const v = isPhoto[i] ? 255 : Math.round(((gray[i] - lo) / range) * 255);
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
      d[i * 4 + 3] = 255;
    }
    sCtx.putImageData(data, 0, 0);
    return src.toDataURL('image/png'); // PNG is lossless → better for OCR
  },

  async processImageBlobOrBase64(dataUrl) {
    const loadingBox = document.getElementById('scanLoadingBox');
    const setLoading = (text, sub = '') => {
      if (loadingBox) loadingBox.style.display = 'block';
      const tEl = document.getElementById('scanLoadingText');
      const sEl = document.getElementById('scanLoadingSub');
      if (tEl) tEl.textContent = text;
      if (sEl) sEl.textContent = sub;
    };

    try {
      setLoading(t('inv_1_3_looking_for_a_qr'), t('inv_analyzing_the_image'));

      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error(t('inv_could_not_read_the_image')));
        img.src = dataUrl;
      });

      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

      const qr = await window.api.inventory.decodeQR({ data: imgData.data, width: canvas.width, height: canvas.height });
      if (qr?.data) {
        this.playScanBeep();
        if (loadingBox) loadingBox.style.display = 'none';
        Toast.success(t('inv_qr_code_recognized_and_read'));
        this.handleDecodedQRData(qr.data);
        return;
      }

      // ── OCR path ──────────────────────────────────────────────────────────
      setLoading(t('inv_2_3_reading_the_invoice_text'), t('inv_this_may_take_a_few_seconds'));
      const apiKey = localStorage.getItem('gemini_api_key') || '';
      const ocr = await window.api.inventory.scanInvoiceImage({ imageBase64: dataUrl, apiKey });

      let finalOcr = ocr;
      // If not Gemini and result is weak, retry with preprocessed image
      const isGemini = ocr?.engine === 'gemini';
      const needsRetry = !isGemini && (!ocr?.items?.length || ocr.items.some(it => !it.purchase_price || it.needs_review));

      if (needsRetry) {
        try {
          setLoading(t('inv_3_3_processing_the_image_and'), t('inv_improving_contrast_and_readability'));
          const preprocessed = await this.preprocessForOCR(dataUrl);
          const ocr2 = await window.api.inventory.scanInvoiceImage({ imageBase64: preprocessed, apiKey });

          // Pick whichever result has more valid products
          const score = (r) => (r?.items?.length || 0) * 10 +
            (r?.items || []).filter(it => it.purchase_price > 0 && !it.needs_review).length * 3;
          if (score(ocr2) > score(finalOcr)) finalOcr = ocr2;
        } catch (prepErr) {
          console.warn('Preprocessed OCR failed, using original result:', prepErr.message);
        }
      }

      if (loadingBox) loadingBox.style.display = 'none';

      if (finalOcr?.items?.length > 0) {
        this.playScanBeep();
        const badRows = finalOcr.items.filter(it => it.needs_review).length;
        if (badRows > 0) {
          Toast.warning(`${tf('inv_product_s_extracted', finalOcr.items.length)} — ${tf('inv_row_s_need_review_highlighted_in', badRows)}`);
        } else {
          Toast.success(`${tf('inv_extracted_product_s_from_the_invoice', finalOcr.items.length)}`);
        }
        this.renderScannedRows(finalOcr.items);
      } else {
        Toast.warning(t('inv_no_products_could_be_extracted_automatically'));
        this.renderScannedRows([]);
        this.addManualScannedRow();
      }
    } catch (err) {
      if (loadingBox) loadingBox.style.display = 'none';
      console.error('Invoice scanning error:', err);
      Toast.error(tf('inv_could_not_process_the_image', (err.message || '')));
    }
  },

 parseScanPrice(raw, qty = 1) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (raw === null || raw === undefined) return 0;

  const s = String(raw)
    .replace(/\b(DA|DZD|EUR|USD|D\.A)\b/gi, ' ')
    .replace(/(د\.ج|دج|€|\$)/g, ' ')
    .trim();

  // A cell with two numbers (e.g. "900 900" = unit price + line total):
  // the unit price is the number where unit × qty equals the other number.
  const parts = s.match(/\d+(?:[.,]\d+)?/g) || [];
  if (parts.length >= 2) {
    const nums = parts.map(p => parseFloat(p.replace(',', '.')));
    const q = Math.max(1, Number(qty) || 1);
    const unit = nums.find(a => nums.some(b => b !== a && Math.abs(a * q - b) < 0.01));
    if (unit !== undefined) return unit;
  }

  // Single number, or thousands grouping such as "1 200" -> 1200
  const joined = s.replace(/(\d)\s+(?=\d{3}(?!\d))/g, '$1');
  const m = joined.match(/\d+(?:[.,]\d+)?/);
  return m ? parseFloat(m[0].replace(',', '.')) : 0;
},

  handleDecodedQRData(rawString) {
    let items = [];
    let supplierId = null;
    let invoiceNumber = null;
    

    const normalizeItem = (it) => {
      if (!it || typeof it !== 'object') return it;
      const q = parseInt(it.quantity ?? it.qty ?? it.quantite) || 1;
      const pRaw = it.purchase_price ?? it.supply_price ?? it.unit_price ?? it.cost_price ?? it.prix_achat ?? it.prix_unitaire ?? it.pu ?? it['سعر_التوريد'] ?? it['سعر_الشراء'] ?? 0;
      const sRaw = it.selling_price ?? it.sale_price ?? it.retail_price ?? it.prix_vente ?? it.pv ?? it['سعر_البيع'] ?? 0;
      return {
        ...it,
        name_ar: it.name_ar || it.name || it.designation || it.title || '',
        barcode: it.barcode || it.reference || it.code || it.ref || '',
        quantity: q,
        purchase_price: this.parseScanPrice(pRaw, q),
        selling_price: this.parseScanPrice(sRaw, 1),
        description: it.description || it.desc || ''
      };
    };

    try {
      const parsed = JSON.parse(rawString);
      if (Array.isArray(parsed)) items = parsed.map(normalizeItem);
      else if (parsed?.items && Array.isArray(parsed.items)) {
        items = parsed.items.map(normalizeItem);
        supplierId = parsed.supplier_id || null;
        invoiceNumber = parsed.invoice_number || null;
      } else if (parsed && typeof parsed === 'object') items = [normalizeItem(parsed)];
    } catch (e) {
      // Plain text or delimited lines: name, qty, purchase price, selling price, barcode
      items = rawString.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
        const parts = line.split(/[,;\t|]/).map(p => p.trim());
        const q = parseInt(parts[1]) || 1;
        return {
          name_ar: parts[0],
          quantity: q,
          purchase_price: this.parseScanPrice(parts[2], q),
          selling_price: this.parseScanPrice(parts[3], 1),
          barcode: parts[4] || ''
        };
      });
    }

    if (supplierId) {
      const sel = document.getElementById('scanSupplierSelect');
      if (sel) sel.value = supplierId;
    }
    if (invoiceNumber) {
      const inp = document.getElementById('scanInvoiceNumber');
      if (inp) inp.value = invoiceNumber;
    }

    if (items.length > 0) this.renderScannedRows(items);
    else Toast.warning(t('inv_the_qr_content_has_no_valid'));
  },

  // ---------- Scanned Products Helpers & Widget ----------
  toNum(v) {
    const n = parseFloat(String(v ?? '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  },

  sellFor(buy, margin) {
    if (buy === null || margin === null) return null;
    return Math.round(buy * (1 + margin / 100) * 100) / 100;
  },

  fmt(n) {
    return (n === null || n === undefined) ? '0.00' : Number(n).toFixed(2);
  },

  looksGarbled(text) {
    const t = String(text || '').trim();
    if (!t) return false;
    const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
    const LATIN_RE = /[A-Za-z]/;
    const hasAr = ARABIC_RE.test(t);
    const hasLa = LATIN_RE.test(t);
    return (!hasAr && !hasLa) || (hasAr && hasLa && /[=—]/.test(t));
  },

  generateEan13() {
    const d = Array.from({ length: 12 }, () => Math.floor(Math.random() * 10));
    const s = d.reduce((a, n, i) => a + n * (i % 2 ? 3 : 1), 0);
    return d.join('') + ((10 - (s % 10)) % 10);
  },

  // Sell price is recalculated from buy + margin unless the user typed it (data-manual="1")
  refreshScannedRow(tr) {
    if (!tr) return;
    const nameEl = tr.querySelector('.name-input');
    const buyEl = tr.querySelector('.buy');
    const sellEl = tr.querySelector('.sell');
    const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

    if (nameEl) {
      const v = nameEl.value;
      const first = v.match(/[A-Za-z\u0600-\u06FF]/);
      nameEl.classList.toggle('ltr', !!first && !ARABIC_RE.test(first[0]));
      const garbled = this.looksGarbled(v);
      nameEl.classList.toggle('review', garbled);
      nameEl.title = garbled ? t('inv_the_name_looks_garbled_please_fix') : '';
    }

    if (sellEl && buyEl && sellEl.dataset.manual !== '1') {
      const b = this.toNum(buyEl.value);
      const m = this.toNum(document.getElementById('margin')?.value);
      sellEl.value = (b === null || m === null) ? '' : this.fmt(this.sellFor(b, m));
    }
  },

  setupScannedTableEvents() {
    const tbody = document.getElementById('rows');
    if (!tbody || tbody._eventsBound) return;
    tbody._eventsBound = true;

    tbody.addEventListener('input', e => {
      const tr = e.target.closest('tr');
      if (!tr) return;
      if (e.target.matches('.sell')) e.target.dataset.manual = e.target.value === '' ? '' : '1';
      if (e.target.matches('.name-input, .buy, .qty, .sell')) {
        this.refreshScannedRow(tr);
        this.updateScannedSummary();
      }
    });

    const marginEl = document.getElementById('margin');
    if (marginEl && !marginEl._bound) {
      marginEl._bound = true;
      marginEl.addEventListener('input', () => {
        document.querySelectorAll('#rows tr').forEach(tr => this.refreshScannedRow(tr));
        this.updateScannedSummary();
      });
    }
  },

  renderScannedRows(items) {
    const sec = document.getElementById('scannedProductsSection');
    const tbody = document.getElementById('rows');
    if (!sec || !tbody) return;
    sec.style.display = 'block';
    tbody.innerHTML = '';
    this.setupScannedTableEvents();
    items.forEach(item => this.appendScannedRowToTable(item));
    this.updateScannedSummary();
  },

  appendScannedRowToTable(data = {}) {
    const tbody = document.getElementById('rows');
    if (!tbody) return;
    this.setupScannedTableEvents();

    const qtyVal = parseInt(data.quantity ?? data.qty) || 1;
    const pPrice = this.parseScanPrice(data.purchase_price ?? data.buy ?? 0, qtyVal);
    const sPrice = this.parseScanPrice(data.selling_price ?? data.sell ?? 0, 1);

    const tr = document.createElement('tr');
    tr.className = 'scanned-product-row';
    tr.innerHTML = `
      <td style="padding:6px"><input class="form-control name-input" type="text" lang="ar" autocomplete="off" spellcheck="false" placeholder="${ta('product_name')}"></td>
      <td style="padding:6px"><input class="form-control barcode" type="text" placeholder="${ta('inv_barcode_code_2')}"></td>
      <td style="padding:6px;text-align:center"><input class="form-control num qty" type="number" min="1" step="1" value="1"></td>
      <td style="padding:6px;text-align:center"><button class="btn btn-outline btn-icon gen" type="button" title="${ta('generate_barcode')}" onclick="InventoryModule.fillScannedBarcode(this)">↻</button></td>
      <td style="padding:6px"><input class="form-control num buy" type="number" min="0" step="0.01" placeholder="0.00"></td>
      <td style="padding:6px"><input class="form-control num sell" type="number" min="0" step="0.01" placeholder="0.00"></td>
      <td style="padding:6px;text-align:center"><button class="btn btn-danger btn-icon del" type="button" title="${ta('delete')}" onclick="InventoryModule.removeScannedRow(this)">🗑</button></td>`;

    tr.querySelector('.name-input').value = data.name_ar || data.name || '';
    tr.querySelector('.barcode').value = data.barcode || data.reference || '';
    tr.querySelector('.qty').value = qtyVal;
    tr.querySelector('.buy').value = pPrice > 0 ? pPrice : '';

    const sellEl = tr.querySelector('.sell');
    sellEl.value = sPrice > 0 ? sPrice : '';
    // A sell price supplied by the invoice/QR is kept as-is (manual); otherwise it is calculated
    sellEl.dataset.manual = sPrice > 0 ? '1' : '';

    tbody.appendChild(tr);
    this.refreshScannedRow(tr);
    this.updateScannedSummary();
    return tr;
  },

  async fillScannedBarcode(btn) {
    const barInp = btn.closest('tr')?.querySelector('.barcode');
    if (!barInp) return;
    try {
      barInp.value = window.api?.inventory?.generateBarcode
        ? await window.api.inventory.generateBarcode()
        : this.generateEan13();
    } catch (_) {
      barInp.value = this.generateEan13();
    }
  },

  addManualScannedRow() {
    this.appendScannedRowToTable({});
    const sec = document.getElementById('scannedProductsSection');
    if (sec) sec.style.display = 'block';
  },

  removeScannedRow(btn) {
    btn.closest('tr')?.remove();
    this.updateScannedSummary();
  },

  applyScanMargin() {
    const m = this.toNum(document.getElementById('margin')?.value);
    if (m === null || m < 0) return Toast.warning(t('inv_enter_a_valid_margin'));
    let count = 0;
    document.querySelectorAll('#rows tr').forEach(tr => {
      const b = this.toNum(tr.querySelector('.buy')?.value);
      const sellEl = tr.querySelector('.sell');
      if (b !== null && sellEl) {
        sellEl.value = this.fmt(this.sellFor(b, m));
        sellEl.dataset.manual = '';   // "calculate" overrides earlier manual edits
        count++;
      }
    });
    this.updateScannedSummary();
    if (count > 0) Toast.success(`${tf('inv_selling_price_calculated_for_product_s', count, m)}`);
    else Toast.info(t('inv_no_products_with_a_valid_purchase'));
  },

  exportScannedRowsJson() {
    const rows = document.querySelectorAll('#rows tr');
    if (!rows.length) return Toast.warning(t('inv_no_products_to_export'));
    const data = Array.from(rows).map(tr => ({
      name: tr.querySelector('.name-input')?.value || '',
      barcode: tr.querySelector('.barcode')?.value || '',
      qty: this.toNum(tr.querySelector('.qty')?.value) ?? 1,
      buy: this.toNum(tr.querySelector('.buy')?.value) ?? 0,
      sell: this.toNum(tr.querySelector('.sell')?.value) ?? 0
    }));
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `scanned_products_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    Toast.success(t('inv_json_file_exported'));
  },

  updateScannedSummary() {
    let buy = 0, sell = 0, count = 0;
    document.querySelectorAll('#rows tr').forEach(tr => {
      const qty = Math.max(this.toNum(tr.querySelector('.qty')?.value) ?? 0, 0);
      buy += (this.toNum(tr.querySelector('.buy')?.value) ?? 0) * qty;
      sell += (this.toNum(tr.querySelector('.sell')?.value) ?? 0) * qty;
      count++;
    });
    const cur = Utils.curSymbol();
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('count', count);
    set('totalBuy', `${buy.toFixed(2)} ${cur}`);
    set('totalSell', `${sell.toFixed(2)} ${cur}`);
    set('totalProfit', `${(sell - buy).toFixed(2)} ${cur}`);
    this.updateSaveButton();
  },

  updateSaveButton() {
    const btn = document.getElementById('btnSaveScannedImport');
    if (btn) btn.disabled = document.querySelectorAll('#rows tr').length === 0;
  },

  async saveScannedInvoice() {
    const tbody = document.getElementById('rows');
    const rows = tbody ? tbody.querySelectorAll('tr') : [];
    if (rows.length === 0) return Toast.error(t('inv_add_at_least_one_product'));

    const items = [];
    let hasError = false;

    for (const r of rows) {
      const nameInput = r.querySelector('.name-input');
      const name = nameInput?.value.trim() || '';

      if (!name) {
        nameInput?.classList.add('review');
        nameInput?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        Toast.error(t('inv_enter_a_name_for_every_product'));
        hasError = true;
        break;
      }

      const barcodeInp = r.querySelector('.barcode');
      items.push({
        name_ar: name,
        barcode: barcodeInp?.value.trim() || null,
        quantity: parseInt(r.querySelector('.qty')?.value) || 1,
        purchase_price: parseFloat(r.querySelector('.buy')?.value) || 0,
        selling_price: parseFloat(r.querySelector('.sell')?.value) || 0
      });
    }

    if (hasError) return;

    try {
      Loading.show();
      const res = await window.api.inventory.importFromInvoiceOrQR({
        supplier_id: document.getElementById('scanSupplierSelect')?.value || null,
        invoice_number: document.getElementById('scanInvoiceNumber')?.value.trim() || null,
        items
      });
      Loading.hide();
      this.stopWebcam();
      Modal.close();
      Toast.success(`${tf('inv_products_imported_and_saved_new_updated', res.imported, res.updated)}`);
      await this.load();
    } catch (err) {
      Loading.hide();
      console.error('saveScannedInvoice error:', err);
      Toast.error(tf('inv_could_not_import_the_products', (err.message || '')));
    }
  }
};

window.InventoryModule = InventoryModule;