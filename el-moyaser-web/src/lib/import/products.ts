// =============================================================================
// Product import from Excel — ported from the desktop productImportService.
// Pure functions: the page parses the workbook with SheetJS, validates here (per-cell
// codes with the exact Excel column + row), the user fixes or skips rows, then the
// database function products_import re-checks and applies the chosen rows.
// =============================================================================

export const FIELDS: { key: string; required?: boolean; aliases: string[] }[] = [
  { key: 'barcode', aliases: ['code barre', 'code barres', 'codebarre', 'ean', 'sku', 'reference', 'ref', 'الباركود', 'الرمز'] },
  { key: 'name_ar', required: true, aliases: ['name', 'product', 'product name', 'produit', 'nom', 'designation', 'nom ar', 'اسم المنتج', 'المنتج', 'الاسم', 'الاسم بالعربية'] },
  { key: 'name_fr', aliases: ['nom fr', 'nom francais', 'french name', 'الاسم بالفرنسية'] },
  { key: 'name_en', aliases: ['name en', 'english name', 'nom anglais', 'الاسم بالإنجليزية'] },
  { key: 'category', aliases: ['categorie', 'famille', 'الفئة', 'الصنف'] },
  { key: 'supplier', aliases: ['fournisseur', 'المورد'] },
  { key: 'purchase_price', aliases: ['cost', 'buy price', 'prix achat', 'prix d achat', 'سعر الشراء'] },
  { key: 'selling_price', aliases: ['price', 'sale price', 'prix vente', 'prix de vente', 'prix', 'سعر البيع'] },
  { key: 'quantity', aliases: ['qty', 'stock', 'quantite', 'qte', 'الكمية'] },
  { key: 'min_quantity', aliases: ['min', 'minimum', 'stock min', 'stock minimum', 'الحد الأدنى', 'الحد الادنى'] },
  { key: 'unit', aliases: ['unite', 'الوحدة'] },
  { key: 'pieces_per_carton', aliases: ['pieces per carton', 'pcs carton', 'pieces par carton', 'قطع في الكرتونة'] },
  { key: 'expiry_date', aliases: ['expiry', 'expiration', 'date expiration', 'peremption', 'date peremption', 'تاريخ الانتهاء', 'تاريخ الصلاحية'] },
  { key: 'is_spare_part', aliases: ['spare part', 'piece detachee', 'قطعة غيار'] },
  { key: 'is_used', aliases: ['used', 'occasion', 'مستعمل'] },
  { key: 'description', aliases: ['desc', 'الوصف'] }
];
export const FIELD_KEYS = FIELDS.map((f) => f.key);

export function normHeader(h: unknown): string {
  return String(h ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[*()[\]:°'’]/g, ' ').replace(/[_\-./\\]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const LOOKUP = (() => {
  const m = new Map<string, string>();
  for (const f of FIELDS) { m.set(normHeader(f.key), f.key); f.aliases.forEach((a) => m.set(normHeader(a), f.key)); }
  return m;
})();

export function colLetter(index: number): string {
  let s = '';
  let n = index + 1;
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function cellToString(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : iso(v);
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  if (typeof v === 'boolean') return v ? '1' : '0';
  return String(v).trim();
}

export function parseDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  let y: number, m: number, d: number;
  let mt = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/);
  if (mt) { y = +mt[1]; m = +mt[2]; d = +mt[3]; }
  else if ((mt = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[ T].*)?$/))) { d = +mt[1]; m = +mt[2]; y = +mt[3]; }
  else if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial < 20000 || serial > 80000) throw new Error('date');
    const dt = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
    y = dt.getUTCFullYear(); m = dt.getUTCMonth() + 1; d = dt.getUTCDate();
  } else throw new Error('date');
  const dt = new Date(y, m - 1, d);
  if (Number.isNaN(dt.getTime()) || dt.getMonth() !== m - 1 || dt.getDate() !== d || y < 1990 || y > 2100) throw new Error('date');
  return iso(dt);
}

export function parseNumber(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  s = s.replace(/(د\.?ج|dzd|da|dinars?)/gi, '').replace(/[\s  ]/g, '');
  if (s.includes(',') && !s.includes('.')) s = s.replace(',', '.'); else s = s.replace(/,/g, '');
  const n = Number(s);
  if (!Number.isFinite(n) || n > 1e9) throw new Error('number_invalid');
  if (n < 0) throw new Error('negative');
  return n;
}

