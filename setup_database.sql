-- ============================================================
-- STEAK FACTORY — Full Database Setup
-- Run this once in your Supabase SQL Editor:
-- https://supabase.com/dashboard/project/tbsbvxjwexazlalaidea/sql
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Store Settings
CREATE TABLE IF NOT EXISTS store_settings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    store_name TEXT NOT NULL DEFAULT 'Steak Factory',
    address TEXT DEFAULT 'Philippines',
    contact TEXT DEFAULT '',
    logo_url TEXT DEFAULT '/logo.png',
    banner_images JSONB DEFAULT '[]',
    open_time TIME DEFAULT '08:00',
    close_time TIME DEFAULT '20:00',
    manual_status TEXT DEFAULT 'auto',
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 2. Categories
CREATE TABLE IF NOT EXISTS categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL UNIQUE,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3. Menu Items
CREATE TABLE IF NOT EXISTS menu_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    category_id UUID REFERENCES categories(id) ON DELETE CASCADE,
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    price DECIMAL(10,2) NOT NULL,
    promo_price DECIMAL(10,2),
    image_url TEXT,
    image TEXT,
    stock NUMERIC(10,3) DEFAULT 100,
    low_stock_threshold NUMERIC(10,3) DEFAULT 5,
    unit TEXT DEFAULT '/kg',
    min_order_note TEXT,
    out_of_stock BOOLEAN DEFAULT FALSE,
    sort_order INTEGER DEFAULT 0,
    variations JSONB DEFAULT '[]',
    boxes JSONB DEFAULT '[]',
    flavors JSONB DEFAULT '[]',
    addons JSONB DEFAULT '[]',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 4. Payment Settings
CREATE TABLE IF NOT EXISTS payment_settings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    account_number TEXT,
    account_name TEXT,
    qr_url TEXT,
    instructions TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 5. Delivery Locations
CREATE TABLE IF NOT EXISTS delivery_locations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    charge INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 6. Order Types
CREATE TABLE IF NOT EXISTS order_types (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 7. Orders
CREATE TABLE IF NOT EXISTS orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_number SERIAL,
    timestamp TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    order_type TEXT NOT NULL,
    payment_method TEXT NOT NULL,
    customer_details JSONB NOT NULL,
    items JSONB NOT NULL,
    total_amount DECIMAL(10,2) NOT NULL,
    status TEXT DEFAULT 'Pending'
);

