// Devices & sync module (manager only)
// Connect the shop to the sync server, pair phones with a QR code, see each
// device's last sync, rename or remove devices, and read the change log.
const DV_TEXT = {
  ar: {
    title: 'الأجهزة والمزامنة',
    standalone_title: 'هذا الجهاز يعمل بشكل مستقل',
    standalone_body: 'كل شيء يعمل بدون إنترنت. لربط الهواتف بنفس بيانات المحل، اربط المحل بخادم المزامنة مرة واحدة.',
    server_url: 'عنوان خادم المزامنة', setup_key: 'مفتاح الإعداد (من ملف .env على الخادم)',
    shop_name: 'اسم المحل', device_name: 'اسم هذا الجهاز', connect: 'ربط المحل بالخادم',
    connecting: 'جارٍ الربط ورفع البيانات الحالية...', connected_ok: 'تم ربط المحل. يمكنك الآن إضافة الهواتف.',
    status: 'حالة المزامنة', shop: 'المحل', this_device: 'هذا الجهاز', code: 'الرمز',
    last_sync: 'آخر مزامنة', pending: 'تغييرات بانتظار الإرسال', never: 'أبداً',
    ok: 'متزامن', waiting: 'بانتظار الإنترنت', error: 'خطأ', sync_now: 'مزامنة الآن', syncing: 'جارٍ المزامنة...',
    pair: 'إضافة هاتف', pair_title: 'إضافة هاتف بمسح الرمز',
    pair_steps: '1. ثبّت تطبيق الميسر على الهاتف.<br>2. اختر «ربط بالمحل» وامسح هذا الرمز.<br>3. سجّل الدخول بحساب الموظف على الهاتف.',
    pair_expires: 'ينتهي الرمز خلال {m} دقيقة. يُستخدم مرة واحدة فقط.', pair_manual: 'أو أدخل الرمز يدوياً:',
    devices: 'الأجهزة المرتبطة', name: 'الاسم', platform: 'النظام', last_seen: 'آخر اتصال', behind: 'متأخر بـ',
    changes: 'تغيير', revoked: 'محذوف', primary: 'الجهاز الرئيسي', you: 'هذا الجهاز',
    rename: 'إعادة تسمية', revoke: 'إزالة', revoke_confirm: 'إزالة الجهاز «{name}»؟ لن يتمكن من المزامنة بعد الآن ولن يستقبل أي بيانات جديدة.',
    revoked_ok: 'تمت إزالة الجهاز', rename_prompt: 'الاسم الجديد للجهاز', saved: 'تم الحفظ',
    conflicts: 'تعارضات تحتاج مراجعة', no_conflicts: 'لا توجد تعارضات',
    audit: 'سجل التغييرات', audit_hint: 'كل تغيير مع المستخدم والجهاز والوقت.', when: 'الوقت', who: 'المستخدم',
    device: 'الجهاز', table: 'البيانات', op: 'العملية', op_insert: 'إضافة', op_update: 'تعديل', op_delete: 'حذف',
    offline_note: 'البرنامج يعمل دائماً حتى بدون إنترنت أو بدون هاتف. التغييرات تنتظر وتُرسل تلقائياً عند عودة الاتصال.',
    required: 'املأ جميع الحقول', load_failed: 'تعذّر تحميل قائمة الأجهزة (تحقق من الاتصال)'
  },
  fr: {
    title: 'Appareils et synchronisation',
    standalone_title: 'Cet ordinateur fonctionne seul',
    standalone_body: 'Tout fonctionne sans internet. Pour partager les données du magasin avec des téléphones, reliez une fois le magasin au serveur de synchronisation.',
    server_url: 'Adresse du serveur', setup_key: 'Clé de configuration (fichier .env du serveur)',
    shop_name: 'Nom du magasin', device_name: 'Nom de cet ordinateur', connect: 'Relier le magasin au serveur',
    connecting: 'Connexion et envoi des données existantes...', connected_ok: 'Magasin relié. Vous pouvez ajouter des téléphones.',
    status: 'État de la synchronisation', shop: 'Magasin', this_device: 'Cet appareil', code: 'Code',
    last_sync: 'Dernière synchro', pending: 'Modifications en attente', never: 'Jamais',
    ok: 'Synchronisé', waiting: 'En attente d’internet', error: 'Erreur', sync_now: 'Synchroniser', syncing: 'Synchronisation...',
    pair: 'Ajouter un téléphone', pair_title: 'Ajouter un téléphone par QR code',
    pair_steps: '1. Installez l’application El Moyaser sur le téléphone.<br>2. Choisissez « Relier au magasin » et scannez ce code.<br>3. Connectez-vous avec le compte de l’employé.',
    pair_expires: 'Le code expire dans {m} min. Il ne sert qu’une fois.', pair_manual: 'Ou saisissez le code :',
    devices: 'Appareils reliés', name: 'Nom', platform: 'Système', last_seen: 'Dernier contact', behind: 'En retard de',
    changes: 'modif.', revoked: 'Retiré', primary: 'Ordinateur principal', you: 'Cet appareil',
    rename: 'Renommer', revoke: 'Retirer', revoke_confirm: 'Retirer l’appareil « {name} » ? Il ne pourra plus synchroniser ni recevoir de nouvelles données.',
    revoked_ok: 'Appareil retiré', rename_prompt: 'Nouveau nom de l’appareil', saved: 'Enregistré',
    conflicts: 'Conflits à vérifier', no_conflicts: 'Aucun conflit',
    audit: 'Journal des modifications', audit_hint: 'Chaque modification avec l’utilisateur, l’appareil et l’heure.', when: 'Heure', who: 'Utilisateur',
    device: 'Appareil', table: 'Données', op: 'Action', op_insert: 'Ajout', op_update: 'Modification', op_delete: 'Suppression',
    offline_note: 'Le logiciel fonctionne toujours, même sans internet ni téléphone. Les modifications attendent et partent seules au retour de la connexion.',
    required: 'Remplissez tous les champs', load_failed: 'Impossible de charger les appareils (vérifiez la connexion)'
  },
  en: {
    title: 'Devices & sync',
    standalone_title: 'This computer works on its own',
    standalone_body: 'Everything works without internet. To share the shop’s data with phones, connect the shop to the sync server once.',
    server_url: 'Sync server address', setup_key: 'Setup key (from the server’s .env file)',
    shop_name: 'Shop name', device_name: 'Name of this computer', connect: 'Connect the shop to the server',
    connecting: 'Connecting and uploading existing data...', connected_ok: 'Shop connected. You can now add phones.',
    status: 'Sync status', shop: 'Shop', this_device: 'This device', code: 'Code',
    last_sync: 'Last sync', pending: 'Changes waiting to be sent', never: 'Never',
    ok: 'In sync', waiting: 'Waiting for internet', error: 'Error', sync_now: 'Sync now', syncing: 'Syncing...',
    pair: 'Add a phone', pair_title: 'Add a phone by scanning the code',
    pair_steps: '1. Install the El Moyaser app on the phone.<br>2. Choose “Connect to shop” and scan this code.<br>3. Sign in with the employee’s account.',
    pair_expires: 'The code expires in {m} min and works once.', pair_manual: 'Or type the code:',
    devices: 'Connected devices', name: 'Name', platform: 'System', last_seen: 'Last contact', behind: 'Behind by',
    changes: 'changes', revoked: 'Removed', primary: 'Main computer', you: 'This device',
    rename: 'Rename', revoke: 'Remove', revoke_confirm: 'Remove the device “{name}”? It will no longer sync or receive new data.',
    revoked_ok: 'Device removed', rename_prompt: 'New device name', saved: 'Saved',
    conflicts: 'Conflicts to review', no_conflicts: 'No conflicts',
    audit: 'Change log', audit_hint: 'Every change with the user, the device and the time.', when: 'Time', who: 'User',
    device: 'Device', table: 'Data', op: 'Action', op_insert: 'Added', op_update: 'Edited', op_delete: 'Deleted',
    offline_note: 'The program always works, even with no internet and no phone. Changes wait and are sent automatically when the connection returns.',
    required: 'Fill in every field', load_failed: 'Could not load the devices (check the connection)'
  }
};

