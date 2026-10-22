import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchApprovedReviewsPage } from '../services/reviews';
import WriteReview from '../components/WriteReview';
import { useToast } from '../context/ToastContext';
import usePageMeta from '../hooks/usePageMeta';

const RATING_OPTIONS = ['5', '4', '3', '2', '1'];

export default function Reviews() {
  usePageMeta('Customer Reviews', 'Read what TheStrandBrand customers say about their wigs, and leave a review of your own.');
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchApprovedReviewsPage()
      .then((data) => { if (active) setReviews(data); })
      .catch(() => { if (active) setReviews([]); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const summary = useMemo(() => {
    if (reviews.length === 0) return null;
    const total = reviews.reduce((sum, review) => sum + review.rating, 0);
    return {
      count: reviews.length,
      average: (total / reviews.length).toFixed(1),
      distribution: RATING_OPTIONS.map((value) => ({
        rating: Number(value),
        count: reviews.filter((review) => review.rating === Number(value)).length,
      })),
    };
  }, [reviews]);

  const requestedSlug = searchParams.get('product');

  return (
    <div className="container section reviews-page">
      <header className="reviews-page-header">
        <h1>Customer Reviews</h1>
        <p>
          Every review here is checked by us before it is published. Reviews from customers who
          bought the product carry a verified purchase mark.
        </p>
      </header>

      {loading && <p className="empty-state">Loading reviews…</p>}

      {!loading && summary && (
        <section className="reviews-summary card" aria-label="Rating summary">
          <div className="reviews-summary-score">
            <span className="reviews-summary-average">{summary.average}</span>
            <span className="reviews-summary-stars" aria-hidden="true">
              {'★'.repeat(Math.round(Number(summary.average)))}{'☆'.repeat(5 - Math.round(Number(summary.average)))}
            </span>
            <span className="reviews-summary-count">
              Based on {summary.count} review{summary.count === 1 ? '' : 's'}
            </span>
          </div>
          <ul className="reviews-summary-bars">
            {summary.distribution.map(({ rating, count }) => (
              <li key={rating}>
                <span className="reviews-summary-bar-label">{rating} star</span>
                <span className="reviews-summary-bar">
                  <span
                    className="reviews-summary-bar-fill"
                    style={{ width: `${summary.count ? (count / summary.count) * 100 : 0}%` }}
                  />
                </span>
                <span className="reviews-summary-bar-count">{count}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!loading && reviews.length === 0 && (
        <p className="empty-state">
          No reviews yet. Once your order is delivered you can be the first to review a product.
        </p>
      )}

      {reviews.length > 0 && (
        <ul className="reviews-grid">
          {reviews.map((review) => (
            <li key={review.id} className="review-card card">
              <div className="review-card-head">
                <span className="review-card-stars" aria-hidden="true">
                  {'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}
                </span>
                <span className="visually-hidden">{`Rated ${review.rating} out of 5 stars`}</span>
                <time dateTime={review.created_at}>
                  {new Date(review.created_at).toLocaleDateString('en-GH', { day: 'numeric', month: 'short', year: 'numeric' })}
                </time>
              </div>
              <p className="review-card-comment">{review.comment}</p>
              <p className="review-card-author">Verified Customer</p>
              {review.products ? (
                <Link className="review-card-product" to={`/product/${review.products.slug}`}>
                  {review.products.name}
                </Link>
              ) : (
                <span className="review-card-product">Product no longer listed</span>
              )}
            </li>
          ))}
        </ul>
      )}

      <WriteReview
        showToast={showToast}
        requestedSlug={requestedSlug}
        onSubmitted={() => {
          setLoading(true);
          fetchApprovedReviewsPage()
            .then(setReviews)
            .catch(() => {})
            .finally(() => setLoading(false));
        }}
      />
    </div>
  );
}
