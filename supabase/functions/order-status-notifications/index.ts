// ============================================================================
// EDGE FUNCTION: order-status-notifications
// ============================================================================
// Called by the admin dashboard when an order's status changes (packaged,
// delivered, cancelled, refunded, expired) so the customer gets an SMS/email.
// ============================================================================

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

// Verify the caller's Supabase JWT and require an admin session.
// Returns { ok: true, user } on success, or { error, status } on failure.
async function requireAdmin(authHeader: string | null) {
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) return { error: 'Unauthorized', status: 401 };

  // Validate the caller's session token.
  const authClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: `Bearer ${token}` } } }
  );
  const { data: { user }, error } = await authClient.auth.getUser();
  if (error || !user) return { error: 'Unauthorized', status: 401 };

  // Only admins may trigger customer notifications (SMS/email blast surface).
  const serviceClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );
  const { data: profile } = await serviceClient
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();
  if (!profile || profile.role !== 'admin') return { error: 'Forbidden', status: 403 };

  return { ok: true, user };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const rateLimited = !(await allowRequest([
    { scope: 'order_status_notify_ip', max: 100, windowSeconds: 3600, identifier: clientIdentifier(req) },
  ]));
  if (rateLimited) return json({ error: 'Too many requests' }, 429);

  const authResult = await requireAdmin(req.headers.get('authorization'));
  if (authResult.status !== 200) return json({ error: authResult.error }, authResult.status);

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
