// ============================================================================
// EDGE FUNCTION: initialize-payment
// ============================================================================
// Called by the React checkout page. This is the ONLY place an order's total
// is decided — the browser sends product IDs + quantities + variant choices,
// never prices. We look up real prices/stock from the database, calculate
// the trusted total ourselves, create a 'pending_payment' order, then ask
// Paystack to start a transaction for that trusted amount.
//
// Deploy with:  supabase functions deploy initialize-payment
// Requires secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, PAYSTACK_SECRET_KEY
// (SUPABASE_URL/ANON_KEY are provided automatically; set the other two with
//  `supabase secrets set`.)
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { captureServerEvent } from '../_shared/posthog.ts';
import { allowRequest, clientIdentifier } from '../_shared/rate-limit.ts';

const PAYSTACK_SECRET_KEY = Deno.env.get('PAYSTACK_SECRET_KEY')!;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// The service-role client bypasses RLS — that's intentional and safe HERE
// because this code runs on the server, never in the browser, and we
// carefully control exactly what it's allowed to write below.
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

function getCorsHeaders(req: Request) {
  const configured = Deno.env.get('PUBLIC_SITE_URL')?.replace(/\/$/, '');
  const origin = req.headers.get('origin')?.replace(/\/$/, '');
  let allowOrigin = configured || 'https://thestrandbrand.com';

  if (origin) {
    try {
      const { protocol, hostname } = new URL(origin);
      
      // Allow localhost (any port) for development
      const isLocal = protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1');
      
      // Allow production domain with or without www. Both sides are normalised
      // first: the old form `hostname === ('www.' + configuredHostname).replace(/^www\./, '')`
      // stripped the www. it had just added, so it compared against the bare domain and
      // silently rejected https://www.thestrandbrand.com — the origin the checkout
      // page actually sends.
      const configuredHostname = configured ? new URL(configured).hostname : 'thestrandbrand.com';
      const isProduction = hostname.replace(/^www\./, '') === configuredHostname.replace(/^www\./, '');
      
      // Allow specific Vercel preview deployments for this project
      // Pattern: <VERCEL_TEAM_SLUG>-<branch>-<sha>.vercel.app or <VERCEL_TEAM_SLUG>-git-<branch>-<user>.vercel.app
      // Requires VERCEL_TEAM_SLUG env var; if not set, NO preview origins are allowed.
      // Anchored regex prevents subdomain confusion (e.g. thestrandbrand-evil.vercel.app)
      // Only HTTPS allowed for preview deployments.
      const vercelTeamSlug = Deno.env.get('VERCEL_TEAM_SLUG');
      const isVercelPreview = vercelTeamSlug && protocol === 'https:'
        ? new RegExp(`^${vercelTeamSlug}-(git-)?[a-z0-9-]+-[a-z0-9]+\\.vercel\\.app$`).test(hostname)
        : false;
      
      if (isLocal || isProduction || isVercelPreview) {
        allowOrigin = origin;
      }
    } catch {
      // Malformed origin, use configured
    }
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-posthog-distinct-id, x-posthog-session-id',
    'Access-Control-Allow-Credentials': 'true',
    'Vary': 'Origin',
  };
}

// Where Paystack sends the customer after paying. Without a callback_url,
// Paystack's hosted page just says "payment successful" and leaves them there.
//
// The callback carries ?reference=<paystack reference>, so it is pinned to our
// own configured site URL. This previously also accepted any *.vercel.app
// origin, which meant anyone could deploy a page there, send that Origin, and
// have Paystack redirect the payer to a site they control along with the
// order number and payment reference. Preview deployments do not need a
// callback of their own — falling back to the production URL is the correct
// behaviour for them. Loopback stays allowed for local development over http.
function resolveCallbackBase(req: Request): string | null {
  const configured = Deno.env.get('PUBLIC_SITE_URL')?.replace(/\/$/, '');
  if (configured && !configured.includes('example')) {
    try {
      // The configured site is the single trust anchor. Validate it once so a
      // misconfigured secret cannot silently become a phishing target.
      const { protocol, hostname } = new URL(configured);
      if (protocol === 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(hostname)) {
        return configured;
      }
    } catch {
      // Fall through to the Origin-based development paths below.
    }
  }

  const origin = req.headers.get('origin')?.replace(/\/$/, '');
  if (origin) {
    try {
      const { protocol, hostname } = new URL(origin);
      const isLocal =
        protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1');
      if (isLocal) return origin;
    } catch {
      // Malformed Origin header — no callback URL at all.
    }
  }
  return configured && !configured.includes('example') ? configured : null;
}

