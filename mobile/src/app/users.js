// Users (manager only) — same as the desktop: list with role, access summary, status, last login;
// add / edit (username 3-32 letters/digits/_ . -, full name, role, active, screens by group with the
// sensitive ones marked, presets all / cashier / technician / none, at least one screen); change a
// password (min 6, confirmed); delete. Safety rules: you can't deactivate or demote yourself, there
// is always one active manager, the main "admin" account can't be deleted.
import React, { useCallback, useState } from 'react';
import { Switch, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useApp } from '../state';
import { Screen, Card, T, Row, Button, Input, Segmented, Badge, Dialog, fmtDate, showError, notify, confirm, Empty } from '../ui';
import { api } from '../services/api';

const USERNAME_RE = /^[\p{L}\p{N}_.-]{3,32}$/u;
const MIN_PASSWORD = 6;
const GROUPS = [
  ['perm_g_sales', ['pos', 'customers', 'debts', 'exchanges']],
  ['perm_g_workshop', ['repairs']],
  ['perm_g_stock', ['inventory', 'inventory_movements', 'suppliers']],
  ['perm_g_money', ['cash', 'reports', 'zakat']],
  ['perm_g_system', ['dashboard', 'settings', 'backup']]
];
const ALL = GROUPS.flatMap(([, p]) => p);
const SENSITIVE = ['reports', 'cash', 'settings', 'backup'];
const PRESETS = {
  all: ALL,
  cashier: ['dashboard', 'pos', 'customers', 'debts', 'exchanges', 'cash'],
  technician: ['dashboard', 'repairs', 'customers', 'inventory'],
  none: []
};