const dt = (key, vars) => {
  const lang = (typeof I18n !== 'undefined' && I18n.getLang) ? I18n.getLang() : 'ar';
  let s = (DV_TEXT[lang] && DV_TEXT[lang][key]) || DV_TEXT.ar[key] || key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
};
const dvEsc = (s) => Utils.escapeHtml(String(s ?? ''));
const dvPhoneIcon = (size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>`;

const DevicesModule = {
  status: null,
  devices: [],
  unsubscribe: null,
  pairTimer: null,

  fmtTime(iso) {
    if (!iso) return dt('never');
    const d = new Date(iso);
    if (isNaN(d)) return dvEsc(iso);
    return d.toLocaleString(I18n.getLang() === 'ar' ? 'ar-DZ' : (I18n.getLang() === 'fr' ? 'fr-FR' : 'en-GB'));
  },

  async render() {
    if (this.unsubscribe) this.unsubscribe();
    this.unsubscribe = window.api.sync.onStatus((s) => {
      this.status = { ...(this.status || {}), ...s };
      if (App.currentPage === 'devices') this.renderStatus();
    });
    document.getElementById('pageContainer').innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-title">
            <div class="page-title-icon">${dvPhoneIcon(22)}</div>
            <span>${dt('title')}</span>
          </div>
          <div class="page-actions" id="dvActions" style="display:flex;gap:8px;flex-wrap:wrap"></div>
        </div>
        <p style="color:var(--text-secondary);margin:0 0 16px">${dt('offline_note')}</p>
        <div id="dvStatus"></div>
        <div id="dvDevices"></div>
        <div id="dvConflicts"></div>
        <div id="dvAudit"></div>
      </div>`;
    this.status = await window.api.sync.status();
    this.renderStatus();
    if (this.status.paired) {
      this.loadDevices();
      this.loadConflicts();
      this.loadAudit();
    }
  },

  renderStatus() {
    const s = this.status || {};
    const actions = document.getElementById('dvActions');
    const box = document.getElementById('dvStatus');
    if (!box) return;
    if (!s.paired) {
      actions.innerHTML = '';
      box.innerHTML = `
        <div class="card" style="padding:20px;background:var(--bg-surface);border-radius:10px;max-width:640px">
          <h3 style="margin:0 0 6px">${dt('standalone_title')}</h3>
          <p style="color:var(--text-secondary);margin:0 0 16px">${dt('standalone_body')}</p>
          <div class="form-group"><label>${dt('server_url')}</label>
            <input class="form-control" id="dvUrl" dir="ltr" placeholder="https://sync.example.com"></div>
          <div class="form-group"><label>${dt('setup_key')}</label>
            <input class="form-control" id="dvKey" dir="ltr" type="password" autocomplete="off"></div>
          <div class="form-group"><label>${dt('shop_name')}</label>
            <input class="form-control" id="dvShop" value="${dvEsc(App.settings?.shop_name || '')}"></div>
          <div class="form-group"><label>${dt('device_name')}</label>
            <input class="form-control" id="dvName" value="Caisse PC"></div>
          <button class="btn btn-primary" id="dvConnectBtn" onclick="DevicesModule.connect()">${dt('connect')}</button>
        </div>`;
      return;
    }
    const state = s.revoked ? 'error' : (s.lastError ? (/(network|fetch|ECONN|ENOTFOUND)/i.test(s.lastError) ? 'waiting' : 'error') : 'ok');
    const color = state === 'ok' ? 'var(--success, #16a34a)' : (state === 'waiting' ? 'var(--warning, #d97706)' : 'var(--danger, #dc2626)');
    actions.innerHTML = `
      <button class="btn btn-outline" onclick="DevicesModule.syncNow()" id="dvSyncBtn">${Utils.icon('refresh', 14)} <span>${s.syncing ? dt('syncing') : dt('sync_now')}</span></button>
      <button class="btn btn-primary" onclick="DevicesModule.pair()">${dvPhoneIcon(14)} <span>${dt('pair')}</span></button>`;
    box.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-bottom:18px">
        ${this.stat(dt('status'), `<span style="display:inline-flex;align-items:center;gap:6px"><span style="width:10px;height:10px;border-radius:50%;background:${color}"></span>${dt(state)}</span>`,
          s.lastError ? dvEsc(s.lastError) : '')}
        ${this.stat(dt('shop'), dvEsc(s.shopName || '—'), `<span dir="ltr">${dvEsc(s.serverUrl || '')}</span>`)}
        ${this.stat(dt('this_device'), `${dvEsc(s.deviceName || '')} · ${dt('code')} <strong>${dvEsc(s.deviceCode || '')}</strong>`, '')}
        ${this.stat(dt('last_sync'), this.fmtTime(s.lastPullAt), `${dt('pending')}: <strong>${Number(s.pending) || 0}</strong>`)}
      </div>`;
  },

  stat(label, value, sub) {
    return `<div class="card" style="padding:14px;background:var(--bg-surface);border-radius:10px">
      <div style="color:var(--text-secondary);font-size:0.82rem">${label}</div>
      <div style="font-weight:700;margin-top:4px">${value}</div>
      ${sub ? `<div style="color:var(--text-secondary);font-size:0.8rem;margin-top:4px;word-break:break-all">${sub}</div>` : ''}
    </div>`;
  },

  async connect() {
    const serverUrl = document.getElementById('dvUrl').value.trim();
    const setupKey = document.getElementById('dvKey').value.trim();
    const shopName = document.getElementById('dvShop').value.trim();
    const deviceName = document.getElementById('dvName').value.trim();
    if (!serverUrl || !setupKey || !shopName || !deviceName) return Toast.warning(dt('required'));
    const btn = document.getElementById('dvConnectBtn');
    btn.disabled = true;
    btn.textContent = dt('connecting');
    try {
      this.status = await window.api.sync.createShop({ serverUrl, setupKey, shopName, deviceName });
      Toast.success(dt('connected_ok'));
      this.render();
    } catch (e) {
      Toast.error(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
      btn.disabled = false;
      btn.textContent = dt('connect');
    }
  },

  async syncNow() {
    const btn = document.getElementById('dvSyncBtn');
    if (btn) btn.disabled = true;
    this.status = await window.api.sync.syncNow();
    this.renderStatus();
    this.loadDevices();
  },

  async pair() {
    try {
      const p = await window.api.sync.startPairing();
      const minutes = Math.max(1, Math.round((new Date(p.expires_at) - Date.now()) / 60000));
      Modal.open(dt('pair_title'), `
        <div style="text-align:center">
          <img src="${p.qr}" alt="QR" style="width:280px;height:280px;background:#fff;padding:8px;border-radius:8px">
          <p style="margin:12px 0 4px;line-height:1.9;text-align:start">${dt('pair_steps')}</p>
          <p style="color:var(--text-secondary);font-size:0.85rem" id="dvPairExpiry">${dt('pair_expires', { m: minutes })}</p>
          <p style="margin:8px 0 0;color:var(--text-secondary)">${dt('pair_manual')}
            <strong dir="ltr" style="font-family:monospace;font-size:1.2rem;letter-spacing:2px">${dvEsc(p.code)}</strong></p>
        </div>`, `<button class="btn btn-secondary" onclick="Modal.close()">OK</button>`);
      if (this.pairTimer) clearInterval(this.pairTimer);
      // Refresh the list while the dialog is open so the new phone appears
      this.pairTimer = setInterval(() => {
        if (!document.getElementById('dvPairExpiry')) { clearInterval(this.pairTimer); this.loadDevices(); return; }
        this.loadDevices();
      }, 5000);
    } catch (e) {
      Toast.error(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    }
  },

  async loadDevices() {
    const box = document.getElementById('dvDevices');
    if (!box) return;
    try {
      this.devices = await window.api.sync.listDevices();
    } catch (e) {
      box.innerHTML = `<div class="card" style="padding:14px;margin-bottom:18px">${dt('load_failed')}</div>`;
      return;
    }
    const rows = this.devices.map((d) => {
      const tag = d.revoked_at ? `<span class="badge badge-danger">${dt('revoked')}</span>`
        : (d.role === 'primary' ? `<span class="badge badge-info">${dt('primary')}</span>` : '');
      const me = d.is_me ? ` <span class="badge badge-success">${dt('you')}</span>` : '';
      const canRemove = d.role !== 'primary' && !d.revoked_at;
      return `<tr style="${d.revoked_at ? 'opacity:.55' : ''}">
        <td><strong>${dvEsc(d.name)}</strong> ${tag}${me}</td>
        <td style="text-align:center"><strong>${dvEsc(d.code)}</strong></td>
        <td>${dvEsc(d.platform || '—')}</td>
        <td>${this.fmtTime(d.last_pull_at || d.last_seen_at)}</td>
        <td>${d.revoked_at ? '—' : (d.behind ? `${d.behind} ${dt('changes')}` : '✓')}</td>
        <td style="white-space:nowrap">
          ${d.revoked_at ? '' : `<button class="btn btn-sm btn-outline" onclick="DevicesModule.rename('${dvEsc(d.id)}')">${Utils.icon('edit', 13)} ${dt('rename')}</button>`}
          ${canRemove ? `<button class="btn btn-sm btn-danger" onclick="DevicesModule.revoke('${dvEsc(d.id)}')">${Utils.icon('delete', 13)} ${dt('revoke')}</button>` : ''}
        </td></tr>`;
    }).join('');
    box.innerHTML = `
      <div class="card" style="padding:16px;background:var(--bg-surface);border-radius:10px;margin-bottom:18px">
        <div class="card-title" style="font-weight:700;margin-bottom:10px">${dt('devices')}</div>
        <div class="table-container"><table class="table">
          <thead><tr><th>${dt('name')}</th><th>${dt('code')}</th><th>${dt('platform')}</th><th>${dt('last_sync')}</th><th>${dt('behind')}</th><th></th></tr></thead>
          <tbody>${rows}</tbody></table></div>
      </div>`;
  },

  rename(id) {
    const d = this.devices.find((x) => x.id === id);
    if (!d) return;
    Modal.open(dt('rename'), `<div class="form-group"><label>${dt('rename_prompt')}</label>
        <input class="form-control" id="dvRenameInput" value="${dvEsc(d.name)}" maxlength="60"></div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">✕</button>
       <button class="btn btn-primary" onclick="DevicesModule.saveRename('${dvEsc(id)}')">${dt('saved')}</button>`);
  },

  async saveRename(id) {
    const name = document.getElementById('dvRenameInput').value.trim();
    if (!name) return Toast.warning(dt('required'));
    try {
      await window.api.sync.renameDevice({ id, name });
      Modal.close();
      Toast.success(dt('saved'));
      this.loadDevices();
    } catch (e) { Toast.error(String(e.message || e)); }
  },

  revoke(id) {
    const d = this.devices.find((x) => x.id === id);
    if (!d) return;
    // Always confirm before removing anything
    Modal.confirm(dt('revoke_confirm', { name: dvEsc(d.name) }), async () => {
      try {
        await window.api.sync.revokeDevice(id);
        Toast.success(dt('revoked_ok'));
        this.loadDevices();
      } catch (e) { Toast.error(String(e.message || e)); }
    });
  },

  async loadConflicts() {
    const box = document.getElementById('dvConflicts');
    if (!box) return;
    const list = await window.api.sync.conflicts().catch(() => []);
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML = `
      <div class="card" style="padding:16px;background:var(--bg-surface);border-radius:10px;margin-bottom:18px">
        <div class="card-title" style="font-weight:700;margin-bottom:10px">${dt('conflicts')} (${list.length})</div>
        <div class="table-container"><table class="table"><thead><tr><th>${dt('when')}</th><th>${dt('table')}</th><th></th></tr></thead>
        <tbody>${list.map((c) => `<tr><td>${this.fmtTime(c.created_at && c.created_at.replace(' ', 'T') + 'Z')}</td><td>${dvEsc(c.tbl)}</td>
          <td style="font-size:.85rem" dir="ltr">${dvEsc(c.kind)} ${dvEsc(c.detail)}</td></tr>`).join('')}</tbody></table></div>
      </div>`;
  },

  async loadAudit() {
    const box = document.getElementById('dvAudit');
    if (!box) return;
    const list = await window.api.sync.auditLog({ limit: 100 }).catch(() => []);
    const opLabel = (op) => dt(`op_${op}`) || op;
    box.innerHTML = `
      <div class="card" style="padding:16px;background:var(--bg-surface);border-radius:10px">
        <div class="card-title" style="font-weight:700">${dt('audit')}</div>
        <p style="color:var(--text-secondary);margin:4px 0 10px;font-size:.85rem">${dt('audit_hint')}</p>
        <div class="table-container" style="max-height:420px;overflow:auto"><table class="table">
          <thead><tr><th>${dt('when')}</th><th>${dt('who')}</th><th>${dt('device')}</th><th>${dt('table')}</th><th>${dt('op')}</th></tr></thead>
          <tbody>${list.map((a) => `<tr>
            <td>${this.fmtTime(a.at)}</td>
            <td>${dvEsc(a.user_name || a.user_uid || '—')}</td>
            <td style="text-align:center"><strong>${dvEsc(a.device_code || '—')}</strong></td>
            <td>${dvEsc(a.tbl)}</td>
            <td>${opLabel(a.op)} <span style="color:var(--text-secondary);font-size:.8rem">${dvEsc(a.cols && a.cols !== '*' ? a.cols : '')}</span></td>
          </tr>`).join('')}</tbody></table></div>
      </div>`;
  }
};
