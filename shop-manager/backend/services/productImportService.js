// =============================================
// Inventory - Excel import of products (.xlsx / .xls)
// ---------------------------------------------
// Flow: exportTemplate -> preview(file) -> [user fixes cells / skips rows] -> validate(rows) -> commit(rows)
// Same rules as adding products by hand:
//   - new product          -> created, with an opening-stock movement when quantity > 0
//   - existing product     -> (matched by barcode, then by Arabic name) quantity is ADDED to stock,
//                             prices / expiry / supplier updated when given
// Accidental duplicates: a file already imported is recognised by its fingerprint, and a product
// repeated inside the file is flagged and left out unless the user ticks it.
// Validation results are codes + params (not sentences) so the UI shows them in its own language.
// =============================================
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { getDb } = require('../../database/db');

const FIELDS = [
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
  { key: 'pieces_per_carton', aliases: ['pieces per carton', 'pcs carton', 'pieces par carton', 'قطع في الكرتونة', 'عدد القطع في الكرتونة'] },
  { key: 'expiry_date', aliases: ['expiry', 'expiration', 'date expiration', 'peremption', 'date peremption', 'تاريخ الانتهاء', 'تاريخ الصلاحية'] },
  { key: 'is_spare_part', aliases: ['spare part', 'piece detachee', 'قطعة غيار'] },
  { key: 'is_used', aliases: ['used', 'occasion', 'مستعمل'] },
  { key: 'description', aliases: ['desc', 'الوصف'] }
];
const FIELD_KEYS = FIELDS.map(f => f.key);
const MAX_ROWS = 5000;
const MAX_AMOUNT = 1000000000;

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clean = (v, max) => { const s = String(v ?? '').trim(); return s ? s.slice(0, max) : null; };

