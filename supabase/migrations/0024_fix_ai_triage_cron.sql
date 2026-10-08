-- ============================================================================
-- Fix: Recreate the ai-error-triage cron job with correct URL and auth token.
-- Use cron.schedule() (which has the necessary privileges) instead of direct
-- INSERT into cron.job. If a job with the same name exists, the function
-- recreates it.
-- ============================================================================

-- Unschedule the broken job (function call, not direct table access).
select cron.unschedule('ai-error-triage');

-- Re-create with the correct function URL and a static bearer token that
-- matches the CRON_SECRET environment variable set on the Edge Function:
--   supabase secrets set CRON_SECRET=ai-triage-cron-2026
select cron.schedule(
  'ai-error-triage',
  '*/15 * * * *',
  $$select net.http_post(
    'https://orsipouxwpxowsgzgjxf.functions.supabase.co/functions/v1/ai-error-triage',
    jsonb_build_object(
      'Authorization', 'Bearer ai-triage-cron-2026',
      'Content-Type', 'application/json'
    ),
    '{}'::jsonb
  )$$
);