-- 8. Store Visits (analytics)
CREATE TABLE IF NOT EXISTS store_visits (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    visit_date DATE NOT NULL DEFAULT CURRENT_DATE,
    ordered BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================================
-- SEED: Store Settings
-- ============================================================
INSERT INTO store_settings (store_name, address, contact, manual_status)
VALUES ('Steak Factory by Jonaz Virtucio', 'Philippines', '', 'open')
ON CONFLICT DO NOTHING;

-- ============================================================
-- SEED: Categories
-- ============================================================
INSERT INTO categories (name, sort_order) VALUES
  ('Ribeye & Striploin',    1),
  ('Angus, T-Bone & Wagyu', 2),
  ('Other Steak Cuts',      3)
ON CONFLICT (name) DO NOTHING;

-- ============================================================
-- SEED: Menu Items
-- ============================================================
INSERT INTO menu_items (name, category_id, price, unit, description, stock, sort_order)
VALUES
  -- Ribeye & Striploin
  ('Butteraged Ribeye',
   (SELECT id FROM categories WHERE name = 'Ribeye & Striploin'),
   1200, '/kg',
   'Original butteraged process ribeye since 2015. Cut options: 2, 3, 4, or 5 cuts per kilo. 2 cuts: 1.5–1.9" | 3 cuts: 1" | 4 cuts: 0.80" | 5 cuts: 0.50"',
   100, 1),

  ('Marbled Ribeye',
   (SELECT id FROM categories WHERE name = 'Ribeye & Striploin'),
   1150, '/kg',
   'Premium Meltique process ribeye since 2024. Cut options: 2, 3, 4, or 5 cuts per kilo. 2 cuts: 1" | 3 cuts: 0.80–0.90" | 4 cuts: 0.70" | 5 cuts: 0.50"',
   100, 2),

  ('Marbled Striploin',
   (SELECT id FROM categories WHERE name = 'Ribeye & Striploin'),
   1100, '/kg',
   'Premium Meltique process striploin since 2024. Cut options: 2, 3, 4, or 5 cuts per kilo. 2 cuts: 1.5–1.9" | 3 cuts: 1" | 4 cuts: 0.80" | 5 cuts: 0.50"',
   100, 3),

  -- Angus, T-Bone & Wagyu
  ('Angus Ribeye',
   (SELECT id FROM categories WHERE name = 'Angus, T-Bone & Wagyu'),
   1400, '/500g',
   'First Angus ribeye butteraged process in the Philippines. 500g per pack. Thickness: approximately 1" per cut.',
   100, 4),

  ('Butteraged T-Bone',
   (SELECT id FROM categories WHERE name = 'Angus, T-Bone & Wagyu'),
   1100, '/kg',
   'Original butteraged process T-bone. Cut options: 2, 3, or 4 cuts per kilo. 2 cuts: 1" | 3 cuts: 0.80–0.90" | 4 cuts: 0.80"',
   100, 5),

  ('Wagyu Cubes',
   (SELECT id FROM categories WHERE name = 'Angus, T-Bone & Wagyu'),
   900, '/kg',
   'Original Kuchidoke Wagyu Cubes. 1 kilo per pack. Approximately 50–70 pieces per pack.',
   100, 6),

  -- Other Steak Cuts
  ('Rounded Ribeye',
   (SELECT id FROM categories WHERE name = 'Other Steak Cuts'),
   1999, '/kg',
   'Most premium Meltique process ribeye. Cut options: 2, 3, or 4 cuts per kilo. 2 cuts: 1" | 3 cuts: 0.80–0.90" | 4 cuts: 0.50"',
   100, 7),

  ('Marbled Flatiron',
   (SELECT id FROM categories WHERE name = 'Other Steak Cuts'),
   1050, '/kg',
   'Premium Meltique process flatiron. Cut option: 5 cuts per kilo. Thickness: approximately 0.50" per cut.',
   100, 8),

  ('Top Sirloin',
   (SELECT id FROM categories WHERE name = 'Other Steak Cuts'),
   1099, '/kg',
   'Original top sirloin butteraged process. Cut options: 5 or 6 cuts per kilo. 5 cuts: 0.50" | 6 cuts: 0.40"',
   100, 9)

ON CONFLICT (name) DO NOTHING;

-- ============================================================
-- SEED: Payment Methods
-- ============================================================
INSERT INTO payment_settings (name, account_number, account_name, is_active) VALUES
  ('GCash',             '', 'Steak Factory by Jonaz Virtucio', TRUE),
  ('Cash on Delivery',  'N/A', 'Cash Payment', TRUE),
  ('Bank Transfer',     '', 'Steak Factory by Jonaz Virtucio', TRUE)
ON CONFLICT DO NOTHING;

-- ============================================================
-- SEED: Order Types
-- ============================================================
INSERT INTO order_types (name, is_active) VALUES
  ('Pickup',   TRUE),
  ('Delivery', TRUE)
ON CONFLICT DO NOTHING;

-- ============================================================
-- Enable Realtime on key tables
-- ============================================================
ALTER PUBLICATION supabase_realtime ADD TABLE menu_items;
ALTER PUBLICATION supabase_realtime ADD TABLE categories;
ALTER PUBLICATION supabase_realtime ADD TABLE store_settings;
ALTER PUBLICATION supabase_realtime ADD TABLE payment_settings;
ALTER PUBLICATION supabase_realtime ADD TABLE delivery_locations;
ALTER PUBLICATION supabase_realtime ADD TABLE order_types;
ALTER PUBLICATION supabase_realtime ADD TABLE orders;

-- ============================================================
-- Row-Level Security (allow public read, authenticated write)
-- ============================================================
ALTER TABLE categories        ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items        ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_settings    ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_settings  ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_types       ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders            ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_visits      ENABLE ROW LEVEL SECURITY;

-- Public can read everything
CREATE POLICY "Public read categories"         ON categories         FOR SELECT USING (true);
CREATE POLICY "Public read menu_items"         ON menu_items         FOR SELECT USING (true);
CREATE POLICY "Public read store_settings"     ON store_settings     FOR SELECT USING (true);
CREATE POLICY "Public read payment_settings"   ON payment_settings   FOR SELECT USING (true);
CREATE POLICY "Public read delivery_locations" ON delivery_locations  FOR SELECT USING (true);
CREATE POLICY "Public read order_types"        ON order_types        FOR SELECT USING (true);

-- Public can insert orders and visits
CREATE POLICY "Public insert orders"      ON orders       FOR INSERT WITH CHECK (true);
CREATE POLICY "Public insert visits"      ON store_visits FOR INSERT WITH CHECK (true);
CREATE POLICY "Public read visits"        ON store_visits FOR SELECT USING (true);

-- Authenticated users (admins) can do everything
CREATE POLICY "Auth all categories"         ON categories         FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Auth all menu_items"         ON menu_items         FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Auth all store_settings"     ON store_settings     FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Auth all payment_settings"   ON payment_settings   FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Auth all delivery_locations" ON delivery_locations  FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Auth all order_types"        ON order_types        FOR ALL USING (auth.role() = 'authenticated');
CREATE POLICY "Auth all orders"             ON orders             FOR ALL USING (auth.role() = 'authenticated');