function normHeader(h) {
  return String(h ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[*()[\]:°'’]/g, ' ')
    .replace(/[_\-./\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const HEADER_LOOKUP = (() => {
  const map = new Map();
  for (const f of FIELDS) {
    map.set(normHeader(f.key), f.key);
    for (const a of f.aliases) map.set(normHeader(a), f.key);
  }
  return map;
})();

function colLetter(index) {
  let s = '';
  let n = index + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function cellToString(v) {
  if (v === undefined || v === null) return '';
  if (v instanceof Date) return isNaN(v) ? '' : isoDate(v);
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(round2(v));
  if (typeof v === 'boolean') return v ? '1' : '0';
  return String(v).trim();
}

// YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY or an Excel serial -> YYYY-MM-DD; throws on invalid
function parseDate(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  let y, m, d, mt;
  if ((mt = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/))) { y = +mt[1]; m = +mt[2]; d = +mt[3]; }
  else if ((mt = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[ T].*)?$/))) { d = +mt[1]; m = +mt[2]; y = +mt[3]; }
  else if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial < 20000 || serial > 80000) throw new Error('date');
    const dt = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
    y = dt.getUTCFullYear(); m = dt.getUTCMonth() + 1; d = dt.getUTCDate();
  } else throw new Error('date');
  const dt = new Date(y, m - 1, d);
  if (isNaN(dt) || dt.getMonth() !== m - 1 || dt.getDate() !== d || y < 1990 || y > 2100) throw new Error('date');
  return isoDate(dt);
}

function parseNumber(raw) {
  let s = String(raw ?? '').trim();
  if (!s) return null;
  s = s.replace(/(د\.?ج|dzd|da|dinars?)/gi, '').replace(/[\s  ]/g, '');
  if (s.includes(',') && !s.includes('.')) s = s.replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  if (!Number.isFinite(n) || n > MAX_AMOUNT) throw new Error('number_invalid');
  if (n < 0) throw new Error('negative');
  return n;
}

function parseMoney(raw) {
  const n = parseNumber(raw);
  return n === null ? null : round2(n);
}

function parseInteger(raw) {
  const n = parseNumber(raw);
  if (n === null) return null;
  if (!Number.isInteger(n)) throw new Error('integer_invalid');
  return n;
}

const TRUE_WORDS = ['1', 'yes', 'y', 'true', 'x', 'oui', 'o', 'vrai', 'نعم'];
const FALSE_WORDS = ['0', 'no', 'n', 'false', 'non', 'faux', 'لا'];
function parseBool(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (TRUE_WORDS.includes(s)) return 1;
  if (FALSE_WORDS.includes(s)) return 0;
  throw new Error('bool_invalid');
}

// The phone sends the file's bytes (base64) instead of a path; both give the same hash,
// so importing the same file twice is detected on every device.
function fileBytes(d) {
  return d.fileBase64 ? Buffer.from(d.fileBase64, 'base64') : fs.readFileSync(d.filePath);
}

function fileHash(d) {
  return crypto.createHash('sha1').update(fileBytes(d)).digest('hex');
}

// ---------------------------------------------
// Reading the file
// ---------------------------------------------
function readSheet(d) {
  const name = d.fileName || d.filePath;
  if (!name || (!d.filePath && !d.fileBase64)) throw new Error('لم يتم اختيار ملف');
  const ext = path.extname(name).toLowerCase();
  if (!['.xlsx', '.xls'].includes(ext)) throw new Error('صيغة الملف غير مدعومة، استخدم .xlsx أو .xls');

  const xlsx = require('xlsx');
  const wb = d.fileBase64
    ? xlsx.read(d.fileBase64, { type: 'base64', cellDates: true })
    : xlsx.readFile(d.filePath, { cellDates: true });
  const sheetName = wb.SheetNames.find(n => /product|produit|article|منتج|مخزون|stock/i.test(n)) || wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  if (!sheet) throw new Error('الملف لا يحتوي على أي ورقة');
  const grid = xlsx.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null, blankrows: true });

  // Header = first row (of the first 10) mapping at least two known columns; allows a title row above it
  let headerIdx = -1;
  for (let i = 0; i < Math.min(grid.length, 10); i++) {
    const hits = (grid[i] || []).filter(h => HEADER_LOOKUP.has(normHeader(h))).length;
    if (hits >= 2) { headerIdx = i; break; }
  }
  if (headerIdx < 0) throw new Error('لم يتم العثور على صف العناوين. استخدم قالب الاستيراد');

  const columns = [];
  const unknownHeaders = [];
  const used = new Set();
  (grid[headerIdx] || []).forEach((h, i) => {
    if (h === null || String(h).trim() === '') return;
    const key = HEADER_LOOKUP.get(normHeader(h));
    if (key && !used.has(key)) {
      used.add(key);
      columns.push({ key, header: String(h).trim(), col: colLetter(i), index: i });
    } else {
      unknownHeaders.push({ header: String(h).trim(), col: colLetter(i) });
    }
  });

  const rows = [];
  for (let i = headerIdx + 1; i < grid.length; i++) {
    const line = grid[i] || [];
    const values = {};
    let any = false;
    for (const c of columns) {
      const v = cellToString(line[c.index]);
      values[c.key] = v;
      if (v) any = true;
    }
    if (!any) continue;
    rows.push({ row: i + 1, values });
    if (rows.length > MAX_ROWS) throw new Error(`الملف يحتوي على أكثر من ${MAX_ROWS} صف، قسّمه إلى ملفات أصغر`);
  }
  return { sheetName, columns, unknownHeaders, rows };
}

// ---------------------------------------------
// Validation
// ---------------------------------------------
function makeContext(db) {
  const lower = (s) => String(s || '').trim().toLowerCase();
  const categories = db.prepare('SELECT id, name_ar, name_fr, name_en FROM categories').all();
  const suppliers = db.prepare('SELECT id, company_name, contact_name FROM suppliers').all();
  return {
    db,
    byBarcode: db.prepare('SELECT * FROM products WHERE barcode = ?'),
    byName: db.prepare('SELECT * FROM products WHERE LOWER(TRIM(name_ar)) = LOWER(TRIM(?))'),
    findCategory(v) {
      const q = lower(v);
      return categories.find(c => [c.name_ar, c.name_fr, c.name_en].some(n => lower(n) === q)) || null;
    },
    findSupplier(v) {
      const q = lower(v);
      return suppliers.find(s => lower(s.company_name) === q || lower(s.contact_name) === q) || null;
    }
  };
}

