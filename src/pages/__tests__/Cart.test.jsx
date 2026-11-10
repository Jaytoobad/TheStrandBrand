import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const { cartState } = vi.hoisted(() => ({
  cartState: { items: [], updateQuantity: () => {}, removeItem: () => {}, subtotal: 0 },
}));

vi.mock('../../context/CartContext', () => ({
  useCart: () => cartState,
}));

vi.mock('../../hooks/useDeliveryRates', () => ({
  default: () => ({ feeByRegion: {}, lowestFee: 0 }),
}));

vi.mock('react-router-dom', () => ({
  Link: ({ to, children, className }) => (
    <a href={to} className={className}>{children}</a>
  ),
}));

import Cart from '../Cart.jsx';

beforeEach(() => {
  cartState.items = [];
  cartState.subtotal = 0;
});

describe('Cart page', () => {
  it('shows the empty state when the cart has no items', () => {
    expect(renderToStaticMarkup(<Cart />)).toContain('Your cart is empty.');
  });

  it('shows the items in the cart', () => {
    cartState.items = [{ key: 'w1', name: 'Body Wave Wig', price: 100, quantity: 1, image: '' }];
    cartState.subtotal = 100;
    const html = renderToStaticMarkup(<Cart />);
    expect(html).toContain('Your Cart');
    expect(html).toContain('Body Wave Wig');
  });
});