export default function Users() {
  const { t, theme, user } = useApp();
  const [list, setList] = useState([]);
  const [edit, setEdit] = useState(null);
  const [pw, setPw] = useState(null);
  const load = useCallback(() => setList(api.auth.getUsers() || []), []);
  useFocusEffect(load);

  if (user.role !== 'admin') return <Screen title={t('users_title')}><Empty text={t('m.manager_only')} /></Screen>;

  const isSelf = (u) => Number(u.id) === Number(user.id);
  const activeAdminsExcept = (id) => list.filter((u) => u.role === 'admin' && Number(u.is_active) === 1 && Number(u.id) !== Number(id)).length;
  const canDelete = (u) => !isSelf(u) && u.username !== 'admin' && !(u.role === 'admin' && Number(u.is_active) === 1 && activeAdminsExcept(u.id) === 0);
  const pagesOf = (u) => (Array.isArray(u.permissions) ? u.permissions : ALL);
  const roleColor = (r) => (r === 'admin' ? theme.primary : r === 'technician' ? theme.warning : theme.info);

  function save() {
    const username = edit.username.trim();
    const fullName = edit.full_name.trim();
    if (!USERNAME_RE.test(username)) return notify(t('usr_username_must_be_3_to_32'));
    if (!fullName) return notify(t('usr_enter_the_full_name'));
    const permissions = edit.role === 'admin' ? null : edit.permissions;
    if (permissions && !permissions.length) return notify(t('perm_need_one'));
    try {
      if (edit.id) {
        const current = list.find((u) => u.id === edit.id);
        if (current && isSelf(current) && (edit.role !== current.role || !edit.is_active)) return notify(t('usr_you_cant_deactivate_your_own_account'));
        const wasActiveAdmin = current && current.role === 'admin' && Number(current.is_active) === 1;
        if (wasActiveAdmin && !(edit.role === 'admin' && edit.is_active) && activeAdminsExcept(edit.id) === 0) return notify(t('usr_at_least_one_active_admin_must'));
        api.auth.updateUser({ id: edit.id, username, full_name: fullName, role: edit.role, is_active: edit.is_active ? 1 : 0, permissions });
        notify(t('usr_user_updated'));
      } else {
        if ((edit.password || '').length < MIN_PASSWORD) return notify(t('usr_the_password_must_be_at_least', [MIN_PASSWORD]));
        if (edit.password !== edit.confirm) return notify(t('usr_the_passwords_dont_match'));
        api.auth.createUser({ username, full_name: fullName, password: edit.password, role: edit.role, permissions });
        notify(t('usr_user_added'));
      }
      setEdit(null);
      load();
    } catch (err) { showError(err); }
  }

  function savePassword() {
    if (pw.password.length < MIN_PASSWORD) return notify(t('usr_the_password_must_be_at_least', [MIN_PASSWORD]));
    if (pw.password !== pw.confirm) return notify(t('usr_the_passwords_dont_match'));
    try { api.auth.updateUser({ id: pw.user.id, password: pw.password }); notify(t('usr_password_changed')); setPw(null); } catch (err) { showError(err); }
  }

  function remove(u) {
    if (!canDelete(u)) return notify(t('usr_this_user_cant_be_deleted'));
    confirm(`${t('usr_delete_the_user')} "${u.username}"${t('sup_question_mark')}`, () => {
      try { api.auth.deleteUser({ id: u.id }); notify(t('usr_user_deleted')); load(); } catch (err) { showError(err); }
    });
  }

  const toggle = (p) => setEdit({ ...edit, permissions: edit.permissions.includes(p) ? edit.permissions.filter((x) => x !== p) : [...edit.permissions, p] });
  const onRole = (role) => setEdit({ ...edit, role, permissions: role === 'cashier' ? [...PRESETS.cashier] : role === 'technician' ? [...PRESETS.technician] : edit.permissions });

  return (
    <Screen title={t('users_title')} onRefresh={load} headerRight={() => (
      <Button small title={`+ ${t('add_user')}`} onPress={() => setEdit({ full_name: '', username: '', password: '', confirm: '', role: 'cashier', is_active: true, permissions: [...PRESETS.cashier] })} />
    )}>
      {list.map((u) => (
        <Card key={u.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T style={{ fontWeight: '700' }}>{u.full_name}{isSelf(u) ? ` (${t('usr_you')})` : ''}</T>
              <T variant="small">@{u.username} · {t('last_login')}: {u.last_login ? fmtDate(u.last_login) : t('never_logged_in')}</T>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <Badge text={t(`role_${u.role}`)} color={roleColor(u.role)} />
              <Badge text={Number(u.is_active) ? t('status_active') : t('status_inactive')} color={Number(u.is_active) ? theme.success : theme.danger} />
            </View>
          </Row>
          <T variant="small" style={{ marginTop: 4 }}>{u.role === 'admin' ? t('perm_full_admin') : t('perm_count', { n: pagesOf(u).length, total: ALL.length })}</T>
          <Row wrap gap={6} style={{ marginTop: 8 }}>
            <Button small variant="secondary" icon="✏️" title={t('edit')} onPress={() => setEdit({ ...u, is_active: !!Number(u.is_active), permissions: [...pagesOf(u)] })} />
            <Button small variant="secondary" icon="🔑" title={t('change_password')} onPress={() => setPw({ user: u, password: '', confirm: '' })} />
            {canDelete(u) ? <Button small variant="danger" icon="🗑️" title={t('delete')} onPress={() => remove(u)} /> : null}
          </Row>
        </Card>
      ))}

      <Dialog visible={!!edit} onClose={() => setEdit(null)} title={edit && edit.id ? `${t('edit')} — ${edit.username}` : t('add_user')} footer={(
        <Row><Button title={t('cancel')} variant="secondary" style={{ flex: 1 }} onPress={() => setEdit(null)} /><Button title={t('save')} style={{ flex: 1 }} onPress={save} /></Row>
      )}>
        {edit ? (
          <View>
            <Input label={`${t('username')} *`} value={edit.username} onChangeText={(v) => setEdit({ ...edit, username: v })} autoCapitalize="none" maxLength={32} />
            <Input label={`${t('full_name')} *`} value={edit.full_name} onChangeText={(v) => setEdit({ ...edit, full_name: v })} />
            {!edit.id ? (
              <Row>
                <Input label={`${t('password')} *`} value={edit.password} onChangeText={(v) => setEdit({ ...edit, password: v })} secureTextEntry style={{ flex: 1 }} />
                <Input label={`${t('confirm_password')} *`} value={edit.confirm} onChangeText={(v) => setEdit({ ...edit, confirm: v })} secureTextEntry style={{ flex: 1 }} />
              </Row>
            ) : null}
            <T variant="muted" style={{ marginBottom: 4 }}>{t('role')}</T>
            <Segmented value={edit.role} onChange={onRole} options={['admin', 'cashier', 'technician'].map((r) => ({ value: r, label: t(`role_${r}`) }))} />
            {edit.id ? (
              <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <T>{t('status_active')}</T>
                <Switch value={!!edit.is_active} onValueChange={(v) => setEdit({ ...edit, is_active: v })} />
              </Row>
            ) : null}
            {edit.role === 'admin' ? <T variant="muted">{t('perm_admin_note')}</T> : (
              <View>
                <Row style={{ justifyContent: 'space-between' }}>
                  <T variant="h2">{t('perm_title')}</T>
                  <T variant="small">{t('perm_count', { n: edit.permissions.length, total: ALL.length })}</T>
                </Row>
                <T variant="small" style={{ marginBottom: 6 }}>{t('perm_hint')}</T>
                <Row wrap gap={6} style={{ marginBottom: 8 }}>
                  {['all', 'cashier', 'technician', 'none'].map((p) => (
                    <Button key={p} small variant="secondary" title={t(`perm_preset_${p}`)} onPress={() => setEdit({ ...edit, permissions: [...PRESETS[p]] })} />
                  ))}
                </Row>
                {GROUPS.map(([g, pages]) => (
                  <View key={g} style={{ marginBottom: 6 }}>
                    <T style={{ fontWeight: '700', marginTop: 4 }}>{t(g)}</T>
                    {pages.map((p) => (
                      <Row key={p} style={{ justifyContent: 'space-between', paddingVertical: 4 }}>
                        <T>{t(`nav_${p}`)}{SENSITIVE.includes(p) ? ` ⚠️ ${t('perm_sensitive')}` : ''}</T>
                        <Switch value={edit.permissions.includes(p)} onValueChange={() => toggle(p)} />
                      </Row>
                    ))}
                  </View>
                ))}
                <T variant="small">🔒 {t('perm_users_locked')}</T>
              </View>
            )}
          </View>
        ) : null}
      </Dialog>

      <Dialog visible={!!pw} onClose={() => setPw(null)} title={pw ? t('usr_change_password_for', [pw.user.username]) : ''} footer={(
        <Row><Button title={t('cancel')} variant="secondary" style={{ flex: 1 }} onPress={() => setPw(null)} /><Button title={t('usr_update_password')} style={{ flex: 1.3 }} onPress={savePassword} /></Row>
      )}>
        {pw ? (
          <View>
            <Input label={`${t('usr_new_password')} * (${t('usr_at_least_characters', [MIN_PASSWORD])})`} value={pw.password} onChangeText={(v) => setPw({ ...pw, password: v })} secureTextEntry />
            <Input label={`${t('confirm_password')} *`} value={pw.confirm} onChangeText={(v) => setPw({ ...pw, confirm: v })} secureTextEntry />
          </View>
        ) : null}
      </Dialog>
    </Screen>
  );
}
