// ============================================================================
// PAYMENT DIAGNOSTIC — read-only, safe to run.
// Checks the database and Edge Function endpoints to explain why
// "Could not start payment" is appearing. Changes nothing.
// ============================================================================

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

console.log('=== ERROR REPORTS (last 24h, unresolved) ===');
const { data: errs, error: errsErr } = await supabase
  .from('error_reports')
  .select('message, url, occurrences, last_seen')
  .is('resolved_at', null)
  .gte('last_seen', since)
  .order('last_seen', { ascending: false })
  .limit(10);
if (errsErr) console.log('error:', errsErr.message);
else if (!errs?.length) console.log('none');
else errs.forEach((e) => console.log(`- [${e.occurrences}x] ${e.message} (${e.url}) @ ${e.last_seen}`));

console.log('\n=== ORDERS (last 24h) ===');
const { data: orders, error: ordersErr } = await supabase
  .from('orders')
  .select('order_number, status, payment_status, total, created_at')
  .gte('created_at', since)
  .order('created_at', { ascending: false })
  .limit(10);
if (ordersErr) console.log('error:', ordersErr.message);
else if (!orders?.length) console.log('none — no orders were even created (failure is BEFORE order creation)');
else orders.forEach((o) => console.log(`- ${o.order_number} status=${o.status} payment=${o.payment_status} total=${o.total} @ ${o.created_at}`));

console.log('\n=== PAYMENTS (last 24h) ===');
const { data: payments, error: payErr } = await supabase
  .from('payments')
  .select('reference, status, amount, created_at')
  .gte('created_at', since)
  .order('created_at', { ascending: false })
  .limit(10);
if (payErr) console.log('error:', payErr.message);
else if (!payments?.length) console.log('none — Paystack was never asked to start a transaction');
else payments.forEach((p) => console.log(`- ${p.reference} status=${p.status} amount=${p.amount} @ ${p.created_at}`));

console.log('\n=== DELIVERY RATES ===');
const { data: rates, error: ratesErr } = await supabase
  .from('delivery_rates')
  .select('region, fee');
if (ratesErr) console.log('error:', ratesErr.message);
else console.log((rates || []).map((r) => `${r.region}: GH₵${r.fee}`).join('\n') || 'EMPTY — checkout would fail for every region');

console.log('\n=== ACTIVE PRODUCTS ===');
const { count, error: prodErr } = await supabase
  .from('products')
  .select('*', { count: 'exact', head: true })
  .eq('is_active', true);
if (prodErr) console.log('error:', prodErr.message);
else console.log(`${count} active products`);

console.log('\n=== EDGE FUNCTION ENDPOINTS (OPTIONS probe) ===');
for (const fn of ['initialize-payment', 'verify-payment', 'paystack-webhook', 'order-status-notifications']) {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${fn}`, { method: 'OPTIONS' });
    console.log(`${fn}: HTTP ${res.status} ${res.status === 200 ? '(deployed)' : '(check deployment)'}`);
  } catch (e) {
    console.log(`${fn}: unreachable — ${e.message}`);
  }
}

console.log('\n=== SECRETS PROBE (indirect) ===');
// We cannot list secrets, but a failed Paystack call inside the function
// surfaces as 502 "Could not start payment". Check whether PAYSTACK_SECRET_KEY
// looks set by hitting initialize-payment with an empty body: a 400 means the
// function is alive and secrets loaded far enough to validate input.
try {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/initialize-payment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const text = await res.text();
  console.log(`initialize-payment empty-body probe: HTTP ${res.status} — ${text.slice(0, 200)}`);
} catch (e) {
  console.log(`initialize-payment probe failed: ${e.message}`);
}