function orderNumber() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rand = Math.floor(Math.random() * 900 + 100); // 3-digit suffix; good enough given the date prefix + unique constraint
  return `TSB-${ymd}-${rand}`;
}

// Which account (if any) this order belongs to. The browser may send a
// Supabase access token; we verify it here and use the identity from the
// verified token. Nothing in the request body can decide this, so an order
// can never be attached to somebody else's account by guessing an id.
async function authenticatedUserId(req: Request): Promise<string | null> {
  const header = req.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) return null;
  const { data, error } = await supabase.auth.getUser(header.slice(7));
  if (error || !data?.user) return null;
  return data.user.id;
}

// Paystack hosts checkout on its own domains. Anything else is treated as a
// tampered response and the customer is not redirected to it.
function safePaystackUrl(candidate: unknown): string | null {
  if (typeof candidate !== 'string' || !candidate) return null;
  try {
    const { protocol, hostname } = new URL(candidate);
    const isPaystack = protocol === 'https:' && /(^|\.)paystack\.com$/.test(hostname);
    return isPaystack ? candidate : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const body = await req.json();
    const { items, customer, delivery, policyAccepted } = body;
    const posthogDistinctId = req.headers.get('x-posthog-distinct-id');
    const posthogSessionId = req.headers.get('x-posthog-session-id');
    // items: [{ productId, variantId, quantity }]
    // customer: { name, email, phone }
    // delivery: { region, city, area, digitalAddress, directions, fee }

    if (!items?.length || !customer?.email || !delivery?.region || policyAccepted !== true) {
      return json({ error: 'Missing required checkout information.' }, 400, corsHeaders);
    }

    // This endpoint is public and unauthenticated, so the shape of the payload
    // is bounded here too. Without a cap, one POST could send thousands of
    // lines and force thousands of sequential database round trips below.
    if (items.length > 50) {
      return json({ error: 'Your cart has too many separate items. Please contact us on WhatsApp to place a bulk order.' }, 400, corsHeaders);
    }

    // The browser validates all of this, but this endpoint is public and
    // unauthenticated, so it is checked again here rather than trusted. Without
    // it a scripted caller could file orders with no name and a junk phone
    // number, which the business could not contact about delivery. Lengths are
    // capped because these are stored as unbounded `text` columns.
    const name = String(customer.name ?? '').trim().slice(0, 200);
    const email = String(customer.email).trim().slice(0, 254);
    const phone = String(customer.phone ?? '').replace(/\s+/g, '').slice(0, 20);
    const city = String(delivery.city ?? '').trim().slice(0, 200);
    const area = delivery.area == null ? null : String(delivery.area).trim().slice(0, 300) || null;
    const digitalAddress =
      delivery.digitalAddress == null ? null : String(delivery.digitalAddress).trim().slice(0, 300) || null;
    const directions =
      delivery.directions == null ? null : String(delivery.directions).trim().slice(0, 1000) || null;

    if (name.length < 2) {
      return json({ error: 'Please enter your full name.' }, 400, corsHeaders);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ error: 'Please enter a valid email address.' }, 400, corsHeaders);
    }
    // Ghanaian mobile numbers: 10 digits starting with 0, spaces allowed. The
    // same rule the checkout form applies, so the two cannot disagree.
    if (!/^0\d{9}$/.test(phone)) {
      return json({ error: 'Enter a valid 10-digit number starting with 0 (e.g. 024 123 4567).' }, 400, corsHeaders);
    }
    if (!city) {
      return json({ error: 'City / Town is required.' }, 400, corsHeaders);
    }

    // --- Abuse protection (see ../_shared/rate-limit.ts). ---
    // Per-IP limits are generous because many Ghanaian mobile customers share
    // one public IP; the per-email limit is the tighter of the two because an
    // email address is what actually ties a flood of orders to one person.
    // Both are hourly so a customer double-submitting or refreshing checkout
    // is never blocked.
    const emailKey = email.toLowerCase().slice(0, 200);
    const ipKey = clientIdentifier(req);
    const rateLimited = !(await allowRequest([
      { scope: 'checkout_ip', max: 40, windowSeconds: 3600, identifier: ipKey },
      { scope: 'checkout_email', max: 10, windowSeconds: 3600, identifier: emailKey },
    ]));
    if (rateLimited) {
      return json({
        error: 'Too many checkout attempts from this device. Please wait a few minutes and try again, or message us on WhatsApp.',
        code: 'rate_limited',
      }, 429, corsHeaders);
    }

    // --- Delivery fee comes from the database, never from the browser. ---
    const region = String(delivery.region).trim();
    const { data: rate, error: rateErr } = await supabase
      .from('delivery_rates')
      .select('fee')
      .eq('region', region)
      .maybeSingle();
    if (rateErr) throw rateErr;
    if (!rate) {
      return json({ error: 'We do not deliver to that region yet. Please choose another region or message us on WhatsApp.' }, 400, corsHeaders);
    }
    const deliveryFee = Number(rate.fee);
    // If the admin changed the fee while the customer was on the checkout
    // page, stop and let them see the new amount before paying.
    if (delivery.fee != null && Number(delivery.fee) !== deliveryFee) {
      return json({
        error: `Delivery to ${region} is now GH₵${deliveryFee.toFixed(2)}. Please check the new total and try again.`,
        code: 'delivery_fee_changed',
        deliveryFee,
      }, 409, corsHeaders);
    }

