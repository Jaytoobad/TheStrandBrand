// ============================================================================
// EDGE FUNCTION: verify-payment
// ============================================================================
// Called by the React order-confirmation page right after Paystack redirects
// the customer back. It does NOT trust the redirect itself — it asks Paystack
// directly "did this reference actually succeed?" and only then marks the
// order paid and adjusts stock. This is also safe to call more than once
// (idempotent): if the order is already paid, it just returns the order.
// The logic lives in ../_shared/fulfil-payment.ts so the webhook uses the same code.
//
// Deploy with:  supabase functions deploy verify-payment
// ============================================================================

import { verifyAndFulfil } from '../_shared/fulfil-payment.ts';
import { allowRequest, clientIdentifier } from '../_shared/rate-limit.ts';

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
      // first: the old form rejected https://www.thestrandbrand.com because it
      // stripped the www. it had just prepended and compared against the bare
      // domain — the origin the checkout page actually sends.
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

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { reference } = await req.json();
    if (!reference) return json({ error: 'Missing payment reference.' }, 400, corsHeaders);

    // Verification is idempotent, so the only abuse here is hammering the
    // endpoint with guessed references. Capped per IP and per reference.
    const rateLimited = !(await allowRequest([
      { scope: 'verify_ip', max: 60, windowSeconds: 3600, identifier: clientIdentifier(req) },
      { scope: 'verify_reference', max: 20, windowSeconds: 3600, identifier: String(reference).slice(0, 100) },
    ]));
    if (rateLimited) {
      return json({
        error: 'Too many verification attempts. Please wait a few minutes and try again.',
        code: 'rate_limited',
      }, 429, corsHeaders);
    }

    const result = await verifyAndFulfil(String(reference));
    // `retryable` is an internal signal for the webhook; the browser is told
    // only what OrderConfirmation renders.
    if (result.error) {
      // A Mobile Money authorization the customer has not approved yet comes
      // back from Paystack as 'ongoing', not as a failure. That is by far the
      // most common payment method here, and returning 400 for it made the
      // confirmation page render "We couldn't confirm this payment" over body
      // text saying the opposite. 202 asks the page to keep waiting and poll
      // instead of telling the customer their money did not arrive.
      if (result.retryable) {
        return json({
          error: result.error,
          pending: true,
          orderId: result.orderId ?? null,
        }, 202, corsHeaders);
      }
      return json({ error: result.error }, 400, corsHeaders);
    }
    return json({
      orderId: result.orderId ?? null,
      orderNumber: result.orderNumber ?? null,
      status: result.status ?? null,
    }, 200, corsHeaders);
  } catch (err) {
    // Same as initialize-payment: the error object can contain constraint
    // values (customer emails/phones), so log the status code only.
    console.error('verify-payment failed', { name: err?.name, code: err?.code });
    return json({ error: 'Could not verify payment right now. Please try again shortly.' }, 500, corsHeaders);
  }
});

function json(body: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}
