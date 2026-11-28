// Inventory — same as the desktop: filters (all / available / low / out / expiring / expired),
// search by name, barcode or supplier, category and supplier filters, status badges, expired-stock
// alert with cost value, quick actions per product (add stock, write off as loss, barcode label,
// edit, delete), and the tools: invoice / QR, movements, Excel import, categories, new product.
import React, { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '../../state';
import { Screen, Card, T, Row, SearchBar, Segmented, Button, Badge, fmtMoney, Empty, ScannerModal, PickerModal, confirm, notify, showError } from '../../ui';
import { api } from '../../services/api';
import { getLanguage, trData } from '../../i18n';
import { AddStockDialog, WriteOffDialog, BarcodeLabelDialog, CategoriesDialog } from '../../components/InventoryDialogs';

export const productName = (p) => (getLanguage() === 'fr' && p.name_fr) || (getLanguage() === 'en' && p.name_en) || p.name_ar;
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function Inventory() {
  const { t, theme, currency, settings } = useApp();
  const router = useRouter();
  const params = useLocalSearchParams();
  const [filter, setFilter] = useState(params.filter || 'all');
  const [q, setQ] = useState('');
  const [all, setAll] = useState([]);
  const [cats, setCats] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [cat, setCat] = useState(null);
  const [supplier, setSupplier] = useState(null);
  const [pickSupplier, setPickSupplier] = useState(false);
  const [scan, setScan] = useState(false);
  const [limit, setLimit] = useState(100);
  const [addStock, setAddStock] = useState(null);
  const [writeOff, setWriteOff] = useState(null);
  const [label, setLabel] = useState(null);
  const [showCats, setShowCats] = useState(false);
  const [dates, setDates] = useState({ today: '', soon: '' });

  const load = useCallback(() => {
    setAll(api.inventory.getProducts({}) || []);
    setCats(api.inventory.getCategories() || []);
    setSuppliers(api.debt.getSuppliers({}) || []);
    setDates({ today: localDate(), soon: localDate(new Date(Date.now() + (parseInt(settings.expiring_days_threshold, 10) || 30) * 86400000)) });
  }, [settings.expiring_days_threshold]);
  useFocusEffect(load);

  const { today, soon } = dates;
  const exp = (p) => (p.expiry_date ? String(p.expiry_date).slice(0, 10) : null);

  const list = useMemo(() => {
    let l = all;
    if (filter === 'available') l = l.filter((p) => p.quantity > p.min_quantity);
    else if (filter === 'low') l = l.filter((p) => p.quantity > 0 && p.quantity <= p.min_quantity);
    else if (filter === 'out') l = l.filter((p) => p.quantity <= 0);
    else if (filter === 'expired') l = l.filter((p) => exp(p) && exp(p) <= today);
    else if (filter === 'expiring') l = l.filter((p) => exp(p) && exp(p) <= soon && exp(p) > today);
    const s = q.trim().toLowerCase();
    if (s) l = l.filter((p) => [p.name_ar, p.name_fr, p.name_en, p.barcode, p.supplier_name].some((v) => String(v || '').toLowerCase().includes(s)));
    if (cat) l = l.filter((p) => p.category_id === cat);
    if (supplier) l = l.filter((p) => p.supplier_id === supplier.id);
    return l;
  }, [all, filter, q, cat, supplier, today, soon]);

  const expiredStock = filter === 'expired' ? list.filter((p) => p.quantity > 0) : [];
  const expiredQty = expiredStock.reduce((s, p) => s + (p.quantity || 0), 0);
  const expiredCost = expiredStock.reduce((s, p) => s + (p.quantity || 0) * (p.purchase_price || 0), 0);

  function badge(p) {
    if (exp(p) && exp(p) <= today) return <Badge text={t('status_expired')} color={theme.danger} />;
    if (p.quantity <= 0) return <Badge text={t('status_out_of_stock')} color={theme.danger} />;
    if (p.quantity <= p.min_quantity) return <Badge text={t('status_low')} color={theme.warning} />;
    return <Badge text={t('status_available')} color={theme.success} />;
  }

  function remove(p) {
    confirm(t('confirmDelete'), () => {
      try {
        const res = api.inventory.deleteProduct({ id: p.id });
        notify(res && res.deactivated ? t('inv_this_product_has_movements_so_it') : t('product_deleted'));
        load();
      } catch (err) { showError(err); }
    });
  }

  const catLabel = (c) => `${c.icon || ''} ${productName(c)}`.trim();

  return (
    <Screen title={t('inventory_title')} onRefresh={load} headerRight={() => <Button small title={`+ ${t('add_product')}`} onPress={() => router.push('/inventory/new')} />}>
      <Row wrap gap={6} style={{ marginBottom: 10 }}>
        <Button small variant="secondary" icon="📷" title={t('scan_invoice_qr')} onPress={() => router.push('/inventory/invoice')} />
        <Button small variant="secondary" icon="📋" title={t('movements_title')} onPress={() => router.push('/inventory/movements')} />
        <Button small variant="secondary" icon="📥" title={t('rpi_import_btn')} onPress={() => router.push('/inventory/import')} />
        <Button small variant="secondary" icon="📁" title={t('categories')} onPress={() => setShowCats(true)} />
      </Row>

      <Segmented value={filter} onChange={(v) => { setFilter(v); setLimit(100); }} options={[
        ['all', 'filter_all'], ['available', 'filter_available'], ['low', 'filter_low'], ['out', 'filter_out'], ['expiring', 'filter_expiring_soon'], ['expired', 'filter_expired']
      ].map(([value, key]) => ({ value, label: t(key) }))} />

      <SearchBar value={q} onChangeText={setQ} placeholder={t('search_inventory_placeholder')} onScan={() => setScan(true)} />

      {cats.length ? <Segmented value={cat} onChange={setCat} options={[{ value: null, label: t('category_filter_all') }, ...cats.map((c) => ({ value: c.id, label: catLabel(c) }))]} /> : null}
      <Row style={{ marginBottom: 10 }}>
        <Button small variant={supplier ? 'primary' : 'secondary'} icon="🚚" title={supplier ? (supplier.company_name || supplier.name) : t('supplier_filter_all')} onPress={() => setPickSupplier(true)} />
        {supplier ? <Button small variant="secondary" title="✕" onPress={() => setSupplier(null)} /> : null}
      </Row>

      {expiredQty > 0 ? (
        <Card style={{ backgroundColor: `${theme.danger}12`, borderColor: `${theme.danger}55` }}>
          <T style={{ fontWeight: '700' }} color={theme.danger}>⚠️ {t('alert_expired_stock_title')}</T>
          <T>{t('inv_in_stock')} {expiredQty} {t('inv_piece_s_cost_value')} {fmtMoney(expiredCost, currency)}.</T>
          <T variant="small">{t('alert_expired_stock_hint')}</T>
        </Card>
      ) : null}

      {list.length === 0 ? <Empty text={t('noData')} /> : list.slice(0, limit).map((p) => {
        const expiredWithStock = exp(p) && exp(p) <= today && p.quantity > 0;
        const catObj = cats.find((c) => c.id === p.category_id);
        return (
          <Card key={p.id} onPress={() => router.push(`/inventory/${p.id}`)} style={{ padding: 12 }}>
            <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <T style={{ fontWeight: '700' }} numberOfLines={2}>{productName(p)}</T>
                <T variant="small">{p.barcode || '—'}{catObj ? ` · ${catLabel(catObj)}` : ''}{p.expiry_date ? ` · ${t('expiry_date')}: ${exp(p)}` : ''}</T>
                {p.supplier_name ? <T variant="small" color={theme.primary} style={{ fontWeight: '700' }}>🚚 {p.supplier_name}</T> : null}
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <T style={{ fontWeight: '800' }} color={theme.success}>{fmtMoney(p.selling_price, currency)}</T>
                <T variant="small">{fmtMoney(p.purchase_price, currency)}</T>
              </View>
            </Row>
            <Row wrap gap={6} style={{ marginTop: 6 }}>
              <T style={{ fontWeight: '700' }} color={p.quantity <= p.min_quantity ? theme.warning : theme.text}>{p.quantity} {trData(p.unit) || ''}</T>
              {badge(p)}
              {p.is_spare_part ? <Badge text={t('spare_part')} color={theme.info} /> : null}
              {p.is_used ? <Badge text={t('used')} color={theme.warning} /> : null}
            </Row>
            <Row wrap gap={6} style={{ marginTop: 8 }}>
              {expiredWithStock ? <Button small variant="danger" icon="⚠️" title={t('write_off_loss')} onPress={() => setWriteOff(p)} /> : null}
              <Button small variant="success" icon="➕" title={t('inv_add_stock')} onPress={() => setAddStock(p)} />
              <Button small variant="secondary" icon="🏷️" title={t('print_barcode')} onPress={() => setLabel(p)} />
              <Button small variant="secondary" icon="📋" title={t('movements_title')} onPress={() => router.push({ pathname: '/inventory/movements', params: { barcode: p.barcode || p.name_ar } })} />
              <Button small variant="danger" icon="🗑️" title="" onPress={() => remove(p)} />
            </Row>
          </Card>
        );
      })}
      {list.length > limit ? <Button variant="outline" title={`${t('m.show_more')} (${list.length - limit})`} onPress={() => setLimit(limit + 100)} /> : null}
      <T variant="muted" style={{ textAlign: 'center', marginTop: 8 }}>{t('inv_total')} {list.length} {t('inv_product_s')}</T>

      <ScannerModal visible={scan} onClose={() => setScan(false)} onScanned={(code) => {
        setScan(false);
        const p = api.inventory.searchByBarcode({ barcode: code });
        if (p) router.push(`/inventory/${p.id}`);
        else router.push({ pathname: '/inventory/new', params: { barcode: code } });
      }} />
      <PickerModal visible={pickSupplier} title={t('th_supplier')} items={suppliers} renderLabel={(s) => s.company_name || s.name || ''} renderSub={(s) => s.phone || ''}
        onClose={() => setPickSupplier(false)} onPick={(s) => { setSupplier(s); setPickSupplier(false); }} />
      {addStock ? <AddStockDialog product={addStock} onClose={() => setAddStock(null)} onDone={load} /> : null}
      {writeOff ? <WriteOffDialog product={writeOff} onClose={() => setWriteOff(null)} onDone={load} /> : null}
      {label ? <BarcodeLabelDialog product={label} onClose={() => setLabel(null)} /> : null}
      <CategoriesDialog visible={showCats} onClose={() => setShowCats(false)} onChanged={load} />
    </Screen>
  );
}