// --- Re-price everything from the database. Never trust client prices. ---
// Products and variants are fetched in one query each rather than per cart
// item. The old loop awaited a row per item (and another per option), so a
// four-item cart cost eight sequential round trips before the customer could
// reach Paystack — seconds of dead time on a Ghanaian mobile connection.
let subtotal = 0;
const lineItems = [];

const productIds = [...new Set(items.map((i) => String(i.productId ?? '')).filter(Boolean))];
const variantIds = [...new Set(items.map((i) => String(i.variantId ?? '')).filter(Boolean))];

const { data: productRows, error: productErr } = await supabase
  .from('products')
  .select('id, name, price, sale_price, stock, is_active, allow_preorder, categories(sold_by_inches)')
  .in('id', productIds);

if (productErr) {
  console.error('Product lookup failed:', productErr);
  return json({ error: 'Could not start payment. Please try again.' }, 502, corsHeaders);
}

const productsById = new Map((productRows || []).map((p) => [p.id, p]));

let variantsById = new Map();
if (variantIds.length) {
  const { data: variantRows, error: variantErr } = await supabase
    .from('product_variants')
    .select('id, product_id, option_name, option_value, price, price_adjustment, stock')
    .in('id', variantIds);

  if (variantErr) {
    console.error('Variant lookup failed:', variantErr);
    return json({ error: 'Could not start payment. Please try again.' }, 502, corsHeaders);
  }
  variantsById = new Map((variantRows || []).map((v) => [v.id, v]));
}

// Stock must be checked against the TOTAL the customer is asking for, not each
// cart line on its own. Two lines naming the same product/variant each passed
// `quantity <= availableStock` independently, so 4 + 4 was accepted against a
// stock of 5 and the customer was charged for 8 units that cannot exist. The
// database ceiling is per product/variant, so the request is totalled the same
// way here. Requests are never merged for pricing — each line keeps its own
// row — only the availability check is aggregated.
const requestedByKey = new Map();
for (const item of items) {
  // Normalise the variant the same way the loop below decides "has a variant".
  // A falsy-but-non-null `variantId` such as 0 or false would otherwise hash to a
  // different bucket than `null` while both take the product-level stock path,
  // splitting one request's quantity across two ceilings.
  const key = `${item.productId ?? ''}|${item.variantId ? String(item.variantId) : ''}`;
  const quantity = Number(item.quantity);
  if (Number.isInteger(quantity) && quantity > 0) {
    requestedByKey.set(key, (requestedByKey.get(key) ?? 0) + quantity);
  }
}

