// DeliveryEstimate -- "Order today, receive in 1-2 business days."
//
// A self-contained, dependency-free card: one headline plus a 3-step
// horizontal timeline (Order confirmed -> Processing -> Delivered) with a
// soft pink-to-green gradient behind the track. Inline SVG icons mean no
// external assets, and every colour/spacing choice comes from the design
// tokens in src/styles/variables.css so it matches the rest of the brand.
//
// The component never throws: if the estimate cannot be built it renders
// nothing, so a broken clock cannot take the product page down.
import { getDeliveryEstimate } from '../lib/deliveryEstimate';

function CheckIcon({ size }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.2" fill="none" />
      <path d="M7 12.5l3 3 7-7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

function PackageIcon({ size }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3 7l9-4 9 4-9-4z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" fill="none" />
      <path d="M3 7v10l9 4 9-4V7" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" fill="none" />
      <path d="M12 11v9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
    </svg>
  );
}

function TruckIcon({ size }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3 13h3l2-4h7l4 4h2a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2 2 2 0 0 1-2-2H5a2 2 0 0 1-2-2v-3z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" fill="none" />
      <circle cx="7" cy="18" r="1.5" fill="currentColor" />
      <circle cx="17" cy="18" r="1.5" fill="currentColor" />
    </svg>
  );
}

const ICONS = {
  confirmed: (s) => <CheckIcon size={s} />,
  processing: (s) => <PackageIcon size={s} />,
  delivered: (s) => <TruckIcon size={s} />,
};

export default function DeliveryEstimate({ compact = false }) {
  let estimate;
  try {
    estimate = getDeliveryEstimate();
  } catch {
    // A broken helper must never take the product page down; render nothing.
    return null;
  }
  if (!estimate) return null;

  const iconSize = compact ? 15 : 18;
  const stepCount = estimate.steps.length;

  return (
    <aside
      className={`delivery-estimate${compact ? ' compact' : ''}`}
      aria-label="Delivery estimate"
    >
      <strong className="delivery-estimate-headline">{estimate.headline}</strong>

      <ol className="delivery-timeline" role="list" aria-label="Delivery steps">
        {estimate.steps.map((step, index) => {
          const isLast = index === stepCount - 1;
          return (
            <li key={step.key} className="delivery-step">
              <span className="delivery-step-icon" aria-hidden="true">
                {ICONS[step.key]?.(iconSize)}
              </span>
              <span className="delivery-step-body">
                <span className="delivery-step-label">{step.label}</span>
                <span className="delivery-step-date">{step.date}</span>
              </span>
              {!isLast && <span className="delivery-step-connector" aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
    </aside>
  );
}