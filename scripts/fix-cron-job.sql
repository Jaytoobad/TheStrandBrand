-- ============================================================================
-- Fix: Update the ai-error-triage cron job with correct URL.
-- The previous migration used current_setting('request_url') which doesn't exist.
-- ============================================================================

-- Delete the broken cron job
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'ai-error-triage';

-- Set a project-level GUC for the cron secret (same value as the Edge Function
-- CRON_SECRET environment variable, which is set separately via the CLI).
-- We can't set database parameters from here, so the cron job uses a literal
-- token that matches what the function expects.
-- IMPORTANT: If you change CRON_SECRET below, also update the Edge Function
-- secret with: supabase secrets set CRON_SECRET=<new-value> --project-ref ...
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'ai-error-triage'
  ) THEN
    -- Job still exists, shouldn't happen
    NULL;
  END IF;
END $$;

-- Re-create with hardcoded URL. The Authorization header uses a static bearer
-- token that matches the CRON_SECRET env var set on the Edge Function.
INSERT INTO cron.job (jobname, schedule, command)
VALUES (
  'ai-error-triage',
  '*/15 * * * *',
  $$SELECT net.http_post(
    'https://orsipouxwpxowsgzgjxf.functions.supabase.co/functions/v1/ai-error-triage',
    jsonb_build_object(
      'Authorization', 'Bearer ai-triage-cron-2026',
      'Content-Type', 'application/json'
    ),
    '{}'::jsonb
  )$$
);

-- Set the matching cron secret as a database parameter so future migrations
-- can reference it.
ALTER DATABASE postgres SET app.supabase_cron_secret TO 'ai-triage-cron-2026';
