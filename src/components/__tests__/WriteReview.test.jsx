import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const { authState, services } = vi.hoisted(() => ({
  authState: { user: null, loading: false },
  services: {
    fetchUserReviews: vi.fn(async () => []),
    fetchReviewCandidates: vi.fn(async () => []),
    fetchReviewTarget: vi.fn(async () => null),
    submitReview: vi.fn(async () => ({ id: 'r1', is_approved: false })),
    updateOwnReview: vi.fn(async () => ({ id: 'r1', is_approved: false })),
  },
}));

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => authState,
}));

vi.mock('../../services/reviews', () => services);

// Only the Link is used here, and a plain anchor is easier to read in a test
// than a router.
vi.mock('react-router-dom', () => ({
  Link: ({ to, children, className }) => (
    <a href={to} className={className}>{children}</a>
  ),
}));

import WriteReview, { ExistingReview, ReviewForm } from '../WriteReview.jsx';

const render = (ui) => renderToStaticMarkup(ui);

const showToast = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  authState.user = null;
  authState.loading = false;
  services.fetchUserReviews.mockResolvedValue([]);
  services.fetchReviewCandidates.mockResolvedValue([]);
  services.fetchReviewTarget.mockResolvedValue(null);
});

describe('WriteReview when signed out', () => {
  it('shows the sign-in button instead of the form', () => {
    const html = render(<WriteReview showToast={showToast} />);

    expect(html).toMatch(/Sign in to write a review/);
    expect(html).not.toMatch(/<textarea/);
    expect(html).not.toMatch(/review-rating/);
  });

  it('sends the customer back to this product\'s review section', () => {
    const html = render(<WriteReview showToast={showToast} requestedSlug="lace-wig" />);

    // /login?next=%2Freviews%3Fproduct%3Dlace-wig%23write
    expect(html).toContain('/login?next=%2Freviews%3Fproduct%3Dlace-wig%23write');
  });

  it('sends the customer back to the review section when there is no product', () => {
    const html = render(<WriteReview showToast={showToast} />);

    expect(html).toContain('/login?next=%2Freviews%23write');
  });

  it('waits for the session instead of flashing the sign-in prompt', () => {
    authState.loading = true;
    const html = render(<WriteReview showToast={showToast} />);

    expect(html).toMatch(/Checking your account/);
    expect(html).not.toMatch(/Sign in to write a review/);
  });
});

describe('ReviewForm', () => {
  const selected = { productId: 'p1', productName: 'Lace wig', orderId: 'o1' };

  it('asks for a rating and a comment', () => {
    const html = render(
      <ReviewForm
        selected={selected}
        ownReview={null}
        editing={false}
        candidates={[selected]}
        selectedId="p1"
        onSelect={() => {}}
        onSubmit={async () => {}}
      />,
    );

    expect(html).toMatch(/<legend>Rating<\/legend>/);
    // Five stars, as radio buttons, so the arrow keys work.
    expect((html.match(/type="radio"/g) || []).length).toBe(5);
    expect(html).toContain('id="review-comment"');
    expect(html).toMatch(/Submit review/);
  });

  it('offers the cancel button only while editing', () => {
    const ownReview = { id: 'r1', product_id: 'p1', rating: 4, comment: 'Very nice wig', created_at: '2026-10-01T00:00:00Z' };
    const editingHtml = render(
      <ReviewForm
        selected={selected}
        ownReview={ownReview}
        editing
        candidates={[selected]}
        selectedId="p1"
        onSelect={() => {}}
        onSubmit={async () => {}}
        onCancel={() => {}}
      />,
    );
    expect(editingHtml).toMatch(/Update review/);
    expect(editingHtml).toMatch(/Cancel/);
    // The rating and the comment they already wrote are put back in the form.
    expect(editingHtml).toContain('Very nice wig');
    expect(editingHtml).toContain('checked=""');
  });

  it('lists the products they can review when there is more than one', () => {
    const html = render(
      <ReviewForm
        selected={selected}
        ownReview={null}
        editing={false}
        candidates={[selected, { productId: 'p2', productName: 'Bob wig' }]}
        selectedId="p1"
        onSelect={() => {}}
        onSubmit={async () => {}}
      />,
    );

    expect(html).toContain('Bob wig');
  });
});

describe('ExistingReview', () => {
  const review = {
    id: 'r1',
    product_id: 'p1',
    rating: 4,
    comment: 'Very nice wig, it lasted a week.',
    created_at: '2026-10-01T00:00:00Z',
    is_approved: false,
  };

  it('shows the review and an edit option, not a new form', () => {
    const html = render(<ExistingReview review={review} onEdit={() => {}} />);

    expect(html).toContain('Very nice wig, it lasted a week.');
    expect(html).toMatch(/Edit review/);
    expect(html).not.toMatch(/<textarea/);
  });

  it('says the review is waiting for approval', () => {
    const html = render(<ExistingReview review={review} onEdit={() => {}} />);

    expect(html).toMatch(/Awaiting approval/);
  });

  it('marks a review from a real purchase', () => {
    const html = render(
      <ExistingReview review={{ ...review, is_verified_purchase: true }} onEdit={() => {}} />,
    );

    expect(html).toMatch(/Verified purchase/);
  });

  it('does not claim a verified purchase when the database has not said so', () => {
    const html = render(<ExistingReview review={review} onEdit={() => {}} />);

    expect(html).not.toMatch(/Verified purchase/);
  });
});
