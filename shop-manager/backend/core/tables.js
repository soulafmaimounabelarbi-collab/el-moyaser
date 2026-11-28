// GENERATED from packages/core/src by scripts/copy-to-desktop.js. Edit the original, not this copy.
'use strict';
// =============================================================================
// Sync table registry
// -----------------------------------------------------------------------------
// One entry per table that is shared between devices. Columns are read from the
// database itself (PRAGMA table_info), so adding a column later needs no change
// here unless the column is special (a link, a running total, or device-local).
//
// kind
//   'record'  Editable data (customer, product, repair ticket...). Field-level
//             "latest edit wins" using hybrid logical clocks. Can be deleted.
//   'ledger'  Append-only money/stock history (sales, payments, cash and stock
//             movements). Inserted once, never deleted, never edited except the
//             columns listed in `mutable` (status fields that only move forward).
//
// fks        Column -> table it points to. Local integer ids are translated to
//            global uids when sent, and back when received.
// poly       Polymorphic link (reference_id + reference_type) -> table by type.
// derived    Running totals that are NOT sent. Each device keeps
//            `<column>_base` (sent, latest-edit-wins) and recomputes
//            column = base + sign * SUM(history rows). Concurrent offline
//            changes therefore add up instead of overwriting each other.
// naturalUid SQL expression (over NEW.*) giving a deterministic uid, so the same
//            barcode / username / setting key created on two devices merges into
//            one row instead of breaking a UNIQUE constraint.
// local      Columns that stay on the device (never sent).
// localWhere SQL condition (over NEW.* / OLD.*) for rows that stay on the device.
// =============================================================================

// reference_type values written by the desktop controllers -> table they point at
const REFERENCE_TYPES = {
  sale: 'sales',
  sale_cancel: 'sales',
  sale_return: 'sale_returns',
  exchange: 'exchanges',
  exchange_cancel: 'exchanges',
  purchase: 'purchases',
  shift: 'shifts',
  repair_advance: 'repairs',
  repair_delivery: 'repairs',
  repair_cancel: 'repairs',
  repair: 'repairs',
  expired_loss: 'products',
  debt_payment: 'customer_debts',
  supplier_debt_payment: 'supplier_debts'
};

function referenceTable(type) {
  if (!type) return null;
  if (REFERENCE_TYPES[type]) return REFERENCE_TYPES[type];
  if (String(type).startsWith('repair')) return 'repairs';
  return null;
}

// Settings that describe this device, not the shop
const LOCAL_SETTING_KEYS = [
  'backup_path', 'backup_frequency', 'backup_last_run',
  'server_mode', 'server_ip', 'server_port',
  'sms_provider', 'sms_android_url', 'sms_android_key', 'sms_api_key', 'sms_auth_token', 'sms_sender_id',
  'printer_name', 'printer_type', 'printer_address', 'paper_size_device',
  'whatsapp_mode'
];

const sqlList = (arr) => arr.map((k) => `'${k.replace(/'/g, "''")}'`).join(',');

const SIGNED_MOVEMENT = "CASE m.movement_type WHEN 'in' THEN m.quantity WHEN 'out' THEN -m.quantity ELSE m.quantity END";

