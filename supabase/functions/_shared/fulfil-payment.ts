// ============================================================================
// Shared payment fulfilment, used by verify-payment (browser redirect) and
// paystack-webhook (server-to-server). Both call verifyAndFulfil(), which asks
// Paystack directly whether a reference succeeded, then marks the order paid,
// adjusts stock and sends notifications exactly once (idempotent).
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { captureServerEvent } from './posthog.ts';
import { sendOrderNotifications } from './order-notifications.ts';

const PAYSTACK_SECRET_KEY = Deno.env.get('PAYSTACK_SECRET_KEY')!;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// Every failure path below sets `retryable`, which is how callers decide whether
// to hand the event back to Paystack or stop. It used to be inferred by matching
// the human-readable `error` string, which meant a reworded message silently
// turned a permanent failure into an endless retry loop — and left
// 'Payment reference not found.' out of the permanent list entirely, so an
// unresolvable reference was retried forever. Callers must branch on this flag,
// never on the text.
//
//   retryable: true  — transient; Paystack should redeliver the event.
//   retryable: false — final; retrying cannot change the outcome.
export type FulfilFailure = { error: string; retryable: boolean; orderId?: string | null };
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

export async function verifyAndFulfil(reference: string) {
  const { data: payment } = await supabase
    .from('payments')
    .select('*, orders(*)')
    .eq('reference', reference)
    .single();

  if (!payment) return { error: 'Payment reference not found.', retryable: false, orderId: null };

  // Idempotency guard: if we've already processed this as successful, don't redo it.
  if (payment.status === 'success' && payment.orders.payment_status === 'paid') {
    return { orderId: payment.order_id, orderNumber: payment.orders.order_number, status: payment.orders.status, alreadyProcessed: true };
  }

  const verifyRes = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` },
  });
  let verifyData: any = null;
  try {
    verifyData = await verifyRes.json();
  } catch {
    return { error: 'Paystack returned a non-JSON response.', retryable: true, orderId: payment.order_id };
  }
  const posthogDistinctId = verifyData.data?.metadata?.posthog_distinct_id ?? null;
  const posthogSessionId = verifyData.data?.metadata?.posthog_session_id;
  const sessionProperties = posthogSessionId ? { $session_id: posthogSessionId } : {};

  if (!verifyData || !verifyData.status || verifyData.data?.status !== 'success') {
    // Only mark failed when Paystack gave a final answer. "ongoing"/"pending"
    // (e.g. Mobile Money waiting for approval) must stay pending so the
    // webhook can still confirm it a moment later.
    const finalFailure = ['failed', 'abandoned', 'reversed'].includes(verifyData.data?.status);
    if (finalFailure) {
      await supabase.from('payments').update({ status: 'failed', paystack_raw: verifyData }).eq('reference', reference);
      await supabase.from('orders').update({ payment_status: 'failed' }).eq('id', payment.order_id).not('payment_status', 'in', '(paid,refunded)');
    }
    if (posthogDistinctId) {
      await captureServerEvent(posthogDistinctId, 'payment_failed', {
        order_id: payment.order_id,
        order_total: Number(payment.amount),
        currency: payment.currency,
        failure_reason: finalFailure ? 'provider_status' : 'not_completed_yet',
        ...sessionProperties,
      });
    }
    return {
      error: finalFailure
        ? 'Payment was not successful.'
        : 'Your payment is still being processed. If you approved it, your order will update in a few minutes.',
      // A final provider answer is permanent. Anything else is an approval we
      // are still waiting on (Mobile Money), so the webhook must come back.
      retryable: !finalFailure,
      orderId: payment.order_id,
    };
  }

  // Confirm the amount Paystack actually charged matches our trusted total
  // (defense in depth, in case a reference were ever reused/tampered with).
  const expectedAmount = Math.round(Number(payment.amount) * 100);
  if (verifyData.data.amount !== expectedAmount) {
    console.error('Amount mismatch on reference', reference);
    if (posthogDistinctId) {
      await captureServerEvent(posthogDistinctId, 'payment_failed', {
        order_id: payment.order_id,
        order_total: Number(payment.amount),
        currency: payment.currency,
        failure_reason: 'amount_mismatch',
        ...sessionProperties,
      });
    }
    return { error: 'Payment amount could not be verified.', retryable: false, orderId: payment.order_id };
  }

  await supabase
    .from('payments')
    .update({ status: 'success', channel: verifyData.data.channel, paystack_raw: verifyData })
    .eq('reference', reference);

  // A settled order must never be reopened by a late callback. `expired` is
  // deliberately still allowed through: a Mobile Money approval can genuinely
  // land after the 3-day cron sweep, and taking the money is better than
  // stranding it. `cancelled` (the merchant deliberately cancelled it) and
  // `refunded` must not be, or a late approval silently resurrects a cancelled
  // order as paid, moves stock again and sends a second confirmation SMS.
  const { data: paidOrder, error: orderUpdateError } = await supabase
    .from('orders')
    .update({ payment_status: 'paid', status: 'paid', paid_at: new Date().toISOString() })
    .eq('id', payment.order_id)
    .neq('payment_status', 'paid')
    .neq('payment_status', 'refunded')
    .not('status', 'in', '(cancelled,refunded)')
    .select()
    .maybeSingle();

  if (orderUpdateError) throw orderUpdateError;
  if (!paidOrder) {
    // Either already processed, or deliberately closed by the merchant. Report
    // which, because "already processed" is a success and "cancelled" is not.
    const { data: current } = await supabase
      .from('orders')
      .select('order_number, status, payment_status')
      .eq('id', payment.order_id)
      .maybeSingle();
    const wasCancelled = current && current.payment_status !== 'paid' &&
      (current.status === 'cancelled' || current.status === 'refunded' || current.payment_status === 'refunded');
    if (wasCancelled) {
      console.error('Payment succeeded for a closed order, not reopening it', {
        orderId: payment.order_id,
        reference,
        orderStatus: current?.status,
        paymentStatus: current?.payment_status,
      });
      // Money has been captured against an order the merchant deliberately
      // closed. Leave a note on the order itself — a console line in an
      // ephemeral edge-function log is the only other trace, and the merchant
      // needs to see this on the order to arrange the refund.
      await supabase.from('order_status_history').insert({
        order_id: payment.order_id,
        status: current?.status ?? 'cancelled',
        note: 'Payment received for an order that was already closed. Not fulfilled — arrange a refund.',
      });
      return {
        error: 'This order was cancelled. Please contact us on WhatsApp so we can arrange your refund.',
        retryable: false,
        orderId: payment.order_id,
      };
    }
    return { orderId: payment.order_id, orderNumber: payment.orders.order_number, status: 'paid', alreadyProcessed: true };
  }

  await supabase.from('order_status_history').insert({
    order_id: payment.order_id,
    status: 'paid',
    note: 'Payment confirmed via Paystack.',
  });

  // Safely decrement stock for each line item (uses the DB function so
  // concurrent orders can't push stock negative).
  const { data: items } = await supabase
    .from('order_items')
    .select('product_id, variant_id, product_name, variant_summary, quantity, subtotal, products(allow_preorder)')
    .eq('order_id', payment.order_id);

  for (const item of items ?? []) {
    if (item.products?.allow_preorder || !item.product_id) continue;
    // `rpc` resolves with `{ error }` rather than throwing, so the try/catch
    // that used to wrap this could never fire and a failed decrement was
    // discarded entirely. `decrement_stock` raises on insufficient stock, which
    // is exactly what happens when two customers pay for the last few units: the
    // order stayed `paid` and the customer was told it was confirmed, but stock
    // never moved and nothing anywhere recorded the discrepancy. Log it, and
    // leave a trace on the order the merchant can actually see.
    const { error: stockErr } = await supabase.rpc('decrement_stock', {
      p_product_id: item.product_id,
      p_variant_id: item.variant_id,
      p_qty: item.quantity,
    });
    if (stockErr) {
      console.error('Stock decrement failed (order still stands, review manually):', {
        orderId: payment.order_id,
        productId: item.product_id,
        variantId: item.variant_id,
        quantity: item.quantity,
        detail: stockErr.message,
      });
      await supabase.from('order_status_history').insert({
        order_id: payment.order_id,
        status: 'paid',
        note: `Stock could not be decremented for ${item.product_name}${item.variant_summary ? ` (${item.variant_summary})` : ''} — adjust manually.`,
      });
    }
  }

  await sendOrderNotifications(paidOrder, items ?? []);

  // Guests have no account, so only signed-in customers get an in-app notification.
  if (payment.orders.user_id) {
    await supabase.from('notifications').insert({
      user_id: payment.orders.user_id,
      title: 'Payment successful',
      body: `Your order ${payment.orders.order_number} has been confirmed and is being processed.`,
    });
  }

  if (posthogDistinctId) {
    await captureServerEvent(posthogDistinctId, 'payment_succeeded', {
      order_id: payment.order_id,
      order_total: Number(payment.amount),
      item_count: (items ?? []).reduce((sum, item) => sum + item.quantity, 0),
      currency: payment.currency,
      payment_channel: verifyData.data.channel,
      ...sessionProperties,
    });
  }

  return { orderId: payment.order_id, orderNumber: payment.orders.order_number, status: 'paid' };
}