export function parseInteger(raw: string): number | null {
  const n = parseNumber(raw);
  if (n === null) return null;
  if (!Number.isInteger(n)) throw new Error('integer_invalid');
  return n;
}

const TRUE = ['1', 'yes', 'y', 'true', 'x', 'oui', 'o', 'vrai', 'نعم'];
const FALSE = ['0', 'no', 'n', 'false', 'non', 'faux', 'لا'];
export function parseBool(raw: string): boolean | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (TRUE.includes(s)) return true;
  if (FALSE.includes(s)) return false;
  throw new Error('bool_invalid');
}

export interface Column { key: string; header: string; col: string; index: number }
export interface RawRow { row: number; values: Record<string, string> }
export interface Sheet { columns: Column[]; unknownHeaders: { header: string; col: string }[]; rows: RawRow[]; missingRequired: string[] }

/** grid = rows of cells (SheetJS sheet_to_json with header:1). Header = first of 10 rows with ≥ 2 known columns. */
export function readGrid(grid: unknown[][]): Sheet {
  let headerIdx = -1;
  for (let i = 0; i < Math.min(grid.length, 10); i++) {
    if ((grid[i] ?? []).filter((h) => LOOKUP.has(normHeader(h))).length >= 2) { headerIdx = i; break; }
  }
  if (headerIdx < 0) throw new Error('no_header');
  const columns: Column[] = [];
  const unknownHeaders: { header: string; col: string }[] = [];
  const used = new Set<string>();
  (grid[headerIdx] ?? []).forEach((h, i) => {
    if (h === null || h === undefined || String(h).trim() === '') return;
    const key = LOOKUP.get(normHeader(h));
    if (key && !used.has(key)) { used.add(key); columns.push({ key, header: String(h).trim(), col: colLetter(i), index: i }); }
    else unknownHeaders.push({ header: String(h).trim(), col: colLetter(i) });
  });
  const rows: RawRow[] = [];
  for (let i = headerIdx + 1; i < grid.length; i++) {
    const line = grid[i] ?? [];
    const values: Record<string, string> = {};
    let any = false;
    for (const c of columns) { const v = cellToString(line[c.index]); values[c.key] = v; if (v) any = true; }
    if (any) rows.push({ row: i + 1, values });
  }
  const missingRequired = FIELDS.filter((f) => f.required && !columns.some((c) => c.key === f.key)).map((f) => f.key);
  return { columns, unknownHeaders, rows, missingRequired };
}

export interface Issue { field: string | null; col: string | null; code: string; params?: Record<string, string | number> }
export interface Parsed {
  barcode: string | null; name_ar: string | null; name_fr: string | null; name_en: string | null; category: string | null; supplier: string | null;
  purchase_price: number | null; selling_price: number | null; quantity: number | null; min_quantity: number | null; unit: string | null;
  pieces_per_carton: number | null; expiry_date: string | null; is_spare_part: boolean | null; is_used: boolean | null; description: string | null;
}
export type RowStatus = 'valid' | 'warning' | 'existing' | 'duplicate' | 'error';
export interface Checked extends RawRow {
  status: RowStatus; errors: Issue[]; warnings: Issue[]; parsed: Parsed | null;
  existing: { id: number; name: string; quantity: number } | null; duplicateOf: number | null;
}

export interface Catalog {
  byBarcode: Map<string, { id: number; name_ar: string; quantity: number; barcode: string | null }>;
  byName: Map<string, { id: number; name_ar: string; quantity: number; barcode: string | null }>;
  categories: string[];   // lower-cased names in any language
  suppliers: string[];    // lower-cased company / contact names
}

