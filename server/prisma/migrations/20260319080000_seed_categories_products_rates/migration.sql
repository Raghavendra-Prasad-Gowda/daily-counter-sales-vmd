-- ============================================================
-- Seed: Categories, Products, and Rate Sheet
-- ============================================================

-- 1. Categories
INSERT INTO "categories" ("name", "description", "is_active", "display_order", "created_at", "updated_at") VALUES
  ('NANDINI',  'Nandini Products',   true, 1,  NOW(), NOW()),
  ('JERSEY',   'Jersey Products',    true, 2,  NOW(), NOW()),
  ('GHEE',     'Ghee Products',      true, 3,  NOW(), NOW()),
  ('PEDA',     'Peda Products',      true, 4,  NOW(), NOW()),
  ('T B',      'T B Products',       true, 5,  NOW(), NOW()),
  ('GLM',      'GLM Box Products',   true, 6,  NOW(), NOW()),
  ('FINO',     'FINO Products',      true, 7,  NOW(), NOW()),
  ('OTHERS 1', 'Other Products 1',   true, 8,  NOW(), NOW()),
  ('PANEER',   'Paneer Products',    true, 9,  NOW(), NOW()),
  ('OTHERS 2', 'Other Products 2',   true, 10, NOW(), NOW())
ON CONFLICT ("name") DO NOTHING;

