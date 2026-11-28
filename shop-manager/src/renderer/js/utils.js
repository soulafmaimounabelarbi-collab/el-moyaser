// =============================================
// Utils - Shared utility functions
// =============================================
const Utils = {
  // Format currency
  currency(amount, symbol) {
    const lang = (typeof I18n !== 'undefined' && I18n.getLang) ? I18n.getLang() : 'ar';
    const defaultSymbol = lang === 'fr' ? 'DA' : (lang === 'en' ? 'DZD' : t('cash_dzd'));
    const configuredSymbol = (typeof App !== 'undefined' && App?.settings?.currency_symbol) || (window.App?.settings?.currency_symbol);
    let sym = symbol || configuredSymbol;
    if (!sym || sym === 'د.ج' || sym === 'DA' || sym === 'DZD') {
      sym = defaultSymbol;
    }
    const n = parseFloat(amount) || 0;
    const locale = lang === 'ar' ? 'ar-DZ' : (lang === 'fr' ? 'fr-FR' : 'en-US');
    return `${n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${sym}`;
  },

  // Currency symbol for display: the default DZD symbols follow the UI language
  curSymbol() {
    const lang = (typeof I18n !== 'undefined' && I18n.getLang) ? I18n.getLang() : 'ar';
    const def = lang === 'fr' ? 'DA' : (lang === 'en' ? 'DZD' : 'د.ج');
    const sym = (typeof App !== 'undefined' && App?.settings?.currency_symbol) || '';
    return (!sym || sym === 'د.ج' || sym === 'DA' || sym === 'DZD') ? def : sym;
  },

  // Format date
  date(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    if (isNaN(d)) return dateStr;
    const lang = (typeof I18n !== 'undefined' && I18n.getLang) ? I18n.getLang() : 'ar';
    const locale = lang === 'ar' ? 'ar-DZ' : (lang === 'fr' ? 'fr-FR' : 'en-US');
    return d.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
  },

  // Format datetime
  datetime(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    if (isNaN(d)) return dateStr;
    const lang = (typeof I18n !== 'undefined' && I18n.getLang) ? I18n.getLang() : 'ar';
    const locale = lang === 'ar' ? 'ar-DZ' : (lang === 'fr' ? 'fr-FR' : 'en-US');
    return d.toLocaleString(locale, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  },

  // Today's date string YYYY-MM-DD
  today() {
    return new Date().toISOString().split('T')[0];
  },

  // Get localized category name based on current or specified language
  getCategoryName(cat, targetLang) {
    if (!cat) return '—';
    const lang = targetLang || ((typeof I18n !== 'undefined' && I18n.getLang) ? I18n.getLang() : 'ar');

    let nameAr = '';
    let nameFr = '';
    let nameEn = '';

    if (typeof cat === 'object') {
      nameAr = cat.name_ar || cat.category_name_ar || cat.category_name || '';
      nameFr = cat.name_fr || cat.category_name_fr || '';
      nameEn = cat.name_en || cat.category_name_en || '';
    } else if (typeof cat === 'string') {
      nameAr = cat;
    }

    const dict = {
      'هواتف ذكية': { fr: 'Smartphones', en: 'Smartphones' },
      'أجهزة لوحية': { fr: 'Tablettes', en: 'Tablets' },
      'لابتوب وكمبيوتر': { fr: 'Laptops & Ordinateurs', en: 'Laptops & Computers' },
      'كمبيوتر ولابتوب': { fr: 'Laptops & Ordinateurs', en: 'Laptops & Computers' },
      'لابتوب': { fr: 'Laptops', en: 'Laptops' },
      'كمبيوتر': { fr: 'Ordinateurs', en: 'Computers' },
      'إكسسوارات': { fr: 'Accessoires', en: 'Accessories' },
      'اكسسوارات': { fr: 'Accessoires', en: 'Accessories' },
      'قطع غيار': { fr: 'Pièces détachées', en: 'Spare Parts' },
      'بطاريات': { fr: 'Batteries', en: 'Batteries' },
      'شاشات': { fr: 'Écrans', en: 'Screens' },
      'شواحن': { fr: 'Chargeurs', en: 'Chargers' },
      'كابلات': { fr: 'Câbles', en: 'Cables' },
      'سماعات': { fr: 'Écouteurs', en: 'Headphones / Earphones' },
      'صيانة': { fr: 'Maintenance / Réparations', en: 'Maintenance & Repairs' },
      'أخرى': { fr: 'Autres', en: 'Others' },
      'اخرى': { fr: 'Autres', en: 'Others' }
    };

    const norm = (nameAr || '').trim();
    const fallbackFr = dict[norm]?.fr;
    const fallbackEn = dict[norm]?.en;

    if (lang === 'fr') {
      return nameFr || fallbackFr || nameEn || nameAr || '—';
    } else if (lang === 'en') {
      return nameEn || fallbackEn || nameFr || nameAr || '—';
    } else {
      return nameAr || nameFr || nameEn || '—';
    }
  },

  // Generate unique ID prefix
  generateId(prefix) {
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${prefix}${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  },

  // Debounce
  debounce(fn, delay) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  },

  // Format file size
  fileSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  },

  // Escape HTML
  escapeHtml(str) {
    const div = document.createElement('div');
    div.appendChild(document.createTextNode(str || ''));
    return div.innerHTML;
  },

  // Generate Barcode Data URL (PNG image)
  generateBarcodeDataUrl(text, options = {}) {
    if (!text) return '';
    try {
      if (typeof JsBarcode === 'function') {
        const canvas = document.createElement('canvas');
        JsBarcode(canvas, String(text), {
          format: options.format || 'CODE128',
          width: options.width || 2,
          height: options.height || 42,
          displayValue: options.displayValue !== undefined ? options.displayValue : true,
          font: 'monospace',
          fontSize: options.fontSize || 12,
          textMargin: 3,
          margin: options.margin || 4,
          background: options.background || '#ffffff',
          lineColor: options.lineColor || '#000000',
          ...options
        });
        return canvas.toDataURL('image/png');
      }
    } catch (e) {
      console.warn('JsBarcode render error:', e);
    }
    return '';
  },

  // Generate Barcode SVG HTML string
  generateBarcodeSvg(text, options = {}) {
    if (!text) return '';
    try {
      if (typeof JsBarcode === 'function') {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        JsBarcode(svg, String(text), {
          format: options.format || 'CODE128',
          width: options.width || 2,
          height: options.height || 42,
          displayValue: options.displayValue !== undefined ? options.displayValue : true,
          font: 'monospace',
          fontSize: options.fontSize || 12,
          textMargin: 3,
          margin: options.margin || 4,
          background: options.background || '#ffffff',
          lineColor: options.lineColor || '#000000',
          ...options
        });
        return svg.outerHTML;
      }
    } catch (e) {
      console.warn('JsBarcode SVG render error:', e);
    }
    return '';
  },

  // Normalize status whether written in Arabic, French, or English
  normalizeStatus(str) {
    if (!str) return '';
    const s = String(str).trim().toLowerCase();
    const map = {
      // Received
      'received': 'received', 'تم الاستلام': 'received', 'تم الاستلام في المحل': 'received', 'استلام': 'received', 'مستلم في المحل': 'received',
      'reçu': 'received', 'recu': 'received', 'reception': 'received', 'reçu au magasin': 'received', 'recu au magasin': 'received',
      // Checking
      'checking': 'checking', 'قيد الفحص': 'checking', 'فحص': 'checking', 'تشخيص': 'checking',
      'en vérification': 'checking', 'en verification': 'checking', 'vérification': 'checking', 'verification': 'checking', 'diagnostic': 'checking', 'en diagnostic': 'checking', 'en cours de diagnostic': 'checking',
      // Repairing
      'repairing': 'repairing', 'قيد الإصلاح': 'repairing', 'قيد الاصلاح': 'repairing', 'إصلاح': 'repairing', 'اصلاح': 'repairing', 'صيانة': 'repairing',
      'en réparation': 'repairing', 'en reparation': 'repairing', 'réparation': 'repairing', 'reparation': 'repairing', 'en cours': 'repairing', 'en cours de réparation': 'repairing',
      // Ready
      'ready': 'ready', 'جاهز': 'ready', 'جاهز للتسليم': 'ready', 'جاهزة': 'ready',
      'prêt': 'ready', 'pret': 'ready', 'prête': 'ready', 'prete': 'ready', 'prêt pour retrait': 'ready', 'pret pour retrait': 'ready',
      // Delivered
      'delivered': 'delivered', 'تم التسليم': 'delivered', 'تم التسليم للزبون': 'delivered', 'تم التسليم للزبون (مستلم)': 'delivered', 'مستلم': 'delivered', 'مسلم': 'delivered',
      'livré': 'delivered', 'livre': 'delivered', 'livrée': 'delivered', 'livree': 'delivered', 'livré au client': 'delivered',
      // Cancelled
      'cancelled': 'cancelled', 'canceled': 'cancelled', 'ملغي': 'cancelled', 'ملغى': 'cancelled', 'إلغاء': 'cancelled', 'الغاء': 'cancelled',
      'annulé': 'cancelled', 'annule': 'cancelled', 'annulée': 'cancelled', 'annulee': 'cancelled',
      // Payment statuses
      'paid': 'paid', 'مدفوع': 'paid', 'تم الدفع': 'paid', 'خالص': 'paid',
      'payé': 'paid', 'paye': 'paid', 'payée': 'paid', 'payee': 'paid', 'réglé': 'paid', 'regle': 'paid',
      'partial': 'partial', 'جزئي': 'partial', 'دفع جزئي': 'partial',
      'partiel': 'partial', 'partielle': 'partial', 'partiellement': 'partial',
      'pending': 'pending', 'معلق': 'pending', 'قيد الانتظار': 'pending', 'غير مدفوع': 'pending',
      'en attente': 'pending', 'non payé': 'pending', 'non paye': 'pending', 'impayé': 'pending',
      'overdue': 'overdue', 'متأخر': 'overdue', 'متاخر': 'overdue',
      'en retard': 'overdue', 'retard': 'overdue', 'échue': 'overdue',
      // Stock / Product statuses
      'active': 'active', 'نشط': 'active', 'مفعل': 'active',
      'actif': 'active', 'active': 'active',
      'inactive': 'inactive', 'غير نشط': 'inactive', 'معطل': 'inactive',
      'inactif': 'inactive', 'inactive': 'inactive',
      'out_of_stock': 'out_of_stock', 'out': 'out_of_stock', 'نافد': 'out_of_stock', 'نفد المخزون': 'out_of_stock', 'منتهي المخزون': 'out_of_stock',
      'rupture': 'out_of_stock', 'rupture de stock': 'out_of_stock', 'épuisé': 'out_of_stock', 'epuise': 'out_of_stock',
      'available': 'available', 'متوفر': 'available',
      'disponible': 'available',
      'low': 'low', 'منخفض': 'low',
      'stock bas': 'low', 'stock faible': 'low', 'faible': 'low',
      'expiring_soon': 'expiring_soon', 'قريب من الانتهاء': 'expiring_soon', 'قارب على الانتهاء': 'expiring_soon',
      'expire bientôt': 'expiring_soon', 'expire bientot': 'expiring_soon',
      'expired': 'expired', 'منتهي الصلاحية': 'expired', 'منتهي': 'expired',
      'expiré': 'expired', 'expire': 'expired', 'périmé': 'expired', 'perime': 'expired',
      // Payment methods
      'cash': 'cash', 'نقدي': 'cash', 'كاش': 'cash',
      'espèces': 'cash', 'especes': 'cash',
      'card': 'card', 'بطاقة': 'card', 'بطاقه': 'card',
      'carte': 'card', 'cb': 'card',
      'credit': 'credit', 'آجل': 'credit', 'اجل': 'credit', 'دين': 'credit',
      'crédit': 'credit',
      // Shifts
      'open': 'open', 'مفتوحة': 'open', 'مفتوح': 'open',
      'ouvert': 'open', 'ouverte': 'open',
      'closed': 'closed', 'مغلقة': 'closed', 'مغلق': 'closed',
      'fermé': 'closed', 'ferme': 'closed', 'fermée': 'closed', 'fermee': 'closed',
    };
    return map[s] || s;
  },

  // Status badge HTML with bilingual Arabic/French display
  statusBadge(rawStatus) {
    if (!rawStatus) return '';
    const key = this.normalizeStatus(rawStatus);
    const map = {
      received: { labelKey: 'status_received', fallback: t('ui_received'), cls: 'badge-info' },
      checking: { labelKey: 'status_checking', fallback: t('status_checking'), cls: 'badge-warning' },
      repairing: { labelKey: 'status_repairing', fallback: t('status_repairing'), cls: 'badge-primary' },
      ready: { labelKey: 'status_ready', fallback: t('status_ready'), cls: 'badge-success' },
      delivered: { labelKey: 'status_delivered', fallback: t('ui_delivered'), cls: 'badge-secondary' },
      cancelled: { labelKey: 'status_cancelled', fallback: t('status_cancelled'), cls: 'badge-danger' },
      paid: { labelKey: 'status_paid', fallback: t('ui_paid'), cls: 'badge-success' },
      partial: { labelKey: 'status_partial', fallback: t('sup_partial'), cls: 'badge-warning' },
      pending: { labelKey: 'status_pending', fallback: t('pos_pending'), cls: 'badge-info' },
      overdue: { labelKey: 'status_overdue', fallback: t('status_overdue'), cls: 'badge-danger' },
      active: { labelKey: 'status_active', fallback: t('status_active'), cls: 'badge-success' },
      inactive: { labelKey: 'status_inactive', fallback: t('status_inactive'), cls: 'badge-secondary' },
      out_of_stock: { labelKey: 'status_out_of_stock', fallback: t('filter_out'), cls: 'badge-danger' },
      available: { labelKey: 'status_available', fallback: t('filter_available'), cls: 'badge-success' },
      low: { labelKey: 'status_low', fallback: t('filter_low'), cls: 'badge-warning' },
      expiring_soon: { labelKey: 'status_expiring_soon', fallback: t('status_expiring_soon'), cls: 'badge-warning' },
      expired: { labelKey: 'status_expired', fallback: t('filter_expired'), cls: 'badge-danger' },
      open: { labelKey: 'status_open', fallback: t('status_open'), cls: 'badge-success' },
      closed: { labelKey: 'status_closed', fallback: t('status_closed'), cls: 'badge-secondary' },
      cash: { labelKey: 'cash', fallback: t('pos_cash'), cls: 'badge-success' },
      card: { labelKey: 'card', fallback: t('ui_card'), cls: 'badge-info' },
      credit: { labelKey: 'credit', fallback: t('ui_credit'), cls: 'badge-warning' },
    };
    const s = map[key] || { labelKey: null, fallback: rawStatus, cls: 'badge-secondary' };
    const label = s.labelKey ? t(s.labelKey, s.fallback) : s.fallback;
    return `<span class="badge ${s.cls}" data-status="${key}">${label}</span>`;
  },

  // Priority badge
  priorityBadge(priority) {
    const map = {
      low: { label: t('priority_low'), cls: 'badge-secondary' },
      normal: { label: t('priority_normal'), cls: 'badge-info' },
      high: { label: t('priority_high'), cls: 'badge-warning' },
      urgent: { label: t('priority_urgent'), cls: 'badge-danger' },
    };
    const p = map[priority] || { label: priority, cls: 'badge-secondary' };
    return `<span class="badge ${p.cls}">${p.label}</span>`;
  },

  // SVG Icon helper for crisp, emoji-free UI
  icon(name, size = 16, strokeWidth = 2) {
    const icons = {
      edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
      delete: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>',
      eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
      search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
      plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
      refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
      save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
      print: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
      key: '<circle cx="8" cy="15" r="4"/><path d="M10.85 12.15L19 4"/><path d="M18 5l2 2"/><path d="M15 8l2 2"/>',
      user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
      users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
      box: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
      truck: '<rect x="1" y="3" width="15" height="13" rx="1"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>',
      card: '<rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/>',
      phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
      mail: '<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>',
      check: '<polyline points="20 6 9 17 4 12"/>',
      x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
      wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
      alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
      alertCircle: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
      info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
      settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
      folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
      fileText: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
      clipboard: '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/>',
      cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/><line x1="6" y1="12" x2="6.01" y2="12"/><line x1="18" y1="12" x2="18.01" y2="12"/>',
      chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
      cart: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>',
      camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
      star: '<path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>',
      database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
      moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
      sun: '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>',
      store: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
      palette: '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
      messageCircle: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
      globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
      clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
      upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
      download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
      checkCircle: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>'
    };
    const body = icons[name] || '';
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" style="display:inline-block;vertical-align:middle;">${body}</svg>`;
  },

  // Synchronize a top horizontal scrollbar with a table container
  syncHorizontalScroll(topScrollId, tableContainerId) {
    const topScroll = typeof topScrollId === 'string' ? document.getElementById(topScrollId) : topScrollId;
    const tableWrap = typeof tableContainerId === 'string' ? document.getElementById(tableContainerId) : tableContainerId;
    if (!topScroll || !tableWrap) return;

    const dummy = topScroll.firstElementChild;
    const table = tableWrap.querySelector('table');
    if (!dummy || !table) {
      topScroll.style.display = 'none';
      return;
    }

    const update = () => {
      const scrollW = table.scrollWidth || tableWrap.scrollWidth;
      const clientW = tableWrap.clientWidth;
      if (scrollW > clientW + 2) {
        topScroll.style.display = 'block';
        dummy.style.width = scrollW + 'px';
        topScroll.scrollLeft = tableWrap.scrollLeft;
      } else {
        topScroll.style.display = 'none';
      }
    };

    // Initial update after DOM settling
    setTimeout(update, 20);
    setTimeout(update, 120);

    if (window.ResizeObserver) {
      if (topScroll._resizeObserver) topScroll._resizeObserver.disconnect();
      const ro = new ResizeObserver(() => update());
      ro.observe(table);
      ro.observe(tableWrap);
      topScroll._resizeObserver = ro;
    }

    let isSyncing = false;
    topScroll.onscroll = () => {
      if (isSyncing) return;
      isSyncing = true;
      tableWrap.scrollLeft = topScroll.scrollLeft;
      requestAnimationFrame(() => { isSyncing = false; });
    };

    tableWrap.onscroll = () => {
      if (isSyncing) return;
      isSyncing = true;
      topScroll.scrollLeft = tableWrap.scrollLeft;
      requestAnimationFrame(() => { isSyncing = false; });
    };
  },
};

