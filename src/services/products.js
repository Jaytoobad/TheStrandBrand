import { supabase } from '../lib/supabaseClient';
import { displayPrice } from '../lib/pricing';

// Every read here only ever sees active/public rows thanks to RLS —
// no need to filter is_active client-side for security, though we still
// do it for correctness/clarity.

export async function fetchCategories() {
  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .eq('is_active', true)
    .order('sort_order');
  if (error) throw error;
  // Coerce null to []: a fresh/empty categories table returns null, and every
  // caller (the Home category carousel, the product form, the shop filter)
  // indexes `.length` on the result. Returning null made the whole homepage
  // throw "Cannot read properties of null (reading 'length')".
  return data || [];
}

export async function fetchProducts({ categorySlug, isNewArrival, isFeatured, search, sort } = {}) {
  let query = supabase
    .from('products')
    // sold_by_inches and the variants are needed so a length-priced product can
    // show "from <cheapest length>" instead of a misleading single price or an
    // out-of-stock badge derived from the product row.
    .select('*, categories(name, slug, sold_by_inches), product_images(url, is_primary, sort_order), product_variants(id, price, stock)')
    .eq('is_active', true);

  if (categorySlug) {
    // A renamed category leaves the old slug in the URL. Falling through with no
    // filter at all would list every product in the shop under the heading for
    // the category the customer actually chose, which is worse than showing none.
    const current = await resolveCategorySlug(categorySlug);
    if (!current) return [];
    const { data: target } = await supabase
      .from('categories')
      .select('id')
      .eq('slug', current)
      .maybeSingle();
    if (!target) return [];
    query = query.eq('category_id', target.id);
  }
  if (isNewArrival) query = query.eq('is_new_arrival', true);
  if (isFeatured) query = query.eq('is_featured', true);
  if (search) query = query.ilike('name', `%${search}%`);

  switch (sort) {
    case 'price_asc': query = query.order('price', { ascending: true }); break;
    case 'price_desc': query = query.order('price', { ascending: false }); break;
    case 'newest': query = query.order('created_at', { ascending: false }); break;
    default: query = query.order('created_at', { ascending: false });
  }

  const { data, error } = await query;
  if (error) throw error;
  const rows = data || [];
  // Sort by the price customers actually pay, so sale items and length-priced
  // products land in the right place. `rows` is never null here, so the spread
  // below cannot throw "Cannot read properties of null".
  if (sort === 'price_asc' || sort === 'price_desc') {
    const direction = sort === 'price_asc' ? 1 : -1;
    return [...rows].sort((a, b) => (displayPrice(a) - displayPrice(b)) * direction);
  }
  return rows;
}

// Current prices for the products in a cart, so the cart never shows an old
// price after the shop changes it (the server always charges today's price).
// `allow_preorder` has to be selected explicitly: CartContext reads it to decide
// whether a line has a stock ceiling at all, and it was missing here, so every
// made-to-order product read as stock-tracked and its cart line was capped (or
// dropped) against a stock number that does not apply to it.
export async function fetchCartPrices(productIds) {
  const { data, error } = await supabase
    .from('products')
    .select('id, price, sale_price, stock, is_active, allow_preorder, categories(sold_by_inches), product_variants(id, price, price_adjustment, stock)')
    .in('id', productIds);
  if (error) throw error;
  return data;
}

// A slug goes stale whenever a record is renamed: the admin form regenerates the
// slug from the name on every save, so a link already shared on WhatsApp or
// bookmarked by a customer would 404. Migration 0020 records the old value on
// every change, so a stale link can be followed to the record it used to point at.
//
// Renames chain. Rename a product twice and the table holds a->b and b->c, so a
// customer still holding the original link `a` needs both hops followed. The hop
// count is capped and every visited slug is remembered, so a cycle introduced by
// reusing a vacated slug terminates instead of spinning.
const MAX_REDIRECT_HOPS = 5;

async function followSlugRedirects(kind, slug) {
  let current = slug;
  const seen = new Set([slug]);

  for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop += 1) {
    const { data, error } = await supabase
      .from('slug_redirects')
      .select('new_slug')
      .eq('kind', kind)
      .eq('old_slug', current)
      .maybeSingle();
    if (error) throw error;
    if (!data) return current;
    if (seen.has(data.new_slug)) return current;
    seen.add(data.new_slug);
    current = data.new_slug;
  }
  return current;
}

export async function resolveCategorySlug(slug) {
  return followSlugRedirects('category', slug);
}

async function fetchProductRowBySlug(slug) {
  const { data, error } = await supabase
    .from('products')
    .select('*, categories(name, slug, sold_by_inches), product_images(*), product_variants(*)')
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle();
  if (error) throw error;
  return data;
}

// Returns null when the slug is unknown, rather than throwing, so the page can
// show "we couldn't find that product" for a dead link instead of a generic
// failure message that suggests trying again might help.
export async function fetchProductBySlug(slug) {
  const direct = await fetchProductRowBySlug(slug);
  if (direct) return direct;

  const current = await followSlugRedirects('product', slug);
  if (current === slug) return null;

  return fetchProductRowBySlug(current);
}

export async function fetchApprovedReviews(productId) {
  const { data, error } = await supabase
    .from('reviews')
    .select('*, profiles(first_name, last_name)')
    .eq('product_id', productId)
    .eq('is_approved', true)
    .eq('is_hidden', false)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}