-- 2. Products
INSERT INTO "products" ("name", "type", "unit", "is_active", "display_order", "category_id", "created_at", "updated_at") VALUES
  -- NANDINI (8)
  ('NANDINI HM',       'HM',       'Liters',  true, 1,  (SELECT id FROM "categories" WHERE name = 'NANDINI'),  NOW(), NOW()),
  ('NANDINI TM',       'TM',       'Liters',  true, 2,  (SELECT id FROM "categories" WHERE name = 'NANDINI'),  NOW(), NOW()),
  ('NANDINI QM',       'QM',       'Liters',  true, 3,  (SELECT id FROM "categories" WHERE name = 'NANDINI'),  NOW(), NOW()),
  ('NANDINI HCM',      'HCM',      'Liters',  true, 4,  (SELECT id FROM "categories" WHERE name = 'NANDINI'),  NOW(), NOW()),
  ('NANDINI NSM 1000', 'NSM 1000', 'Liters',  true, 5,  (SELECT id FROM "categories" WHERE name = 'NANDINI'),  NOW(), NOW()),
  ('NANDINI NSM 500',  'NSM 500',  'Liters',  true, 6,  (SELECT id FROM "categories" WHERE name = 'NANDINI'),  NOW(), NOW()),
  ('NANDINI BC',       'BC',       'Liters',  true, 7,  (SELECT id FROM "categories" WHERE name = 'NANDINI'),  NOW(), NOW()),
  ('NANDINI SC',       'SC',       'Liters',  true, 8,  (SELECT id FROM "categories" WHERE name = 'NANDINI'),  NOW(), NOW()),
  -- JERSEY (4)
  ('Jersey M',   'M',   'Liters', true, 1, (SELECT id FROM "categories" WHERE name = 'JERSEY'), NOW(), NOW()),
  ('Jersey FCM', 'FCM', 'Liters', true, 2, (SELECT id FROM "categories" WHERE name = 'JERSEY'), NOW(), NOW()),
  ('Jersey BC',  'BC',  'Liters', true, 3, (SELECT id FROM "categories" WHERE name = 'JERSEY'), NOW(), NOW()),
  ('Jersey SC',  'SC',  'Liters', true, 4, (SELECT id FROM "categories" WHERE name = 'JERSEY'), NOW(), NOW()),
  -- GHEE (5)
  ('Ghee 1000', '1000', 'Grams', true, 1, (SELECT id FROM "categories" WHERE name = 'GHEE'), NOW(), NOW()),
  ('Ghee 500',  '500',  'Grams', true, 2, (SELECT id FROM "categories" WHERE name = 'GHEE'), NOW(), NOW()),
  ('Ghee 200',  '200',  'Grams', true, 3, (SELECT id FROM "categories" WHERE name = 'GHEE'), NOW(), NOW()),
  ('Ghee 100',  '100',  'Grams', true, 4, (SELECT id FROM "categories" WHERE name = 'GHEE'), NOW(), NOW()),
  ('Ghee 50',   '50',   'Grams', true, 5, (SELECT id FROM "categories" WHERE name = 'GHEE'), NOW(), NOW()),
  -- PEDA (3)
  ('Peda 250', '250', 'Grams', true, 1, (SELECT id FROM "categories" WHERE name = 'PEDA'), NOW(), NOW()),
  ('Peda 100', '100', 'Grams', true, 2, (SELECT id FROM "categories" WHERE name = 'PEDA'), NOW(), NOW()),
  ('Peda 25',  '25',  'Grams', true, 3, (SELECT id FROM "categories" WHERE name = 'PEDA'), NOW(), NOW()),
  -- T B (4)
  ('T B 500', '500', 'Grams', true, 1, (SELECT id FROM "categories" WHERE name = 'T B'), NOW(), NOW()),
  ('T B 200', '200', 'Grams', true, 2, (SELECT id FROM "categories" WHERE name = 'T B'), NOW(), NOW()),
  ('T B 100', '100', 'Grams', true, 3, (SELECT id FROM "categories" WHERE name = 'T B'), NOW(), NOW()),
  ('T B 10',  '10',  'Grams', true, 4, (SELECT id FROM "categories" WHERE name = 'T B'), NOW(), NOW()),
  -- GLM (1)
  ('GLM Box', 'Box', 'Pieces', true, 1, (SELECT id FROM "categories" WHERE name = 'GLM'),  NOW(), NOW()),
  -- FINO (1)
  ('FINO Box', 'BOX', 'Pieces', true, 1, (SELECT id FROM "categories" WHERE name = 'FINO'), NOW(), NOW()),
  -- OTHERS 1 (4)
  ('Others 1 GLM',   'GLM',   'Pieces',  true, 1, (SELECT id FROM "categories" WHERE name = 'OTHERS 1'), NOW(), NOW()),
  ('Others 1 FINO',  'FINO',  'Pieces',  true, 2, (SELECT id FROM "categories" WHERE name = 'OTHERS 1'), NOW(), NOW()),
  ('Others 1 MM',    'MM',    'Packets', true, 3, (SELECT id FROM "categories" WHERE name = 'OTHERS 1'), NOW(), NOW()),
  ('Others 1 LASSI', 'LASSI', 'Packets', true, 4, (SELECT id FROM "categories" WHERE name = 'OTHERS 1'), NOW(), NOW()),
  -- PANEER (2)
  ('Paneer 1000', '1000', 'Grams', true, 1, (SELECT id FROM "categories" WHERE name = 'PANEER'), NOW(), NOW()),
  ('Paneer 200',  '200',  'Grams', true, 2, (SELECT id FROM "categories" WHERE name = 'PANEER'), NOW(), NOW()),
  -- OTHERS 2 (9)
  ('Others 2 SMP',      'SMP',      'Pieces',  true, 1, (SELECT id FROM "categories" WHERE name = 'OTHERS 2'), NOW(), NOW()),
  ('Others 2 SFM',      'SFM',      'Pieces',  true, 2, (SELECT id FROM "categories" WHERE name = 'OTHERS 2'), NOW(), NOW()),
  ('Others 2 Cookies',  'COOKIES',  'Packets', true, 3, (SELECT id FROM "categories" WHERE name = 'OTHERS 2'), NOW(), NOW()),
  ('Others 2 Biscuits', 'BISCUITS', 'Packets', true, 4, (SELECT id FROM "categories" WHERE name = 'OTHERS 2'), NOW(), NOW()),
  ('Others 2 Water',    'WATER',    'Pieces',  true, 5, (SELECT id FROM "categories" WHERE name = 'OTHERS 2'), NOW(), NOW()),
  ('Others 2 BP',       'BP',       'Pieces',  true, 6, (SELECT id FROM "categories" WHERE name = 'OTHERS 2'), NOW(), NOW()),
  ('Others 2 Buns',     'BUNS',     'Packets', true, 7, (SELECT id FROM "categories" WHERE name = 'OTHERS 2'), NOW(), NOW()),
  ('Others 2 Bread',    'BREAD',    'Packets', true, 8, (SELECT id FROM "categories" WHERE name = 'OTHERS 2'), NOW(), NOW()),
  ('Others 2 Rusk',     'RUSK',     'Packets', true, 9, (SELECT id FROM "categories" WHERE name = 'OTHERS 2'), NOW(), NOW())
