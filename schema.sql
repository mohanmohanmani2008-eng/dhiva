PRAGMA foreign_keys = ON;

-- 1. Customers / Users
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  default_address TEXT NOT NULL DEFAULT '',
  token_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 2. Administrators
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  token_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 3. Product Categories
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  display_order INTEGER NOT NULL DEFAULT 0
);

-- 4. Accessory & Device Brands
CREATE TABLE IF NOT EXISTS brands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  is_phone_oem INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 5. Mobile Brands
CREATE TABLE IF NOT EXISTS mobile_brands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 6. Mobile Models
CREATE TABLE IF NOT EXISTS mobile_models (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mobile_brand_id INTEGER NOT NULL,
  model_name TEXT NOT NULL,
  model_code TEXT NOT NULL DEFAULT '',
  release_year INTEGER NOT NULL DEFAULT 2024,
  dimensions_mm TEXT NOT NULL DEFAULT '',
  screen_size_in TEXT NOT NULL DEFAULT '',
  connector_type TEXT NOT NULL DEFAULT 'USB-C',
  max_charging_watts INTEGER NOT NULL DEFAULT 25,
  wireless_charging TEXT NOT NULL DEFAULT 'No',
  audio_jack INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (mobile_brand_id) REFERENCES mobile_brands(id) ON DELETE CASCADE,
  UNIQUE(mobile_brand_id, model_name)
);

-- 7. Products (Accessories & Reference Phone Barcodes)
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  brand_id INTEGER NOT NULL,
  model_number TEXT NOT NULL,
  barcode TEXT NOT NULL UNIQUE,
  is_test_barcode INTEGER NOT NULL DEFAULT 1,
  category_id INTEGER NOT NULL,
  description TEXT NOT NULL,
  specifications TEXT NOT NULL DEFAULT '{}',
  price REAL NOT NULL CHECK (price >= 0),
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  image TEXT NOT NULL DEFAULT '',
  item_type TEXT NOT NULL DEFAULT 'accessory' CHECK (item_type IN ('accessory', 'phone')),
  is_original_brand INTEGER NOT NULL DEFAULT 0,
  linked_mobile_model_id INTEGER,
  is_featured INTEGER NOT NULL DEFAULT 0,
  is_bestseller INTEGER NOT NULL DEFAULT 0,
  rating REAL NOT NULL DEFAULT 4.7,
  review_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (brand_id) REFERENCES brands(id) ON DELETE RESTRICT,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT,
  FOREIGN KEY (linked_mobile_model_id) REFERENCES mobile_models(id) ON DELETE SET NULL
);

-- 8. Accessory Compatibility Matrix
CREATE TABLE IF NOT EXISTS accessory_compatibility (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mobile_model_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  compatibility_status TEXT NOT NULL DEFAULT 'unverified' CHECK (compatibility_status IN ('compatible', 'incompatible', 'unverified')),
  verification_source TEXT NOT NULL DEFAULT 'Admin Verification',
  notes TEXT NOT NULL DEFAULT '',
  admin_approved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (mobile_model_id) REFERENCES mobile_models(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  UNIQUE(mobile_model_id, product_id)
);

-- 9. Product Bundles / Combos
CREATE TABLE IF NOT EXISTS product_bundles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  mobile_model_id INTEGER NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  discount_percent REAL NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 80),
  discount_amount REAL NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  is_active INTEGER NOT NULL DEFAULT 1,
  admin_approved INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (mobile_model_id) REFERENCES mobile_models(id) ON DELETE CASCADE
);

-- 10. Bundle Items
CREATE TABLE IF NOT EXISTS bundle_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bundle_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  FOREIGN KEY (bundle_id) REFERENCES product_bundles(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  UNIQUE(bundle_id, product_id)
);

-- 11. Persistent Cart Items (Session or Authenticated User)
CREATE TABLE IF NOT EXISTS cart_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  user_id INTEGER,
  item_kind TEXT NOT NULL DEFAULT 'product' CHECK (item_kind IN ('product', 'bundle')),
  product_id INTEGER,
  bundle_id INTEGER,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (bundle_id) REFERENCES product_bundles(id) ON DELETE CASCADE
);

-- 12. Orders
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number TEXT NOT NULL UNIQUE,
  user_id INTEGER,
  session_id TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  delivery_address TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'Demo Paid',
  subtotal REAL NOT NULL DEFAULT 0,
  discount_total REAL NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL CHECK (total_amount >= 0),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Confirmed', 'Shipped', 'Delivered', 'Cancelled')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- 13. Order Line Items
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  item_kind TEXT NOT NULL DEFAULT 'product' CHECK (item_kind IN ('product', 'bundle')),
  product_id INTEGER,
  bundle_id INTEGER,
  item_name TEXT NOT NULL,
  unit_price REAL NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity >= 1),
  line_total REAL NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
  FOREIGN KEY (bundle_id) REFERENCES product_bundles(id) ON DELETE SET NULL
);

-- Supporting tables for newsletter & customer inquiries
CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Security audit log (records login failures, unauthorized admin access, and admin actions)
CREATE TABLE IF NOT EXISTS security_audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  actor_role TEXT NOT NULL DEFAULT 'anonymous',
  actor_id INTEGER,
  actor_label TEXT NOT NULL DEFAULT '',
  ip_address TEXT NOT NULL DEFAULT '',
  target TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'info',
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Indexes for fast barcode, catalog, and compatibility lookup
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
CREATE INDEX IF NOT EXISTS idx_products_model_number ON products(model_number);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_brand ON products(brand_id);
CREATE INDEX IF NOT EXISTS idx_mobile_models_brand ON mobile_models(mobile_brand_id);
CREATE INDEX IF NOT EXISTS idx_compat_model ON accessory_compatibility(mobile_model_id);
CREATE INDEX IF NOT EXISTS idx_compat_product ON accessory_compatibility(product_id);
CREATE INDEX IF NOT EXISTS idx_cart_session ON cart_items(session_id);
CREATE INDEX IF NOT EXISTS idx_cart_user ON cart_items(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idempotency ON orders(idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON security_audit_logs(created_at DESC);
