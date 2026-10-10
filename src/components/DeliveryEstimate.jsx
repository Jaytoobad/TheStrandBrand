import { getEstimatedDeliveryRange } from '../lib/estimatedDelivery';

export default function DeliveryEstimate({ compact = false, orderDate }) {
  const range = orderDate ? getEstimatedDeliveryRange(orderDate) : null;

  return (
    <aside className={`delivery-estimate${compact ? ' compact' : ''}`} aria-label="Preorder preparation and delivery estimate">
      <strong>Custom made to order</strong>
      <span>Please allow 7-10 days for your order to be processed and prepared for dispatch. Delivery takes an additional 2–3 days.</span>
      {range && (
        <p className="estimated-delivery">
          <strong>Estimated Delivery:</strong> {range.start} – {range.end}
        </p>
      )}
    </aside>
  );
}