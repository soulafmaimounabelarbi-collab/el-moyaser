// Sign in with the same accounts as the desktop (synced). Works offline.
import React, { useState } from 'react';
import { useApp } from '../state';
import { Screen, Card, T, Input, Button, Segmented } from '../ui';
import { LANGUAGES, LANGUAGE_LABELS, trMessage } from '../i18n';

export default function Login() {
  const { t, login, sync, lang, setLanguage } = useApp();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  function submit() {
    setError('');
    const res = login(username.trim(), password);
    if (!res || !res.success) setError(trMessage((res && res.message) || 'اسم المستخدم أو كلمة المرور غير صحيحة'));
  }

  return (
    <Screen title={t('m.login_title')}>
      <Segmented value={lang} onChange={setLanguage} options={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }))} />
      <Card>
        <T variant="title" style={{ marginBottom: 4 }}>{(sync && sync.shopName) || t('m.app_name')}</T>
        <T variant="muted" style={{ marginBottom: 14 }}>{t('m.login_hint')}</T>
        <Input label={t('m.username')} value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} />
        <Input label={t('m.password')} value={password} onChangeText={setPassword} secureTextEntry onSubmitEditing={submit} />
        {error ? <T color="#b91c1c" style={{ marginBottom: 10 }}>{error}</T> : null}
        <Button big title={t('m.sign_in')} onPress={submit} disabled={!username || !password} />
      </Card>
    </Screen>
  );
}
