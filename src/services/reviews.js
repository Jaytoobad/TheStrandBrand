import { supabase } from '../lib/supabaseClient';

// Orders at or past the "paid" stage. A customer who has paid for a product
// may review it; it does not have to have been delivered yet.
export const REVIEWABLE_ORDER_STATUSES = [
  'paid',
  'processing',
  'packaged',
  'dispatched',
  'in_transit',
  'delivered',
];

// Writes a review.
//
// Today the RLS insert policy (reviews_owner_insert) only accepts a customer
// with a delivered order containing this product. The review gating migration
// relaxes that to "any signed-in customer, for their own account", with the
// purchase recorded as a verified purchase mark instead of a condition.
// Either way a new review starts unapproved and appears once an admin has
// approved it.
export async function submitReview({ productId, orderId, rating, comment, userId }) {
  const payload = {
    product_id: productId,
    user_id: userId,
    rating: Number(rating),
    comment: typeof comment === 'string' ? comment.trim() : comment,
  };
  // The order link is only ever proof of the purchase, so it goes over when
  // we know it and is left out when we do not. A purchase is not required to
  // leave a review.
  if (orderId) payload.order_id = orderId;

  // The inserted row comes back so the caller can tell whether the review
  // landed in the approval queue or was published straight away. `maybeSingle`
  // and not `single`: if the row is not visible to the writer (it is their
  // own review, so it should be) the insert still succeeded and must not be
  // reported as a failure.
  const { data, error } = await supabase
    .from('reviews')
    .insert(payload)
    .select('*')
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

// Updates a review the customer already wrote.
//
// The review gating migration gives owners an update policy, and the
// moderation trigger sends an edited review back to the approval queue. Until
// that migration is applied the only thing an owner may do to their own review
// is delete it, so this falls back to delete-then-insert.
export async function updateOwnReview(review, { rating, comment }) {
  if (!review?.id) throw new Error('No review to update.');
  const nextRating = Number(rating);
  const nextComment = typeof comment === 'string' ? comment.trim() : '';

  const { data, error } = await supabase
    .from('reviews')
    .update({ rating: nextRating, comment: nextComment })
    .eq('id', review.id)
    .select('*')
    .maybeSingle();
  if (error) throw error;

  // An update that the policy refuses changes nothing and comes back with no
  // row, so check the row really holds the new values before believing it.
  if (data && data.rating === nextRating && (data.comment || '').trim() === nextComment) {
    return data;
  }

  const removed = await supabase
    .from('reviews')
    .delete()
    .eq('id', review.id)
    .select('id')
    .maybeSingle();
  if (removed.error) throw removed.error;
  if (!removed.data) throw new Error('Could not update your review. Please try again.');

  return submitReview({
    productId: review.product_id,
    orderId: review.order_id,
    rating: nextRating,
    comment: nextComment,
    userId: review.user_id,
  });
}

export async function fetchReviewedProductIds(orderId, userId) {
  const { data, error } = await supabase
    .from('reviews')
    .select('product_id')
    .eq('order_id', orderId)
    .eq('user_id', userId);
  if (error) throw error;
  // Coerce null to []: an account with no reviews yet gets null, and every
  // caller indexes the result with .includes() / .length.
  return (data || []).map((review) => review.product_id);
}

// Every review this customer has written, approved or not, so the page can
// tell them which products they have already reviewed.
//
// `select('*')` on purpose: the "verified purchase" flag and the moderation
// status arrive with the review gating migration, and naming a column that
// does not exist yet makes the whole query fail. Reading the fields
// defensively (see reviewStatus in lib/reviewGating) keeps this working
// before and after that migration.
export async function fetchUserReviews(userId) {
  if (!userId) return [];
  const { data, error } = await supabase
    .from('reviews')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

// The product a customer is on their way to review, resolved from the slug
// in the URL. Used for the deep link from a product page.
export async function fetchReviewTarget(slug) {
  if (!slug) return null;
  const { data, error } = await supabase
    .from('products')
    .select('id, name, slug')
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

// Public list of approved reviews, newest first. RLS means an anonymous visitor
// can only ever see approved, unhidden reviews — the same rows the storefront
// shows. `products` may be null if a product was archived after the review was
// written, so callers must handle a missing product.
export async function fetchApprovedReviewsPage(limit = 200) {
  const { data, error } = await supabase
    .from('reviews')
    .select('id, rating, comment, created_at, products(id, name, slug)')
    .eq('is_approved', true)
    .eq('is_hidden', false)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  // Coerce null to []: a shop with no approved reviews returns null, and both
  // the public Reviews page and the footer widget index the result with
  // `.length` / `.map` — null made the whole homepage throw.
  return data || [];
}

// The products this customer can write or edit a review for: the ones they
// have paid for.
//
// Products they have already reviewed are in this list too, because a
// customer who wants to change what they wrote should not have to find the
// old order to get to it.
//
// One entry per product, not per order: a review is per product, so buying
// the same wig twice still leaves one review to write. The newest order wins,
// so the order link points at the most recent purchase.
export async function fetchReviewCandidates(userId) {
  const { data: orders, error } = await supabase
    .from('orders')
    .select('id, created_at, order_items(product_id, product_name, products(id, slug))')
    .eq('user_id', userId)
    .in('status', REVIEWABLE_ORDER_STATUSES)
    .order('created_at', { ascending: false });
  if (error) throw error;

  const { data: existing, error: existingError } = await supabase
    .from('reviews')
    .select('product_id')
    .eq('user_id', userId);
  if (existingError) throw existingError;

  const alreadyReviewed = new Set((existing || []).map((r) => r.product_id));
  const seen = new Set();
  const eligible = [];

  for (const order of orders || []) {
    for (const item of order.order_items || []) {
      if (!item.product_id || seen.has(item.product_id)) continue;
      seen.add(item.product_id);
      eligible.push({
        productId: item.product_id,
        productName: item.product_name,
        productSlug: item.products?.slug ?? null,
        orderId: order.id,
        reviewed: alreadyReviewed.has(item.product_id),
      });
    }
  }

  return eligible;
}
