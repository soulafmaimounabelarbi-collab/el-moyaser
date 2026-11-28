// Excel import (same importer as the desktop): preview before saving, every error shown by
// cell (e.g. "C5"), fix a value or skip the row, and a warning if the same file was imported before.
import React, { useState } from 'react';
import { View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useApp } from '../../state';
import { Screen, Card, T, Row, Button, Badge, Input, Segmented, showError, notify, confirm } from '../../ui';
import { api } from '../../services/api';
import { readBase64, writeBase64 } from '../../services/files';
import { shareFile } from '../../services/messaging';

export default function ExcelImport() {
  const { t, theme, user } = useApp();
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [rows, setRows] = useState([]);
  const [actions, setActions] = useState({});
  const [filter, setFilter] = useState('problems');
  const [editing, setEditing] = useState(null);

  async function pick() {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'],
        copyToCacheDirectory: true
      });
      if (res.canceled || !res.assets) return;
      const asset = res.assets[0];
      const fileBase64 = readBase64(asset.uri);
      const p = api.inventory.importPreview({ fileBase64, fileName: asset.name });
      setFile({ name: asset.name });
      setPreview(p);
      setRows(p.rows);
      setActions(Object.fromEntries(p.rows.map((r) => [r.row, r.status === 'error' ? 'skip' : 'import'])));
      if (p.previousImport) notify(t('m.import_already', { date: p.previousImport.created_at }));
    } catch (err) { showError(err); }
  }

  function revalidate(next) {
    const v = api.inventory.importValidate({ rows: next.map((r) => ({ row: r.row, values: r.values })), columns: preview.columns });
    setRows(v.rows);
    setPreview({ ...preview, summary: v.summary });
  }

  function commit() {
    const chosen = rows.filter((r) => actions[r.row] === 'import' && r.status !== 'error');
    const go = () => {
      try {
        const res = api.inventory.importCommit({
          rows: rows.map((r) => ({ row: r.row, values: r.values, action: actions[r.row] === 'import' && r.status !== 'error' ? 'import' : 'skip' })),
          columns: preview.columns, fileHash: preview.fileHash, fileName: file.name, user_id: user.id
        });
        notify(t('m.import_done', { created: res.created, updated: res.updated, skipped: res.skipped }));
        setPreview(null); setRows([]); setFile(null);
      } catch (err) { showError(err); }
    };
    const msg = t('m.import_confirm', { n: chosen.length });
    confirm(preview.previousImport ? `${t('m.import_already', { date: preview.previousImport.created_at })}\n\n${msg}` : msg, go, { destructive: false });
  }

  const cellMsg = (e) => `${e.col || '?'}${e.row || ''}: ${t(`rpi_e_${e.code}`, e.params || {})}`;
  const shown = filter === 'problems' ? rows.filter((r) => r.errors.length || r.warnings.length || r.duplicate) : rows;
  const s = preview && preview.summary;

  return (
    <Screen title={t('m.tile_import')}>
      <Card>
        <T variant="muted" style={{ marginBottom: 10 }}>{t('m.import_hint')}</T>
        <Button big icon="📥" title={file ? file.name : t('m.choose_excel')} onPress={pick} />
        <Button variant="outline" icon="📄" title={t('rpi_download_template')} style={{ marginTop: 8 }} onPress={async () => {
          try {
            const uri = writeBase64('products-import-template.xlsx', api.inventory.exportTemplate());
            await shareFile(uri, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'products-import-template.xlsx');
          } catch (err) { showError(err); }
        }} />
      </Card>
      {preview ? (
        <>
          {preview.previousImport ? (
            <Card style={{ borderColor: theme.warning }}><T color={theme.warning}>{t('m.import_already', { date: preview.previousImport.created_at })}</T></Card>
          ) : null}
          {preview.missingRequired && preview.missingRequired.length ? (
            <Card style={{ borderColor: theme.danger }}><T color={theme.danger}>{t('m.import_missing_columns', { cols: preview.missingRequired.join(', ') })}</T></Card>
          ) : null}
          <Card>
            <Row wrap gap={6}>
              <Badge text={`${t('m.rows')}: ${s.total}`} />
              <Badge text={`✓ ${s.valid || 0}`} color={theme.success} />
              <Badge text={`⚠ ${s.warning || 0}`} color={theme.warning} />
              <Badge text={`${t('m.existing')}: ${s.existing || 0}`} color={theme.info} />
              <Badge text={`✕ ${s.error || 0}`} color={theme.danger} />
            </Row>
          </Card>
          <Segmented value={filter} onChange={setFilter} options={[{ value: 'problems', label: t('m.problems_only') }, { value: 'all', label: t('m.all') }]} />
          {shown.slice(0, 300).map((r) => (
            <Card key={r.row} style={{ borderColor: r.status === 'error' ? theme.danger : theme.border }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T style={{ fontWeight: '700', flex: 1 }} numberOfLines={1}>{t('m.row')} {r.row} · {r.values.name_ar || '—'}</T>
                <Segmented style={{ marginBottom: 0 }} value={r.status === 'error' ? 'skip' : actions[r.row]}
                  onChange={(v) => r.status !== 'error' && setActions({ ...actions, [r.row]: v })}
                  options={[{ value: 'import', label: t('m.import') }, { value: 'skip', label: t('m.skip') }]} />
              </Row>
              {r.errors.map((e, i) => (
                <View key={`e${i}`} style={{ marginTop: 6 }}>
                  <T color={theme.danger}>{cellMsg({ ...e, row: r.row })}</T>
                  {editing && editing.row === r.row && editing.field === e.field ? (
                    <Row>
                      <Input value={editing.value} onChangeText={(v) => setEditing({ ...editing, value: v })} style={{ flex: 1, marginBottom: 0 }} autoFocus />
                      <Button small title={t('m.ok')} onPress={() => {
                        const next = rows.map((x) => (x.row === r.row ? { ...x, values: { ...x.values, [e.field]: editing.value } } : x));
                        setEditing(null);
                        setActions({ ...actions, [r.row]: 'import' });
                        revalidate(next);
                      }} />
                    </Row>
                  ) : <Button small variant="outline" title={t('m.fix')} onPress={() => setEditing({ row: r.row, field: e.field, value: String(r.values[e.field] ?? '') })} />}
                </View>
              ))}
              {r.warnings.map((w, i) => <T key={`w${i}`} color={theme.warning} style={{ marginTop: 4 }}>{cellMsg({ ...w, row: r.row })}</T>)}
            </Card>
          ))}
          <Button big title={t('m.import_now')} onPress={commit} disabled={!rows.some((r) => actions[r.row] === 'import' && r.status !== 'error')} />
        </>
      ) : null}
    </Screen>
  );
}
