import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { verifyPayment, fetchOrderById } from '../services/orders';
import { useAuth } from '../context/AuthContext';
import PageLoader from '../components/PageLoader';
import DeliveryEstimate from '../components/DeliveryEstimate';

const REDIRECT_SECONDS = 6;

function readPendingContact() {
  try {
    return sessionStorage.getItem('tsb_pending_contact') || '';
  } catch {
    return '';
  }
}

function clearPendingCheckout() {
  try {
    sessionStorage.removeItem('tsb_pending_order');
    sessionStorage.removeItem('tsb_pending_contact');
    // Must be cleared here too. /checkout restores a persisted Paystack
    // hand-off from this key and renders ONLY that panel, so leaving it behind
    // locked the checkout page to a stale, already-paid order for the rest of
    // the tab's life — no dismiss, no way to start a new order.
    sessionStorage.removeItem('tsb_pending_handoff');
  } catch {
    // Storage can be unavailable in restricted browser contexts.
  }
}

// Paystack redirects here with ?reference=xxxx after the customer pays.
// We verify server-side (never trust the redirect itself) before showing
// "Order Confirmed" — see supabase/functions/verify-payment. Then we move the
// customer on to where they can follow the order.
//
// Mobile Money is the dominant payment method in Ghana and its authorization is
// approved on the customer's phone *after* they leave this page. Paystack reports
// that as 'ongoing', so the server answers 202 rather than an error and we keep
// polling for a short while instead of telling someone their money did not
// arrive. See MAX_PENDING_POLLS below.
const MAX_PENDING_POLLS = 8;
const PENDING_POLL_MS = 5000;

export default function OrderConfirmation() {
  const { orderNumber } = useParams();
  const [searchParams] = useSearchParams();
  const reference = searchParams.get('reference') || searchParams.get('trxref');
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const [status, setStatus] = useState('verifying'); // verifying | pending | success | failed
  const [orderId, setOrderId] = useState(null);
  const [orderCreatedAt, setOrderCreatedAt] = useState(null);
  const [error, setError] = useState('');
  const [timedOut, setTimedOut] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(REDIRECT_SECONDS);
  const [contact] = useState(readPendingContact);

  useEffect(() => {
    if (!reference) { setStatus('failed'); setError('Missing payment reference.'); return undefined; }
    let active = true;
    let timer = null;
    let attempts = 0;

    const check = () => {
      verifyPayment(reference)
        .then((result) => {
          if (!active) return;
          if (result?.pending) {
            attempts += 1;
            if (attempts < MAX_PENDING_POLLS) {
              setStatus('pending');
              timer = window.setTimeout(check, PENDING_POLL_MS);
            } else {
              // Still unresolved, but that is not a failure — the webhook will
              // confirm it whenever the customer approves. Stop polling and let
              // them watch the order instead.
              setTimedOut(true);
              setStatus('pending');
            }
            return;
          }
          setOrderId(result.orderId ?? null);
          setStatus('success');
          if (result.orderId) {
            fetchOrderById(result.orderId).then((order) => {
              if (order?.created_at) setOrderCreatedAt(order.created_at);
            }).catch(() => {});
          }
        })
        .catch((err) => {
          if (!active) return;
          // Polling multiplies verification calls per Mobile Money confirmation,
          // so a shared CGNAT address can now hit the 60/hour per-IP ceiling. A
          // 429 is our own throttle, not a declined payment — reporting it as
          // "We couldn't confirm this payment" would tell a customer whose money
          // did arrive that it had not. Pause and try again instead.
          if (err?.code === 'rate_limited') {
            attempts += 1;
            if (attempts < MAX_PENDING_POLLS) {
              setStatus('pending');
              timer = window.setTimeout(check, PENDING_POLL_MS * 2);
            } else {
              setTimedOut(true);
              setStatus('pending');
            }
            return;
          }
          setStatus('failed');
          setError(err.message);
        });
    };

    check();
    return () => { active = false; if (timer) window.clearTimeout(timer); };
  }, [reference]);

  // Signed-in customers go to the order in their account; guests go to Track
  // Order with the lookup done for them (email kept from checkout).
  const destination = useMemo(() => {
    if (user && orderId) {
      return { to: `/account/orders/${orderId}`, label: 'your order details', state: undefined };
    }
    return {
      to: `/track-order?order=${encodeURIComponent(orderNumber)}`,
      label: 'order tracking',
      state: contact ? { contact } : undefined,
    };
  }, [user, orderId, orderNumber, contact]);

  useEffect(() => {
    if (status !== 'success' || authLoading) return undefined;
    if (secondsLeft <= 0) {
      clearPendingCheckout();
      navigate(destination.to, { replace: true, state: destination.state });
      return undefined;
    }
    const timer = window.setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [status, authLoading, secondsLeft, destination, navigate]);

  if (status === 'verifying') return <PageLoader />;

  if (status === 'pending') {
    return (
      <div className="container section empty-state">
        <h1>{timedOut ? 'Still waiting for your payment' : 'Confirm your payment'}</h1>
        <p>
          {timedOut
            ? 'We have not received your payment yet. If you approved the Mobile Money prompt on your phone, your order will update automatically — nothing more is needed from you.'
            : 'Approve the payment prompt on your phone. This page will keep checking for a few moments.'}
        </p>
        <Link to="/track-order" className="btn btn-primary">Track Order</Link>
      </div>
    );
  }

  if (status === 'failed') {
    return (
      <div className="container section empty-state">
        <h1>We couldn't confirm this payment</h1>
        <p>{error || 'Please check your order under "Track Order" or contact us for help.'}</p>
        <Link to="/track-order" className="btn btn-primary">Track Order</Link>
      </div>
    );
  }

  return (
    <div className="container section order-confirmation">
      <div className="confirmation-icon">✓</div>
      <h1>Order Confirmed</h1>
      <p className="order-number">Order Number: <strong>{orderNumber}</strong></p>
      <p>Thank you for your order. Your payment is confirmed, and we are preparing your custom wig.</p>
      <DeliveryEstimate compact orderDate={orderCreatedAt} />
      <p>You confirmed the Refund & Return Policy at checkout.</p>
      <p className="confirmation-redirect" role="status" aria-live="polite">
        Taking you to {destination.label} in {Math.max(secondsLeft, 0)}s…
      </p>
      <div className="confirmation-actions">
        <Link to={destination.to} state={destination.state} className="btn btn-primary" onClick={clearPendingCheckout}>
          {user && orderId ? 'View My Order' : 'Track Order'}
        </Link>
        <Link to="/shop" className="btn btn-outline" onClick={clearPendingCheckout}>Continue Shopping</Link>
      </div>
    </div>
  );
}