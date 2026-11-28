-- =============================================
-- El Moyaser - Complete Database Schema
-- نظام إدارة محل الصيانة والبيع بالتجزئة - الميسر
-- =============================================

PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

-- 1. المستخدمون
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin','cashier','technician')),
    language TEXT DEFAULT 'ar' CHECK(language IN ('ar','fr','en')),
    theme TEXT DEFAULT 'light' CHECK(theme IN ('light','dark')),
    is_active INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_login DATETIME
);

-- 2. الفئات
CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name_ar TEXT NOT NULL,
    name_fr TEXT,
    name_en TEXT,
    parent_id INTEGER REFERENCES categories(id),
    icon TEXT DEFAULT '📦',
    sort_order INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 3. المنتجات
CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    barcode TEXT UNIQUE,
    name_ar TEXT NOT NULL,
    name_fr TEXT,
    name_en TEXT,
    category_id INTEGER REFERENCES categories(id),
    supplier_id INTEGER REFERENCES suppliers(id),
    purchase_price REAL NOT NULL DEFAULT 0,
    selling_price REAL NOT NULL DEFAULT 0,
    quantity INTEGER DEFAULT 0,
    min_quantity INTEGER DEFAULT 5,
    unit TEXT DEFAULT 'قطعة',
    pieces_per_carton INTEGER DEFAULT 1,
    cartons_per_pallet INTEGER DEFAULT 1,
    expiry_date DATE,
    is_spare_part INTEGER DEFAULT 0,
    is_used INTEGER DEFAULT 0,
    status TEXT DEFAULT 'active' CHECK(status IN ('active','inactive','out_of_stock')),
    description TEXT,
    image_path TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 4. معايير المنتجات المخصصة
CREATE TABLE IF NOT EXISTS product_attributes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    attribute_name TEXT NOT NULL,
    attribute_value TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 5. العملاء
CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    address TEXT,
    debt_limit REAL DEFAULT 0,
    total_debt REAL DEFAULT 0,
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 6. الموردون
CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_name TEXT NOT NULL,
    contact_name TEXT,
    phone TEXT,
    email TEXT,
    address TEXT,
    total_debt REAL DEFAULT 0,
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 7. حركة المخزون
CREATE TABLE IF NOT EXISTS inventory_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id),
    movement_type TEXT NOT NULL CHECK(movement_type IN ('in','out','adjustment')),
    quantity INTEGER NOT NULL,
    reason TEXT,
    reference_id INTEGER,
    reference_type TEXT,
    unit_price REAL,
    user_id INTEGER REFERENCES users(id),
    supplier_id INTEGER REFERENCES suppliers(id),
    customer_id INTEGER REFERENCES customers(id),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 8. المشتريات
CREATE TABLE IF NOT EXISTS purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    supplier_id INTEGER REFERENCES suppliers(id),
    invoice_number TEXT,
    total_amount REAL NOT NULL DEFAULT 0,
    paid_amount REAL DEFAULT 0,
    payment_status TEXT DEFAULT 'pending' CHECK(payment_status IN ('paid','partial','pending')),
    notes TEXT,
    user_id INTEGER REFERENCES users(id),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS purchase_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id),
    quantity INTEGER NOT NULL,
    unit_price REAL NOT NULL,
    subtotal REAL NOT NULL
);

-- 9. المبيعات
CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_number TEXT NOT NULL UNIQUE,
    customer_id INTEGER REFERENCES customers(id),
    total_amount REAL NOT NULL DEFAULT 0,
    discount_amount REAL DEFAULT 0,
    tax_amount REAL DEFAULT 0,
    final_amount REAL NOT NULL DEFAULT 0,
    paid_amount REAL DEFAULT 0,
    payment_method TEXT DEFAULT 'cash' CHECK(payment_method IN ('cash','card','credit')),
    payment_status TEXT DEFAULT 'paid' CHECK(payment_status IN ('paid','partial','pending')),
    notes TEXT,
    user_id INTEGER REFERENCES users(id),
    cancelled_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sale_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES products(id),
    product_name TEXT,
    quantity INTEGER NOT NULL,
    unit_price REAL NOT NULL,
    discount_percent REAL DEFAULT 0,
    subtotal REAL NOT NULL
);

-- 9.1 المبيعات المرتجعة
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

