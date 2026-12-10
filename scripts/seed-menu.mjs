/**
 * Seed Steak Factory menu items and categories into Supabase.
 * Run once: node scripts/seed-menu.mjs
 *
 * Requires VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env
 */
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Load .env manually (no dotenv dependency needed)
const envPath = resolve(__dirname, '../.env');
const env = Object.fromEntries(
  readFileSync(envPath, 'utf8')
    .split('\n')
    .filter(l => l.includes('=') && !l.startsWith('#'))
    .map(l => l.split('=').map(s => s.trim()))
);

const supabase = createClient(
  env.VITE_SUPABASE_URL,
  env.VITE_SUPABASE_PUBLISHABLE_KEY
);

const categories = [
  { name: 'Ribeye & Striploin',    sort_order: 1 },
  { name: 'Angus, T-Bone & Wagyu', sort_order: 2 },
  { name: 'Other Steak Cuts',      sort_order: 3 },
];

const menuItems = [
  // Ribeye & Striploin
  { name: 'Butteraged Ribeye',  price: 1200, unit: '/kg',   sort_order: 1, category_name: 'Ribeye & Striploin',    description: 'Original butteraged process ribeye since 2015. Cut options: 2, 3, 4, or 5 cuts per kilo. 2 cuts: 1.5–1.9" | 3 cuts: 1" | 4 cuts: 0.80" | 5 cuts: 0.50"' },
  { name: 'Marbled Ribeye',     price: 1150, unit: '/kg',   sort_order: 2, category_name: 'Ribeye & Striploin',    description: 'Premium Meltique process ribeye since 2024. Cut options: 2, 3, 4, or 5 cuts per kilo. 2 cuts: 1" | 3 cuts: 0.80–0.90" | 4 cuts: 0.70" | 5 cuts: 0.50"' },
  { name: 'Marbled Striploin',  price: 1100, unit: '/kg',   sort_order: 3, category_name: 'Ribeye & Striploin',    description: 'Premium Meltique process striploin since 2024. Cut options: 2, 3, 4, or 5 cuts per kilo. 2 cuts: 1.5–1.9" | 3 cuts: 1" | 4 cuts: 0.80" | 5 cuts: 0.50"' },
  // Angus, T-Bone & Wagyu
  { name: 'Angus Ribeye',       price: 1400, unit: '/500g', sort_order: 4, category_name: 'Angus, T-Bone & Wagyu', description: 'First Angus ribeye butteraged process in the Philippines. 500g per pack. Thickness: approximately 1" per cut.' },
  { name: 'Butteraged T-Bone',  price: 1100, unit: '/kg',   sort_order: 5, category_name: 'Angus, T-Bone & Wagyu', description: 'Original butteraged process T-bone. Cut options: 2, 3, or 4 cuts per kilo. 2 cuts: 1" | 3 cuts: 0.80–0.90" | 4 cuts: 0.80"' },
  { name: 'Wagyu Cubes',        price: 900,  unit: '/kg',   sort_order: 6, category_name: 'Angus, T-Bone & Wagyu', description: 'Original Kuchidoke Wagyu Cubes. 1 kilo per pack. Approximately 50–70 pieces per pack.' },
  // Other Steak Cuts
  { name: 'Rounded Ribeye',     price: 1999, unit: '/kg',   sort_order: 7, category_name: 'Other Steak Cuts',      description: 'Most premium Meltique process ribeye. Cut options: 2, 3, or 4 cuts per kilo. 2 cuts: 1" | 3 cuts: 0.80–0.90" | 4 cuts: 0.50"' },
  { name: 'Marbled Flatiron',   price: 1050, unit: '/kg',   sort_order: 8, category_name: 'Other Steak Cuts',      description: 'Premium Meltique process flatiron. Cut option: 5 cuts per kilo. Thickness: approximately 0.50" per cut.' },
  { name: 'Top Sirloin',        price: 1099, unit: '/kg',   sort_order: 9, category_name: 'Other Steak Cuts',      description: 'Original top sirloin butteraged process. Cut options: 5 or 6 cuts per kilo. 5 cuts: 0.50" | 6 cuts: 0.40"' },
];

async function seed() {
  console.log('🥩 Seeding Steak Factory menu...\n');

  // 1. Upsert categories
  for (const cat of categories) {
    const { data, error } = await supabase
      .from('categories')
      .upsert([cat], { onConflict: 'name' })
      .select()
      .single();
    if (error) { console.error(`❌ Category "${cat.name}":`, error.message); continue; }
    console.log(`✅ Category: ${data.name} (${data.id})`);
  }

  // 2. Fetch categories to get their UUIDs
  const { data: cats, error: catErr } = await supabase.from('categories').select('id, name');
  if (catErr) { console.error('❌ Could not fetch categories:', catErr.message); return; }
  const catMap = Object.fromEntries(cats.map(c => [c.name, c.id]));

  // 3. Upsert menu items
  for (const item of menuItems) {
    const { category_name, ...rest } = item;
    const category_id = catMap[category_name];
    if (!category_id) { console.warn(`⚠️  No category found for "${category_name}"`); continue; }

    const payload = { ...rest, category_id, out_of_stock: false, stock: 100, image_url: '' };
    const { data, error } = await supabase
      .from('menu_items')
      .upsert([payload], { onConflict: 'name' })
      .select()
      .single();
    if (error) { console.error(`❌ Item "${item.name}":`, error.message); continue; }
    console.log(`  ✅ ${data.name} — ₱${data.price}${data.unit}`);
  }

  console.log('\n🎉 Seed complete!');
}

seed();
