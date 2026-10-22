// The rules for a customer review, in one place, so the review form, the
// account order page and the tests all agree on them.
//
// The database enforces the same limits (see the proposed migration
// supabase/migrations/0032_review_gating.sql): a rating between 1 and 5 and
// a comment between 10 and 1000 characters. This file is the friendly front
// half of that, so the customer is told what is wrong before the round trip.
export const REVIEW_MIN_LENGTH = 10;
export const REVIEW_MAX_LENGTH = 1000;
export const REVIEW_MIN_RATING = 1;
export const REVIEW_MAX_RATING = 5;

// Star values, highest first, the way the rating summary lists them.
export const RATING_VALUES = [5, 4, 3, 2, 1];

// Checks a review before it is sent. Returns an object of field -> message,
// empty when the review is fine.
export function validateReview({ rating, comment } = {}) {
  const errors = {};

  const value = Number(rating);
  if (!Number.isInteger(value) || value < REVIEW_MIN_RATING || value > REVIEW_MAX_RATING) {
    errors.rating = 'Choose a rating from 1 to 5 stars.';
  }

  const text = typeof comment === 'string' ? comment.trim() : '';
  if (text.length < REVIEW_MIN_LENGTH) {
    errors.comment = `Please write at least ${REVIEW_MIN_LENGTH} characters about the product (${text.length} so far).`;
  } else if (text.length > REVIEW_MAX_LENGTH) {
    errors.comment = `Please keep your review to ${REVIEW_MAX_LENGTH} characters or fewer.`;
  }

  return errors;
}

// The moderation state of a review, from whatever the row happens to carry.
//
// `review_status` arrives with the review gating migration. Until that
// migration is applied the column does not exist, so the older `is_approved`
// flag is the answer: not approved means the review is waiting for an admin.
// Returns 'pending' | 'approved' | 'rejected'.
export function reviewStatus(review) {
  if (!review) return 'pending';
  const status = typeof review.review_status === 'string' ? review.review_status : null;
  if (status === 'approved' || status === 'rejected' || status === 'pending') return status;
  if (review.is_approved === true) return 'approved';
  return 'pending';
}

// True when the review still has to be approved by an admin before it shows
// on the storefront.
export function isPendingApproval(review) {
  return reviewStatus(review) === 'pending';
}

// Turns a Supabase/Postgres error into something a customer can act on. The
// raw text is about policies and rows, which means nothing to a shopper.
export function reviewErrorMessage(error) {
  const msg = (error?.message || '').toLowerCase();
  if (msg.includes('row-level security') || msg.includes('violates row-level')) {
    return 'Your review could not be saved. Please try again in a moment.';
  }
  if (msg.includes('duplicate key') || msg.includes('already been reviewed') || msg.includes('unique constraint')) {
    return 'You have already reviewed this product.';
  }
  if (msg.includes('fetch') || msg.includes('network') || msg.includes('failed to fetch')) {
    return 'Could not reach the server. Check your internet connection and try again.';
  }
  return 'Could not save your review. Please try again.';
}
