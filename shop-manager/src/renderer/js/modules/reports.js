// Reports Module
const rpEsc = (s) => Utils.escapeHtml(String(s ?? ''));
const rpLocalDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const rpDaysAgo = (days) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return rpLocalDate(d);
};

const ReportsModule = {
  currentTab: 'sales',
  period: 'today',
  _seq: 0,

  async render() {
    document.getElementById('pageContainer').innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-title"><div class="page-title-icon">${Utils.icon('chart', 22)}</div><span>${t('reports_title')}</span></div>
        </div>

        <div class="tabs" id="reportTabs">
          <button class="tab-btn active" data-tab="sales" onclick="ReportsModule.showTab('sales')">${t('sales_report')}</button>
          <button class="tab-btn" data-tab="profit" onclick="ReportsModule.showTab('profit')">${t('profit_report')}</button>
          <button class="tab-btn" data-tab="repairs" onclick="ReportsModule.showTab('repairs')">${t('repair_report')}</button>
        </div>

        <div class="card" style="margin-bottom:16px">
          <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
            <div class="tabs" style="margin:0" id="periodTabs">
              <button class="tab-btn active" data-period="today" onclick="ReportsModule.setPeriod('today')">${t('today', 'اليوم')}</button>
              <button class="tab-btn" data-period="week" onclick="ReportsModule.setPeriod('week')">${t('last_7_days', 'آخر 7 أيام')}</button>
              <button class="tab-btn" data-period="month" onclick="ReportsModule.setPeriod('month')">${t('last_30_days', 'آخر 30 يوماً')}</button>
              <button class="tab-btn" data-period="year" onclick="ReportsModule.setPeriod('year')">${t('last_365_days', 'آخر 365 يوماً')}</button>
              <button class="tab-btn" data-period="custom" onclick="ReportsModule.setPeriod('custom')">${t('custom', 'مخصص')}</button>
            </div>
            <div id="customDates" style="display:none;gap:10px;align-items:center">
              <input type="date" class="form-control" id="rFromDate" style="width:150px">
              <span>→</span>
              <input type="date" class="form-control" id="rToDate" style="width:150px">
              <button class="btn btn-primary btn-sm" onclick="ReportsModule.load()">${t('generate_report', 'إنشاء التقرير')}</button>
            </div>
            <div style="margin-right:auto;display:flex;gap:8px">
              <button class="btn btn-secondary btn-sm" onclick="ReportsModule.exportExcel()">${Utils.icon('clipboard', 14)} ${t('export_excel', 'تصدير Excel')}</button>
            </div>
          </div>
          <div id="reportRangeText" style="font-size:0.82rem;color:var(--text-muted);margin-top:10px"></div>
        </div>

        <div id="reportContent"><div class="empty-state"><div class="loading-spinner"></div></div></div>
      </div>`;

    this.currentTab = 'sales';
    this.period = 'today';
    await this.load();
  },

  setPeriod(period) {
    this.period = period;
    document.querySelectorAll('#periodTabs .tab-btn').forEach(b =>
      b.classList.toggle('active', b.dataset.period === period));
    const cd = document.getElementById('customDates');
    if (cd) cd.style.display = period === 'custom' ? 'flex' : 'none';
    if (period !== 'custom') this.load();
  },

  showTab(tab) {
    this.currentTab = tab;
    document.querySelectorAll('#reportTabs .tab-btn').forEach(b =>
      b.classList.toggle('active', b.dataset.tab === tab));
    this.load();
  },

  getDateRange() {
    const today = rpLocalDate();
    switch (this.period) {
      case 'week': return { from: rpDaysAgo(6), to: today };    // 7 days including today
      case 'month': return { from: rpDaysAgo(29), to: today };   // 30 days including today
      case 'year': return { from: rpDaysAgo(364), to: today };  // 365 days including today
      case 'custom': {
        const from = document.getElementById('rFromDate')?.value || today;
        const to = document.getElementById('rToDate')?.value || today;
        if (from > to) throw new Error(t('start_date_before_end', 'تاريخ البداية يجب أن يكون قبل تاريخ النهاية'));
        return { from, to };
      }
      default: return { from: today, to: today };
    }
  },

  async load() {
    const el = document.getElementById('reportContent');
    if (!el) return;

    const seq = ++this._seq;
    el.innerHTML = `<div class="empty-state"><div class="loading-spinner"></div></div>`;

    let range;
    try {
      range = this.getDateRange();
    } catch (e) {
      el.innerHTML = `<div class="alert alert-danger">${rpEsc(I18n.translateMessage(e.message))}</div>`;
      return;
    }
    const rangeEl = document.getElementById('reportRangeText');
    if (rangeEl) rangeEl.textContent = `${t('period', 'الفترة')}: ${range.from} → ${range.to}`;

    try {
      let html;
      if (this.currentTab === 'sales') {
        html = this.salesHtml(await window.api.report.getSalesReport(range));
      } else if (this.currentTab === 'profit') {
        html = this.profitHtml(await window.api.report.getProfitReport(range));
      } else {
        html = this.repairsHtml(await window.api.report.getRepairReport(range));
      }
      if (seq !== this._seq) return; // a newer request has started
      el.innerHTML = html;
    } catch (e) {
      if (seq !== this._seq) return;
      el.innerHTML = `<div class="alert alert-danger">${t('failed_to_load_report', 'فشل تحميل التقرير')}: ${rpEsc(I18n.translateMessage(e.message))}</div>`;
    }
  },

  statCard(color, icon, value, label) {
    return `
      <div class="stat-card ${color}">
        <div class="stat-icon">${Utils.icon(icon, 24)}</div>
        <div class="stat-info"><div class="stat-value">${value}</div><div class="stat-label">${label}</div></div>
      </div>`;
  },

  salesHtml(d) {
    const sales = d?.sales || [];
    return `
      <div class="stats-grid" style="margin-bottom:20px">
        ${this.statCard('primary', 'cart', Number(d?.totalSales) || 0, t('sales_count', 'عدد المبيعات'))}
        ${this.statCard('success', 'cash', Utils.currency(Number(d?.totalRevenue) || 0), t('total_revenue', 'إجمالي الإيرادات'))}
        ${this.statCard('warning', 'star', Utils.currency(Number(d?.totalDiscount) || 0), t('total_discounts', 'إجمالي الخصومات'))}
        ${this.statCard('info', 'card', Number(d?.creditSales) || 0, t('credit_sales', 'مبيعات آجلة'))}
      </div>
      <div class="card">
        <div class="card-header"><span class="card-title">${t('sales_details', 'تفاصيل المبيعات')}</span></div>
        <div class="table-wrapper" style="border:none">
          <table class="data-table">
            <thead><tr>
              <th>${t('invoice_number', 'رقم الفاتورة')}</th>
              <th>${t('customer', 'الزبون')}</th>
              <th>${t('amount', 'المبلغ')}</th>
              <th>${t('payment_method', 'طريقة الدفع')}</th>
              <th>${t('status', 'الحالة')}</th>
              <th>${t('date', 'التاريخ')}</th>
            </tr></thead>
            <tbody>${sales.length ? sales.map(s => `
              <tr>
                <td><code>${rpEsc(s.invoice_number)}</code></td>
                <td>${rpEsc(s.customer_name || t('anonymous_customer', 'زبون عادي'))}</td>
                <td style="font-weight:700;color:var(--success)">${Utils.currency(Number(s.final_amount) || 0)}</td>
                <td>${Utils.statusBadge(s.payment_method)}</td>
                <td>${Utils.statusBadge(s.payment_status)}</td>
                <td style="font-size:0.8rem">${Utils.datetime(s.created_at)}</td>
              </tr>`).join('') : `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:20px">${t('no_sales_in_period', 'لا توجد مبيعات في هذه الفترة')}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>`;
  },

  profitHtml(d) {
    const products = d?.products || [];
    const margin = Number(d?.profitMargin) || 0;
    return `
      <div class="stats-grid" style="margin-bottom:20px">
        ${this.statCard('success', 'chart', Utils.currency(Number(d?.totalRevenue) || 0), t('total_revenue', 'إجمالي الإيرادات'))}
        ${this.statCard('danger', 'cash', Utils.currency(Number(d?.totalCost) || 0), t('total_expenses', 'إجمالي التكلفة'))}
        ${this.statCard('primary', 'star', Utils.currency(Number(d?.netProfit) || 0), t('net_profit_label', 'صافي الربح'))}
        ${this.statCard('info', 'chart', `${margin.toFixed(1)}%`, t('profit_margin', 'هامش الربح'))}
      </div>
      <div class="card">
        <div class="card-header"><span class="card-title">${t('product_profits', 'أرباح كل منتج')}</span></div>
        <table class="data-table">
          <thead><tr>
            <th>${t('product', 'المنتج')}</th>
            <th>${t('quantity_sold', 'الكمية المباعة')}</th>
            <th>${t('revenue', 'الإيراد')}</th>
            <th>${t('cost', 'التكلفة')}</th>
            <th>${t('profit', 'الربح')}</th>
          </tr></thead>
          <tbody>${products.length ? products.map(p => {
      const profit = Number(p.profit) || 0;
      return `
            <tr>
              <td>${rpEsc(p.name_ar)}</td>
              <td>${Number(p.qty_sold) || 0}</td>
              <td>${Utils.currency(Number(p.revenue) || 0)}</td>
              <td>${Utils.currency(Number(p.cost) || 0)}</td>
              <td style="font-weight:700;color:${profit >= 0 ? 'var(--success)' : 'var(--danger)'}">${Utils.currency(profit)}</td>
            </tr>`;
    }).join('') : `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:20px">${t('no_sales_in_period', 'لا توجد مبيعات في هذه الفترة')}</td></tr>`}
          </tbody>
        </table>
      </div>`;
  },

  repairsHtml(d) {
    return `
      <div class="stats-grid" style="margin-bottom:20px">
        ${this.statCard('primary', 'wrench', Number(d?.total) || 0, t('total_requests', 'إجمالي الطلبات'))}
        ${this.statCard('success', 'check', Number(d?.completed) || 0, t('completed', 'مكتملة'))}
        ${this.statCard('warning', 'refresh', Number(d?.pending) || 0, t('in_progress', 'قيد التنفيذ'))}
        ${this.statCard('info', 'cash', Utils.currency(Number(d?.totalRevenue) || 0), t('repair_revenue', 'إيرادات الصيانة'))}
      </div>`;
  },


  async exportExcel() {
    let range;
    try { range = this.getDateRange(); } catch (e) { return Toast.error(e.message); }
    Toast.info(t('generating_excel', 'جاري إنشاء ملف Excel...'));
    try {
      const res = await window.api.report.exportExcel({ tab: this.currentTab, range });
      if (res?.filePath) Toast.success(t('file_saved', 'تم حفظ الملف') + ': ' + res.filePath);
      else Toast.error(t('file_not_created', 'لم يتم إنشاء الملف'));
    } catch (e) {
      Toast.error(e.message || t('error'));
    }
  }
};