ON CONFLICT DO NOTHING;

-- 3. Rate Sheet (effective 2025-12-18, is_current = true)
INSERT INTO "rate_sheet" ("product_id", "purchase_price", "selling_price", "effective_date", "is_current", "created_at") VALUES
  -- NANDINI
  ((SELECT id FROM "products" WHERE name = 'NANDINI HM'),       47,  47,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'NANDINI TM'),       45,  45,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'NANDINI QM'),       55,  55,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'NANDINI HCM'),      50,  50,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'NANDINI NSM 1000'), 50,  50,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'NANDINI NSM 500'),  52,  52,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'NANDINI BC'),       54,  54,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'NANDINI SC'),       62,  62,  '2025-12-18', true, NOW()),
  -- JERSEY
  ((SELECT id FROM "products" WHERE name = 'Jersey M'),   48, 48, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Jersey FCM'), 64, 64, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Jersey BC'),  52, 52, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Jersey SC'),  50, 50, '2025-12-18', true, NOW()),
  -- GHEE
  ((SELECT id FROM "products" WHERE name = 'Ghee 1000'), 680, 680, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Ghee 500'),  340, 340, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Ghee 200'),  155, 155, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Ghee 100'),  80,  80,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Ghee 50'),   50,  50,  '2025-12-18', true, NOW()),
  -- PEDA
  ((SELECT id FROM "products" WHERE name = 'Peda 250'), 140, 140, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Peda 100'), 60,  60,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Peda 25'),  15,  15,  '2025-12-18', true, NOW()),
  -- T B
  ((SELECT id FROM "products" WHERE name = 'T B 500'), 290, 290, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'T B 200'), 115, 115, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'T B 100'), 60,  60,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'T B 10'),  8,   8,   '2025-12-18', true, NOW()),
  -- GLM
  ((SELECT id FROM "products" WHERE name = 'GLM Box'),  600, 600, '2025-12-18', true, NOW()),
  -- FINO
  ((SELECT id FROM "products" WHERE name = 'FINO Box'), 380, 380, '2025-12-18', true, NOW()),
  -- OTHERS 1
  ((SELECT id FROM "products" WHERE name = 'Others 1 GLM'),   30, 30, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Others 1 FINO'),  13, 13, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Others 1 MM'),    10, 10, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Others 1 LASSI'), 14, 14, '2025-12-18', true, NOW()),
  -- PANEER
  ((SELECT id FROM "products" WHERE name = 'Paneer 1000'), 385, 385, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Paneer 200'),  90,  90,  '2025-12-18', true, NOW()),
  -- OTHERS 2
  ((SELECT id FROM "products" WHERE name = 'Others 2 SMP'),      200, 200, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Others 2 SFM'),      25,  25,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Others 2 Cookies'),  300, 300, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Others 2 Biscuits'), 35,  35,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Others 2 Water'),    20,  20,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Others 2 BP'),       110, 110, '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Others 2 Buns'),     30,  30,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Others 2 Bread'),    20,  20,  '2025-12-18', true, NOW()),
  ((SELECT id FROM "products" WHERE name = 'Others 2 Rusk'),     20,  20,  '2025-12-18', true, NOW())
ON CONFLICT DO NOTHING;