function validateRow(ctx, rowNo, values, colOf, seen) {
  const v = {};
  for (const k of FIELD_KEYS) v[k] = String(values[k] ?? '').trim();
  const errors = [];
  const warnings = [];
  const err = (field, code, params = {}) => errors.push({ field, col: colOf(field), code, params });
  const warn = (field, code, params = {}) => warnings.push({ field, col: colOf(field), code, params });
  const p = {};

  p.name_ar = clean(v.name_ar, 200);
  if (!p.name_ar) err('name_ar', 'required');
  p.name_fr = clean(v.name_fr, 200);
  p.name_en = clean(v.name_en, 200);
  p.description = clean(v.description, 1000);
  p.unit = clean(v.unit, 30);

  p.barcode = null;
  if (v.barcode) {
    if (/\s/.test(v.barcode) || v.barcode.length > 64) err('barcode', 'barcode_invalid');
    else p.barcode = v.barcode;
  }

  for (const f of ['purchase_price', 'selling_price']) {
    try { p[f] = parseMoney(v[f]); } catch (e) { err(f, e.message); }
  }
  for (const f of ['quantity', 'min_quantity', 'pieces_per_carton']) {
    try { p[f] = parseInteger(v[f]); } catch (e) { err(f, e.message); }
  }
  if (p.pieces_per_carton === 0) err('pieces_per_carton', 'integer_invalid');
  if (p.purchase_price > 0 && p.selling_price > 0 && p.selling_price < p.purchase_price) {
    warn('selling_price', 'selling_below_cost');
  }

  try { p.expiry_date = parseDate(v.expiry_date); } catch (_) { err('expiry_date', 'date_invalid'); }
  if (p.expiry_date && p.expiry_date < isoDate(new Date())) warn('expiry_date', 'expired_date');

  for (const f of ['is_spare_part', 'is_used']) {
    try { p[f] = parseBool(v[f]); } catch (e) { err(f, e.message); }
  }

  p.category_id = null;
  if (v.category) {
    const c = ctx.findCategory(v.category);
    if (c) p.category_id = c.id; else warn('category', 'category_not_found');
  }
  p.supplier_id = null;
  if (v.supplier) {
    const s = ctx.findSupplier(v.supplier);
    if (s) p.supplier_id = s.id; else warn('supplier', 'supplier_not_found');
  }

  // Repeated inside the file (same barcode, or same name when there is no barcode)
  let duplicate = null;
  const key = p.barcode ? `b:${p.barcode}` : (p.name_ar ? `n:${p.name_ar.toLowerCase()}` : null);
  if (key && seen) {
    if (seen.has(key)) duplicate = { type: 'product_file', blocking: false, params: { row: seen.get(key) } };
    else seen.set(key, rowNo);
  }

  // Already in the inventory -> stock is added
  let existing = null;
  if (p.name_ar && !errors.some(e => e.field === 'barcode')) {
    let prod = p.barcode ? ctx.byBarcode.get(p.barcode) : null;
    if (!prod) {
      prod = ctx.byName.get(p.name_ar) || null;
      if (prod && p.barcode && prod.barcode && prod.barcode !== p.barcode) {
        warn('barcode', 'matched_by_name', { barcode: prod.barcode });
      }
    }
    if (prod) {
      existing = { id: prod.id, name: prod.name_ar, quantity: Number(prod.quantity) || 0 };
      p.existing_id = prod.id;
    }
  }

  const status = errors.length ? 'error'
    : duplicate ? 'duplicate'
      : existing ? 'existing'
        : warnings.length ? 'warning' : 'valid';
  return { parsed: errors.length ? null : p, errors, warnings, duplicate, existing, status };
}

