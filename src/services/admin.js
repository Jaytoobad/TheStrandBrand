import { supabase } from '../lib/supabaseClient';
import { compressImage } from '../lib/imageCompression';
import { THUMB_WIDTH, thumbPath, BUCKET_PATH } from '../lib/imageUrl';
import { safeExternalUrl } from '../lib/safeUrl';
import { isSoldByLength } from '../lib/pricing';

// Every call in this file relies on Supabase RLS's is_admin() check to
// actually enforce access — see supabase/migrations/0001_init.sql. If a
// non-admin somehow reaches these screens, the database rejects the writes.

async function logActivity(action, details = {}) {
  const { data: { user } } = await supabase.auth.getUser();
  await supabase.from('admin_activity').insert({ admin_id: user?.id, action, details });
}

// --- Dashboard ---
export async function fetchDashboardStats() {
  // Every count and row here is inspected for an error. This used to destructure
  // `data` only, so a permission or network failure resolved *successfully* with
  // every count undefined and totalSales coerced to 0 — the dashboard rendered
  // "GH₵0.00" and blank stat cards as if the shop had made no sales, and each
  // caller's `.catch(() => setStats(null))` was unreachable dead code.
  const [
    totalOrdersRes, pendingOrdersRes, deliveredOrdersRes, totalCustomersRes,
    totalProductsRes, paidOrders,
  ] = await Promise.all([
    supabase.from('orders').select('*', { count: 'exact', head: true }),
    // Paid orders the team still has to make and send out (unpaid checkouts are not counted).
    supabase.from('orders').select('*', { count: 'exact', head: true }).in('status', ['paid', 'processing', 'packaged']),
    supabase.from('orders').select('*', { count: 'exact', head: true }).eq('status', 'delivered'),
    supabase.from('profiles').select('*', { count: 'exact', head: true }).eq('role', 'customer'),
    supabase.from('products').select('*', { count: 'exact', head: true }),
    supabase.from('orders').select('total, created_at').eq('payment_status', 'paid'),
  ]);

  const failed = [
    totalOrdersRes.error, pendingOrdersRes.error, deliveredOrdersRes.error,
    totalCustomersRes.error, totalProductsRes.error, paidOrders.error,
  ].find(Boolean);
  if (failed) throw failed;

  const totalOrders = totalOrdersRes.count;
  const pendingOrders = pendingOrdersRes.count;
  const deliveredOrders = deliveredOrdersRes.count;
  const totalCustomers = totalCustomersRes.count;
  const totalProducts = totalProductsRes.count;

  const totalSales = paidOrders.data?.reduce((sum, o) => sum + Number(o.total), 0) || 0;
  const today = new Date().toISOString().slice(0, 10);
  const todaySales = paidOrders.data?.filter((o) => o.created_at.startsWith(today)).reduce((sum, o) => sum + Number(o.total), 0) || 0;

  // head: true returns only the count (data is always null), so read `count`.
  // Made-to-order products don't use stock, so they never count as low stock.
  // A sold-by-length product stores no stock of its own either — its lengths do —
  // so counting it would list every bundle as low regardless of what is in stock.
  const { data: lowStockRows, error: lowStockErr } = await supabase
    .from('products')
    .select('id, stock, categories(sold_by_inches)')
    .lte('stock', 5).eq('allow_preorder', false).eq('is_active', true);
  if (lowStockErr) throw lowStockErr;
  const lowStockCount = (lowStockRows || []).filter((p) => !isSoldByLength(p)).length;

  return {
    totalSales, todaySales, totalOrders, pendingOrders, deliveredOrders, totalCustomers, totalProducts,
    paidOrderCount: paidOrders.data?.length || 0,
    lowStockCount,
  };
}

export async function fetchRecentOrders(limit = 8) {
  const { data, error } = await supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(limit);
  if (error) throw error;
  return data;
}

export async function fetchSalesOverTime(days = 30) {
  const since = new Date();
  since.setDate(since.getDate() - days);
  const { data, error } = await supabase
    .from('orders')
    .select('total, created_at')
    .eq('payment_status', 'paid')
    .gte('created_at', since.toISOString());
  if (error) throw error;
  return data;
}

