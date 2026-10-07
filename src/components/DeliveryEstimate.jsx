export default function DeliveryEstimate({ compact = false }) {
  return (
    <aside className={`delivery-estimate${compact ? ' compact' : ''}`} aria-label="Preorder preparation and delivery estimate">
      <strong>Custom made to order</strong>
      <span>Please allow 7-10 days for your order to be processed and prepared for dispatch. Delivery takes an additional 2–3 days.</span>
    </aside>
  );
}