// =============================================
// Toast Notification System
// =============================================
const Toast = {
  show(msg, type = 'info', duration = 3500) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    // messages coming from the backend are Arabic: show them in the current language
    if (typeof I18n !== 'undefined' && I18n.translateMessage) msg = I18n.translateMessage(msg);

    const icons = {
      success: Utils.icon('check', 18, 2.5),
      error: Utils.icon('x', 18, 2.5),
      warning: Utils.icon('alert', 18, 2.5),
      info: Utils.icon('info', 18, 2.5)
    };
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
      <span class="toast-icon">${icons[type] || icons.info}</span>
      <span class="toast-msg">${Utils.escapeHtml(msg)}</span>
    `;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(30px)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, duration);
  },
  success(msg) { this.show(msg, 'success'); },
  error(msg) { this.show(msg, 'error'); },
  warning(msg) { this.show(msg, 'warning'); },
  info(msg) { this.show(msg, 'info'); },
};

// =============================================
// Modal System
// =============================================
const Modal = {
  open(title, bodyHtml, footerHtml, size = '') {
    const titleEl = document.getElementById('modalTitle');
    if (titleEl) {
      titleEl.innerHTML = title || '';
    }
    document.getElementById('modalBody').innerHTML = bodyHtml;
    document.getElementById('modalFooter').innerHTML = footerHtml || '';
    const box = document.getElementById('modalBox');
    box.className = `modal-box ${size}`;
    if (typeof I18n !== 'undefined' && I18n.applyTranslations) {
      I18n.applyTranslations(box);
    }
    document.getElementById('globalModal').style.display = 'flex';
    // Focus first input
    setTimeout(() => {
      const first = document.querySelector('#modalBody input, #modalBody select, #modalBody textarea');
      if (first) first.focus();
    }, 100);
  },
  close() {
    document.getElementById('globalModal').style.display = 'none';
    const titleEl = document.getElementById('modalTitle');
    if (titleEl) titleEl.innerHTML = '';
    document.getElementById('modalBody').innerHTML = '';
    document.getElementById('modalFooter').innerHTML = '';
  },
  confirm(msg, onConfirm) {
    this.open(
      t('confirm'),
      `<div class="alert alert-warning"><span style="display:inline-flex;margin-inline-end:8px">${Utils.icon('alert', 18, 2)}</span>${Utils.escapeHtml(msg)}</div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
       <button class="btn btn-danger" id="confirmBtn">${t('yes')}</button>`
    );
    document.getElementById('confirmBtn').onclick = () => { Modal.close(); onConfirm(); };
  },
};

// Close modal on overlay click
document.addEventListener('click', (e) => {
  if (e.target.id === 'globalModal') Modal.close();
});

// =============================================
// Loading
// =============================================
const Loading = {
  show() { document.getElementById('loadingOverlay').style.display = 'flex'; },
  hide() { document.getElementById('loadingOverlay').style.display = 'none'; },
};


// =============================================
// Pagination Helper
// =============================================
function buildPagination(total, page, perPage, onPage) {
  if (total <= perPage) return '';
  const pages = Math.ceil(total / perPage);
  let html = '<div class="pagination">';
  if (page > 1) html += `<button class="btn btn-sm btn-secondary" onclick="(${onPage})(${page - 1})">&#x2039;</button>`;
  for (let i = Math.max(1, page - 2); i <= Math.min(pages, page + 2); i++) {
    html += `<button class="btn btn-sm ${i === page ? 'btn-primary' : 'btn-secondary'}" onclick="(${onPage})(${i})">${i}</button>`;
  }
  if (page < pages) html += `<button class="btn btn-sm btn-secondary" onclick="(${onPage})(${page + 1})">&#x203A;</button>`;
  html += '</div>';
  return html;
}

