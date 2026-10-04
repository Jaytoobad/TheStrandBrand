// ============================================================================
// EDGE FUNCTION SHARED: rate limiting
// ============================================================================
// Guest checkout (initialize-payment) and payment verification (verify-payment)
// are public, unauthenticated endpoints, so anyone could call them in a loop.
// Each call creates database rows and a Paystack transaction, so we cap how
// often a single caller may do that.
//
// The counters live in Postgres (supabase/migrations/0008_rate_limiting.sql)
// rather than in memory, because Edge Function instances are not shared and a
// per-instance counter can be reset simply by making more calls.
//
// Ghanaian mobile networks put many customers behind one public IP (CGNAT),
// so IP limits here are deliberately generous. The tighter limits are keyed on
// something an attacker cannot trivially rotate, such as the customer email.
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

// The right-most parseable x-forwarded-for entry is the one appended by the last
// proxy that actually held a socket. Kong is the gateway in front of every Edge
// Function, so that hop is the address the request really came from and the
// client cannot choose it — it can only prepend to it.
//
// cf-connecting-ip is only consulted as a fallback, never preferred. Cloudflare
// overwrites that header, but Cloudflare is not necessarily in front of this
// project, and Kong does not strip it — so a caller reaching the function
// directly could set it to anything. Trusting it first would have reintroduced
// exactly the spoofing this function exists to stop.
//
// Anything that still fails to parse as an address is refused rather than used
// as a bucket key. A garbage key is harmless (it is still a key the caller
// cannot rotate), but collapsing every malformed caller onto one shared key
// would let one attacker exhaust the bucket for everybody behind that gateway.
export function clientIdentifier(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const hops = forwarded.split(',').map((hop) => hop.trim()).filter(Boolean);
    for (let i = hops.length - 1; i >= 0; i -= 1) {
      if (isAddress(hops[i])) return hops[i];
    }
  }

  const connectingIp = req.headers.get('cf-connecting-ip')?.trim();
  if (isAddress(connectingIp)) return connectingIp;

  return 'unidentified';
}

function isAddress(value: string | undefined | null): value is string {
  if (!value) return false;
  if (value.length > 45) return false;
  return /^[0-9a-fA-F:.]{3,45}$/.test(value) && /[0-9]/.test(value);
}

type Limit = {
  scope: string;
  max: number;
  windowSeconds: number;
  identifier: string;
};

/**
 * Spends one rate-limit token per rule and reports whether the call is allowed.
 * Each rule names its own identifier (an IP address, or an email for
 * per-customer limits) so a per-IP limit is never charged to an email and vice
 * versa. When a limit is reached it is logged and false is returned rather than
 * throwing, so callers decide the response.
 */
export async function allowRequest(rules: Limit[]): Promise<boolean> {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  for (const rule of rules) {
    const { data, error } = await supabase.rpc('consume_rate_limit', {
      p_scope: rule.scope,
      p_limit: rule.max,
      p_window_seconds: rule.windowSeconds,
      p_identifier: rule.identifier,
    });

    if (error) {
      // Never block a real customer because the limiter itself is broken.
      console.error('Rate limit check failed:', error);
      continue;
    }

    if (!data) {
      console.warn(`Rate limit reached for scope "${rule.scope}".`);
      return false;
    }
  }

  return true;
}