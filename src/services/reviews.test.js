import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

import { submitReview, updateOwnReview, fetchReviewCandidates } from './reviews.js';
import { supabase } from '../lib/supabaseClient.js';

// A query builder that records what was asked of it and resolves to the
// result it was handed.
const createQuery = (result = { data: null, error: null }) => {
  const promise = Promise.resolve(result);
  const chain = {
    select: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockReturnValue(promise),
    single: vi.fn().mockReturnValue(promise),
    then: vi.fn((onFulfilled) => promise.then(onFulfilled)),
    catch: vi.fn((onRejected) => promise.catch(onRejected)),
    finally: vi.fn((onFinally) => promise.finally(onFinally)),
  };
  return chain;
};

describe('submitReview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends the review without the order link when there is no order', async () => {
    const chain = createQuery({ data: { id: 'r1', rating: 5, is_approved: false }, error: null });
    supabase.from.mockReturnValue(chain);

    await submitReview({ productId: 'p1', rating: 5, comment: '  Soft and natural.  ', userId: 'u1' });

    expect(supabase.from).toHaveBeenCalledWith('reviews');
    expect(chain.insert).toHaveBeenCalledWith({
      product_id: 'p1',
      user_id: 'u1',
      rating: 5,
      comment: 'Soft and natural.',
    });
  });

  it('sends the order link when the customer bought the product', async () => {
    const chain = createQuery({ data: { id: 'r1' }, error: null });
    supabase.from.mockReturnValue(chain);

    await submitReview({ productId: 'p1', orderId: 'o1', rating: 4, comment: 'Good wig', userId: 'u1' });

    expect(chain.insert).toHaveBeenCalledWith(expect.objectContaining({ order_id: 'o1' }));
  });

  it('returns the inserted row so the caller can tell it is pending', async () => {
    const chain = createQuery({ data: { id: 'r1', is_approved: false }, error: null });
    supabase.from.mockReturnValue(chain);

    const saved = await submitReview({ productId: 'p1', rating: 5, comment: 'Good wig', userId: 'u1' });

    expect(saved).toEqual({ id: 'r1', is_approved: false });
  });

  it('does not report a failure when the inserted row is not visible', async () => {
    const chain = createQuery({ data: null, error: null });
    supabase.from.mockReturnValue(chain);

    const saved = await submitReview({ productId: 'p1', rating: 5, comment: 'Good wig', userId: 'u1' });

    expect(saved).toBeNull();
  });

  it('throws when the insert is refused', async () => {
    const chain = createQuery({ data: null, error: { message: 'permission denied' } });
    supabase.from.mockReturnValue(chain);

    await expect(
      submitReview({ productId: 'p1', rating: 5, comment: 'Good wig', userId: 'u1' }),
    ).rejects.toThrow('permission denied');
  });
});

describe('updateOwnReview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('updates the review in place when the owner is allowed to', async () => {
    const chain = createQuery({ data: { id: 'r1', rating: 4, comment: 'Changed my mind', is_approved: false }, error: null });
    supabase.from.mockReturnValue(chain);

    const saved = await updateOwnReview(
      { id: 'r1', product_id: 'p1', user_id: 'u1', order_id: 'o1' },
      { rating: 4, comment: 'Changed my mind' },
    );

    expect(chain.update).toHaveBeenCalledWith({ rating: 4, comment: 'Changed my mind' });
    expect(saved.rating).toBe(4);
  });

  it('falls back to delete and re-insert when the update is refused', async () => {
    const updateChain = createQuery({ data: null, error: null });          // blocked, no error
    const deleteChain = createQuery({ data: { id: 'r1' }, error: null });  // deleted
    const insertChain = createQuery({ data: { id: 'r2', rating: 4, comment: 'Changed my mind' }, error: null });

    supabase.from
      .mockReturnValueOnce(updateChain)
      .mockReturnValueOnce(deleteChain)
      .mockReturnValueOnce(insertChain);

    const saved = await updateOwnReview(
      { id: 'r1', product_id: 'p1', user_id: 'u1', order_id: 'o1' },
      { rating: 4, comment: 'Changed my mind' },
    );

    expect(deleteChain.delete).toHaveBeenCalled();
    expect(insertChain.insert).toHaveBeenCalledWith(expect.objectContaining({
      product_id: 'p1',
      user_id: 'u1',
      order_id: 'o1',
      rating: 4,
    }));
    expect(saved.id).toBe('r2');
  });

  it('gives up when the old review could not be removed either', async () => {
    const updateChain = createQuery({ data: null, error: null });
    const deleteChain = createQuery({ data: null, error: null });

    supabase.from
      .mockReturnValueOnce(updateChain)
      .mockReturnValueOnce(deleteChain);

    await expect(
      updateOwnReview({ id: 'r1', product_id: 'p1', user_id: 'u1' }, { rating: 4, comment: 'Changed my mind' }),
    ).rejects.toThrow(/could not update/i);
  });
});

describe('fetchReviewCandidates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists one entry per product, newest order first', async () => {
    const ordersChain = createQuery({
      data: [
        {
          id: 'o2',
          created_at: '2026-10-20T00:00:00Z',
          order_items: [{ product_id: 'p1', product_name: 'Lace wig', products: { id: 'p1', slug: 'lace-wig' } }],
        },
        {
          id: 'o1',
          created_at: '2026-10-01T00:00:00Z',
          order_items: [
            { product_id: 'p1', product_name: 'Lace wig', products: { id: 'p1', slug: 'lace-wig' } },
            { product_id: 'p2', product_name: 'Bob wig', products: { id: 'p2', slug: 'bob-wig' } },
          ],
        },
      ],
      error: null,
    });
    const reviewsChain = createQuery({ data: [{ product_id: 'p2' }], error: null });

    supabase.from
      .mockReturnValueOnce(ordersChain)
      .mockReturnValueOnce(reviewsChain);

    const candidates = await fetchReviewCandidates('u1');

    // p1 appears once, carrying the newest order it was bought in.
    expect(candidates).toHaveLength(2);
    expect(candidates[0]).toEqual({
      productId: 'p1',
      productName: 'Lace wig',
      productSlug: 'lace-wig',
      orderId: 'o2',
      reviewed: false,
    });
    // p2 was already reviewed, so it is still listed but flagged.
    expect(candidates[1].reviewed).toBe(true);
  });

  it('asks for orders the customer has paid for', async () => {
    const ordersChain = createQuery({ data: [], error: null });
    const reviewsChain = createQuery({ data: [], error: null });
    supabase.from
      .mockReturnValueOnce(ordersChain)
      .mockReturnValueOnce(reviewsChain);

    await fetchReviewCandidates('u1');

    expect(ordersChain.in).toHaveBeenCalledWith('status', expect.arrayContaining(['delivered']));
  });
});