// =============================================
// Print Helper & Paper Size CSS (Electron-safe, uses iframe)
// Supports all 4 configured sizes: '80mm', '58mm', 'A5', 'A4'
// =============================================
Utils.getReceiptPrintStyles = function (paperSize = '80mm') {
  const size = String(paperSize || '80mm').trim();
  const baseRules = `
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff !important;
      color: #000 !important;
      direction: rtl;
      text-align: right;
      font-family: 'Segoe UI', Tahoma, Arial, monospace, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
  `;

  if (size === '58mm') {
    return `
      ${baseRules}
      @page { size: 58mm auto; margin: 2mm 2mm; }
      body { width: 52mm; max-width: 52mm; margin: 0 auto; font-size: 9.5px; line-height: 1.25; }
      .receipt-box { width: 100% !important; max-width: 100% !important; border: none !important; border-radius: 0 !important; padding: 0 !important; margin: 0 !important; box-shadow: none !important; }
      table { width: 100%; border-collapse: collapse; font-size: 8.5px; }
      th, td { padding: 2px 1px; word-break: break-word; }
      h1, .shop-name { font-size: 13px !important; margin: 0 0 2px 0; }
      .receipt-header { padding-bottom: 6px !important; margin-bottom: 6px !important; }
      .receipt-footer { padding-top: 6px !important; margin-top: 8px !important; font-size: 8.5px !important; }
      .grand-total { font-size: 12px !important; }
    `;
  }

  if (size === 'A5') {
    return `
      ${baseRules}
      @page { size: A5 portrait; margin: 8mm 10mm; }
      body { width: 130mm; max-width: 130mm; margin: 0 auto; font-size: 13px; line-height: 1.45; }
      .receipt-box { width: 100% !important; max-width: 100% !important; border: 1px solid #ccc !important; border-radius: 6px !important; padding: 14px !important; margin: 0 auto !important; }
      table { width: 100%; border-collapse: collapse; font-size: 12px; }
      th, td { padding: 6px 8px; }
      h1, .shop-name { font-size: 20px !important; margin: 0 0 4px 0; }
      .receipt-header { padding-bottom: 12px !important; margin-bottom: 12px !important; }
      .receipt-footer { padding-top: 10px !important; margin-top: 16px !important; font-size: 12px !important; }
      .grand-total { font-size: 18px !important; }
    `;
  }

  if (size === 'A4') {
    return `
      ${baseRules}
      @page { size: A4 portrait; margin: 12mm 15mm; }
      body { width: 180mm; max-width: 180mm; margin: 0 auto; font-size: 14px; line-height: 1.5; }
      .receipt-box { width: 100% !important; max-width: 100% !important; border: 1px solid #bbb !important; border-radius: 8px !important; padding: 22px !important; margin: 0 auto !important; }
      table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
      th, td { padding: 8px 10px; }
      h1, .shop-name { font-size: 24px !important; margin: 0 0 6px 0; }
      .receipt-header { padding-bottom: 16px !important; margin-bottom: 16px !important; }
      .receipt-footer { padding-top: 14px !important; margin-top: 20px !important; font-size: 13px !important; }
      .grand-total { font-size: 20px !important; }
    `;
  }

  // Default: '80mm' Thermal
  return `
    ${baseRules}
    @page { size: 80mm auto; margin: 3mm 4mm; }
    body { width: 72mm; max-width: 72mm; margin: 0 auto; font-size: 11.5px; line-height: 1.35; }
    .receipt-box { width: 100% !important; max-width: 100% !important; border: none !important; border-radius: 0 !important; padding: 0 !important; margin: 0 !important; box-shadow: none !important; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { padding: 4px 2px; word-break: break-word; }
    h1, .shop-name { font-size: 16px !important; margin: 0 0 3px 0; }
    .receipt-header { padding-bottom: 8px !important; margin-bottom: 8px !important; }
    .receipt-footer { padding-top: 8px !important; margin-top: 10px !important; font-size: 10px !important; }
    .grand-total { font-size: 15px !important; }
  `;
};

Utils.printHTML = function (htmlContent) {
  // Remove any previous print frame
  const old = document.getElementById('__printFrame__');
  if (old) old.remove();

  const iframe = document.createElement('iframe');
  iframe.id = '__printFrame__';
  iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1px;height:1px;border:none;opacity:0;pointer-events:none';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow.document;
  doc.open();
  doc.write(htmlContent);
  doc.close();

  let printed = false;
  const doPrint = () => {
    if (printed) return;
    printed = true;
    try {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } catch (e) {
      console.error('Print failed:', e);
      if (typeof Toast !== 'undefined') Toast.error(tf('ui_could_not_print', (e.message || '')));
    }
    // Clean up after print dialog finishes
    setTimeout(() => { if (iframe.parentNode) iframe.remove(); }, 3500);
  };

  iframe.contentWindow.onload = doPrint;
  // Fallback if onload fired synchronously before assignment
  setTimeout(doPrint, 500);
};

