// ============================================================================
// AI Error Triage — scheduled Edge Function
//
// Scans the error_reports table for unresolved errors, classifies each one, and:
//
//  - critical       → sends an SMS to the admin immediately and leaves the
//                     report unresolved for human attention.
//  - auto_resolvable → applies a known remediation (if any) and marks resolved.
//  - low_priority   → marks resolved with a note so they stop surfacing.
//  - unknown        → escalates to critical as a safe default.
//
// Runs every 15 minutes via pg_cron (see migration 0009 for the schedule pattern).
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('PUBLIC_SITE_URL') || 'https://thestrandbrand.com',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  // Only the cron job may invoke this endpoint. Fails closed: with
  // CRON_SECRET unset, nobody is authorized.
  const authHeader = req.headers.get('Authorization');
  const cronSecret = Deno.env.get('CRON_SECRET');
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  const { data: errors, error: fetchErr } = await supabase
    .from('error_reports')
    .select('id, fingerprint, message, stack, source, url, context, occurrences, first_seen, last_seen')
    .is('resolved_at', null)
    .order('last_seen', { ascending: false })
    .limit(50);

  if (fetchErr) {
    console.error('Failed to fetch error reports:', fetchErr.message);
    return new Response(JSON.stringify({ error: fetchErr.message }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  if (!errors || errors.length === 0) {
    return new Response(JSON.stringify({ message: 'No unresolved errors to triage.' }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  const classifications = await classifyErrors(errors);

  const summary = {
    total: errors.length,
    critical: 0,
    auto_resolvable: 0,
    low_priority: 0,
    unknown: 0,
    sms_sent: 0,
    resolved: 0,
  };

  for (let i = 0; i < errors.length; i++) {
    const err = errors[i];
    const classification = classifications[i] || 'unknown';

    summary[classification as keyof typeof summary] = (summary[classification as keyof typeof summary] as number) + 1;

    switch (classification) {
      case 'critical':
        await sendAdminSms(supabase, err);
        summary.sms_sent++;
        break;
      case 'auto_resolvable':
      case 'low_priority':
        await resolveError(supabase, err.id, classification, getResolutionNote(classification, err));
        summary.resolved++;
        break;
      case 'unknown':
        await sendAdminSms(supabase, err);
        summary.sms_sent++;
        break;
    }
  }

  return new Response(JSON.stringify(summary, null, 2), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
});

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

type ErrorReport = {
  id: number;
  fingerprint: string;
  message: string;
  stack?: string | null;
  source: string;
  url?: string | null;
  context?: Record<string, unknown> | null;
  occurrences: number;
  first_seen: string;
  last_seen: string;
};

async function classifyErrors(errors: ErrorReport[]): Promise<string[]> {
  const results: string[] = [];

  for (const err of errors) {
    const classification = classifyByPattern(err);
    results.push(classification);
  }

  return results;
}

// Pattern-based classification — fast, free, deterministic.
function classifyByPattern(err: ErrorReport): string {
  const msg = (err.message || '').toLowerCase();
  const stack = (err.stack || '').toLowerCase();
  const url = (err.url || '').toLowerCase();
  const source = err.source || '';
  const combined = `${msg} ${stack} ${url}`;

  // ---- Critical: errors that lose revenue or break checkout ----
  if (
    combined.includes('could not start payment') ||
    combined.includes('paystack') && (combined.includes('400') || combined.includes('401') || combined.includes('403')) ||
    combined.includes('payment') && (combined.includes('failed') || combined.includes('error') || combined.includes('500')) ||
    combined.includes('order') && (combined.includes('create failed') || combined.includes('save failed')) ||
    combined.includes('database error') ||
    combined.includes('permission denied')
  ) {
    return 'critical';
  }

  // ---- Critical: auth bypass or security issues ----
  if (
    combined.includes('jwt') && (combined.includes('expired') || combined.includes('invalid') || combined.includes('decode')) ||
    combined.includes('unauthorized') ||
    combined.includes('rls') && (combined.includes('violation') || combined.includes('policy'))
  ) {
    return 'critical';
  }

  // ---- Auto-resolvable: transient / known-fixed issues ----
  if (
    combined.includes('could not fetch dynamically imported module') ||
    combined.includes('stale chunk') ||
    combined.includes('chunk') && combined.includes('loading') ||
    combined.includes('rate limit reached for scope') ||
    combined.includes('rate limit exceeded') ||
    combined.includes('sms provider did not accept') ||
    combined.includes('email provider returned 403') ||
    combined.includes('email provider returned 429') ||
    combined.includes('brevo') && (combined.includes('403') || combined.includes('429')) ||
    combined.includes('sasusync') && (combined.includes('403') || combined.includes('429'))
  ) {
    return err.occurrences > 10 ? 'critical' : 'auto_resolvable';
  }

  // ---- Auto-resolvable: known browser issues that don't affect store ----
  if (
    combined.includes('resizeobserver') ||
    combined.includes('intersectionobserver') ||
    combined.includes('script error') ||
    combined.includes('network error') && source === 'window'
  ) {
    return 'low_priority';
  }

  // ---- Low priority: UI glitches, missing images, etc. ----
  if (
    combined.includes('image') && combined.includes('load') ||
    combined.includes('lazy') ||
    combined.includes('favicon')
  ) {
    return 'low_priority';
  }

  // Default: unknown → escalate to critical as a safe fallback.
  return 'unknown';
}

// ---------------------------------------------------------------------------
// Resolution helpers
// ---------------------------------------------------------------------------

function getResolutionNote(classification: string, err: ErrorReport): string {
  switch (classification) {
    case 'auto_resolvable':
      if (err.message.toLowerCase().includes('stale chunk')) return 'Stale chunk error — boot watchdog reloads the page automatically.';
      if (err.message.toLowerCase().includes('rate limit')) return 'Rate limit reached — traffic spike, not a bug.';
      if (err.message.toLowerCase().includes('email provider returned')) return 'Email provider returned an error — may be a transient outage or misconfigured secret.';
      if (err.message.toLowerCase().includes('sms provider')) return 'SMS provider returned an error — may be a transient outage or misconfigured secret.';
      return 'Known transient issue, auto-resolved.';
    case 'low_priority':
      return 'Minor client-side issue, not impacting checkout or payments.';
    default:
      return 'Auto-classified.';
  }
}

async function resolveError(
  supabase: ReturnType<typeof createClient>,
  id: number,
  classification: string,
  note: string,
) {
  await supabase
    .from('error_reports')
    .update({
      ai_classification: classification,
      ai_resolution_note: note,
      ai_last_checked: new Date().toISOString(),
      resolved_at: new Date().toISOString(),
    })
    .eq('id', id);
}

// ---------------------------------------------------------------------------
// Admin SMS alerts
// ---------------------------------------------------------------------------

function toE164Ghana(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('233')) return '+' + digits;
  if (digits.startsWith('0')) return '+233' + digits.slice(1);
  if (digits.length === 9) return '+233' + digits;
  return null;
}

async function sendAdminSms(
  supabase: ReturnType<typeof createClient>,
  err: ErrorReport,
) {
  const apiKey = Deno.env.get('SASUSYNC_API_KEY');
  const sender = Deno.env.get('SASUSYNC_SENDER_ID');
  if (!apiKey || !sender) {
    console.warn('Admin SMS alert skipped. Configure SASUSYNC_API_KEY, SASUSYNC_SENDER_ID.');
    return;
  }

  // Send to both the primary admin number and the alternate number.
  const rawPhones = (Deno.env.get('ADMIN_PHONE_NUMBER') || '') + ',' + (Deno.env.get('ADMIN_PHONE_NUMBER_ALT') || '');
  const recipients = rawPhones.split(',').map((p) => p.trim()).filter(Boolean);

  const tos = recipients.map(toE164Ghana).filter((p): p is string => p !== null);
  if (tos.length === 0) {
    console.warn('No valid Ghana phone numbers configured for admin SMS alerts.');
    return;
  }

  const shortMsg = (err.message || 'unknown error').slice(0, 100);
  const context = err.context ? JSON.stringify(err.context).slice(0, 80) : '';
  const text = 'TheStrandBrand: CRITICAL ERROR ⚠️ ' + shortMsg + (context ? ' ' + context : '') + ' (' + err.occurrences + 'x). Check Admin -> Errors.';

  await fetch('https://sms.sasusync.com/api/v1/send', {
    method: 'POST',
    headers: { 'X-API-Key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sender, message: text, recipients: tos }),
  }).catch((e) => console.error('Failed to send admin alert SMS:', e));
}
