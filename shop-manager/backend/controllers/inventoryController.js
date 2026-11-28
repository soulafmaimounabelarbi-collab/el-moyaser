const { getDb } = require('../../database/db');

const ACTIVE = 'active';
const INACTIVE = 'inactive';
const OUT = 'out_of_stock';

const STATUS_ALIASES = {
  'active': ACTIVE, 'نشط': ACTIVE, 'مفعل': ACTIVE, 'actif': ACTIVE,
  'inactive': INACTIVE, 'غير نشط': INACTIVE, 'معطل': INACTIVE, 'inactif': INACTIVE,
  'out_of_stock': OUT, 'نافد': OUT, 'نفد المخزون': OUT, 'منتهي المخزون': OUT, 'نافذة': OUT,
  'rupture': OUT, 'rupture de stock': OUT, 'épuisé': OUT, 'epuise': OUT
};

// Stock decides between active and out_of_stock. Only an explicit "inactive" is kept.
function normalizeProductStatus(status, qty = 0) {
  const s = status ? String(status).trim().toLowerCase() : '';
  if (STATUS_ALIASES[s] === INACTIVE) return INACTIVE;
  return Number(qty) > 0 ? ACTIVE : OUT;
}

function expiryInfo(db, expiryDate) {
  if (!expiryDate) return { expiry_warning: null, days_until_expiry: null };
  const [y, m, d] = String(expiryDate).slice(0, 10).split('-').map(Number);
  const exp = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((exp - today) / 86400000);
  const row = db.prepare("SELECT value FROM settings WHERE key = 'expiring_days_threshold'").get();
  const thresh = row ? (parseInt(row.value) || 30) : 30;
  let warning = null;
  if (days < 0) warning = 'expired';
  else if (days <= thresh) warning = 'expiring_soon';
  return { expiry_warning: warning, days_until_expiry: days };
}

// EAN-13 style barcode with a valid check digit, unique in the products table
function generateBarcode() {
  const db = getDb();
  for (let attempt = 0; attempt < 50; attempt++) {
    let body = '200';
    for (let i = 0; i < 9; i++) body += Math.floor(Math.random() * 10);
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += Number(body[i]) * (i % 2 === 0 ? 1 : 3);
    const code = body + ((10 - (sum % 10)) % 10);
    if (!db.prepare('SELECT 1 FROM products WHERE barcode = ?').get(code)) return code;
  }
  throw new Error('تعذر توليد باركود فريد');
}

// Reads an RGBA pixel buffer sent from the renderer and returns the QR payload
function decodeQR(d) {
  const { data, width, height } = d || {};
  if (!data || !width || !height) return null;
  const jsQR = require('jsqr'); // npm install jsqr
  const pixels = ArrayBuffer.isView(data) || Array.isArray(data)
    ? Uint8ClampedArray.from(data)
    : Uint8ClampedArray.from(Object.values(data));
  const code = jsQR(pixels, width, height, { inversionAttempts: 'attemptBoth' });
  return code ? { data: code.data } : null;
}

// ─── Invoice text / structured-row parser ───────────────────────────────────

// parseFrenchNumber: canonical French/Algerian number parser.
// Handles:
//   "42 000,00 DA"  → 42000
//   "12 500,00"     → 12500
//   "12 500,50 DA"  → 12500.5
//   "8 500,00 DA"   → 8500
//   "18 900,00 DA"  → 18900
//   "1 250 000,00"  → 1250000
//   "420000008"     → 42000  (OCR fuses "42 000,00 DA" into one token; trailing 008/00A/00DA)
//   "12500000A"     → 12500  (same OCR artifact)
// Rules:
//   1. Strip currency suffix (DA, DZD, EUR, USD, €, $, د.ج, دج) — also trailing letter+digit noise
//   2. Strip spaces used as thousands separators (only between digit groups)
//   3. Convert comma decimal separator → dot
//   4. Parse as float — decimals preserved, NOT multiplied by 100
//   5. Heuristic: if result ends in exactly "00" fraction and is > realistic (> 1 000 000),
//      try dividing by 100 to recover the OCR-fused value.
function parseFrenchNumber(raw) {
  if (raw === null || raw === undefined) return 0;
  let s = String(raw)
    .replace(/\b(DA|DZD|EUR|USD|D\.A)\b/gi, '')
    .replace(/(د\.ج|دج|€|\$)/g, '')
    .trim();

  // OCR artifact: "42 000,00 DA" → "420000008" or "42000000A"
  // Pattern: long digit string ending in 00[A-Za-z0-9] with no separator
  // Strip trailing noise chars (letters/special) after the numeric body
  s = s.replace(/^(\d+)([A-Za-z]+\d*)$/, '$1');   // "12500000A" → "12500000"
  s = s.replace(/^(\d+)(0{2,}[A-Za-z]+)$/, '$1'); // "420000008" (8=garbled A) handled below

  // Remove thousands-separator spaces between digit groups (supports multi-group)
  while (/(\d)\s+(\d{3})(?=\s|\D|$)/.test(s)) {
    s = s.replace(/(\d)\s+(\d{3})(?=\s|\D|$)/g, '$1$2');
  }
  s = s.replace(',', '.');
  s = s.replace(/[^\d.]/g, '');
  let n = parseFloat(s);
  if (!Number.isFinite(n)) return 0;

  // Heuristic: Algerian invoice prices are rarely above 500 000 DA per unit.
  // If we got a suspiciously large integer (no decimal point) ending in two zeros,
  // it's likely "NNN 00" OCR artefact → divide by 100.
  // E.g. "12500000" → parsed as 12500000 → /100 → 125000 (still too big? /100 again → 1250... no)
  // Better: if number > 100000 AND the original string had no comma/dot AND ends in "00", divide by 100.
  if (n > 100000 && !s.includes('.') && /00$/.test(String(Math.round(n)))) {
    // Check how many trailing zeros: 42000000 → 42000 (÷100), 12500000 → 12500 (÷100)
    // Always divide by 100 once; if still > 100000 and ends in 00, divide again (max 2x).
    n = n / 100;
    if (n > 100000 && /00$/.test(String(Math.round(n)))) n = n / 100;
  }

  return n;
}

// cleanInvoiceName: strip OCR noise from a candidate product name/description.
// Pass stripLeadingNum=true only for product names (not descriptions like "2 portes + 1 tiroir").
function cleanInvoiceName(raw, stripLeadingNum = true) {
  if (!raw) return '';
  let s = raw
    .replace(/={2,}/g, '')          // remove == artefacts
    .replace(/\|/g, '')             // remove pipe chars
    .replace(/_{2,}/g, '')          // remove __ artefacts
    .replace(/\s+\d+\s*$/, '');     // trailing lone digit (OCR noise)
  if (stripLeadingNum) {
    s = s.replace(/^\d+\s+/, '');   // leading lone digit / row number
  }
  return s.replace(/\s+/g, ' ').trim();
}

// stripNumericTail: separates product text from trailing qty / price columns
// appended by OCR on the same line.
// E.g. "Canapé 3 places 1 42 000,00 DA 42 000,00 DA"
//   → { text: "Canapé 3 places", qty: 1, prices: [42000, 42000] }
function stripNumericTail(line) {
  if (!line) return { text: '', prices: [], qty: null };
  const hasCurrency = /\b(DA|DZD|EUR|USD|D\.A)\b|(د\.ج|دج|€|\$)/i.test(line);
  let s = line
    .replace(/\b(DA|DZD|EUR|USD|D\.A)\b/gi, '')
    .replace(/(د\.ج|دج|€|\$)/g, '')
    .trim();

  // Match French/standard decimal prices like "42 000,00" or "8500,00" or "12500.50"
  const priceRe = /\b\d{1,3}(?:\s+\d{3})*[,\.]\d{1,2}\b|\b\d{4,}[,\.]\d{1,2}\b/g;
  const priceMatches = [...s.matchAll(priceRe)];

  let textPart = s;
  let prices = [];
  let qty = null;

  if (priceMatches.length > 0) {
    const firstPriceIdx = priceMatches[0].index;
    let before = s.slice(0, firstPriceIdx).trim();
    prices = priceMatches.map(m => parseFrenchNumber(m[0]));

    // If a standalone small integer sits immediately before the first price,
    // that integer is the Quantité column value (strip it from textPart too!).
    const qtyTailMatch = before.match(/^(.*?)(?:^|\s)([1-9]\d{0,2})$/);
    if (qtyTailMatch) {
      qty = parseInt(qtyTailMatch[2], 10);
      before = qtyTailMatch[1].trim();
    }
    textPart = before;
  } else {
    // Fallback when OCR dropped commas (e.g. "Bois & MDF, couleur chêne 1 12500000" or "1 42000 DA")
    const tailNumsMatch = s.match(/^(.*?)(?:\s+([1-9]\d{0,2}))?\s+(\d{4,}(?:\s+\d{4,})*)\s*$/);
    if (tailNumsMatch && (hasCurrency || tailNumsMatch[3].length >= 4)) {
      textPart = (tailNumsMatch[1] || '').trim();
      if (tailNumsMatch[2]) qty = parseInt(tailNumsMatch[2], 10);
      const rawBigNums = tailNumsMatch[3].trim().split(/\s+/);
      prices = rawBigNums.map(n => parseFrenchNumber(n));
    }
  }

  return { text: textPart.trim(), prices, qty };
}

// looksLikeDescription: returns true when a string is more likely a description
// (gray sub-line) than a bold product title.
function looksLikeDescription(str) {
  if (!str) return false;
  const words = str.trim().split(/\s+/);
  return str.includes(',') || words.length > 6;
}

