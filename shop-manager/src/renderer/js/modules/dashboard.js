// =============================================
// Dashboard Module (Fixed & Hardened)
// =============================================
const DashboardModule = {

  _clockInterval: null,
  _resizeHandler: null,
  _resizeTimeout: null,
  _lastData: null,

  async render() {
    const container = document.getElementById('pageContainer');
    container.innerHTML = `
      <div class="page" id="dashboardPage">
        <div class="page-header">
          <div class="page-title">
            <div class="page-title-icon">${Utils.icon('chart', 22)}</div>
            <span data-i18n="dashboard_title">${t('dashboard_title')}</span>
          </div>
          <div class="page-actions">
            <span style="color:var(--text-muted);font-size:0.85rem" id="dashDateTime"></span>
            <button class="btn btn-secondary btn-sm" onclick="DashboardModule.load()">${Utils.icon('refresh', 14)} ${t('refresh')}</button>
          </div>
        </div>

        <!-- Stats Grid -->
        <div class="stats-grid" id="statsGrid">
          ${this.skeletonStats()}
        </div>

        <!-- Charts + Recent -->
        <div class="charts-grid">
          <div class="card">
            <div class="card-header">
              <span class="card-title">${t('sales_last_7_days', 'مبيعات آخر 7 أيام')}</span>
            </div>
            <canvas id="salesChart" height="200"></canvas>
          </div>
          <div class="card">
            <div class="card-header">
              <span class="card-title">${t('repairs_status_chart', 'حالات الصيانة')}</span>
            </div>
            <canvas id="repairsChart" height="200"></canvas>
          </div>
        </div>

        <!-- Recent Tables -->
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:16px">
          <div class="card">
            <div class="card-header">
              <span class="card-title">${t('recent_sales')}</span>
              <button class="btn btn-sm btn-outline" onclick="App.navigate('pos')">${t('details')}</button>
            </div>
            <div id="recentSalesTable"></div>
          </div>
          <div class="card">
            <div class="card-header">
              <span class="card-title">${t('recent_repairs')}</span>
              <button class="btn btn-sm btn-outline" onclick="App.navigate('repairs')">${t('details')}</button>
            </div>
            <div id="recentRepairsTable"></div>
          </div>
        </div>

        <!-- Alerts -->
        <div id="dashboardAlerts" style="margin-top:16px"></div>
      </div>
    `;

    this.startClock();
    this.attachResizeListener();
    await this.load();
  },

  // -------------------------------------------
  // تنظيف الموارد عند مغادرة الصفحة (مهم جداً)
  // -------------------------------------------
  destroy() {
    if (this._clockInterval) {
      clearInterval(this._clockInterval);
      this._clockInterval = null;
    }
    if (this._resizeHandler) {
      window.removeEventListener('resize', this._resizeHandler);
      this._resizeHandler = null;
    }
    if (window.salesChartInst) {
      window.salesChartInst = null;
    }
    this._lastData = null;
  },

  skeletonStats() {
    return Array(7).fill(0).map(() => `
      <div class="stat-card">
        <div class="stat-icon skeleton" style="width:52px;height:52px"></div>
        <div class="stat-info">
          <div class="skeleton" style="height:28px;width:80px;margin-bottom:8px"></div>
          <div class="skeleton" style="height:14px;width:100px"></div>
        </div>
      </div>
    `).join('');
  },

  // -------------------------------------------
  // حالة الخطأ بدل ترك الـ Skeleton أو بيانات قديمة
  // -------------------------------------------
  renderErrorState() {
    const statsEl = document.getElementById('statsGrid');
    if (statsEl) {
      statsEl.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;padding:30px">
          <div class="empty-icon" style="color:var(--danger)">${Utils.icon('alert', 36, 1.5)}</div>
          <div class="empty-subtitle">${t('load_error', 'تعذر تحميل بيانات لوحة التحكم')}</div>
          <button class="btn btn-sm btn-primary" style="margin-top:10px" onclick="DashboardModule.load()">
            ${Utils.icon('refresh', 14)} ${t('retry', 'إعادة المحاولة')}
          </button>
        </div>
      `;
    }
    ['recentSalesTable', 'recentRepairsTable'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = `<div class="empty-state" style="padding:20px"><div class="empty-subtitle">${t('load_error', 'تعذر تحميل البيانات')}</div></div>`;
    });
  },

  startClock() {
    const el = document.getElementById('dashDateTime');
    if (!el) return;

    // ✅ إيقاف المؤقت السابق قبل إنشاء واحد جديد
    if (this._clockInterval) {
      clearInterval(this._clockInterval);
      this._clockInterval = null;
    }

    const update = () => {
      const target = document.getElementById('dashDateTime');
      if (!target) { // الصفحة لم تعد موجودة -> أوقف المؤقت تلقائياً
        clearInterval(this._clockInterval);
        this._clockInterval = null;
        return;
      }
      const lang = (typeof I18n !== 'undefined' && I18n.getLang) ? I18n.getLang() : 'ar';
      const loc = lang === 'ar' ? 'ar-DZ' : (lang === 'fr' ? 'fr-FR' : 'en-US');
      target.textContent = new Date().toLocaleString(loc, {
        weekday: 'long', year: 'numeric', month: 'long',
        day: 'numeric', hour: '2-digit', minute: '2-digit'
      });
    };
    update();
    this._clockInterval = setInterval(update, 1000);
  },

  // -------------------------------------------
  // إعادة رسم المخططات عند تغيير حجم النافذة
  // -------------------------------------------
  attachResizeListener() {
    if (this._resizeHandler) {
      window.removeEventListener('resize', this._resizeHandler);
    }
    this._resizeHandler = () => {
      clearTimeout(this._resizeTimeout);
      this._resizeTimeout = setTimeout(() => {
        if (this._lastData) this.renderCharts(this._lastData);
      }, 200); // debounce
    };
    window.addEventListener('resize', this._resizeHandler);
  },

  async load() {
    // إظهار Skeleton أثناء إعادة التحميل اليدوي
    const statsEl = document.getElementById('statsGrid');
    if (statsEl) statsEl.innerHTML = this.skeletonStats();

    try {
      const data = await window.api.report.getDashboard();
      if (!data || typeof data !== 'object') {
        throw new Error('Invalid dashboard data');
      }
      this._lastData = data;
      this.renderStats(data);
      this.renderRecentSales(Array.isArray(data.recentSales) ? data.recentSales : []);
      this.renderRecentRepairs(Array.isArray(data.recentRepairs) ? data.recentRepairs : []);
      this.renderAlerts(data);
      this.renderCharts(data);
    } catch (e) {
      console.error('Dashboard error:', e);
      Toast.error(t('load_error', 'فشل تحميل لوحة التحكم'));
      this.renderErrorState();
    }
  },

  // -------------------------------------------
  // دالة مساعدة للتحقق من صحة الأرقام
  // -------------------------------------------
  safeNum(val, fallback = 0) {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  },

  renderStats(data) {
    const el = document.getElementById('statsGrid');
    if (!el) return;

    // ✅ التحقق من وجود App.settings قبل الاستخدام
    const cur = Utils.curSymbol();

    const todayRevenue = this.safeNum(data.todayRevenue);
    const todaySalesCount = this.safeNum(data.todaySalesCount);
    const pendingRepairs = this.safeNum(data.pendingRepairs);
    const readyRepairs = this.safeNum(data.readyRepairs);
    const lowStockCount = this.safeNum(data.lowStockCount);
    const expiringProducts = this.safeNum(data.expiringProducts);
    const totalCustomers = this.safeNum(data.totalCustomers);

    el.innerHTML = `
      <div class="stat-card primary">
        <div class="stat-icon">${Utils.icon('cash', 24)}</div>
        <div class="stat-info">
          <div class="stat-value">${Utils.currency(todayRevenue)}</div>
          <div class="stat-label">${t('today_revenue')}</div>
        </div>
      </div>
      <div class="stat-card success">
        <div class="stat-icon">${Utils.icon('cart', 24)}</div>
        <div class="stat-info">
          <div class="stat-value">${todaySalesCount}</div>
          <div class="stat-label">${t('today_sales')}</div>
        </div>
      </div>
      <div class="stat-card warning" style="cursor:pointer" onclick="App.navigate('repairs')">
        <div class="stat-icon">${Utils.icon('wrench', 24)}</div>
        <div class="stat-info">
          <div class="stat-value">${pendingRepairs}</div>
          <div class="stat-label">${t('pending_repairs')}</div>
        </div>
      </div>
      <div class="stat-card info" style="cursor:pointer" onclick="App.navigate('repairs')">
        <div class="stat-icon">${Utils.icon('check', 24)}</div>
        <div class="stat-info">
          <div class="stat-value">${readyRepairs}</div>
          <div class="stat-label">${t('ready_repairs')}</div>
        </div>
      </div>
      <div class="stat-card danger" style="cursor:pointer" onclick="App.navigate('inventory', { filter: 'low' })" title="${t('low_stock')}">
        <div class="stat-icon">${Utils.icon('box', 24)}</div>
        <div class="stat-info">
          <div class="stat-value">${lowStockCount}</div>
          <div class="stat-label">${t('low_stock')}</div>
        </div>
      </div>
      <div class="stat-card warning" style="cursor:pointer" onclick="App.navigate('inventory', { filter: 'expiring' })" title="${t('expiring_soon') || 'قريب من انتهاء الصلاحية'}">
        <div class="stat-icon" style="color:#d97706">${Utils.icon('alert', 24)}</div>
        <div class="stat-info">
          <div class="stat-value" style="color:#d97706">${expiringProducts}</div>
          <div class="stat-label">${t('expiring_soon') || 'قريب من انتهاء الصلاحية'}</div>
        </div>
      </div>
      <div class="stat-card success" style="cursor:pointer" onclick="App.navigate('customers')">
        <div class="stat-icon">${Utils.icon('users', 24)}</div>
        <div class="stat-info">
          <div class="stat-value">${totalCustomers}</div>
          <div class="stat-label">${t('total_customers')}</div>
        </div>
      </div>
    `;
  },

  renderRecentSales(sales) {
    const el = document.getElementById('recentSalesTable');
    if (!el) return;
    if (!sales.length) {
      el.innerHTML = `<div class="empty-state" style="padding:20px"><div class="empty-icon">${Utils.icon('cart', 32, 1.5)}</div><div class="empty-subtitle">${t('noData')}</div></div>`;
      return;
    }
    el.innerHTML = `
      <table class="data-table">
        <thead><tr><th>${t('invoice_number')}</th><th>${t('total')}</th><th>${t('date')}</th></tr></thead>
        <tbody>
          ${sales.slice(0, 5).map(s => `
            <tr>
              <td><code style="font-size:0.8rem">${Utils.escapeHtml(String(s.invoice_number ?? ''))}</code></td>
              <td style="font-weight:700;color:var(--success)">${Utils.currency(this.safeNum(s.final_amount))}</td>
              <td style="font-size:0.8rem;color:var(--text-muted)">${Utils.escapeHtml(Utils.datetime(s.created_at))}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  },

  renderRecentRepairs(repairs) {
    const el = document.getElementById('recentRepairsTable');
    if (!el) return;
    if (!repairs.length) {
      el.innerHTML = `<div class="empty-state" style="padding:20px"><div class="empty-icon">${Utils.icon('wrench', 32, 1.5)}</div><div class="empty-subtitle">${t('noData')}</div></div>`;
      return;
    }
    el.innerHTML = `
      <table class="data-table">
        <thead><tr><th>${t('ticket_number')}</th><th>${t('device_type')}</th><th>${t('status')}</th></tr></thead>
        <tbody>
          ${repairs.slice(0, 5).map(r => `
            <tr>
              <td><code style="font-size:0.8rem">${Utils.escapeHtml(String(r.ticket_number ?? ''))}</code></td>
              <td>${Utils.escapeHtml(r.device_type ?? '')}</td>
              <td>${Utils.statusBadge(r.status)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  },

  renderAlerts(data) {
    const el = document.getElementById('dashboardAlerts');
    if (!el) return;
    let html = '';

    const lowStockCount = this.safeNum(data.lowStockCount);
    const readyRepairs = this.safeNum(data.readyRepairs);
    const expiringProducts = this.safeNum(data.expiringProducts);

    if (lowStockCount > 0) {
      const text = (t('low_stock_alert_text') || 'يوجد {count} منتج بمخزون منخفض.').replace('{count}', `<strong>${lowStockCount}</strong>`);
      html += `<div class="alert alert-warning"><span style="display:inline-flex;margin-inline-end:8px">${Utils.icon('alert', 16, 2)}</span>${text} <button class="btn btn-sm btn-warning" onclick="App.navigate('inventory')" style="margin-inline-start:10px">${t('view_inventory') || 'عرض المخزون'}</button></div>`;
    }
    if (readyRepairs > 0) {
      const text = (t('ready_repairs_alert_text') || 'يوجد {count} جهاز جاهز للتسليم.').replace('{count}', `<strong>${readyRepairs}</strong>`);
      html += `<div class="alert alert-info"><span style="display:inline-flex;margin-inline-end:8px">${Utils.icon('info', 16, 2)}</span>${text} <button class="btn btn-sm btn-outline" onclick="App.navigate('repairs')" style="margin-inline-start:10px">${t('view_repairs') || 'عرض الصيانة'}</button></div>`;
    }
    if (expiringProducts > 0) {
      const text = (t('expiring_alert_text') || 'يوجد {count} منتج قارب على انتهاء الصلاحية.').replace('{count}', `<strong>${expiringProducts}</strong>`);
      html += `<div class="alert alert-danger" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div><span style="display:inline-flex;margin-inline-end:8px">${Utils.icon('alert', 16, 2)}</span>${text}</div>
        <button class="btn btn-sm btn-danger" onclick="App.navigate('inventory', { filter: 'expiring' })" style="margin-inline-start:10px">${t('view_inventory') || 'عرض المخزون'}</button>
      </div>`;
    }
    el.innerHTML = html;
  },

  renderCharts(data) {
    const salesCtx = document.getElementById('salesChart');
    if (!salesCtx) return;
    if (window.salesChartInst) {
      window.salesChartInst.destroy?.();
      window.salesChartInst = null;
    }

    const weekSales = Array.isArray(data.weekSales) ? data.weekSales : [];
    const labels = weekSales.map(d => (d && d.day) ? String(I18n.trData(d.day)) : '');
    const values = weekSales.map(d => this.safeNum(d && d.total));

    this.drawBarChart(salesCtx, labels, values, '#6366f1');

    const repairsCtx = document.getElementById('repairsChart');
    if (!repairsCtx) return;
    const repairData = (data.repairsByStatus && typeof data.repairsByStatus === 'object')
      ? data.repairsByStatus : {};
    this.drawDonutChart(repairsCtx, repairData);
  },

  drawBarChart(canvas, labels, values, color) {
    const ctx = canvas.getContext('2d');
    const W = canvas.offsetWidth || 400;
    const H = 200;
    canvas.width = W;
    canvas.height = H;

    // ✅ مسح الرسم القديم دائماً قبل الرسم الجديد
    ctx.clearRect(0, 0, W, H);

    const safeValues = values.map(v => this.safeNum(v, 0));
    const max = Math.max(...safeValues, 1);
    const barW = (W - 40) / Math.max(labels.length, 1);
    const pad = 30;

    safeValues.forEach((v, i) => {
      const barH = ((v / max) * (H - pad - 10));
      const x = 20 + i * barW + barW * 0.1;
      const y = H - pad - barH;
      const bW = barW * 0.8;

      const grad = ctx.createLinearGradient(0, y, 0, H - pad);
      grad.addColorStop(0, color);
      grad.addColorStop(1, color + '60');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x, y, bW, Math.max(barH, 0), [4, 4, 0, 0]);
      ctx.fill();

      ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--text-muted') || '#94a3b8';
      ctx.font = '10px Cairo, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(labels[i] || '', x + bW / 2, H - 10);
    });
  },

  drawDonutChart(canvas, data) {
    const ctx = canvas.getContext('2d');
    const W = canvas.offsetWidth || 200;
    const H = 200;
    canvas.width = W;
    canvas.height = H;

    // ✅ مسح الرسم القديم قبل إعادة الرسم (الإصلاح الأساسي هنا)
    ctx.clearRect(0, 0, W, H);

    const colors = { received: '#06b6d4', checking: '#f59e0b', repairing: '#6366f1', ready: '#22c55e', delivered: '#94a3b8', cancelled: '#ef4444' };
    const labels = { received: t('status_received'), checking: t('status_checking'), repairing: t('status_repairing'), ready: t('status_ready'), delivered: t('status_delivered'), cancelled: t('status_cancelled') };

    const safeEntries = Object.entries(data).map(([k, v]) => [k, this.safeNum(v, 0)]);
    const total = safeEntries.reduce((a, [, v]) => a + v, 0);

    if (total === 0) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '14px Cairo';
      ctx.textAlign = 'center';
      ctx.fillText(t('noData'), W / 2, H / 2);
      return;
    }

    let startAngle = -Math.PI / 2;
    const cx = W / 2, cy = H / 2, r = Math.min(W, H) / 2 - 20;
    const innerR = r * 0.55;

    safeEntries.forEach(([key, val]) => {
      if (!val) return;
      const slice = (val / total) * 2 * Math.PI;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, startAngle, startAngle + slice);
      ctx.closePath();
      ctx.fillStyle = colors[key] || '#6366f1';
      ctx.fill();
      startAngle += slice;
    });

    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, 2 * Math.PI);
    ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--surface') || '#fff';
    ctx.fill();

    ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--text-primary') || '#000';
    ctx.font = 'bold 20px Cairo';
    ctx.textAlign = 'center';
    ctx.fillText(total, cx, cy + 4);
    ctx.font = '11px Cairo';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(t('total', 'إجمالي'), cx, cy + 20);
  },
};