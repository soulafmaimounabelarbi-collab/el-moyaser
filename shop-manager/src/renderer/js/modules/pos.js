// =============================================
// POS Module - Point of Sale
// =============================================
const POSModule = {
  cart: [],
  customers: [],
  products: [],
  selectedCustomer: null,
  paymentMethod: 'cash',
  discountPercent: 0,
  discountType: 'percent', // 'percent' or 'fixed'
  lastSale: null,
  _userEditedCashPaid: false,
  _subtotal: 0,
  _discountAmt: 0,
  _taxAmt: 0,
  _total: 0,

  async render() {
    const container = document.getElementById('pageContainer');
    const cur = Utils.curSymbol();

    container.innerHTML = `
      <div class="page" style="padding:16px">
        <div class="page-header" style="margin-bottom:12px">
          <div class="page-title">
            <div class="page-title-icon">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>
            </div>
            <span>${t('pos_title')}</span>
          </div>
          <div class="page-actions">
            <button class="btn btn-info btn-sm" onclick="POSModule.openHandwrittenInvoiceScannerModal()" title="${ta('pos_photograph_a_handwritten_invoice_and_turn')}" style="font-weight:700;display:inline-flex;align-items:center;gap:5px">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
              <span>${t('pos_scan_handwritten_invoice')}</span>
            </button>
            <button class="btn btn-warning btn-sm" onclick="POSModule.openManualSaleModal()" title="${ta('pos_manual_sale_without_barcode_or_stock')}" style="font-weight:700">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              <span>${t('manual_sale', 'بيع يدوي')}</span>
              <kbd style="font-size:0.68rem;margin-right:2px;background:rgba(0,0,0,0.2);color:#fff">F2</kbd>
            </button>
            <button class="btn btn-primary btn-sm" onclick="POSModule.reprintLastReceipt()" title="${t('reprint_last_receipt')} (Ctrl+P)">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
              <span>${t('reprint_last_receipt', 'طباعة آخر وصل')}</span>
              <kbd style="font-size:0.68rem;margin-right:2px;background:rgba(0,0,0,0.2);color:#fff">Ctrl+P</kbd>
            </button>
            <button class="btn btn-secondary btn-sm" onclick="POSModule.showSalesHistory()">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
              <span>${t('sales_history', 'سجل المبيعات')}</span>
            </button>
            <button class="btn btn-warning btn-sm" onclick="POSModule.openReturnModal()" title="${t('sales_returns')}" style="font-weight:700">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
              <span>${t('sales_returns', 'استرجاع مبيعات')}</span>
            </button>
          </div>
        </div>

        <div class="pos-layout">
          <!-- Products Section -->
          <div class="pos-products">
            <!-- Search + Manual Sale + Customer -->
            <div style="display:grid;grid-template-columns:1fr auto 240px;gap:8px;margin-bottom:12px;align-items:center">
              <div class="search-input-wrap">
                <span class="search-icon">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                </span>
                <input type="text" class="search-input" id="posSearch"
                  placeholder="${t('search_product')}"
                  oninput="POSModule.onSearch(this.value)"
                  onkeydown="POSModule.onSearchKey(event)">
              </div>
              <button class="btn btn-secondary btn-sm" onclick="POSModule.openManualSaleModal()" title="${t('manual_item')} (F2)" style="display:flex;align-items:center;gap:5px;font-weight:700;height:38px;padding:0 12px;white-space:nowrap;border:1px dashed var(--border)">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                <span>${t('manual_item', 'بند يدوي')}</span>
              </button>
              <div style="display:flex;gap:4px">
                <select class="form-control" id="posCustomer" onchange="POSModule.selectCustomer(this.value)" style="flex:1">
                  <option value="">${t('anonymous_customer')}</option>
                </select>
                <button class="btn btn-secondary btn-sm" onclick="POSModule.quickAddCustomer()" title="${ta('rp_quick_customer_title')}" style="padding:0 10px;font-weight:bold">+</button>
              </div>
            </div>

            <!-- Product Grid -->
            <div id="posProductGrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;overflow-y:auto;max-height:calc(100vh - 260px)">
              <div class="empty-state"><div class="loading-spinner"></div></div>
            </div>
          </div>

          <!-- Cart Section -->
          <div class="pos-cart">
            <div class="pos-cart-inner">
              <div style="padding:12px 16px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">
                <span style="font-weight:700;font-size:1rem;display:inline-flex;align-items:center;gap:6px">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>
                  <span>${t('cart')}</span>
                </span>
                <button class="btn btn-sm btn-outline danger" onclick="POSModule.clearCart()" title="${t('clear_cart')}" style="padding:4px 8px;font-size:0.75rem">${t('clear_cart', 'مسح السلة')}</button>
              </div>

              <div class="cart-items" id="cartItems">
                <div class="empty-state" style="padding:30px">
                  <div class="empty-icon" style="opacity:0.3;display:flex;justify-content:center;margin-bottom:8px">
                    <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>
                  </div>
                  <div class="empty-subtitle">${t('cart_empty_hint', 'أضف منتجات للسلة')}</div>
                </div>
              </div>

              <div class="cart-totals">
                <!-- Subtotal -->
                <div class="total-row">
                  <span>${t('subtotal')}</span>
                  <span id="cartSubtotal" style="font-weight:700">0.00 ${cur}</span>
                </div>

                <!-- Discount -->
                <div class="total-row">
                  <span style="display:inline-flex;align-items:center;gap:4px">
                    ${t('discount')}
                    <input type="number" id="discountInput" value="0" min="0" step="any"
                      style="width:58px;border:1px solid var(--border);border-radius:4px;background:var(--bg-secondary);color:var(--text-primary);padding:2px 4px;font-size:0.8rem;text-align:center"
                      oninput="POSModule.updateTotals()">
                    <select id="discountType"
                      style="border:1px solid var(--border);border-radius:4px;background:var(--bg-secondary);color:var(--text-primary);padding:2px;font-size:0.75rem"
                      onchange="POSModule.updateTotals()">
                      <option value="percent">%</option>
                      <option value="fixed">${cur}</option>
                    </select>
                  </span>
                  <span id="cartDiscount" style="color:var(--danger);font-weight:700">-0.00 ${cur}</span>
                </div>

                <!-- Tax (Conditional) -->
                <div class="total-row" id="taxRow" style="display:none">
                  <span id="taxLabel">${t('tax')}</span>
                  <span id="cartTax" style="color:var(--info);font-weight:700">+0.00 ${cur}</span>
                </div>

                <!-- Grand Total -->
                <div class="total-row grand">
                  <span style="font-size:1.05rem">${t('grand_total')}</span>
                  <span id="cartTotal" style="font-size:1.35rem;font-weight:800;color:var(--success)">0.00 ${cur}</span>
                </div>

                <!-- Payment Methods -->
                <div class="payment-methods">
                  <button class="pay-method-btn active" id="pmCash" onclick="POSModule.setPayment('cash')" type="button">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/></svg>
                    <span>${t('cash')}</span>
                  </button>
                  <button class="pay-method-btn" id="pmCredit" onclick="POSModule.setPayment('credit')" type="button">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
                    <span>${t('credit')}</span>
                  </button>
                  <button class="pay-method-btn" id="pmPending" onclick="POSModule.setPayment('pending')" type="button" title="${ta('pos_pending_sale_the_customer_took_the')}" style="border-color:var(--warning);color:var(--warning)">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                    <span>${t('pos_pending')}</span>
                  </button>
                </div>

                <!-- CASH PAYMENT DETAILS -->
                <div id="cashPaidSection" style="margin-bottom:8px">
                  <div class="total-row" style="align-items:center;margin-bottom:6px">
                    <span>${t('amount_paid')}</span>
                    <div style="display:flex;gap:4px;align-items:center">
                      <input type="number" id="cashPaid" min="0" step="0.01"
                        style="width:110px;border:1px solid var(--border);border-radius:6px;background:var(--bg-secondary);color:var(--text-primary);padding:6px 8px;font-size:0.95rem;text-align:center;font-weight:700;font-family:var(--font)"
                        oninput="POSModule.onCashPaidInput(this.value)">
                      <button class="btn btn-sm btn-outline" onclick="POSModule.setExactCash()" type="button" title="${t('exact_amount')}" style="padding:4px 6px;font-size:0.75rem">${t('exact_amount', 'بالضبط')}</button>
                    </div>
                  </div>
                  <!-- Quick Cash Buttons -->
                  <div style="display:flex;gap:4px;justify-content:flex-end;margin-bottom:6px" id="quickCashButtons">
                    <button class="btn btn-sm btn-secondary" onclick="POSModule.addCashBill(500)" type="button" style="padding:2px 6px;font-size:0.72rem">+500</button>
                    <button class="btn btn-sm btn-secondary" onclick="POSModule.addCashBill(1000)" type="button" style="padding:2px 6px;font-size:0.72rem">+1000</button>
                    <button class="btn btn-sm btn-secondary" onclick="POSModule.addCashBill(2000)" type="button" style="padding:2px 6px;font-size:0.72rem">+2000</button>
                  </div>
                  <!-- Change row -->
                  <div class="total-row">
                    <span id="cartChangeLabel">${t('change')}</span>
                    <span id="cartChange" style="font-weight:800;font-size:1rem;color:var(--success)">0.00 ${cur}</span>
                  </div>
                </div>

                <!-- CREDIT PAYMENT DETAILS -->
                <div id="creditPaidSection" style="display:none;background:rgba(234,179,8,0.08);border:1px solid rgba(234,179,8,0.3);padding:10px 12px;border-radius:6px;margin-bottom:8px">
                  <div id="creditCustomerAlert" style="color:var(--danger);font-size:0.8rem;font-weight:700;margin-bottom:6px;display:none">
                    ${t('credit_customer_required', 'يرجى اختيار زبون لتسجيل الدين باسمه')}
                  </div>
                  <div class="total-row" style="margin-bottom:6px">
                    <span style="font-size:0.85rem">${t('credit_advance_payment', 'الدفعة المقدمة (إن وجدت):')}</span>
                    <input type="number" id="creditAdvance" min="0" step="0.01" value="0"
                      style="width:90px;border:1px solid var(--border);border-radius:4px;background:var(--bg-secondary);color:var(--text-primary);padding:4px 6px;font-size:0.85rem;text-align:center"
                      oninput="POSModule.calcCreditRemaining()">
                  </div>
                  <div class="total-row" style="color:var(--danger);font-weight:700">
                    <span style="font-size:0.85rem">${t('credit_remaining_debt', 'المبلغ المتبقي كدين:')}</span>
                    <span id="creditRemaining">0.00 ${cur}</span>
                  </div>
                </div>

                <!-- PENDING SALE DETAILS — بيع معلق -->
                <div id="pendingPaidSection" style="display:none;background:rgba(245,158,11,0.1);border:2px solid rgba(245,158,11,0.5);padding:10px 12px;border-radius:6px;margin-bottom:8px">
                  <div style="font-size:0.82rem;font-weight:800;color:#92400e;margin-bottom:8px;display:flex;align-items:center;gap:6px">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                    ${t('pos_pending_sale_goods_taken_by_agreement')}
                  </div>
                  <div id="pendingCustomerAlert" style="color:var(--danger);font-size:0.8rem;font-weight:700;margin-bottom:6px;display:none">
                    ⚠️ ${t('pos_choose_the_customer_to_keep_track')}
                  </div>
                  <div class="total-row" style="margin-bottom:8px">
                    <span style="font-size:0.83rem;color:#92400e">${t('pos_amount_paid_now_if_any')}:</span>
                    <input type="number" id="pendingAdvance" min="0" step="0.01" value="0"
                      style="width:90px;border:1px solid #f59e0b;border-radius:4px;background:#fffbeb;color:#78350f;padding:4px 6px;font-size:0.85rem;text-align:center;font-weight:700"
                      oninput="POSModule.calcPendingRemaining()">
                  </div>
                  <div class="total-row" style="color:#dc2626;font-weight:700;margin-bottom:6px">
                    <span style="font-size:0.83rem">${t('pos_remaining_amount_paid_later')}:</span>
                    <span id="pendingRemaining">0.00 ${cur}</span>
                  </div>
                  <div style="margin-bottom:4px">
                    <input type="text" id="pendingNote" class="form-control"
                      placeholder="${ta('pos_agreement_note_e_g_will_pay')}"
                      style="font-size:0.8rem;padding:5px 8px;background:#fffbeb;border-color:#f59e0b;color:#78350f">
                  </div>
                  <div style="font-size:0.75rem;color:#a16207;margin-top:4px">
                    💡 ${t('pos_the_pending_sale_is_added_automatically')}
                  </div>
                </div>

                <div style="display:grid;grid-template-columns:1fr 1.35fr;gap:8px;margin-top:6px">
                  <button class="btn btn-secondary btn-lg" onclick="POSModule.completeSale(false)" id="completeSaleBtn" style="justify-content:center" title="${t('complete_sale')}">
                    <span>${t('complete_sale')}</span>
                  </button>
                  <button class="btn btn-success btn-lg" onclick="POSModule.completeSale(true)" id="completeAndPrintBtn" style="justify-content:center" title="${t('complete_and_print')} (Ctrl+P)">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                    <span>${t('complete_and_print', 'إتمام وطباعة')}</span>
                    <kbd style="background:rgba(0,0,0,0.22);color:#fff;border-color:rgba(255,255,255,0.3);font-size:0.68rem;margin-right:4px">Ctrl+P</kbd>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    await this.loadData();
    this.renderProductGrid(this.products);
    this.renderCart();

    if (this._keyHandler) {
      window.removeEventListener('keydown', this._keyHandler);
    }
    this._keyHandler = (e) => {
      if (e.key === 'F2') {
        e.preventDefault();
        POSModule.openManualSaleModal();
      }
    };
    window.addEventListener('keydown', this._keyHandler);

    setTimeout(() => document.getElementById('posSearch')?.focus(), 100);
  },

  async loadData() {
    try {
      const [products, customers] = await Promise.all([
        window.api.pos.searchProducts({ q: '' }),
        window.api.pos.getCustomers({}),
      ]);
      this.products = products || [];
      this.customers = customers || [];
      this.populateCustomersSelect();
    } catch(e) {
      console.error(e);
      Toast.error(t('pos_could_not_load_the_data'));
    }
  },

  populateCustomersSelect() {
    const sel = document.getElementById('posCustomer');
    if (!sel) return;
    sel.innerHTML = `<option value="">${t('anonymous_customer')}</option>`;
    (this.customers || []).forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.full_name} ${c.phone ? '- ' + c.phone : ''}`;
      if (this.selectedCustomer && String(c.id) === String(this.selectedCustomer)) {
        opt.selected = true;
      }
      sel.appendChild(opt);
    });
  },

  async quickAddCustomer() {
    Modal.open(t('rp_quick_customer_title'), `
      <div class="form-group"><label>${t('customer_name')} *</label><input class="form-control" id="qcPosName" placeholder="${ta('rp_ph_customer_name')}"></div>
      <div class="form-group"><label>${t('phone')}</label><input class="form-control" id="qcPosPhone" placeholder="${ta('rp_ph_phone')}"></div>
    `, `
      <button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
      <button class="btn btn-primary" onclick="POSModule.saveQuickCustomer()">${t('save')}</button>
    `);
  },

  async saveQuickCustomer() {
    const name = document.getElementById('qcPosName')?.value.trim();
    const phone = document.getElementById('qcPosPhone')?.value.trim();
    if (!name) return Toast.error(t('required'));
    try {
      Loading.show();
      const newCust = await window.api.pos.addCustomer({ full_name: name, phone });
      Loading.hide();
      Toast.success(t('customer_saved'));
      Modal.close();

      this.customers = await window.api.pos.getCustomers({});
      if (newCust && newCust.id) {
        this.selectedCustomer = newCust.id;
      }
      this.populateCustomersSelect();
      this.checkCreditCustomerWarning();
    } catch(e) {
      Loading.hide();
      Toast.error(e.message);
    }
  },

  onSearch: Utils.debounce(async function(q) {
    const products = await window.api.pos.searchProducts({ q });
    POSModule.renderProductGrid(products || []);
  }, 300),

  onSearchKey(e) {
    if (e.key === 'Enter') {
      const val = e.target.value.trim();
      if (!val) return;
      // Try barcode scan or exact product name match
      const found = this.products.find(p => p.barcode === val || (p.name_ar && p.name_ar.toLowerCase() === val.toLowerCase()));
      if (found) {
        this.addToCart(found);
        e.target.value = '';
        e.target.select();
      } else {
        // Not found in inventory -> offer manual sale directly with this value
        Toast.info(`${t('th_product')} "${val}" ${t('pos_not_in_stock_opening_a_manual')}`);
        this.openManualSaleModal(val);
      }
    }
  },

  renderProductGrid(products) {
    const el = document.getElementById('posProductGrid');
    if (!el) return;
    if (!products.length) {
      const q = document.getElementById('posSearch')?.value?.trim() || '';
      el.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;padding:32px 16px;text-align:center">
          <div class="empty-icon" style="margin-bottom:8px">${Utils.icon('search', 36)}</div>
          <div class="empty-subtitle" style="margin-bottom:14px;font-size:0.95rem">
            ${q ? `${t('pos_no_product_matches')} "<strong>${Utils.escapeHtml(q)}</strong>"` : t('noData')}
          </div>
          <button class="btn btn-warning btn-md" onclick="POSModule.openManualSaleModal('${Utils.escapeHtml(q)}')" style="display:inline-flex;align-items:center;gap:6px;font-weight:700">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            <span>${q ? `${t('pos_manual_sale')} "${Utils.escapeHtml(q)}"` : t('pos_manual_sale_no_barcode_no_stock')}</span>
          </button>
        </div>
      `;
      return;
    }
    el.innerHTML = products.map(p => `
      <div class="product-card" onclick="POSModule.addToCart(${JSON.stringify(p).replace(/"/g,'&quot;')})"
        style="background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-sm);padding:14px;cursor:pointer;transition:var(--transition);text-align:center;position:relative"
        onmouseenter="this.style.borderColor='var(--primary)';this.style.transform='translateY(-2px)'"
        onmouseleave="this.style.borderColor='var(--border)';this.style.transform='translateY(0)'">
        <div style="margin-bottom:8px;display:flex;justify-content:center;color:var(--text-secondary)">${this.getCategoryIcon(p.category_id)}</div>
        <div style="font-weight:600;font-size:0.85rem;margin-bottom:4px;color:var(--text-primary)">${Utils.escapeHtml(p.name_ar)}</div>
        <div style="color:var(--success);font-weight:800;font-size:1rem">${Utils.currency(p.selling_price)}</div>
        <div style="color:var(--text-muted);font-size:0.75rem;margin-top:4px">
          ${p.quantity <= 0 ? `<span style="color:var(--danger);font-weight:700">${t('pos_out_of_stock_click_to_sell')}</span>` : `${tf('pos_in_stock', p.quantity)}`}
        </div>
      </div>
    `).join('');
  },

  getCategoryIcon(catId) {
    const icons = {
      1: Utils.icon('phone', 26),
      2: Utils.icon('card', 26),
      3: Utils.icon('settings', 26),
      4: Utils.icon('settings', 26),
      5: Utils.icon('wrench', 26),
      6: Utils.icon('settings', 26),
      7: Utils.icon('settings', 26)
    };
    return icons[catId] || Utils.icon('box', 26);
  },

  addToCart(product) {
    if (typeof product === 'object' && Number(product.quantity) <= 0) {
      Modal.confirm(
        `${t('th_product')} "<strong>${Utils.escapeHtml(product.name_ar)}</strong>" ${tf('pos_not_available_in_stock_quantity', product.quantity)}<br><br>${t('pos_add_it_to_the_cart_and')}`,
        () => {
          this._doAddToCart(product, true);
        }
      );
      return;
    }
    this._doAddToCart(product, false);
  },

  _doAddToCart(product, allowNegative = false) {
    if (product && product.expiry_date) {
      const today = new Date();
      today.setHours(0,0,0,0);
      const exp = new Date(product.expiry_date);
      exp.setHours(0,0,0,0);
      const diffDays = Math.ceil((exp - today) / (1000 * 60 * 60 * 24));
      const thresh = parseInt(App?.settings?.expiring_days_threshold) || 30;
      if (diffDays < 0) {
        Toast.warning(t('alert_expired', 'تنبيه: هذا المنتج منتهي الصلاحية!'));
      } else if (diffDays <= thresh) {
        Toast.warning(t('alert_expiring_soon', 'تنبيه: هذا المنتج قريب من الانتهاء!'));
      }
    }

    const existing = this.cart.find(i => String(i.id) === String(product.id));
    if (existing) {
      if (!allowNegative && !existing.allow_negative && existing.qty >= product.quantity) {
        return Toast.warning(t('insufficient_stock'));
      }
      existing.qty++;
      if (allowNegative) existing.allow_negative = true;
    } else {
      this.cart.push({
        id: product.id,
        name_ar: product.name_ar,
        selling_price: Number(product.selling_price) || 0,
        quantity: product.quantity,
        qty: 1,
        allow_negative: allowNegative,
        is_manual: false
      });
    }
    this.renderCart();
    this.updateTotals();
  },

  openManualSaleModal(initialText = '') {
    const cur = Utils.curSymbol();
    Modal.open(
      t('pos_manual_sale_no_barcode_not_in'),
      `
      <div style="direction:${I18n.dir()};text-align:${I18n.start()}">
        <div style="margin-bottom:14px;background:rgba(234,179,8,0.1);border:1px solid rgba(234,179,8,0.3);padding:10px 14px;border-radius:8px;font-size:0.85rem;color:var(--text-primary);line-height:1.5">
          ${t('pos_sell_any_item_or_service_here')}
        </div>

        <!-- Quick Templates -->
        <div style="margin-bottom:14px">
          <label style="font-size:0.8rem;color:var(--text-muted);display:block;margin-bottom:6px">${t('pos_quick_templates_click_to_fill_in')}:</label>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn btn-secondary btn-sm" onclick="POSModule.setManualTemplate('${tj('pos_minor_repair_formatting')}', 500)">${t('pos_minor_repair')}</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="POSModule.setManualTemplate('${tj('pos_fast_charging_cable')}', 350)">${t('pos_charging_cable')}</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="POSModule.setManualTemplate('${tj('pos_original_charger')}', 1200)">${t('pos_original_charger')}</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="POSModule.setManualTemplate('${tj('pos_case_protective_cover')}', 400)">${t('pos_phone_case')}</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="POSModule.setManualTemplate('${tj('pos_screen_protector_glass')}', 300)">${t('pos_screen_glass')}</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="POSModule.setManualTemplate('${tj('pos_mobile_top_up_flexy')}', 100)">${t('pos_top_up_flexy')}</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="POSModule.setManualTemplate('${tj('pos_miscellaneous_accessory')}', 250)">${t('pos_accessory')}</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="POSModule.setManualTemplate('${tj('pos_general_manual_item')}', 0)">${t('pos_general_item')}</button>
          </div>
        </div>

        <div class="form-group" style="margin-bottom:12px">
          <label style="font-weight:700">${t('pos_product_or_service_name_description')} <span style="color:var(--danger)">*</span></label>
          <input type="text" class="form-control" id="manualItemName" placeholder="${ta('pos_e_g_charging_cable_quick_repair')}" value="${Utils.escapeHtml(initialText)}">
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
          <div class="form-group">
            <label style="font-weight:700">${tf('pos_selling_price', cur)} <span style="color:var(--danger)">*</span></label>
            <input type="number" step="any" min="0" class="form-control" id="manualItemPrice" placeholder="0.00" style="font-weight:700;font-size:1.1rem;color:var(--success)">
          </div>
          <div class="form-group">
            <label style="font-weight:700">${t('quantity')} <span style="color:var(--danger)">*</span></label>
            <input type="number" min="1" step="1" class="form-control" id="manualItemQty" value="1" style="font-weight:700;text-align:center">
          </div>
        </div>

        <div class="form-group" style="margin-bottom:8px">
          <label style="font-size:0.85rem;color:var(--text-muted)">${t('pos_approximate_cost_optional_for_net_profit')}:</label>
          <input type="number" step="any" min="0" class="form-control" id="manualItemCost" placeholder="0.00" value="0" style="font-size:0.9rem">
        </div>
      </div>
      `,
      `
      <button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
      <button class="btn btn-success" onclick="POSModule.submitManualSale()">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle;margin-left:4px"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        <span>${t('pos_add_to_cart')}</span>
      </button>
      `
    );

    setTimeout(() => {
      const nameInput = document.getElementById('manualItemName');
      const priceInput = document.getElementById('manualItemPrice');
      if (initialText) {
        priceInput?.focus();
      } else {
        nameInput?.focus();
      }
    }, 150);
  },

  setManualTemplate(name, price) {
    const nameEl = document.getElementById('manualItemName');
    const priceEl = document.getElementById('manualItemPrice');
    if (nameEl) nameEl.value = name;
    if (priceEl && price > 0) priceEl.value = price;
    if (priceEl && (!price || price === 0)) priceEl.focus();
  },

  submitManualSale() {
    const name = document.getElementById('manualItemName')?.value?.trim();
    const price = parseFloat(document.getElementById('manualItemPrice')?.value);
    const qty = parseInt(document.getElementById('manualItemQty')?.value) || 1;
    const cost = parseFloat(document.getElementById('manualItemCost')?.value) || 0;

    if (!name) {
      return Toast.error(t('pos_enter_the_product_or_service_name'));
    }
    if (isNaN(price) || price < 0) {
      return Toast.error(t('pos_enter_a_valid_selling_price'));
    }
    if (qty <= 0) {
      return Toast.error(t('pos_quantity_must_be_at_least_1'));
    }

    const manualId = 'manual_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
    const item = {
      id: manualId,
      product_id: null,
      name_ar: name,
      selling_price: price,
      cost_price: cost,
      quantity: 999999,
      qty: qty,
      is_manual: true
    };

    this.cart.push(item);
    this.renderCart();
    this.updateTotals();
    Modal.close();
    Toast.success(`${t('pos_item')} "${name}" ${t('pos_added_to_the_cart_manually')}`);
  },

  removeFromCart(id) {
    this.cart = this.cart.filter(i => String(i.id) !== String(id));
    this.renderCart();
    this.updateTotals();
  },

  updateQty(id, delta) {
    const item = this.cart.find(i => String(i.id) === String(id));
    if (!item) return;
    const target = item.qty + delta;
    if (!item.is_manual && !item.allow_negative && target > item.quantity) {
      return Toast.warning(t('insufficient_stock'));
    }
    item.qty = Math.max(1, (item.is_manual || item.allow_negative) ? target : Math.min(target, item.quantity));
    this.renderCart();
    this.updateTotals();
  },

  setQty(id, val) {
    const item = this.cart.find(i => String(i.id) === String(id));
    if (!item) return;
    let num = parseInt(val) || 1;
    if (!item.is_manual && !item.allow_negative && num > item.quantity) {
      Toast.warning(t('insufficient_stock'));
      num = item.quantity;
    }
    item.qty = Math.max(1, num);
    this.renderCart();
    this.updateTotals();
  },

  renderCart() {
    const el = document.getElementById('cartItems');
    if (!el) return;
    if (!this.cart.length) {
      el.innerHTML = `<div class="empty-state" style="padding:30px"><div class="empty-icon" style="margin-bottom:8px;opacity:0.3">${Utils.icon('cart', 36)}</div><div class="empty-subtitle">${t('cart_empty_hint')}</div></div>`;
      return;
    }
    el.innerHTML = this.cart.map(item => `
      <div class="cart-item" style="${item.is_manual ? 'background:rgba(234,179,8,0.06);border-right:3px solid var(--warning);border-radius:4px' : (item.allow_negative ? 'background:rgba(239,68,68,0.05);border-right:3px solid var(--danger);border-radius:4px' : '')}">
        <div class="cart-item-name">
          ${Utils.escapeHtml(item.name_ar)}
          ${item.is_manual ? `<span style="display:inline-block;background:var(--warning);color:#000;font-size:0.65rem;font-weight:800;padding:1px 5px;border-radius:3px;margin-right:4px">${t('manual_item', 'يدوي')}</span>` : ''}
          ${item.allow_negative ? `<span style="display:inline-block;background:var(--danger);color:#fff;font-size:0.65rem;font-weight:700;padding:1px 5px;border-radius:3px;margin-right:4px">${t('pos_over_stock')}</span>` : ''}
        </div>
        <div class="cart-qty-ctrl">
          <button class="qty-btn" onclick="POSModule.updateQty('${item.id}', -1)">−</button>
          <input type="number" min="1" ${item.is_manual || item.allow_negative ? '' : `max="${item.quantity}"`} value="${item.qty}"
            style="width:44px;height:24px;border:1px solid var(--border);border-radius:4px;background:var(--bg-secondary);color:var(--text-primary);text-align:center;font-weight:700;font-size:0.85rem;padding:0"
            onchange="POSModule.setQty('${item.id}', this.value)">
          <button class="qty-btn" onclick="POSModule.updateQty('${item.id}', 1)">+</button>
        </div>
        <div style="font-weight:700;color:var(--success);font-size:0.9rem;min-width:75px;text-align:left">
          ${Utils.currency(item.selling_price * item.qty)}
        </div>
        <button class="qty-btn" onclick="POSModule.removeFromCart('${item.id}')" style="color:var(--danger)">✕</button>
      </div>
    `).join('');
  },

  updateTotals() {
    const subtotal = this.cart.reduce((s, i) => s + (Number(i.selling_price) * Number(i.qty)), 0);
    const discountVal = Math.max(0, parseFloat(document.getElementById('discountInput')?.value) || 0);
    const discountType = document.getElementById('discountType')?.value || 'percent';

    let discountAmt = 0;
    if (discountType === 'percent') {
      const pct = Math.min(100, discountVal);
      discountAmt = subtotal * (pct / 100);
    } else {
      discountAmt = Math.min(subtotal, discountVal);
    }

    const cur = Utils.curSymbol();
    const fmt = n => `${Number(n).toFixed(2)} ${cur}`;

    // Tax calculation
    const taxRate = parseFloat(App?.settings?.tax_rate) || 0;
    const taxable = Math.max(0, subtotal - discountAmt);
    const taxAmt = taxRate > 0 ? (taxable * (taxRate / 100)) : 0;

    const total = Math.max(0, taxable + taxAmt);

    // Save internal numbers
    this._subtotal = Math.round(subtotal * 100) / 100;
    this._discountAmt = Math.round(discountAmt * 100) / 100;
    this._taxAmt = Math.round(taxAmt * 100) / 100;
    this._total = Math.round(total * 100) / 100;

    // Update DOM displays
    const subtotalEl = document.getElementById('cartSubtotal');
    if (subtotalEl) subtotalEl.textContent = fmt(this._subtotal);

    const discountEl = document.getElementById('cartDiscount');
    if (discountEl) discountEl.textContent = '-' + fmt(this._discountAmt);

    const taxRow = document.getElementById('taxRow');
    const taxEl = document.getElementById('cartTax');
    const taxLabel = document.getElementById('taxLabel');
    if (taxRow && taxEl) {
      if (taxRate > 0) {
        taxRow.style.display = 'flex';
        taxLabel.textContent = `${t('tax')} (${taxRate}%)`;
        taxEl.textContent = '+' + fmt(this._taxAmt);
      } else {
        taxRow.style.display = 'none';
      }
    }

    const totalEl = document.getElementById('cartTotal');
    if (totalEl) totalEl.textContent = fmt(this._total);

    // Auto-update cash input if not manually modified
    const cashPaid = document.getElementById('cashPaid');
    if (cashPaid && (!this._userEditedCashPaid || !cashPaid.value || parseFloat(cashPaid.value) === 0)) {
      cashPaid.value = this._total > 0 ? this._total.toFixed(2) : '';
    }

    this.calcChange();
    this.calcCreditRemaining();
  },

  onCashPaidInput(val) {
    this._userEditedCashPaid = true;
    this.calcChange();
  },

  setExactCash() {
    const cashPaid = document.getElementById('cashPaid');
    if (cashPaid) {
      cashPaid.value = this._total.toFixed(2);
      this._userEditedCashPaid = true;
    }
    this.calcChange();
  },

  addCashBill(amt) {
    const cashPaid = document.getElementById('cashPaid');
    if (cashPaid) {
      const current = parseFloat(cashPaid.value) || 0;
      cashPaid.value = (current + amt).toFixed(2);
      this._userEditedCashPaid = true;
    }
    this.calcChange();
  },

  calcChange() {
    const paid = parseFloat(document.getElementById('cashPaid')?.value) || 0;
    const diff = paid - (this._total || 0);
    const cur = Utils.curSymbol();
    const changeEl = document.getElementById('cartChange');
    const changeLabel = document.getElementById('cartChangeLabel');

    if (!changeEl) return;

    if (diff >= 0) {
      if (changeLabel) changeLabel.textContent = t('change');
      changeEl.textContent = `${diff.toFixed(2)} ${cur}`;
      changeEl.style.color = 'var(--success)';
    } else {
      if (changeLabel) changeLabel.textContent = t('pos_left');
      changeEl.textContent = `${Math.abs(diff).toFixed(2)} ${cur}`;
      changeEl.style.color = 'var(--warning)';
    }
  },

  calcCreditRemaining() {
    const advance = parseFloat(document.getElementById('creditAdvance')?.value) || 0;
    const remaining = Math.max(0, (this._total || 0) - advance);
    const cur = Utils.curSymbol();
    const remEl = document.getElementById('creditRemaining');
    if (remEl) {
      remEl.textContent = `${remaining.toFixed(2)} ${cur}`;
    }
  },

  calcPendingRemaining() {
    const advance = parseFloat(document.getElementById('pendingAdvance')?.value) || 0;
    const remaining = Math.max(0, (this._total || 0) - advance);
    const cur = Utils.curSymbol();
    const remEl = document.getElementById('pendingRemaining');
    if (remEl) {
      remEl.textContent = `${remaining.toFixed(2)} ${cur}`;
      remEl.style.color = remaining > 0 ? '#dc2626' : '#16a34a';
    }
    // Warn if no customer and there's still a remaining amount
    const alert = document.getElementById('pendingCustomerAlert');
    if (alert) alert.style.display = (!this.selectedCustomer && remaining > 0) ? 'block' : 'none';
  },

  setPayment(method) {
    this.paymentMethod = method;
    ['cash','credit','pending'].forEach(m => {
      document.getElementById(`pm${m.charAt(0).toUpperCase()+m.slice(1)}`)?.classList.toggle('active', m === method);
    });

    const cashSec    = document.getElementById('cashPaidSection');
    const creditSec  = document.getElementById('creditPaidSection');
    const pendingSec = document.getElementById('pendingPaidSection');

    if (cashSec)    cashSec.style.display    = method === 'cash'    ? 'block' : 'none';
    if (creditSec)  creditSec.style.display  = method === 'credit'  ? 'block' : 'none';
    if (pendingSec) pendingSec.style.display = method === 'pending' ? 'block' : 'none';

    // Style the pending button to look "active" differently
    const pendingBtn = document.getElementById('pmPending');
    if (pendingBtn) {
      if (method === 'pending') {
        pendingBtn.style.background = 'rgba(245,158,11,0.15)';
        pendingBtn.style.borderColor = '#f59e0b';
        pendingBtn.style.color = '#92400e';
      } else {
        pendingBtn.style.background = '';
        pendingBtn.style.borderColor = '';
        pendingBtn.style.color = '';
      }
    }

    if (method === 'credit') {
      this.checkCreditCustomerWarning();
      this.calcCreditRemaining();
    } else if (method === 'cash') {
      this.calcChange();
    } else if (method === 'pending') {
      this.calcPendingRemaining();
      // Show soft warning if no customer selected
      const alert = document.getElementById('pendingCustomerAlert');
      if (alert) alert.style.display = this.selectedCustomer ? 'none' : 'block';
    }
  },

  checkCreditCustomerWarning() {
    const alertEl = document.getElementById('creditCustomerAlert');
    if (alertEl) {
      alertEl.style.display = this.selectedCustomer ? 'none' : 'block';
    }
  },

  selectCustomer(id) {
    this.selectedCustomer = id || null;
    this.checkCreditCustomerWarning();
  },

  clearCart() {
    if (!this.cart.length) return;
    Modal.confirm(t('pos_clear_the_cart'), () => {
      this.cart = [];
      this._userEditedCashPaid = false;
      this.renderCart();
      this.updateTotals();
    });
  },

  async completeSale() {
    if (!this.cart.length) return Toast.warning(t('pos_the_cart_is_empty'));
    if (this._total <= 0) return Toast.warning(t('pos_the_amount_must_be_greater_than'));

    let paidAmount = 0;
    let cashGivenForReceipt = 0;

    if (this.paymentMethod === 'cash') {
      const cashPaidVal = parseFloat(document.getElementById('cashPaid')?.value);
      if (isNaN(cashPaidVal) || cashPaidVal < 0) {
        return Toast.warning(t('pos_enter_the_amount_paid_in_cash'));
      }

      if (cashPaidVal < this._total) {
        if (!this.selectedCustomer) {
          return Toast.error(t('pos_the_amount_paid_is_less_than'));
        }
        // Partial payment: paid amount is what customer actually handed over
        paidAmount = cashPaidVal;
        cashGivenForReceipt = cashPaidVal;
      } else {
        // Full payment or more: the sale is paid in full, change is returned
        paidAmount = this._total;
        cashGivenForReceipt = cashPaidVal;
      }
    } else if (this.paymentMethod === 'card') {
      paidAmount = this._total;
      cashGivenForReceipt = this._total;
    } else if (this.paymentMethod === 'credit') {
      if (!this.selectedCustomer) {
        return Toast.error(t('pos_choose_a_customer_to_record_a'));
      }
      const advance = parseFloat(document.getElementById('creditAdvance')?.value) || 0;
      if (advance < 0) return Toast.warning(t('pos_invalid_advance_payment'));
      if (advance > this._total) return Toast.warning(t('pos_the_advance_payment_cannot_exceed_the'));

      paidAmount = advance;
      cashGivenForReceipt = advance;
    } else if (this.paymentMethod === 'pending') {
      // بيع معلق: زبون أخذ بضاعة باتفاق مع المحل — لا يُلزم بدفع مسبق
      const pendingAdv = parseFloat(document.getElementById('pendingAdvance')?.value) || 0;
      if (pendingAdv < 0) return Toast.warning(t('pos_the_amount_paid_cannot_be_negative'));
      if (pendingAdv > this._total) return Toast.warning(t('pos_the_amount_paid_must_not_exceed'));
      paidAmount = pendingAdv;
      cashGivenForReceipt = pendingAdv;
    }

    const saleData = {
      customer_id:     this.selectedCustomer ? parseInt(this.selectedCustomer) : null,
      items:           this.cart.map(i => ({
        product_id: i.is_manual ? null : (Number(i.id) || null),
        product_name: i.name_ar,
        name_ar: i.name_ar,
        quantity: i.qty,
        unit_price: i.selling_price,
        discount_percent: 0,
        subtotal: Math.round(i.selling_price * i.qty * 100) / 100,
      })),
      total_amount:    this._subtotal,
      discount_amount: this._discountAmt,
      tax_amount:      this._taxAmt,
      final_amount:    this._total,
      paid_amount:     paidAmount,
      payment_method:  this.paymentMethod === 'pending' ? 'credit' : this.paymentMethod,
      payment_status:  this.paymentMethod === 'pending' ? 'pending' : (paidAmount >= this._total ? 'paid' : (paidAmount > 0 ? 'partial' : 'pending')),
      notes:           this.paymentMethod === 'credit'
                         ? `بيع آجل - دفعة مقدمة: ${paidAmount}`
                         : this.paymentMethod === 'pending'
                           ? `بيع معلق - ${document.getElementById('pendingNote')?.value?.trim() || 'اتفاق مع المحل'} - مبلغ مسلّم: ${paidAmount}`
                           : null,
      user_id:         App?.currentUser?.id || null,
      is_pending_sale: this.paymentMethod === 'pending' ? 1 : 0,
    };

    try {
      Loading.show();
      const result = await window.api.pos.createSale(saleData);
      Loading.hide();

      Toast.success(t('sale_success'));

      // If backend returned complete sale, use it. Otherwise getSale
      const fullSale = (result && result.items) ? result : await window.api.pos.getSale({ id: result.id });
      this.showReceiptModal(fullSale || result, cashGivenForReceipt);

      // Reset cart and controls
      this.cart = [];
      this._userEditedCashPaid = false;
      this.renderCart();
      this.updateTotals();

      const discInp = document.getElementById('discountInput');
      if (discInp) discInp.value = 0;
      const cashInp = document.getElementById('cashPaid');
      if (cashInp) cashInp.value = '';
      const credInp = document.getElementById('creditAdvance');
      if (credInp) credInp.value = 0;
      const posSearch = document.getElementById('posSearch');
      if (posSearch) {
        posSearch.value = '';
        posSearch.focus();
      }
    } catch(e) {
      Loading.hide();
      console.error(e);
      Toast.error(e.message || t('error'));
    }
  },

  reprintLastReceipt() {
    if (!this.lastSale) {
      Toast.info(t('pos_no_previous_receipt_to_print_in'));
      return;
    }
    this.showReceiptModal(this.lastSale);
    setTimeout(() => this.printReceipt(), 250);
  },

  showReceiptModal(sale, cashGiven = null) {
    const cur = Utils.curSymbol();
    const shopName = App?.settings?.shop_name || t('appName');
    const shopPhone = App?.settings?.shop_phone || '';
    const shopAddress = App?.settings?.shop_address || '';
    const footer = I18n.trData(App?.settings?.receipt_footer) || t('receipt_thank_you');

    const subtotal = Number(sale.total_amount) || 0;
    const discount = Number(sale.discount_amount) || 0;
    const tax = Number(sale.tax_amount) || 0;
    const finalAmount = Number(sale.final_amount) || 0;
    const paidAmount = Number(sale.paid_amount) || 0;

    let paymentMethodLabel = t('pos_cash');
    if (sale.payment_method === 'card') paymentMethodLabel = t('card');
    else if (sale.payment_method === 'credit') paymentMethodLabel = t('pos_credit_debt');

    const cashGivenVal = cashGiven !== null ? Number(cashGiven) : paidAmount;
    const change = Math.max(0, cashGivenVal - finalAmount);
    const remainingDebt = Math.max(0, finalAmount - paidAmount);

    Modal.open(
      `${tf('pos_receipt', sale.invoice_number)}`,
      `
      <div id="receiptContent" style="direction:${I18n.dir()};text-align:${I18n.start()};font-family:monospace,'Segoe UI',sans-serif;max-width:340px;margin:0 auto;padding:18px;background:#fff;color:#000;border:1px solid #ddd;border-radius:8px">
        <!-- Header -->
        <div style="text-align:center;border-bottom:2px dashed #666;padding-bottom:10px;margin-bottom:10px">
          <div style="font-size:1.35rem;font-weight:800">${Utils.escapeHtml(shopName)}</div>
          ${shopAddress ? `<div style="font-size:0.8rem;color:#444">${Utils.escapeHtml(shopAddress)}</div>` : ''}
          ${shopPhone ? `<div style="font-size:0.85rem;color:#333">${tf('pos_phone', Utils.escapeHtml(shopPhone))}</div>` : ''}
          <div style="font-size:0.8rem;color:#666;margin-top:4px">${Utils.datetime(sale.created_at || new Date())}</div>
          <div style="font-size:0.85rem;font-weight:700;margin-top:2px">${tf('pos_invoice', sale.invoice_number)}</div>
          ${sale.customer_name ? `<div style="font-size:0.82rem;color:#222;margin-top:2px">${t('pos_customer')} <strong>${Utils.escapeHtml(sale.customer_name)}</strong></div>` : ''}
          ${sale.user_name ? `<div style="font-size:0.75rem;color:#555">${tf('pos_cashier', Utils.escapeHtml(sale.user_name))}</div>` : ''}
        </div>

        <!-- Items Table -->
        <table style="width:100%;font-size:0.82rem;border-collapse:collapse;margin-bottom:10px">
          <thead>
            <tr style="border-bottom:1px solid #999">
              <th style="text-align:${I18n.start()};padding:4px 0">${t('th_product')}</th>
              <th style="text-align:center;padding:4px 0">${t('quantity')}</th>
              <th style="text-align:center;padding:4px 0">${t('price')}</th>
              <th style="text-align:left;padding:4px 0">${t('pd_col_subtotal')}</th>
            </tr>
          </thead>
          <tbody>
            ${(sale.items || []).map(i => `
              <tr style="border-bottom:1px dotted #ccc">
                <td style="text-align:${I18n.start()};padding:5px 0">
                  ${Utils.escapeHtml(i.name_ar || i.product_name || '—')}
                  ${!i.product_id ? `<span style="font-size:0.7rem;color:#b45309"> ${t('pos_manual')}</span>` : ''}
                </td>
                <td style="text-align:center;padding:5px 0">×${i.quantity}</td>
                <td style="text-align:center;padding:5px 0">${Number(i.unit_price || 0).toFixed(2)}</td>
                <td style="text-align:left;padding:5px 0">${Number(i.subtotal || (i.unit_price * i.quantity) || 0).toFixed(2)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <!-- Totals Breakdown -->
        <div style="border-top:2px dashed #666;padding-top:8px;font-size:0.88rem">
          <div style="display:flex;justify-content:space-between;margin-bottom:4px">
            <span>${t('pos_subtotal')}</span>
            <span>${subtotal.toFixed(2)} ${cur}</span>
          </div>

          ${discount > 0 ? `
            <div style="display:flex;justify-content:space-between;color:#c00;margin-bottom:4px">
              <span>${t('pos_discount')}</span>
              <span>-${discount.toFixed(2)} ${cur}</span>
            </div>
          ` : ''}

          ${tax > 0 ? `
            <div style="display:flex;justify-content:space-between;color:#0284c7;margin-bottom:4px">
              <span>${t('pos_tax')}</span>
              <span>+${tax.toFixed(2)} ${cur}</span>
            </div>
          ` : ''}

          <div style="display:flex;justify-content:space-between;font-size:1.15rem;font-weight:800;border-top:1px solid #444;border-bottom:1px solid #444;padding:6px 0;margin:6px 0">
            <span>${t('pos_grand_total')}</span>
            <span>${finalAmount.toFixed(2)} ${cur}</span>
          </div>

          <!-- Payment Info -->
          <div style="margin-top:6px;font-size:0.82rem">
            <div style="display:flex;justify-content:space-between;color:#444">
              <span>${t('pos_payment_method')}</span>
              <strong>${paymentMethodLabel}</strong>
            </div>

            ${sale.payment_method === 'cash' ? `
              <div style="display:flex;justify-content:space-between;color:#16a34a;margin-top:3px">
                <span>${t('pos_amount_received')}</span>
                <span>${cashGivenVal.toFixed(2)} ${cur}</span>
              </div>
              ${change > 0.005 ? `
                <div style="display:flex;justify-content:space-between;color:#2563eb;margin-top:3px;font-weight:700">
                  <span>${t('pos_change_given')}</span>
                  <span>${change.toFixed(2)} ${cur}</span>
                </div>
              ` : ''}
              ${remainingDebt > 0 ? `
                <div style="display:flex;justify-content:space-between;color:#d97706;margin-top:3px;font-weight:700">
                  <span>${t('pos_remaining_as_debt')}</span>
                  <span>${remainingDebt.toFixed(2)} ${cur}</span>
                </div>
              ` : ''}
            ` : ''}

            ${sale.payment_method === 'credit' ? `
              <div style="display:flex;justify-content:space-between;color:#16a34a;margin-top:3px">
                <span>${t('pos_advance_paid')}</span>
                <span>${paidAmount.toFixed(2)} ${cur}</span>
              </div>
              <div style="display:flex;justify-content:space-between;color:#dc2626;margin-top:3px;font-weight:700">
                <span>${t('pos_remaining_as_debt')}</span>
                <span>${remainingDebt.toFixed(2)} ${cur}</span>
              </div>
            ` : ''}

            ${sale.payment_method === 'card' ? `
              <div style="display:flex;justify-content:space-between;color:#16a34a;margin-top:3px">
                <span>${t('pos_paid_in_full')}</span>
                <span>${finalAmount.toFixed(2)} ${cur}</span>
              </div>
            ` : ''}
          </div>
        </div>

        <!-- Footer -->
        <div style="text-align:center;margin-top:14px;font-size:0.85rem;color:#444;border-top:2px dashed #666;padding-top:10px">
          ${Utils.escapeHtml(footer)}
        </div>
      </div>
      `,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('close')}</button>
       <button class="btn btn-success" onclick="POSModule.sendReceiptWhatsApp()" title="${ta('pos_send_the_invoice_to_the_customer')}" style="display:inline-flex;align-items:center;gap:6px">
         ${Utils.icon('messageCircle', 15)}
         <span>${t('send_whatsapp')}</span>
       </button>
       <button class="btn btn-info" onclick="POSModule.printFormalInvoiceFromCurrent()" title="${ta('pos_create_an_official_invoice_facture_de')}" style="display:inline-flex;align-items:center;gap:6px">
         📄 <span>${t('pos_official_invoice')}</span>
       </button>
       <button class="btn btn-primary" onclick="POSModule.printReceipt()" title="${ta('pos_print_receipt_ctrl_p')}">
         <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle;margin-left:4px"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
         <span>${t('print')}</span>
         <kbd style="margin-right:6px;font-size:0.72rem;background:rgba(0,0,0,0.2);color:#fff">Ctrl+P</kbd>
       </button>`
    );
    this._currentReceiptSale = sale;
  },

  async sendReceiptWhatsApp() {
    const sale = this._currentReceiptSale || this.lastSale;
    if (!sale) return Toast.info(t('pos_no_invoice_selected'));

    const defaultPhone = sale.customer_phone || this.selectedCustomer?.phone || '';

    // Invoice text in the customer's message language (central translations)
    const customerLang = await CustomerMsg.customerLang(sale.customer_id || (this.selectedCustomer ? parseInt(this.selectedCustomer, 10) : null));
    const msgLang = customerLang || CustomerMsg.defaultLang();
    this._receiptMsgSale = sale;
    const msg = CustomerMsg.receiptText(msgLang, sale);

    Modal.open(
      t('pos_send_invoice_via_whatsapp'),
      `
      <div class="form-group">
        <label>${t('pos_customer_phone_number')} *</label>
        <input class="form-control" id="receiptWaPhone" value="${Utils.escapeHtml(defaultPhone)}" placeholder="${ta('phone_example_placeholder')}">
      </div>
      ${CustomerMsg.pickerHtml('receiptWaLang', msgLang, customerLang, 'POSModule.refreshReceiptText()')}
      <div class="form-group">
        <label>${t('rp_message_text')}</label>
        <textarea class="form-control" id="receiptWaText" rows="8" dir="${CustomerMsg.dir(msgLang)}">${Utils.escapeHtml(msg)}</textarea>
      </div>
      `,
      `
      <button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
      <button class="btn btn-success" onclick="POSModule.executeSendReceiptWhatsApp()" style="display:inline-flex;align-items:center;gap:6px">
        ${Utils.icon('messageCircle', 14)} <span>${t('pos_send_directly')}</span>
      </button>
      <button class="btn btn-outline" onclick="POSModule.openReceiptWhatsAppDirect()">
        ${t('rp_open_wa_app')}
      </button>
      `
    );
  },

  refreshReceiptText() {
    if (!this._receiptMsgSale) return;
    const lang = CustomerMsg.picked('receiptWaLang');
    CustomerMsg.fill('receiptWaText', CustomerMsg.receiptText(lang, this._receiptMsgSale), lang);
  },

  async executeSendReceiptWhatsApp() {
    const phone = document.getElementById('receiptWaPhone')?.value?.trim();
    const message = document.getElementById('receiptWaText')?.value?.trim();
    if (!phone) return Toast.error(t('rp_enter_phone'));
    if (!message) return Toast.error(t('enter_message_error'));

    try {
      Loading.show();
      let waStatus = { status: 'disconnected' };
      try {
        waStatus = await window.api.whatsapp.getStatus();
      } catch (_) {}

      if (waStatus && waStatus.status === 'ready') {
        await window.api.whatsapp.sendMessage({ phone, message });
        Loading.hide();
        Modal.close();
        return Toast.success(t('pos_invoice_sent_via_whatsapp'));
      }

      Loading.hide();
      this.openReceiptWhatsAppDirect();
    } catch (e) {
      Loading.hide();
      Toast.error(tf('pos_sending_failed', e.message));
    }
  },

  openReceiptWhatsAppDirect() {
    const phone = document.getElementById('receiptWaPhone')?.value?.trim();
    const message = document.getElementById('receiptWaText')?.value?.trim();
    if (!phone) return Toast.error(t('rp_enter_phone'));
    if (!message) return Toast.error(t('enter_message_error'));

    let cleanPhone = phone.replace(/[^\d+]/g, '').trim();
    if (cleanPhone.startsWith('+')) cleanPhone = cleanPhone.substring(1);
    if (cleanPhone.startsWith('00')) cleanPhone = cleanPhone.substring(2);
    if (cleanPhone.startsWith('0')) {
      cleanPhone = '213' + cleanPhone.substring(1);
    } else if (cleanPhone.length === 9 && ['5', '6', '7'].includes(cleanPhone[0])) {
      cleanPhone = '213' + cleanPhone;
    }

    const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
    if (window.api?.system?.openExternal) {
      window.api.system.openExternal(waUrl);
    } else {
      window.open(waUrl, '_blank');
    }
    Modal.close();
    Toast.success(t('pos_whatsapp_chat_opened_to_send_the'));
  },

  printReceipt() {
    const content = document.getElementById('receiptContent');
    if (!content) return;
    const paperSize = App?.settings?.receipt_paper_size || '80mm';
    const styles = Utils.getReceiptPrintStyles ? Utils.getReceiptPrintStyles(paperSize) : '';
    const html = `<!DOCTYPE html>
      <html dir="${I18n.dir()}" lang="${I18n.getLang()}">
        <head>
          <meta charset="utf-8">
          <title>${t('print_receipt', 'طباعة الفاتورة')}</title>
          <style>
            ${styles}
          </style>
        </head>
        <body>
          <div class="receipt-box">
            ${content.innerHTML}
          </div>
        </body>
      </html>`;
    if (typeof Utils !== 'undefined' && Utils.printHTML) {
      Utils.printHTML(html);
    } else {
      const win = window.open('', '_blank');
      if (!win) return Toast.error(t('inv_could_not_open_the_print_window'));
      win.document.write(html.replace('<body>', '<body onload="window.print()">'));
      win.document.close();
    }
  },

  async showSalesHistory() {
    try {
      Loading.show();
      const sales = await window.api.pos.getSales({ limit: 50 });
      Loading.hide();

      Modal.open(
        t('sales_history_title'),
        `
        <div class="table-wrapper" style="max-height:60vh;overflow-y:auto">
          <table class="data-table">
            <thead>
              <tr>
                <th>${t('th_invoice_number')}</th>
                <th>${t('th_customer')}</th>
                <th>${t('pd_col_total')}</th>
                <th>${t('th_paid')}</th>
                <th>${t('th_payment_method')}</th>
                <th>${t('status')}</th>
                <th>${t('date')}</th>
                <th>${t('actions')}</th>
              </tr>
            </thead>
            <tbody>
              ${(sales || []).map(s => `
                <tr>
                  <td><code style="font-size:0.8rem">${s.invoice_number}</code></td>
                  <td>${Utils.escapeHtml(s.customer_name || '—')}</td>
                  <td style="font-weight:700;color:var(--success)">${Utils.currency(s.final_amount)}</td>
                  <td style="font-weight:600">${Utils.currency(s.paid_amount || 0)}</td>
                  <td>${Utils.statusBadge(s.payment_method)}</td>
                  <td>${Utils.statusBadge(s.payment_status)}</td>
                  <td style="font-size:0.8rem">${Utils.datetime(s.created_at)}</td>
                  <td>
                    <div style="display:flex;gap:4px">
                      <button class="btn btn-sm btn-outline" onclick="POSModule.viewReceipt(${s.id})" title="${ta('pos_view_and_print_invoice')}">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                      </button>
                      <button class="btn btn-sm btn-primary" onclick="POSModule.printFormalInvoice(${s.id})" title="${ta('pos_create_an_official_invoice_facture_de_2')}" style="font-size:0.72rem;padding:3px 6px">
                        📄 ${t('pos_official_invoice')}
                      </button>
                      <button class="btn btn-sm btn-warning" onclick="POSModule.openReturnModal(${s.id})" title="${ta('pos_return_goods_from_this_invoice')}">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
                      </button>
                      <button class="btn btn-sm btn-danger" onclick="POSModule.cancelSaleConfirm(${s.id}, '${s.invoice_number}')" title="${ta('pos_cancel_the_whole_invoice')}">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                      </button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        `,
        `
        <button class="btn btn-outline" onclick="POSModule.showReturnsHistory()" style="margin-left:auto">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle;margin-left:4px"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
          <span>${t('returns_history_title')}</span>
        </button>
        <button class="btn btn-info btn-sm" onclick="Modal.close(); POSModule.openHandwrittenInvoiceScannerModal();" style="display:inline-flex;align-items:center;gap:6px">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
          <span>${t('pos_scan_a_handwritten_invoice_and_make')}</span>
        </button>
        <button class="btn btn-secondary" onclick="Modal.close()">${t('close')}</button>
        `,
        'modal-lg'
      );
    } catch(e) {
      Loading.hide();
      Toast.error(e.message || t('pos_could_not_load_the_sales_history'));
    }
  },

  async viewReceipt(saleId) {
    try {
      Loading.show();
      const sale = await window.api.pos.getSale({ id: saleId });
      Loading.hide();
      if (!sale) return Toast.error(t('pd_not_found'));
      this.showReceiptModal(sale, sale.paid_amount);
    } catch(e) {
      Loading.hide();
      Toast.error(e.message);
    }
  },

  cancelSaleConfirm(saleId, invoiceNumber) {
    Modal.confirm(`${tf('pos_cancel_invoice_the_products_go_back', invoiceNumber)}`, async () => {
      try {
        Loading.show();
        await window.api.pos.cancelSale({
          id: saleId,
          reason: 'إلغاء من قبل المستخدم',
          user_id: App?.currentUser?.id || null
        });
        Loading.hide();
        Toast.success(t('pos_invoice_cancelled'));
        Modal.close();
        this.showSalesHistory();
      } catch(e) {
        Loading.hide();
        Toast.error(e.message || t('pos_could_not_cancel_the_invoice'));
      }
    });
  },

  // =============================================
  // Returns Management (عمليات استرجاع المبيعات)
  // =============================================
  _currentReturnSale: null,

  async openReturnModal(saleIdOrInvoice) {
    if (saleIdOrInvoice) {
      await this.loadSaleForReturn(saleIdOrInvoice);
      return;
    }

    Modal.open(
      t('pos_sales_return_goods_returned_by_the'),
      `
      <div style="padding:4px">
        <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:16px;margin-bottom:16px">
          <label style="font-weight:700;display:block;margin-bottom:8px">${t('pos_enter_the_invoice_number_to_search')}</label>
          <div style="display:flex;gap:8px">
            <input type="text" id="retInvoiceInput" class="form-control" placeholder="${ta('pos_e_g_inv_20261019_2034')}" style="flex:1;font-family:monospace;font-size:1.05rem" onkeydown="if(event.key==='Enter') POSModule.searchInvoiceForReturn()">
            <button class="btn btn-primary" onclick="POSModule.searchInvoiceForReturn()" style="display:flex;align-items:center;gap:6px">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <span>${t('pos_find_invoice')}</span>
            </button>
          </div>
        </div>

        <div style="margin-bottom:8px;font-weight:700;font-size:0.95rem;color:var(--text-muted)">${t('pos_or_pick_from_recent_sales')}</div>
        <div id="retRecentSalesList" style="max-height:280px;overflow-y:auto;border:1px solid var(--border);border-radius:8px">
          <div style="padding:20px;text-align:center"><div class="loading-spinner"></div></div>
        </div>
      </div>
      `,
      `
      <button class="btn btn-outline" onclick="POSModule.showReturnsHistory()" style="margin-left:auto">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle;margin-left:4px"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
        <span>${t('pos_return_history')}</span>
      </button>
      <button class="btn btn-secondary" onclick="Modal.close()">${t('close')}</button>
      `,
      'modal-md'
    );

    try {
      const recentSales = await window.api.pos.getSales({ limit: 10 });
      const container = document.getElementById('retRecentSalesList');
      if (!container) return;
      if (!recentSales || recentSales.length === 0) {
        container.innerHTML = `<div style="padding:20px;text-align:center;color:var(--text-muted)">${t('pos_no_previous_sales')}</div>`;
        return;
      }
      container.innerHTML = `
        <table class="data-table" style="margin:0">
          <thead>
            <tr>
              <th>${t('pos_invoice_2')}</th>
              <th>${t('th_customer')}</th>
              <th>${t('th_amount')}</th>
              <th>${t('date')}</th>
              <th>${t('pos_action')}</th>
            </tr>
          </thead>
          <tbody>
            ${recentSales.map(s => `
              <tr>
                <td><code style="font-size:0.82rem">${s.invoice_number}</code></td>
                <td>${Utils.escapeHtml(s.customer_name || t('exch_walk_in_customer'))}</td>
                <td style="font-weight:700;color:var(--success)">${Utils.currency(s.final_amount)}</td>
                <td style="font-size:0.8rem">${Utils.datetime(s.created_at)}</td>
                <td>
                  <button class="btn btn-sm btn-warning" onclick="POSModule.loadSaleForReturn(${s.id})">${t('pos_select')}</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    } catch (e) {
      console.warn('Failed to load recent sales for return:', e);
    }
  },

  async searchInvoiceForReturn() {
    const input = document.getElementById('retInvoiceInput');
    const val = input ? input.value.trim() : '';
    if (!val) {
      Toast.warning(t('pos_enter_the_invoice_number_to_search_2'));
      return;
    }
    await this.loadSaleForReturn(val);
  },

  async loadSaleForReturn(saleIdOrInvoice) {
    try {
      Loading.show();
      const params = typeof saleIdOrInvoice === 'number' || /^\d+$/.test(saleIdOrInvoice)
        ? { id: Number(saleIdOrInvoice) }
        : { invoice_number: String(saleIdOrInvoice).trim() };

      const sale = await window.api.pos.getSaleForReturn(params);
      Loading.hide();

      if (!sale) {
        return Toast.error(t('pos_no_invoice_matches_that_number'));
      }

      this._currentReturnSale = sale;
      this.renderReturnWizardModal(sale);
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('pos_could_not_load_the_invoice'));
    }
  },

  renderReturnWizardModal(sale) {
    const cur = Utils.curSymbol();
    const items = sale.items || [];
    const hasAvailableItems = items.some(it => it.available_to_return > 0);

    Modal.open(
      `${tf('pos_sales_return_invoice', sale.invoice_number)}`,
      `
      <div style="padding:4px">
        <!-- Invoice Info Box -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(160px, 1fr));gap:12px;background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:12px 16px;margin-bottom:16px">
          <div>
            <div style="font-size:0.8rem;color:var(--text-muted)">${t('th_invoice_number')}</div>
            <div style="font-weight:700;font-family:monospace;font-size:1.05rem">${sale.invoice_number}</div>
          </div>
          <div>
            <div style="font-size:0.8rem;color:var(--text-muted)">${t('th_customer')}</div>
            <div style="font-weight:600">${Utils.escapeHtml(sale.customer_name || t('exch_walk_in_customer'))}</div>
          </div>
          <div>
            <div style="font-size:0.8rem;color:var(--text-muted)">${t('pos_sale_date')}</div>
            <div style="font-size:0.85rem">${Utils.datetime(sale.created_at)}</div>
          </div>
          <div>
            <div style="font-size:0.8rem;color:var(--text-muted)">${t('pos_invoice_total')}</div>
            <div style="font-weight:700;color:var(--success)">${Utils.currency(sale.final_amount)}</div>
          </div>
          <div>
            <div style="font-size:0.8rem;color:var(--text-muted)">${t('th_payment_method')}</div>
            <div>${Utils.statusBadge(sale.payment_method)}</div>
          </div>
        </div>

        ${!hasAvailableItems ? `
          <div class="alert alert-warning" style="margin-bottom:16px;display:flex;align-items:center;gap:10px">
            <div><strong>${t('pos_every_item_on_this_invoice_has')}</strong> ${t('pos_no_quantities_left_to_return')}</div>
          </div>
        ` : ''}

        <!-- Items Table Header with "Return All" button -->
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <div style="font-weight:700;font-size:0.95rem">${t('pos_select_the_products_and_quantities_to')}</div>
          ${hasAvailableItems ? `
            <button class="btn btn-sm btn-outline" onclick="POSModule.setReturnAllItems()" style="font-weight:600">
              ${t('pos_return_the_whole_invoice')}
            </button>
          ` : ''}
        </div>

        <!-- Items Table -->
        <div class="table-wrapper" style="max-height:36vh;overflow-y:auto;border:1px solid var(--border);border-radius:8px;margin-bottom:16px">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:40px">${t('pos_select_2')}</th>
                <th>${t('pos_product_item')}</th>
                <th>${t('unit_price')}</th>
                <th>${t('pos_quantity_bought')}</th>
                <th>${t('pos_already_returned')}</th>
                <th>${t('pos_returnable')}</th>
                <th style="width:140px">${t('pos_return_quantity')}</th>
                <th>${t('pos_back_to_stock')}</th>
                <th>${t('pos_refund_amount')}</th>
              </tr>
            </thead>
            <tbody>
              ${items.map((it) => {
                const disabled = it.available_to_return <= 0;
                const unitPrice = it.unit_price * (1 - (it.discount_percent || 0) / 100);
                return `
                  <tr style="${disabled ? 'opacity:0.5;background:rgba(0,0,0,0.02)' : ''}">
                    <td>
                      <input type="checkbox" id="retCheck_${it.id}" ${disabled ? 'disabled' : ''} onchange="POSModule.onReturnCheckToggle(${it.id})">
                    </td>
                    <td>
                      <strong>${Utils.escapeHtml(it.name_ar)}</strong>
                      ${it.barcode ? `<br><small style="color:var(--text-muted);font-family:monospace">${it.barcode}</small>` : ''}
                    </td>
                    <td>${Utils.currency(unitPrice)}</td>
                    <td style="font-weight:600">${it.quantity}</td>
                    <td><span class="badge ${it.returned_quantity > 0 ? 'badge-warning' : 'badge-secondary'}">${it.returned_quantity}</span></td>
                    <td><strong style="color:${it.available_to_return > 0 ? 'var(--primary)' : 'var(--text-muted)'}">${it.available_to_return}</strong></td>
                    <td>
                      <div style="display:flex;align-items:center;gap:4px">
                        <button type="button" class="btn btn-sm btn-secondary" style="padding:2px 8px" ${disabled ? 'disabled' : ''} onclick="POSModule.stepReturnQty(${it.id}, -1)">-</button>
                        <input type="number" id="retQty_${it.id}" class="form-control" style="width:65px;text-align:center;padding:4px"
                          min="0" max="${it.available_to_return}" value="0" ${disabled ? 'disabled' : ''}
                          data-unit-price="${unitPrice}"
                          oninput="POSModule.onReturnQtyChange(${it.id})">
                        <button type="button" class="btn btn-sm btn-secondary" style="padding:2px 8px" ${disabled ? 'disabled' : ''} onclick="POSModule.stepReturnQty(${it.id}, 1)">+</button>
                      </div>
                    </td>
                    <td style="text-align:center">
                      <input type="checkbox" id="retRestock_${it.id}" checked ${disabled ? 'disabled' : ''} title="${ta('pos_put_the_quantity_back_in_stock')}">
                    </td>
                    <td>
                      <strong id="retSubtotal_${it.id}" style="color:var(--warning)">0.00 ${cur}</strong>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        <!-- Refund Settlement Options & Total Box -->
        <div style="display:grid;grid-template-columns:1fr 280px;gap:16px;background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:16px">
          <div>
            <div class="form-row" style="margin-bottom:10px">
              <div class="form-group" style="flex:1">
                <label style="font-weight:600;margin-bottom:4px">${t('pos_how_to_refund_the_customer')}</label>
                <select id="retRefundMethod" class="form-control">
                  <option value="cash">${t('pos_cash_refund_from_the_register')}</option>
                  ${sale.customer_id ? `
                    <option value="credit_reduction">${t('pos_reduce_the_customers_debt')}</option>
                  ` : ''}
                </select>
              </div>
            </div>
            <div class="form-group">
              <label style="font-weight:600;margin-bottom:4px">${t('pos_return_reason_notes')}</label>
              <input type="text" id="retReason" class="form-control" placeholder="${ta('pos_e_g_customer_request_faulty_product')}">
            </div>
          </div>

          <div style="display:flex;flex-direction:column;justify-content:center;align-items:center;background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:12px;text-align:center">
            <div style="font-size:0.85rem;color:var(--text-muted);margin-bottom:4px">${t('pos_total_refunded_to_the_customer')}</div>
            <div id="retTotalDisplay" style="font-size:1.6rem;font-weight:900;color:var(--warning);line-height:1.2">0.00 ${cur}</div>
            <div id="retItemsCountDisplay" style="font-size:0.8rem;color:var(--text-muted);margin-top:6px">0 ${t('pos_piece_s_selected_for_return')}</div>
          </div>
        </div>
      </div>
      `,
      `
      <button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
      <button class="btn btn-warning" id="btnConfirmReturn" onclick="POSModule.confirmSaleReturn(${sale.id})" style="font-weight:700;display:flex;align-items:center;gap:6px" ${!hasAvailableItems ? 'disabled' : ''}>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
        <span>${t('pos_confirm_return')}</span>
      </button>
      `,
      'modal-lg'
    );
  },

 onReturnCheckToggle(itemId) {
    const chk = document.getElementById(`retCheck_${itemId}`);
    const qtyInput = document.getElementById(`retQty_${itemId}`);
    if (!chk || !qtyInput) return;

    if (chk.checked) {
      if (Number(qtyInput.value) <= 0) {
        qtyInput.value = qtyInput.max || 1;
      }
    } else {
      qtyInput.value = 0;
    }
    this.calcReturnTotal();
  },

  stepReturnQty(itemId, step) {
    const qtyInput = document.getElementById(`retQty_${itemId}`);
    if (!qtyInput) return;
    const max = Number(qtyInput.max) || 0;
    let current = Number(qtyInput.value) || 0;
    current = Math.max(0, Math.min(max, current + step));
    qtyInput.value = current;

    const chk = document.getElementById(`retCheck_${itemId}`);
    if (chk) chk.checked = current > 0;

    this.calcReturnTotal();
  },

  onReturnQtyChange(itemId) {
    const qtyInput = document.getElementById(`retQty_${itemId}`);
    if (!qtyInput) return;
    const max = Number(qtyInput.max) || 0;
    let current = Number(qtyInput.value) || 0;
    if (current > max) {
      current = max;
      qtyInput.value = max;
    }
    if (current < 0) {
      current = 0;
      qtyInput.value = 0;
    }

    const chk = document.getElementById(`retCheck_${itemId}`);
    if (chk) chk.checked = current > 0;

    this.calcReturnTotal();
  },

  setReturnAllItems() {
    if (!this._currentReturnSale || !this._currentReturnSale.items) return;
    for (const it of this._currentReturnSale.items) {
      const chk = document.getElementById(`retCheck_${it.id}`);
      const qtyInput = document.getElementById(`retQty_${it.id}`);
      if (chk && qtyInput && it.available_to_return > 0) {
        chk.checked = true;
        qtyInput.value = it.available_to_return;
      }
    }
    this.calcReturnTotal();
  },

  calcReturnTotal() {
    if (!this._currentReturnSale || !this._currentReturnSale.items) return;
    const cur = Utils.curSymbol();
    let grandTotal = 0;
    let totalPieces = 0;

    for (const it of this._currentReturnSale.items) {
      const qtyInput = document.getElementById(`retQty_${it.id}`);
      const subtotalEl = document.getElementById(`retSubtotal_${it.id}`);
      const qty = qtyInput ? (Number(qtyInput.value) || 0) : 0;
      const unitPrice = it.unit_price * (1 - (it.discount_percent || 0) / 100);
      const subtotal = Math.round(qty * unitPrice * 100) / 100;

      if (subtotalEl) {
        subtotalEl.textContent = `${subtotal.toFixed(2)} ${cur}`;
      }

      grandTotal += subtotal;
      totalPieces += qty;
    }

    const totalDisplay = document.getElementById('retTotalDisplay');
    if (totalDisplay) {
      totalDisplay.textContent = `${grandTotal.toFixed(2)} ${cur}`;
    }

    const countDisplay = document.getElementById('retItemsCountDisplay');
    if (countDisplay) {
      countDisplay.textContent = `${tf('pos_piece_s_selected_for_return_2', totalPieces)}`;
    }

    const btnConfirm = document.getElementById('btnConfirmReturn');
    if (btnConfirm) {
      btnConfirm.disabled = totalPieces <= 0;
    }
  },

  async confirmSaleReturn(saleId) {
    if (!this._currentReturnSale) return;

    const itemsToReturn = [];
    for (const it of this._currentReturnSale.items) {
      const qtyInput = document.getElementById(`retQty_${it.id}`);
      const restockChk = document.getElementById(`retRestock_${it.id}`);
      const qty = qtyInput ? (Number(qtyInput.value) || 0) : 0;
      if (qty > 0) {
        itemsToReturn.push({
          sale_item_id: it.id,
          product_id: it.product_id,
          product_name: it.name_ar,
          quantity: qty,
          unit_price: it.unit_price,
          restock: restockChk ? restockChk.checked : true
        });
      }
    }

    if (itemsToReturn.length === 0) {
      return Toast.warning(t('pos_choose_a_quantity_for_at_least'));
    }

    const refundMethod = document.getElementById('retRefundMethod')?.value || 'cash';
    const reason = document.getElementById('retReason')?.value?.trim() || 'إرجاع بضاعة من قبل العميل';

    try {
      Loading.show();
      const returnResult = await window.api.pos.createSaleReturn({
        sale_id: saleId,
        items: itemsToReturn,
        refund_method: refundMethod,
        reason: reason,
        user_id: App?.currentUser?.id || null
      });
      Loading.hide();

      Toast.success(`${tf('pos_return_completed_no', returnResult.return_number)}`);
      Modal.close();

      // Show receipt for return
      this.showReturnReceiptModal(returnResult);

      // Refresh product list in POS to reflect restocked inventory
      if (typeof this.loadProducts === 'function') {
        this.loadProducts();
      }
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('pos_return_failed'));
    }
  },

  showReturnReceiptModal(ret) {
    if (!ret) return;
    const cur = Utils.curSymbol();
    const shopName = App?.settings?.shop_name || t('pos_el_moyaser_shop');
    const shopPhone = App?.settings?.shop_phone || '';
    const shopAddress = App?.settings?.shop_address || '';
    const footer = I18n.trData(App?.settings?.receipt_footer) || t('pos_thank_you_for_your_business_2');

    Modal.open(
      `${tf('pos_return_receipt', ret.return_number)}`,
      `
      <div id="returnReceiptContent" style="font-family:'Segoe UI', Tahoma, Arial, sans-serif;max-width:380px;margin:0 auto;padding:16px;background:#fff;color:#000;border:1px dashed #ccc;border-radius:4px;direction:${I18n.dir()};text-align:${I18n.start()}">
        <!-- Header -->
        <div style="text-align:center;border-bottom:2px dashed #000;padding-bottom:10px;margin-bottom:10px">
          <h2 style="margin:0 0 4px 0;font-size:1.3rem;font-weight:900">${Utils.escapeHtml(shopName)}</h2>
          ${shopPhone ? `<div style="font-size:0.85rem">${tf('pos_phone', Utils.escapeHtml(shopPhone))}</div>` : ''}
          ${shopAddress ? `<div style="font-size:0.85rem">${Utils.escapeHtml(shopAddress)}</div>` : ''}
          <div style="display:inline-block;background:#000;color:#fff;padding:2px 12px;border-radius:3px;font-weight:800;font-size:0.9rem;margin-top:6px">
            ${t('pos_sales_return_receipt')}
          </div>
        </div>

        <!-- Return Details -->
        <div style="font-size:0.85rem;line-height:1.6;border-bottom:1px solid #ddd;padding-bottom:8px;margin-bottom:8px">
          <div><strong>${t('pos_return_receipt_no')}</strong> <code style="font-weight:700">${ret.return_number}</code></div>
          <div><strong>${t('pos_original_invoice')}</strong> <code>${ret.invoice_number}</code></div>
          <div><strong>${t('pos_return_date')}</strong> ${Utils.datetime(ret.created_at)}</div>
          ${ret.customer_name ? `<div><strong>${t('pos_customer')}</strong> ${Utils.escapeHtml(ret.customer_name)}</div>` : ''}
          ${ret.user_name ? `<div><strong>${t('pos_user')}</strong> ${Utils.escapeHtml(ret.user_name)}</div>` : ''}
          <div><strong>${t('pos_refund_method')}</strong> ${ret.refund_method === 'credit_reduction' ? t('pos_deducted_from_the_customers_debt') : t('pos_cash_from_the_register')}</div>
          ${ret.reason ? `<div><strong>${t('pos_reason')}</strong> ${Utils.escapeHtml(I18n.trData(ret.reason))}</div>` : ''}
        </div>

        <!-- Items Table -->
        <table style="width:100%;border-collapse:collapse;font-size:0.85rem;margin-bottom:10px">
          <thead>
            <tr style="border-bottom:1px solid #000;text-align:${I18n.start()}">
              <th style="padding:4px 0">${t('pos_item_2')}</th>
              <th style="padding:4px 0;text-align:center">${t('quantity')}</th>
              <th style="padding:4px 0;text-align:left">${t('price')}</th>
              <th style="padding:4px 0;text-align:left">${t('pd_col_subtotal')}</th>
            </tr>
          </thead>
          <tbody>
            ${(ret.items || []).map(it => `
              <tr style="border-bottom:1px dashed #eee">
                <td style="padding:4px 0">${Utils.escapeHtml(it.product_name || t('pos_item_s'))}</td>
                <td style="padding:4px 0;text-align:center">${it.quantity}</td>
                <td style="padding:4px 0;text-align:left">${Number(it.unit_price).toFixed(2)}</td>
                <td style="padding:4px 0;text-align:left;font-weight:700">${Number(it.refund_subtotal).toFixed(2)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <!-- Totals -->
        <div style="border-top:2px solid #000;padding-top:8px;font-size:1.05rem;font-weight:900;display:flex;justify-content:space-between;color:#dc2626">
          <span>${t('pos_total_refunded')}</span>
          <span>${Number(ret.total_refund_amount).toFixed(2)} ${cur}</span>
        </div>

        <!-- Footer -->
        <div style="text-align:center;margin-top:14px;font-size:0.8rem;color:#555;border-top:1px dashed #999;padding-top:8px">
          ${Utils.escapeHtml(footer)}
        </div>
      </div>
      `,
      `
      <button class="btn btn-secondary" onclick="Modal.close()">${t('close')}</button>
      <button class="btn btn-primary" onclick="POSModule.printReturnReceipt()" title="${ta('pos_print_return_receipt')}">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle;margin-left:4px"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
        <span>${t('print')}</span>
      </button>
      `
    );
  },

  printReturnReceipt() {
    const content = document.getElementById('returnReceiptContent');
    if (!content) return;
    const paperSize = App?.settings?.receipt_paper_size || '80mm';
    const styles = Utils.getReceiptPrintStyles ? Utils.getReceiptPrintStyles(paperSize) : '';
    const html = `<!DOCTYPE html>
      <html dir="${I18n.dir()}" lang="${I18n.getLang()}">
        <head>
          <meta charset="utf-8">
          <title>${t('return_receipt', 'طباعة وصل استرجاع')}</title>
          <style>
            ${styles}
          </style>
        </head>
        <body>
          <div class="receipt-box">
            ${content.innerHTML}
          </div>
        </body>
      </html>`;
    if (typeof Utils !== 'undefined' && Utils.printHTML) {
      Utils.printHTML(html);
    } else {
      const win = window.open('', '_blank');
      if (!win) return Toast.error(t('inv_could_not_open_the_print_window'));
      win.document.write(html.replace('<body>', '<body onload="window.print()">'));
      win.document.close();
    }
  },

  async showReturnsHistory() {
    try {
      Loading.show();
      const returns = await window.api.pos.getSaleReturns({ limit: 50 });
      Loading.hide();

      Modal.open(
        t('pos_sales_return_history'),
        `
        <div class="table-wrapper" style="max-height:60vh;overflow-y:auto">
          <table class="data-table">
            <thead>
              <tr>
                <th>${t('pos_return_no')}</th>
                <th>${t('pos_original_invoice_2')}</th>
                <th>${t('th_customer')}</th>
                <th>${t('pos_refund_amount')}</th>
                <th>${t('pos_refund_method_2')}</th>
                <th>${t('th_reason')}</th>
                <th>${t('date')}</th>
                <th>${t('actions')}</th>
              </tr>
            </thead>
            <tbody>
              ${(!returns || returns.length === 0) ? `
                <tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text-muted)">${t('pos_no_returns_recorded_yet')}</td></tr>
              ` : returns.map(r => `
                <tr>
                  <td><code style="font-weight:700">${r.return_number}</code></td>
                  <td><code>${r.invoice_number}</code></td>
                  <td>${Utils.escapeHtml(r.customer_name || '—')}</td>
                  <td style="font-weight:700;color:var(--danger)">${Utils.currency(r.total_refund_amount)}</td>
                  <td>${r.refund_method === 'credit_reduction' ? `<span class="badge badge-warning">${t('pos_deducted_from_debt')}</span>` : `<span class="badge badge-primary">${t('cash')}</span>`}</td>
                  <td style="font-size:0.85rem">${Utils.escapeHtml(I18n.trData(r.reason) || '—')}</td>
                  <td style="font-size:0.8rem">${Utils.datetime(r.created_at)}</td>
                  <td>
                    <button class="btn btn-sm btn-outline" onclick="POSModule.viewReturnReceiptById(${r.id})" title="${ta('pos_view_and_print_return_receipt')}">
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                    </button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        `,
        `<button class="btn btn-secondary" onclick="Modal.close()">${t('close')}</button>`,
        'modal-lg'
      );
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('pos_could_not_load_returns'));
    }
  },

  async viewReturnReceiptById(returnId) {
    try {
      Loading.show();
      const ret = await window.api.pos.getSaleReturn({ id: returnId });
      Loading.hide();
      if (!ret) return Toast.error(t('pos_return_receipt_not_found'));
      this.showReturnReceiptModal(ret);
    } catch (e) {
      Loading.hide();
      Toast.error(e.message);
    }
  },

  // =============================================
  // FACTURE DE VENTE — الفاتورة الرسمية A4
  // =============================================
  _currentFormalInvoicePrintHTML: null,

  async printFormalInvoiceFromCurrent() {
    const sale = this._currentReceiptSale || this.lastSale;
    if (!sale) return Toast.error(t('pos_no_invoice_selected'));
    await this._generateFormalInvoice(sale);
  },

  async printFormalInvoice(saleId) {
    try {
      Loading.show();
      const sale = await window.api.pos.getSale({ id: saleId });
      Loading.hide();
      if (!sale) return Toast.error(t('pd_not_found'));
      await this._generateFormalInvoice(sale);
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('pos_could_not_load_the_invoice_2'));
    }
  },

  printFormalInvoiceNow() {
    if (!this._currentFormalInvoicePrintHTML) return;

    // Ensure all products in this formal invoice are persisted and tracked in inventory (المخزون)
    if (this._currentFormalSale && this._currentFormalSale.id && window.api?.pos?.syncFormalInvoiceToInventory) {
      window.api.pos.syncFormalInvoiceToInventory({ saleId: this._currentFormalSale.id })
        .then(() => {
          if (typeof this.loadProducts === 'function') this.loadProducts();
          if (window.InventoryModule?.load) window.InventoryModule.load();
          if (window.InventoryMovementsModule?.load) window.InventoryMovementsModule.load();
        })
        .catch(console.error);
    }

    if (typeof Utils !== 'undefined' && Utils.printHTML) {
      Utils.printHTML(this._currentFormalInvoicePrintHTML);
    } else {
      const win = window.open('', '_blank');
      if (!win) return Toast.error(t('inv_could_not_open_the_print_window'));
      win.document.write(this._currentFormalInvoicePrintHTML);
      win.document.close();
    }
  },

  _numberToArabicWords(amount) {
    // Shared with the phone app (packages/core/src/words.js): same words on every device
    if (window.MoyaserWords) return window.MoyaserWords.toArabic(amount, App.settings?.currency_code || 'DZD');
    const intPart = Math.floor(amount);
    const decPart = Math.round((amount - intPart) * 100);

    const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة',
      'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر',
      'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
    const tens = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
    const hundreds = ['', 'مائة', 'مئتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];

    function convertGroup(n) {
      if (n === 0) return '';
      const h = Math.floor(n / 100);
      const r = n % 100;
      let s = '';
      if (h > 0) s += hundreds[h];
      if (r > 0) {
        if (s) s += ' و';
        if (r < 20) {
          s += ones[r];
        } else {
          const t = Math.floor(r / 10);
          const o = r % 10;
          if (o > 0) s += ones[o] + ' و';
          s += tens[t];
        }
      }
      return s;
    }

    if (intPart === 0) {
      let res = 'صفر دينار جزائري';
      if (decPart > 0) res += ' و ' + convertGroup(decPart) + ' سنتيم';
      return res;
    }

    const billions = Math.floor(intPart / 1000000000);
    const millions = Math.floor((intPart % 1000000000) / 1000000);
    const thousands = Math.floor((intPart % 1000000) / 1000);
    const rest = intPart % 1000;

    let parts = [];
    if (billions > 0) parts.push(convertGroup(billions) + ' مليار');
    if (millions > 0) parts.push(convertGroup(millions) + ' مليون');
    if (thousands > 0) {
      if (thousands === 1) parts.push('ألف');
      else if (thousands === 2) parts.push('ألفان');
      else if (thousands >= 3 && thousands <= 10) parts.push(convertGroup(thousands) + ' آلاف');
      else parts.push(convertGroup(thousands) + ' ألف');
    }
    if (rest > 0) parts.push(convertGroup(rest));

    let res = parts.join(' و ') + ' دينار جزائري';
    if (decPart > 0) {
      res += ' و ' + convertGroup(decPart) + ' سنتيم';
    }
    return res;
  },

  _numberToFrenchWords(amount) {
    if (window.MoyaserWords) return window.MoyaserWords.toFrench(amount, App.settings?.currency_code || 'DZD');
    const intPart = Math.floor(amount);
    const decPart = Math.round((amount - intPart) * 100);

    const ones = ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf',
      'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
    const tens = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante-dix', 'quatre-vingt', 'quatre-vingt-dix'];

    function twoDigits(n) {
      if (n < 20) return ones[n];
      const t = Math.floor(n / 10);
      const o = n % 10;
      if (t === 7) return 'soixante-' + (o === 1 ? 'et-onze' : ones[10 + o]);
      if (t === 9) return 'quatre-vingt-' + ones[10 + o];
      if (o === 0) return tens[t] + (t === 8 ? 's' : '');
      if (o === 1 && t < 8) return tens[t] + '-et-un';
      return tens[t] + '-' + ones[o];
    }

    function threeDigits(n) {
      if (n === 0) return '';
      const h = Math.floor(n / 100);
      const r = n % 100;
      let s = '';
      if (h === 1) s = 'cent';
      else if (h > 1) s = ones[h] + ' cent' + (r === 0 ? 's' : '');
      if (r > 0) {
        if (s) s += ' ';
        s += twoDigits(r);
      }
      return s;
    }

    if (intPart === 0) {
      let res = 'Zéro dinar algérien';
      if (decPart > 0) res += ' et ' + twoDigits(decPart) + ' centimes';
      return res;
    }

    const millions = Math.floor(intPart / 1000000);
    const thousands = Math.floor((intPart % 1000000) / 1000);
    const rest = intPart % 1000;

    let parts = [];
    if (millions > 0) parts.push((millions === 1 ? 'un million' : threeDigits(millions) + ' millions'));
    if (thousands > 0) parts.push((thousands === 1 ? 'mille' : threeDigits(thousands) + ' mille'));
    if (rest > 0) parts.push(threeDigits(rest));

    let res = parts.join(' ');
    res = res.charAt(0).toUpperCase() + res.slice(1);
    res += ' dinars algériens';
    if (decPart > 0) {
      res += ' et ' + twoDigits(decPart) + ' centimes';
    }
    return res;
  },

  async _generateFormalInvoice(sale) {
    this._currentFormalSale = sale;
    const cur = App?.settings?.currency_symbol || 'د.ج';
    const shopName = App?.settings?.shop_name || 'الميسر';
    const shopPhone = App?.settings?.shop_phone || '';
    const shopAddress = App?.settings?.shop_address || '';
    const shopTaxNumber = App?.settings?.shop_tax_number || '';
    const shopLogo = App?.settings?.shop_logo || '../assets/logo.png';

    const finalAmount = Number(sale.final_amount) || 0;
    const paidAmount = Number(sale.paid_amount) || 0;
    const discount = Number(sale.discount_amount) || 0;
    const tax = Number(sale.tax_amount) || 0;
    const subtotal = Number(sale.total_amount) || 0;
    const remaining = Math.max(0, finalAmount - paidAmount);

    const isPending = sale.is_pending_sale || sale.payment_method === 'pending' || (sale.notes && sale.notes.includes('بيع معلق'));

    // ── Payment method (FR / AR)
    let reglement = 'نقدي / espèces';
    if (isPending) {
      reglement = 'بيع معلق (اتفاق) / Vente en attente';
    } else if (sale.payment_method === 'card') {
      reglement = 'بطاقة بنكية / Carte bancaire';
    } else if (sale.payment_method === 'credit') {
      reglement = 'آجل / Crédit';
    }

    // ── Status (Statut / الحالة)
    let statutHtml = '';
    if (isPending) {
      statutHtml = `
        <div style="font-weight:800;font-size:0.95rem;color:#b45309">بيع معلق / Vente en attente</div>
        <div style="font-size:0.75rem;color:#78350f;margin-top:2px">بتفاهم مع المحل (تسديد لاحق)</div>
      `;
    } else if (remaining === 0 || paidAmount >= finalAmount) {
      statutHtml = `
        <div style="font-weight:800;font-size:0.95rem;color:#15803d">Payée intégralement / مدفوعة بالكامل</div>
      `;
    } else if (paidAmount > 0) {
      statutHtml = `
        <div style="font-weight:800;font-size:0.95rem;color:#b45309">مدفوعة جزئياً / Partiellement payée</div>
      `;
    } else {
      statutHtml = `
        <div style="font-weight:800;font-size:0.95rem;color:#dc2626">آجل غير مدفوع / Non payée</div>
      `;
    }

    // ── Dates
    const invoiceDate = sale.created_at ? new Date(sale.created_at) : new Date();
    const monthsAr = ['جانفي', 'فيفري', 'مارس', 'أفريل', 'ماي', 'جوان', 'جويلية', 'أوت', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    const dateFormatted = `${invoiceDate.getDate()} ${monthsAr[invoiceDate.getMonth()]} ${invoiceDate.getFullYear()}`;

    // ── Items
    const items = sale.items || [];
    const nbArticles = items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);

    // ── Numbers to Words (FR & AR)
    const amountWordsFr = this._numberToFrenchWords(finalAmount);
    const amountWordsAr = this._numberToArabicWords(finalAmount);

    // ── QR Code
    let qrImgHtml = '';
    try {
      if (window.api?.system?.generateQRCode) {
        const qrData = await window.api.system.generateQRCode(sale.invoice_number || 'INV');
        if (qrData) {
          qrImgHtml = `<img src="${qrData}" style="width:58px;height:58px;display:block;border:1px solid #e2e8f0;border-radius:3px" alt="QR">`;
        }
      }
    } catch (_) {}

    // ── Logo
    const logoHtml = shopLogo
      ? `<img src="${shopLogo}" style="max-height:65px;max-width:95px;object-fit:contain;display:block" alt="Logo">`
      : `<img src="../assets/logo.png" style="max-height:65px;max-width:95px;object-fit:contain;display:block" alt="Logo">`;

    // ── Formatted numbers (FR locale style with space / comma as in DZ invoices)
    const fmtNumber = n => Number(n).toLocaleString('en-US', { minimumFractionDigits: (Number(n) % 1 !== 0 ? 1 : 0), maximumFractionDigits: 2 });
    const fmtHT = fmtNumber(subtotal);
    const fmtTTC = fmtNumber(finalAmount);
    const fmtPaid = fmtNumber(paidAmount);
    const fmtReste = fmtNumber(remaining);

    // ── Table rows in exact RTL order matching photo:
    // [#] | [المرجع / Réf.] | [الوصف / Désignation] | [الوحدة / Unité] | [الكمية / Qté] | [سعر الوحدة / PU] | [المبلغ / Montant]
    const itemsRows = items.map((item, idx) => {
      const qty = Number(item.quantity) || 0;
      const unitPrice = Number(item.unit_price) || 0;
      const lineTotal = Number(item.subtotal) || (qty * unitPrice);
      const isManual = !item.product_id;
      const name = Utils.escapeHtml(item.name_ar || item.product_name || '—');
      const ref = Utils.escapeHtml(item.barcode || item.sku || '—');

      return `
        <tr style="border-bottom:1px solid #94a3b8">
          <td style="text-align:center;padding:5px 2px;border-left:1px solid #94a3b8;font-size:0.83rem;font-weight:600">${idx + 1}</td>
          <td style="text-align:center;padding:5px 4px;border-left:1px solid #94a3b8;font-size:0.78rem;color:#475569">${ref}</td>
          <td style="text-align:right;padding:5px 8px;border-left:1px solid #94a3b8;font-size:0.83rem;font-weight:600">${name}${isManual ? ' <span style="font-size:0.68rem;color:#b45309">(يدوي)</span>' : ''}</td>
          <td style="text-align:center;padding:5px 4px;border-left:1px solid #94a3b8;font-size:0.83rem">${item.unit ? Utils.escapeHtml(item.unit) : '—'}</td>
          <td style="text-align:center;padding:5px 4px;border-left:1px solid #94a3b8;font-size:0.83rem;font-weight:600">${qty}</td>
          <td style="text-align:center;padding:5px 6px;border-left:1px solid #94a3b8;font-size:0.83rem">${fmtNumber(unitPrice)}</td>
          <td style="text-align:left;padding:5px 8px;font-size:0.83rem;font-weight:700">${fmtNumber(lineTotal)}</td>
        </tr>
      `;
    }).join('');

    // ── Core A4 Invoice HTML
    const invoiceBodyHTML = `
      <div style="direction:rtl;text-align:right;font-family:'Segoe UI',Arial,Tahoma,sans-serif;color:#000;background:#fff;width:100%;box-sizing:border-box">

        <!-- ══ TOP HEADER ══ -->
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:12px;direction:ltr">

          <!-- TOP LEFT: QR + Title + Invoice Num + Date + Reglement -->
          <div style="display:flex;gap:10px;align-items:flex-start;text-align:left">
            ${qrImgHtml ? `<div>${qrImgHtml}</div>` : ''}
            <div>
              <div style="font-size:1.05rem;font-weight:900;color:#000;letter-spacing:0.3px">
                FACTURE DE VENTE / فاتورة بيع
              </div>
              <div style="font-size:1rem;font-weight:800;color:#1e293b;margin:1px 0">
                ${Utils.escapeHtml(sale.invoice_number)}
              </div>
              <div style="font-size:0.82rem;color:#334155;margin-top:2px">
                <strong>Date / التاريخ :</strong> ${dateFormatted}
              </div>
              <div style="font-size:0.82rem;color:#334155;margin-top:1px">
                <strong>Règlement / طريقة الدفع :</strong> ${reglement}
              </div>
            </div>
          </div>

          <!-- TOP RIGHT: Shop Name + Logo + Phone -->
          <div style="text-align:right">
            <div style="display:flex;align-items:center;justify-content:flex-end;gap:10px">
              <div>
                <div style="font-size:1.35rem;font-weight:900;color:#000;line-height:1.2">${Utils.escapeHtml(shopName)}</div>
                ${shopPhone ? `<div style="font-size:0.82rem;color:#334155;margin-top:2px;direction:ltr">Tél : ${Utils.escapeHtml(shopPhone)} / هاتف</div>` : ''}
                ${shopAddress ? `<div style="font-size:0.75rem;color:#64748b">${Utils.escapeHtml(shopAddress)}</div>` : ''}
              </div>
              <div>${logoHtml}</div>
            </div>
          </div>
        </div>

        <!-- ══ BOXES: Statut (Left) & Facturé à (Right) ══ -->
        <div style="display:flex;gap:12px;margin-bottom:12px;direction:ltr">
          <!-- Left Box: Statut / الحالة -->
          <div style="flex:1;border:1px solid #94a3b8;border-radius:6px;padding:8px 12px;text-align:center;background:#fff;display:flex;flex-direction:column;justify-content:center">
            <div style="font-size:0.76rem;color:#64748b;font-weight:700;margin-bottom:3px">الحالة / Statut</div>
            ${statutHtml}
            <div style="font-size:0.78rem;color:#475569;margin-top:3px">
              عدد البنود / Nb articles : <strong>${nbArticles}</strong>
            </div>
          </div>

          <!-- Right Box: Facturé à / فاتورة إلى -->
          <div style="flex:1.4;border:1px solid #94a3b8;border-radius:6px;padding:8px 16px;text-align:right;background:#fff;direction:rtl">
            <div style="font-size:0.76rem;color:#64748b;font-weight:700">فاتورة إلى / Facturé à</div>
            <div style="font-size:1.15rem;font-weight:900;color:#000;margin-top:4px">
              ${Utils.escapeHtml(sale.customer_name || 'زبون عام / Client')}
            </div>
            ${sale.customer_phone ? `<div style="font-size:0.8rem;color:#334155;margin-top:2px">هاتف: ${Utils.escapeHtml(sale.customer_phone)}</div>` : ''}
          </div>
        </div>

        <!-- ══ ITEMS TABLE (RTL) ══ -->
        <!-- Ordered Right-to-Left: [#] | [المرجع / Réf.] | [الوصف / Désignation] | [الوحدة / Unité] | [الكمية / Qté] | [سعر الوحدة / PU] | [المبلغ / Montant] -->
        <table style="width:100%;border-collapse:collapse;border:1px solid #000;margin-bottom:14px;direction:rtl">
          <thead>
            <tr style="border-bottom:1.5px solid #000;background:#fff">
              <th style="width:28px;text-align:center;padding:5px 2px;border-left:1px solid #000;font-size:0.82rem">
                #
              </th>
              <th style="width:80px;text-align:center;padding:5px 4px;border-left:1px solid #000;font-size:0.78rem">
                المرجع / Réf.
              </th>
              <th style="text-align:right;padding:5px 8px;border-left:1px solid #000;font-size:0.82rem">
                الوصف / Désignation
              </th>
              <th style="width:55px;text-align:center;padding:5px 2px;border-left:1px solid #000;font-size:0.78rem">
                الوحدة / Unité
              </th>
              <th style="width:60px;text-align:center;padding:5px 2px;border-left:1px solid #000;font-size:0.78rem">
                الكمية / Qté
              </th>
              <th style="width:100px;text-align:center;padding:5px 4px;border-left:1px solid #000;font-size:0.78rem">
                سعر الوحدة / PU<br><span style="font-size:0.7rem;font-weight:normal">(${cur})</span>
              </th>
              <th style="width:115px;text-align:left;padding:5px 8px;font-size:0.78rem">
                المبلغ / Montant<br><span style="font-size:0.7rem;font-weight:normal">(${cur})</span>
              </th>
            </tr>
          </thead>
          <tbody>
            ${itemsRows}
          </tbody>
        </table>

        <!-- ══ TOTALS (Left) & AMOUNT IN WORDS (Right) ══ -->
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;margin-bottom:14px;direction:ltr">

          <!-- Left Side: Totals -->
          <div style="flex:1;max-width:320px;font-size:0.85rem">
            <div style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid #e2e8f0">
              <span style="font-weight:600;color:#334155">Total HT / (HT) المبلغ الخاضع</span>
              <strong style="direction:rtl">${fmtHT} ${cur}</strong>
            </div>
            ${discount > 0 ? `
              <div style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid #e2e8f0;color:#dc2626">
                <span>Remise / الخصم</span>
                <strong style="direction:rtl">-${fmtNumber(discount)} ${cur}</strong>
              </div>
            ` : ''}
            ${tax > 0 ? `
              <div style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid #e2e8f0;color:#0369a1">
                <span>TVA / الضريبة</span>
                <strong style="direction:rtl">+${fmtNumber(tax)} ${cur}</strong>
              </div>
            ` : ''}
            <div style="display:flex;justify-content:space-between;padding:6px 0;margin:3px 0;border-top:1.5px solid #000;border-bottom:1.5px solid #000;font-size:1.05rem;font-weight:900">
              <span>Total TTC / (TTC) المبلغ الإجمالي</span>
              <span style="direction:rtl">${fmtTTC} ${cur}</span>
            </div>
            <div style="display:flex;justify-content:space-between;padding:3px 0;font-weight:700;color:#15803d">
              <span>Payé / المدفوع</span>
              <span style="direction:rtl">${fmtPaid} ${cur}</span>
            </div>
            ${remaining > 0 ? `
              <div style="display:flex;justify-content:space-between;padding:3px 0;font-weight:800;color:#dc2626;border-top:1px dashed #dc2626;margin-top:2px">
                <span>${isPending ? 'Reste (En attente) / المتبقي (معلق)' : 'Reste à payer / المبلغ المتبقي'}</span>
                <span style="direction:rtl">${fmtReste} ${cur}</span>
              </div>
            ` : ''}
          </div>

          <!-- Right Side: Amount in Words Box -->
          <div style="flex:1.4;border:1px solid #94a3b8;border-radius:6px;padding:10px 14px;background:#fff;direction:rtl">
            <div style="font-size:0.78rem;font-weight:700;color:#475569;margin-bottom:4px;border-bottom:1px dashed #cbd5e1;padding-bottom:3px">
              المبلغ بالحروف / Arrêté à la somme de
            </div>
            <div style="font-size:0.92rem;font-weight:900;color:#000;line-height:1.5;margin-bottom:4px">
              ${amountWordsAr}
            </div>
            <div style="font-size:0.78rem;color:#334155;font-style:italic;direction:ltr;text-align:left">
              ${amountWordsFr}
            </div>
          </div>
        </div>

        <!-- ══ CONDITIONS ══ -->
        <div style="border-top:1px solid #cbd5e1;padding-top:8px;margin-bottom:16px;font-size:0.76rem;color:#334155;direction:rtl;line-height:1.5">
          <strong>شروط الدفع / Conditions :</strong>
          السلع المبيعة لا تُرجع ولا تُستبدل بعد 48 ساعة من الاستلام — الدفع حسب الاتفاق المذكور أعلاه.
        </div>

        <!-- ══ SIGNATURES & THANKS ══ -->
        <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:10px;padding-top:4px;direction:ltr">
          <!-- Left: Signature vendeur -->
          <div style="text-align:center;width:200px">
            <div style="font-size:0.76rem;font-weight:700;color:#1e293b;margin-bottom:36px">
              توقيع البائع والختم / Signature du vendeur &amp; cachet
            </div>
            <div style="border-top:1px dotted #64748b;margin:0 10px"></div>
          </div>

          <!-- Center: Signature client -->
          <div style="text-align:center;width:200px">
            <div style="font-size:0.76rem;font-weight:700;color:#1e293b;margin-bottom:36px">
              توقيع العميل / Signature du client
            </div>
            <div style="border-top:1px dotted #64748b;margin:0 10px"></div>
          </div>

          <!-- Right: Thanks message -->
          <div style="text-align:right;font-size:0.82rem;font-weight:700;color:#334155;direction:rtl">
            شكراً لتعاملكم معنا — نتمنى لكم يوماً سعيداً
          </div>
        </div>

      </div>
    `;

    // ── Full printable HTML document
    const fullPrintableHTML = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<title>FACTURE DE VENTE — ${sale.invoice_number}</title>
<style>
@page { size: A4 portrait; margin: 10mm 12mm 10mm 12mm; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: 'Segoe UI', Arial, Tahoma, sans-serif;
  color: #000;
  background: #fff;
  padding: 0;
  margin: 0;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
@media print {
  body { padding: 0; margin: 0; }
  .no-print { display: none !important; }
}
</style>
</head>
<body>
  ${invoiceBodyHTML}
</body>
</html>`;

    this._currentFormalInvoicePrintHTML = fullPrintableHTML;

    // ── Open Modal for Screen Preview ("مع عرض الفاتورة")
    Modal.open(
      `📄 معاينة الفاتورة الرسمية — ${sale.invoice_number}`,
      `
      <div style="background:#e2e8f0;padding:16px;border-radius:8px;max-height:76vh;overflow-y:auto;display:flex;justify-content:center">
        <div id="formalInvoiceA4View" style="background:#fff;width:100%;max-width:820px;min-height:960px;padding:26px 30px;box-shadow:0 4px 20px rgba(0,0,0,0.15);border:1px solid #cbd5e1;box-sizing:border-box">
          ${invoiceBodyHTML}
        </div>
      </div>
      `,
      `
      <button class="btn btn-secondary" onclick="Modal.close()">${t('close', 'إغلاق')}</button>
      <button class="btn btn-primary btn-lg" onclick="POSModule.printFormalInvoiceNow()" style="display:inline-flex;align-items:center;gap:8px;font-weight:700;padding:9px 24px;font-size:1rem">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
        <span>طباعة الفاتورة (A4)</span>
      </button>
      `,
      'modal-lg'
    );
  },

  // =============================================
  // HANDWRITTEN INVOICE SCANNER & CONVERTER
  // تصوير وتحويل الفاتورة اليدوية إلى فاتورة رسمية
  // =============================================
  hwScanState: {
    stream: null,
    watchdog: null,
    currentImage: null,
    rows: []
  },

  async openHandwrittenInvoiceScannerModal() {
    const cur = Utils.curSymbol();
    let customersList = this.customers || [];
    if (!customersList || customersList.length === 0) {
      try {
        customersList = await window.api.pos.getCustomers();
        this.customers = customersList;
      } catch (_) {}
    }

    const custOptions = (customersList || []).map(c => `
      <option value="${c.id}" ${this.selectedCustomer == c.id ? 'selected' : ''}>${Utils.escapeHtml(c.full_name || c.name || '')} ${c.phone ? `(${c.phone})` : ''}</option>
    `).join('');

    Modal.open(
      `<div style="display:flex;align-items:center;gap:10px">
        <div style="width:36px;height:36px;border-radius:8px;background:rgba(14,165,233,0.15);color:#0284c7;display:flex;align-items:center;justify-content:center">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
        </div>
        <div>
          <div style="font-weight:800;font-size:1.15rem;color:var(--text-primary)">${t('pos_scan_a_handwritten_invoice_and_turn')}</div>
          <div style="font-size:0.8rem;color:var(--text-secondary);margin-top:2px">${t('pos_photograph_the_handwritten_receipt_and_extract')}</div>
        </div>
      </div>`,
      `
      <div style="direction:${I18n.dir()};text-align:${I18n.start()}">
        <!-- ══ TWO COLUMN MODERN GRID ══ -->
        <div style="display:grid;grid-template-columns:350px 1fr;gap:14px;align-items:start">

          <!-- ── RIGHT COLUMN: SCANNER / CAMERA / UPLOAD ── -->
          <div style="display:flex;flex-direction:column;gap:10px">
            
            <!-- TABS: Camera vs File -->
            <div class="tabs" style="display:flex;gap:4px;padding:3px;background:var(--bg-secondary);border-radius:8px;border:1px solid var(--border)">
              <button type="button" class="tab-btn active" id="hwTabBtnCamera" onclick="POSModule.switchHwTab('camera')" style="flex:1;display:flex;align-items:center;justify-content:center;gap:6px;font-size:0.82rem;padding:6px">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
                <span>${t('pos_live_camera')}</span>
              </button>
              <button type="button" class="tab-btn" id="hwTabBtnFile" onclick="POSModule.switchHwTab('file')" style="flex:1;display:flex;align-items:center;justify-content:center;gap:6px;font-size:0.82rem;padding:6px">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                <span>${t('pos_upload_image')}</span>
              </button>
            </div>

            <!-- CAMERA SECTION -->
            <div id="hwCameraSection" style="display:flex;flex-direction:column;gap:8px">
              <div style="position:relative;background:#0f172a;border-radius:8px;overflow:hidden;border:2px solid var(--border);text-align:center;height:180px;display:flex;align-items:center;justify-content:center">
                <video id="hwScanVideo" autoplay playsinline muted style="width:100%;height:100%;object-fit:cover;display:none"></video>
                <canvas id="hwScanCanvas" style="display:none"></canvas>
                <div id="hwCameraPlaceholder" style="color:var(--text-muted);padding:14px">
                  <div style="display:flex;justify-content:center;margin-bottom:6px;color:#38bdf8">
                    <svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
                  </div>
                  <div style="font-weight:700;font-size:0.85rem;color:#f8fafc">${t('pos_click')} "${t('inv_start_camera')}" ${t('pos_to_photograph_the_invoice')}</div>
                  <div style="font-size:0.75rem;margin-top:3px;color:#94a3b8">${t('pos_make_sure_the_lighting_is_good')}</div>
                </div>
              </div>
              <div style="display:flex;gap:6px;align-items:center;justify-content:space-between">
                <button type="button" class="btn btn-sm" id="btnHwToggleCam" onclick="POSModule.toggleHwWebcam()" style="background:#0284c7;color:#fff;border:none;font-weight:700;display:inline-flex;align-items:center;gap:6px;padding:6px 12px">
                  <span>📹 ${t('inv_start_camera')}</span>
                </button>
                <button type="button" class="btn btn-sm" id="btnHwCapturePhoto" onclick="POSModule.captureHwPhoto()" disabled style="background:#16a34a;color:#fff;border:none;font-weight:700;display:inline-flex;align-items:center;gap:6px;padding:6px 14px;opacity:0.6;cursor:not-allowed">
                  <span>⚡ ${t('pos_capture_and_read_ocr')}</span>
                </button>
              </div>
              <div id="hwCamStatus" style="font-size:0.78rem;color:var(--text-secondary)">${t('inv_camera_off')}</div>

              <!-- Captured Preview Thumbnail -->
              <div id="hwCapturedPreviewWrap" style="display:none;background:var(--bg-secondary);border:1px solid var(--border);border-radius:6px;padding:6px;text-align:center">
                <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:4px">${t('pos_captured_image')}</div>
                <img id="hwCapturedImg" style="max-height:90px;max-width:100%;border-radius:4px;object-fit:contain">
              </div>
            </div>

            <!-- FILE UPLOAD SECTION -->
            <div id="hwFileSection" style="display:none;flex-direction:column;gap:8px">
              <div style="border:2px dashed var(--border);border-radius:8px;padding:16px 12px;text-align:center;cursor:pointer;background:var(--bg-secondary);transition:all 0.2s"
                onclick="document.getElementById('hwScanFileInput').click()"
                ondragover="event.preventDefault();this.style.borderColor='var(--primary)'"
                ondragleave="this.style.borderColor='var(--border)'"
                ondrop="event.preventDefault();this.style.borderColor='var(--border)';POSModule.handleHwFileDrop(event)">
                <input type="file" id="hwScanFileInput" accept="image/*" style="display:none" onchange="POSModule.handleHwFileInput(this)">
                <div style="display:flex;justify-content:center;margin-bottom:4px;color:var(--primary)">
                  <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                </div>
                <strong style="display:block;font-size:0.88rem">${t('pos_choose_the_handwritten_invoice_image')}</strong>
                <p style="font-size:0.75rem;color:var(--text-muted);margin:2px 0 0">${t('pos_or_drag_the_image_here_jpg')}</p>
              </div>
              <div id="hwFilePreviewWrap" style="display:none;text-align:center;background:var(--bg-surface);padding:8px;border-radius:6px;border:1px solid var(--border)">
                <img id="hwFileImg" style="max-height:120px;max-width:100%;border-radius:4px;object-fit:contain">
                <div style="margin-top:6px">
                  <button type="button" class="btn btn-primary btn-sm" onclick="POSModule.processCurrentImageHw()" style="font-weight:700;font-size:0.8rem">
                    🔍 ${t('pos_extract_the_invoice')}
                  </button>
                </div>
              </div>
            </div>

            <!-- LOADING OCR BOX -->
            <div id="hwScanLoadingBox" style="display:none;padding:10px;background:rgba(14,165,233,0.1);border:1px solid #0284c7;border-radius:6px;text-align:center">
              <div class="loading-spinner" style="margin:0 auto 6px"></div>
              <div id="hwScanLoadingText" style="font-weight:700;color:#0284c7;font-size:0.85rem">${t('pos_reading_the_invoice_text_ocr')}</div>
              <div id="hwScanLoadingSub" style="font-size:0.75rem;color:var(--text-secondary);margin-top:2px">${t('pos_extracting_items_and_prices')}</div>
            </div>

            <!-- Quick Tip & AI Status -->
            <div style="display:flex;flex-direction:column;gap:6px">
              <div style="background:var(--bg-secondary);border:1px solid var(--border);border-radius:6px;padding:6px 10px;font-size:0.75rem;display:flex;align-items:center;justify-content:space-between">
                <span style="font-weight:700">✨ ${t('pos_ai_gemini')}: <span id="posGeminiKeyStatus" style="color:var(--success)">✅ ${t('pos_enabled_100_accuracy_for_handwriting_and')}</span></span>
                <button type="button" class="btn btn-outline btn-sm" id="posGeminiKeyBtn" onclick="POSModule.openGeminiKeyModal()" style="padding:2px 8px;font-size:0.75rem;cursor:pointer">${t('inv_edit_key')}</button>
              </div>
              <div style="background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.25);border-radius:6px;padding:8px 10px;font-size:0.75rem;color:#b45309;line-height:1.4">
                💡 <strong>${t('pos_tip')}</strong> ${t('pos_you_can_type_or_edit_any')}
              </div>
            </div>
          </div>

          <!-- ── LEFT COLUMN: CUSTOMER + ITEMS TABLE + TOTALS ── -->
          <div style="display:flex;flex-direction:column;gap:10px">

            <!-- CUSTOMER & INVOICE DETAILS SECTION -->
            <div style="background:var(--bg-surface);border:1px solid var(--border);border-radius:8px;padding:10px 12px">
              <div style="font-size:0.85rem;font-weight:800;color:var(--text-primary);margin-bottom:8px;display:flex;align-items:center;gap:6px">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                <span>${t('pos_customer_and_payment')}</span>
              </div>
              <div style="display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:8px;margin-bottom:8px">
                <div>
                  <label style="font-size:0.76rem;font-weight:700;display:block;margin-bottom:3px">${t('pos_registered_customer')}</label>
                  <select class="form-control form-control-sm" id="hwCustomerSelect" onchange="POSModule.onHwCustomerSelect(this.value)">
                    <option value="">-- ${t('pos_walk_in_unregistered_customer')} --</option>
                    ${custOptions}
                  </select>
                </div>
                <div>
                  <label style="font-size:0.76rem;font-weight:700;display:block;margin-bottom:3px">${t('pos_or_type_the_customer_name')}</label>
                  <input type="text" class="form-control form-control-sm" id="hwCustomerNameInput" placeholder="${ta('pos_e_g_karim_benali')}">
                </div>
                <div>
                  <label style="font-size:0.76rem;font-weight:700;display:block;margin-bottom:3px">${t('exch_phone_number')}</label>
                  <input type="text" class="form-control form-control-sm" id="hwCustomerPhoneInput" placeholder="05xxxxxxxx">
                </div>
              </div>

              <div style="display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:8px;padding-top:6px;border-top:1px dashed var(--border)">
                <div>
                  <label style="font-size:0.76rem;font-weight:700;display:block;margin-bottom:3px">${t('pos_payment_status')}</label>
                  <select class="form-control form-control-sm" id="hwStatusSelect" onchange="POSModule.onHwStatusChange(this.value)" style="font-weight:700">
                    <option value="paid" selected>✅ ${t('pos_paid_in_full_cash')}</option>
                    <option value="pending" style="color:#d97706;font-weight:800">⚠️ ${t('pos_pending_sale_agreement_with_the_shop')}</option>
                    <option value="credit">⏳ ${t('pos_credit_sale_debt')}</option>
                  </select>
                </div>
                <div>
                  <label style="font-size:0.76rem;font-weight:700;display:block;margin-bottom:3px">${t('pos_amount_paid_in_cash_dzd')}:</label>
                  <input type="number" step="any" min="0" class="form-control form-control-sm" id="hwPaidAmountInput" value="0" style="font-weight:700" oninput="POSModule.recalcHwTotals()">
                </div>
                <div>
                  <label style="font-size:0.76rem;font-weight:700;display:block;margin-bottom:3px">${t('pos_agreement_receipt_notes')}</label>
                  <input type="text" class="form-control form-control-sm" id="hwNotesInput" placeholder="${ta('pos_e_g_handwritten_receipt_pay_later')}">
                </div>
              </div>
            </div>

            <!-- ITEMS TABLE (Extracted rows) -->
            <div style="background:var(--bg-surface);border:1px solid var(--border);border-radius:8px;padding:10px 12px">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:6px">
                <div style="font-weight:800;font-size:0.88rem;display:flex;align-items:center;gap:6px">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
                  <span>${t('pos_invoice_items')} (<span id="hwRowsCountBadge" style="color:var(--primary)">0</span>)</span>
                </div>
                <div style="display:flex;gap:6px">
                  <button type="button" class="btn btn-secondary btn-sm" onclick="POSModule.addHwManualRow()" style="font-size:0.78rem;padding:4px 8px">
                    + ${t('pos_add_an_item')}
                  </button>
                  <button type="button" class="btn btn-outline btn-sm danger" onclick="POSModule.clearHwRows()" style="font-size:0.78rem;padding:4px 8px">
                    ${t('pos_clear_all')}
                  </button>
                </div>
              </div>

              <div style="max-height:220px;overflow-y:auto;border:1px solid var(--border);border-radius:6px;margin-bottom:8px">
                <table class="data-table" style="width:100%;margin:0;font-size:0.83rem">
                  <thead>
                    <tr style="background:var(--bg-secondary);position:sticky;top:0;z-index:2">
                      <th style="width:36px;text-align:center">#</th>
                      <th style="min-width:180px">${t('pos_description')} *</th>
                      <th style="width:75px;text-align:center">${t('quantity')}</th>
                      <th style="width:110px;text-align:center">${tf('pos_unit_price', cur)}</th>
                      <th style="width:110px;text-align:left">${tf('pos_total', cur)}</th>
                      <th style="width:40px;text-align:center">${t('delete')}</th>
                    </tr>
                  </thead>
                  <tbody id="hwTableBody">
                    <!-- Dynamically rendered rows -->
                  </tbody>
                </table>
              </div>

              <!-- SUMMARY BAR -->
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;background:var(--bg-secondary);padding:8px 12px;border-radius:6px;font-size:0.88rem;border:1px solid var(--border)">
                <div>${t('pos_number_of_items')} <strong id="hwTotalItems">0</strong></div>
                <div style="font-weight:900;color:var(--text-primary);font-size:1.02rem">
                  ${t('pos_total_incl_tax')}: <strong id="hwTotalAmount" style="color:var(--primary)">0.00 ${cur}</strong>
                </div>
                <div id="hwDebtRowWrap" style="display:none;color:#dc2626;font-weight:800">
                  <span id="hwDebtLabel">${t('pos_remaining_pending')}:</span> <strong id="hwRemainingAmount">0.00 ${cur}</strong>
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>
      `,
      `
      <button class="btn btn-secondary" onclick="POSModule.closeHandwrittenScannerModal()">${t('cancel', 'إلغاء')}</button>
      <button class="btn btn-outline" onclick="POSModule.loadHandwrittenToCart()" title="${ta('pos_move_the_products_to_the_cart')}">
        🛒 <span>${t('pos_move_to_cart')}</span>
      </button>
      <button class="btn btn-success btn-lg" onclick="POSModule.convertHandwrittenToFormalInvoice()" style="display:inline-flex;align-items:center;gap:8px;font-weight:800;padding:9px 20px;box-shadow:0 4px 14px rgba(22,163,74,0.3)">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
        <span>${t('pos_convert_and_create_the_official_invoice')}</span>
      </button>
      `,
      'modal-xl'
    );

    this.hwScanState = { stream: null, watchdog: null, currentImage: null, rows: [] };
    // Start with 2 empty manual rows so user can type immediately if no photo
    this.addHwManualRow();
    this.addHwManualRow();
  },

  closeHandwrittenScannerModal() {
    this.stopHwWebcam();
    Modal.close();
  },

  switchHwTab(tab) {
    const isCam = tab === 'camera';
    document.getElementById('hwTabBtnCamera')?.classList.toggle('active', isCam);
    document.getElementById('hwTabBtnFile')?.classList.toggle('active', !isCam);
    const camSec = document.getElementById('hwCameraSection');
    const fileSec = document.getElementById('hwFileSection');
    if (camSec) camSec.style.display = isCam ? 'flex' : 'none';
    if (fileSec) fileSec.style.display = isCam ? 'none' : 'flex';
    if (!isCam) this.stopHwWebcam();
  },

  async toggleHwWebcam() {
    if (this.hwScanState.stream) this.stopHwWebcam();
    else await this.startHwWebcam();
  },

  async startHwWebcam() {
    const video = document.getElementById('hwScanVideo');
    const status = document.getElementById('hwCamStatus');
    try {
      if (status) status.textContent = t('inv_connecting_to_the_camera');
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false
        });
      } catch (_) {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      this.hwScanState.stream = stream;
      if (video) { video.srcObject = stream; video.style.display = 'block'; }
      document.getElementById('hwCameraPlaceholder')?.style.setProperty('display', 'none');
      const toggle = document.getElementById('btnHwToggleCam');
      if (toggle) {
        toggle.innerHTML = `<span>⏹ ${t('inv_stop_camera')}</span>`;
        toggle.style.background = '#dc2626';
      }
      const cap = document.getElementById('btnHwCapturePhoto');
      if (cap) {
        cap.disabled = false;
        cap.style.opacity = '1';
        cap.style.cursor = 'pointer';
      }
      if (status) status.textContent = t('pos_camera_on');

      clearInterval(this.hwScanState.watchdog);
      this.hwScanState.watchdog = setInterval(() => {
        if (!document.getElementById('hwScanVideo')) this.stopHwWebcam();
      }, 1000);
    } catch (err) {
      console.error('Camera error:', err);
      if (status) status.textContent = t('pos_could_not_access_the_camera');
      Toast.error(t('pos_could_not_start_the_camera_use'));
    }
  },

  stopHwWebcam() {
    clearInterval(this.hwScanState.watchdog);
    this.hwScanState.watchdog = null;
    if (this.hwScanState.stream) {
      this.hwScanState.stream.getTracks().forEach(t => t.stop());
      this.hwScanState.stream = null;
    }
    const video = document.getElementById('hwScanVideo');
    if (video) { video.srcObject = null; video.style.display = 'none'; }
    const placeholder = document.getElementById('hwCameraPlaceholder');
    if (placeholder) placeholder.style.display = 'block';
    const toggle = document.getElementById('btnHwToggleCam');
    if (toggle) {
      toggle.innerHTML = `<span>📹 ${t('inv_start_camera')}</span>`;
      toggle.style.background = '#0284c7';
    }
    const cap = document.getElementById('btnHwCapturePhoto');
    if (cap) {
      cap.disabled = true;
      cap.style.opacity = '0.6';
      cap.style.cursor = 'not-allowed';
    }
    const status = document.getElementById('hwCamStatus');
    if (status) status.textContent = t('inv_camera_off');
  },

  captureHwPhoto() {
    const video = document.getElementById('hwScanVideo');
    const canvas = document.getElementById('hwScanCanvas');
    if (!video || !canvas || !video.videoWidth) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.95);

    // Show captured image preview in thumbnail box
    const prevWrap = document.getElementById('hwCapturedPreviewWrap');
    const prevImg = document.getElementById('hwCapturedImg');
    if (prevWrap && prevImg) {
      prevImg.src = dataUrl;
      prevWrap.style.display = 'block';
    }

    this.processHwImage(dataUrl);
  },

  handleHwFileInput(input) {
    if (input.files?.[0]) this.loadHwFile(input.files[0]);
  },

  handleHwFileDrop(event) {
    if (event.dataTransfer.files?.[0]) this.loadHwFile(event.dataTransfer.files[0]);
  },

  loadHwFile(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      this.hwScanState.currentImage = e.target.result;
      const wrap = document.getElementById('hwFilePreviewWrap');
      const img = document.getElementById('hwFileImg');
      if (img && wrap) { img.src = this.hwScanState.currentImage; wrap.style.display = 'block'; }
    };
    reader.readAsDataURL(file);
  },

  processCurrentImageHw() {
    if (this.hwScanState.currentImage) {
      this.processHwImage(this.hwScanState.currentImage);
    }
  },

  async preprocessHwImage(dataUrl) {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = dataUrl; });

    // Target width >= 1800 for clean text recognition
    const scale = img.width < 1800 ? Math.ceil(1800 / img.width) : 1;
    const W = img.width * scale;
    const H = img.height * scale;

    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, W, H);
    const imgData = ctx.getImageData(0, 0, W, H);
    const d = imgData.data;

    // Convert to grayscale and find min/max contrast for stretching
    let lo = 255, hi = 0;
    const gray = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const g = Math.round(0.299 * d[i*4] + 0.587 * d[i*4+1] + 0.114 * d[i*4+2]);
      gray[i] = g;
      if (g < lo) lo = g;
      if (g > hi) hi = g;
    }
    const range = (hi - lo) || 1;

    // Apply contrast stretch + slight clean threshold for paper background
    for (let i = 0; i < W * H; i++) {
      let v = Math.round(((gray[i] - lo) / range) * 255);
      if (v > 195) v = 255;
      else if (v < 55) v = 0;
      d[i*4] = d[i*4+1] = d[i*4+2] = v;
      d[i*4+3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas.toDataURL('image/png');
  },

  async processHwImage(dataUrl) {
    const loadingBox = document.getElementById('hwScanLoadingBox');
    const setMsg = (title, sub = '') => {
      if (loadingBox) loadingBox.style.display = 'block';
      const t = document.getElementById('hwScanLoadingText');
      const s = document.getElementById('hwScanLoadingSub');
      if (t) t.textContent = title;
      if (s) s.textContent = sub;
    };

    try {
      setMsg(t('pos_1_2_sharpening_the_handwriting_image'), t('pos_boosting_contrast_and_removing_noise'));
      let enhancedImg = dataUrl;
      try {
        enhancedImg = await this.preprocessHwImage(dataUrl);
      } catch (_) {}

      setMsg(t('pos_2_2_reading_text_and_numbers'), t('pos_extracting_items_quantities_and_prices'));
      const apiKey = localStorage.getItem('gemini_api_key') || '';
      const ocr = await window.api.inventory.scanInvoiceImage({ imageBase64: enhancedImg, apiKey });

      if (loadingBox) loadingBox.style.display = 'none';

      // Attempt to extract customer name if detected in raw text
      if (ocr?.rawText) {
        const custMatch = ocr.rawText.match(/(?:الزبون|السيد|المشتري|client|nom|m\.|mr)\s*[:=\-]?\s*([^\n\r,;0-9]+)/i);
        if (custMatch && custMatch[1]) {
          const cName = custMatch[1].trim();
          const nameInput = document.getElementById('hwCustomerNameInput');
          if (nameInput && !nameInput.value && cName.length > 2 && cName.length < 40) {
            nameInput.value = cName;
          }
        }
      }

      if (ocr?.items && ocr.items.length > 0) {
        Toast.success(`${tf('pos_extracted_item_s_from_the_invoice', ocr.items.length)}`);
        const rows = ocr.items.map(it => ({
          name: it.name_ar || it.name_fr || '',
          qty: Number(it.quantity) || 1,
          unit_price: Number(it.selling_price || it.purchase_price) || 0
        }));
        this.renderHwRows(rows);
      } else {
        Toast.info(t('pos_image_processed_you_can_enter_and'));
      }
    } catch (err) {
      if (loadingBox) loadingBox.style.display = 'none';
      console.error(err);
      Toast.error(tf('inv_could_not_process_the_image', (err.message || '')));
    }
  },

  renderHwRows(items = []) {
    const tbody = document.getElementById('hwTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';
    this.hwScanState.rows = [];

    if (!items || items.length === 0) {
      this.addHwManualRow();
      return;
    }

    items.forEach(it => this.addHwManualRow(it));
    this.recalcHwTotals();
  },

  addHwManualRow(item = null) {
    const tbody = document.getElementById('hwTableBody');
    if (!tbody) return;

    const idx = tbody.children.length;
    const name = item ? (item.name || item.name_ar || '') : '';
    const qty = item ? (Number(item.qty || item.quantity) || 1) : 1;
    const price = item ? (Number(item.unit_price || item.selling_price || item.purchase_price) || 0) : 0;
    const subtotal = qty * price;

    const tr = document.createElement('tr');
    tr.id = `hwRow_${idx}`;
    tr.innerHTML = `
      <td style="text-align:center;font-weight:700;color:var(--text-muted)">${idx + 1}</td>
      <td>
        <input type="text" class="form-control form-control-sm hw-row-name" value="${Utils.escapeHtml(name)}" placeholder="${ta('pos_product_or_service_name')}" oninput="POSModule.onHwRowChange(${idx})">
      </td>
      <td>
        <input type="number" min="1" step="1" class="form-control form-control-sm hw-row-qty" value="${qty}" style="text-align:center;font-weight:700" oninput="POSModule.onHwRowChange(${idx})">
      </td>
      <td>
        <input type="number" min="0" step="any" class="form-control form-control-sm hw-row-price" value="${price > 0 ? price : ''}" placeholder="0.00" style="text-align:center;font-weight:700" oninput="POSModule.onHwRowChange(${idx})">
      </td>
      <td style="text-align:left;font-weight:800;color:var(--success);font-size:0.92rem" class="hw-row-subtotal">
        ${subtotal.toLocaleString('fr-DZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </td>
      <td style="text-align:center">
        <button type="button" class="btn btn-sm btn-outline danger" onclick="POSModule.removeHwRow(${idx})" style="padding:2px 6px">✕</button>
      </td>
    `;
    tbody.appendChild(tr);
    this.recalcHwTotals();
  },

  removeHwRow(idx) {
    const tr = document.getElementById(`hwRow_${idx}`);
    if (tr) tr.remove();
    // Re-index remaining rows
    const tbody = document.getElementById('hwTableBody');
    if (tbody) {
      Array.from(tbody.children).forEach((row, i) => {
        row.id = `hwRow_${i}`;
        row.children[0].textContent = i + 1;
        row.querySelector('button.danger')?.setAttribute('onclick', `POSModule.removeHwRow(${i})`);
        row.querySelectorAll('input').forEach(inp => {
          inp.setAttribute('oninput', `POSModule.onHwRowChange(${i})`);
        });
      });
    }
    this.recalcHwTotals();
  },

  clearHwRows() {
    const tbody = document.getElementById('hwTableBody');
    if (tbody) tbody.innerHTML = '';
    this.addHwManualRow();
    this.recalcHwTotals();
  },

  onHwRowChange(idx) {
    const tr = document.getElementById(`hwRow_${idx}`);
    if (!tr) return;
    const qty = Math.max(1, parseFloat(tr.querySelector('.hw-row-qty')?.value) || 1);
    const price = Math.max(0, parseFloat(tr.querySelector('.hw-row-price')?.value) || 0);
    const subtotal = qty * price;
    const subEl = tr.querySelector('.hw-row-subtotal');
    if (subEl) {
      subEl.textContent = subtotal.toLocaleString('fr-DZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    this.recalcHwTotals();
  },

  recalcHwTotals() {
    const cur = Utils.curSymbol();
    const tbody = document.getElementById('hwTableBody');
    if (!tbody) return;

    let total = 0;
    let itemsCount = 0;

    Array.from(tbody.children).forEach(row => {
      const name = row.querySelector('.hw-row-name')?.value?.trim();
      const qty = parseFloat(row.querySelector('.hw-row-qty')?.value) || 0;
      const price = parseFloat(row.querySelector('.hw-row-price')?.value) || 0;
      if (name || price > 0) {
        total += (qty * price);
        itemsCount += (qty || 1);
      }
    });

    const countBadge = document.getElementById('hwRowsCountBadge');
    if (countBadge) countBadge.textContent = tbody.children.length;

    const totalItemsEl = document.getElementById('hwTotalItems');
    if (totalItemsEl) totalItemsEl.textContent = itemsCount;

    const totalAmtEl = document.getElementById('hwTotalAmount');
    if (totalAmtEl) totalAmtEl.textContent = `${total.toLocaleString('fr-DZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;

    // Adjust paid input default if paid status is selected
    const status = document.getElementById('hwStatusSelect')?.value || 'paid';
    const paidInput = document.getElementById('hwPaidAmountInput');
    if (status === 'paid' && paidInput) {
      paidInput.value = total > 0 ? total : 0;
    }

    const paidVal = parseFloat(paidInput?.value) || 0;
    const remaining = Math.max(0, total - paidVal);

    const debtWrap = document.getElementById('hwDebtRowWrap');
    const remEl = document.getElementById('hwRemainingAmount');
    const debtLabel = document.getElementById('hwDebtLabel');

    if (debtWrap && remEl) {
      if (status === 'pending' || status === 'credit' || remaining > 0) {
        debtWrap.style.display = 'block';
        if (debtLabel) debtLabel.textContent = status === 'pending' ? t('pos_remaining_pending_sale') : t('pos_remaining_as_debt');
        remEl.textContent = `${remaining.toLocaleString('fr-DZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;
      } else {
        debtWrap.style.display = 'none';
      }
    }
  },

  onHwStatusChange(status) {
    const paidInput = document.getElementById('hwPaidAmountInput');
    const total = parseFloat(document.getElementById('hwTotalAmount')?.textContent?.replace(/[^\d.]/g, '')) || 0;

    if (status === 'paid') {
      if (paidInput) paidInput.value = total > 0 ? total : 0;
    } else if (status === 'pending') {
      if (paidInput) paidInput.value = 0;
      const noteInput = document.getElementById('hwNotesInput');
      if (noteInput && !noteInput.value) noteInput.value = t('pos_pending_sale_by_agreement_with_the');
    } else if (status === 'credit') {
      if (paidInput) paidInput.value = 0;
    }
    this.recalcHwTotals();
  },

  onHwCustomerSelect(val) {
    if (!val) return;
    const cust = (this.customers || []).find(c => String(c.id) === String(val));
    if (cust) {
      const nameInput = document.getElementById('hwCustomerNameInput');
      const phoneInput = document.getElementById('hwCustomerPhoneInput');
      if (nameInput) nameInput.value = cust.full_name || cust.name || '';
      if (phoneInput) phoneInput.value = cust.phone || '';
    }
  },

  getHwRowsFromDOM() {
    const tbody = document.getElementById('hwTableBody');
    if (!tbody) return [];

    const rows = [];
    Array.from(tbody.children).forEach(tr => {
      const name = tr.querySelector('.hw-row-name')?.value?.trim();
      const qty = parseFloat(tr.querySelector('.hw-row-qty')?.value) || 1;
      const unit_price = parseFloat(tr.querySelector('.hw-row-price')?.value) || 0;
      if (name && unit_price >= 0) {
        // Try to match with existing product if available
        const matched = (this.products || []).find(p => p.name_ar === name || p.barcode === name);
        rows.push({
          product_id: matched ? matched.id : null,
          name,
          qty,
          unit_price,
          subtotal: Math.round(qty * unit_price * 100) / 100
        });
      }
    });
    return rows;
  },

  async convertHandwrittenToFormalInvoice() {
    const rows = this.getHwRowsFromDOM();
    if (!rows || rows.length === 0) {
      return Toast.warning(t('pos_enter_or_extract_at_least_one'));
    }

    for (const r of rows) {
      if (!r.name) return Toast.warning(t('pos_enter_the_item_name'));
      if (r.qty <= 0) return Toast.warning(`${t('pos_the_item_quantity')} "${r.name}" ${t('pos_must_be_at_least_1')}`);
    }

    let customerId = document.getElementById('hwCustomerSelect')?.value || null;
    const newCustName = document.getElementById('hwCustomerNameInput')?.value?.trim();
    const custPhone = document.getElementById('hwCustomerPhoneInput')?.value?.trim();

    // If new customer name is entered and not in DB, create it
    if (newCustName) {
      try {
        const added = await window.api.pos.addCustomer({ full_name: newCustName, phone: custPhone });
        if (added && added.id) customerId = added.id;
      } catch (_) {}
    }

    const statusType = document.getElementById('hwStatusSelect')?.value || 'paid'; // paid | pending | credit
    const totalAmount = rows.reduce((sum, r) => sum + r.subtotal, 0);
    const paidInput = parseFloat(document.getElementById('hwPaidAmountInput')?.value);
    const note = document.getElementById('hwNotesInput')?.value?.trim() || '';

    let paidAmount = totalAmount;
    let paymentMethod = 'cash';
    let paymentStatus = 'paid';
    let isPendingSale = 0;

    if (statusType === 'pending') {
      paymentMethod = 'credit';
      paymentStatus = 'pending';
      isPendingSale = 1;
      paidAmount = !isNaN(paidInput) && paidInput >= 0 ? Math.min(paidInput, totalAmount) : 0;
    } else if (statusType === 'credit') {
      paymentMethod = 'credit';
      paidAmount = !isNaN(paidInput) && paidInput >= 0 ? Math.min(paidInput, totalAmount) : 0;
      paymentStatus = paidAmount >= totalAmount ? 'paid' : (paidAmount > 0 ? 'partial' : 'pending');
    } else {
      paymentMethod = 'cash';
      paymentStatus = 'paid';
      paidAmount = totalAmount;
    }

    const saleData = {
      customer_id: customerId ? parseInt(customerId) : null,
      items: rows.map(r => ({
        product_id: r.product_id || null,
        product_name: r.name,
        name_ar: r.name,
        quantity: r.qty,
        unit_price: r.unit_price,
        discount_percent: 0,
        subtotal: r.subtotal
      })),
      total_amount: totalAmount,
      discount_amount: 0,
      tax_amount: 0,
      final_amount: totalAmount,
      paid_amount: paidAmount,
      payment_method: (paymentMethod === 'pending' || isPendingSale) ? 'credit' : (['cash', 'card', 'credit'].includes(paymentMethod) ? paymentMethod : 'cash'),
      payment_status: paymentStatus,
      is_pending_sale: isPendingSale,
      notes: `فاتورة يدوية محولة رسمياً${note ? ' - ' + note : ''}${statusType === 'pending' ? ' [بيع معلق]' : ''}`,
      user_id: App?.currentUser?.id || null,
    };

    try {
      Loading.show();
      const res = await window.api.pos.createSale(saleData);
      Loading.hide();

      this.closeHandwrittenScannerModal();
      Toast.success(t('pos_handwritten_invoice_converted_to_an_official'));

      const fullSale = (res && res.items) ? res : await window.api.pos.getSale({ id: res.id });
      if (isPendingSale && fullSale) {
        fullSale.is_pending_sale = 1;
      }
      if (newCustName && fullSale) {
        fullSale.customer_name = fullSale.customer_name || newCustName;
        fullSale.customer_phone = fullSale.customer_phone || custPhone;
      }
      await this._generateFormalInvoice(fullSale || res);
      // Refresh inventory and movements so newly saved products appear immediately
      if (typeof this.loadProducts === 'function') this.loadProducts().catch(() => {});
      if (window.InventoryModule?.load) window.InventoryModule.load().catch(() => {});
      if (window.InventoryMovementsModule?.load) window.InventoryMovementsModule.load().catch(() => {});
    } catch (err) {
      Loading.hide();
      console.error(err);
      Toast.error(tf('pos_could_not_convert_the_invoice', (err.message || '')));
    }
  },

  loadHandwrittenToCart() {
    const rows = this.getHwRowsFromDOM();
    if (!rows || rows.length === 0) {
      return Toast.warning(t('pos_no_items_to_move_to_the'));
    }

    this.closeHandwrittenScannerModal();

    for (const r of rows) {
      const manualId = 'hw_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
      this.cart.push({
        id: r.product_id || manualId,
        product_id: r.product_id || null,
        name_ar: r.name,
        selling_price: r.unit_price,
        cost_price: 0,
        quantity: 999999,
        qty: r.qty,
        is_manual: !r.product_id
      });
    }

    const customerId = document.getElementById('hwCustomerSelect')?.value;
    if (customerId) this.selectCustomer(customerId);

    this.renderCart();
    this.updateTotals();
    Toast.success(`${tf('pos_moved_item_s_to_the_cart', rows.length)}`);
  },

  openGeminiKeyModal() {
    const current = localStorage.getItem('gemini_api_key') || '';
    const old = document.getElementById('posGeminiKeyOverlay');
    if (old) old.remove();

    const overlay = document.createElement('div');
    overlay.id = 'posGeminiKeyOverlay';
    overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.65);z-index:999999;display:flex;align-items:center;justify-content:center;direction:rtl;backdrop-filter:blur(2px)';
    overlay.innerHTML = `
      <div style="background:var(--bg-surface,#1e293b);border:1px solid var(--border,#334155);border-radius:12px;padding:22px;width:90%;max-width:480px;box-shadow:0 25px 50px -12px rgba(0,0,0,0.7);color:var(--text-primary,#f8fafc)">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;border-bottom:1px solid var(--border,#334155);padding-bottom:10px">
          <div style="display:flex;align-items:center;gap:8px;font-weight:800;font-size:1.05rem">
            <span style="font-size:1.3rem">✨</span>
            <span>${t('inv_ai_key_google_gemini_ai')}</span>
          </div>
          <button type="button" onclick="document.getElementById('posGeminiKeyOverlay')?.remove()" style="background:transparent;border:none;color:var(--text-muted);font-size:1.3rem;cursor:pointer;line-height:1">&times;</button>
        </div>
        <p style="font-size:0.82rem;color:var(--text-secondary,#94a3b8);line-height:1.5;margin:0 0 14px">
          ${t('pos_a_google_gemini_key_lets_the')}
        </p>
        <div class="form-group" style="margin-bottom:14px">
          <label style="font-size:0.8rem;font-weight:700;display:block;margin-bottom:6px">${t('inv_api_key')}:</label>
          <input type="text" id="posGeminiKeyInput" class="form-control" value="${current}" placeholder="AQ... ${ta('pos_or_aizasy')}" style="width:100%;font-family:monospace;direction:ltr;font-size:0.85rem;padding:8px 10px;box-sizing:border-box">
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:16px">
          <button type="button" class="btn btn-outline btn-sm" onclick="POSModule.useDefaultGeminiKey()" style="font-size:0.75rem">${t('inv_api_key')} ?</button>
          <div style="display:flex;gap:8px">
            <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('posGeminiKeyOverlay')?.remove()">${t('cancel')}</button>
            <button type="button" class="btn btn-primary btn-sm" onclick="POSModule.saveGeminiApiKeyFromModal()" style="font-weight:700">${t('inv_save_and_enable')}</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    setTimeout(() => {
      const inp = document.getElementById('posGeminiKeyInput');
      if (inp) { inp.focus(); inp.select(); }
    }, 100);
  },

  useDefaultGeminiKey() {
    // No default key — user must provide their own
    Toast.info(t('inv_get_a_free_gemini_api_key'));
  },

  async saveGeminiApiKeyFromModal() {
    const inp = document.getElementById('posGeminiKeyInput');
    const trimmed = inp ? inp.value.trim() : '';
    document.getElementById('posGeminiKeyOverlay')?.remove();

    if (trimmed) {
      localStorage.setItem('gemini_api_key', trimmed);
      try { await window.api?.settings?.set?.({ key: 'gemini_api_key', value: trimmed }); } catch (_) {}
      Toast.success(t('pos_ai_key_saved_and_enabled'));
    } else {
      localStorage.removeItem('gemini_api_key');
      try { await window.api?.settings?.set?.({ key: 'gemini_api_key', value: '' }); } catch (_) {}
      Toast.info(t('pos_ai_key_disabled'));
    }

    const st = document.getElementById('posGeminiKeyStatus');
    const btn = document.getElementById('posGeminiKeyBtn');
    if (st) {
      st.innerHTML = trimmed ? t('pos_enabled_100_accuracy_for_handwriting_and_2') : t('pos_free_for_handwriting');
      st.style.color = trimmed ? 'var(--success)' : 'var(--text-muted)';
    }
    if (btn) {
      btn.textContent = trimmed ? t('inv_edit_key') : t('pos_enter_a_key');
    }
  },

  promptGeminiApiKey() {
    this.openGeminiKeyModal();
  }

};
