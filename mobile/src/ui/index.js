// Small UI kit used by every screen. RTL is automatic: React Native mirrors
// rows and start/end alignment when the interface is in Arabic.
import React, { useState } from 'react';
import {
  View, Text, TextInput, Pressable, ScrollView, FlatList, Modal, Alert, Platform, ToastAndroid,
  RefreshControl, ActivityIndicator, StyleSheet
} from 'react-native';
import { Stack } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useApp } from '../state';
import { t, trMessage } from '../i18n';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
export function fmtMoney(n, currency) {
  const v = Number(n) || 0;
  const s = v.toLocaleString('fr-DZ', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return currency ? `${s} ${currency}` : s;
}

export function fmtDate(value, withTime = true) {
  if (!value) return '—';
  let s = String(value);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) s = s.replace(' ', 'T') + 'Z'; // SQLite UTC timestamps
  const d = new Date(s);
  if (isNaN(d)) return String(value);
  return withTime
    ? `${d.toLocaleDateString('fr-FR')} ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
    : d.toLocaleDateString('fr-FR');
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Every deletion asks first. */
export function confirm(message, onYes, { destructive = true, title } = {}) {
  Alert.alert(title || t('m.confirm_title'), message, [
    { text: t('m.cancel'), style: 'cancel' },
    { text: destructive ? t('m.delete') : t('m.ok'), style: destructive ? 'destructive' : 'default', onPress: onYes }
  ]);
}

export function showError(err) {
  Alert.alert(t('m.error'), trMessage(err && err.message ? err.message : err));
}

export function notify(message) {
  if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.SHORT);
  else Alert.alert('', message);
}

/** Run a controller call; show its error in the interface language. Returns the result or null. */
export function attempt(fn) {
  try {
    return fn();
  } catch (err) {
    showError(err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------
export function Screen({ title, children, scroll = true, onRefresh, padded = true, headerRight }) {
  const { theme } = useApp();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = onRefresh ? async () => { setRefreshing(true); try { await onRefresh(); } finally { setRefreshing(false); } } : undefined;
  const header = <Stack.Screen options={{ title: title || '', headerRight }} />;
  const style = [{ flex: 1, backgroundColor: theme.bg }];
  if (!scroll) return <View style={[style, padded && { padding: 12 }]}>{header}{children}</View>;
  return (
    <View style={style}>
      {header}
      <ScrollView
        contentContainerStyle={[padded && { padding: 12, paddingBottom: 40 }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={refresh ? <RefreshControl refreshing={refreshing} onRefresh={refresh} /> : undefined}
      >
        {children}
      </ScrollView>
    </View>
  );
}

export function Card({ children, style, onPress }) {
  const { theme } = useApp();
  const body = (
    <View style={[{ backgroundColor: theme.surface, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: theme.border }, style]}>
      {children}
    </View>
  );
  return onPress ? <Pressable onPress={onPress}>{body}</Pressable> : body;
}

export function Row({ children, style, gap = 8, wrap = false }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap, flexWrap: wrap ? 'wrap' : 'nowrap' }, style]}>{children}</View>;
}

export function T({ children, variant = 'body', color, style, numberOfLines, selectable }) {
  const { theme } = useApp();
  const v = {
    title: { fontSize: 20, fontWeight: '700' },
    h2: { fontSize: 16, fontWeight: '700' },
    body: { fontSize: 15 },
    muted: { fontSize: 13, color: theme.textMuted },
    small: { fontSize: 12, color: theme.textMuted },
    big: { fontSize: 26, fontWeight: '800' }
  }[variant];
  return (
    <Text numberOfLines={numberOfLines} selectable={selectable} style={[{ color: theme.text, textAlign: 'auto', writingDirection: 'auto' }, v, color && { color }, style]}>
      {children}
    </Text>
  );
}

export function Divider() {
  const { theme } = useApp();
  return <View style={{ height: 1, backgroundColor: theme.border, marginVertical: 10 }} />;
}

export function Loading() {
  const { theme } = useApp();
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.bg }}><ActivityIndicator size="large" color={theme.primary} /></View>;
}

export function Empty({ text }) {
  return <View style={{ padding: 30, alignItems: 'center' }}><T variant="muted">{text || t('m.empty')}</T></View>;
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------
export function Button({ title, onPress, variant = 'primary', disabled, big, style, icon, small }) {
  const { theme } = useApp();
  const colors = {
    primary: [theme.primary, theme.primaryText],
    secondary: [theme.surfaceAlt, theme.text],
    danger: [theme.danger, '#fff'],
    success: [theme.success, '#fff'],
    warning: [theme.warning, '#fff'],
    outline: ['transparent', theme.primary]
  }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={disabled ? undefined : onPress}
      style={({ pressed }) => [{
        backgroundColor: colors[0], borderRadius: 10, paddingVertical: big ? 16 : (small ? 7 : 11),
        paddingHorizontal: small ? 10 : 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6,
        opacity: disabled ? 0.45 : (pressed ? 0.8 : 1),
        borderWidth: variant === 'outline' ? 1.5 : 0, borderColor: theme.primary
      }, style]}
    >
      {icon ? <Text style={{ fontSize: big ? 20 : 16 }}>{icon}</Text> : null}
      <Text style={{ color: colors[1], fontWeight: '700', fontSize: big ? 17 : (small ? 13 : 15) }}>{title}</Text>
    </Pressable>
  );
}

export function Input({ label, style, multiline, ...props }) {
  const { theme } = useApp();
  return (
    <View style={[{ marginBottom: 10 }, style]}>
      {label ? <T variant="muted" style={{ marginBottom: 4 }}>{label}</T> : null}
      <TextInput
        placeholderTextColor={theme.textMuted}
        multiline={multiline}
        style={{
          backgroundColor: theme.surfaceAlt, color: theme.text, borderRadius: 10, borderWidth: 1, borderColor: theme.border,
          paddingHorizontal: 12, paddingVertical: Platform.OS === 'ios' ? 12 : 8, fontSize: 15, textAlign: 'auto',
          minHeight: multiline ? 80 : undefined, textAlignVertical: multiline ? 'top' : 'center'
        }}
        {...props}
      />
    </View>
  );
}

export function NumberInput({ value, onChange, ...props }) {
  return (
    <Input
      keyboardType="decimal-pad"
      value={value === null || value === undefined ? '' : String(value)}
      onChangeText={(s) => onChange(s.replace(',', '.'))}
      {...props}
    />
  );
}

export function Segmented({ options, value, onChange, style }) {
  const { theme } = useApp();
  return (
    <Row wrap style={[{ marginBottom: 10 }, style]} gap={6}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={String(o.value)} onPress={() => onChange(o.value)}
            style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 20, backgroundColor: on ? theme.primary : theme.surfaceAlt, borderWidth: 1, borderColor: on ? theme.primary : theme.border }}>
            <Text style={{ color: on ? theme.primaryText : theme.text, fontWeight: on ? '700' : '500' }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </Row>
  );
}

export function Badge({ text, color }) {
  const { theme } = useApp();
  const c = color || theme.info;
  return (
    <View style={{ backgroundColor: `${c}22`, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, alignSelf: 'flex-start' }}>
      <Text style={{ color: c, fontSize: 12, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

export function Stat({ label, value, color, onPress }) {
  const { theme } = useApp();
  return (
    <Pressable onPress={onPress} style={{ flexGrow: 1, flexBasis: '45%', backgroundColor: theme.surface, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: theme.border }}>
      <T variant="muted">{label}</T>
      <T variant="h2" color={color} style={{ marginTop: 4, fontSize: 19 }}>{value}</T>
    </Pressable>
  );
}

export function ListItem({ title, subtitle, right, onPress, onLongPress, left }) {
  const { theme } = useApp();
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 12,
        backgroundColor: pressed ? theme.surfaceAlt : theme.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: theme.border })}>
      {left}
      <View style={{ flex: 1 }}>
        <T numberOfLines={1} style={{ fontWeight: '600' }}>{title}</T>
        {subtitle ? <T variant="muted" numberOfLines={2}>{subtitle}</T> : null}
      </View>
      {typeof right === 'string' || typeof right === 'number' ? <T style={{ fontWeight: '700' }}>{right}</T> : right}
    </Pressable>
  );
}

export function SearchBar({ value, onChangeText, placeholder, onScan, autoFocus, onSubmit }) {
  const { theme } = useApp();
  return (
    <Row style={{ marginBottom: 10 }}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder || t('m.search')}
        placeholderTextColor={theme.textMuted}
        autoFocus={autoFocus}
        returnKeyType="search"
        onSubmitEditing={onSubmit ? () => onSubmit(value) : undefined}
        style={{ flex: 1, backgroundColor: theme.surface, color: theme.text, borderRadius: 12, borderWidth: 1, borderColor: theme.border, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16, textAlign: 'auto' }}
      />
      {onScan ? <Button title="" icon="📷" onPress={onScan} variant="secondary" /> : null}
    </Row>
  );
}

/** Full-screen list to pick one item (customer, product, category...). */
export function PickerModal({ visible, title, items, onPick, onClose, search = true, renderLabel = (i) => i.label, renderSub }) {
  const { theme } = useApp();
  const [q, setQ] = useState('');
  const shown = search && q ? items.filter((i) => `${renderLabel(i)} ${renderSub ? renderSub(i) : ''}`.toLowerCase().includes(q.toLowerCase())) : items;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: theme.bg, paddingTop: Platform.OS === 'ios' ? 50 : 16, paddingHorizontal: 12 }}>
        <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <T variant="title">{title}</T>
          <Button title={t('m.close')} variant="secondary" small onPress={onClose} />
        </Row>
        {search ? <SearchBar value={q} onChangeText={setQ} /> : null}
        <FlatList
          data={shown}
          keyExtractor={(i, idx) => String(i.id ?? i.value ?? idx)}
          renderItem={({ item }) => <ListItem title={renderLabel(item)} subtitle={renderSub ? renderSub(item) : undefined} onPress={() => { onPick(item); setQ(''); }} />}
          ListEmptyComponent={<Empty />}
          keyboardShouldPersistTaps="handled"
        />
      </View>
    </Modal>
  );
}

/** Camera barcode / QR scanner in a modal. */
export function ScannerModal({ visible, onScanned, onClose, types }) {
  const { theme } = useApp();
  const [permission, requestPermission] = useCameraPermissions();
  const [locked, setLocked] = useState(false);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} onShow={() => setLocked(false)}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {!permission ? null : !permission.granted ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: theme.bg }}>
            <T style={{ marginBottom: 16, textAlign: 'center' }}>{t('m.camera_needed')}</T>
            <Button title={t('m.allow_camera')} onPress={requestPermission} />
          </View>
        ) : visible ? (
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: types || ['ean13', 'ean8', 'code128', 'code39', 'upc_a', 'upc_e', 'qr', 'itf14'] }}
            onBarcodeScanned={locked ? undefined : (res) => { setLocked(true); onScanned(res.data, res.type); }}
          />
        ) : null}
        <View style={{ position: 'absolute', bottom: 40, left: 0, right: 0, alignItems: 'center' }}>
          <Button title={t('m.close')} variant="secondary" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

export function Section({ title, children, right }) {
  return (
    <View style={{ marginBottom: 6 }}>
      <Row style={{ justifyContent: 'space-between', marginBottom: 8, marginTop: 4 }}>
        <T variant="h2">{title}</T>
        {right}
      </Row>
      {children}
    </View>
  );
}

/** Centered pop-up window (the desktop's Modal.open): title, content, optional footer buttons. */
export function Dialog({ visible, onClose, title, children, footer }) {
  const { theme } = useApp();
  return (
    <Modal visible={!!visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 16 }}>
        <View style={{ backgroundColor: theme.surface, borderRadius: 14, maxHeight: '90%', borderWidth: 1, borderColor: theme.border }}>
          <Row style={{ justifyContent: 'space-between', padding: 14, paddingBottom: 6 }}>
            <T variant="h2" style={{ flex: 1 }}>{title}</T>
            <Pressable onPress={onClose} hitSlop={12}><Text style={{ fontSize: 20, color: theme.textMuted }}>✕</Text></Pressable>
          </Row>
          <ScrollView contentContainerStyle={{ padding: 14, paddingTop: 6 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
          {footer ? <View style={{ padding: 14, paddingTop: 0 }}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}
