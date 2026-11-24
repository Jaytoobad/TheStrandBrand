import { Link } from 'react-router-dom';
import { useContext } from 'react';
import { thumbUrl, imageFallback } from '../lib/imageUrl';
import { formatMoney } from '../config/siteConfig';
import { ACCRA_REGION } from '../config/delivery';
import { CartContext } from '../context/CartContext';
import DeliveryEstimate from '../components/DeliveryEstimate';
import usePageMeta from '../hooks/usePageMeta';
import useDeliveryRates from '../hooks/useDeliveryRates';

export default function Cart() {
  usePageMeta('Cart', 'Review your cart items and proceed to checkout.');
  const { items, updateQuantity, removeItem, subtotal } = useContext(CartContext);
  // The fee depends on the region, which is chosen at checkout.
  const { feeByRegion, lowestFee } = useDeliveryRates();
  const accraFee = feeByRegion[ACCRA_REGION];

  if (items.length === 0) {
    return (
      <div className="container section empty-state">
        <p>Your cart is empty.</p>
        <Link to="/shop" className="btn btn-primary">Continue Shopping</Link>
      </div>
    );
  }

  return (
    <div className="container section cart-layout">
      <div className="cart-items">
        <h1>Your Cart</h1>
        {items.map((item) => (
          <div key={item.key} className="cart-item">
            <img src={thumbUrl(item.image) || '/assets/placeholder-product.jpg'} alt={item.name} loading="lazy" decoding="async" onError={item.image ? imageFallback(item.image, '/assets/placeholder-product.jpg') : undefined} />
            <div className="cart-item-info">
              <h3>{item.name}</h3>
              {item.variantLabel && <span className="cart-item-variant">{item.variantLabel}</span>}
              <span className="cart-item-price">{formatMoney(item.unitPrice)}</span>
            </div>
            <div className="quantity-selector">
              <button
                onClick={() => updateQuantity(item.key, item.quantity - 1)}
                disabled={item.quantity <= 1}
                aria-label="Decrease quantity"
              >−</button>
              <span>{item.quantity}</span>
              {/* CartContext caps the quantity to the stock on hand, so without
                  this the "+" button became a silent dead control at the limit
                  with nothing to explain why it stopped. */}
              <button
                onClick={() => updateQuantity(item.key, item.quantity + 1)}
                disabled={Number.isFinite(item.ceiling) && item.ceiling > 0 && item.quantity >= item.ceiling}
                aria-label="Increase quantity"
              >+</button>
            </div>
            {Number.isFinite(item.ceiling) && item.ceiling > 0 && item.ceiling <= 5 && (
              <span className="cart-item-stock">Only {item.ceiling} left</span>
            )}
            <span className="cart-item-subtotal">{formatMoney(item.unitPrice * item.quantity)}</span>
            <button className="cart-item-remove" onClick={() => removeItem(item.key)} aria-label="Remove item">×</button>
          </div>
        ))}
      </div>

      <aside className="cart-summary card">
        <h2>Order Summary</h2>
        <DeliveryEstimate compact />
        <div className="summary-row"><span>Subtotal</span><span>{formatMoney(subtotal)}</span></div>
        <div className="summary-row"><span>Delivery Fee</span><span>{lowestFee != null ? `From ${formatMoney(lowestFee)}` : 'At checkout'}</span></div>
        <div className="summary-row summary-total"><span>Total before delivery</span><span>{formatMoney(subtotal)}</span></div>
        <p className="form-hint cart-delivery-note">
          {accraFee != null ? `${formatMoney(accraFee)} within Greater Accra. ` : ''}Your delivery fee is added at checkout once you pick your region.
        </p>
        <Link to="/checkout" className="btn btn-primary btn-block">Proceed to Checkout</Link>
        <Link to="/shop" className="btn btn-outline btn-block" style={{ marginTop: 10 }}>Continue Shopping</Link>
      </aside>
    </div>
  );
}