// --- Products ---
export async function fetchAllProducts() {
  const { data, error } = await supabase.from('products').select('*, categories(name, sold_by_inches), product_images(url, is_primary), product_variants(id, price, stock, option_name, option_value)').order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

// Paginated variant of fetchAllProducts. Same shape as fetchAllOrdersPaged:
// { rows, total }. Used by the Products tab so the admin never scrolls
// through the whole catalogue at once.
export async function fetchAllProductsPaged({ page = 1, pageSize = 25 } = {}) {
  let query = supabase.from('products').select('*, categories(name, sold_by_inches), product_images(url, is_primary), product_variants(id, price, stock, option_name, option_value)', { count: 'exact' }).order('created_at', { ascending: false });
  if (pageSize > 0) {
    const from = (page - 1) * pageSize;
    query = query.range(from, from + pageSize - 1);
  }
  const { data, error, count } = await query;
  if (error) throw error;
  return { rows: data || [], total: count ?? (data?.length || 0) };
}

export async function fetchProductForEdit(id) {
  // No `.order()` here: sort_order belongs to product_variants, not products, and
  // asking PostgREST to order the products table by a column it does not have
  // answers 400 "column products.sort_order does not exist". That rejected every
  // attempt to open a product for editing. The variants are sorted below instead,
  // where the ordering can actually be applied.
  const { data, error } = await supabase.from('products').select('*, categories(name, sold_by_inches), product_images(*), product_variants(*)').eq('id', id).single();
  if (error) throw error;
  return {
    ...data,
    product_variants: [...(data.product_variants || [])].sort(
      (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
    ),
  };
}

export async function saveProduct(product, id) {
  if (id) {
    const { data, error } = await supabase.from('products').update(product).eq('id', id).select().single();
    if (error) throw error;
    await logActivity('update_product', { id, name: product.name });
    return data;
  }
  const { data, error } = await supabase.from('products').insert(product).select().single();
  if (error) throw error;
  await logActivity('create_product', { id: data.id, name: product.name });
  return data;
}

export async function setProductActive(id, isActive) {
  const { error } = await supabase.from('products').update({ is_active: isActive }).eq('id', id);
  if (error) throw error;
  await logActivity(isActive ? 'reactivate_product' : 'deactivate_product', { id });
}

export async function saveProductImages(productId, images) {
  // images: [{ url, sort_order, is_primary }]
  await supabase.from('product_images').delete().eq('product_id', productId);
  if (images.length) {
    const { error } = await supabase.from('product_images').insert(images.map((img) => ({ ...img, product_id: productId })));
    if (error) throw error;
  }
}

// Variants are matched on (option_name, option_value) and updated in place
// rather than deleted and reinserted. The old version regenerated every
// variant UUID on each save, which silently removed customers' cart lines
// (CartContext drops a line whose variant no longer exists) and nulled
// order_items.variant_id on historical orders. Lengths are also the identity
// here: renaming one is a new length, not a replacement of the old one.
export async function saveProductVariants(productId, variants) {
  const { data: existing, error: loadErr } = await supabase
    .from('product_variants')
    .select('id, option_name, option_value')
    .eq('product_id', productId);
  if (loadErr) throw loadErr;

  const kept = new Set();
  const rows = [];

  variants.forEach((v, index) => {
    const optionName = v.option_name.trim();
    const optionValue = v.option_value.trim();
    const key = `${optionName}::${optionValue}`;
    kept.add(key);

    const previous = (existing || []).find(
      (e) => `${e.option_name}::${e.option_value}` === key,
    );

    rows.push(
      previous
        ? supabase
            .from('product_variants')
            .update({
              price: v.price === '' || v.price == null ? null : Number(v.price),
              price_adjustment: Number(v.price_adjustment || 0),
              stock: Number(v.stock || 0),
              sort_order: index,
            })
            .eq('id', previous.id)
        : supabase.from('product_variants').insert({
            product_id: productId,
            option_name: optionName,
            option_value: optionValue,
            price: v.price === '' || v.price == null ? null : Number(v.price),
            price_adjustment: Number(v.price_adjustment || 0),
            stock: Number(v.stock || 0),
            sort_order: index,
          }),
    );
  });

  const removed = (existing || []).filter(
    (e) => !kept.has(`${e.option_name}::${e.option_value}`),
  );

  const results = await Promise.all([
    ...rows,
    ...(removed.length
      ? [supabase.from('product_variants').delete().in('id', removed.map((r) => r.id))]
      : []),
  ]);

  const failure = results.find((r) => r.error);
  if (failure) throw failure.error;
}

// File names are unique (timestamped), so browsers can cache them for a year.
const IMAGE_CACHE_SECONDS = '31536000';

// Uploads the photo plus a small copy for cards/tiles (see src/lib/imageUrl.js).
// A failed thumbnail doesn't block the upload; the site falls back to the full photo.
async function uploadImageWithThumb(file, path) {
  const bucket = supabase.storage.from('product-images');
  const { error } = await bucket.upload(path, file, { cacheControl: IMAGE_CACHE_SECONDS, upsert: false });
  if (error) throw error;
  try {
    const thumb = await compressImage(file, { maxWidth: THUMB_WIDTH, quality: 0.75 });
    const { error: thumbError } = await bucket.upload(thumbPath(path), thumb, { cacheControl: IMAGE_CACHE_SECONDS, upsert: false });
    if (thumbError) throw thumbError;
  } catch (err) {
    console.warn('Thumbnail upload failed', err);
  }
  return bucket.getPublicUrl(path).data.publicUrl;
}

export async function uploadProductImage(file, productId) {
  const ext = file.name.split('.').pop();
  return uploadImageWithThumb(file, `${productId}/${Date.now()}.${ext}`);
}

// --- Categories ---
export async function fetchAllCategories() {
  const { data, error } = await supabase.from('categories').select('*').order('sort_order');
  if (error) throw error;
  return data;
}

// Paginated variant of fetchAllCategories, returning { rows, total }.
//
// Categories are kept in one list because the admin can drag rows to reorder
// them, and reorder_categories() needs the *full* ordered ID list — paging the
// read would break that. So this fetches once and slices client-side, which is
// still a real improvement: the table shows one page instead of every category.
export async function fetchAllCategoriesPaged({ page = 1, pageSize = 25 } = {}) {
  const { data, error } = await supabase.from('categories').select('*').order('sort_order');
  if (error) throw error;
  const rows = data || [];
  if (pageSize <= 0) return { rows, total: rows.length };
  const from = (page - 1) * pageSize;
  return { rows: rows.slice(from, from + pageSize), total: rows.length };
}

export async function reorderCategories(orderedIds) {
  const { error } = await supabase.rpc('reorder_categories', { p_ordered_ids: orderedIds });
  if (error) throw error;
  await logActivity('reorder_categories', { ordered_ids: orderedIds });
}

export async function saveCategory(category, id) {
  if (id) {
    const { error } = await supabase.from('categories').update(category).eq('id', id);
    if (error) throw error;
  } else {
    const { error } = await supabase.from('categories').insert(category);
    if (error) throw error;
  }
}

// Category images share the public `product-images` bucket (same admin-only
// insert policy), kept in their own folder so they're easy to find.
export async function uploadCategoryImage(file) {
  const ext = file.name.split('.').pop();
  return uploadImageWithThumb(file, `categories/${Date.now()}.${ext}`);
}

export async function setCategoryActive(id, isActive) {
  const { error } = await supabase.from('categories').update({ is_active: isActive }).eq('id', id);
  if (error) throw error;
}

// --- Orders ---
// Orders whose status became 'cancelled' or 'expired' more than 24 hours ago
// are hidden from the default admin list (they are never deleted — the privacy
// policy promises 6-year retention, and accounting/reports still need them).
// The status-change time is read from the database so counts and paging stay
// right; the filter is applied server-side, not just in the browser.
//
// Which timestamp is used, in order of reliability:
//   1. order_status_history.created_at for the row matching the current status
//      (written by every status-change path: admin updateOrderStatus, the
//      payment-fulfilment edge function, and the expire-abandoned-orders job).
//   2. orders.updated_at (the same paths all set it).
//   3. orders.created_at (fallback only — for a row that has never changed).
//
// The filter is expressed as a PostgREST `or` so it stays a single query:
//   show the row when the status is not one of the two, OR when the change
//   happened within the last 24 hours.
const HIDDEN_STATUSES = ['cancelled', 'expired'];
const HIDDEN_WINDOW_MS = 24 * 60 * 60 * 1000;

export function orderHiddenSince(order, now = Date.now()) {
  if (!order || !HIDDEN_STATUSES.includes(order.status)) return null;
  const candidates = [];
  const history = order.order_status_history;
  if (Array.isArray(history)) {
    const matching = history.filter((h) => h && h.status === order.status);
    if (matching.length) candidates.push(...matching.map((h) => h.created_at));
  }
  if (order.updated_at) candidates.push(order.updated_at);
  if (order.created_at) candidates.push(order.created_at);
  const ts = candidates
    .map((c) => (c ? new Date(c).getTime() : NaN))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => b - a)[0];
  return Number.isFinite(ts) ? ts : null;
}

export function isOrderHiddenByStatus(order, now = Date.now()) {
  const ts = orderHiddenSince(order, now);
  return ts !== null && now - ts > HIDDEN_WINDOW_MS;
}
export async function fetchAllOrders({ status, paymentStatus, search, includeHidden } = {}) {
  // The `or` filter below is the server-side hiding rule. PostgREST syntax
  // escapes commas/brackets in the value, so the search term is stripped of
  // those characters first (same as before).
  const cutoff = new Date(Date.now() - HIDDEN_WINDOW_MS).toISOString();
  // Server-side hiding rule, expressed as a single PostgREST `or` so counts and
  // paging stay correct. Every status-change path (admin updateOrderStatus,
  // the payment-fulfilment edge function, and the expire-abandoned-orders job)
  // sets orders.updated_at, so that is the reliable server-side timestamp;
  // order_status_history.created_at is the same instant and is used by the
  // client-side helper below. Embedded columns cannot be filtered in PostgREST,
  // so the history table is only consulted after the row comes back.

  return fetchAllOrdersPaged({ status, paymentStatus, search, includeHidden, page: 1, pageSize: 0 });
}

// Paginated variant of fetchAllOrders. `page` is 1-based; `pageSize` of 0 (or
// omitted) returns every row exactly like fetchAllOrders, so callers can opt in
// by passing both numbers. The count is fetched with `count: 'exact', head: true`
// on the same filtered query, so "Page X of Y" stays correct when filters or the
// 24h hiding window change — paging is computed server-side, not by slicing an
// in-memory array that may already have dropped hidden rows.
export async function fetchAllOrdersPaged({ status, paymentStatus, search, includeHidden, page = 1, pageSize = 25 } = {}) {
  const cutoff = new Date(Date.now() - HIDDEN_WINDOW_MS).toISOString();
  // .or() in supabase-js already wraps the argument as or=(...), so we pass a
  // flat comma-separated list: show if status not cancelled/expired, OR if
  // updated_at is within the 24h window.
  const orFilter = `status.not.in.(${HIDDEN_STATUSES.join(',')}),updated_at.gte.${cutoff}`;

  let query = supabase.from('orders').select('*, order_items(*), order_status_history(*)', { count: 'exact' }).order('created_at', { ascending: false });
  if (!includeHidden) query = query.or(orFilter);
  if (status) query = query.eq('status', status);
  if (paymentStatus) query = query.eq('payment_status', paymentStatus);
  // Commas and brackets would break the .or() filter syntax, so strip them.
  const term = search?.replace(/[,()%*]/g, ' ').trim();
  if (term) query = query.or(`order_number.ilike.%${term}%,customer_name.ilike.%${term}%,customer_email.ilike.%${term}%`);

  if (pageSize > 0) {
    const from = (page - 1) * pageSize;
    query = query.range(from, from + pageSize - 1);
  }

  const { data, error, count } = await query;
  if (error) throw error;
  return { rows: data || [], total: count ?? (data?.length || 0) };
}

export async function fetchAdminOrderById(id) {
  const { data, error } = await supabase.from('orders').select('*, order_items(*), order_status_history(*)').eq('id', id).single();
  if (error) throw error;

  // Admin view shows the product photo next to each line, so resolve the
  // primary image per item the same way the customer view does — a second
  // query over the collected product_ids, then attach the rows per item.
  // Deleted products (product_id null) simply get an empty list and show the
  // placeholder; no RLS or migration change is involved.
  const productIds = [...new Set((data.order_items || []).map((item) => item.product_id).filter(Boolean))];
  const imagesByProduct = new Map();
  if (productIds.length) {
    const { data: images, error: imageError } = await supabase
      .from('product_images')
      .select('product_id, url, is_primary, sort_order')
      .in('product_id', productIds)
      .order('sort_order');
    if (!imageError) {
      for (const image of images || []) {
        const productImages = imagesByProduct.get(image.product_id) || [];
        productImages.push(image);
        imagesByProduct.set(image.product_id, productImages);
      }
    }
  }

  return {
    ...data,
    order_items: (data.order_items || []).map((item) => ({
      ...item,
      product_images: imagesByProduct.get(item.product_id) || [],
    })),
  };
}

export async function updateOrderStatus(orderId, status, note) {
  const { error } = await supabase.from('orders').update({ status, updated_at: new Date().toISOString() }).eq('id', orderId);
  if (error) throw error;
  await supabase.from('order_status_history').insert({ order_id: orderId, status, note });
  await logActivity('update_order_status', { orderId, status });

  // Send status change notifications to the customer for tracked statuses.
  // Dispatched and in_transit are excluded — the delivery company handles those updates.
  if (['paid', 'delivered', 'cancelled', 'refunded', 'packaged'].includes(status)) {
    try {
      // Send-once for 'packaged': do not send if an earlier 'packaged' row exists in history.
      // The current update's own row was just inserted, so we check for any 'packaged' row
      // with an earlier created_at (or simply count > 1 after the insert).
      if (status === 'packaged') {
        const { data: previousPackaged, error: historyError } = await supabase
          .from('order_status_history')
          .select('created_at')
          .eq('order_id', orderId)
          .eq('status', 'packaged')
          .order('created_at', { ascending: true })
          .limit(2);
        if (historyError) throw historyError;
        // If there are 2 or more packaged rows, this is not the first one — skip notification.
        if (previousPackaged && previousPackaged.length >= 2) {
          console.log('Skipping packaged notification: order already has earlier packaged status');
        } else {
          const { data: order } = await supabase.from('orders').select('id, order_number, customer_name, customer_email, customer_phone, total, delivery_region, delivery_city, delivery_area').eq('id', orderId).single();
          if (order) {
            const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/order-status-notifications`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${(await supabase.auth.getSession()).data.session?.access_token}`,
              },
              body: JSON.stringify({ orderId: order.id, status }),
            });
            if (!res.ok) console.warn('Status notification failed:', await res.text());
          }
        }
      } else {
        const { data: order } = await supabase.from('orders').select('id, order_number, customer_name, customer_email, customer_phone, total, delivery_region, delivery_city, delivery_area').eq('id', orderId).single();
        if (order) {
          const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/order-status-notifications`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${(await supabase.auth.getSession()).data.session?.access_token}`,
            },
            body: JSON.stringify({ orderId: order.id, status }),
          });
          if (!res.ok) console.warn('Status notification failed:', await res.text());
        }
      }
    } catch (err) {
      console.warn('Could not send status notification:', err);
    }
  }
}