function colResolver(columns) {
  const map = new Map((columns || []).map(c => [c.key, c.col]));
  return (field) => map.get(field) || null;
}

function validateAll(rows, columns) {
  const ctx = makeContext(getDb());
  const colOf = colResolver(columns);
  const seen = new Map();
  return rows.map(r => {
    const res = validateRow(ctx, r.row, r.values || {}, colOf, seen);
    return {
      row: r.row, values: r.values, errors: res.errors, warnings: res.warnings,
      duplicate: res.duplicate, existing: res.existing, status: res.status
    };
  });
}

function summarize(rows) {
  const s = { total: rows.length, valid: 0, warning: 0, existing: 0, duplicate: 0, error: 0 };
  for (const r of rows) s[r.status] = (s[r.status] || 0) + 1;
  return s;
}

function ensureLogTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS import_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    file_hash TEXT NOT NULL,
    file_name TEXT,
    imported INTEGER DEFAULT 0,
    user_id INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
}

// ---------------------------------------------
// Public API
// ---------------------------------------------
function preview(d = {}) {
  const db = getDb();
  const { sheetName, columns, unknownHeaders, rows } = readSheet(d);
  const hash = fileHash(d);
  ensureLogTable(db);
  const previous = db.prepare(`SELECT created_at, imported FROM import_log
    WHERE kind = 'products' AND file_hash = ? ORDER BY id DESC LIMIT 1`).get(hash) || null;
  const missingRequired = FIELDS.filter(f => f.required && !columns.some(c => c.key === f.key)).map(f => f.key);
  const validated = validateAll(rows, columns);
  return {
    fileName: path.basename(d.fileName || d.filePath),
    fileHash: hash,
    previousImport: previous,
    sheetName,
    columns: columns.map(({ key, header, col }) => ({ key, header, col })),
    unknownHeaders,
    missingRequired,
    rows: validated,
    summary: summarize(validated)
  };
}

function validate(d = {}) {
  const validated = validateAll(Array.isArray(d.rows) ? d.rows : [], d.columns);
  return { rows: validated, summary: summarize(validated) };
}

/**
 * rows: [{ row, values, action: 'import'|'skip', force?: boolean }]
 * force = import a row repeated in the file anyway (its quantity is added again).
 */
