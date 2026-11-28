// =============================================
// Schema + in-place migrations, shared by the desktop (better-sqlite3) and the
// phone (expo-sqlite through a better-sqlite3-compatible adapter).
// Pure SQL work only: no file system, no Electron. db.js (desktop) and
// mobile/src/db (phone) call runMigrations() with the same schema.sql text, so
// both apps always have the same tables and columns.
// =============================================

function runMigrations(db, schemaSql) {
  db.exec(schemaSql);

  // Auto-migrate products_old if table exists
  try {
    const prodOld = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='products_old'").get();
    if (prodOld) {
      const prodCount = db.prepare("SELECT COUNT(*) as c FROM products").get().c;
      const oldCount = db.prepare("SELECT COUNT(*) as c FROM products_old").get().c;
      if (prodCount === 0 && oldCount > 0) {
        db.exec(`
          INSERT INTO products (
            id, barcode, name_ar, name_fr, name_en, category_id, supplier_id,
            purchase_price, selling_price, quantity, min_quantity, unit,
            expiry_date, is_spare_part, is_used, status, description, image_path,
            created_at, updated_at
          )
          SELECT 
            id, barcode, name_ar, name_fr, name_en, category_id, supplier_id,
            purchase_price, selling_price, quantity, min_quantity, unit,
            expiry_date, is_spare_part, is_used, status, description, image_path,
            created_at, updated_at
          FROM products_old;
          DROP TABLE products_old;
        `);
        console.log('Auto-migrated products_old to products table');
      }
    }
  } catch (e) {
    console.warn('Auto-migrate products_old warning:', e.message);
  }

  // Auto-migrate repairs_old if table exists
  try {
    const repOld = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='repairs_old'").get();
    if (repOld) {
      const repCount = db.prepare("SELECT COUNT(*) as c FROM repairs").get().c;
      const oldCount = db.prepare("SELECT COUNT(*) as c FROM repairs_old").get().c;
      if (repCount === 0 && oldCount > 0) {
        db.exec(`
          INSERT INTO repairs (
            id, ticket_number, customer_id, device_type, device_brand, device_model,
            device_serial, accessories, problem_description, technician_notes,
            status, priority, estimated_cost, labor_cost, parts_cost, total_cost,
            advance_paid, sms_sent, technician_id, user_id, received_at,
            expected_delivery, delivered_at, image_paths, created_at, updated_at
          )
          SELECT 
            id, ticket_number, customer_id, device_type, device_brand, device_model,
            device_serial, accessories, problem_description, technician_notes,
            status, priority, estimated_cost, labor_cost, parts_cost, total_cost,
            advance_paid, sms_sent, technician_id, user_id, received_at,
            expected_delivery, delivered_at, image_paths, created_at, updated_at
          FROM repairs_old;
          DROP TABLE repairs_old;
        `);
        console.log('Auto-migrated repairs_old to repairs table');
      }
    }
  } catch (e) {
    console.warn('Auto-migrate repairs_old warning:', e.message);
  }

  // Auto-heal any legacy foreign keys pointing to products_old or repairs_old
  try {
    const badTables = db.prepare(`
      SELECT name, sql FROM sqlite_master 
      WHERE type = 'table' AND (sql LIKE '%products_old%' OR sql LIKE '%repairs_old%')
    `).all();

    if (badTables && badTables.length > 0) {
      db.pragma('foreign_keys = OFF');
      try {
        for (const t of badTables) {
          const tableName = t.name;
          const oldSql = t.sql;
          const newSql = oldSql
            .replace(new RegExp(`CREATE TABLE ["'\`]?${tableName}["'\`]?`, 'i'), `CREATE TABLE "__new_${tableName}"`)
            .replace(/["'`]?products_old["'`]?/g, 'products')
            .replace(/["'`]?repairs_old["'`]?/g, 'repairs');

          const info = db.prepare(`PRAGMA table_info("${tableName}")`).all();
          const cols = info.map(c => `"${c.name}"`).join(', ');

          db.transaction(() => {
            db.exec(newSql);
            db.exec(`INSERT INTO "__new_${tableName}" (${cols}) SELECT ${cols} FROM "${tableName}"`);
            db.exec(`DROP TABLE "${tableName}"`);
            db.exec(`ALTER TABLE "__new_${tableName}" RENAME TO "${tableName}"`);
          })();
        }
        console.log(`Auto-healed ${badTables.length} tables with legacy foreign keys`);
      } finally {
        db.pragma('foreign_keys = ON');
      }
    }
  } catch (err) {
    console.warn('Auto-heal legacy foreign keys warning:', err.message);
  }

  // Auto-migrate SMS provider to free Phone Link if unconfigured or mock
  try {
    const p = db.prepare("SELECT value FROM settings WHERE key = 'sms_provider'").get();
    const k = db.prepare("SELECT value FROM settings WHERE key = 'sms_api_key'").get();
    if (!p || p.value === 'mock' || (p.value === 'twilio' && (!k || !k.value))) {
      db.prepare("INSERT INTO settings (key, value) VALUES ('sms_provider', 'phone_link') ON CONFLICT(key) DO UPDATE SET value = 'phone_link'").run();
    }
  } catch (e) {
    // non-fatal
  }

  // Auto-migrate settings table to add updated_at column if missing
  try {
    const setCols = db.pragma('table_info(settings)');
    if (setCols.length > 0 && !setCols.some(c => c.name === 'updated_at')) {
      db.prepare('ALTER TABLE settings ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP').run();
      console.log('Added updated_at column to settings table');
    }
  } catch (e) {
    // non-fatal
  }

  // Auto-migrate sales table to add cancelled_at (marks cancelled invoices so they can't be cancelled twice)
  try {
    const saleCols = db.pragma('table_info(sales)');
    if (saleCols.length > 0 && !saleCols.some(c => c.name === 'cancelled_at')) {
      db.prepare('ALTER TABLE sales ADD COLUMN cancelled_at DATETIME').run();
      // Older cancellations were only marked in notes
      db.prepare("UPDATE sales SET cancelled_at = COALESCE(created_at, CURRENT_TIMESTAMP) WHERE notes LIKE 'ملغاة:%'").run();
      console.log('Added cancelled_at column to sales table');
    }
  } catch (e) {
    console.warn('Auto-migrate sales.cancelled_at warning:', e.message);
  }

  // Auto-migrate repairs table to add accessories column if missing
  try {
    const repairCols = db.pragma('table_info(repairs)');
    if (repairCols.length > 0 && !repairCols.some(c => c.name === 'accessories')) {
      db.prepare('ALTER TABLE repairs ADD COLUMN accessories TEXT').run();
      console.log('Added accessories column to repairs table');
    }
  } catch (e) {
    // non-fatal
  }

  // Repairs: customer-chosen payment terms and message language; customers: preferred message language
  try {
    const addMissing = (table, columns) => {
      const existing = db.pragma(`table_info(${table})`).map(c => c.name);
      if (!existing.length) return;
      for (const [name, type] of columns) {
        if (!existing.includes(name)) {
          db.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`).run();
          console.log(`Added ${name} column to ${table} table`);
        }
      }
    };
    addMissing('repairs', [
      ['payment_terms', 'TEXT'],          // on_delivery | advance_balance | full_upfront | installments | credit | custom
      ['payment_terms_note', 'TEXT'],     // the customer's own wording / installment plan
      ['payment_due_date', 'DATE'],
      ['message_language', 'TEXT']        // ar | fr | en ; NULL = use the customer's, then the default
    ]);
    addMissing('users', [
      ['permissions', 'TEXT']             // JSON array of pages a non-admin can see; NULL = all except Users
    ]);
    // Columns createExchange used to add at run time: created here so sync triggers include them
    addMissing('exchanges', [
      ['payment_method', "TEXT DEFAULT 'cash'"],
      ['old_product_resale_price', 'REAL DEFAULT 0']
    ]);
    addMissing('customers', [
      ['message_language', 'TEXT']        // ar | fr | en ; NULL = use the default from Settings
    ]);
    db.prepare(`INSERT OR IGNORE INTO settings (key, value, description) VALUES
      ('default_message_language', 'ar', 'اللغة الافتراضية لرسائل الزبائن'),
      ('repair_default_payment_terms', 'on_delivery', 'شروط الدفع الافتراضية لتذاكر الصيانة'),
      ('currency_code', 'DZD', 'رمز العملة ISO (دينار جزائري افتراضياً)')`).run();
  } catch (e) {
    console.warn('Auto-migrate repair payment terms / message language warning:', e.message);
  }

  // Auto-migrate products table to add supplier_id column if missing
  try {
    const prodCols = db.pragma('table_info(products)');
    if (prodCols.length > 0 && !prodCols.some(c => c.name === 'supplier_id')) {
      db.prepare('ALTER TABLE products ADD COLUMN supplier_id INTEGER REFERENCES suppliers(id)').run();
      console.log('Added supplier_id column to products table');
    }
  } catch (e) {
    // non-fatal
  }

  // Auto-migrate inventory_movements table to add supplier_id and customer_id columns if missing
  try {
    const movCols = db.pragma('table_info(inventory_movements)');
    if (movCols.length > 0) {
      if (!movCols.some(c => c.name === 'supplier_id')) {
        db.prepare('ALTER TABLE inventory_movements ADD COLUMN supplier_id INTEGER REFERENCES suppliers(id)').run();
        console.log('Added supplier_id column to inventory_movements table');
      }
      if (!movCols.some(c => c.name === 'customer_id')) {
        db.prepare('ALTER TABLE inventory_movements ADD COLUMN customer_id INTEGER REFERENCES customers(id)').run();
        console.log('Added customer_id column to inventory_movements table');
      }
    }
  } catch (e) {
    console.warn('Auto-migrate inventory_movements warning:', e.message);
  }

  // Auto-migrate products table to add packaging columns (pieces_per_carton, cartons_per_pallet) if missing
  try {
    const prodCols = db.pragma('table_info(products)');
    if (prodCols.length > 0) {
      if (!prodCols.some(c => c.name === 'pieces_per_carton')) {
        db.prepare('ALTER TABLE products ADD COLUMN pieces_per_carton INTEGER DEFAULT 1').run();
        console.log('Added pieces_per_carton column to products table');
      }
      if (!prodCols.some(c => c.name === 'cartons_per_pallet')) {
        db.prepare('ALTER TABLE products ADD COLUMN cartons_per_pallet INTEGER DEFAULT 1').run();
        console.log('Added cartons_per_pallet column to products table');
      }
    }
  } catch (e) {
    console.warn('Auto-migrate packaging columns warning:', e.message);
  }

  // Auto-translate default categories in database if name_fr or name_en is missing
  try {
    const defaultCats = [
      { ar: 'هواتف ذكية', fr: 'Smartphones', en: 'Smartphones' },
      { ar: 'أجهزة لوحية', fr: 'Tablettes', en: 'Tablets' },
      { ar: 'لابتوب وكمبيوتر', fr: 'Laptops', en: 'Laptops' },
      { ar: 'إكسسوارات', fr: 'Accessoires', en: 'Accessories' },
      { ar: 'اكسسوارات', fr: 'Accessoires', en: 'Accessories' },
      { ar: 'قطع غيار', fr: 'Pièces détachées', en: 'Spare Parts' },
      { ar: 'بطاريات', fr: 'Batteries', en: 'Batteries' },
      { ar: 'شاشات', fr: 'Écrans', en: 'Screens' },
      { ar: 'شواحن', fr: 'Chargeurs', en: 'Chargers' },
      { ar: 'كابلات', fr: 'Câbles', en: 'Cables' },
      { ar: 'سماعات', fr: 'Écouteurs', en: 'Headphones' },
      { ar: 'أخرى', fr: 'Autres', en: 'Others' },
      { ar: 'اخرى', fr: 'Autres', en: 'Others' }
    ];
    for (const c of defaultCats) {
      db.prepare(`
        UPDATE categories 
        SET name_fr = CASE WHEN (name_fr IS NULL OR TRIM(name_fr) = '') THEN ? ELSE name_fr END,
            name_en = CASE WHEN (name_en IS NULL OR TRIM(name_en) = '') THEN ? ELSE name_en END
        WHERE TRIM(name_ar) = ?
      `).run(c.fr, c.en, c.ar);
    }
  } catch (e) {
    console.warn('Auto-translate categories warning:', e.message);
  }

  // Auto-migrate sale_items to allow manual sales (nullable product_id and product_name column)
  try {
    const cols = db.pragma('table_info(sale_items)');
    const prodIdCol = cols.find(c => c.name === 'product_id');
    const hasProdName = cols.some(c => c.name === 'product_name');
    if (cols.length > 0 && ((prodIdCol && prodIdCol.notnull === 1) || !hasProdName)) {
      db.pragma('foreign_keys = OFF');
      try {
        db.exec(`
          CREATE TABLE IF NOT EXISTS sale_items_temp (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
            product_id INTEGER REFERENCES products(id),
            product_name TEXT,
            quantity INTEGER NOT NULL,
            unit_price REAL NOT NULL,
            discount_percent REAL DEFAULT 0,
            subtotal REAL NOT NULL
          );
          INSERT INTO sale_items_temp (id, sale_id, product_id, product_name, quantity, unit_price, discount_percent, subtotal)
          SELECT id, sale_id, product_id, ${hasProdName ? 'product_name' : 'NULL'}, quantity, unit_price, discount_percent, subtotal FROM sale_items;
          DROP TABLE sale_items;
          ALTER TABLE sale_items_temp RENAME TO sale_items;
        `);
        console.log('Migrated sale_items table for manual sales (nullable product_id, added product_name)');
      } finally {
        db.pragma('foreign_keys = ON');
      }
    }
  } catch (e) {
    console.error('Migration error for sale_items:', e);
  }

  // Auto-create sale_returns and sale_return_items tables
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sale_returns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        return_number TEXT NOT NULL UNIQUE,
        sale_id INTEGER NOT NULL REFERENCES sales(id),
        customer_id INTEGER REFERENCES customers(id),
        total_refund_amount REAL NOT NULL DEFAULT 0,
        refund_method TEXT DEFAULT 'cash' CHECK(refund_method IN ('cash','credit_reduction','card')),
        reason TEXT,
        user_id INTEGER REFERENCES users(id),
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS sale_return_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        return_id INTEGER NOT NULL REFERENCES sale_returns(id) ON DELETE CASCADE,
        sale_item_id INTEGER REFERENCES sale_items(id),
        product_id INTEGER REFERENCES products(id),
        product_name TEXT,
        quantity INTEGER NOT NULL,
        unit_price REAL NOT NULL,
        refund_subtotal REAL NOT NULL,
        restock INTEGER DEFAULT 1
      );
    `);
    console.log('sale_returns and sale_return_items tables verified/created');
  } catch (e) {
    console.error('Error creating sale_returns tables:', e);
  }

  // Auto-create supplier_debt_payments table
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS supplier_debt_payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        debt_id INTEGER NOT NULL REFERENCES supplier_debts(id) ON DELETE CASCADE,
        amount REAL NOT NULL,
        payment_method TEXT DEFAULT 'cash',
        user_id INTEGER REFERENCES users(id),
        notes TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('supplier_debt_payments table verified/created');
  } catch (e) {
    console.error('Error creating supplier_debt_payments table:', e);
  }
  
}

module.exports = { runMigrations };