export async function updateOrderShipping(orderId, fields) {
  // The tracking link is shown to customers as a clickable link, so a value that
  // is not a plain http(s) URL is rejected here rather than stored and quietly
  // dropped at display time.
  const url = String(fields.external_tracking_url || '').trim();
  if (url && !safeExternalUrl(url)) {
    throw new Error('The tracking link must be a full http:// or https:// address.');
  }
  const { error } = await supabase.from('orders').update(fields).eq('id', orderId);
  if (error) throw error;
}

export async function deleteOrder(orderId) {
  const { error } = await supabase.from('orders').delete().eq('id', orderId);
  if (error) throw error;
  await logActivity('delete_order', { id: orderId });
}

export async function deleteUnpaidOrders() {
  // Deletes all orders where payment_status is not 'paid' (i.e. pending, failed, refunded).
  // The cascade on order_items, order_status_history, payments handles dependent rows.
  const { error } = await supabase.from('orders').delete().neq('payment_status', 'paid');
  if (error) throw error;
  await logActivity('delete_unpaid_orders', {});
}

// --- Manual order cleanup (replaces the automatic hourly cron) ---
// Both calls go through SECURITY DEFINER Postgres functions
// (migrations/0030_admin_clear_expired_failed.sql) that re-check the caller is an
// an admin and re-check the allow-listed statuses themselves. The browser never
// issues a raw DELETE, so a non-admin cannot clear orders even if they reach this
// code, and the statuses can never be faked from the UI.
//
// What counts:
//   expired — status 'expired' (checkout started, never paid, released by the
//             old cron) or status 'pending_payment' with payment_status 'failed'.
//   failed  — status 'pending_payment' with payment_status 'failed' (Paystack gave
//             a final answer: failed/abandoned). The two groups overlap, which is
//             why the preview reports them separately.
// Never cleared: paid, processing, packaged, dispatched, in_transit, delivered,
//   cancelled, refunded — and any order whose payment_status is 'paid' or
//   'refunded', whatever its status. The allow-list in the function is the source
//   of truth, not a deny-list.

