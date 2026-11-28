// =============================================
// Excel import dialog (generic)
// Preview -> per-cell errors (row + column) -> fix or skip rows -> import -> summary.
// The backend validates and returns codes; texts live in i18n.js under rpi_*.
//
// ExcelImport.open({
//   title, intro, steps: [[title, desc]...], note,
//   templateName,                          // suggested file name for the template
//   api: { template, preview, validate, commit },
//   tableFields: ['barcode', ...],         // columns shown in the preview table
//   fieldLabel: (field) => 'label',
//   onDone: () => {}                       // e.g. reload the page list
// })
// =============================================
const ExcelImport = {
  cfg: null,
  st: null,
  STATUSES: ['valid', 'warning', 'existing', 'duplicate', 'error'],

  esc(v) { return Utils.escapeHtml(String(v ?? '')); },
  tr(key, vars = {}) {
    return String(t(key)).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
  },
  $(id) { return document.getElementById(id); },

  open(cfg) {
    this.cfg = cfg;
    this.st = null;
    Modal.open(
      `<span class="rp-modal-icon">${Utils.icon('upload', 18)}</span> ${cfg.title}`,
      `
      <div class="rpi-start">
        <p>${cfg.intro}</p>
        <ol class="rpi-steps">
          ${cfg.steps.map(([title, desc]) => `<li><strong>${title}</strong><span>${desc}</span></li>`).join('')}
        </ol>
        ${cfg.note ? `<div class="rpi-note">${Utils.icon('info', 15)} <span>${cfg.note}</span></div>` : ''}
      </div>`,
      `<button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
       <button class="btn btn-outline" onclick="ExcelImport.downloadTemplate()">${Utils.icon('download', 15)} ${t('rpi_download_template')}</button>
       <button class="btn btn-primary" onclick="ExcelImport.chooseFile()">${Utils.icon('upload', 15)} ${t('rpi_choose_file')}</button>`,
      'modal-lg rp-modal'
    );
  },

  async downloadTemplate() {
    try {
      const res = await window.api.dialog.saveFile({
        title: t('rpi_download_template'),
        defaultPath: this.cfg.templateName || 'import-template.xlsx',
        filters: [{ name: 'Excel', extensions: ['xlsx', 'xls'] }]
      });
      if (res.canceled || !res.filePath) return;
      await this.cfg.api.template({ filePath: res.filePath });
      Toast.success(t('rpi_template_saved'));
    } catch (e) {
      Toast.error(e.message || t('error'));
    }
  },

  async chooseFile() {
    const res = await window.api.dialog.openFile({
      filters: [{ name: 'Excel', extensions: ['xlsx', 'xls'] }],
      properties: ['openFile']
    });
    if (res.canceled || !res.filePaths?.[0]) return;
    try {
      Loading.show();
      const pv = await this.cfg.api.preview({ filePath: res.filePaths[0] });
      Loading.hide();
      this.st = {
        ...pv,
        filter: 'all',
        editing: null,
        choice: Object.fromEntries(pv.rows.map(r => [r.row, this.defaultOn(r)]))
      };
      this.render();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('rpi_read_failed'));
    }
  },

  defaultOn(r) { return ['valid', 'warning', 'existing'].includes(r.status); },
  canImport(r) { return r.status !== 'error' && !(r.duplicate && r.duplicate.blocking); },
  label(f) { return this.cfg.fieldLabel ? this.cfg.fieldLabel(f) : f; },

  issueText(i, row) {
    return {
      cell: i.col ? `${i.col}${row}` : `${t('rpi_row')} ${row}`,
      field: i.field ? this.label(i.field) : '',
      msg: this.tr('rpi_e_' + i.code, i.params || {})
    };
  },

  existingText(x, row) {
    const add = Number(row?.values?.quantity) || 0;
    return add > 0
      ? this.tr('rpi_x_existing', { name: x.name, qty: x.quantity, add })
      : this.tr('rpi_x_existing_noqty', { name: x.name, qty: x.quantity });
  },

  counts() {
    const s = { all: 0 };
    this.STATUSES.forEach(k => { s[k] = 0; });
    for (const r of this.st.rows) { s.all++; s[r.status]++; }
    return s;
  },

  selectedCount() {
    return this.st.rows.filter(r => this.st.choice[r.row] && this.canImport(r)).length;
  },

  render() {
    const st = this.st;
    if (!st) return;
    const s = this.counts();
    const rows = st.rows.filter(r => st.filter === 'all' || r.status === st.filter);
    const fields = this.cfg.tableFields.filter(f => st.columns.some(c => c.key === f));
    const colOf = (f) => (st.columns.find(c => c.key === f) || {}).col || '';
    const chip = (key, labelKey) => (key !== 'all' && !s[key]) ? '' : `
      <button type="button" class="rpi-chip" data-kind="${key}" aria-pressed="${st.filter === key}" onclick="ExcelImport.setFilter('${key}')">
        ${t(labelKey)} <b>${s[key]}</b>
      </button>`;

    const body = `
      <div class="rpi-file">${Utils.icon('fileText', 16)} <strong>${this.esc(st.fileName)}</strong>
        <span class="rp-muted">· ${this.esc(st.sheetName)} · ${this.tr('rpi_rows_found', { v: st.rows.length })}</span></div>

      ${st.previousImport ? `<div class="rpi-alert rpi-alert--warn">${Utils.icon('alert', 16)} <span>${this.esc(this.tr('rpi_prev_import', { date: Utils.datetime(String(st.previousImport.created_at).replace(' ', 'T') + 'Z'), n: st.previousImport.imported }))}</span></div>` : ''}
      ${st.missingRequired.length ? `<div class="rpi-alert rpi-alert--error">${Utils.icon('alert', 16)} <span>${this.esc(this.tr('rpi_missing_cols', { v: st.missingRequired.map(f => this.label(f)).join(', ') }))}</span></div>` : ''}
      ${st.unknownHeaders.length ? `<div class="rpi-alert">${Utils.icon('info', 16)} <span>${this.esc(this.tr('rpi_unknown_cols', { v: st.unknownHeaders.map(h => `${h.header} (${h.col})`).join(', ') }))}</span></div>` : ''}

      <div class="rpi-chips">
        ${chip('all', 'rpi_all')}
        ${chip('valid', 'rpi_valid')}
        ${chip('existing', 'rpi_existing')}
        ${chip('warning', 'rpi_warning')}
        ${chip('duplicate', 'rpi_duplicate')}
        ${chip('error', 'rpi_error')}
        <button type="button" class="rp-btn rp-btn--ghost rp-btn--sm rpi-recheck" onclick="ExcelImport.revalidate()">${Utils.icon('refresh', 14)} ${t('rpi_recheck')}</button>
      </div>

      ${st.editing !== null ? this.editorHtml(st.rows.find(r => r.row === st.editing)) : ''}

      <div class="rpi-table-wrap">
        <table class="rpi-table">
          <thead>
            <tr>
              <th class="rpi-c-check"><input type="checkbox" aria-label="${this.esc(t('rpi_select_all'))}" onchange="ExcelImport.toggleAll(this.checked)"></th>
              <th>${t('rpi_row')}</th>
              <th></th>
              <th>${t('rpi_state')}</th>
              <th>${t('rpi_issues')}</th>
              ${fields.map(f => `<th><span class="rpi-col">${colOf(f)}</span> ${this.esc(this.label(f))}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${rows.length ? rows.map(r => this.rowHtml(r, fields)).join('') : `<tr><td colspan="${fields.length + 5}" class="rpi-empty">${t('rpi_none_in_filter')}</td></tr>`}
          </tbody>
        </table>
      </div>`;

    const n = this.selectedCount();
    Modal.open(
      `<span class="rp-modal-icon">${Utils.icon('upload', 18)}</span> ${t('rpi_preview_title')}`,
      body,
      `<button class="btn btn-secondary rp-foot-start" onclick="ExcelImport.open(ExcelImport.cfg)">${t('back')}</button>
       <button class="btn btn-secondary" onclick="Modal.close()">${t('cancel')}</button>
       <button class="btn btn-primary" id="xiCommitBtn" ${n ? '' : 'disabled'} onclick="ExcelImport.commit()">${Utils.icon('check', 15)} ${this.tr('rpi_import_n', { v: n })}</button>`,
      'modal-xl rp-modal'
    );
  },

  rowHtml(r, fields) {
    const st = this.st;
    const can = this.canImport(r);
    const checked = can && st.choice[r.row];
    const errFields = new Set(r.errors.map(e => e.field));
    const warnFields = new Set(r.warnings.map(e => e.field));
    const issues = [
      ...r.errors.map(i => ({ kind: 'error', ...this.issueText(i, r.row) })),
      ...(r.duplicate ? [{ kind: 'duplicate', cell: `${t('rpi_row')} ${r.row}`, field: '', msg: this.tr('rpi_d_' + r.duplicate.type, r.duplicate.params || {}) }] : []),
      ...(r.existing ? [{ kind: 'existing', cell: `${t('rpi_row')} ${r.row}`, field: '', msg: this.existingText(r.existing, r) }] : []),
      ...r.warnings.map(i => ({ kind: 'warning', ...this.issueText(i, r.row) }))
    ];
    const editing = st.editing === r.row;

    return `
      <tr class="rpi-row" data-kind="${r.status}">
        <td class="rpi-c-check">
          <input type="checkbox" ${checked ? 'checked' : ''} ${can ? '' : 'disabled'}
            title="${this.esc(can ? (r.duplicate ? t('rpi_force_dup') : t('rpi_include')) : t('rpi_cannot'))}"
            onchange="ExcelImport.setChoice(${r.row}, this.checked)">
        </td>
        <td class="rpi-rownum">${r.row}</td>
        <td><button type="button" class="rp-tool ${editing ? 'rp-tool--attention' : ''}" title="${this.esc(t('rpi_fix'))}" aria-label="${this.esc(t('rpi_fix'))}" onclick="ExcelImport.toggleEdit(${r.row})">${Utils.icon('edit', 15)}</button></td>
        <td><span class="rpi-state" data-kind="${r.status}">${t('rpi_s_' + r.status)}</span></td>
        <td class="rpi-issues">
          ${issues.length ? `<ul>${issues.map(i => `<li data-kind="${i.kind}"><code>${this.esc(i.cell)}</code> ${i.field ? `<b>${this.esc(i.field)}</b>: ` : ''}${this.esc(i.msg)}</li>`).join('')}</ul>` : `<span class="rpi-ok">${Utils.icon('check', 13)} ${t('rpi_ok')}</span>`}
        </td>
        ${fields.map(f => `<td class="${errFields.has(f) ? 'rpi-cell-error' : (warnFields.has(f) ? 'rpi-cell-warn' : '')}">${this.esc(r.values[f] || '') || '<span class="rp-muted">—</span>'}</td>`).join('')}
      </tr>`;
  },

  editorHtml(r) {
    if (!r) return '';
    const st = this.st;
    const errs = Object.fromEntries(r.errors.map(e => [e.field, e]));
    const warns = Object.fromEntries(r.warnings.map(e => [e.field, e]));
    const keys = [...new Set([...st.columns.map(c => c.key), ...(this.cfg.requiredFields || [])])];
    return `
      <div class="rpi-editor">
        <div class="rpi-editor-head">${Utils.icon('edit', 15)} ${t('rpi_fix')} — ${t('rpi_row')} ${r.row}</div>
        <div class="rpi-editor-grid">
          ${keys.map(k => {
            const col = (st.columns.find(c => c.key === k) || {}).col;
            const e = errs[k] || warns[k];
            return `
              <label class="rpi-field ${errs[k] ? 'is-error' : (warns[k] ? 'is-warn' : '')}">
                <span>${col ? `<span class="rpi-col">${col}${r.row}</span> ` : ''}${this.esc(this.label(k))}</span>
                <input class="form-control" data-xi-field="${k}" value="${this.esc(r.values[k] || '')}">
                ${e ? `<small>${this.esc(this.tr('rpi_e_' + e.code, e.params || {}))}</small>` : ''}
              </label>`;
          }).join('')}
        </div>
        <div class="rpi-editor-actions">
          <button type="button" class="btn btn-secondary btn-sm" onclick="ExcelImport.toggleEdit(${r.row})">${t('cancel')}</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="ExcelImport.applyEdit(${r.row})">${Utils.icon('check', 14)} ${t('rpi_apply')}</button>
        </div>
      </div>`;
  },

  setFilter(kind) { this.st.filter = kind; this.render(); },

  setChoice(row, on) {
    this.st.choice[row] = !!on;
    const n = this.selectedCount();
    const btn = this.$('xiCommitBtn');
    if (btn) {
      btn.disabled = !n;
      btn.innerHTML = `${Utils.icon('check', 15)} ${this.tr('rpi_import_n', { v: n })}`;
    }
  },

  toggleAll(on) {
    const st = this.st;
    st.rows.filter(r => st.filter === 'all' || r.status === st.filter).forEach(r => {
      // "select all" never includes rows repeated in the file: those stay a deliberate per-row choice
      if (this.canImport(r) && (!on || !r.duplicate)) st.choice[r.row] = on;
    });
    this.render();
  },

  toggleEdit(row) {
    this.st.editing = this.st.editing === row ? null : row;
    this.render();
  },

  async applyEdit(row) {
    const r = this.st.rows.find(x => x.row === row);
    if (!r) return;
    document.querySelectorAll('[data-xi-field]').forEach(inp => { r.values[inp.dataset.xiField] = inp.value.trim(); });
    this.st.editing = null;
    await this.revalidate();
  },

  // Re-checks every row (repeats inside the file depend on the other rows)
  async revalidate() {
    const st = this.st;
    try {
      Loading.show();
      const before = Object.fromEntries(st.rows.map(r => [r.row, r.status]));
      const res = await this.cfg.api.validate({ rows: st.rows.map(r => ({ row: r.row, values: r.values })), columns: st.columns });
      Loading.hide();
      st.rows = res.rows;
      for (const r of st.rows) {
        if (before[r.row] === 'error' && this.defaultOn(r)) st.choice[r.row] = true;
        if (!this.canImport(r)) st.choice[r.row] = false;
      }
      this.render();
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('error'));
    }
  },

  async commit() {
    const st = this.st;
    const rows = st.rows.map(r => {
      const on = st.choice[r.row] && this.canImport(r);
      return { row: r.row, values: r.values, action: on ? 'import' : 'skip', force: on && !!r.duplicate };
    });
    try {
      Loading.show();
      const res = await this.cfg.api.commit({
        rows, columns: st.columns, fileHash: st.fileHash, fileName: st.fileName, userId: App.currentUser?.id || null
      });
      Loading.hide();
      this.summary(res);
      if (this.cfg.onDone) await this.cfg.onDone(res);
    } catch (e) {
      Loading.hide();
      Toast.error(e.message || t('rpi_commit_failed'));
    }
  },

  summary(res) {
    const by = (o) => res.details.filter(d => d.outcome === o);
    const failed = by('failed');
    const skipped = by('skipped');
    const done = res.details.filter(d => d.outcome === 'created' || d.outcome === 'updated');
    const list = (items, fn) => items.length ? `<ul class="rpi-sum-list">${items.map(fn).join('')}</ul>` : '';
    const skipReason = (d) => d.reason === 'duplicate'
      ? this.tr('rpi_d_' + d.duplicate.type, d.duplicate.params || {})
      : t(d.reason === 'no_change' ? 'rpi_skipped_no_change' : 'rpi_skipped_user');

    Modal.open(
      `<span class="rp-modal-icon">${Utils.icon('checkCircle', 18)}</span> ${t('rpi_summary_title')}`,
      `
      <div class="rpi-sum">
        <div class="rpi-sum-card" data-kind="valid"><b>${res.imported}</b><span>${t('rpi_sum_imported')}</span>
          <small>${this.esc(this.tr('rpi_sum_split', { created: res.created, updated: res.updated }))}</small></div>
        <div class="rpi-sum-card" data-kind="warning"><b>${res.skipped}</b><span>${t('rpi_sum_skipped')}</span></div>
        <div class="rpi-sum-card" data-kind="error"><b>${res.failed}</b><span>${t('rpi_sum_failed')}</span></div>
      </div>

      ${failed.length ? `<h5 class="rpi-sum-h">${t('rpi_sum_failed')}</h5>${list(failed, d => `
        <li data-kind="error"><code>${t('rpi_row')} ${d.row}</code> ${(d.errors || []).map(e => {
          const x = this.issueText(e, d.row);
          return `${x.field ? `<b>${this.esc(x.field)}</b>: ` : ''}${this.esc(x.msg)}`;
        }).join(' · ')}</li>`)}` : ''}

      ${skipped.length ? `<details class="rpi-sum-details"><summary>${t('rpi_sum_skipped')} (${skipped.length})</summary>${list(skipped, d => `
        <li data-kind="warning"><code>${t('rpi_row')} ${d.row}</code> ${this.esc(skipReason(d))}</li>`)}</details>` : ''}

      ${done.length ? `<details class="rpi-sum-details"><summary>${t('rpi_sum_imported')} (${done.length})</summary>${list(done, d => `
        <li data-kind="valid"><code>${t('rpi_row')} ${d.row}</code> ${this.esc(d.name)}${d.outcome === 'updated' ? ` — ${this.esc(this.tr('rpi_sum_stock', { add: d.added || 0, qty: d.newQuantity }))}` : ''}</li>`)}</details>` : ''}
      `,
      `<button class="btn btn-primary" onclick="Modal.close()">${t('close')}</button>`,
      'modal-lg rp-modal'
    );
    this.st = null;
  }
};
