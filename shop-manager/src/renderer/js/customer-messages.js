// =============================================
// Customer messages (window side)
// One place for every message sent to a customer — repairs, POS invoices, debt reminders.
// Texts come from backend/i18n/customerMessages.js (loaded before this file as window.CustomerMessages).
// Language: the one chosen for the message, else the customer's, else the default from Settings.
// The app's interface language is never changed here.
// =============================================
const CustomerMsg = {
  LANGS: [
    { code: 'ar', label: 'العربية' },
    { code: 'fr', label: 'Français' },
    { code: 'en', label: 'English' }
  ],
  _customers: null,
  _loadedAt: 0,

  lib() { return window.CustomerMessages; },
  norm(v) { return this.lib().normalizeLanguage(v); },
  defaultLang() { return this.norm(App?.settings?.default_message_language) || 'ar'; },
  label(code) { return (this.LANGS.find(l => l.code === code) || {}).label || '—'; },
  dir(lang) { return lang === 'ar' ? 'rtl' : 'ltr'; },
  settings() {
    return { shop_name: App?.settings?.shop_name || '', currency_symbol: App?.settings?.currency_symbol || '' };
  },

  // Customer's preferred language (null when none). Customers are cached for 30 s.
  async customerLang(customerId) {
    if (!customerId) return null;
    if (!this._customers || Date.now() - this._loadedAt > 30000) {
      try {
        const list = await window.api.pos.getCustomers({});
        this._customers = Array.isArray(list) ? list : [];
        this._loadedAt = Date.now();
      } catch (_) {
        this._customers = [];
      }
    }
    const c = this._customers.find(x => String(x.id) === String(customerId));
    return this.norm(c?.message_language);
  },

  // Call after a customer's language may have changed
  invalidate() { this._customers = null; },

  // ---- texts ----
  repairText(event, lang, repair) {
    return this.lib().renderRepairMessage({ event, lang, repair, settings: this.settings() });
  },

  debtText(lang, { name, remaining }) {
    const L = this.lib();
    const s = this.settings();
    return L.render('debt_reminder', lang, {
      name: name || L.text('word_dear_customer', lang),
      shop: s.shop_name || L.text('word_shop', lang),
      remaining: L.formatMoney(remaining, lang, s.currency_symbol)
    });
  },

  receiptText(lang, sale) {
    return this.lib().renderSaleReceipt({
      lang,
      sale,
      items: (sale.items || []).map(i => ({ name: i.product_name, quantity: i.quantity, unit_price: i.unit_price })),
      settings: this.settings()
    });
  },

  // ---- UI ----
  hint(customerLang) {
    const v = this.label(customerLang || this.defaultLang());
    return String(t(customerLang ? 'rpx_lang_hint_customer' : 'rpx_lang_hint_default')).replace('{v}', v);
  },

  // Segmented language picker. `onchange` is an inline handler, e.g. "POSModule.refreshReceiptText()".
  pickerHtml(name, selected, customerLang, onchange) {
    return `
      <div class="form-group">
        <label>${Utils.icon('globe', 13)} ${t('rpx_msg_language')}</label>
        <div class="rp-seg rp-seg--sm" role="radiogroup" aria-label="${Utils.escapeHtml(t('rpx_msg_language'))}">
          ${this.LANGS.map(l => `
            <label><input type="radio" name="${name}" value="${l.code}" ${l.code === selected ? 'checked' : ''} onchange="${onchange}"><span>${l.label}</span></label>`).join('')}
        </div>
        <small class="rp-hint">${Utils.escapeHtml(this.hint(customerLang))}</small>
      </div>`;
  },

  picked(name) {
    return document.querySelector(`input[name="${name}"]:checked`)?.value || this.defaultLang();
  },

  // Puts text into a textarea with the right direction for the language
  fill(textareaId, text, lang) {
    const ta = document.getElementById(textareaId);
    if (!ta) return;
    ta.value = text;
    ta.dir = this.dir(lang);
  }
};
