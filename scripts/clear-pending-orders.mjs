import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://orsipouxwpxowsgzgjxf.supabase.co';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { data: orders, error: listErr } = await supabase
  .from('orders')
  .select('order_number, created_at')
  .eq('status', 'pending_payment')
  .eq('payment_status', 'pending')
  .order('created_at', { ascending: false });

if (listErr) {
  console.error('Failed to list orders:', listErr.message);
  process.exit(1);
}

if (!orders || orders.length === 0) {
  console.log('No pending payment orders to clear.');
  process.exit(0);
}

console.log(`Found ${orders.length} pending payment orders:`);
orders.forEach((o) => console.log(`  ${o.order_number} @ ${o.created_at}`));

const orderIds = orders.map((o) => o.order_number);

const { error: deleteErr } = await supabase
  .from('orders')
  .delete()
  .eq('status', 'pending_payment');

if (deleteErr) {
  console.error('Failed to delete orders:', deleteErr.message);
  process.exit(1);
}

console.log(`\nDeleted ${orderIds.length} test orders.`);
console.log('Products, categories, and admin data were NOT touched.');