for (const item of items) {
  const product = productsById.get(item.productId);
  if (!product || !product.is_active) {
    return json({ error: `Product unavailable: ${item.productId}` }, 400, corsHeaders);
  }

  let unitPrice = product.sale_price ?? product.price;
  let availableStock = product.stock;
  let variantSummary = null;

  // A product in a sold-by-length category has no single price. Paying without
  // choosing a length would charge the placeholder price on the product row,
  // which is the shortest length's price, so refuse it here with a clear
  // message rather than letting the order line trigger reject it later.
  if (product.categories?.sold_by_inches && !item.variantId) {
    return json(
      { error: `Please choose a length for ${product.name} before paying.` },
      400,
      corsHeaders,
    );
  }

  if (item.variantId) {
    const variant = variantsById.get(item.variantId);
    // The option must belong to this product, not just exist.
    if (!variant || variant.product_id !== product.id) {
      return json({ error: 'Selected option unavailable.' }, 400, corsHeaders);
    }
    // A length-priced option carries its own absolute price and completely
    // replaces the product price. Everything else keeps the original
    // base-plus-adjustment behaviour.
    if (variant.price != null) {
      unitPrice = Number(variant.price);
    } else {
      unitPrice += Number(variant.price_adjustment);
    }
    availableStock = variant.stock;
    variantSummary = `${variant.option_name}: ${variant.option_value}`;
  }

  const requestedQuantity = requestedByKey.get(
    `${item.productId ?? ''}|${item.variantId ? String(item.variantId) : ''}`,
  ) ?? 0;
  if (!Number.isInteger(item.quantity) || item.quantity < 1 || (!product.allow_preorder && requestedQuantity > availableStock)) {
    return json({ error: `Not enough stock for ${product.name}.` }, 400, corsHeaders);
  }

  const lineSubtotal = unitPrice * item.quantity;
  subtotal += lineSubtotal;

      lineItems.push({
        product_id: product.id,
        product_name: product.name,
        variant_id: item.variantId ?? null,
        variant_summary: variantSummary,
        unit_price: unitPrice,
        quantity: item.quantity,
        subtotal: lineSubtotal,
      });
    }

    const discount = 0; // hook for future promo codes
    const total = subtotal + deliveryFee - discount;

    // A total of zero or less can only come from misconfigured pricing (a large
    // negative price_adjustment, for example). Never send that to Paystack as a
    // negative amount, and never create an order that can never be paid.
    if (!Number.isFinite(total) || total <= 0) {
      console.error('Refusing to create an order with a non-positive total', { subtotal, deliveryFee, total });
      return json({ error: 'This order could not be priced correctly. Please contact us on WhatsApp.' }, 400, corsHeaders);
    }

    // --- Create the order in 'pending_payment' state. ---
    const { data: order, error: orderErr } = await supabase
      .from('orders')
      .insert({
        order_number: orderNumber(),
        user_id: await authenticatedUserId(req),
        customer_email: email,
        customer_phone: phone,
        customer_name: name,
        subtotal,
        delivery_fee: deliveryFee,
        discount,
        total,
        status: 'pending_payment',
        payment_status: 'pending',
        delivery_region: region,
        delivery_city: city,
        delivery_area: area,
        delivery_digital_address: digitalAddress,
        delivery_directions: directions,
        refund_policy_accepted_at: new Date().toISOString(),
        refund_policy_version: '2026-09-28',
      })
      .select()
      .single();

    if (orderErr) throw orderErr;

    // The order lines are the packing list and the only record of what was
    // bought. `postgrest-js` resolves with `{ error }` rather than throwing, so
    // an unchecked insert here left a real, payable order containing nothing —
    // it would be charged, "fulfilled" with zero stock movements, and the
    // fulfilment email would carry an empty item list. Fail loudly and roll the
    // order back instead; order_items cascades on delete.
    const { data: insertedItems, error: itemsErr } = await supabase
      .from('order_items')
      .insert(
        lineItems.map((li) => ({
          order_id: order.id,
          product_id: li.product_id,
          variant_id: li.variant_id,
          product_name: li.product_name,
          variant_summary: li.variant_summary,
          unit_price: li.unit_price,
          quantity: li.quantity,
          subtotal: li.subtotal,
        })),
      )
      .select('id');

    if (itemsErr || !insertedItems || insertedItems.length !== lineItems.length) {
      console.error('Order line insert failed, rolling the order back:', itemsErr);
      await supabase.from('orders').delete().eq('id', order.id);
      return json({ error: 'Could not start payment. Please try again.' }, 502, corsHeaders);
    }

    await supabase.from('order_status_history').insert({
      order_id: order.id,
      status: 'pending_payment',
      note: 'Order created, awaiting payment.',
    });

    // --- Ask Paystack to start a transaction for the TRUSTED total. ---
    const callbackBase = resolveCallbackBase(req);
    const paystackRes = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        amount: Math.round(total * 100), // Paystack expects amount in pesewas (kobo-equivalent for GHS)
        currency: 'GHS',
        // Paystack appends ?trxref=...&reference=... to this URL.
        ...(callbackBase ? { callback_url: `${callbackBase}/order-confirmation/${order.order_number}` } : {}),
        metadata: {
          order_id: order.id,
          order_number: order.order_number,
          posthog_distinct_id: posthogDistinctId,
          posthog_session_id: posthogSessionId,
        },
      }),
    });

    const paystackData = await paystackRes.json();
    if (!paystackData.status) {
      // Without this, a rejected transaction (bad key, wrong mode,
      // invalid amount) looks identical to any other failure and the
      // real reason Paystack gave is lost. Log it so the next failure
      // is diagnosable from the Supabase function logs.
      console.error('Paystack transaction/initialize failed:', {
        httpStatus: paystackRes.status,
        paystackMessage: paystackData.message,
        paystackCode: paystackData.code,
      });
      return json({ error: 'Could not start payment. Please try again.' }, 502, corsHeaders);
    }

    // Only ever hand the browser a Paystack checkout URL. The browser is about
    // to be redirected here, so a tampered or unexpected host would be an open
    // redirect off the store — validate it before it leaves this function.
    const authorizationUrl = safePaystackUrl(paystackData.data?.authorization_url);
    if (!authorizationUrl) {
      console.error('Unexpected Paystack authorization URL:', paystackData.data?.authorization_url);
      return json({ error: 'Could not start payment. Please try again.' }, 502, corsHeaders);
    }

    // The `payments` row is the ONLY thing that links a Paystack reference back to
    // an order. It used to be written fire-and-forget, and postgrest-js resolves
    // with `{ error }` instead of throwing, so any transient failure was
    // discarded and the browser was still redirected to Paystack. The customer
    // paid, the webhook found no row, reported "not found" as a *permanent*
    // failure so Paystack stopped retrying, and three days later the cron job
    // wrote off the order as never paid. Never hand out a reference we have not
    // successfully stored.
    const { error: paymentErr } = await supabase.from('payments').insert({
      order_id: order.id,
      reference: paystackData.data.reference,
      amount: total,
      currency: 'GHS',
      status: 'initialized',
    });

    if (paymentErr) {
      console.error('Payment reference could not be stored, rolling the order back:', paymentErr);
      await supabase.from('orders').delete().eq('id', order.id);
      return json({ error: 'Could not start payment. Please try again.' }, 502, corsHeaders);
    }

    const { error: referenceErr } = await supabase
      .from('orders')
      .update({ payment_reference: paystackData.data.reference })
      .eq('id', order.id);

    if (referenceErr) {
      console.error('Order payment_reference could not be stored:', referenceErr);
    }

    if (posthogDistinctId) {
      await captureServerEvent(posthogDistinctId, 'payment_initialized', {
        order_id: order.id,
        order_total: total,
        item_count: lineItems.reduce((sum, item) => sum + item.quantity, 0),
        currency: 'GHS',
        ...(posthogSessionId ? { $session_id: posthogSessionId } : {}),
      });
    }

    return json({
      authorizationUrl,
      reference: paystackData.data.reference,
      orderNumber: order.order_number,
    }, 200, corsHeaders);
  } catch (err) {
    // Never log the whole error object: a Postgrest detail can carry the
    // value that violated a constraint, which for an email/phone unique
    // index is customer data. Log the status code only.
    console.error('initialize-payment failed', { name: err?.name, code: err?.code });
    return json({ error: 'Something went wrong starting your payment. Please try again.' }, 500, corsHeaders);
  }
});

function json(body: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}