-- 10. طلبات الصيانة
CREATE TABLE IF NOT EXISTS repairs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_number TEXT NOT NULL UNIQUE,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    device_type TEXT NOT NULL,
    device_brand TEXT,
    device_model TEXT,
    device_serial TEXT,
    accessories TEXT,
    problem_description TEXT NOT NULL,
    technician_notes TEXT,
    status TEXT DEFAULT 'received' CHECK(status IN (
        'received','checking','repairing','ready','delivered','cancelled'
    )),
    priority TEXT DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent')),
    estimated_cost REAL,
    labor_cost REAL DEFAULT 0,
    parts_cost REAL DEFAULT 0,
    total_cost REAL DEFAULT 0,
    advance_paid REAL DEFAULT 0,
    sms_sent INTEGER DEFAULT 0,
    technician_id INTEGER REFERENCES users(id),
    user_id INTEGER REFERENCES users(id),
    received_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    expected_delivery DATE,
    delivered_at DATETIME,
    image_paths TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 11. قطع غيار الصيانة
CREATE TABLE IF NOT EXISTS repair_parts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    repair_id INTEGER NOT NULL REFERENCES repairs(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id),
    quantity INTEGER NOT NULL,
    unit_price REAL NOT NULL,
    subtotal REAL NOT NULL
);

-- 12. سجل حالات الصيانة
CREATE TABLE IF NOT EXISTS repair_status_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    repair_id INTEGER NOT NULL REFERENCES repairs(id),
    old_status TEXT,
    new_status TEXT NOT NULL,
    notes TEXT,
    user_id INTEGER REFERENCES users(id),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 13. عمليات الاستبدال
CREATE TABLE IF NOT EXISTS exchanges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER REFERENCES customers(id),
    exchange_number TEXT NOT NULL UNIQUE,
    old_product_description TEXT NOT NULL,
    old_product_condition TEXT,
    old_product_estimated_value REAL NOT NULL DEFAULT 0,
    new_product_id INTEGER REFERENCES products(id),
    new_product_price REAL NOT NULL DEFAULT 0,
    price_difference REAL NOT NULL DEFAULT 0,
    profit_loss REAL DEFAULT 0,
    notes TEXT,
    user_id INTEGER REFERENCES users(id),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 14. سجل الصندوق
CREATE TABLE IF NOT EXISTS cash_register (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_type TEXT NOT NULL CHECK(transaction_type IN (
        'open_shift','close_shift','sale','refund','deposit','withdrawal','adjustment'
    )),
    amount REAL NOT NULL,
    balance_after REAL NOT NULL,
    reason TEXT,
    reference_id INTEGER,
    reference_type TEXT,
    user_id INTEGER REFERENCES users(id),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 15. الورديات
CREATE TABLE IF NOT EXISTS shifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    opening_balance REAL NOT NULL DEFAULT 0,
    closing_balance REAL,
    total_sales REAL DEFAULT 0,
    total_refunds REAL DEFAULT 0,
    status TEXT DEFAULT 'open' CHECK(status IN ('open','closed')),
    opened_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    closed_at DATETIME
);

-- 16. ديون الزبائن
CREATE TABLE IF NOT EXISTS customer_debts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    sale_id INTEGER REFERENCES sales(id),
    amount REAL NOT NULL DEFAULT 0,
    paid_amount REAL DEFAULT 0,
    remaining_amount REAL NOT NULL DEFAULT 0,
    due_date DATE,
    status TEXT DEFAULT 'pending' CHECK(status IN ('paid','partial','pending','overdue')),
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS debt_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    debt_id INTEGER NOT NULL REFERENCES customer_debts(id),
    amount REAL NOT NULL,
    payment_method TEXT DEFAULT 'cash',
    user_id INTEGER REFERENCES users(id),
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 17. ديون الموردين
CREATE TABLE IF NOT EXISTS supplier_debts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
    purchase_id INTEGER REFERENCES purchases(id),
    amount REAL NOT NULL DEFAULT 0,
    paid_amount REAL DEFAULT 0,
    remaining_amount REAL NOT NULL DEFAULT 0,
    due_date DATE,
    status TEXT DEFAULT 'pending' CHECK(status IN ('paid','partial','pending','overdue')),
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS supplier_debt_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    debt_id INTEGER NOT NULL REFERENCES supplier_debts(id) ON DELETE CASCADE,
    amount REAL NOT NULL,
    payment_method TEXT DEFAULT 'cash',
    user_id INTEGER REFERENCES users(id),
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 18. سجلات الزكاة
CREATE TABLE IF NOT EXISTS zakat_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year_label TEXT NOT NULL,
    inventory_value REAL NOT NULL DEFAULT 0,
    cash_amount REAL NOT NULL DEFAULT 0,
    customer_debts_total REAL DEFAULT 0,
    supplier_debts_total REAL DEFAULT 0,
    net_zakatable_amount REAL NOT NULL DEFAULT 0,
    nisab_value REAL NOT NULL DEFAULT 0,
    zakat_rate REAL DEFAULT 0.025,
    zakat_amount REAL NOT NULL DEFAULT 0,
    valuation_method TEXT DEFAULT 'selling' CHECK(valuation_method IN ('cost','selling')),
    notes TEXT,
    user_id INTEGER REFERENCES users(id),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 19. الإعدادات
CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,
    value TEXT,
    description TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 20. سجل النسخ الاحتياطية
CREATE TABLE IF NOT EXISTS backup_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    backup_type TEXT CHECK(backup_type IN ('auto','manual')),
    file_path TEXT NOT NULL,
    file_size INTEGER,
    status TEXT CHECK(status IN ('success','failed')),
    error_message TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 21. سجل التزامن
CREATE TABLE IF NOT EXISTS sync_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    table_name TEXT NOT NULL,
    record_id INTEGER NOT NULL,
    action TEXT CHECK(action IN ('insert','update','delete')),
    data_snapshot TEXT,
    device_id TEXT,
    synced INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- =============================================
-- Indexes للأداء
-- =============================================
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(created_at);
CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);
CREATE INDEX IF NOT EXISTS idx_repairs_status ON repairs(status);
CREATE INDEX IF NOT EXISTS idx_repairs_customer ON repairs(customer_id);
CREATE INDEX IF NOT EXISTS idx_inventory_product ON inventory_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_inventory_date ON inventory_movements(created_at);

-- =============================================
-- Default Settings
-- =============================================
INSERT OR IGNORE INTO settings (key, value, description) VALUES
    ('shop_name', 'محل الصيانة', 'اسم المحل'),
    ('shop_address', '', 'عنوان المحل'),
    ('shop_phone', '', 'رقم هاتف المحل'),
    ('default_language', 'ar', 'اللغة الافتراضية'),
    ('default_theme', 'light', 'المظهر الافتراضي'),
    ('currency_symbol', 'د.ج', 'رمز العملة'),
    ('low_stock_threshold', '5', 'حد تنبيه المخزون'),
    ('expiring_days_threshold', '30', 'فترة تنبيه قرب انتهاء الصلاحية بالأيام'),
    ('sms_provider', 'phone_link', 'مزود SMS (phone_link / android_gateway / twilio / mock)'),
    ('sms_android_url', '', 'رابط بوابة أندرويد المحلية'),
    ('sms_android_key', '', 'مفتاح بوابة أندرويد'),
    ('sms_api_key', '', 'مفتاح SMS API'),
    ('sms_auth_token', '', 'SMS Auth Token'),
    ('sms_sender_id', '', 'رقم المرسل'),
    ('backup_frequency', 'daily', 'تكرار النسخ الاحتياطي'),
    ('backup_path', '', 'مسار النسخ الاحتياطي'),
    ('server_mode', 'standalone', 'وضع الخادم (standalone/server/client)'),
    ('server_ip', '127.0.0.1', 'عنوان IP الخادم'),
    ('server_port', '3000', 'منفذ الخادم'),
    ('zakat_nisab_gold', '85', 'نصاب الذهب بالجرام'),
    ('gold_price_per_gram', '6000', 'سعر الذهب للجرام'),
    ('tax_rate', '0', 'نسبة الضريبة %'),
    ('receipt_footer', 'شكراً لزيارتكم', 'نص أسفل الإيصال');

-- =============================================
-- Default Admin User (password: admin123)
-- =============================================
INSERT OR IGNORE INTO users (username, password_hash, full_name, role) VALUES
    ('admin', '$2a$10$PKLjsfoehuVwt7akbjImC.Yzg1m.TMO29dZF7IS/xyTwnhOFWLOcW', 'المدير', 'admin');

-- =============================================
-- Default Categories
-- =============================================
INSERT OR IGNORE INTO categories (id, name_ar, name_fr, name_en, icon) VALUES
    (1, 'هواتف ذكية', 'Smartphones', 'Smartphones', '📱'),
    (2, 'أجهزة لوحية', 'Tablettes', 'Tablets', '📟'),
    (3, 'لابتوب وكمبيوتر', 'Laptops', 'Laptops', '💻'),
    (4, 'إكسسوارات', 'Accessoires', 'Accessories', '🎧'),
    (5, 'قطع غيار', 'Pièces détachées', 'Spare Parts', '🔧'),
    (6, 'بطاريات', 'Batteries', 'Batteries', '🔋'),
    (7, 'شاشات', 'Écrans', 'Screens', '🖥️'),
    (8, 'أخرى', 'Autres', 'Others', '📦');
