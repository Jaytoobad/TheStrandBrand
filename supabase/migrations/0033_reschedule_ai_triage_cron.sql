-- ============================================================================
-- RESCHEDULE AI ERROR TRIAGE CRON JOB
--
-- Migration 0024 created this job, but it is no longer present in cron.job
-- (see docs/PROGRESS.md). This migration recreates it using cron.schedule().
-- The function requires CRON_SECRET=ai-triage-cron-2026 as a Supabase secret.
-- ============================================================================
select cron.unschedule(jobid) from cron.job where jobname = 'ai-error-triage';

select cron.schedule(
  'ai-error-triage',
  '*/15 * * * *',
  $$ select net.http_post(
       url := 'https://orsipouxwpxowsgzgjxf.functions.supabase.co/functions/v1/ai-error-triage',
       headers := '{"Content-Type": "application/json", "Authorization": "Bearer ai-triage-cron-2026"}'::jsonb,
       body := '{}'::jsonb
     ) as request_id; $$
);
