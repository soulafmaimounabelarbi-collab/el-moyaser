// =============================================
// Exchanges Module (corrected)
// =============================================
const ExchangesModule = {
  exchanges: [],
  searchQuery: '',
  _searchTimer: null,

  // ---------- helpers ----------
  $(id) { return document.getElementById(id); },
  cur() { return Utils.curSymbol(); },
  esc(v) { return Utils.escapeHtml(String(v ?? '')); },
  money(v) { return (Math.round((Number(v) || 0) * 100) / 100).toFixed(2); },
  fmtDate(v) { return Utils.datetime ? Utils.datetime(v) : String(v || '').slice(0, 16); },
  get condLabel() { return { excellent: t('exch_cond_excellent'), good: t('exch_cond_good'), fair: t('exch_cond_fair'), poor: t('exch_cond_poor') }; },

  // ---------- page ----------
  async render() {
    const container = this.$('pageContainer');
    container.innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-title">
            <div class="page-title-icon">${Utils.icon('refresh', 22)}</div>
            <div>
              <span style="font-weight:800;font-size:1.4rem">${t('exchanges_title') || 'عمليات الاستبدال'}</span>
              <p style="font-size:0.85rem;color:var(--text-secondary);margin:2px 0 0">${t('exchanges_subtitle', 'إدارة عمليات استبدال الأجهزة القديمة بأخرى جديدة مع تسوية الفروق المالية والمخزون')}</p>
            </div>
          </div>
          <div class="page-actions">
            <button class="btn btn-primary" onclick="ExchangesModule.showNewExchange()">
              <span style="font-size:1.1rem">+</span> ${t('new_exchange') || 'عملية استبدال جديدة'}
            </button>
          </div>
        </div>

        <div id="exchangeStatsRow" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px;margin-bottom:16px">
          <div class="stat-card" style="background:var(--bg-secondary);padding:14px;border-radius:10px;border-right:4px solid var(--primary);box-shadow:0 2px 4px rgba(0,0,0,0.05)">
            <div style="font-size:0.8rem;color:var(--text-secondary);font-weight:600;display:flex;align-items:center;gap:6px">${Utils.icon('refresh', 14)} ${t('stat_total_exchanges', 'إجمالي العمليات')}</div>
            <div id="statTotalCount" style="font-size:1.6rem;font-weight:800;color:var(--text-primary);margin-top:4px">0</div>
          </div>
          <div class="stat-card" style="background:var(--bg-secondary);padding:14px;border-radius:10px;border-right:4px solid #f59e0b;box-shadow:0 2px 4px rgba(0,0,0,0.05)">
            <div style="font-size:0.8rem;color:var(--text-secondary);font-weight:600;display:flex;align-items:center;gap:6px">${Utils.icon('phone', 14)} ${t('stat_old_devices_val', 'قيمة الأجهزة القديمة')}</div>
            <div id="statTotalOld" style="font-size:1.6rem;font-weight:800;color:#f59e0b;margin-top:4px">0.00</div>
          </div>
          <div class="stat-card" style="background:var(--bg-secondary);padding:14px;border-radius:10px;border-right:4px solid #3b82f6;box-shadow:0 2px 4px rgba(0,0,0,0.05)">
            <div style="font-size:0.8rem;color:var(--text-secondary);font-weight:600;display:flex;align-items:center;gap:6px">${Utils.icon('box', 14)} ${t('stat_new_devices_val', 'مبيعات الأجهزة الجديدة')}</div>
            <div id="statTotalNew" style="font-size:1.6rem;font-weight:800;color:#3b82f6;margin-top:4px">0.00</div>
          </div>
          <div class="stat-card" style="background:var(--bg-secondary);padding:14px;border-radius:10px;border-right:4px solid #10b981;box-shadow:0 2px 4px rgba(0,0,0,0.05)">
            <div style="font-size:0.8rem;color:var(--text-secondary);font-weight:600;display:flex;align-items:center;gap:6px">${Utils.icon('cash', 14)} ${t('stat_exchange_profit', 'صافي الأرباح المحققة')}</div>
            <div id="statTotalProfit" style="font-size:1.6rem;font-weight:800;color:#10b981;margin-top:4px">0.00</div>
          </div>
        </div>

        <div style="display:flex;gap:10px;margin-bottom:14px;align-items:center;flex-wrap:wrap">
          <div style="position:relative;flex:1;min-width:240px">
            <span style="position:absolute;right:12px;top:50%;transform:translateY(-50%);color:var(--text-muted);display:flex">${Utils.icon('search', 16)}</span>
            <input type="text" class="form-control" id="exchangeSearchInput"
              placeholder="${this.esc(t('search_exchange_placeholder', 'البحث برقم العملية، اسم الزبون، الهاتف، أو الجهاز...'))}"
              style="padding-right:34px" oninput="ExchangesModule.onSearch(this.value)">
          </div>
          <button class="btn btn-secondary" onclick="ExchangesModule.load()" title="${this.esc(t('refresh'))}">${Utils.icon('refresh', 14)} ${t('refresh')}</button>
        </div>

        <div class="table-wrapper" id="exchangesTable">
          <div class="empty-state"><div class="loading-spinner"></div></div>
        </div>
      </div>`;

    await this.load();
  },

  async load() {
    try {
      Loading.show();
      const [exchanges, report] = await Promise.all([
        window.api.exchange.getExchanges({ search: this.searchQuery, limit: 300 }),
        window.api.exchange.getReport({})
      ]);
      Loading.hide();

      this.exchanges = Array.isArray(exchanges) ? exchanges : [];
      this.updateStats(report);
      this.renderTable(this.exchanges);
    } catch (err) {
      Loading.hide();
      console.error('Exchanges load error:', err);
      Toast.error(tf('exch_could_not_load_exchanges', (err.message || '')));
    }
  },

  updateStats(report = {}) {
    const cur = this.cur();
    const set = (id, text) => { const el = this.$(id); if (el) el.textContent = text; };
    set('statTotalCount', report.total_count || 0);
    set('statTotalOld', `${this.money(report.total_old_value)} ${cur}`);
    set('statTotalNew', `${this.money(report.total_new_value)} ${cur}`);
    set('statTotalProfit', `${this.money(report.total_profit)} ${cur}`);
  },

  // Server-side search, debounced
  onSearch(query) {
    clearTimeout(this._searchTimer);
    this._searchTimer = setTimeout(() => {
      this.searchQuery = (query || '').trim();
      this.load();
    }, 250);
  },

  renderTable(list) {
    const el = this.$('exchangesTable');
    if (!el) return;

    if (!list || !list.length) {
      el.innerHTML = `
        <div class="empty-state" style="padding:40px;text-align:center">
          <div class="empty-icon" style="margin-bottom:10px">${Utils.icon('refresh', 48)}</div>
          <div class="empty-title" style="font-weight:700;font-size:1.1rem;color:var(--text-secondary)">${t('exch_no_exchanges_recorded')}</div>
          <p style="color:var(--text-muted);font-size:0.9rem;margin-top:4px">${t('exch_click_the')} "+ ${t('new_exchange')}" ${t('exch_button_to_make_your_first_exchange')}</p>
        </div>`;
      return;
    }

    const cur = this.cur();
    const condColors = {
      excellent: ['#dcfce7', '#15803d'],
      good: ['#e0f2fe', '#0369a1'],
      fair: ['#fef3c7', '#b45309'],
      poor: ['#fee2e2', '#b91c1c']
    };

    el.innerHTML = `
      <table class="data-table" style="width:100%;border-collapse:collapse">
        <thead>
          <tr style="background:var(--bg-secondary);border-bottom:2px solid var(--border)">
            <th style="padding:10px">${t('th_exchange_no', 'رقم العملية')}</th>
            <th style="padding:10px">${t('date')}</th>
            <th style="padding:10px">${t('customer')}</th>
            <th style="padding:10px">${t('old_device', 'الجهاز القديم')}</th>
            <th style="padding:10px">${t('old_device_val', 'القيمة القديمة')}</th>
            <th style="padding:10px">${t('new_device', 'الجهاز الجديد')}</th>
            <th style="padding:10px">${t('new_device_price', 'سعر الجديد')}</th>
            <th style="padding:10px">${t('price_diff_settlement', 'فرق السعر والتسوية')}</th>
            <th style="padding:10px" title="${ta('exch_profit_on_the_new_device_sale')} = ${ta('exch_selling_price_purchase_price')}">${t('profit', 'ربح الجهاز الجديد')}</th>
            <th style="padding:10px;text-align:center">${t('actions')}</th>
          </tr>
        </thead>
        <tbody>
          ${list.map(e => {
      const cancelled = e.status === 'cancelled';
      const diff = Number(e.price_difference) || 0;
      const profit = Number(e.profit_loss) || 0;
      const [bg, fg] = condColors[e.old_product_condition] || condColors.fair;
      const condHtml = `<span class="badge" style="background:${bg};color:${fg}">${this.condLabel[e.old_product_condition] || this.esc(e.old_product_condition)}</span>`;

      let diffBadge;
      if (diff > 0) {
        const method = e.payment_method === 'debt' ? (' ' + t('exch_debt')) : (' ' + t('exch_cash'));
        diffBadge = `<span class="badge" style="background:#dcfce7;color:#15803d;font-weight:700">+${tf('exch_paid_by_the_customer', this.money(diff), cur, method)}</span>`;
      } else if (diff < 0) {
        diffBadge = `<span class="badge" style="background:#fee2e2;color:#b91c1c;font-weight:700">${tf('exch_refunded_to_the_customer', this.money(diff), cur)}</span>`;
      } else {
        diffBadge = `<span class="badge" style="background:var(--bg-secondary);color:var(--text-secondary)">${t('exch_equal_0_00')}</span>`;
      }

      const profitHtml = profit > 0
        ? `<span style="font-weight:700;color:#16a34a" title="${ta('exch_profit_on_the_new_device_selling')}">+${this.money(profit)} ${cur}</span>`
        : profit < 0
          ? `<span style="font-weight:700;color:#dc2626" title="${ta('exch_loss_on_the_new_device')}">${this.money(profit)} ${cur}</span>`
          : `<span style="color:var(--text-muted)">0.00</span>`;

      return `
              <tr style="border-bottom:1px solid var(--border);${cancelled ? 'opacity:0.5' : ''}">
                <td style="padding:10px">
                  <span style="font-family:monospace;font-weight:700;background:var(--bg-secondary);padding:3px 6px;border-radius:4px;font-size:0.85rem">${this.esc(e.exchange_number)}</span>
                  ${cancelled ? `<div><span class="badge" style="background:#fee2e2;color:#b91c1c;margin-top:4px">${t('rp_cancelled')}</span></div>` : ''}
                </td>
                <td style="padding:10px;font-size:0.82rem;color:var(--text-secondary)">${this.fmtDate(e.created_at)}</td>
                <td style="padding:10px">
                  <div style="font-weight:600">${this.esc(e.customer_name || t('exch_walk_in_customer'))}</div>
                  ${e.customer_phone ? `<div style="font-size:0.75rem;color:var(--text-muted)">${tf('exch_phone', this.esc(e.customer_phone))}</div>` : ''}
                </td>
                <td style="padding:10px">
                  <div style="font-weight:600">${this.esc(e.old_product_description)}</div>
                  <div style="margin-top:2px">${condHtml}</div>
                </td>
                <td style="padding:10px;font-weight:700;color:#f59e0b">${this.money(e.old_product_estimated_value)} ${cur}</td>
                <td style="padding:10px">
                  <div style="font-weight:600">${this.esc(e.new_product_name || '—')}</div>
                  ${e.new_product_barcode ? `<div style="font-size:0.75rem;color:var(--text-muted)">${tf('exch_barcode', this.esc(e.new_product_barcode))}</div>` : ''}
                </td>
                <td style="padding:10px;font-weight:700;color:#3b82f6">${this.money(e.new_product_price)} ${cur}</td>
                <td style="padding:10px">${diffBadge}</td>
                <td style="padding:10px">${profitHtml}</td>
                <td style="padding:10px;text-align:center">
                  <div style="display:inline-flex;gap:6px">
                    <button class="btn btn-sm btn-secondary" onclick="ExchangesModule.viewExchange(${Number(e.id)})" title="${ta('rp_view')}">${Utils.icon('eye', 14)}</button>
                    <button class="btn btn-sm btn-primary" onclick="ExchangesModule.printReceipt(${Number(e.id)})" title="${ta('exch_print_receipt')}">${Utils.icon('print', 14)}</button>
                    ${cancelled ? '' : `<button class="btn btn-sm btn-danger" onclick="ExchangesModule.deleteExchange(${Number(e.id)}, '${this.esc(e.exchange_number)}')" title="${ta('exch_cancel_operation')}">${Utils.icon('delete', 14)}</button>`}
                  </div>
                </td>
              </tr>`;
    }).join('')}
        </tbody>
      </table>`;
  },

  // ---------- New exchange modal ----------
  async showNewExchange() {
    try {
      Loading.show();
      const [customers, products] = await Promise.all([
        window.api.pos.getCustomers({}),
        window.api.pos.searchProducts({ q: '' })
      ]);
      Loading.hide();

      const cur = this.cur();

      Modal.open(t('new_exchange') || 'عملية استبدال جديدة', `
        <div style="display:flex;flex-direction:column;gap:14px">

          <div class="card" style="padding:12px;background:var(--bg-secondary);border-radius:8px">
            <div style="font-weight:700;margin-bottom:8px;display:flex;align-items:center;gap:6px">
              ${Utils.icon('user', 16)}<span>${t('rp_customer_info')}</span>
            </div>
            <select class="form-control" id="exCustomer" onchange="ExchangesModule.calcDiff()">
              <option value="">-- ${t('exch_walk_in_customer_not_specified')} --</option>
              ${(customers || []).map(c => `
                <option value="${Number(c.id)}">${this.esc(c.full_name)}${c.phone ? ` (${this.esc(c.phone)})` : ''}</option>
              `).join('')}
            </select>
          </div>

          <div class="card" style="padding:14px;background:var(--bg-secondary);border-radius:8px;border-right:3px solid #f59e0b">
            <div style="font-weight:700;margin-bottom:10px;color:#d97706;display:flex;align-items:center;gap:6px">
              ${Utils.icon('phone', 16)}<span>${t('exch_device_received_old')}</span>
            </div>
            <div style="display:grid;grid-template-columns:2fr 1fr;gap:10px;margin-bottom:10px">
              <div class="form-group" style="margin:0">
                <label style="font-size:0.85rem;font-weight:600">${t('exch_old_device_description_and_model')} *</label>
                <input class="form-control" id="exOldDesc" maxlength="200" placeholder="${ta('exch_e_g_iphone_11_pro_64gb')}">
              </div>
              <div class="form-group" style="margin:0">
                <label style="font-size:0.85rem;font-weight:600">${t('device_condition')}</label>
                <select class="form-control" id="exCondition">
                  <option value="good" selected>${t('exch_good')}</option>
                  <option value="excellent">${t('exch_excellent')}</option>
                  <option value="fair">${t('exch_fair')}</option>
                  <option value="poor">${t('exch_poor_has_defects')}</option>
                </select>
              </div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:flex-end">
              <div class="form-group" style="margin:0">
                <label style="font-size:0.85rem;font-weight:600">${tf('exch_estimated_value_of_the_old_device', this.esc(cur))} *</label>
                <input type="number" class="form-control" id="exOldValue" min="0" step="0.01" placeholder="0.00" oninput="ExchangesModule.calcDiff()">
              </div>
              <div class="form-group" style="margin:0;padding-bottom:6px">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-weight:600;font-size:0.85rem">
                  <input type="checkbox" id="exAddToInventory" onchange="ExchangesModule.toggleAddToInventory(this.checked)" style="width:18px;height:18px">
                  <span>${t('exch_add_the_old_device_to_stock')}</span>
                </label>
              </div>
            </div>
            <div id="exResaleRow" style="display:none;margin-top:10px;padding-top:10px;border-top:1px dashed var(--border)">
              <div class="form-group" style="margin:0;max-width:300px">
                <label style="font-size:0.85rem;font-weight:600">${tf('exch_suggested_shop_selling_price', this.esc(cur))}</label>
                <input type="number" class="form-control" id="exResalePrice" min="0" step="0.01" placeholder="${ta('exch_calculated_automatically_if_left_empty')}">
              </div>
            </div>
          </div>

          <div class="card" style="padding:14px;background:var(--bg-secondary);border-radius:8px;border-right:3px solid #3b82f6">
            <div style="font-weight:700;margin-bottom:10px;color:#2563eb;display:flex;align-items:center;gap:6px">
              ${Utils.icon('box', 16)}<span>${t('exch_device_or_product_handed_over_new')}</span>
            </div>
            <div style="display:grid;grid-template-columns:2fr 1fr;gap:10px">
              <div class="form-group" style="margin:0">
                <label style="font-size:0.85rem;font-weight:600">${t('exch_choose_from_stock_products')}</label>
                <select class="form-control" id="exNewProduct" onchange="ExchangesModule.onNewProduct(this.value)">
                  <option value="">-- ${t('exch_choose_the_product_from_stock')} --</option>
                  ${(products || []).map(p => {
        const qty = Number(p.quantity) || 0;
        return `<option value="${Number(p.id)}" data-price="${Number(p.selling_price) || 0}" data-cost="${Number(p.purchase_price) || 0}" data-qty="${qty}" ${qty <= 0 ? 'disabled' : ''}>
                      ${tf('exch_available', this.esc(p.name_ar), qty, this.money(p.selling_price), this.esc(cur))}
                    </option>`;
      }).join('')}
                </select>
              </div>
              <div class="form-group" style="margin:0">
                <label style="font-size:0.85rem;font-weight:600">${tf('exch_agreed_price_of_the_new_device', this.esc(cur))} *</label>
                <input type="number" class="form-control" id="exNewPrice" min="0" step="0.01" placeholder="0.00" oninput="ExchangesModule.calcDiff()">
              </div>
            </div>
          </div>

          <div class="card" style="padding:16px;background:var(--bg-surface);border:2px solid var(--border);border-radius:10px">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
              <div>
                <div style="font-size:0.85rem;color:var(--text-secondary);font-weight:600">${t('exch_price_difference_and_settlement')}</div>
                <div id="exDiffExplainer" style="font-size:0.95rem;font-weight:700;margin-top:2px">${t('exch_enter_the_old_device_value_and')}</div>
              </div>
              <div style="text-align:left">
                <div id="exDiffDisplay" style="font-size:1.8rem;font-weight:900;color:var(--primary);direction:ltr;text-align:right">0.00 ${this.esc(cur)}</div>
                <div id="exProfitDisplay" style="font-size:0.8rem;color:var(--text-muted);font-weight:600;margin-top:2px">${t('exch_choose_a_stock_product_to_calculate')}</div>
              </div>
            </div>

            <div id="exPaymentMethodBox" style="display:none;margin-top:14px;padding-top:12px;border-top:1px dashed var(--border)">
              <label style="font-size:0.85rem;font-weight:700;margin-bottom:6px;display:block">${t('exch_how_the_customer_pays_the_price')}</label>
              <div style="display:flex;gap:20px;align-items:center;flex-wrap:wrap">
                <label style="display:flex;align-items:center;gap:6px;cursor:pointer">
                  <input type="radio" name="exPayMethod" value="cash" checked onchange="ExchangesModule.onPayMethodChange(this.value)">
                  <span>${t('exch_cash_recorded_in_the_register_right')}</span>
                </label>
                <label style="display:flex;align-items:center;gap:6px;cursor:pointer">
                  <input type="radio" name="exPayMethod" value="debt" onchange="ExchangesModule.onPayMethodChange(this.value)">
                  <span>${t('exch_customer_debt_added_to_the_customers')}</span>
                </label>
              </div>
              <div id="exDebtDueDateRow" style="display:none;margin-top:10px">
                <label style="font-size:0.8rem;font-weight:600">${t('exch_debt_due_date_optional')}</label>
                <input type="date" class="form-control" id="exDueDate" style="max-width:240px">
              </div>
            </div>
          </div>

          <div class="form-group" style="margin:0">
            <label style="font-size:0.85rem;font-weight:600">${t('exch_additional_notes_or_conditions')}</label>
            <textarea class="form-control" id="exNotes" rows="2" placeholder="${ta('exch_accessories_defects_or_agreement')}"></textarea>
          </div>
        </div>
      `, `
        <button class="btn btn-secondary" onclick="Modal.close()">${t('cancel') || 'إلغاء'}</button>
        <button class="btn btn-primary" onclick="ExchangesModule.save(false)">${Utils.icon('save', 15)} ${t('exch_save_operation')}</button>
        <button class="btn btn-success" onclick="ExchangesModule.save(true)" style="background:#10b981;border-color:#10b981">${Utils.icon('print', 15)} ${t('exch_save_and_print_receipt')}</button>
      `, 'modal-lg');
    } catch (err) {
      Loading.hide();
      console.error('showNewExchange error:', err);
      Toast.error(t('exch_could_not_open_the_exchange_window'));
    }
  },

  toggleAddToInventory(checked) {
    const row = this.$('exResaleRow');
    if (row) row.style.display = checked ? 'block' : 'none';
    if (checked) {
      const oldVal = parseFloat(this.$('exOldValue')?.value) || 0;
      const resale = this.$('exResalePrice');
      if (resale && !resale.value && oldVal > 0) resale.value = (oldVal * 1.25).toFixed(2);
    }
  },

  onNewProduct(id) {
    const sel = this.$('exNewProduct');
    const opt = sel?.selectedOptions?.[0];
    const warn = this.$('exProductStockWarning');
    if (id && opt) {
      this.$('exNewPrice').value = opt.dataset.price || '';
    }
    this.calcDiff();
  },

  onPayMethodChange(method) {
    const row = this.$('exDebtDueDateRow');
    if (row) row.style.display = method === 'debt' ? 'block' : 'none';
  },

  calcDiff() {
    const cur = this.cur();
    const oldVal = parseFloat(this.$('exOldValue')?.value) || 0;
    const newPrice = parseFloat(this.$('exNewPrice')?.value) || 0;
    const diff = Math.round((newPrice - oldVal) * 100) / 100;

    const sel = this.$('exNewProduct');
    const opt = sel?.selectedOptions?.[0];
    const hasProduct = !!(sel?.value && opt);

    // Profit: shown only when a stock product is chosen (same rule as the server)
    const profitEl = this.$('exProfitDisplay');
    if (profitEl) {
      if (hasProduct) {
        const profit = newPrice - (parseFloat(opt.dataset.cost) || 0);
        profitEl.textContent = `${tf('exch_estimated_profit', profit >= 0 ? '+' : '', this.money(profit), cur)}`;
        profitEl.style.color = profit >= 0 ? '#10b981' : '#ef4444';
      } else {
        profitEl.textContent = t('exch_choose_a_stock_product_to_calculate');
        profitEl.style.color = 'var(--text-muted)';
      }
    }

    const diffDisplay = this.$('exDiffDisplay');
    const explainer = this.$('exDiffExplainer');
    const payBox = this.$('exPaymentMethodBox');
    if (!diffDisplay || !explainer) return;

    if (diff > 0) {
      diffDisplay.textContent = `+${this.money(diff)} ${cur}`;
      diffDisplay.style.color = '#16a34a';
      explainer.innerHTML = `<span style="color:#16a34a;font-weight:700">${tf('exch_amount_the_customer_pays_the_shop', this.money(diff), this.esc(cur))}</span>`;
      if (payBox) payBox.style.display = 'block';
    } else if (diff < 0) {
      diffDisplay.textContent = `-${this.money(-diff)} ${cur}`;
      diffDisplay.style.color = '#dc2626';
      explainer.innerHTML = `<span style="color:#dc2626;font-weight:700">${tf('exch_amount_the_shop_refunds_the_customer', this.money(-diff), this.esc(cur))}</span>`;
      if (payBox) payBox.style.display = 'none';
    } else {
      diffDisplay.textContent = `0.00 ${cur}`;
      diffDisplay.style.color = 'var(--text-secondary)';
      explainer.innerHTML = `<span style="color:var(--text-secondary)">${t('exch_both_values_are_equal_no_difference')}</span>`;
      if (payBox) payBox.style.display = 'none';
    }
  },

  // ---------- Save ----------
  async save(printAfter = false) {
    const oldDesc = this.$('exOldDesc')?.value?.trim();
    if (!oldDesc) return Toast.error(t('exch_describe_the_old_device_received'));

    const oldVal = parseFloat(this.$('exOldValue')?.value);
    const newPrice = parseFloat(this.$('exNewPrice')?.value);
    if (Number.isNaN(oldVal) || oldVal < 0) return Toast.error(t('exch_enter_a_valid_value_for_the'));
    if (Number.isNaN(newPrice) || newPrice < 0) return Toast.error(t('exch_enter_a_valid_price_for_the'));

    const diff = newPrice - oldVal;
    const payMethod = document.querySelector('input[name="exPayMethod"]:checked')?.value || 'cash';
    const customerId = this.$('exCustomer')?.value || null;
    if (diff > 0 && payMethod === 'debt' && !customerId) {
      return Toast.error(t('exch_to_record_the_difference_as_a'));
    }

    const addToInv = !!this.$('exAddToInventory')?.checked;

    const payload = {
      customer_id: customerId,
      old_product_description: oldDesc,
      old_product_condition: this.$('exCondition')?.value || 'fair',
      old_product_estimated_value: oldVal,
      new_product_id: this.$('exNewProduct')?.value || null,
      new_product_price: newPrice,
      payment_method: payMethod,
      due_date: payMethod === 'debt' ? (this.$('exDueDate')?.value || null) : null,
      add_to_inventory: addToInv,
      old_product_resale_price: addToInv ? (parseFloat(this.$('exResalePrice')?.value) || 0) : 0,
      notes: this.$('exNotes')?.value?.trim() || '',
      user_id: App?.currentUser?.id || null
      // profit is NOT sent: the server calculates it
    };

    try {
      Loading.show();
      const res = await window.api.exchange.createExchange(payload);
      Loading.hide();

      if (res?.success) {
        Modal.close();
        Toast.success(`${tf('exch_exchange_recorded', res.exchange_number)}`);
        await this.load();
        if (printAfter && res.id) this.printReceipt(res.id);
      } else {
        Toast.error(t('exch_could_not_save_the_exchange'));
      }
    } catch (err) {
      Loading.hide();
      console.error('createExchange error:', err);
      Toast.error(err.message || t('exch_error_while_saving'));
    }
  },

  // ---------- View modal ----------
  async viewExchange(id) {
    try {
      Loading.show();
      const exc = await window.api.exchange.getExchange(id);
      Loading.hide();
      if (!exc) return Toast.error(t('record_not_found'));

      const cur = this.cur();
      const diff = Number(exc.price_difference) || 0;
      const settlement = diff > 0
        ? (exc.payment_method === 'debt' ? t('exch_customer_debt') : t('exch_cash_in_register'))
        : diff < 0 ? t('exch_cash_refund_from_register') : t('exch_no_difference');
      const diffColor = diff > 0 ? '#16a34a' : diff < 0 ? '#dc2626' : 'var(--text-primary)';

      Modal.open(`${tf('exch_exchange_details', this.esc(exc.exchange_number))}`, `
        <div style="display:flex;flex-direction:column;gap:14px">
          <div style="display:flex;justify-content:space-between;align-items:center;background:var(--bg-secondary);padding:12px;border-radius:8px">
            <div>
              <div style="font-size:0.8rem;color:var(--text-secondary)">${t('th_exchange_no')}</div>
              <div style="font-family:monospace;font-weight:800;font-size:1.1rem">${this.esc(exc.exchange_number)}</div>
            </div>
            <div style="text-align:left">
              <div style="font-size:0.8rem;color:var(--text-secondary)">${t('th_datetime')}</div>
              <div style="font-weight:600">${this.fmtDate(exc.created_at)}</div>
            </div>
          </div>

          ${exc.status === 'cancelled' ? `<div style="background:#fee2e2;color:#b91c1c;padding:10px;border-radius:8px;font-weight:700">${tf('exch_this_operation_is_cancelled', exc.cancel_reason ? ': ' + this.esc(exc.cancel_reason) : '')}</div>` : ''}

          <div class="card" style="padding:12px;background:var(--bg-secondary);border-radius:8px">
            <div style="font-weight:700;margin-bottom:8px">${t('rp_customer_info')}</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:0.9rem">
              <div><strong>${t('exch_name')}</strong> ${this.esc(exc.customer_name || t('exch_walk_in_customer'))}</div>
              <div><strong>${t('exch_phone_2')}</strong> ${this.esc(exc.customer_phone || '—')}</div>
              <div><strong>${t('exch_staff_member')}</strong> ${this.esc(exc.user_name || '—')}</div>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div class="card" style="padding:12px;background:var(--bg-secondary);border-radius:8px;border-right:3px solid #f59e0b">
              <div style="font-weight:700;color:#d97706;margin-bottom:8px">${t('exch_old_device_received')}</div>
              <div style="font-size:0.9rem;display:flex;flex-direction:column;gap:6px">
                <div><strong>${t('exch_description')}</strong> ${this.esc(exc.old_product_description)}</div>
                <div><strong>${t('exch_condition')}</strong> ${this.condLabel[exc.old_product_condition] || this.esc(exc.old_product_condition)}</div>
                <div><strong>${t('exch_estimated_value')}</strong> <span style="font-weight:800;color:#f59e0b">${this.money(exc.old_product_estimated_value)} ${cur}</span></div>
              </div>
            </div>
            <div class="card" style="padding:12px;background:var(--bg-secondary);border-radius:8px;border-right:3px solid #3b82f6">
              <div style="font-weight:700;color:#2563eb;margin-bottom:8px">${t('exch_new_device_handed_over')}</div>
              <div style="font-size:0.9rem;display:flex;flex-direction:column;gap:6px">
                <div><strong>${t('exch_name')}</strong> ${this.esc(exc.new_product_name || '—')}</div>
                ${exc.new_product_barcode ? `<div><strong>${t('exch_barcode_2')}</strong> ${this.esc(exc.new_product_barcode)}</div>` : ''}
                <div><strong>${t('exch_agreed_price')}</strong> <span style="font-weight:800;color:#3b82f6">${this.money(exc.new_product_price)} ${cur}</span></div>
              </div>
            </div>
          </div>

          <div class="card" style="padding:14px;background:var(--bg-surface);border:2px solid var(--border);border-radius:8px">
            <div style="font-weight:700;margin-bottom:8px">${t('exch_financial_settlement')}</div>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;text-align:center">
              <div style="background:var(--bg-secondary);padding:8px;border-radius:6px">
                <div style="font-size:0.75rem;color:var(--text-secondary)">${t('th_price_diff')}</div>
                <div style="font-size:1.1rem;font-weight:800;color:${diffColor}">${diff > 0 ? '+' : ''}${this.money(diff)} ${cur}</div>
              </div>
              <div style="background:var(--bg-secondary);padding:8px;border-radius:6px">
                <div style="font-size:0.75rem;color:var(--text-secondary)">${t('exch_payment_settlement_method')}</div>
                <div style="font-size:0.95rem;font-weight:700">${settlement}</div>
              </div>
              <div style="background:var(--bg-secondary);padding:8px;border-radius:6px">
                <div style="font-size:0.75rem;color:var(--text-secondary)">${t('exch_shop_profit')}</div>
                <div style="font-size:1.1rem;font-weight:800;color:#10b981">${this.money(exc.profit_loss)} ${cur}</div>
              </div>
            </div>
          </div>

          ${exc.notes ? `<div style="background:var(--bg-secondary);padding:10px;border-radius:6px;font-size:0.85rem"><strong>${t('pd_notes')}</strong> ${this.esc(I18n.trData(exc.notes))}</div>` : ''}
        </div>
      `, `
        <button class="btn btn-secondary" onclick="Modal.close()">${t('close') || 'إغلاق'}</button>
        <button class="btn btn-primary" onclick="ExchangesModule.printReceipt(${Number(exc.id)})">${Utils.icon('print', 15)} ${t('exch_print_receipt')}</button>
      `, 'modal-md');
    } catch (err) {
      Loading.hide();
      console.error('viewExchange error:', err);
      Toast.error(t('exch_could_not_show_the_details'));
    }
  },

  // ---------- Receipt printing (no new window) ----------
  buildReceiptHtml(exc, shop) {
    const cur = this.cur();
    const diff = Number(exc.price_difference) || 0;
    const condMap = { excellent: t('cond_excellent'), good: t('condition_good'), fair: t('condition_fair'), poor: t('condition_poor') };
    const diffColor = diff > 0 ? '#15803d' : diff < 0 ? '#b91c1c' : '#111827';
    const diffNote = diff > 0
      ? `(${tf('exch_amount_paid_by_the_customer', exc.payment_method === 'debt' ? t('exch_recorded_as_debt') : t('exch_paid_in_cash'))}`
      : diff < 0 ? t('exch_cash_refunded_to_the_customer') : t('exch_values_are_equal');

    return `<!DOCTYPE html>
<html dir="${I18n.dir()}" lang="${I18n.getLang()}">
<head>
<meta charset="utf-8">
<title>${tf('exch_exchange_receipt', this.esc(exc.exchange_number))}</title>
<style>
  @page { margin: 8mm; size: A5; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; direction: ${I18n.dir()}; text-align: ${I18n.start()};
         margin: 0; padding: 14px; color: #111; background: #fff; font-size: 13px; }
  .header { text-align: center; border-bottom: 2px dashed #444; padding-bottom: 12px; margin-bottom: 14px; }
  .header h1 { font-size: 20px; margin: 0 0 4px; font-weight: 800; }
  .header p { margin: 2px 0; color: #555; font-size: 12px; }
  .badge { display:inline-block; padding:3px 12px; border-radius:12px; font-size:12px; font-weight:700; background:#e0e7ff; color:#3730a3; margin-top:6px; }
  .section { background:#f9fafb; border:1px solid #e5e7eb; border-radius:6px; padding:10px 12px; margin-bottom:12px; }
  .section-title { font-weight:700; font-size:12px; color:#4b5563; border-bottom:1px solid #e5e7eb; padding-bottom:4px; margin-bottom:8px; }
  .row { display:flex; justify-content:space-between; padding:4px 0; }
  .label { color:#6b7280; } .value { font-weight:600; color:#111827; }
  .table { width:100%; border-collapse:collapse; margin-top:8px; }
  .table th, .table td { border:1px solid #d1d5db; padding:6px 8px; font-size:12px; }
  .table th { background:#f3f4f6; text-align:${I18n.start()}; font-weight:700; }
  .diff-box { border:2px solid #1f2937; border-radius:8px; padding:10px; margin:12px 0; text-align:center; }
  .diff-title { font-size:12px; color:#4b5563; font-weight:600; }
  .diff-amount { font-size:22px; font-weight:800; margin-top:4px; }
  .diff-note { font-size:12px; font-weight:700; margin-top:2px; }
  .footer-note { font-size:10px; color:#6b7280; text-align:center; margin-top:16px; border-top:1px dashed #9ca3af; padding-top:8px; }
  .signatures { display:flex; justify-content:space-between; margin-top:28px; }
  .sig-box { width:45%; text-align:center; border-top:1px solid #9ca3af; padding-top:4px; font-size:11px; color:#4b5563; }
</style>
</head>
<body>
  <div class="header">
    <h1>${this.esc(shop.name)}</h1>
    ${shop.address ? `<p>${this.esc(shop.address)}</p>` : ''}
    ${shop.phone ? `<p>${tf('exch_phone', this.esc(shop.phone))}</p>` : ''}
    <div><span class="badge">${t('exch_exchange_receipt_2')}</span></div>
    <p style="margin-top:8px;font-size:11px;color:#6b7280">
      ${t('exch_operation_no')} <strong>${this.esc(exc.exchange_number)}</strong> &nbsp;|&nbsp;
      ${t('date_label')} <strong>${this.fmtDate(exc.created_at)}</strong>
    </p>
  </div>

  <div class="section">
    <div class="section-title">${t('rp_customer_info')}</div>
    <div class="row"><span class="label">${t('exch_customer_name')}</span><span class="value">${this.esc(exc.customer_name || t('exch_walk_in_customer'))}</span></div>
    ${exc.customer_phone ? `<div class="row"><span class="label">${t('exch_phone_number')}</span><span class="value">${this.esc(exc.customer_phone)}</span></div>` : ''}
    ${exc.user_name ? `<div class="row"><span class="label">${t('exch_seller_staff')}</span><span class="value">${this.esc(exc.user_name)}</span></div>` : ''}
  </div>

  <table class="table">
    <thead>
      <tr><th>${t('exch_description_2')}</th><th>${t('exch_device_model')}</th><th>${t('status')}</th><th style="text-align:left">${tf('exch_amount', this.esc(cur))}</th></tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>${t('exch_device_received_old')}</strong></td>
        <td>${this.esc(exc.old_product_description)}</td>
        <td>${condMap[exc.old_product_condition] || this.esc(exc.old_product_condition)}</td>
        <td style="text-align:left;font-weight:700">${this.money(exc.old_product_estimated_value)}</td>
      </tr>
      <tr>
        <td><strong>${t('exch_device_handed_over_new')}</strong></td>
        <td>${this.esc(exc.new_product_name || '—')}</td>
        <td>${t('exch_new')}</td>
        <td style="text-align:left;font-weight:700">${this.money(exc.new_product_price)}</td>
      </tr>
    </tbody>
  </table>

  <div class="diff-box">
    <div class="diff-title">${t('exch_price_difference_to_settle')}</div>
    <div class="diff-amount" style="color:${diffColor}">${diff > 0 ? '+' : ''}${this.money(diff)} ${this.esc(cur)}</div>
    <div class="diff-note">${diffNote}</div>
  </div>

  ${exc.notes ? `<div class="section" style="margin-top:8px"><div class="section-title">${t('notes')}</div><div style="font-size:11px">${this.esc(I18n.trData(exc.notes))}</div></div>` : ''}

  <div class="signatures">
    <div class="sig-box">${t('exch_customer_signature')}</div>
    <div class="sig-box">${t('exch_shop_stamp_and_signature')}</div>
  </div>

  <div class="footer-note">
    ${t('exch_the_old_device_was_inspected_and')}
  </div>
</body>
</html>`;
  },

  // Prints through a hidden iframe: no popup, and nothing stays open afterwards.
  printHtml(html) {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();

    const cleanup = () => setTimeout(() => iframe.remove(), 500);
    iframe.contentWindow.onafterprint = cleanup;

    // Give the document time to lay out before printing
    setTimeout(() => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (err) {
        console.error('print error:', err);
        Toast.error(t('rp_print_failed'));
        cleanup();
      }
    }, 300);
  },

  async printReceipt(id) {
    try {
      Loading.show();
      const exc = await window.api.exchange.getExchange(id);
      Loading.hide();
      if (!exc) return Toast.error(t('record_not_found'));

      const shop = {
        name: App?.settings?.shop_name || t('exch_repair_and_services_shop'),
        phone: App?.settings?.shop_phone || '',
        address: App?.settings?.shop_address || ''
      };
      this.printHtml(this.buildReceiptHtml(exc, shop));
    } catch (err) {
      Loading.hide();
      console.error('printReceipt error:', err);
      Toast.error(t('exch_could_not_prepare_the_receipt_for'));
    }
  },

  // ---------- Cancel ----------
  deleteExchange(id, exchangeNumber) {
    Modal.confirm(
      `${tf('exch_cancel_exchange', this.esc(exchangeNumber))}<br>
       <small style="color:var(--danger)">${t('exch_the_new_device_goes_back_to')}</small>`,
      async () => {
        try {
          Loading.show();
          await window.api.exchange.deleteExchange(id, App?.currentUser?.id || null);
          Loading.hide();
          Toast.success(t('exch_exchange_cancelled_stock_and_cash_register'));
          await this.load();
        } catch (err) {
          Loading.hide();
          console.error('deleteExchange error:', err);
          Toast.error(err.message || t('exch_error_while_cancelling'));
        }
      }
    );
  }
};