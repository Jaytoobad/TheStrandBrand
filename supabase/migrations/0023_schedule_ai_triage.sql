-- ============================================================================
-- Schedule the AI Error Triage Edge Function to run every 15 minutes.
--
-- pg_cron calls the function via HTTP (pg_net). The CRON_SECRET environment
-- variable protects the endpoint from unauthorised calls.
-- ============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Remove any prior schedule so re-running never queues duplicates.
select cron.unschedule(jobid) from cron.job where jobname = 'ai-error-triage';

-- Every 15 minutes. The hardcoded URL is project-specific by design; each fork
-- of the repo has a different project_ref. The CRON_SECRET matches the value
-- set in Edge Function secrets via the CLI or Dashboard.
insert into cron.job (jobname, schedule, command)
values (
  'ai-error-triage',
  '*/15 * * * *',
  $$select net.http_post(
    'https://orsipouxwpxowsgzgjxf.functions.supabase.co/functions/v1/ai-error-triage',
    jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.supabase_cron_secret'),
      'Content-Type', 'application/json'
    ),
    '{}'::jsonb
  )$$
);
