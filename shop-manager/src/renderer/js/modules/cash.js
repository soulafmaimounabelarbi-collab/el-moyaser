// Cash Register Module
const caEsc = (s) => Utils.escapeHtml(String(s ?? ''));
const caRound2 = (n) => Math.round(Number(n) * 100) / 100;

const CashModule = {
  balance: null,

  async render() {
    document.getElementById('pageContainer').innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-title"><div class="page-title-icon">${Utils.icon('cash', 22)}</div><span>${t('cash_title', 'الصندوق')}</span></div>
        </div>
        <div id="cashContent"><div class="empty-state"><div class="loading-spinner"></div></div></div>
      </div>`;
    await this.load();
  },

  async refreshBalance() {
    this.balance = (await window.api.cash.getBalance()) || { current: 0, activeShiftId: null };
    return this.balance;
  },

  shiftIsOpen(bal = this.balance) {
    return bal?.activeShiftId != null;
  },

  async load() {
    const el = document.getElementById('cashContent');
    if (!el) return;
    try {
      const [balance, transactions] = await Promise.all([
        window.api.cash.getBalance(),
        window.api.cash.getTransactions({ limit: 50 })
      ]);
      this.balance = balance || { current: 0, activeShiftId: null };
      el.innerHTML = this.html(this.balance, transactions || []);
    } catch (e) {
      el.innerHTML = `<div class="alert alert-danger">${tf('cash_could_not_load_the_cash_register', caEsc(I18n.translateMessage(e.message)))}</div>`;
    }
  },

  html(bal, transactions) {
    const cur = Utils.curSymbol();
    const open = this.shiftIsOpen(bal);
    const isAdmin = App.currentUser?.role === 'admin';

    return `
      <div class="stats-grid" style="margin-bottom:20px">
        <div class="stat-card primary">
          <div class="stat-icon">${Utils.icon('cash', 24)}</div>
          <div class="stat-info"><div class="stat-value">${Utils.currency(Number(bal.current) || 0)}</div><div class="stat-label">${t('current_balance', 'الرصيد الحالي')}</div></div>
        </div>
        <div class="stat-card success">
          <div class="stat-icon">${Utils.icon('cart', 24)}</div>
          <div class="stat-info"><div class="stat-value">${Utils.currency(Number(bal.todaySales) || 0)}</div><div class="stat-label">${t('today_sales', 'مبيعات اليوم')}</div></div>
        </div>
        <div class="stat-card warning">
          <div class="stat-icon">${Utils.icon('clipboard', 24)}</div>
          <div class="stat-info"><div class="stat-value">${open ? t('status_open') : t('status_closed')}</div><div class="stat-label">${t('shift_status', 'حالة الوردية')}</div></div>
        </div>
      </div>

      <div class="page-actions" style="margin-bottom:16px;gap:10px;display:flex;flex-wrap:wrap">
        <button class="btn btn-success" onclick="CashModule.openShift()" ${open ? 'disabled' : ''}>${t('open_shift', 'فتح وردية')}</button>
        <button class="btn btn-danger" onclick="CashModule.closeShift()" ${open ? '' : 'disabled'}>${t('close_shift', 'إغلاق وردية')}</button>
        <button class="btn btn-primary" onclick="CashModule.deposit()">+ ${t('deposit', 'إيداع')}</button>
        <button class="btn btn-warning" onclick="CashModule.withdraw()">- ${t('withdrawal', 'سحب')}</button>
        ${isAdmin ? `<button class="btn btn-secondary" onclick="CashModule.adjust()">${Utils.icon('settings', 14)} ${t('adjust_balance', 'تسوية الرصيد')}</button>` : ''}
      </div>

      <div class="card">
        <div class="card-header"><span class="card-title">${t('cash_statement', 'سجل حركة الصندوق')}</span></div>
        <div class="table-wrapper" style="border:none">
          <table class="data-table">
            <thead><tr>
              <th>${t('type', 'النوع')}</th>
              <th>${t('amount', 'المبلغ')}</th>
              <th>${t('balance_after', 'الرصيد بعد')}</th>
              <th>${t('reason', 'السبب')}</th>
              <th>${t('user', 'المستخدم')}</th>
              <th>${t('date', 'التاريخ')}</th>
            </tr></thead>
            <tbody>${transactions.length ? transactions.map(tx => {
      const amt = Number(tx.amount) || 0;
      const sign = amt > 0 ? '+' : amt < 0 ? '-' : '';
      const color = amt < 0 ? 'var(--danger)' : 'var(--success)';
      return `
              <tr>
                <td>${this.txBadge(tx.transaction_type)}</td>
                <td style="font-weight:700;color:${color}">${sign}${Utils.currency(Math.abs(amt))}</td>
                <td>${Utils.currency(Number(tx.balance_after) || 0)}</td>
                <td style="color:var(--text-muted);font-size:0.82rem">${caEsc(I18n.trData(tx.reason) || '—')}</td>
                <td style="font-size:0.82rem">${caEsc(tx.user_name || '—')}</td>
                <td style="font-size:0.8rem;color:var(--text-muted)">${Utils.datetime(tx.created_at)}</td>
              </tr>`;
    }).join('') : `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:20px">${t('cash_no_transactions')}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>`;
  },

  txBadge(type) {
    const map = {
      open_shift: `<span class="badge badge-success">${t('open_shift')}</span>`,
      close_shift: `<span class="badge badge-secondary">${t('close_shift')}</span>`,
      sale: `<span class="badge badge-primary">${t('tx_sale')}</span>`,
      deposit: `<span class="badge badge-success">${t('deposit')}</span>`,
      withdrawal: `<span class="badge badge-warning">${t('withdrawal')}</span>`,
      adjustment: `<span class="badge badge-info">${t('cash_adjustment')}</span>`,
      expired_loss: `<span class="badge badge-danger">${t('cash_write_off_loss')}</span>`
    };
    return map[type] || `<span class="badge badge-secondary">${caEsc(type)}</span>`;
  },

  readAmount(id) {
    const v = parseFloat(document.getElementById(id)?.value);
    return Number.isFinite(v) ? caRound2(v) : null;
  },

  userId() {
    return App.currentUser?.id ?? null;
  },

  // ---------- Shift ----------

  async openShift() {
    try {
      const bal = await this.refreshBalance();
      if (this.shiftIsOpen(bal)) return Toast.warning(t('shift_already_open'));
      const cur = Number(bal.current) || 0;

      Modal.open(t('open_shift', 'فتح وردية'), `
        <div class="form-group">
          <label>${t('cash_actual_amount_in_the_register')} *</label>
          <input type="number" class="form-control" id="shiftCount" min="0" step="0.01" value="${cur.toFixed(2)}">
          <small style="color:var(--text-muted)">${tf('cash_recorded_balance_any_difference_is_recorded', Utils.currency(cur))}</small>
        </div>`,
        `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
         <button class="btn btn-success" onclick="CashModule.doOpenShift()">${t('open_shift', 'فتح وردية')}</button>`
      );
    } catch (e) {
      Toast.error(e.message || t('error'));
    }
  },

  async doOpenShift() {
    const counted = this.readAmount('shiftCount');
    if (counted === null || counted < 0) return Toast.error(t('cash_enter_a_valid_amount'));

    try {
      Loading.show();
      const bal = await this.refreshBalance();
      if (this.shiftIsOpen(bal)) throw new Error(t('shift_already_open'));

      const diff = caRound2(counted - (Number(bal.current) || 0));
      if (diff !== 0) {
        await window.api.cash.adjust({ amount: diff, reason: 'فرق الجرد عند فتح الوردية', user_id: this.userId() });
      }
      await window.api.cash.openShift({ opening_balance: counted, user_id: this.userId() });

      Loading.hide();
      Modal.close();
      Toast.success(t('cash_shift_opened'));
      await this.load();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('error'));
    }
  },

  async closeShift() {
    try {
      const bal = await this.refreshBalance();
      if (!this.shiftIsOpen(bal)) return Toast.warning(t('no_open_shift'));
      const cur = Number(bal.current) || 0;

      Modal.open(t('close_shift', 'إغلاق وردية'), `
        <div class="form-group">
          <label>${t('cash_actual_amount_in_the_register_at')} *</label>
          <input type="number" class="form-control" id="shiftCount" min="0" step="0.01" value="${cur.toFixed(2)}">
          <small style="color:var(--text-muted)">${tf('cash_recorded_balance_any_difference_is_recorded_2', Utils.currency(cur))}</small>
        </div>
        <div class="form-group">
          <label>${t('notes')}</label>
          <input class="form-control" id="shiftNotes" placeholder="${ta('cash_close_shift')}">
        </div>`,
        `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
         <button class="btn btn-danger" onclick="CashModule.doCloseShift()">${t('close_shift', 'إغلاق وردية')}</button>`
      );
    } catch (e) {
      Toast.error(e.message || t('error'));
    }
  },

  async doCloseShift() {
    const counted = this.readAmount('shiftCount');
    if (counted === null || counted < 0) return Toast.error(t('cash_enter_a_valid_amount'));
    const notes = document.getElementById('shiftNotes')?.value.trim() || 'إغلاق الوردية';

    try {
      Loading.show();
      const bal = await this.refreshBalance();
      if (!this.shiftIsOpen(bal)) throw new Error(t('no_open_shift'));

      const diff = caRound2(counted - (Number(bal.current) || 0));
      if (diff !== 0) {
        await window.api.cash.adjust({ amount: diff, reason: 'فرق الجرد عند إغلاق الوردية', user_id: this.userId() });
      }
      await window.api.cash.closeShift({ closing_balance: counted, notes, user_id: this.userId() });

      Loading.hide();
      Modal.close();
      Toast.success(t('cash_shift_closed'));
      await this.load();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('error'));
    }
  },

  // ---------- Transactions ----------

  deposit() {
    Modal.open(`+ ${t('deposit', 'إيداع')}`, `
      <div class="form-group"><label>${t('th_amount')} *</label><input type="number" class="form-control" id="txAmount" min="0.01" step="0.01"></div>
      <div class="form-group"><label>${t('th_reason')}</label><input class="form-control" id="txReason" placeholder="${ta('cash_cash_deposit')}"></div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
       <button class="btn btn-success" onclick="CashModule.doTx('deposit')">${t('save')}</button>`
    );
  },

  withdraw() {
    Modal.open(`- ${t('withdrawal', 'سحب')}`, `
      <div class="form-group"><label>${t('th_amount')} *</label><input type="number" class="form-control" id="txAmount" min="0.01" step="0.01"></div>
      <div class="form-group"><label>${t('th_reason')} *</label><input class="form-control" id="txReason" placeholder="${ta('cash_expenses_or_other')}"></div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
       <button class="btn btn-warning" onclick="CashModule.doTx('withdrawal')">${t('save')}</button>`
    );
  },

  async adjust() {
    try {
      const bal = await this.refreshBalance();
      const cur = Number(bal.current) || 0;
      Modal.open(t('adjust_balance', 'تسوية الرصيد'), `
        <div class="form-group">
          <label>${t('cash_actual_counted_balance')} *</label>
          <input type="number" class="form-control" id="txAmount" min="0" step="0.01" value="${cur.toFixed(2)}">
          <small style="color:var(--text-muted)">${tf('cash_recorded_balance_only_the_difference_will', Utils.currency(cur))}</small>
        </div>
        <div class="form-group"><label>${t('adjust_reason', 'سبب التسوية')} *</label><input class="form-control" id="txReason" placeholder="${ta('cash_give_the_reason_for_the_adjustment')}"></div>`,
        `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
         <button class="btn btn-primary" onclick="CashModule.doTx('adjustment')">${t('save')}</button>`
      );
    } catch (e) {
      Toast.error(e.message || t('error'));
    }
  },

  async doTx(type) {
    const reason = document.getElementById('txReason')?.value.trim() || '';
    const uid = this.userId();

    try {
      if (type === 'adjustment') {
        const target = this.readAmount('txAmount');
        if (target === null || target < 0) return Toast.error(t('cash_enter_the_actual_balance'));
        if (!reason) return Toast.error(t('cash_a_reason_for_the_adjustment_is'));

        const bal = await this.refreshBalance();
        const delta = caRound2(target - (Number(bal.current) || 0));
        if (delta === 0) return Toast.info(t('cash_balance_matches_no_difference'));

        Loading.show();
        await window.api.cash.adjust({ amount: delta, reason, user_id: uid });
      } else {
        const amount = this.readAmount('txAmount');
        if (!amount || amount <= 0) return Toast.error(t('cash_enter_an_amount_greater_than_zero'));

        if (type === 'withdrawal') {
          if (!reason) return Toast.error(t('cash_a_reason_is_required'));
          const bal = await this.refreshBalance();
          if (amount > (Number(bal.current) || 0)) return Toast.error(t('cash_insufficient_balance_for_this_withdrawal'));
          Loading.show();
          await window.api.cash.withdraw({ amount, reason, user_id: uid });
        } else {
          Loading.show();
          await window.api.cash.deposit({ amount, reason: reason || 'إيداع نقدي', user_id: uid });
        }
      }

      Loading.hide();
      Modal.close();
      Toast.success(t('success'));
      await this.load();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('error'));
    }
  }
};