const TABLES = {
  users: {
    kind: 'record',
    naturalUid: "'u:' || lower(trim(NEW.username))",
    local: ['last_login']
  },
  categories: {
    kind: 'record',
    fks: { parent_id: 'categories' }
  },
  suppliers: {
    kind: 'record',
    derived: {
      total_debt: {
        sign: 1,
        sum: (id) => `(SELECT COALESCE(SUM(remaining_amount), 0) FROM supplier_debts WHERE supplier_id = ${id})`,
        children: [{ table: 'supplier_debts', fk: 'supplier_id' }]
      }
    }
  },
  products: {
    kind: 'record',
    naturalUid: "CASE WHEN NEW.barcode IS NOT NULL AND trim(NEW.barcode) <> '' THEN 'p:' || trim(NEW.barcode) END",
    fks: { category_id: 'categories', supplier_id: 'suppliers' },
    derived: {
      quantity: {
        sign: 1,
        sum: (id) => `(SELECT COALESCE(SUM(${SIGNED_MOVEMENT}), 0) FROM inventory_movements m WHERE m.product_id = ${id})`,
        children: [{ table: 'inventory_movements', fk: 'product_id' }]
      }
    }
  },
  product_attributes: {
    kind: 'record',
    fks: { product_id: 'products' }
  },
  customers: {
    kind: 'record',
    derived: {
      total_debt: {
        sign: 1,
        sum: (id) => `(SELECT COALESCE(SUM(remaining_amount), 0) FROM customer_debts WHERE customer_id = ${id})`,
        children: [{ table: 'customer_debts', fk: 'customer_id' }]
      }
    }
  },
  inventory_movements: {
    kind: 'ledger',
    fks: { product_id: 'products', user_id: 'users', supplier_id: 'suppliers', customer_id: 'customers' },
    poly: { idColumn: 'reference_id', typeColumn: 'reference_type' }
  },
  purchases: {
    kind: 'record',
    fks: { supplier_id: 'suppliers', user_id: 'users' }
  },
  purchase_items: {
    kind: 'record',
    fks: { purchase_id: 'purchases', product_id: 'products' }
  },
  sales: {
    kind: 'ledger',
    fks: { customer_id: 'customers', user_id: 'users' },
    // A cancellation or a return note only moves forward; amounts never change.
    mutable: ['payment_status', 'notes', 'cancelled_at']
  },
  sale_items: {
    kind: 'ledger',
    fks: { sale_id: 'sales', product_id: 'products' },
    // A hand-typed line can be linked to a product afterwards (official invoice -> inventory)
    mutable: ['product_id']
  },
  sale_returns: {
    kind: 'ledger',
    fks: { sale_id: 'sales', customer_id: 'customers', user_id: 'users' }
  },
  sale_return_items: {
    kind: 'ledger',
    fks: { return_id: 'sale_returns', sale_item_id: 'sale_items', product_id: 'products' }
  },
  repairs: {
    kind: 'record',
    fks: { customer_id: 'customers', technician_id: 'users', user_id: 'users' }
  },
  repair_parts: {
    kind: 'record',
    fks: { repair_id: 'repairs', product_id: 'products' }
  },
  repair_status_log: {
    kind: 'record',
    fks: { repair_id: 'repairs', user_id: 'users' }
  },
  exchanges: {
    kind: 'record',
    fks: { customer_id: 'customers', new_product_id: 'products', user_id: 'users' }
  },
  cash_register: {
    kind: 'ledger',
    fks: { user_id: 'users' },
    poly: { idColumn: 'reference_id', typeColumn: 'reference_type' },
    // balance_after is rebuilt in time order from cash_delta (see syncEngine.rebuildCashChain)
    cashChain: true
  },
  shifts: {
    kind: 'record',
    fks: { user_id: 'users' }
  },
  customer_debts: {
    kind: 'record',
    fks: { customer_id: 'customers', sale_id: 'sales' },
    derived: {
      paid_amount: {
        sign: 1,
        sum: (id) => `(SELECT COALESCE(SUM(amount), 0) FROM debt_payments WHERE debt_id = ${id})`,
        children: [{ table: 'debt_payments', fk: 'debt_id' }]
      },
      remaining_amount: {
        sign: -1,
        sum: (id) => `(SELECT COALESCE(SUM(amount), 0) FROM debt_payments WHERE debt_id = ${id})`,
        children: [{ table: 'debt_payments', fk: 'debt_id' }]
      }
    },
    // After totals are rebuilt, the status follows the amounts
    afterRecompute: `UPDATE customer_debts SET status = CASE
        WHEN remaining_amount <= 0.005 THEN 'paid'
        WHEN paid_amount > 0.005 THEN 'partial'
        WHEN status = 'overdue' THEN 'overdue'
        ELSE 'pending' END
      WHERE id = ?`
  },
  debt_payments: {
    kind: 'ledger',
    fks: { debt_id: 'customer_debts', user_id: 'users' }
  },
  supplier_debts: {
    kind: 'record',
    fks: { supplier_id: 'suppliers', purchase_id: 'purchases' },
    derived: {
      paid_amount: {
        sign: 1,
        sum: (id) => `(SELECT COALESCE(SUM(amount), 0) FROM supplier_debt_payments WHERE debt_id = ${id})`,
        children: [{ table: 'supplier_debt_payments', fk: 'debt_id' }]
      },
      remaining_amount: {
        sign: -1,
        sum: (id) => `(SELECT COALESCE(SUM(amount), 0) FROM supplier_debt_payments WHERE debt_id = ${id})`,
        children: [{ table: 'supplier_debt_payments', fk: 'debt_id' }]
      }
    },
    afterRecompute: `UPDATE supplier_debts SET status = CASE
        WHEN remaining_amount <= 0.005 THEN 'paid'
        WHEN paid_amount > 0.005 THEN 'partial'
        WHEN status = 'overdue' THEN 'overdue'
        ELSE 'pending' END
      WHERE id = ?`
  },
  supplier_debt_payments: {
    kind: 'ledger',
    fks: { debt_id: 'supplier_debts', user_id: 'users' }
  },
  zakat_records: {
    kind: 'record',
    fks: { user_id: 'users' }
  },
  settings: {
    kind: 'record',
    naturalUid: "'s:' || NEW.key",
    localWhere: (alias) => `${alias}.key IN (${sqlList(LOCAL_SETTING_KEYS)})`
  }
};

// Order used for the initial upload and for applying a batch: parents before children
const TABLE_ORDER = [
  'users', 'categories', 'suppliers', 'customers', 'products', 'product_attributes',
  'purchases', 'purchase_items', 'sales', 'sale_items', 'sale_returns', 'sale_return_items',
  'repairs', 'repair_parts', 'repair_status_log', 'exchanges', 'shifts',
  'customer_debts', 'debt_payments', 'supplier_debts', 'supplier_debt_payments',
  'inventory_movements', 'cash_register', 'zakat_records', 'settings'
];

// Order in which running totals are rebuilt (children's totals feed parents')
const RECOMPUTE_ORDER = ['products', 'customer_debts', 'supplier_debts', 'customers', 'suppliers'];

// Columns that exist only for sync bookkeeping
const SYNC_COLUMNS = ['sync_uid', 'sync_hlc'];

function baseColumn(column) {
  return `${column}_base`;
}

function getTable(name) {
  const t = TABLES[name];
  if (!t) throw new Error(`Unknown sync table: ${name}`);
  return t;
}

module.exports = {
  TABLES,
  TABLE_ORDER,
  RECOMPUTE_ORDER,
  SYNC_COLUMNS,
  REFERENCE_TYPES,
  LOCAL_SETTING_KEYS,
  referenceTable,
  baseColumn,
  getTable
};