export function validateRows(rows: RawRow[], columns: Column[], catalog: Catalog, today = iso(new Date())): Checked[] {
  const colOf = (f: string) => columns.find((c) => c.key === f)?.col ?? null;
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const v = (k: string) => (r.values[k] ?? '').trim();
    const errors: Issue[] = [];
    const warnings: Issue[] = [];
    const err = (field: string, code: string, params?: Issue['params']) => errors.push({ field, col: colOf(field), code, params });
    const warn = (field: string, code: string, params?: Issue['params']) => warnings.push({ field, col: colOf(field), code, params });
    const p: Parsed = {
      barcode: null, name_ar: v('name_ar') || null, name_fr: v('name_fr') || null, name_en: v('name_en') || null,
      category: v('category') || null, supplier: v('supplier') || null, purchase_price: null, selling_price: null, quantity: null,
      min_quantity: null, unit: v('unit') || null, pieces_per_carton: null, expiry_date: null, is_spare_part: null, is_used: null,
      description: v('description') || null
    };
    if (!p.name_ar) err('name_ar', 'required');
    if (v('barcode')) { if (/\s/.test(v('barcode')) || v('barcode').length > 64) err('barcode', 'barcode_invalid'); else p.barcode = v('barcode'); }
    for (const f of ['purchase_price', 'selling_price'] as const) {
      try { const n = parseNumber(v(f)); p[f] = n === null ? null : Math.round(n * 100) / 100; } catch (e) { err(f, (e as Error).message); }
    }
    for (const f of ['quantity', 'min_quantity', 'pieces_per_carton'] as const) {
      try { p[f] = parseInteger(v(f)); } catch (e) { err(f, (e as Error).message); }
    }
    if (p.pieces_per_carton === 0) err('pieces_per_carton', 'integer_invalid');
    if ((p.purchase_price ?? 0) > 0 && (p.selling_price ?? 0) > 0 && p.selling_price! < p.purchase_price!) warn('selling_price', 'selling_below_cost');
    try { p.expiry_date = parseDate(v('expiry_date')); } catch { err('expiry_date', 'date_invalid'); }
    if (p.expiry_date && p.expiry_date < today) warn('expiry_date', 'expired_date');
    for (const f of ['is_spare_part', 'is_used'] as const) {
      try { p[f] = parseBool(v(f)); } catch (e) { err(f, (e as Error).message); }
    }
    if (p.category && !catalog.categories.includes(p.category.toLowerCase())) warn('category', 'category_not_found');
    if (p.supplier && !catalog.suppliers.includes(p.supplier.toLowerCase())) warn('supplier', 'supplier_not_found');

    let duplicateOf: number | null = null;
    const key = p.barcode ? `b:${p.barcode}` : p.name_ar ? `n:${p.name_ar.toLowerCase()}` : null;
    if (key) { if (seen.has(key)) duplicateOf = seen.get(key)!; else seen.set(key, r.row); }

    let existing: Checked['existing'] = null;
    if (p.name_ar && !errors.some((e) => e.field === 'barcode')) {
      let prod = p.barcode ? catalog.byBarcode.get(p.barcode) : undefined;
      if (!prod) {
        prod = catalog.byName.get(p.name_ar.toLowerCase());
        if (prod && p.barcode && prod.barcode && prod.barcode !== p.barcode) warn('barcode', 'matched_by_name', { barcode: prod.barcode });
      }
      if (prod) existing = { id: prod.id, name: prod.name_ar, quantity: prod.quantity };
    }
    const status: RowStatus = errors.length ? 'error' : duplicateOf ? 'duplicate' : existing ? 'existing' : warnings.length ? 'warning' : 'valid';
    return { ...r, status, errors, warnings, parsed: errors.length ? null : p, existing, duplicateOf };
  });
}

/** SHA-1 of the file, used to warn when the same file is imported twice */
export async function fileHash(buf: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', buf);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const TEMPLATE_SAMPLE = [
  { barcode: '6281000100010', name_ar: 'شاشة iPhone 13 أصلية', name_fr: 'Écran iPhone 13 original', name_en: 'iPhone 13 screen original', category: 'شاشات', supplier: '', purchase_price: 12000, selling_price: 16000, quantity: 10, min_quantity: 2, unit: 'قطعة', pieces_per_carton: 1, expiry_date: '', is_spare_part: 'yes', is_used: 'no', description: '' },
  { barcode: '6281000100027', name_ar: 'شاحن سريع 25W', name_fr: 'Chargeur rapide 25W', name_en: 'Fast charger 25W', category: 'شواحن', supplier: '', purchase_price: 900, selling_price: 1500, quantity: 40, min_quantity: 5, unit: 'قطعة', pieces_per_carton: 20, expiry_date: '', is_spare_part: 'no', is_used: 'no', description: '' }
];