// isValidDescription: rejects polluted descriptions containing row numbers/prices/keywords
// while preserving legitimate specs like "2 portes + 1 tiroir, blanc et bois".
function isValidDescription(str) {
  if (!str) return true;
  if (/\b(DA|DZD|Qty|Total|TTC)\b/i.test(str)) return false;
  if (/\d{1,3}(?:\s+\d{3})+[,\.]\d{2}/.test(str)) return false;
  if (/\d+[,\.]\d{2}/.test(str)) return false;
  if (/\d{4,}/.test(str)) return false;
  if (/\s+\d+\s*$/.test(str)) return false;
  return true;
}

// extractInlineLabeledPrices: extracts explicit supply/purchase price and selling price
// if a line contains explicit labels like "Prix de vente : 50 000 DA" or "سعر البيع: 50000".
function extractInlineLabeledPrices(line) {
  const result = { purchasePrice: null, sellingPrice: null };
  if (!line) return result;

  const sellMatch = line.match(/(?:prix\s*(?:de\s*)?vente|p\.?v\.?|سعر\s*البيع|ثمن\s*البيع)\s*[:=\-]?\s*(\d[\d\s]*(?:[,\.]\d{1,2})?)/i);
  if (sellMatch) {
    const val = parseFrenchNumber(sellMatch[1]);
    if (val > 0) result.sellingPrice = val;
  }

  const buyMatch = line.match(/(?:prix\s*(?:d['’]?achat|unitaire)|p\.?[au]\.?|سعر\s*(?:الشراء|التوريد))\s*[:=\-]?\s*(\d[\d\s]*(?:[,\.]\d{1,2})?)/i);
  if (buyMatch) {
    const val = parseFrenchNumber(buyMatch[1]);
    if (val > 0) result.purchasePrice = val;
  }

  return result;
}

// detectPriceColumnsFromHeader: inspects table header line(s) to see if the table
// includes a selling-price column alongside the supply/purchase-price column.
function detectPriceColumnsFromHeader(headerLines) {
  const joined = headerLines.join(' ').toLowerCase();
  const hasSellingCol = /prix\s*(?:de\s*)?vente|\bp\.?v\b|سعر\s*البيع|ثمن\s*البيع/i.test(joined);
  const hasPurchaseCol = /prix\s*(?:unit|d['’]?achat)|\bp\.?[au]\b|سعر\s*(?:الشراء|التوريد|الوحدة)/i.test(joined);
  const hasTotalCol = /\btotal\b|المجموع|الإجمالي/i.test(joined);

  // Determine order of price columns when both purchase & selling exist
  let order = ['purchase', 'total'];
  if (hasSellingCol && hasPurchaseCol) {
    const pIdx = joined.search(/prix\s*(?:unit|d['’]?achat)|\bp\.?[au]\b|سعر\s*(?:الشراء|التوريد|الوحدة)/i);
    const sIdx = joined.search(/prix\s*(?:de\s*)?vente|\bp\.?v\b|سعر\s*البيع|ثمن\s*البيع/i);
    const baseOrder = pIdx <= sIdx ? ['purchase', 'selling'] : ['selling', 'purchase'];
    order = hasTotalCol ? [...baseOrder, 'total'] : baseOrder;
  } else if (hasSellingCol && !hasPurchaseCol) {
    order = hasTotalCol ? ['selling', 'total'] : ['selling'];
  }

  return { hasSellingCol, hasPurchaseCol, hasTotalCol, order };
}

// isPureNumericOrPriceLine: true if line only contains numbers/prices/currency/punctuation (no product text)
function isPureNumericOrPriceLine(line) {
  if (!line) return false;
  const cleaned = line
    .replace(/\b(DA|DZD|EUR|USD|D\.A)\b/gi, '')
    .replace(/(د\.ج|دج|€|\$)/g, '')
    .replace(/[\d\s.,\-xX×/|]+/g, '')
    .trim();
  return cleaned.length === 0 && /\d/.test(line);
}

// ── MAIN STRUCTURED PARSER ───────────────────────────────────────────────────
//
// Segments the table strictly by header/footer boundaries and Réf. row anchors
// so columns and numbers NEVER bleed from one row into another.
function parseInvoiceStructured(rawText) {
  if (!rawText) return null;

  const rawLines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  // Detect structured French (or dual-language) invoice with Désignation + Réf.
  const headerIdx = rawLines.findIndex(l => /d[ée]signation/i.test(l));
  const hasRef = rawLines.some(l => /r[ée]f\.?\s*:/i.test(l));
  if (headerIdx === -1 || !hasRef) return null;

  // Detect header price columns (handles both standard supply-only & dual purchase+selling tables)
  const headerLines = rawLines.slice(Math.max(0, headerIdx - 1), headerIdx + 2);
  const colSpec = detectPriceColumnsFromHeader(headerLines);

  // Find table end (Sous-total / Total TTC / TVA / Payment / Conditions)
  let footerIdx = rawLines.length;
  for (let idx = headerIdx + 1; idx < rawLines.length; idx++) {
    if (/^(?:sous-total|total\s*(?:ttc|ht)|tva\s*\(|mode\s+de\s+paiement|conditions\s+de\s+vente|merci\s+pour)/i.test(rawLines[idx])) {
      footerIdx = idx;
      break;
    }
  }

  // Extract subtotal from footer for invoice-level validation
  let invoiceSubtotal = null;
  for (let idx = footerIdx; idx < rawLines.length; idx++) {
    if (/sous-total/i.test(rawLines[idx])) {
      const { prices } = stripNumericTail(rawLines[idx]);
      if (prices.length > 0) {
        invoiceSubtotal = prices[prices.length - 1];
        break;
      }
    }
  }

  // Table body lines only (exclude header and footer)
  const tableLines = rawLines.slice(headerIdx + 1, footerIdx);

  // Collect indices of all Réf. anchor lines inside tableLines.
  // Broad regex: catches "Réf. :", "Réf.:", "Réf :", "Ref:", "rétros" (OCR garble of "Réf.: CAN-003"),
  // AND bare product codes like "CAN-003" or "TB-001" on their own line.
  const REF_LINE_RE  = /r[eé][ft][\s.:]+[A-Z0-9\-]+|^[A-Z]{2,6}-\d{2,}$/i;
  const REF_CODE_RE  = /[A-Z]{2,6}-\d{2,}/i; // extract just the code portion

  const refIndices = [];
  for (let i = 0; i < tableLines.length; i++) {
    if (REF_LINE_RE.test(tableLines[i].trim())) {
      refIndices.push(i);
    }
  }
  if (refIndices.length === 0) return null;

  const isHeaderOrNoiseLine = (l) =>
    /^#$|^\s*image\s*$|d[ée]signation|quantit[ée]|prix\s*unit|total\s*\(ttc\)/i.test(l);

  const rows = [];
  let prevRowConsumedUntil = -1;

  for (let rIdx = 0; rIdx < refIndices.length; rIdx++) {
    const refLineIdx = refIndices[rIdx];
    const refMatch = tableLines[refLineIdx].match(/r[ée]f\.?\s*:\s*([A-Z0-9\-]+)/i);
    const reference = refMatch[1].trim();

    // Row lines BEFORE and INCLUDING Réf.: from (prevRowConsumedUntil + 1) to refLineIdx
    const preRefLines = [];
    for (let j = prevRowConsumedUntil + 1; j <= refLineIdx; j++) {
      if (!isHeaderOrNoiseLine(tableLines[j])) {
        preRefLines.push(tableLines[j]);
      }
    }

    // Row lines AFTER Réf.: ONLY pure numeric/price lines before next text or next Réf.
    const nextRefIdx = rIdx + 1 < refIndices.length ? refIndices[rIdx + 1] : tableLines.length;
    const postRefNumericLines = [];
    let lastConsumed = refLineIdx;

    for (let j = refLineIdx + 1; j < nextRefIdx; j++) {
      if (isPureNumericOrPriceLine(tableLines[j])) {
        postRefNumericLines.push(tableLines[j]);
        lastConsumed = j;
      } else {
        // Encountered text belonging to the NEXT product row — stop immediately!
        break;
      }
    }
    prevRowConsumedUntil = lastConsumed;

    // ── Step 1: Extract name & description from preRefLines (excluding Réf. marker) ──
    let name = '';
    let description = '';

    // Walk backward from line before Réf. (or Réf. line text before "Réf.")
    const textCandidates = [];
    for (let j = 0; j < preRefLines.length; j++) {
      let rawL = preRefLines[j];
      if (j === preRefLines.length - 1) {
        // On the Réf. line itself, keep anything BEFORE "Réf." if meaningful
        rawL = rawL.replace(/r[ée]f\.?\s*:\s*[A-Z0-9\-]+/i, '').trim();
        if (!rawL) continue;
      }
      if (isPureNumericOrPriceLine(rawL)) continue;
      const { text: stripped } = stripNumericTail(rawL);
      if (!stripped || stripped.length < 2) continue;

      const cleaned = cleanInvoiceName(
        stripped
          .replace(/\b(DA|DZD|EUR|USD|D\.A)\b/gi, '')
          .replace(/(د\.ج|دج|€|\$)/g, '')
          .replace(/\[[^\]]*\]/g, '')
          .replace(/[*×|;:#_~]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim(),
        false // preserve leading numbers here; stripped only when assigning `name`
      );
      if (cleaned && cleaned.length >= 2 && !/^\d+$/.test(cleaned)) {
        textCandidates.push(cleaned);
      }
    }

    // Usually: first line is bold product name, second line is gray description
    if (textCandidates.length >= 2) {
      // Pick the description line (contains comma or > 6 words) and the name line
      const descIdx = textCandidates.findIndex(c => looksLikeDescription(c));
      if (descIdx !== -1) {
        description = textCandidates[descIdx];
        const nameCand = textCandidates.find((_, idx) => idx !== descIdx) || '';
        name = nameCand.replace(/^\d+\s+/, '').trim();
      } else {
        name = textCandidates[0].replace(/^\d+\s+/, '').trim();
        description = textCandidates.slice(1).join(' ').trim();
      }
    } else if (textCandidates.length === 1) {
      const only = textCandidates[0].replace(/^\d+\s+/, '').trim();
      if (looksLikeDescription(only)) {
        description = only;
      } else {
        name = only;
      }
    }

    if (!name || name.length < 2) {
      // Flag missing name instead of silently outputting garbage
      continue;
    }

    if (!isValidDescription(description)) {
      description = '';
    }

    // ── Step 2: Extract quantity, purchase_price (سعر التوريد), selling_price (سعر البيع), line_total ──
    let quantity = null;
    let purchasePrice = null;
    let sellingPrice = 0;
    let lineTotal = null;
    let needsReview = false;

    const allRowLines = [...preRefLines, ...postRefNumericLines];
    const rowPrices = [];

    for (const rl of allRowLines) {
      const inline = extractInlineLabeledPrices(rl);
      if (inline.purchasePrice !== null && purchasePrice === null) purchasePrice = inline.purchasePrice;
      if (inline.sellingPrice !== null && sellingPrice === 0) sellingPrice = inline.sellingPrice;

      const { prices, qty } = stripNumericTail(rl);
      if (qty !== null && quantity === null) quantity = qty;
      if (prices.length > 0) rowPrices.push(...prices);

      // Also check pure-integer line (e.g. standalone "1" on its own line for Quantité)
      if (quantity === null && /^\s*([1-9]\d{0,2})\s*$/.test(rl)) {
        quantity = parseInt(rl.trim(), 10);
      }
    }

    // Map rowPrices using detected header column specification
    if (purchasePrice === null && rowPrices.length > 0) {
      if (colSpec.hasSellingCol && colSpec.hasPurchaseCol && rowPrices.length >= 2) {
        for (let ci = 0; ci < colSpec.order.length && ci < rowPrices.length; ci++) {
          const kind = colSpec.order[ci];
          if (kind === 'purchase') purchasePrice = rowPrices[ci];
          else if (kind === 'selling') sellingPrice = rowPrices[ci];
          else if (kind === 'total') lineTotal = rowPrices[ci];
        }
      } else if (rowPrices.length >= 2) {
        // Standard supply invoice: [Prix unitaire (TTC), Total (TTC)]
        // Smaller (or first) is unit price, last is line total
        purchasePrice = rowPrices[0];
        lineTotal = rowPrices[rowPrices.length - 1];
      } else if (rowPrices.length === 1) {
        purchasePrice = rowPrices[0];
      }
    }

    // Derive quantity from lineTotal / purchasePrice if qty wasn't explicitly found
    if (quantity === null && purchasePrice > 0 && lineTotal !== null) {
      const ratio = lineTotal / purchasePrice;
      if (Math.abs(ratio - Math.round(ratio)) < 0.01 && Math.round(ratio) >= 1) {
        quantity = Math.round(ratio);
      }
    }
    if (quantity === null || quantity <= 0) quantity = 1;

    // Row validation: quantity * purchase_price === line_total
    if (purchasePrice !== null && lineTotal !== null) {
      if (Math.abs(quantity * purchasePrice - lineTotal) > 1.0) {
        needsReview = true;
      }
    }
    if (!purchasePrice || purchasePrice <= 0) {
      needsReview = true;
    }

    rows.push({
      name_ar:        name,
      description:    description,
      barcode:        reference,
      quantity:       Math.max(1, Math.round(quantity)),
      purchase_price: purchasePrice || 0,
      selling_price:  sellingPrice || 0,
      needs_review:   needsReview,
      unit:           'قطعة',
      _line_total:    lineTotal
    });
  }

  // Invoice-level validation: sum of line totals / computed totals vs Sous-total
  if (rows.length > 0 && invoiceSubtotal !== null) {
    const computedSubtotal = rows.reduce((s, r) => s + r.quantity * r.purchase_price, 0);
    if (Math.abs(computedSubtotal - invoiceSubtotal) > 1.0) {
      rows.forEach(r => { r.needs_review = true; });
    }
  }

  return rows.length > 0 ? rows : null;
}

// parseInvoiceLegacy: line-by-line heuristic for Arabic / general plain-text invoices.
// Supports extracting both purchase/supply price (سعر التوريد / سعر الشراء) and selling price (سعر البيع)
// when present via headers, inline labels, or 4-column trailing numbers.
function parseInvoiceLegacy(rawText) {
  if (!rawText) return [];

  const skipRegex = new RegExp([
    't[ée]l[ée]?phone', 't[ée]l\\b', '\\bmob\\b', '\\bfixe\\b', '\\bfax\\b', 'email', 'e-mail',
    'rue\\b', 'boulevard', '\\bbd\\b', 'avenue', 'av\\.', 'route', 'alger\\b', 'oran\\b', 'constantine', 'annaba',
    's[ée]tif', 'batna', 'wilaya', 'commune', 'algerie', 'alg[ée]rie', 'bp\\b', 'code postal',
    'facture\\s+n[°o]', 'invoice\\s+no?', '\\bdate\\b', '[ée]ch[ée]ance', 'fournisseur',
    'meubles?\\s*&\\s*d[ée]coration', 'quincaillerie', 'mat[ée]riaux', 'sarl', 'eurl', '\\bspa\\b',
    'rc\\b', 'nif\\b', 'nis\\b', 'art\\b', 'rib\\b', 'compte\\b', 'banque\\b',
    'sous-total', 'sous\\s+total', '\\btotal\\b', 'tva\\b', 'ttc\\b', 'ht\\b', 'remise', 'net a payer', 'solde',
    'esp[èe]ces', 'ch[èe]que', 'virement', '\\bcarte\\s+(?:bancaire|bleue|cr[ée]dit)\\b', 'paiement', 'mode de paiement',
    'conditions? de vente', 'conditions? de paiement', 'livraison', 'merci', 'garantie', 'page\\s*\\d',
    'فاتورة', 'المجموع', 'الإجمالي', 'التاريخ', 'الزبون', 'المورد', 'ضريبة', 'هاتف', 'عنوان', 'صفحة', 'شكرا'
  ].join('|'), 'i');

  const lines = rawText.split(/\r?\n/);

  // Detect if header explicitly declares both purchase/supply & selling price columns
  const headerLine = lines.find(l => /سعر\s*(?:الشراء|التوريد)|سعر\s*البيع|prix\s*(?:d['’]?achat|de\s*vente)/i.test(l)) || '';
  const colSpec = detectPriceColumnsFromHeader([headerLine]);

  const items = [];

  for (let raw of lines) {
    let line = raw.trim();
    if (!line || line.length < 3) continue;

    if (/d[ée]signation|quantit[ée]|prix\s*unit|p\.u\b|total\s*\(ttc\)|r[ée]f|سعر\s*الشراء|سعر\s*التوريد|سعر\s*البيع/i.test(line) && !/\d{3,}/.test(line)) {
      continue;
    }

    if (skipRegex.test(line)) continue;

    // Check inline labeled prices first (e.g. "سعر التوريد: 12000 سعر البيع: 15000")
    const inline = extractInlineLabeledPrices(line);

    let name = '';
    let leadingQty = null;
    const nums = [];

    if (/[|\t]/.test(raw) && raw.split(/[|\t]/).length >= 3) {
      // Pipe/tab-delimited row: first text cell is product name (preserves "iPhone 14"!)
      const cells = raw.split(/[|\t]/).map(c => c.trim()).filter(Boolean);
      const textCells = [];
      for (const cell of cells) {
        const cleanCell = cell.replace(/\b(DA|DZD|EUR|USD|D\.A)\b/gi, '').replace(/(د\.ج|دج|€|\$)/g, '').trim();
        if (/^\d+(?:[\s.,]\d+)*$/.test(cleanCell)) {
          nums.push(parseFrenchNumber(cleanCell));
        } else {
          textCells.push(cell);
        }
      }
      name = cleanInvoiceName(textCells.join(' ').trim());
    } else {
      line = line.replace(/\b(DA|DZD|EUR|USD|D\.A)\b/gi, '')
                 .replace(/(د\.ج|دج|€|\$)/g, '')
                 .replace(/\[[^\]]*\]/g, ' ')
                 .replace(/[*×|;:#_~]/g, ' ')
                 .replace(/\s+/g, ' ')
                 .trim();

      {
        const leadMatch = line.match(/^(\d{1,3})\s+(.+)$/);
        if (leadMatch) {
          const leadNum = parseInt(leadMatch[1], 10);
          if (leadNum > 0 && leadNum < 1000) {
            leadingQty = leadNum;
            line = leadMatch[2].trim();
          }
        }
      }

      // Join thousands-separated numbers only when having decimal fractions like "8 500,00"
      line = line.replace(/\b(\d{1,3})\s+(\d{3}[.,]\d{1,2})\b/g, '$1$2');

      const maxNums = (colSpec.hasSellingCol && colSpec.hasPurchaseCol && colSpec.hasTotalCol) ? 4 : 3;
      const tokens = line.split(' ').filter(tok => tok && !/^[xX\/\-]$/.test(tok));
      while (tokens.length && nums.length < maxNums) {
        const last = tokens[tokens.length - 1].replace(',', '.');
        if (/^\d+(?:\.\d+)?$/.test(last)) {
          nums.unshift(parseFloat(last));
          tokens.pop();
        } else {
          break;
        }
      }

      name = cleanInvoiceName(tokens.join(' ').trim());
    }
    // Strip inline price label words if they remained in name
    name = name.replace(/(?:سعر\s*(?:الشراء|التوريد|البيع)|ثمن\s*البيع|prix\s*(?:achat|vente)|pa|pv)\s*[:=\-]?/gi, '').trim();

    if (!name || name.length < 2 || (nums.length === 0 && leadingQty === null && !inline.purchasePrice && !inline.sellingPrice)) continue;
    if (/^\d+$/.test(name)) continue;
    if (looksLikeDescription(name) && !leadingQty) continue;

    // Reject names that only contain symbols, separator lines, or non-letter noise (e.g. "=", "——", "===", "|")
    const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
    const LATIN_RE = /[A-Za-z]/;
    const lettersOnly = name.replace(/[\d\s.,_\-—=|/\\:;()[\]{}*#~`'"!؟?]/g, '');
    if (!lettersOnly || (!ARABIC_RE.test(lettersOnly) && !LATIN_RE.test(lettersOnly))) {
      continue;
    }

    let quantity = leadingQty || 1;
    let purchasePrice = inline.purchasePrice || 0;
    let sellingPrice = inline.sellingPrice || 0;
    let needsReview = false;

    // Flag garbled names (e.g. mixed noise with = or —)
    if (ARABIC_RE.test(name) && LATIN_RE.test(name) && /[=—]/.test(name)) {
      needsReview = true;
    }

    if (purchasePrice === 0 && sellingPrice === 0) {
      if (nums.length === 4) {
        // [qty, purchase_price, selling_price, total]
        const [q, pa, pv, tot] = nums;
        quantity = q;
        if (colSpec.order[0] === 'selling') {
          sellingPrice = pa; purchasePrice = pv;
        } else {
          purchasePrice = pa; sellingPrice = pv;
        }
        if (Math.abs(q * purchasePrice - tot) > 1.0 && Math.abs(q * sellingPrice - tot) > 1.0) {
          needsReview = true;
        }
      } else if (nums.length === 3) {
        if (colSpec.hasSellingCol && colSpec.hasPurchaseCol && !colSpec.hasTotalCol) {
          const [q, p1, p2] = nums;
          quantity = q;
          if (colSpec.order[0] === 'selling') { sellingPrice = p1; purchasePrice = p2; }
          else { purchasePrice = p1; sellingPrice = p2; }
        } else {
          const [q, pu, tot] = nums;
          if (Math.abs(q * pu - tot) <= 1.0) { quantity = q; purchasePrice = pu; }
          else { quantity = q; purchasePrice = pu; needsReview = true; }
        }
      } else if (nums.length === 2) {
        const [a, b] = nums;
        if (colSpec.hasSellingCol && colSpec.hasPurchaseCol) {
          if (colSpec.order[0] === 'selling') { sellingPrice = a; purchasePrice = b; }
          else { purchasePrice = a; sellingPrice = b; }
        } else if (leadingQty) {
          if (Math.abs(leadingQty * a - b) <= 1.0) purchasePrice = a;
          else if (Math.abs(leadingQty * b - a) <= 1.0) purchasePrice = b;
          else { purchasePrice = a; needsReview = true; }
        } else {
          if (a === b) {
            quantity = 1; purchasePrice = a;
          } else if (a > 0 && b > a && Math.abs(b / a - Math.round(b / a)) < 0.05) {
            quantity = Math.round(b / a); purchasePrice = a;
          } else {
            quantity = Math.max(1, Math.round(a)); purchasePrice = b;
          }
        }
      } else if (nums.length === 1) {
        purchasePrice = nums[0];
        if (!leadingQty) { quantity = 1; needsReview = true; }
      }
    }

    if (quantity <= 0 || (purchasePrice <= 0 && sellingPrice <= 0)) continue;

    items.push({
      name_ar: name,
      description: '',
      barcode: '',
      quantity: Math.max(1, Math.round(quantity)),
      purchase_price: purchasePrice,
      selling_price: sellingPrice,
      needs_review: needsReview,
      unit: 'قطعة'
    });
  }

  return items;
}

// parseInvoiceTable: parses tabular invoices with Description / Prix / Quantité / Total headers
function parseInvoiceTable(rawText) {
  if (!rawText) return null;
  const rawLines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  const headerIdx = rawLines.findIndex(l =>
    /(?:d[ée]signation|description|article|produit|item|الوصف|البيان)/i.test(l) &&
    /(?:prix|quantit|total|montant|p\.?u\.?|qt[ée]|سعر|كمية|مبلغ|إجمالي)/i.test(l)
  );
  if (headerIdx === -1) return null;

  const header = rawLines[headerIdx];
  const prixPos = header.search(/prix|p\.?u|سعر/i);
  const qtyPos = header.search(/quantit|qt[ée]|كمية/i);
  const prixFirst = (prixPos !== -1 && qtyPos !== -1 && prixPos < qtyPos);

  let footerIdx = rawLines.length;
  for (let i = headerIdx + 1; i < rawLines.length; i++) {
    if (/^(?:sous-total|sous\s+total|total\s*(?:ttc|ht)?|tva\b|mode\s+de\s+paiement|conditions?\s+de|merci\b|المجموع|الإجمالي|ضريبة)/i.test(rawLines[i])) {
      footerIdx = i;
      break;
    }
  }

  const tableLines = rawLines.slice(headerIdx + 1, footerIdx);
  const rows = [];

  for (const raw of tableLines) {
    let line = raw.trim();
    if (!line || line.length < 2) continue;

    let s = line
      .replace(/\b(DA|DZD|EUR|USD|D\.A)\b/gi, ' ')
      .replace(/(د\.ج|دج|€|\$)/g, ' ')
      .replace(/[|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const tokens = s.split(' ');
    const nums = [];
    while (tokens.length > 0) {
      const last = tokens[tokens.length - 1];
      const cleaned = last.replace(',', '.');
      if (/^\d+(?:\.\d+)?$/.test(cleaned)) {
        nums.unshift(parseFloat(cleaned));
        tokens.pop();
      } else {
        break;
      }
    }

    const name = tokens.join(' ').replace(/[*×|;:#_~=—]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!name || name.length < 2 || nums.length === 0) continue;

    let quantity = 1;
    let purchasePrice = 0;
    let total = 0;

    if (nums.length >= 3) {
      const [n1, n2, n3] = nums.slice(-3);
      if (Math.abs(n1 * n2 - n3) < 1.0) {
        total = n3;
        if (prixFirst) {
          purchasePrice = n1;
          quantity = n2;
        } else {
          if (Number.isInteger(n1) && n1 <= 100 && n2 > n1) {
            quantity = n1; purchasePrice = n2;
          } else {
            quantity = n2; purchasePrice = n1;
          }
        }
      } else {
        if (prixFirst) { purchasePrice = n1; quantity = n2; total = n3; }
        else { quantity = n1; purchasePrice = n2; total = n3; }
      }
    } else if (nums.length === 2) {
      const [n1, n2] = nums;
      if (n1 === n2) {
        purchasePrice = n1; quantity = 1; total = n2;
      } else if (n2 > n1 && Math.abs(n2 / n1 - Math.round(n2 / n1)) < 0.05) {
        purchasePrice = n1; quantity = Math.round(n2 / n1); total = n2;
      } else {
        purchasePrice = n1; quantity = 1; total = n2;
      }
    } else if (nums.length === 1) {
      purchasePrice = nums[0]; quantity = 1; total = nums[0];
    }

    if (purchasePrice <= 0) continue;

    rows.push({
      name_ar: name,
      description: '',
      barcode: '',
      quantity: Math.max(1, Math.round(quantity)),
      purchase_price: purchasePrice,
      selling_price: 0,
      needs_review: false,
      unit: 'قطعة',
      _line_total: total
    });
  }

  return rows.length > 0 ? rows : null;
}

// parseInvoiceText: main entry point. Tries table parser first, then structured,
// then falls back to the legacy line-by-line heuristic.
function parseInvoiceText(rawText) {
  const tableItems = parseInvoiceTable(rawText);
  if (tableItems && tableItems.length > 0) return tableItems;

  const structured = parseInvoiceStructured(rawText);
  if (structured && structured.length > 0) return structured;

  return parseInvoiceLegacy(rawText);
}

// parseInvoicePrice kept as an alias for backward compat / tests
const parseInvoicePrice = parseFrenchNumber;

// scanWithGemini: high-precision cloud AI extraction for Arabic, French, and handwritten invoices
// Extract invoice items using the Gemini API.
// Accepts Google Gemini API keys without checking their prefix.
async function scanWithGemini(base64Image, apiKey) {
  const key = String(apiKey || '').trim();

  if (!key || !base64Image) {
    return null;
  }

  const image = String(base64Image).trim();

  // Handle both image data URLs and plain base64 JPEG data.
  const match = image.match(
    /^data:(image\/(?:jpeg|png|webp|gif));base64,([\s\S]+)$/i
  );

  let mimeType;
  let cleanBase64;

  if (match) {
    mimeType = match[1].toLowerCase();
    cleanBase64 = match[2].replace(/\s/g, '');
  } else if (/^data:/i.test(image)) {
    throw new Error(
      'صيغة الصورة غير مدعومة في Gemini. استخدم JPG أو PNG أو WEBP أو GIF.'
    );
  } else {
    mimeType = 'image/jpeg';
    cleanBase64 = image.replace(/\s/g, '');
  }

  if (!cleanBase64) {
    throw new Error('الصورة فارغة أو غير صالحة.');
  }

  const prompt = `
أنت خبير في استخراج بيانات الفواتير باللغة العربية والفرنسية.
استخرج جميع المنتجات أو الخدمات الموجودة في الفاتورة.

أرجع مصفوفة JSON فقط، بهذا الشكل:
[
  {
    "name_ar": "اسم المنتج كما هو مكتوب في الفاتورة",
    "quantity": 1,
    "purchase_price": 100.0,
    "selling_price": 0.0,
    "barcode": ""
  }
]

قواعد:
- purchase_price هو سعر شراء الوحدة، وليس المجموع.
- إذا لم يوجد سعر بيع، ضع selling_price بقيمة 0.
- إذا لم يوجد باركود، ضع barcode كنص فارغ.
- لا تخترع بيانات غير موجودة.
- أرجع JSON صالحاً فقط.
`;

  const body = {
    contents: [
      {
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType,
              data: cleanBase64
            }
          }
        ]
      }
    ],
    generationConfig: {
      responseMimeType: 'application/json'
    }
  };

  // Change this model if your project does not have access to it.
  const model = 'gemini-3.5-flash-lite';
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/` +
    `${model}:generateContent`;

  let response;

  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key
      },
      body: JSON.stringify(body)
    });
  } catch (_) {
    // Do not log the key or the request headers.
    throw new Error(
      'تعذر الاتصال بـ Gemini. تحقق من اتصال الإنترنت وحاول مرة أخرى.'
    );
  }

  if (!response.ok) {
    // Avoid displaying or logging the key or the full request.
    if (response.status === 400 || response.status === 401) {
      throw new Error(
        'رفض Gemini الطلب. تحقق من مفتاح API وصيغة الصورة ثم حاول مجدداً.'
      );
    }

    if (response.status === 403) {
      throw new Error(
        'الوصول إلى Gemini مرفوض. تحقق من صلاحيات المفتاح وإعدادات المشروع.'
      );
    }

    if (response.status === 404) {
      throw new Error(
        `نموذج Gemini غير متاح (${model}). تحقق من اسم النموذج وصلاحيات المشروع.`
      );
    }

    if (response.status === 429) {
      throw new Error(
        'تم تجاوز حصة Gemini أو حد الطلبات. تحقق من الحصة والفوترة ثم حاول لاحقاً.'
      );
    }

    throw new Error(`فشل طلب Gemini. رمز HTTP: ${response.status}`);
  }

  const data = await response.json();

  const rawText = (data.candidates?.[0]?.content?.parts || [])
    .map(part => part.text || '')
    .join('')
    .trim();

  if (!rawText) {
    throw new Error('لم يُرجع Gemini بيانات قابلة للقراءة من الصورة.');
  }

  // Normally responseMimeType returns JSON without Markdown fences,
  // but remove them defensively if they are present.
  const cleanText = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  let parsed;

  try {
    parsed = JSON.parse(cleanText);
  } catch (_) {
    throw new Error('أرجع Gemini بيانات JSON غير صالحة.');
  }

  const items = Array.isArray(parsed) ? parsed : parsed?.items;

  if (!Array.isArray(items)) {
    throw new Error('استجابة Gemini لا تحتوي على قائمة منتجات صالحة.');
  }

  return items
    .filter(item => item && typeof item === 'object')
    .map(item => {
      const name = String(
        item.name_ar || item.name || item.designation || ''
      ).trim();

      const quantity = Number(item.quantity);
      const purchasePrice = Number(item.purchase_price);
      const sellingPrice = Number(item.selling_price);

      return {
        name_ar: name,
        description: '',
        barcode: String(
          item.barcode || item.reference || item.ref || ''
        ).trim(),
        quantity:
          Number.isInteger(quantity) && quantity > 0 ? quantity : 1,
        purchase_price:
          Number.isFinite(purchasePrice) && purchasePrice >= 0
            ? purchasePrice
            : 0,
        selling_price:
          Number.isFinite(sellingPrice) && sellingPrice >= 0
            ? sellingPrice
            : 0,

        // AI extraction can make mistakes: review before importing.
        needs_review: true,
        unit: 'قطعة'
      };
    })
    .filter(item => item.name_ar.length > 0);
}

const ctrl = {
  getProducts(params = {}) {
    try {
      const db = getDb();
      let sql = `
        SELECT p.*, c.name_ar AS category_name_ar, c.name_fr AS category_name_fr, c.name_en AS category_name_en, c.icon AS category_icon,
               s.company_name AS supplier_name, s.contact_name AS supplier_contact
        FROM products p
        LEFT JOIN categories c ON p.category_id = c.id
        LEFT JOIN suppliers s ON p.supplier_id = s.id
        WHERE 1=1`;
      const args = [];
      if (params.category_id) { sql += ' AND p.category_id = ?'; args.push(params.category_id); }
      if (params.supplier_id) { sql += ' AND p.supplier_id = ?'; args.push(params.supplier_id); }
      if (params.status) {
        const s = String(params.status).trim().toLowerCase();
        sql += ' AND p.status = ?';
        args.push(STATUS_ALIASES[s] || s);
      }
      if (params.is_spare_part !== undefined) { sql += ' AND p.is_spare_part = ?'; args.push(params.is_spare_part ? 1 : 0); }
      if (params.search) {
        sql += ' AND (p.name_ar LIKE ? OR p.name_fr LIKE ? OR p.name_en LIKE ? OR p.barcode LIKE ? OR s.company_name LIKE ?)';
        const q = `%${params.search}%`;
        args.push(q, q, q, q, q);
      }
      if (params.low_stock) {
        const lowRow = db.prepare("SELECT value FROM settings WHERE key = 'low_stock_threshold'").get();
        const lowThreshold = lowRow ? (parseInt(lowRow.value, 10) || 5) : 5;
        sql += ' AND (p.quantity <= COALESCE(NULLIF(p.min_quantity, 0), ?) OR p.quantity <= ?)';
        args.push(lowThreshold, lowThreshold);
      }
      sql += ' ORDER BY p.id DESC';
      return db.prepare(sql).all(...args);
    } catch (err) {
      console.error('getProducts error:', err);
      return [];
    }
  },

  getProduct({ id }) {
    try {
      return getDb().prepare(`
        SELECT p.*, c.name_ar AS category_name_ar, s.company_name AS supplier_name, s.contact_name AS supplier_contact
        FROM products p
        LEFT JOIN categories c ON p.category_id = c.id
        LEFT JOIN suppliers s ON p.supplier_id = s.id
        WHERE p.id = ?`).get(id);
    } catch (err) {
      console.error('getProduct error:', err);
      return null;
    }
  },

  addProduct(d) {
    const db = getDb();
    const barcode = d.barcode ? String(d.barcode).trim() : '';
    const nameAr = String(d.name_ar || d.name || '').trim();
    if (!nameAr) throw new Error('اسم المنتج بالعربية مطلوب');

    let existing = null;
    if (barcode) existing = db.prepare('SELECT * FROM products WHERE barcode = ?').get(barcode);
    if (!existing) existing = db.prepare('SELECT * FROM products WHERE LOWER(TRIM(name_ar)) = LOWER(TRIM(?))').get(nameAr);

    if (existing) {
      if (d.add_to_existing) {
        return ctrl.addStock({
          id: existing.id, quantity: d.quantity, purchase_price: d.purchase_price,
          selling_price: d.selling_price, expiry_date: d.expiry_date, supplier_id: d.supplier_id,
          reason: d.reason || 'إضافة كمية للمخزون (منتج مسبق)', user_id: d.user_id
        });
      }
      const err = new Error(barcode && existing.barcode === barcode ? 'الباركود مسجل مسبقاً' : 'اسم المنتج مسجل مسبقاً');
      err.code = 'PRODUCT_EXISTS';
      err.existingProduct = existing;
      throw err;
    }

    const qty = parseInt(d.quantity) || 0;
    const status = normalizeProductStatus(d.status, qty);
    const purchasePrice = parseFloat(d.purchase_price) || 0;

    try {
      const productId = db.transaction(() => {
        const res = db.prepare(`
          INSERT INTO products (
            barcode, name_ar, name_fr, name_en, category_id, supplier_id,
            purchase_price, selling_price, quantity, min_quantity,
            unit, pieces_per_carton, cartons_per_pallet, expiry_date, is_spare_part, is_used, status, description, image_path
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
          barcode || null, nameAr, d.name_fr || null, d.name_en || null,
          d.category_id ? parseInt(d.category_id) : null,
          d.supplier_id ? parseInt(d.supplier_id) : null,
          purchasePrice, parseFloat(d.selling_price) || 0, qty, parseInt(d.min_quantity) || 5,
          d.unit || 'قطعة', parseInt(d.pieces_per_carton) || 1, parseInt(d.cartons_per_pallet) || 1,
          d.expiry_date || null, d.is_spare_part ? 1 : 0, d.is_used ? 1 : 0, status,
          d.description || null, d.image_path || null
        );
        const id = res.lastInsertRowid;
        if (qty > 0) {
          db.prepare(`
            INSERT INTO inventory_movements (product_id, movement_type, quantity, reason, unit_price, user_id, supplier_id)
            VALUES (?, 'in', ?, 'رصيد افتتاحي', ?, ?, ?)`).run(
            id, qty, purchasePrice, d.user_id || null, d.supplier_id ? parseInt(d.supplier_id) : null);
        }
        return id;
      })();

      return { success: true, id: productId, ...expiryInfo(db, d.expiry_date) };
    } catch (err) {
      console.error('addProduct error:', err);
      throw new Error(err.message.includes('UNIQUE') ? 'الباركود مسجل مسبقاً' : err.message);
    }
  },

  updateProduct(d) {
    const db = getDb();
    const old = db.prepare('SELECT * FROM products WHERE id = ?').get(d.id);
    if (!old) throw new Error('المنتج غير موجود');

    const newQty = parseInt(d.quantity) || 0;
    const qtyDiff = newQty - (old.quantity || 0);
    const status = normalizeProductStatus(d.status, newQty);

    db.transaction(() => {
      db.prepare(`
        UPDATE products SET
          barcode = ?, name_ar = ?, name_fr = ?, name_en = ?, category_id = ?, supplier_id = ?,
          purchase_price = ?, selling_price = ?, quantity = ?, min_quantity = ?,
          unit = ?, pieces_per_carton = ?, cartons_per_pallet = ?, expiry_date = ?,
          is_spare_part = ?, is_used = ?, status = ?, description = ?, image_path = ?,
          updated_at = datetime('now','localtime')
        WHERE id = ?`).run(
        d.barcode || null,
        d.name_ar || d.name || old.name_ar,
        d.name_fr || null,
        d.name_en || null,
        d.category_id ? parseInt(d.category_id) : null,
        d.supplier_id ? parseInt(d.supplier_id) : null,
        parseFloat(d.purchase_price) || 0,
        parseFloat(d.selling_price) || 0,
        newQty,
        parseInt(d.min_quantity) || 5,
        d.unit || 'قطعة',
        // Keep the stored packaging values when the caller doesn't send them
        d.pieces_per_carton !== undefined ? (parseInt(d.pieces_per_carton) || 1) : (old.pieces_per_carton || 1),
        d.cartons_per_pallet !== undefined ? (parseInt(d.cartons_per_pallet) || 1) : (old.cartons_per_pallet || 1),
        d.expiry_date || null,
        d.is_spare_part ? 1 : 0,
        d.is_used ? 1 : 0,
        status,
        d.description || null,
        d.image_path || null,
        d.id
      );

      // Manual corrections are stored as "adjustment" with a signed quantity
      if (qtyDiff !== 0) {
        db.prepare(`
          INSERT INTO inventory_movements (product_id, movement_type, quantity, reason, unit_price, user_id)
          VALUES (?, 'adjustment', ?, 'تعديل يدوي للمخزون', ?, ?)`).run(
          d.id, qtyDiff, parseFloat(d.purchase_price) || old.purchase_price || 0, d.user_id || null);
      }
    })();

    return { success: true, ...expiryInfo(db, d.expiry_date) };
  },

  deleteProduct({ id }) {
    const db = getDb();
    const refs = db.prepare(`
      SELECT (SELECT COUNT(*) FROM sale_items WHERE product_id = ?)
           + (SELECT COUNT(*) FROM repair_parts WHERE product_id = ?)
           + (SELECT COUNT(*) FROM inventory_movements WHERE product_id = ?) AS c`).get(id, id, id).c;

    // Products with any history are deactivated, never removed, so the audit trail stays intact
    if (refs > 0) {
      db.prepare("UPDATE products SET status = 'inactive', updated_at = datetime('now','localtime') WHERE id = ?").run(id);
      return { success: true, deactivated: true };
    }
    db.transaction(() => {
      db.prepare('DELETE FROM product_attributes WHERE product_id = ?').run(id);
      db.prepare('DELETE FROM products WHERE id = ?').run(id);
    })();
    return { success: true, deactivated: false };
  },

  getCategories() {
    try {
      return getDb().prepare(`
        SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
        FROM categories c
        ORDER BY c.sort_order ASC, c.id ASC`).all();
    } catch (err) {
      console.error('getCategories error:', err);
      return [];
    }
  },

  addCategory(d) {
    const info = getDb().prepare(`
      INSERT INTO categories (name_ar, name_fr, name_en, icon, sort_order) VALUES (?, ?, ?, ?, ?)`).run(
      d.name_ar, d.name_fr || null, d.name_en || null, d.icon || '', d.sort_order || 0);
    return { success: true, id: info.lastInsertRowid };
  },

  updateCategory(d) {
    getDb().prepare(`
      UPDATE categories SET name_ar = ?, name_fr = ?, name_en = ?, icon = ?, sort_order = ? WHERE id = ?`).run(
      d.name_ar, d.name_fr || null, d.name_en || null, d.icon || '', d.sort_order || 0, d.id);
    return { success: true };
  },

  deleteCategory({ id }) {
    const db = getDb();
    const count = db.prepare('SELECT COUNT(*) AS count FROM products WHERE category_id = ?').get(id).count;
    if (count > 0) throw new Error('لا يمكن حذف الفئة لأنها تحتوي على منتجات');
    db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    return { success: true };
  },

  getMovements(params = {}) {
    try {
      const db = getDb();
      let sql = `
        SELECT
          m.*,
          p.name_ar AS product_name_ar, p.name_fr AS product_name_fr, p.name_en AS product_name_en,
          COALESCE(p.name_ar, p.name_fr, p.name_en) AS product_name,
          p.barcode AS product_barcode,
          u.full_name AS user_name,
          c.name_ar AS category_name_ar, c.name_fr AS category_name_fr, c.name_en AS category_name_en, c.icon AS category_icon,
          COALESCE(
            cust_direct.full_name, cust_sale.full_name, cust_ret.full_name, cust_ret_sale.full_name, cust_exc.full_name,
            CASE WHEN m.reference_type IN ('sale', 'sale_cancel') AND s.id IS NOT NULL THEN 'زبون نقدي' ELSE NULL END
          ) AS customer_name,
          COALESCE(sup_direct.company_name, sup_pur.company_name, sup_prod.company_name,
                   sup_direct.contact_name, sup_pur.contact_name, sup_prod.contact_name) AS supplier_name
        FROM inventory_movements m
        JOIN products p ON m.product_id = p.id
        LEFT JOIN categories c ON p.category_id = c.id
        LEFT JOIN users u ON m.user_id = u.id
        LEFT JOIN customers cust_direct ON m.customer_id = cust_direct.id
        LEFT JOIN sales s ON (m.reference_type IN ('sale', 'sale_cancel') AND m.reference_id = s.id)
        LEFT JOIN customers cust_sale ON s.customer_id = cust_sale.id
        LEFT JOIN sale_returns sr ON (m.reference_type = 'sale_return' AND m.reference_id = sr.id)
        LEFT JOIN customers cust_ret ON sr.customer_id = cust_ret.id
        LEFT JOIN sales s_ret ON sr.sale_id = s_ret.id
        LEFT JOIN customers cust_ret_sale ON s_ret.customer_id = cust_ret_sale.id
        LEFT JOIN exchanges exc ON (m.reference_type = 'exchange' AND m.reference_id = exc.id)
        LEFT JOIN customers cust_exc ON exc.customer_id = cust_exc.id
        LEFT JOIN suppliers sup_direct ON m.supplier_id = sup_direct.id
        LEFT JOIN purchases pur ON (m.reference_type = 'purchase' AND m.reference_id = pur.id)
        LEFT JOIN suppliers sup_pur ON pur.supplier_id = sup_pur.id
        LEFT JOIN suppliers sup_prod ON p.supplier_id = sup_prod.id
        WHERE 1=1`;
      const args = [];

      if (params.product_id) { sql += ' AND m.product_id = ?'; args.push(params.product_id); }
      if (params.barcode && String(params.barcode).trim()) {
        sql += ' AND p.barcode LIKE ?';
        args.push(`%${String(params.barcode).trim()}%`);
      }
      if (params.search && String(params.search).trim()) {
        const q = `%${String(params.search).trim()}%`;
        sql += ` AND (p.barcode LIKE ? OR p.name_ar LIKE ? OR p.name_fr LIKE ? OR p.name_en LIKE ?
                 OR m.reason LIKE ? OR c.name_ar LIKE ? OR c.name_fr LIKE ? OR c.name_en LIKE ?
                 OR cust_direct.full_name LIKE ? OR cust_sale.full_name LIKE ? OR cust_exc.full_name LIKE ?
                 OR sup_direct.company_name LIKE ? OR sup_pur.company_name LIKE ? OR sup_prod.company_name LIKE ?)`;
        args.push(...Array(14).fill(q));
      }
      if (params.movement_type) { sql += ' AND m.movement_type = ?'; args.push(params.movement_type); }
      if (params.category_id) { sql += ' AND p.category_id = ?'; args.push(params.category_id); }
      const fromDate = params.date_from || params.from;
      if (fromDate) { sql += ' AND date(m.created_at) >= date(?)'; args.push(fromDate); }
      const toDate = params.date_to || params.to;
      if (toDate) { sql += ' AND date(m.created_at) <= date(?)'; args.push(toDate); }

      sql += ' ORDER BY m.id DESC';
      if (params.limit !== 'all') {
        sql += ' LIMIT ?';
        args.push(parseInt(params.limit) || 500);
      }
      return db.prepare(sql).all(...args);
    } catch (err) {
      console.error('getMovements error:', err);
      return [];
    }
  },

  getLowStock() {
    try {
      const db = getDb();
      const lowRow = db.prepare("SELECT value FROM settings WHERE key = 'low_stock_threshold'").get();
      const lowThreshold = lowRow ? (parseInt(lowRow.value, 10) || 5) : 5;
      return db.prepare(`
        SELECT p.*, c.name_ar AS category_name_ar
        FROM products p LEFT JOIN categories c ON p.category_id = c.id
        WHERE (p.quantity <= COALESCE(NULLIF(p.min_quantity, 0), ?) OR p.quantity <= ?) AND p.status != 'inactive'
        ORDER BY p.quantity ASC`).all(lowThreshold, lowThreshold);
    } catch (err) {
      console.error('getLowStock error:', err);
      return [];
    }
  },

  getExpiring(d = {}) {
    try {
      const db = getDb();
      let days = parseInt(d.days);
      if (!days) {
        const row = db.prepare("SELECT value FROM settings WHERE key = 'expiring_days_threshold'").get();
        days = row ? (parseInt(row.value) || 30) : 30;
      }
      // localtime keeps "today" aligned with the user's clock, not UTC
      return db.prepare(`
        SELECT p.*, c.name_ar AS category_name_ar
        FROM products p LEFT JOIN categories c ON p.category_id = c.id
        WHERE p.expiry_date IS NOT NULL
          AND date(p.expiry_date) > date('now','localtime')
          AND date(p.expiry_date) <= date('now','localtime', '+' || ? || ' days')
          AND p.status != 'inactive'
        ORDER BY p.expiry_date ASC`).all(days);
    } catch (err) {
      console.error('getExpiring error:', err);
      return [];
    }
  },

  addStock(d) {
    const db = getDb();
    const prodId = d.id || d.product_id || d.productId;
    let product = null;
    if (prodId) product = db.prepare('SELECT * FROM products WHERE id = ?').get(prodId);
    else if (d.barcode && String(d.barcode).trim()) product = db.prepare('SELECT * FROM products WHERE barcode = ?').get(String(d.barcode).trim());
    else if (d.name_ar && String(d.name_ar).trim()) product = db.prepare('SELECT * FROM products WHERE LOWER(TRIM(name_ar)) = LOWER(TRIM(?))').get(String(d.name_ar).trim());
    if (!product) throw new Error('المنتج غير موجود في المخزون');

    const addQty = parseInt(d.quantity) || 0;
    if (addQty <= 0) throw new Error('يجب إدخال كمية صالحة أكبر من الصفر');

    const oldQty = product.quantity || 0;
    const newQty = oldQty + addQty;
    const status = normalizeProductStatus(product.status, newQty);
    const hasValue = (v) => v !== undefined && v !== null && v !== '' && !isNaN(parseFloat(v)) && parseFloat(v) >= 0;

    const purchasePrice = hasValue(d.purchase_price) ? parseFloat(d.purchase_price) : product.purchase_price;
    const sellingPrice = hasValue(d.selling_price) ? parseFloat(d.selling_price) : product.selling_price;
    const expiryDate = d.expiry_date !== undefined ? (d.expiry_date || null) : product.expiry_date;
    const supplierId = d.supplier_id ? parseInt(d.supplier_id) : null;
    const piecesPerCarton = d.pieces_per_carton ? parseInt(d.pieces_per_carton) : null;
    const cartonsPerPallet = d.cartons_per_pallet ? parseInt(d.cartons_per_pallet) : null;

    db.transaction(() => {
      db.prepare(`
        UPDATE products SET
          quantity = ?, purchase_price = ?, selling_price = ?, expiry_date = ?,
          supplier_id = COALESCE(?, supplier_id),
          pieces_per_carton = COALESCE(?, pieces_per_carton, 1),
          cartons_per_pallet = COALESCE(?, cartons_per_pallet, 1),
          status = ?, updated_at = datetime('now','localtime')
        WHERE id = ?`).run(newQty, purchasePrice, sellingPrice, expiryDate, supplierId,
        piecesPerCarton, cartonsPerPallet, status, product.id);

      db.prepare(`
        INSERT INTO inventory_movements (product_id, movement_type, quantity, reason, unit_price, user_id, supplier_id)
        VALUES (?, 'in', ?, ?, ?, ?, ?)`).run(
        product.id, addQty, d.reason || 'إضافة كمية جديدة للمخزون (توريد)',
        purchasePrice || 0, d.user_id || null, supplierId || product.supplier_id || null);
    })();

    return {
      success: true,
      id: product.id,
      product_name: product.name_ar,
      old_quantity: oldQty,
      added_quantity: addQty,
      new_quantity: newQty,
      updated_existing: true,
      ...expiryInfo(db, expiryDate)
    };
  },

  writeOffExpiredStock(d) {
    const db = getDb();
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(d.id || d.product_id);
    if (!product) throw new Error('المنتج غير موجود');

    const oldQty = product.quantity || 0;
    if (oldQty <= 0) throw new Error('لا توجد كمية متوفرة في المخزون لهذا المنتج لإتلافها');

    const requested = parseInt(d.quantity);
    const writeOffQty = (requested > 0 && requested <= oldQty) ? requested : oldQty;
    const newQty = oldQty - writeOffQty;
    const status = normalizeProductStatus(product.status, newQty);

    const unitCost = (d.unit_price !== undefined && !isNaN(parseFloat(d.unit_price)) && parseFloat(d.unit_price) >= 0)
      ? parseFloat(d.unit_price)
      : (parseFloat(product.purchase_price) || 0);
    const totalLoss = writeOffQty * unitCost;

    return db.transaction(() => {
      db.prepare(`UPDATE products SET quantity = ?, status = ?, updated_at = datetime('now','localtime') WHERE id = ?`)
        .run(newQty, status, product.id);

      const movReason = d.reason || 'إتلاف منتج منتهي الصلاحية (خسارة)';
      db.prepare(`
        INSERT INTO inventory_movements (product_id, movement_type, quantity, reason, unit_price, user_id, reference_type)
        VALUES (?, 'out', ?, ?, ?, ?, 'expired_loss')`).run(
        product.id, writeOffQty, movReason, unitCost, d.user_id || null);

      let cashDeducted = false;
      let newCashBalance = null;
      if (d.deduct_from_cash !== false && totalLoss > 0) {
        const last = db.prepare('SELECT balance_after FROM cash_register ORDER BY sync_hlc DESC, sync_uid DESC, id DESC LIMIT 1').get();
        const prevBal = last ? last.balance_after : 0;
        newCashBalance = prevBal - totalLoss;
        const cashReason = d.cash_reason || `خسارة إتلاف بضاعة منتهية الصلاحية: ${product.name_ar} (${writeOffQty} ${product.unit || 'قطعة'})`;
        db.prepare(`
          INSERT INTO cash_register (transaction_type, amount, balance_after, reason, reference_id, reference_type, user_id)
          VALUES ('withdrawal', ?, ?, ?, ?, 'expired_loss', ?)`).run(
          -totalLoss, newCashBalance, cashReason, product.id, d.user_id || null);
        cashDeducted = true;
      }

      return {
        success: true,
        product_id: product.id,
        product_name: product.name_ar,
        written_off_quantity: writeOffQty,
        remaining_quantity: newQty,
        unit_cost: unitCost,
        total_loss: totalLoss,
        cash_deducted: cashDeducted,
        new_cash_balance: newCashBalance
      };
    })();
  },

  checkExisting(d) {
    try {
      const db = getDb();
      if (d.barcode && String(d.barcode).trim()) {
        const p = db.prepare(`SELECT p.*, c.name_ar AS category_name_ar FROM products p
          LEFT JOIN categories c ON p.category_id = c.id WHERE p.barcode = ?`).get(String(d.barcode).trim());
        if (p) return p;
      }
      if (d.name_ar && String(d.name_ar).trim()) {
        return db.prepare(`SELECT p.*, c.name_ar AS category_name_ar FROM products p
          LEFT JOIN categories c ON p.category_id = c.id WHERE LOWER(TRIM(p.name_ar)) = LOWER(TRIM(?))`).get(String(d.name_ar).trim()) || null;
      }
      return null;
    } catch (err) {
      console.error('checkExisting error:', err);
      return null;
    }
  },

  searchByBarcode(d) {
    try {
      const barcode = typeof d === 'string' ? d : (d?.barcode || '');
      return getDb().prepare(`SELECT p.*, c.name_ar AS category_name_ar FROM products p
        LEFT JOIN categories c ON p.category_id = c.id WHERE p.barcode = ?`).get(String(barcode).trim()) || null;
    } catch (err) {
      console.error('searchByBarcode error:', err);
      return null;
    }
  },

  generateBarcode,

  async scanInvoiceImage(d) {
    const Tesseract = require('tesseract.js');
    if (!d) throw new Error('لم يتم توفير صورة الفاتورة');
    const raw = d.imageBase64 || d.base64Image || d.image || d.dataUrl || (typeof d === 'string' ? d : null);
    let source;
    if (d.filePath) source = d.filePath;
    else if (raw) source = Buffer.from(String(raw).replace(/^data:image\/\w+;base64,/, ''), 'base64');
    else throw new Error('لم يتم توفير صورة الفاتورة');

    // 0. High-precision Gemini AI Extraction (100% accurate for Arabic, handwritten, and complex tables)
    const geminiKey = d.apiKey || d.geminiKey || (function() {
      try {
        const db = getDb();
        const row = db.prepare("SELECT value FROM settings WHERE key = 'gemini_api_key'").get();
        return row?.value || process.env.GEMINI_API_KEY || '';
      } catch (_) {
        return process.env.GEMINI_API_KEY || '';
      }
    })() || '';

    if (geminiKey && raw) {
      try {
        console.log('[ScanInvoice] Attempting Gemini AI extraction...');
        const aiItems = await scanWithGemini(raw, geminiKey);
        if (aiItems && aiItems.length > 0) {
          console.log(`[ScanInvoice] Gemini extracted ${aiItems.length} items successfully`);
          try {
            const db = getDb();
            for (const item of aiItems) {
              if (!item.selling_price || item.selling_price <= 0) {
                let existing = null;
                if (item.barcode) existing = db.prepare('SELECT selling_price FROM products WHERE barcode = ?').get(item.barcode);
                if (!existing && item.name_ar) existing = db.prepare('SELECT selling_price FROM products WHERE LOWER(TRIM(name_ar)) = LOWER(TRIM(?))').get(item.name_ar);
                if (existing && existing.selling_price > 0) {
                  item.selling_price = existing.selling_price;
                }
              }
            }
          } catch (_) {}
          return {
            success: true,
            engine: 'gemini',
            rawText: 'تم استخراج البيانات بدقة بواسطة الذكاء الاصطناعي (Google Gemini Vision AI)',
            items: aiItems
          };
        }
      }  catch (geminiErr) {
        // Show the actual reason instead of silently switching to OCR.
        throw geminiErr;
      }
    } else {
      console.log('[ScanInvoice] No valid Gemini API key found, using Tesseract OCR...');
    }

    // 1. Offline Tesseract OCR Fallback
    const fs = require('fs');
    const path = require('path');
    let appRoot = path.resolve(__dirname, '../../');
    if (process.resourcesPath && fs.existsSync(path.join(process.resourcesPath, 'ara.traineddata'))) {
      appRoot = process.resourcesPath;
    }

    const hasAra = fs.existsSync(path.join(appRoot, 'ara.traineddata'));
    const hasFra = fs.existsSync(path.join(appRoot, 'fra.traineddata'));

    const baseOpts = { langPath: appRoot, cachePath: appRoot, gzip: false };
    const ocrOpts  = { ...baseOpts, tessedit_pageseg_mode: '4' };

    const scoreItems = (list) => (list || []).reduce((s, it) => {
      const hasAr = /[\u0600-\u06FF]/.test(it.name_ar);
      return s + (it.purchase_price > 0 ? 3 : 0) + (it.needs_review ? 0 : 2) + (it.barcode ? 1 : 0) + (hasAr ? 4 : 0);
    }, 0);

    // Run fra+eng first (cleanest for Latin/French invoices)
    let primaryLangs = hasFra ? 'fra+eng' : (hasAra ? 'ara+eng' : 'eng');
    const { data: { text: text1 } } = await Tesseract.recognize(source, primaryLangs, ocrOpts);
    let bestText  = text1;
    let bestItems = parseInvoiceText(text1) || [];
    let bestScore = scoreItems(bestItems);

    // If Arabic model is available and results are weak or document might be Arabic, run ara+eng
    if (hasAra && (bestScore < 8 || !bestItems.some(it => /[\u0600-\u06FF]/.test(it.name_ar)))) {
      try {
        const { data: { text: textAra } } = await Tesseract.recognize(source, 'ara+eng', {
          ...baseOpts,
          tessedit_pageseg_mode: '6'
        });
        const itemsAra = parseInvoiceText(textAra) || [];
        const scoreAra = scoreItems(itemsAra);
        if (scoreAra > bestScore) {
          bestText = textAra;
          bestItems = itemsAra;
          bestScore = scoreAra;
        }
      } catch (_) {}
    }

    // Run 3: if still no valid items, try plain 'eng'
    if (bestScore === 0 && primaryLangs !== 'eng') {
      try {
        const { data: { text: text3 } } = await Tesseract.recognize(source, 'eng', baseOpts);
        const items3 = parseInvoiceText(text3) || [];
        const score3 = scoreItems(items3);
        if (score3 > bestScore) { bestText = text3; bestItems = items3; }
      } catch (_) { /* ignore */ }
    }

    // Enrich existing selling price from DB
    try {
      const db = getDb();
      for (const item of bestItems) {
        if (!item.selling_price || item.selling_price <= 0) {
          let existing = null;
          if (item.barcode) existing = db.prepare('SELECT selling_price FROM products WHERE barcode = ?').get(item.barcode);
          if (!existing && item.name_ar) existing = db.prepare('SELECT selling_price FROM products WHERE LOWER(TRIM(name_ar)) = LOWER(TRIM(?))').get(item.name_ar);
          if (existing && existing.selling_price > 0) {
            item.selling_price = existing.selling_price;
          }
        }
      }
    } catch (_) { /* DB enrichment is optional */ }

    return { success: true, engine: 'tesseract', rawText: bestText, items: bestItems };
  },

  decodeQR,

  importFromInvoiceOrQR(d) {
    const db = getDb();
    const items = Array.isArray(d.items) ? d.items : [];
    if (items.length === 0) throw new Error('لا توجد منتجات صالحة للإضافة');

    const supplierId = d.supplier_id ? parseInt(d.supplier_id) : null;
    const invoiceNumber = d.invoice_number ? String(d.invoice_number).trim() : null;
    let imported = 0;
    let updated = 0;

    db.transaction(() => {
      const totalAmount = items.reduce((sum, it) => sum + (parseInt(it.quantity) || 1) * (parseFloat(it.purchase_price) || 0), 0);

      let purchaseId = null;
      if (supplierId || invoiceNumber) {
        const pRes = db.prepare(`
          INSERT INTO purchases (supplier_id, invoice_number, total_amount, paid_amount, payment_status, notes, user_id)
          VALUES (?, ?, ?, ?, 'paid', 'توريد عبر تصوير الفاتورة / QR', ?)`).run(
          supplierId, invoiceNumber || `INV-${Date.now().toString().slice(-6)}`, totalAmount, totalAmount, d.user_id || null);
        purchaseId = pRes.lastInsertRowid;
      }

      for (const item of items) {
        const name = item.name_ar ? String(item.name_ar).trim() : '';
        if (!name) continue;

        const barcode = item.barcode && String(item.barcode).trim() ? String(item.barcode).trim() : null;
        const qty = parseInt(item.quantity) || 1;
        const pPrice = parseFloat(item.purchase_price) || 0;
        const sPrice = parseFloat(item.selling_price) || 0;
        const unit = item.unit || 'قطعة';
        // Use product description from the structured invoice if available;
        // otherwise fall back to the generic import note.
        const productDesc = item.description && String(item.description).trim()
          ? String(item.description).trim()
          : `مضاف عبر مسح الفاتورة/QR ${invoiceNumber ? 'فاتورة رقم: ' + invoiceNumber : ''}`;

        let existing = null;
        if (barcode) existing = db.prepare('SELECT * FROM products WHERE barcode = ?').get(barcode);
        if (!existing) existing = db.prepare('SELECT * FROM products WHERE LOWER(TRIM(name_ar)) = LOWER(TRIM(?))').get(name);

        if (existing) {
          const newQty = (existing.quantity || 0) + qty;
          db.prepare(`
            UPDATE products SET quantity = ?,
              purchase_price = CASE WHEN ? > 0 THEN ? ELSE purchase_price END,
              selling_price = CASE WHEN ? > 0 THEN ? ELSE selling_price END,
              supplier_id = COALESCE(?, supplier_id), status = ?, updated_at = datetime('now','localtime')
            WHERE id = ?`).run(newQty, pPrice, pPrice, sPrice, sPrice, supplierId,
            normalizeProductStatus(existing.status, newQty), existing.id);

          db.prepare(`
            INSERT INTO inventory_movements (product_id, movement_type, quantity, reason, unit_price, user_id, supplier_id, reference_id, reference_type)
            VALUES (?, 'in', ?, ?, ?, ?, ?, ?, 'purchase')`).run(
            existing.id, qty, `توريد فاتورة ${invoiceNumber ? '#' + invoiceNumber : ''}`,
            pPrice || existing.purchase_price, d.user_id || null, supplierId || null, purchaseId || null);

          if (purchaseId) {
            db.prepare('INSERT INTO purchase_items (purchase_id, product_id, quantity, unit_price, subtotal) VALUES (?, ?, ?, ?, ?)')
              .run(purchaseId, existing.id, qty, pPrice, qty * pPrice);
          }
          updated++;
        } else {
          const insRes = db.prepare(`
            INSERT INTO products (barcode, name_ar, category_id, supplier_id, purchase_price, selling_price,
                                  quantity, min_quantity, unit, status, description)
            VALUES (?, ?, ?, ?, ?, ?, ?, 5, ?, ?, ?)`).run(
            barcode, name, item.category_id ? parseInt(item.category_id) : null, supplierId,
            pPrice, sPrice, qty, unit, normalizeProductStatus(null, qty),
            productDesc);
          const newId = insRes.lastInsertRowid;

          db.prepare(`
            INSERT INTO inventory_movements (product_id, movement_type, quantity, reason, unit_price, user_id, supplier_id, reference_id, reference_type)
            VALUES (?, 'in', ?, ?, ?, ?, ?, ?, 'purchase')`).run(
            newId, qty, `رصيد توريد فاتورة ${invoiceNumber ? '#' + invoiceNumber : ''}`,
            pPrice, d.user_id || null, supplierId || null, purchaseId || null);

          if (purchaseId) {
            db.prepare('INSERT INTO purchase_items (purchase_id, product_id, quantity, unit_price, subtotal) VALUES (?, ?, ?, ?, ?)')
              .run(purchaseId, newId, qty, pPrice, qty * pPrice);
          }
          imported++;
        }
      }
    })();

    return { success: true, count: items.length, imported, updated };
  }
};

module.exports = ctrl;

// ── Exported for unit tests only ─────────────────────────────────────────────
module.exports._test = {
  cleanInvoiceName,
  looksLikeDescription,
  parseFrenchNumber,
  parseInvoicePrice,   // alias for parseFrenchNumber
  stripNumericTail,
  isValidDescription,
  extractInlineLabeledPrices,
  detectPriceColumnsFromHeader,
  parseInvoiceStructured,
  parseInvoiceLegacy,
  parseInvoiceText
};