// Backup Module
const bkEsc = (s) => Utils.escapeHtml(String(s ?? ''));
const bkFormatSize = (bytes) => {
  const n = Number(bytes) || 0;
  if (!n) return '—';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024 * 1024)).toFixed(2) + ' MB';
};
const bkFileName = (p) => String(p || '').split(/[\\\/]/).pop() || '—';

const BackupModule = {
  logs: [],

  frequencyLabel() {
    const f = App.settings?.backup_frequency;
    if (f === 'disabled') return t('backup_freq_disabled', 'معطّل');
    if (f === 'weekly') return t('backup_freq_weekly', 'أسبوعي');
    return t('backup_freq_daily', 'يومي');
  },

  isRestoreEntry(log) {
    return !!log.file_path && (log.file_path.startsWith('[استرجاع]') || log.file_path.startsWith('[Restauration]') || log.file_path.startsWith('[Restore]'));
  },

  findLog(id) {
    return this.logs.find(l => Number(l.id) === Number(id));
  },

  async render() {
    document.getElementById('pageContainer').innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-title">
            <div class="page-title-icon">${Utils.icon('database', 22)}</div>
            <span>${t('backup_title', 'النسخ الاحتياطي والاسترجاع')}</span>
          </div>
          <div class="page-actions" style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn-outline" onclick="BackupModule.openBackupFolder()">${Utils.icon('folder', 14)} <span>${t('backup_open_folder', 'فتح مجلد النسخ')}</span></button>
            <button class="btn btn-secondary" onclick="BackupModule.restoreBackup()">${Utils.icon('refresh', 14)} <span>${t('backup_restore_external', 'استرجاع من ملف خارجي')}</span></button>
            <button class="btn btn-primary" onclick="BackupModule.createBackup()"><span>${t('backup_create_now_btn', '+ إنشاء نسخة احتياطية الآن')}</span></button>
          </div>
        </div>

        <div id="backupStatsRow" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:18px"></div>

        <div class="card" style="margin-bottom:20px;padding:16px;background:var(--bg-surface);border-radius:10px">
          <div class="card-header" style="margin-bottom:8px;display:flex;justify-content:space-between;align-items:center">
            <span class="card-title" style="font-weight:700">${t('backup_info_title', 'معلومات النسخ والاسترجاع')}</span>
            <button class="btn btn-outline btn-sm" onclick="App.navigate('settings')">${Utils.icon('settings', 14)} <span>${t('backup_settings_btn_text', 'إعدادات النسخ')}</span></button>
          </div>
          <p style="color:var(--text-secondary);font-size:0.9rem;line-height:1.7;margin:0">
            ${t('backup_info_storage', '• <strong>الحفظ:</strong> تُحفظ النسخة كملف قاعدة بيانات SQLite داخل جهازك. الملف غير مشفر، لذا احتفظ بنسخة إضافية خارج الجهاز.')}<br>
            ${(t('backup_info_schedule', '• <strong>الجدولة:</strong> الإعداد الحالي هو <strong>{freq}</strong>.')).replace('{freq}', bkEsc(this.frequencyLabel()))}<br>
            ${t('backup_info_protection', '• <strong>الحماية عند الاسترجاع:</strong> قبل الاسترجاع يحفظ النظام نسخة أمان تلقائية من البيانات الحالية.')}
          </p>
        </div>

        <div class="card" style="padding:16px;background:var(--bg-surface);border-radius:10px">
          <div class="card-header" style="margin-bottom:14px;display:flex;justify-content:space-between;align-items:center">
            <span class="card-title" style="font-weight:700">${t('backup_history_card_title', 'سجل النسخ الاحتياطية')}</span>
            <button class="btn btn-sm btn-secondary" onclick="BackupModule.load()">${Utils.icon('refresh', 14)} <span>${t('backup_refresh_list', 'تحديث القائمة')}</span></button>
          </div>
          <div class="table-wrapper" style="border:none" id="backupLogsTable">
            <div class="empty-state"><div class="loading-spinner"></div></div>
          </div>
        </div>
      </div>`;

    await this.load();
  },

  async load() {
    try {
      this.logs = (await window.api.backup.getLogs()) || [];
      this.logs.sort((a, b) => Number(b.id) - Number(a.id));
      this.renderStats();
      this.renderTable();
    } catch (e) {
      Toast.error(`${t('backup_err_load', 'فشل تحميل سجل النسخ الاحتياطي:')} ${e.message || ''}`);
    }
  },

  renderStats() {
    const el = document.getElementById('backupStatsRow');
    if (!el) return;

    const successful = this.logs.filter(l => l.status === 'success');
    const onDisk = successful.filter(l => l.file_exists);
    const lastSuccess = successful[0];
    const totalSize = successful.reduce((sum, l) => sum + (Number(l.file_size) || 0), 0);

    const card = (label, value, sub) => `
      <div class="card" style="padding:14px;text-align:center;background:var(--bg-card);border:1px solid var(--border);border-radius:8px">
        <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:4px">${label}</div>
        <div style="font-size:1.2rem;font-weight:800;color:var(--primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${value}</div>
        <div style="font-size:0.75rem;color:var(--text-muted)">${sub}</div>
      </div>`;

    const onDiskSub = (t('backup_stat_on_disk', '{count} موجودة على القرص · الحجم {size}')).replace('{count}', onDisk.length).replace('{size}', bkFormatSize(totalSize));

    el.innerHTML = [
      card(t('backup_stat_success_count', 'نسخ ناجحة في السجل (آخر 50 عملية)'), successful.length, onDiskSub),
      card(t('backup_stat_last_success', 'آخر نسخة ناجحة'), lastSuccess ? Utils.datetime(lastSuccess.created_at) : t('backup_stat_none_yet', 'لا يوجد بعد'), lastSuccess ? bkFormatSize(lastSuccess.file_size) : '—'),
      card(t('backup_stat_auto_sched', 'الجدولة التلقائية'), this.frequencyLabel(), t('backup_stat_as_settings', 'حسب إعدادات النظام'))
    ].join('');
  },

  renderTable() {
    const el = document.getElementById('backupLogsTable');
    if (!el) return;

    if (!this.logs.length) {
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">${Utils.icon('database', 40, 1.5)}</div><div class="empty-title">${t('backup_empty_title', 'لا توجد نسخ احتياطية مسجلة بعد')}</div></div>`;
      return;
    }

    el.innerHTML = `
      <table class="data-table">
        <thead><tr>
          <th style="width:90px">${t('backup_th_type', 'النوع')}</th>
          <th>${t('backup_th_file_path', 'اسم الملف والمسار')}</th>
          <th style="width:100px">${t('backup_th_size', 'الحجم')}</th>
          <th style="width:90px">${t('backup_th_status', 'الحالة')}</th>
          <th style="width:160px">${t('backup_th_date', 'التاريخ والوقت')}</th>
          <th style="width:150px;text-align:center">${t('backup_th_actions', 'الإجراءات')}</th>
        </tr></thead>
        <tbody>
          ${this.logs.map(log => {
      const id = Number(log.id);
      const isRestore = this.isRestoreEntry(log);
      const isSuccess = log.status === 'success';
      const canRestore = isSuccess && log.file_exists && !isRestore;
      return `
            <tr>
              <td>${log.backup_type === 'auto'
          ? `<span class="badge badge-info">${t('backup_badge_auto', 'تلقائي')}</span>`
          : `<span class="badge badge-primary">${t('backup_badge_manual', 'يدوي')}</span>`}</td>
              <td>
                <div style="font-weight:600;font-size:0.85rem">${bkEsc(bkFileName(log.file_path))}</div>
                <div style="font-size:0.75rem;color:var(--text-muted);word-break:break-all">${bkEsc(String(log.file_path || '—').replace('[استرجاع]', () => I18n.trData('[استرجاع]')))}</div>
                ${log.error_message ? `<div style="color:var(--danger);font-size:0.75rem;margin-top:2px">${Utils.icon('alert', 12)} ${bkEsc(I18n.translateMessage(log.error_message))}</div>` : ''}
                ${isSuccess && !isRestore && !log.file_exists ? `<div style="font-size:0.7rem;color:var(--warning)">${Utils.icon('alert', 12)} ${t('backup_file_missing_disk', 'الملف غير موجود على القرص')}</div>` : ''}
              </td>
              <td style="font-size:0.85rem">${bkFormatSize(log.file_size)}</td>
              <td>${isSuccess
          ? `<span class="badge badge-success">${t('backup_status_success', 'ناجح')}</span>`
          : `<span class="badge badge-danger">${t('backup_status_failed', 'فشل')}</span>`}</td>
              <td style="font-size:0.8rem;color:var(--text-muted)">${Utils.datetime(log.created_at)}</td>
              <td>
                <div style="display:flex;gap:4px;justify-content:center;flex-wrap:wrap">
                  ${canRestore ? `<button class="btn btn-sm btn-outline" onclick="BackupModule.restoreFromLog(${id})" title="${t('backup_restore_this_tip', 'استرجاع هذه النسخة')}">${Utils.icon('refresh', 12)} <span>${t('backup_restore_this_btn', 'استرجاع')}</span></button>` : ''}
                  ${log.file_exists && !isRestore ? `<button class="btn btn-sm btn-secondary" onclick="BackupModule.showInFolder(${id})" title="${t('backup_show_in_folder_tip', 'إظهار الملف في المجلد')}">${Utils.icon('folder', 14)}</button>` : ''}
                </div>
              </td>
            </tr>`;
    }).join('')}
        </tbody>
      </table>`;
  },

  async createBackup() {
    try {
      Loading.show();
      const res = await window.api.backup.create({ type: 'manual' });
      Loading.hide();
      Toast.success(`${t('backup_created_success', 'تم إنشاء النسخة الاحتياطية:')} ${res?.fileName || ''}`);
      await this.load();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('backup_created_failed', 'فشل إنشاء النسخة الاحتياطية'));
    }
  },

  async openBackupFolder() {
    try {
      await window.api.backup.openFolder();
    } catch (e) {
      Toast.error(`${t('backup_err_open_folder', 'تعذر فتح المجلد:')} ${e.message || ''}`);
    }
  },

  async showInFolder(logId) {
    const log = this.findLog(logId);
    if (!log || !log.file_path) return Toast.error(t('backup_log_not_found', 'سجل النسخة غير موجود'));
    try {
      await window.api.backup.openFolder({ filePath: log.file_path });
    } catch (e) {
      Toast.error(e.message || t('backup_err_open_folder', 'تعذر فتح المجلد'));
    }
  },

  restoreFromLog(logId) {
    const log = this.findLog(logId);
    if (!log || !log.file_path) return Toast.error(t('backup_log_not_found', 'سجل النسخة غير موجود'));
    if (!log.file_exists) return Toast.error(t('backup_file_not_found', 'ملف النسخة غير موجود على القرص'));
    this.executeRestore(log.file_path);
  },

  async restoreBackup() {
    try {
      const result = await window.api.dialog.openFile({
        title: t('backup_dialog_title', 'اختر ملف النسخة الاحتياطية (SQLite Database)'),
        filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite', 'sqlite3'] }],
        properties: ['openFile']
      });
      if (!result.canceled && result.filePaths?.length) this.executeRestore(result.filePaths[0]);
    } catch (e) {
      Toast.error(e.message || t('backup_err_choose_file', 'تعذر اختيار الملف'));
    }
  },

  executeRestore(filePath) {
    const fileName = bkFileName(filePath);
    Modal.confirm(
      `${t('backup_restore_warning_title', 'تحذير هام:')}<br>
      ${t('backup_restore_warning_text', 'أنت على وشك استرجاع قاعدة البيانات من الملف:')}<br>
      <strong style="color:var(--primary);direction:ltr;display:block;margin:6px 0">${bkEsc(fileName)}</strong>
      ${t('backup_restore_warning_safety', 'سيحفظ النظام أولاً <strong>نسخة أمان</strong> من البيانات الحالية، ثم يستبدلها بمحتوى هذه النسخة.<br>هل تريد المتابعة؟')}`,
      async () => {
        try {
          Loading.show();
          const res = await window.api.backup.restore({ filePath });
          Loading.hide();

          Modal.open(
            t('backup_restore_complete_title', 'اكتمل الاسترجاع'),
            `
            <div style="padding:10px 0;line-height:1.7;text-align:center">
              <div style="margin-bottom:8px;color:var(--success)">${Utils.icon('check', 44, 2)}</div>
              <p style="font-size:1.05rem;font-weight:700;color:var(--success)">${bkEsc(I18n.translateMessage(res?.message) || t('backup_restore_success_msg', 'تم استرجاع النسخة الاحتياطية بنجاح'))}</p>
              <p style="font-size:0.9rem;color:var(--text-muted)">${t('backup_restore_reload_hint', 'أعد تحميل البرنامج لعرض البيانات المسترجعة بالكامل.')}</p>
            </div>`,
            `
            <button class="btn btn-secondary" onclick="Modal.close()">${t('close', 'إغلاق')}</button>
            <button class="btn btn-primary" onclick="window.location.reload()">${Utils.icon('refresh', 14)} <span>${t('backup_reload_now_btn', 'إعادة التحميل الآن')}</span></button>`
          );
          await this.load();
        } catch (e) {
          Loading.hide();
          Toast.error(e.message || t('backup_restore_failed', 'فشل الاسترجاع'));
        }
      }
    );
  }
};