import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

console.log('=== ERROR REPORTS (all, order by last_seen) ===');
const { data: errs, error: errsErr } = await supabase
  .from('error_reports')
  .select('fingerprint, message, source, url, occurrences, last_seen, context')
  .order('last_seen', { ascending: false })
  .limit(30);

if (errsErr) {
  console.log('Error:', errsErr.message);
} else if (!errs?.length) {
  console.log('none');
} else {
  errs.forEach((e) => {
    const ctx = e.context ? JSON.stringify(e.context) : '';
    console.log(`[${e.occurrences}x] ${e.message} (source: ${e.source || 'n/a'}, url: ${e.url || 'n/a'}) @ ${e.last_seen}`);
    if (ctx) console.log(`  context: ${ctx}`);
  });
}

console.log('\n=== ORDER TSB-20261007-585 DETAILS ===');
const { data: order, error: orderErr } = await supabase
  .from('orders')
  .select('*')
  .eq('order_number', 'TSB-20261007-585')
  .single();

if (orderErr) {
  console.log('Error:', orderErr.message);
} else if (!order) {
  console.log('Order not found (may have been cleaned up)');
} else {
  console.log(JSON.stringify(order, null, 2));
}

console.log('\n=== RECENT PAYMENTS ===');
const { data: payments, error: payErr } = await supabase
  .from('payments')
  .select('*')
  .order('created_at', { ascending: false })
  .limit(10);

if (payErr) {
  console.log('Error:', payErr.message);
} else {
  payments.forEach((p) => {
    console.log(`  ${p.reference} | status=${p.status} | amount=${p.amount} | order_id=${p.order_id}`);
  });
}

console.log('\n=== EDGE FUNCTION LOGS (order-status-notifications) ===');
const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
const { data: logs, error: logErr } = await supabase
  .from('function_logs')
  .select('timestamp, level, message')
  .eq('function_name', 'order-status-notifications')
  .gte('timestamp', since)
  .order('timestamp', { ascending: false })
  .limit(30);

if (logErr) {
  console.log('Error:', logErr.message);
} else if (!logs?.length) {
  console.log('no logs');
} else {
  logs.forEach((l) => {
    console.log(`  [${new Date(l.timestamp).toISOString()}] ${l.level || 'INFO'}: ${(l.message || '').slice(0, 200)}`);
  });
}

console.log('\n=== EDGE FUNCTION LOGS (paystack-webhook) ===');
const { data: whLogs, error: whLogErr } = await supabase
  .from('function_logs')
  .select('timestamp, level, message')
  .eq('function_name', 'paystack-webhook')
  .gte('timestamp', since)
  .order('timestamp', { ascending: false })
  .limit(30);

if (whLogErr) {
  console.log('Error:', whLogErr.message);
} else if (!whLogs?.length) {
  console.log('no logs');
} else {
  whLogs.forEach((l) => {
    console.log(`  [${new Date(l.timestamp).toISOString()}] ${l.level || 'INFO'}: ${(l.message || '').slice(0, 200)}`);
  });
}

console.log('\n=== EDGE FUNCTION LOGS (verify-payment) ===');
const { data: vpLogs, error: vpLogErr } = await supabase
  .from('function_logs')
  .select('timestamp, level, message')
  .eq('function_name', 'verify-payment')
  .gte('timestamp', since)
  .order('timestamp', { ascending: false })
  .limit(30);

if (vpLogErr) {
  console.log('Error:', vpLogErr.message);
} else if (!vpLogs?.length) {
  console.log('no logs');
} else {
  vpLogs.forEach((l) => {
    console.log(`  [${new Date(l.timestamp).toISOString()}] ${l.level || 'INFO'}: ${(l.message || '').slice(0, 200)}`);
  });
}
