import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  fetchReviewCandidates,
  fetchReviewTarget,
  fetchUserReviews,
  submitReview,
  updateOwnReview,
} from '../services/reviews';
import { useAuth } from '../context/AuthContext';
import {
  RATING_VALUES,
  REVIEW_MAX_LENGTH,
  REVIEW_MIN_LENGTH,
  isPendingApproval,
  reviewErrorMessage,
  reviewStatus,
  validateReview,
} from '../lib/reviewGating';

// The "write a review" area.
//
// Four states, in the order a customer meets them:
//
//   1. signed out           — a short note and a sign-in button that brings
//                             them back to this product's review section
//   2. signed in, no review — the form (stars required, text length checked)
//   3. signed in, reviewed  — their review, with an edit option
//   4. after submitting     — a note saying the review is waiting for
//                             approval, when moderation is on
export default function WriteReview({ showToast, requestedSlug, onSubmitted }) {
  const { user, loading: authLoading } = useAuth();
  const [candidates, setCandidates] = useState([]);
  const [ownReviews, setOwnReviews] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [notice, setNotice] = useState(null);
  const [editing, setEditing] = useState(false);
  // Counts the loads, so a slow answer cannot overwrite a newer one.
  const loadNumber = useRef(0);

  const load = async () => {
    const mine = ++loadNumber.current;
    if (!user) {
      setCandidates([]);
      setOwnReviews([]);
      setSelectedId('');
      return;
    }
    setLoading(true);
    try {
      const [reviews, bought, target] = await Promise.all([
        fetchUserReviews(user.id),
        fetchReviewCandidates(user.id),
        requestedSlug ? fetchReviewTarget(requestedSlug).catch(() => null) : Promise.resolve(null),
      ]);
      if (mine !== loadNumber.current) return;
      setOwnReviews(reviews);

      // The product the customer came from is always a candidate, even when
      // they never bought it: a purchase is not required to leave a review.
      const list = [...bought];
      if (target && !list.some((item) => item.productId === target.id)) {
        list.unshift({
          productId: target.id,
          productName: target.name,
          productSlug: target.slug,
          orderId: null,
          reviewed: reviews.some((review) => review.product_id === target.id),
        });
      }
      setCandidates(list);

      const preferred = target && list.some((item) => item.productId === target.id)
        ? target.id
        : (list[0]?.productId ?? '');
      setSelectedId((current) => (list.some((item) => item.productId === current) ? current : preferred));
    } catch {
      if (mine !== loadNumber.current) return;
      setCandidates([]);
    } finally {
      if (mine === loadNumber.current) setLoading(false);
    }
  };

  useEffect(() => {
    setNotice(null);
    setEditing(false);
    load();
    // `load` reads the props, not the state, so this runs when the customer
    // or the product changes, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, requestedSlug]);

  const selected = useMemo(
    () => candidates.find((item) => item.productId === selectedId) || null,
    [candidates, selectedId],
  );
  const ownReview = useMemo(
    () => (selected ? ownReviews.find((review) => review.product_id === selected.productId) || null : null),
    [ownReviews, selected],
  );

  // Where a signed-out customer comes back to after signing in: this page,
  // this product's review section.
  const returnPath = requestedSlug
    ? `/reviews?product=${encodeURIComponent(requestedSlug)}#write`
    : '/reviews#write';
  const signInLink = `/login?next=${encodeURIComponent(returnPath)}`;

  async function handleSave({ rating, comment }) {
    try {
      const saved = editing
        ? await updateOwnReview(ownReview, { rating, comment })
        : await submitReview({
          productId: selected.productId,
          orderId: selected.orderId,
          rating: Number(rating),
          comment,
          userId: user.id,
        });

      // A review that is not approved yet is waiting for a human. Say so
      // rather than letting the customer think it is already live.
      const waiting = saved ? isPendingApproval(saved) : isPendingApproval(ownReview);
      const message = waiting
        ? 'Thanks. Your review was sent for a quick check and will appear once it has been approved.'
        : 'Thanks. Your review is published.';
      setNotice(message);
      showToast(message);
      setEditing(false);
      await load();
      onSubmitted?.();
    } catch (error) {
      showToast(reviewErrorMessage(error), 'error');
      // Tell the form the save did not happen, so it keeps what was typed.
      throw error;
    }
  }

  // While the session is still being read, `user` is null. Showing the
  // sign-in prompt then would flash it at a customer who is signed in.
  if (authLoading) {
    return (
      <section id="write" className="reviews-write card" aria-labelledby="reviews-write-title">
        <h2 id="reviews-write-title">Write a review</h2>
        <p className="empty-state">Checking your account…</p>
      </section>
    );
  }

  if (!user) {
    return (
      <section id="write" className="reviews-write card" aria-labelledby="reviews-write-title">
        <h2 id="reviews-write-title">Write a review</h2>
        <div className="reviews-write-gate">
          <p>
            Sign in to write a review of this product. Reviews are checked by us before they
            are published, so what you read is from a real customer.
          </p>
          <Link className="btn btn-primary" to={signInLink}>Sign in to write a review</Link>
        </div>
      </section>
    );
  }

  return (
    <section id="write" className="reviews-write card" aria-labelledby="reviews-write-title">
      <h2 id="reviews-write-title">Write a review</h2>

      {notice && (
        <p className="reviews-write-notice" role="status">
          {notice}
        </p>
      )}

      {loading && <p className="empty-state">Checking your orders…</p>}

      {!loading && candidates.length === 0 && (
        <p className="reviews-write-gate">
          You have no products waiting for a review. Once you have ordered something you can
          review it here, or open it from your <Link to="/account/orders">orders</Link> page.
        </p>
      )}

      {!loading && selected && ownReview && !editing && (
        <ExistingReview review={ownReview} onEdit={() => setEditing(true)} />
      )}

      {!loading && selected && (!ownReview || editing) && (
        <ReviewForm
          key={selected.productId}
          selected={selected}
          ownReview={ownReview}
          editing={editing}
          candidates={candidates}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onSubmit={handleSave}
          onCancel={ownReview ? () => setEditing(false) : null}
        />
      )}
    </section>
  );
}

// The form. Stars are required, the comment has a length, and both say what
// is wrong before the customer sends anything.
export function ReviewForm({
  selected,
  ownReview,
  editing,
  candidates,
  selectedId,
  onSelect,
  onSubmit,
  onCancel,
}) {
  const [rating, setRating] = useState(ownReview ? ownReview.rating : null);
  const [comment, setComment] = useState(ownReview ? ownReview.comment || '' : '');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    const found = validateReview({ rating, comment });
    setErrors(found);
    if (Object.keys(found).length > 0) {
      // Move the customer to the field that needs attention.
      const first = document.querySelector('#reviews-write-form [aria-invalid="true"]');
      first?.focus();
      return;
    }
    setSaving(true);
    try {
      await onSubmit({ rating: Number(rating), comment: comment.trim() });
      setErrors({});
    } catch {
      // The page has already told the customer. Keep what they typed.
    } finally {
      setSaving(false);
    }
  }

  return (
    <form id="reviews-write-form" className="reviews-write-form" onSubmit={handleSubmit} noValidate>
      {candidates.length > 1 && (
        <div className="form-group">
          <label htmlFor="review-product">Product</label>
          <select id="review-product" value={selectedId} onChange={(event) => onSelect(event.target.value)}>
            {candidates.map((item) => (
              <option key={item.productId} value={item.productId}>{item.productName}</option>
            ))}
          </select>
        </div>
      )}

      <fieldset
        className="review-rating"
        aria-describedby={errors.rating ? 'review-rating-error' : undefined}
      >
        <legend>Rating</legend>
        <div className="review-stars">
          {RATING_VALUES.map((value) => (
            <span className="review-star" key={value}>
              <input
                type="radio"
                id={`review-rating-${value}`}
                name="review-rating"
                value={value}
                className="review-star-input"
                checked={rating === value}
                onChange={() => {
                  setRating(value);
                  setErrors((current) => ({ ...current, rating: undefined }));
                }}
                aria-invalid={Boolean(errors.rating)}
              />
              <label htmlFor={`review-rating-${value}`} className="review-star-label">
                <span className={`review-star-mark${value <= (rating || 0) ? ' is-on' : ''}`} aria-hidden="true">★</span>
                <span className="visually-hidden">{`${value} star${value === 1 ? '' : 's'}`}</span>
              </label>
            </span>
          ))}
        </div>
        {errors.rating && <p className="form-error" id="review-rating-error" role="alert">{errors.rating}</p>}
      </fieldset>

      <div className="form-group">
        <label htmlFor="review-comment">Your review</label>
        <textarea
          id="review-comment"
          rows={4}
          maxLength={REVIEW_MAX_LENGTH}
          value={comment}
          onChange={(event) => {
            setComment(event.target.value);
            setErrors((current) => ({ ...current, comment: undefined }));
          }}
          aria-invalid={Boolean(errors.comment)}
          aria-describedby={errors.comment ? 'review-comment-error' : 'review-comment-hint'}
          placeholder="How does it wear, look and feel? How long did the delivery take?"
        />
        <p className="review-comment-hint" id="review-comment-hint">
          {comment.trim().length} of {REVIEW_MIN_LENGTH}–{REVIEW_MAX_LENGTH} characters.
        </p>
        {errors.comment && <p className="form-error" id="review-comment-error" role="alert">{errors.comment}</p>}
      </div>

      <div className="reviews-write-actions">
        <button className="btn btn-primary" type="submit" disabled={saving}>
          {saving ? 'Saving…' : editing ? 'Update review' : 'Submit review'}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-outline" onClick={onCancel}>Cancel</button>
        )}
      </div>
    </form>
  );
}

// A review the customer has already written, with the option to change it.
export function ExistingReview({ review, onEdit }) {
  const status = reviewStatus(review);
  return (
    <div className="review-own">
      <div className="review-own-stars">
        <span aria-hidden="true">{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span>
        <span className="visually-hidden">{`Rated ${review.rating} out of 5 stars`}</span>
      </div>
      <p className="review-own-comment">{review.comment}</p>
      <p className="review-own-meta">
        <time dateTime={review.created_at}>
          {new Date(review.created_at).toLocaleDateString('en-GH', { day: 'numeric', month: 'short', year: 'numeric' })}
        </time>
        {review.is_verified_purchase === true && (
          <span className="badge review-badge-verified">Verified purchase</span>
        )}
        {status === 'pending' && (
          <span className="badge review-badge-pending">Awaiting approval</span>
        )}
        {status === 'rejected' && (
          <span className="badge review-badge-rejected">Not published</span>
        )}
      </p>
      <div className="review-own-actions">
        <button type="button" className="btn btn-outline btn-sm" onClick={onEdit}>Edit review</button>
      </div>
    </div>
  );
}