// Read-only preview for the "are you sure" step. Returns counts split by type
// plus the oldest and newest created_at, or nulls when there is nothing to clear.
export async function previewExpiredFailedOrders() {
  const { data, error } = await supabase.rpc('admin_preview_expired_failed_orders');
  if (error) throw error;
  return data?.[0] || { expired_count: 0, failed_count: 0, total_count: 0, oldest_created_at: null, newest_created_at: null };
}

// Performs the clear in a single transaction, in FK dependency order, and writes
// an audit row. Returns { orders_cleared, order_numbers }.
export async function clearExpiredFailedOrders() {
  const { data, error } = await supabase.rpc('admin_clear_expired_failed_orders');
  if (error) throw error;
  return data?.[0] || { orders_cleared: 0, order_numbers: [] };
}

// --- Customers ---
export async function fetchAllCustomers() {
  // Get all customer-role profiles
  const { data: customerProfiles, error: custErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('role', 'customer')
    .order('created_at', { ascending: false });
  if (custErr) throw custErr;

  // Get all profiles that have at least one order (regardless of role)
  const { data: orderUserIds, error: orderErr } = await supabase
    .from('orders')
    .select('user_id')
    .not('user_id', 'is', null);
  if (orderErr) throw orderErr;

  const userIdsWithOrders = [...new Set((orderUserIds || []).map((o) => o.user_id))];
  const missingIds = userIdsWithOrders.filter((id) => !(customerProfiles || []).some((c) => c.id === id));

  let extraProfiles = [];
  if (missingIds.length) {
    const { data: extra, error: extraErr } = await supabase
      .from('profiles')
      .select('*')
      .in('id', missingIds);
    if (extraErr) throw extraErr;
    extraProfiles = extra || [];
  }

  const allProfiles = [...(customerProfiles || []), ...extraProfiles].sort(
    (a, b) => new Date(b.created_at) - new Date(a.created_at)
  );

  // Map registered emails (lowercase) to profile IDs for deduplication
  const registeredEmailMap = new Map();
  allProfiles.forEach((p) => {
    if (p.email) registeredEmailMap.set(p.email.toLowerCase(), p.id);
  });

  // Get guest orders (no user_id) with paid status
  const { data: guestOrders, error: guestErr } = await supabase
    .from('orders')
    .select('customer_email, customer_name, customer_phone, total')
    .is('user_id', null)
    .eq('payment_status', 'paid');
  if (guestErr) throw guestErr;

  // Group guest orders by email (case-insensitive)
  const guestStatsByEmail = {};
  (guestOrders || []).forEach((o) => {
    const emailKey = (o.customer_email || '').toLowerCase();
    if (!emailKey) return;
    // Skip if this email belongs to a registered user
    if (registeredEmailMap.has(emailKey)) return;
    if (!guestStatsByEmail[emailKey]) {
      guestStatsByEmail[emailKey] = {
        count: 0,
        total: 0,
        name: o.customer_name || '',
        phone: o.customer_phone || '',
        email: o.customer_email,
        firstOrderDate: o.created_at,
      };
    }
    guestStatsByEmail[emailKey].count += 1;
    guestStatsByEmail[emailKey].total += Number(o.total);
  });

  // Only paid orders count towards "Total spent" (abandoned checkouts don't).
  const { data: orders } = await supabase
    .from('orders')
    .select('user_id, total')
    .not('user_id', 'is', null)
    .eq('payment_status', 'paid');
  const statsByUser = {};
  (orders || []).forEach((o) => {
    if (!statsByUser[o.user_id]) statsByUser[o.user_id] = { count: 0, total: 0 };
    statsByUser[o.user_id].count += 1;
    statsByUser[o.user_id].total += Number(o.total);
  });

  const registeredCustomers = allProfiles.map((c) => ({
    ...c,
    orderCount: statsByUser[c.id]?.count || 0,
    totalSpent: statsByUser[c.id]?.total || 0,
    isGuest: false,
  }));

  const guestCustomers = Object.entries(guestStatsByEmail).map(([emailKey, g]) => ({
    id: `guest-${emailKey}`,
    email: g.email,
    first_name: g.name.split(' ')[0] || '',
    last_name: g.name.split(' ').slice(1).join(' ') || '',
    phone: g.phone,
    created_at: g.firstOrderDate || new Date().toISOString(),
    orderCount: g.count,
    totalSpent: g.total,
    role: 'customer',
    isGuest: true,
  }));

  return [...guestCustomers, ...registeredCustomers].sort(
    (a, b) => new Date(b.created_at) - new Date(a.created_at)
  );
}

// Paginated variant of fetchAllCustomers, returning { rows, total }.
//
// Customers are aggregated from profiles + orders + guest orders, which cannot
// be expressed as a single PostgREST range(), so the full list is built once and
// sliced client-side — same reasoning as fetchAllCategoriesPaged. The benefit
// is still real: one page of customers instead of the whole file.
export async function fetchAllCustomersPaged({ page = 1, pageSize = 25 } = {}) {
  const rows = await fetchAllCustomers();
  if (pageSize <= 0) return { rows, total: rows.length };
  const from = (page - 1) * pageSize;
  return { rows: rows.slice(from, from + pageSize), total: rows.length };
}

// --- Reviews ---
export async function fetchAllReviews() {
  const { data, error } = await supabase.from('reviews').select('*, products(name), profiles(first_name, last_name)').order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

export async function setReviewStatus(id, fields) {
  const { error } = await supabase.from('reviews').update(fields).eq('id', id);
  if (error) throw error;
}

// --- Error reports ---
// Reads are gated by RLS (is_admin), so no extra check is needed here.

export async function fetchErrorReports({ includeResolved = false, limit = 100 } = {}) {
  let query = supabase
    .from('error_reports')
    .select('id, fingerprint, message, stack, source, url, user_id, context, occurrences, first_seen, last_seen, resolved_at')
    .order('last_seen', { ascending: false })
    .limit(limit);
  if (!includeResolved) query = query.is('resolved_at', null);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

// Resolving is not deleting: the row stays so a bug that returns is recognised as
// the same one, and the Edge Function reopens it on the next occurrence.
export async function setErrorReportResolved(id, resolved) {
  const { error } = await supabase
    .from('error_reports')
    .update({ resolved_at: resolved ? new Date().toISOString() : null })
    .eq('id', id);
  if (error) throw error;
}

export async function deleteReview(id) {
  const { error } = await supabase.from('reviews').delete().eq('id', id);
  if (error) throw error;
}

// --- Inventory ---
export async function fetchInventory() {
  // The errors were destructured away and discarded, so this never rejected.
  // AdminInventory's `.catch(() => setLoadError(true))` and its <LoadError>
  // were unreachable, and a failed read rendered an empty inventory telling the
  // owner the shop had no variants — on the one screen that manages per-length
  // stock.
  const [productsRes, variantsRes] = await Promise.all([
    // categories(sold_by_inches) is needed because a sold-by-length product keeps
    // no stock of its own: the real count lives on its lengths, so the product
    // row would otherwise read as permanently out of stock.
    supabase.from('products').select('id, name, stock, is_active, allow_preorder, categories(sold_by_inches)').order('name'),
    supabase.from('product_variants').select('id, product_id, option_name, option_value, price, stock, sort_order, products(name)').order('sort_order'),
  ]);
  const failed = [productsRes.error, variantsRes.error].find(Boolean);
  if (failed) throw failed;
  return { products: productsRes.data || [], variants: variantsRes.data || [] };
}

// Paginated variant of fetchInventory, returning { rows, total, variants }.
//
// Only the Products table is paginated — the Variants table is kept in full
// because the products table's stock/status for sold-by-length products is
// derived from the sum of its lengths, so every variant row is needed to render
// any page of products correctly. `rows` maps to the Products table.
export async function fetchInventoryPaged({ page = 1, pageSize = 25 } = {}) {
  const [productsRes, variantsRes] = await Promise.all([
    supabase.from('products').select('id, name, stock, is_active, allow_preorder, categories(sold_by_inches)', { count: 'exact' }).order('name'),
    supabase.from('product_variants').select('id, product_id, option_name, option_value, price, stock, sort_order, products(name)').order('sort_order'),
  ]);
  const failed = [productsRes.error, variantsRes.error].find(Boolean);
  if (failed) throw failed;
  const allProducts = productsRes.data || [];
  if (pageSize <= 0) return { rows: allProducts, total: allProducts.length, variants: variantsRes.data || [] };
  const from = (page - 1) * pageSize;
  return { rows: allProducts.slice(from, from + pageSize), total: allProducts.length, variants: variantsRes.data || [] };
}

export async function updateProductStock(id, stock) {
  const { error } = await supabase.from('products').update({ stock }).eq('id', id);
  if (error) throw error;
}

export async function updateVariantStock(id, stock) {
  const { error } = await supabase.from('product_variants').update({ stock }).eq('id', id);
  if (error) throw error;
}

// --- Delivery fees ---
// changes: [{ region, fee }]. RLS silently skips rows a non-admin can't
// update, so an empty result is treated as a failure.
export async function updateDeliveryRates(changes) {
  const updatedAt = new Date().toISOString();
  const results = await Promise.all(
    changes.map(({ region, fee }) =>
      supabase.from('delivery_rates').update({ fee, updated_at: updatedAt }).eq('region', region).select('region')),
  );
  const failed = results.find((r) => r.error || !r.data?.length);
  if (failed) throw failed.error || new Error('Delivery fee update was not allowed.');
  await logActivity('update_delivery_rates', { changes });
}

// --- Thumbnails ---
// Generates missing thumbnails for product and category images in the product-images bucket.
// Returns a summary: { created, existed, failed, details: [{ url, status, error }] }
// Safe to run multiple times (skips existing thumbnails).
export async function generateMissingThumbnails(onProgress) {
  // 1. Collect all image URLs from product_images and categories that point to the product-images bucket.
  const [{ data: productImages, error: prodErr }, { data: categories, error: catErr }] = await Promise.all([
    supabase.from('product_images').select('url'),
    supabase.from('categories').select('image_url'),
  ]);
  if (prodErr) throw prodErr;
  if (catErr) throw catErr;

  const allUrls = [
    ...(productImages || []).map((r) => r.url).filter(Boolean),
    ...(categories || []).map((r) => r.image_url).filter(Boolean),
  ].filter((u) => u && u.includes(BUCKET_PATH) && !u.includes('.thumb.'));

  // Deduplicate
  const uniqueUrls = [...new Set(allUrls)];

  const results = { created: 0, existed: 0, failed: 0, details: [] };
  const bucket = supabase.storage.from('product-images');

  // 2. Process in batches of 5
  const BATCH_SIZE = 5;
  for (let i = 0; i < uniqueUrls.length; i += BATCH_SIZE) {
    const batch = uniqueUrls.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (fullUrl) => {
        const thumbUrl = thumbPath(fullUrl);
        // Extract the storage path from the public URL
        const path = fullUrl.split(BUCKET_PATH)[1];
        const thumbPathStr = thumbPath(path);

        try {
          // Check if thumbnail already exists (HEAD request to public URL)
          const headRes = await fetch(thumbUrl, { method: 'HEAD' });
          if (headRes.ok) {
            results.existed++;
            results.details.push({ url: fullUrl, status: 'existed' });
            return;
          }

          // 3. Download the full image
          const imgRes = await fetch(fullUrl);
          if (!imgRes.ok) throw new Error(`Failed to download: ${imgRes.status}`);
          const blob = await imgRes.blob();
          const file = new File([blob], path.split('/').pop(), { type: blob.type || 'image/jpeg' });

          // 4. Compress to thumbnail using same settings as uploadImageWithThumb
          const thumbFile = await compressImage(file, { maxWidth: THUMB_WIDTH, quality: 0.75 });

          // 5. Upload thumbnail with upsert:false and same cacheControl
          const { error: uploadErr } = await bucket.upload(thumbPathStr, thumbFile, {
            cacheControl: IMAGE_CACHE_SECONDS,
            upsert: false,
          });
          if (uploadErr) throw uploadErr;

          results.created++;
          results.details.push({ url: fullUrl, status: 'created' });
        } catch (err) {
          results.failed++;
          results.details.push({ url: fullUrl, status: 'failed', error: String(err) });
        }
      }),
    );

    // Report progress
    if (onProgress) {
      onProgress({
        processed: Math.min(i + BATCH_SIZE, uniqueUrls.length),
        total: uniqueUrls.length,
        ...results,
      });
    }
  }

  return results;
}