function commit(d = {}) {
  const db = getDb();
  const rows = Array.isArray(d.rows) ? d.rows : [];
  const userId = d.userId ?? d.user_id ?? null;
  const colOf = colResolver(d.columns);
  const ctx = makeContext(db);
  const seen = new Map();
  const result = { created: 0, updated: 0, imported: 0, skipped: 0, failed: 0, details: [] };

  const insert = db.prepare(`
    INSERT INTO products (
      barcode, name_ar, name_fr, name_en, category_id, supplier_id,
      purchase_price, selling_price, quantity, min_quantity,
      unit, pieces_per_carton, cartons_per_pallet, expiry_date, is_spare_part, is_used, status, description
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`);
  const movement = db.prepare(`
    INSERT INTO inventory_movements (product_id, movement_type, quantity, reason, unit_price, user_id, supplier_id)
    VALUES (?, 'in', ?, ?, ?, ?, ?)`);
  const statusFor = (qty, current) => (current === 'inactive' ? 'inactive' : (qty > 0 ? 'active' : 'out_of_stock'));

  const applyRow = db.transaction((p) => {
    if (!p.existing_id) {
      const qty = p.quantity || 0;
      const res = insert.run(
        p.barcode, p.name_ar, p.name_fr, p.name_en, p.category_id, p.supplier_id,
        p.purchase_price || 0, p.selling_price || 0, qty, p.min_quantity ?? 5,
        p.unit || 'قطعة', p.pieces_per_carton || 1, p.expiry_date, p.is_spare_part || 0, p.is_used || 0,
        statusFor(qty), p.description
      );
      const id = Number(res.lastInsertRowid);
      if (qty > 0) movement.run(id, qty, 'رصيد افتتاحي (استيراد Excel)', p.purchase_price || 0, userId, p.supplier_id);
      return { outcome: 'created', id };
    }

    const cur = db.prepare('SELECT * FROM products WHERE id = ?').get(p.existing_id);
    const add = p.quantity || 0;
    const hasPrice = p.purchase_price !== null || p.selling_price !== null;
    if (add <= 0 && !hasPrice && !p.expiry_date) return { outcome: 'skipped', reason: 'no_change' };

    const newQty = (Number(cur.quantity) || 0) + add;
    const purchase = p.purchase_price !== null ? p.purchase_price : cur.purchase_price;
    db.prepare(`
      UPDATE products SET
        quantity = ?, purchase_price = ?, selling_price = ?, expiry_date = ?,
        supplier_id = COALESCE(?, supplier_id), category_id = COALESCE(category_id, ?),
        barcode = COALESCE(barcode, ?), status = ?, updated_at = datetime('now','localtime')
      WHERE id = ?`).run(
      newQty, purchase, p.selling_price !== null ? p.selling_price : cur.selling_price,
      p.expiry_date || cur.expiry_date, p.supplier_id, p.category_id, p.barcode,
      statusFor(newQty, cur.status), cur.id
    );
    if (add > 0) {
      movement.run(cur.id, add, 'استيراد Excel - زيادة رصيد مخزون', purchase || 0, userId, p.supplier_id || cur.supplier_id || null);
    }
    return { outcome: 'updated', id: cur.id, added: add, newQuantity: newQty };
  });

  db.transaction(() => {
    for (const r of rows) {
      if (r.action === 'skip') {
        result.skipped++;
        result.details.push({ row: r.row, outcome: 'skipped', reason: 'user' });
        continue;
      }
      const v = validateRow(ctx, r.row, r.values || {}, colOf, seen);
      if (v.errors.length) {
        result.failed++;
        result.details.push({ row: r.row, outcome: 'failed', errors: v.errors });
        continue;
      }
      if (v.duplicate && !r.force) {
        result.skipped++;
        result.details.push({ row: r.row, outcome: 'skipped', reason: 'duplicate', duplicate: v.duplicate });
        continue;
      }
      try {
        const out = applyRow(v.parsed);
        if (out.outcome === 'skipped') {
          result.skipped++;
          result.details.push({ row: r.row, outcome: 'skipped', reason: out.reason, name: v.parsed.name_ar });
        } else {
          result[out.outcome]++;
          result.details.push({ row: r.row, outcome: out.outcome, name: v.parsed.name_ar, added: out.added, newQuantity: out.newQuantity });
        }
      } catch (e) {
        result.failed++;
        const code = /UNIQUE/i.test(e.message) ? 'barcode_taken' : 'db_error';
        result.details.push({ row: r.row, outcome: 'failed', errors: [{ field: code === 'barcode_taken' ? 'barcode' : null, col: null, code, params: { message: e.message } }] });
      }
    }
    result.imported = result.created + result.updated;
    if (result.imported > 0 && d.fileHash) {
      ensureLogTable(db);
      db.prepare("INSERT INTO import_log (kind, file_hash, file_name, imported, user_id) VALUES ('products', ?, ?, ?, ?)")
        .run(String(d.fileHash), clean(d.fileName, 255), result.imported, userId);
    }
  })();

  return result;
}

