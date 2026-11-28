// =============================================
// Inventory Movements Module (سجل حركة المخزون)
// =============================================

const movLocalDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const movEsc = (s) => Utils.escapeHtml(String(s ?? ''));

const InventoryMovementsModule = {
  searchQuery: '',
  movementType: '',
  categoryId: '',
  period: 'all',
  dateFrom: '',
  dateTo: '',
  limit: 500,
  movements: [],
  categories: [],

  async render(params = {}) {
    this.searchQuery = params?.barcode || params?.search || '';
    this.movementType = params?.movementType || '';
    this.categoryId = params?.categoryId || '';
    this.period = 'all';
    this.dateFrom = '';
    this.dateTo = '';
    this.limit = 500;

    const container = document.getElementById('pageContainer');
    if (!container) return;

    container.innerHTML = `
      <div class="page" id="inventoryMovementsPage">
        <div class="page-header" style="margin-bottom:16px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px">
          <div class="page-title">
            <div class="page-title-icon" style="background:rgba(99,102,241,0.12);color:var(--primary);padding:10px;border-radius:10px;display:inline-flex;align-items:center;justify-content:center">
              ${Utils.icon('clipboard', 24)}
            </div>
            <div>
              <h2 style="margin:0;font-size:1.35rem;font-weight:700" data-i18n="inventory_movements_title">${t('nav_inventory_movements_tip')}</h2>
              <p style="margin:2px 0 0;font-size:0.83rem;color:var(--text-muted)" data-i18n="inventory_movements_subtitle">${t('mov_track_and_audit_every_restock_sale')}</p>
            </div>
          </div>
          <div class="page-actions" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <button class="btn btn-secondary btn-sm" onclick="InventoryMovementsModule.load()">${Utils.icon('refresh', 14)} <span>${t('refresh', 'تحديث')}</span></button>
            <button class="btn btn-secondary btn-sm" onclick="InventoryMovementsModule.exportExcel()">${Utils.icon('fileText', 14)} <span>${t('export_excel', 'تصدير Excel')}</span></button>
            <button class="btn btn-primary btn-sm" onclick="App.navigate('inventory')">${Utils.icon('box', 14)} <span>${t('nav_inventory', 'المخزون')}</span></button>
          </div>
        </div>

        <div class="stats-grid" style="margin-bottom:20px;grid-template-columns:repeat(auto-fit, minmax(210px, 1fr));gap:14px">
          <div class="stat-card primary">
            <div class="stat-icon">${Utils.icon('clipboard', 22)}</div>
            <div class="stat-info">
              <div class="stat-value" id="kpiTotalMovements">0</div>
              <div class="stat-label">${t('total_movements', 'إجمالي الحركات')}</div>
            </div>
          </div>
          <div class="stat-card success">
            <div class="stat-icon">${Utils.icon('box', 22)}</div>
            <div class="stat-info">
              <div class="stat-value" id="kpiTotalIn">0</div>
              <div class="stat-label">${t('total_in_qty', 'إجمالي الوارد والتوريد')}</div>
              <div id="kpiTotalInVal" style="font-size:0.75rem;color:var(--text-muted);margin-top:2px">—</div>
            </div>
          </div>
          <div class="stat-card danger">
            <div class="stat-icon">${Utils.icon('cart', 22)}</div>
            <div class="stat-info">
              <div class="stat-value" id="kpiTotalOut">0</div>
              <div class="stat-label">${t('total_out_qty', 'إجمالي المنصرف والمبيعات')}</div>
              <div id="kpiTotalOutVal" style="font-size:0.75rem;color:var(--text-muted);margin-top:2px">—</div>
            </div>
          </div>
          <div class="stat-card info">
            <div class="stat-icon">${Utils.icon('wrench', 22)}</div>
            <div class="stat-info">
              <div class="stat-value" id="kpiTotalAdj">0</div>
              <div class="stat-label">${t('total_adjustments', 'تسويات المخزون اليدوية')}</div>
              <div id="kpiTotalAdjNet" style="font-size:0.75rem;color:var(--text-muted);margin-top:2px">—</div>
            </div>
          </div>
        </div>

        <div class="card" style="margin-bottom:16px;padding:16px">
          <div style="display:flex;flex-direction:column;gap:12px">
            <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
              <div style="position:relative;flex:2;min-width:240px">
                <span style="position:absolute;right:12px;top:50%;transform:translateY(-50%);display:inline-flex;color:var(--text-muted);pointer-events:none">${Utils.icon('search', 16)}</span>
                <input type="text" id="movPageSearch" class="form-control" style="padding-right:38px"
                  placeholder="${t('search_movements_placeholder', 'ابحث بالباركود، اسم المنتج، الزبون، المورد، السبب...')}"
                  value="${movEsc(this.searchQuery)}" oninput="InventoryMovementsModule.onSearchInput()">
              </div>
              <div style="flex:1;min-width:160px">
                <select id="movPageTypeFilter" class="form-control" onchange="InventoryMovementsModule.onFilterChange()">
                  <option value="">${t('all_operations', 'جميع أنواع العمليات')}</option>
                  <option value="in" ${this.movementType === 'in' ? 'selected' : ''}>📥 ${t('in_supply', 'إدخال / توريد (IN)')}</option>
                  <option value="out" ${this.movementType === 'out' ? 'selected' : ''}>📤 ${t('out_sale', 'إخراج / بيع (OUT)')}</option>
                  <option value="adjustment" ${this.movementType === 'adjustment' ? 'selected' : ''}>⚖️ ${t('manual_adj', 'تعديل وتصحيح يدوي')}</option>
                </select>
              </div>
              <div style="flex:1;min-width:160px">
                <select id="movPageCategoryFilter" class="form-control" onchange="InventoryMovementsModule.onFilterChange()">
                  <option value="">${t('all_categories', 'جميع الفئات والتصنيفات')}</option>
                </select>
              </div>
              <div style="width:120px">
                <select id="movPageLimitFilter" class="form-control" onchange="InventoryMovementsModule.onFilterChange()">
                  <option value="100">100 ${t('records_count')}</option>
                  <option value="300">300 ${t('records_count')}</option>
                  <option value="500" selected>500 ${t('records_count')}</option>
                  <option value="1000">1000 ${t('records_count')}</option>
                  <option value="all">${t('filter_all')}</option>
                </select>
              </div>
              <button class="btn btn-secondary btn-sm" onclick="InventoryMovementsModule.resetFilters()" style="height:38px;display:inline-flex;align-items:center;gap:6px">
                ${Utils.icon('refresh', 14)} <span>${t('reset', 'إلغاء الفلاتر')}</span>
              </button>
            </div>

            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;border-top:1px solid var(--border);padding-top:10px">
              <span style="font-size:0.83rem;font-weight:600;color:var(--text-muted)">${t('date_range', 'الفترة الزمنية:')}</span>
              <div class="tabs" style="margin:0" id="movPeriodTabs">
                <button class="tab-btn active" onclick="InventoryMovementsModule.setPeriod('all')">${t('all', 'الكل')}</button>
                <button class="tab-btn" onclick="InventoryMovementsModule.setPeriod('today')">${t('today', 'اليوم')}</button>
                <button class="tab-btn" onclick="InventoryMovementsModule.setPeriod('week')">${t('last_7_days', 'آخر 7 أيام')}</button>
                <button class="tab-btn" onclick="InventoryMovementsModule.setPeriod('month')">${t('last_30_days', 'آخر 30 يوماً')}</button>
                <button class="tab-btn" onclick="InventoryMovementsModule.setPeriod('custom')">${t('custom', 'تاريخ مخصص')}</button>
              </div>
              <div id="movCustomDates" style="display:none;align-items:center;gap:8px">
                <input type="date" class="form-control" id="movFromDate" style="width:145px;padding:4px 8px;font-size:0.85rem">
                <span>←</span>
                <input type="date" class="form-control" id="movToDate" style="width:145px;padding:4px 8px;font-size:0.85rem">
                <button class="btn btn-primary btn-sm" onclick="InventoryMovementsModule.applyCustomDates()">${t('apply', 'تطبيق')}</button>
              </div>
            </div>
          </div>
        </div>

        <div class="card" style="padding:0;overflow:hidden">
          <div class="card-header" style="padding:14px 18px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
            <div style="display:flex;align-items:center;gap:10px">
              <span class="card-title" style="margin:0;font-size:1.05rem;font-weight:700">${t('movements_table_title', 'بيانات الحركات والتنقلات')}</span>
              <span class="badge badge-secondary" id="movCountBadge">0</span>
            </div>
            <div style="font-size:0.82rem;color:var(--text-muted)" id="movFilterSummaryText"></div>
          </div>

          <div id="inventoryMovementsTopScroll" class="table-top-scroll" style="display:none" dir="${I18n.dir()}">
            <div id="inventoryMovementsTopScrollDummy" style="height:1px;font-size:1px;line-height:1px">&nbsp;</div>
          </div>

          <div id="inventoryMovementsTableContainer" style="overflow-x:auto;min-height:280px">
            <div class="empty-state" style="padding:60px 20px"><div class="loading-spinner"></div></div>
          </div>

          <div style="padding:12px 18px;background:var(--bg-secondary);border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;font-size:0.84rem;color:var(--text-muted)">
            <span id="movFooterCount">—</span>
            <span>${t('mov_el_moyaser_unified_inventory_log')}</span>
          </div>
        </div>
      </div>`;

    await this.loadCategories();
    setTimeout(() => {
      const input = document.getElementById('movPageSearch');
      if (input && this.searchQuery) { input.focus(); input.select(); }
    }, 100);
    await this.load();
  },

  async loadCategories() {
    try {
      this.categories = await window.api.inventory.getCategories() || [];
      const select = document.getElementById('movPageCategoryFilter');
      if (!select) return;
      select.innerHTML = `<option value="">${t('all_categories', 'جميع الفئات والتصنيفات')}</option>` +
        this.categories.map(c => `<option value="${c.id}">${movEsc(Utils.getCategoryName(c))}</option>`).join('');
      if (this.categoryId) select.value = this.categoryId;
    } catch (e) {
      console.warn('Failed to load categories for movements filter:', e);
    }
  },

  onSearchInput: Utils.debounce(async function () {
    InventoryMovementsModule.searchQuery = document.getElementById('movPageSearch')?.value.trim() || '';
    await InventoryMovementsModule.load();
  }, 250),

  async onFilterChange() {
    this.movementType = document.getElementById('movPageTypeFilter')?.value || '';
    this.categoryId = document.getElementById('movPageCategoryFilter')?.value || '';
    const lim = document.getElementById('movPageLimitFilter')?.value || '500';
    this.limit = lim === 'all' ? 'all' : (parseInt(lim) || 500);
    await this.load();
  },

  async setPeriod(period) {
    this.period = period;
    const order = ['all', 'today', 'week', 'month', 'custom'];
    document.querySelectorAll('#movPeriodTabs .tab-btn').forEach((b, i) => {
      b.classList.toggle('active', order[i] === period);
    });
    const cd = document.getElementById('movCustomDates');
    if (cd) cd.style.display = period === 'custom' ? 'flex' : 'none';

    const today = new Date();
    if (period === 'all') {
      this.dateFrom = ''; this.dateTo = '';
    } else if (period === 'today') {
      this.dateFrom = movLocalDate(today); this.dateTo = movLocalDate(today);
    } else if (period === 'week') {
      // Last 7 days including today
      const from = new Date(today); from.setDate(from.getDate() - 6);
      this.dateFrom = movLocalDate(from); this.dateTo = movLocalDate(today);
    } else if (period === 'month') {
      // Last 30 days including today
      const from = new Date(today); from.setDate(from.getDate() - 29);
      this.dateFrom = movLocalDate(from); this.dateTo = movLocalDate(today);
    } else if (period === 'custom') {
      const fromEl = document.getElementById('movFromDate');
      const toEl = document.getElementById('movToDate');
      if (fromEl && !fromEl.value) fromEl.value = movLocalDate(today);
      if (toEl && !toEl.value) toEl.value = movLocalDate(today);
      return;
    }
    await this.load();
  },

  async applyCustomDates() {
    this.dateFrom = document.getElementById('movFromDate')?.value || '';
    this.dateTo = document.getElementById('movToDate')?.value || '';
    await this.load();
  },

  async resetFilters() {
    this.searchQuery = ''; this.movementType = ''; this.categoryId = '';
    this.period = 'all'; this.dateFrom = ''; this.dateTo = ''; this.limit = 500;

    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    set('movPageSearch', ''); set('movPageTypeFilter', ''); set('movPageCategoryFilter', ''); set('movPageLimitFilter', '500');
    document.querySelectorAll('#movPeriodTabs .tab-btn').forEach((b, i) => b.classList.toggle('active', i === 0));
    const cd = document.getElementById('movCustomDates');
    if (cd) cd.style.display = 'none';

    await this.load();
    document.getElementById('movPageSearch')?.focus();
  },

  async load() {
    const container = document.getElementById('inventoryMovementsTableContainer');
    if (container) container.innerHTML = `<div class="empty-state" style="padding:60px 20px"><div class="loading-spinner"></div></div>`;

    try {
      const params = { limit: this.limit === 'all' ? 'all' : (parseInt(this.limit) || 500) };
      if (this.searchQuery) params.search = this.searchQuery;
      if (this.movementType) params.movement_type = this.movementType;
      if (this.categoryId) params.category_id = this.categoryId;
      if (this.dateFrom) params.date_from = this.dateFrom;
      if (this.dateTo) params.date_to = this.dateTo;

      this.movements = (await window.api.inventory.getMovements(params)) || [];
      this.updateKPIs(this.movements);
      this.renderTable(this.movements);
    } catch (err) {
      console.error('Error loading inventory movements:', err);
      if (container) {
        container.innerHTML = `<div class="alert alert-danger" style="margin:20px">${movEsc(I18n.translateMessage(err.message) || t('mov_could_not_load_the_inventory_log'))}</div>`;
      }
    }
  },

  // Sign and label for each movement. Adjustments keep their signed quantity.
  movementMeta(m) {
    const qty = parseInt(m.quantity) || 0;
    if (m.movement_type === 'in') return { sign: '+', color: 'var(--success)', abs: Math.abs(qty), qty };
    if (m.movement_type === 'out') return { sign: '-', color: 'var(--danger)', abs: Math.abs(qty), qty };
    return {
      sign: qty > 0 ? '+' : (qty < 0 ? '-' : ''),
      color: 'var(--primary)',
      abs: Math.abs(qty),
      qty
    };
  },

  updateKPIs(movements) {
    let inQty = 0, inVal = 0, outQty = 0, outVal = 0, adjCount = 0, adjNet = 0;

    movements.forEach(m => {
      const qty = parseInt(m.quantity) || 0;
      const subtotal = Math.abs(qty) * (parseFloat(m.unit_price) || 0);
      if (m.movement_type === 'in') { inQty += Math.abs(qty); inVal += subtotal; }
      else if (m.movement_type === 'out') { outQty += Math.abs(qty); outVal += subtotal; }
      else if (m.movement_type === 'adjustment') { adjCount++; adjNet += qty; }
    });

    const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    set('kpiTotalMovements', movements.length.toLocaleString('ar-DZ'));
    set('kpiTotalIn', '+' + inQty.toLocaleString('ar-DZ'));
    set('kpiTotalInVal', inVal > 0 ? `${tf('mov_value', Utils.currency(inVal))}` : '—');
    set('kpiTotalOut', '-' + outQty.toLocaleString('ar-DZ'));
    set('kpiTotalOutVal', outVal > 0 ? `${tf('mov_value', Utils.currency(outVal))}` : '—');
    set('kpiTotalAdj', adjCount.toLocaleString('ar-DZ'));
    set('kpiTotalAdjNet', `${tf('mov_net_difference', adjNet >= 0 ? '+' : '', adjNet)}`);
    set('movCountBadge', `${tf('mov_movement_s', movements.length)}`);
    set('movFooterCount', `${tf('mov_showing_stock_movement_s', movements.length)}`);

    const filters = [];
    if (this.searchQuery) filters.push(`${tf('mov_search', this.searchQuery)}`);
    if (this.movementType) filters.push(`${tf('mov_type', this.movementType)}`);
    if (this.dateFrom || this.dateTo) filters.push(`${tf('mov_from_to', this.dateFrom || '...', this.dateTo || '...')}`);
    set('movFilterSummaryText', filters.join(' | '));
  },

  renderTable(movements) {
    const container = document.getElementById('inventoryMovementsTableContainer');
    const topScroll = document.getElementById('inventoryMovementsTopScroll');
    if (!container) return;

    if (!movements || movements.length === 0) {
      if (topScroll) topScroll.style.display = 'none';
      const filtered = this.searchQuery || this.movementType || this.categoryId || this.dateFrom;
      container.innerHTML = `
        <div class="empty-state" style="padding:60px 20px;text-align:center">
          <div style="display:flex;justify-content:center;margin-bottom:12px;color:var(--text-muted)">${Utils.icon('clipboard', 48)}</div>
          <div style="font-weight:700;font-size:1.1rem;margin-bottom:6px">${t('no_movements_found', 'لا توجد حركات مخزون مطابقة')}</div>
          <p style="font-size:0.87rem;color:var(--text-muted);max-width:400px;margin:0 auto 16px">
            ${filtered ? t('mov_try_changing_the_criteria_or_clearing') : t('mov_no_stock_movements_recorded_yet')}
          </p>
          <button class="btn btn-secondary btn-sm" onclick="InventoryMovementsModule.resetFilters()">${Utils.icon('refresh', 14)} <span>${t('reset_filters', 'إعادة تعيين الفلاتر')}</span></button>
        </div>`;
      return;
    }

    const curLang = I18n.getLang();
    const rows = movements.map(m => {
      const meta = this.movementMeta(m);
      const price = parseFloat(m.unit_price) || 0;
      const subtotal = meta.abs * price;
      const prodName = (curLang === 'fr' && m.product_name_fr) ? m.product_name_fr
        : (curLang === 'en' && m.product_name_en) ? m.product_name_en
          : (m.product_name || m.product_name_ar || '—');
      const categoryName = Utils.getCategoryName(m);

      let partyHtml = '<span style="color:var(--text-muted)">—</span>';
      if (m.customer_name) {
        const isCash = m.customer_name === 'زبون نقدي';
        const custText = isCash ? t('cash_customer', 'زبون نقدي') : m.customer_name;
        partyHtml = `<span class="badge ${isCash ? 'badge-secondary' : 'badge-info'}" style="white-space:nowrap;font-weight:600">${Utils.icon('user', 11)} ${movEsc(custText)}</span>`;
      } else if (m.supplier_name) {
        partyHtml = `<span style="color:var(--primary);font-weight:600;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;font-size:0.83rem">${Utils.icon('truck', 12)} ${movEsc(m.supplier_name)}</span>`;
      }

      const typeBadge = m.movement_type === 'in'
        ? `<span class="badge badge-success" style="font-weight:700">📥 ${t('movement_in', 'إدخال / توريد')}</span>`
        : m.movement_type === 'out'
          ? `<span class="badge badge-danger" style="font-weight:700">📤 ${t('movement_out', 'إخراج / بيع')}</span>`
          : `<span class="badge badge-info" style="font-weight:700">⚖️ ${t('movement_adjustment', 'تعديل')}</span>`;

      const refMap = {
        sale: t('receipt_title'), sale_cancel: t('mov_sale_cancellation'), sale_return: t('mov_sales_return'), purchase: t('mov_purchase_invoice'),
        exchange: t('mov_exchange'), repair: t('mov_repair_workshop'), initial: t('mov_opening_stock'), expired_loss: t('cash_write_off_loss')
      };
      let refText = m.reference_type ? (refMap[m.reference_type] || m.reference_type) : '';
      if (refText && m.reference_id) refText += ` #${m.reference_id}`;

      const barcode = m.product_barcode || '';
      return `
        <tr style="cursor:pointer" onclick="InventoryMovementsModule.viewDetails(${Number(m.id)})">
          <td style="text-align:center;color:var(--text-muted);font-size:0.8rem;font-weight:600">#${Number(m.id)}</td>
          <td onclick="event.stopPropagation()">
            ${barcode
          ? `<code data-barcode="${movEsc(barcode)}" style="font-size:0.8rem;background:var(--bg-secondary);padding:3px 7px;border-radius:4px;border:1px solid var(--border);cursor:pointer"
                   title="${t('filter_by_barcode', 'تصفية حسب هذا الباركود')}"
                   onclick="InventoryMovementsModule.filterByBarcode(this.dataset.barcode)">${movEsc(barcode)}</code>`
          : '<span style="color:var(--text-muted)">—</span>'}
          </td>
          <td><strong style="color:var(--text-primary)">${movEsc(prodName)}</strong></td>
          <td><span class="badge" style="background:var(--bg-secondary);border:1px solid var(--border);color:var(--text-secondary);font-size:0.78rem">${movEsc(categoryName)}</span></td>
          <td style="text-align:center">${typeBadge}</td>
          <td style="text-align:center;font-weight:800;font-size:1.05rem;color:${meta.color}">${meta.sign}${meta.abs}</td>
          <td style="color:var(--text-muted);font-size:0.85rem">${price > 0 ? Utils.currency(price) : '—'}</td>
          <td style="font-weight:600;font-size:0.88rem">${subtotal > 0 ? Utils.currency(subtotal) : '—'}</td>
          <td>${partyHtml}</td>
          <td style="font-size:0.83rem">
            <div style="font-weight:500">${movEsc(I18n.trData(m.reason) || refText || '—')}</div>
            ${refText && m.reason && refText !== m.reason ? `<div style="font-size:0.75rem;color:var(--text-muted)">${movEsc(refText)}</div>` : ''}
          </td>
          <td style="color:var(--text-secondary);font-size:0.82rem">${movEsc(m.user_name || '—')}</td>
          <td style="font-size:0.8rem;color:var(--text-secondary);white-space:nowrap">${Utils.datetime(m.created_at)}</td>
          <td style="text-align:center" onclick="event.stopPropagation()">
            <button class="btn btn-secondary btn-sm" style="padding:4px 8px" onclick="InventoryMovementsModule.viewDetails(${Number(m.id)})" title="${t('details', 'عرض التفاصيل')}">${Utils.icon('eye', 14)}</button>
          </td>
        </tr>`;
    }).join('');

    container.innerHTML = `
      <table class="data-table" style="width:100%;min-width:1050px;border-collapse:collapse">
        <thead>
          <tr>
            <th style="width:70px;text-align:center">#</th>
            <th style="min-width:130px">${t('barcode', 'الباركود')}</th>
            <th style="min-width:200px">${t('product_name', 'المنتج')}</th>
            <th style="min-width:120px">${t('category', 'الفئة')}</th>
            <th style="min-width:120px;text-align:center">${t('movement_type', 'نوع الحركة')}</th>
            <th style="min-width:90px;text-align:center">${t('quantity', 'الكمية')}</th>
            <th style="min-width:110px">${t('unit_price', 'سعر الوحدة')}</th>
            <th style="min-width:110px">${t('total_value', 'القيمة')}</th>
            <th style="min-width:140px">${t('party', 'الزبون / المورد')}</th>
            <th style="min-width:160px">${t('reason', 'السبب / المرجع')}</th>
            <th style="min-width:110px">${t('user', 'المستخدم')}</th>
            <th style="min-width:130px">${t('date', 'التاريخ والوقت')}</th>
            <th style="width:60px;text-align:center">${t('details', 'تفاصيل')}</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>`;

    Utils.syncHorizontalScroll('inventoryMovementsTopScroll', 'inventoryMovementsTableContainer');
  },

  filterByBarcode(barcode) {
    if (!barcode) return;
    const input = document.getElementById('movPageSearch');
    if (input) input.value = barcode;
    this.searchQuery = barcode;
    this.load();
  },

  viewDetails(id) {
    const m = this.movements.find(item => Number(item.id) === Number(id));
    if (!m) return;

    const curLang = I18n.getLang();
    const prodName = (curLang === 'fr' && m.product_name_fr) ? m.product_name_fr
      : (curLang === 'en' && m.product_name_en) ? m.product_name_en
        : (m.product_name || m.product_name_ar || '—');
    const meta = this.movementMeta(m);
    const price = parseFloat(m.unit_price) || 0;
    const subtotal = meta.abs * price;
    const typeLabel = m.movement_type === 'in' ? `<span class="badge badge-success">📥 ${t('in_supply')}</span>`
      : m.movement_type === 'out' ? `<span class="badge badge-danger">📤 ${t('out_sale')}</span>`
        : `<span class="badge badge-info">⚖️ ${t('mov_manual_stock_adjustment')}</span>`;
    const barcode = m.product_barcode || '';

    Modal.open(
      `${tf('mov_stock_movement_details', Number(m.id))}`,
      `
      <div style="display:flex;flex-direction:column;gap:14px;font-size:0.9rem">
        <div style="background:var(--bg-secondary);padding:14px;border-radius:8px;border:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
          <div>
            <div style="font-size:0.78rem;color:var(--text-muted)">${t('th_product')}</div>
            <div style="font-size:1.1rem;font-weight:800">${movEsc(prodName)}</div>
            <div style="font-size:0.82rem;color:var(--text-muted);margin-top:2px">${t('exch_barcode_2')} <code>${movEsc(barcode || '—')}</code></div>
          </div>
          <div>${typeLabel}</div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(180px, 1fr));gap:12px">
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px">
            <div style="font-size:0.75rem;color:var(--text-muted)">${t('mov_quantity_in_this_movement')}</div>
            <div style="font-size:1.25rem;font-weight:800;color:${meta.color}">${meta.sign}${meta.abs}</div>
          </div>
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px">
            <div style="font-size:0.75rem;color:var(--text-muted)">${t('unit_price')}</div>
            <div style="font-size:1.1rem;font-weight:700">${price > 0 ? Utils.currency(price) : t('rp_t_unset')}</div>
          </div>
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px">
            <div style="font-size:0.75rem;color:var(--text-muted)">${t('mov_total_value')}</div>
            <div style="font-size:1.1rem;font-weight:700">${subtotal > 0 ? Utils.currency(subtotal) : '—'}</div>
          </div>
          <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:10px 14px">
            <div style="font-size:0.75rem;color:var(--text-muted)">${t('th_datetime')}</div>
            <div style="font-size:0.9rem;font-weight:600">${Utils.datetime(m.created_at)}</div>
          </div>
        </div>
        <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:12px 16px;display:flex;flex-direction:column;gap:8px">
          ${[
        [t('mov_category'), Utils.getCategoryName(m)],
        [t('mov_user_who_performed_it'), m.user_name || t('mov_unknown')],
        [t('mov_related_party_customer_supplier'), I18n.trData(m.customer_name) || m.supplier_name || '—'],
        [t('mov_reference'), m.reference_type ? `${m.reference_type} #${m.reference_id || ''}` : '—'],
        [t('mov_reason_and_description'), m.reason || '—']
      ].map(([k, v]) => `
            <div style="display:flex;justify-content:space-between;gap:12px;border-bottom:1px dotted var(--border);padding-bottom:6px">
              <span style="color:var(--text-muted)">${k}:</span>
              <span style="font-weight:600;text-align:left">${movEsc(v)}</span>
            </div>`).join('')}
        </div>
      </div>`,
      `
      <button class="btn btn-secondary" onclick="Modal.close()">${t('close', 'إغلاق')}</button>
      <button class="btn btn-primary" id="movDetailsFilterBtn">${Utils.icon('search', 14)} <span>${t('mov_view_all_movements_of_this_product')}</span></button>`,
      'modal-md'
    );

    document.getElementById('movDetailsFilterBtn')?.addEventListener('click', () => {
      Modal.close();
      this.filterByBarcode(barcode);
    });
  },

  exportExcel() {
    if (!this.movements || this.movements.length === 0) return Toast.warning(t('mov_no_data_to_export'));

    try {
      const headers = [t('mov_movement_id'), t('th_barcode'), t('product_name'), t('th_category'), t('mov_movement_type'), t('quantity'), t('unit_price'),
        t('mov_total_value_2'), t('party'), t('mov_reason_description'), t('mov_reference_type'), t('mov_reference_no'), t('th_user'), t('th_datetime')];

      const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const rows = this.movements.map(m => {
        const meta = this.movementMeta(m);
        const price = parseFloat(m.unit_price) || 0;
        const typeStr = m.movement_type === 'in' ? t('mov_in_restock') : m.movement_type === 'out' ? t('mov_out_sale') : t('manual_adj');
        return [
          m.id, csvCell(m.product_barcode), csvCell(m.product_name || m.product_name_ar),
          csvCell(Utils.getCategoryName(m)), csvCell(typeStr), meta.qty, price.toFixed(2),
          (meta.abs * price).toFixed(2), csvCell(m.customer_name || m.supplier_name || ''),
          csvCell(m.reason), csvCell(m.reference_type), m.reference_id || '', csvCell(m.user_name), csvCell(m.created_at)
        ].join(',');
      });

      const csv = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `inventory_movements_${movLocalDate()}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      Toast.success(t('mov_inventory_log_exported'));
    } catch (e) {
      console.error('Export CSV error:', e);
      Toast.error(tf('mov_could_not_export_the_file', e.message));
    }
  },

  printReport() {
    if (!this.movements || this.movements.length === 0) return Toast.warning(t('mov_no_data_to_print'));

    const shopName = Utils.escapeHtml(App.settings.shop_name || t('mov_el_moyaser_shop_management'));
    const shopPhone = Utils.escapeHtml(App.settings.shop_phone || '');
    const shopAddress = Utils.escapeHtml(App.settings.shop_address || '');

    let totalIn = 0, totalOut = 0;
    this.movements.forEach(m => {
      const abs = Math.abs(parseInt(m.quantity) || 0);
      if (m.movement_type === 'in') totalIn += abs;
      if (m.movement_type === 'out') totalOut += abs;
    });

    const rowsHtml = this.movements.map((m, idx) => {
      const meta = this.movementMeta(m);
      const typeStr = m.movement_type === 'in' ? t('mov_in') : m.movement_type === 'out' ? t('mov_out') : t('edit');
      const price = parseFloat(m.unit_price) || 0;
      return `
        <tr>
          <td style="text-align:center">${idx + 1}</td>
          <td style="font-family:monospace">${movEsc(m.product_barcode || '—')}</td>
          <td><strong>${movEsc(m.product_name || m.product_name_ar || '—')}</strong></td>
          <td style="text-align:center">${typeStr}</td>
          <td style="text-align:center;font-weight:bold">${meta.sign}${meta.abs}</td>
          <td style="text-align:center">${price > 0 ? price.toFixed(2) : '—'}</td>
          <td>${movEsc(I18n.trData(m.customer_name) || m.supplier_name || '—')}</td>
          <td>${movEsc(I18n.trData(m.reason) || m.reference_type || '—')}</td>
          <td>${movEsc(m.user_name || '—')}</td>
          <td style="font-size:11px;white-space:nowrap">${Utils.datetime(m.created_at)}</td>
        </tr>`;
    }).join('');

    Utils.printHTML(`<!DOCTYPE html>
      <html dir="${I18n.dir()}" lang="${I18n.getLang()}">
      <head>
        <meta charset="UTF-8">
        <title>${tf('mov_stock_movement_report', shopName)}</title>
        <style>
          body { font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; margin: 20px; font-size: 12px; color: #111; }
          .header { text-align: center; border-bottom: 2px solid #333; padding-bottom: 12px; margin-bottom: 15px; }
          .header h1 { margin: 0 0 5px; font-size: 20px; }
          .header p { margin: 2px 0; color: #555; }
          .summary-boxes { display: flex; justify-content: space-between; margin-bottom: 15px; gap: 10px; }
          .box { flex: 1; border: 1px solid #ccc; border-radius: 6px; padding: 8px 12px; text-align: center; background: #f9f9f9; }
          .box .val { font-size: 16px; font-weight: bold; margin-top: 4px; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; }
          th, td { border: 1px solid #ddd; padding: 6px 8px; text-align: ${I18n.start()}; }
          th { background: #f2f2f2; }
          tr:nth-child(even) { background: #fafafa; }
          .footer { margin-top: 25px; text-align: center; font-size: 11px; color: #777; border-top: 1px solid #eee; padding-top: 8px; }
          @media print { body { margin: 10mm; } }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>${shopName}</h1>
          ${shopAddress ? `<p>${shopAddress}</p>` : ''}
          ${shopPhone ? `<p>${tf('exch_phone', shopPhone)}</p>` : ''}
          <h2 style="margin:8px 0 0;font-size:16px">${t('mov_stock_movement_report_2')}</h2>
          <p style="font-size:11px;color:#777">${tf('mov_generated_on', Utils.datetime(new Date()))}</p>
        </div>
        <div class="summary-boxes">
          <div class="box"><div>${t('total_movements')}</div><div class="val">${this.movements.length}</div></div>
          <div class="box"><div>${t('mov_total_in')}</div><div class="val" style="color:#16a34a">+${totalIn}</div></div>
          <div class="box"><div>${t('mov_total_out')}</div><div class="val" style="color:#dc2626">-${totalOut}</div></div>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width:30px;text-align:center">#</th><th>${t('th_barcode')}</th><th>${t('th_product')}</th>
              <th style="text-align:center">${t('th_type')}</th><th style="text-align:center">${t('quantity')}</th><th style="text-align:center">${t('price')}</th>
              <th>${t('mov_customer_supplier')}</th><th>${t('mov_reason_description')}</th><th>${t('th_user')}</th><th>${t('th_datetime')}</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="footer">${t('mov_report_generated_automatically_by_el_moyaser')}</div>
      </body>
      </html>`);
  }
};

window.InventoryMovementsModule = InventoryMovementsModule;