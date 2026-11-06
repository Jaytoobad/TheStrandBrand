import { useMemo } from 'react';
import {
  getEstimatedDeliveryRange,
  todayAccraDateString,
  formatOrderDateShort,
} from '../lib/estimatedDelivery';

// Original inline SVG icons, drawn from scratch for this store — no external
// artwork, no copied branding.
function ClipboardCheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-3" />
      <path d="M9 3v2M15 3v2" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function DeliveryVanIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12h13l4-4v10a1 1 0 0 1-1 1h-1" />
      <circle cx="6.5" cy="17.5" r="1.5" />
      <circle cx="16.5" cy="17.5" r="1.5" />
      <path d="M17 12h3a1 1 0 0 1 1 1v5" />
    </svg>
  );
}

function LocationPinIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 21s-6-4.35-6-10.5a6 6 0 0 1 12 0c0 6.15-6 10.5-6 10.5z" />
      <circle cx="12" cy="10.5" r="2.5" />
    </svg>
  );
}

function TimelineCard({ orderDate, range, compact }) {
  const startDate = range.start.split(' ')[0];
  const endDate = range.end.split(' ')[0];

  const steps = [
    {
      icon: <ClipboardCheckIcon />,
      date: orderDate,
      label: 'Order confirmed',
    },
    {
      icon: <DeliveryVanIcon />,
      date: '7-14 business days',
      label: 'Processing',
    },
    {
      icon: <LocationPinIcon />,
      date: `${startDate} – ${endDate}`,
      label: 'Delivered',
    },
  ];

  return (
    <ol
      className={`delivery-timeline-card delivery-timeline${compact ? ' compact' : ''}`}
      aria-label="Order timeline"
    >
      {steps.map((step, i) => (
        <li key={step.label} className="delivery-timeline-step">
          <span className="delivery-timeline-step-inner">
            <span className="delivery-timeline-icon" aria-hidden="true">{step.icon}</span>
            <span className="delivery-timeline-date">{step.date}</span>
            <span className="delivery-timeline-label">{step.label}</span>
          </span>
          {i < steps.length - 1 && <span className="delivery-timeline-connector" aria-hidden="true" />}
        </li>
      ))}
    </ol>
  );
}

export default function DeliveryEstimate({ compact = false, orderDate }) {
  // undefined means "no date given" — use today (ProductDetails, Cart,
  // Checkout). null means "date not loaded yet" — show the original message
  // only (OrderConfirmation, TrackOrder until the order arrives).
  const effectiveDate = orderDate === undefined ? todayAccraDateString() : orderDate;
  const range = useMemo(() => getEstimatedDeliveryRange(effectiveDate), [effectiveDate]);
  const orderDateShort = useMemo(() => {
    if (!range || effectiveDate === null) return null;
    return formatOrderDateShort(new Date(effectiveDate));
  }, [effectiveDate, range]);

  return (
    <aside className={`delivery-estimate${compact ? ' compact' : ''}`} aria-label="Preorder preparation and delivery estimate">
      <strong>Custom made to order</strong>
      <span>Please allow 7-14 business days for your order to be processed and prepared for dispatch. Delivery takes an additional 2–3 days.</span>
      {range && (
        <>
          <p className="estimated-delivery">
            <strong>Estimated Delivery:</strong> {range.start} – {range.end}
          </p>
          <TimelineCard orderDate={orderDateShort} range={range} compact={compact} />
        </>
      )}
    </aside>
  );
}