function exportTemplate(d = {}) {
  if (!d.filePath && !d.returnBase64) throw new Error('لم يتم تحديد مسار الحفظ');
  const xlsx = require('xlsx');
  const sample = [
    { barcode: '6281000100010', name_ar: 'شاشة iPhone 13 أصلية', name_fr: 'Écran iPhone 13 original', name_en: 'iPhone 13 screen original',
      category: 'شاشات', supplier: '', purchase_price: 12000, selling_price: 16000, quantity: 10, min_quantity: 2,
      unit: 'قطعة', pieces_per_carton: 1, expiry_date: '', is_spare_part: 'yes', is_used: 'no', description: '' },
    { barcode: '6281000100027', name_ar: 'شاحن سريع 25W', name_fr: 'Chargeur rapide 25W', name_en: 'Fast charger 25W',
      category: 'شواحن', supplier: '', purchase_price: 900, selling_price: 1500, quantity: 40, min_quantity: 5,
      unit: 'قطعة', pieces_per_carton: 20, expiry_date: '', is_spare_part: 'no', is_used: 'no', description: '' }
  ];
  const ws = xlsx.utils.json_to_sheet(sample, { header: FIELD_KEYS });
  ws['!cols'] = FIELD_KEYS.map(h => ({ wch: Math.max(14, h.length + 2) }));

  const help = {
    barcode: ['Optional. Used to find an existing product.', 'Facultatif. Sert à retrouver un produit existant.', 'اختياري، يُستخدم للتعرف على منتج موجود'],
    name_ar: ['Required. Product name (Arabic). Also used to find an existing product.', 'Obligatoire. Nom du produit (arabe).', 'مطلوب، اسم المنتج بالعربية'],
    name_fr: ['Optional', 'Facultatif', 'اختياري'],
    name_en: ['Optional', 'Facultatif', 'اختياري'],
    category: ['Category name as in the app (any language)', 'Nom de la catégorie (toute langue)', 'اسم الفئة كما في البرنامج'],
    supplier: ['Supplier company name', 'Nom du fournisseur', 'اسم المورد'],
    purchase_price: ['Number ≥ 0', 'Nombre ≥ 0', 'رقم ≥ 0'],
    selling_price: ['Number ≥ 0', 'Nombre ≥ 0', 'رقم ≥ 0'],
    quantity: ['Whole number ≥ 0. For an existing product it is ADDED to the stock.', 'Entier ≥ 0. Pour un produit existant, il est AJOUTÉ au stock.', 'عدد صحيح ≥ 0، ويُضاف إلى المخزون إن كان المنتج موجوداً'],
    min_quantity: ['Whole number ≥ 0 (default 5)', 'Entier ≥ 0 (5 par défaut)', 'عدد صحيح (افتراضياً 5)'],
    unit: ['e.g. piece, box', 'ex. pièce, boîte', 'مثل: قطعة، علبة'],
    pieces_per_carton: ['Whole number ≥ 1', 'Entier ≥ 1', 'عدد صحيح ≥ 1'],
    expiry_date: ['YYYY-MM-DD or DD/MM/YYYY', 'AAAA-MM-JJ ou JJ/MM/AAAA', 'سنة-شهر-يوم أو يوم/شهر/سنة'],
    is_spare_part: ['yes / no', 'oui / non', 'نعم / لا'],
    is_used: ['yes / no', 'oui / non', 'نعم / لا'],
    description: ['Optional', 'Facultatif', 'اختياري']
  };
  const info = [['column', 'required', 'English', 'Français', 'العربية']];
  for (const k of FIELD_KEYS) {
    const h = help[k] || ['', '', ''];
    info.push([k, FIELDS.find(f => f.key === k).required ? 'yes' : '', h[0], h[1], h[2]]);
  }
  const wsInfo = xlsx.utils.aoa_to_sheet(info);
  wsInfo['!cols'] = [{ wch: 20 }, { wch: 9 }, { wch: 60 }, { wch: 55 }, { wch: 45 }];

  const wb = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(wb, ws, 'Products');
  xlsx.utils.book_append_sheet(wb, wsInfo, 'Instructions');
  // Phones have no file path: they get the workbook back and share it
  if (d.returnBase64) return xlsx.write(wb, { type: 'base64', bookType: 'xlsx' });
  const ext = path.extname(d.filePath).toLowerCase();
  xlsx.writeFile(wb, d.filePath, { bookType: ext === '.xls' ? 'biff8' : 'xlsx' });
  return { success: true, filePath: d.filePath };
}

module.exports = { preview, validate, commit, exportTemplate, FIELDS, _test: { parseDate, parseMoney, parseInteger, parseBool, normHeader } };
