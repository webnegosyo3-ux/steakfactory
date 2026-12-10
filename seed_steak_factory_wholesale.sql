-- Steak Factory – Wholesale Menu List
-- Run this in Supabase Dashboard -> SQL Editor.
-- Safe to re-run: existing categories and menu items (matched by name) are skipped.

BEGIN;

-- 1. Categories
INSERT INTO categories (name, sort_order)
SELECT v.name, v.sort_order
FROM (VALUES
    ('Ribeye & Striploin',    1),
    ('Angus, T-Bone & Wagyu', 2),
    ('Other Steak Cuts',      3)
) AS v(name, sort_order)
WHERE NOT EXISTS (
    SELECT 1 FROM categories c WHERE lower(trim(c.name)) = lower(v.name)
);

-- 2. Menu Items
INSERT INTO menu_items (category_id, name, description, price, unit, min_order_note, sort_order)
SELECT
    (SELECT c.id FROM categories c WHERE lower(trim(c.name)) = lower(v.category) ORDER BY c.created_at LIMIT 1),
    v.name,
    v.description,
    v.price,
    v.unit,
    v.min_order_note,
    v.sort_order
FROM (VALUES
    -- 1. Ribeye & Striploin
    (
        'Ribeye & Striploin',
        'BUTTERAGED RIBEYE',
        'Original butteraged process ribeye since 2015. Cut options: 2, 3, 4, or 5 cuts per kilo (2 cuts: 1.5–1.9" | 3 cuts: 1" | 4 cuts: 0.80" | 5 cuts: 0.50" per cut).',
        1200.00,
        '/kg',
        'Minimum order: 10 kg (Wholesale)',
        1
    ),
    (
        'Ribeye & Striploin',
        'MARBLED RIBEYE',
        'Premium Meltique process ribeye since 2024. Cut options: 2, 3, 4, or 5 cuts per kilo (2 cuts: 1" | 3 cuts: 0.80–0.90" | 4 cuts: 0.70" | 5 cuts: 0.50" per cut).',
        1150.00,
        '/kg',
        'Minimum order: 10 kg (Wholesale)',
        2
    ),
    (
        'Ribeye & Striploin',
        'MARBLED STRIPLOIN',
        'Premium Meltique process striploin since 2024. Cut options: 2, 3, 4, or 5 cuts per kilo (2 cuts: 1.5–1.9" | 3 cuts: 1" | 4 cuts: 0.80" | 5 cuts: 0.50" per cut).',
        1100.00,
        '/kg',
        'Minimum order: 10 kg (Wholesale)',
        3
    ),

    -- 2. Angus, T-Bone & Wagyu
    (
        'Angus, T-Bone & Wagyu',
        'ANGUS RIBEYE',
        'First Angus ribeye butteraged process in the Philippines. 500g per pack. Thickness: approximately 1" per cut.',
        1400.00,
        '/ 500g',
        'Minimum order: 10 kg (Wholesale)',
        1
    ),
    (
        'Angus, T-Bone & Wagyu',
        'BUTTERAGED T-BONE',
        'Original butteraged process T-bone. Cut options: 2, 3, or 4 cuts per kilo (2 cuts: 1" | 3 cuts: 0.80–0.90" | 4 cuts: 0.80" per cut).',
        1100.00,
        '/kg',
        'Minimum order: 10 kg (Wholesale)',
        2
    ),
    (
        'Angus, T-Bone & Wagyu',
        'WAGYU CUBES',
        'Original Kuchidoke Wagyu Cubes. 1 kilo per pack. Approximately 50–70 pieces per pack.',
        900.00,
        '/kg',
        'Minimum order: 10 kg (Wholesale)',
        3
    ),

    -- 3. Other Steak Cuts
    (
        'Other Steak Cuts',
        'ROUNDED RIBEYE',
        'Most premium Meltique process ribeye. Cut options: 2, 3, or 4 cuts per kilo (2 cuts: 1" | 3 cuts: 0.80–0.90" | 4 cuts: 0.50" per cut).',
        1999.00,
        '/kg',
        'Minimum order: 10 kg (Wholesale)',
        1
    ),
    (
        'Other Steak Cuts',
        'MARBLED FLATIRON',
        'Premium Meltique process flatiron. Cut option: 5 cuts per kilo. Thickness: approximately 0.50" per cut.',
        1050.00,
        '/kg',
        'Minimum order: 10 kg (Wholesale)',
        2
    ),
    (
        'Other Steak Cuts',
        'TOP SIRLOIN',
        'Original top sirloin butteraged process. Cut options: 5 or 6 cuts per kilo (5 cuts: 0.50" | 6 cuts: 0.40" per cut).',
        1099.00,
        '/kg',
        'Minimum order: 10 kg (Wholesale)',
        3
    )
) AS v(category, name, description, price, unit, min_order_note, sort_order)
WHERE NOT EXISTS (
    SELECT 1 FROM menu_items m WHERE lower(trim(m.name)) = lower(v.name)
);

COMMIT;
