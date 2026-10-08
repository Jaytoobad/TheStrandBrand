import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { allowRequest, clientIdentifier } from '../_shared/rate-limit.ts';
import { sendOrderStatusNotifications } from '../_shared/order-notifications.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('PUBLIC_SITE_URL') || 'https://thestrandbrand.com',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const rateLimited = !(await allowRequest([
    { scope: 'order_status_notify_ip', max: 100, windowSeconds: 3600, identifier: clientIdentifier(req) },
  ]));
  if (rateLimited) return json({ error: 'Too many requests' }, 429);

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  const { orderId, status } = body;
  if (!orderId || !status) return json({ error: 'orderId and status required' }, 400);

  const { data: order, error } = await supabase
    .from('orders')
    .select('id, order_number, customer_name, customer_email, customer_phone, total, delivery_region, delivery_city, delivery_area, delivery_digital_address, delivery_directions')
    .eq('id', orderId)
    .single();

  if (error || !order) return json({ error: 'Order not found' }, 404);

  await sendOrderStatusNotifications(order, status);

  return json({ ok: true });
});