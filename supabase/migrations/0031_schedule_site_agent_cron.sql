-- ============================================================================
-- Schedule the site reliability agent to run every 30 minutes.
--
-- WHY THIS EXISTS
-- The agent runs in GitHub Actions, but GitHub's own scheduler is not
-- reliable for this repository: the workflow's `*/5` cron lands every 2-6
-- hours instead of every 5 minutes, so a real outage can go unnoticed for
-- hours. Supabase's pg_cron is exact, so it calls the site-agent-trigger
-- Edge Function, which dispatches a repository_dispatch event that starts
-- the very same workflow (same guard, same agent, same code).
--
-- HOW OFTEN
-- Every 30 minutes = 48 runs a day. A measured agent run bills about one
-- GitHub Actions minute (0.3-0.45 min measured), so this is roughly 1,440
-- minutes a month - inside the 2,000 minutes/month a private repository
-- gets on GitHub's free plan. The workflow's own cron is kept as a coarse
-- backup; change both together if the cadence changes.
--
-- SAFE TO RE-RUN
-- cron.unschedule() is a no-op when the job is gone, and cron.schedule()
-- replaces a job with the same name. Nothing else is touched.
-- ============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Remove any prior schedule so re-running never queues duplicates.
-- Unscheduling by job id (not by name) is a no-op when the job is gone:
-- cron.unschedule('name') raises an error for an unknown job.
select cron.unschedule(jobid) from cron.job where jobname = 'site-agent-trigger';

-- The bearer token is the project's CRON_SECRET, the same value the
-- ai-error-triage function checks (see migration 0024, which uses the same
-- pattern for the same reason).
--
-- net.http_post(url, body, params, headers): the Authorization header is the
-- FOURTH argument. Passing it as the second argument sends it as the request
-- body, and the function then answers 401.
select cron.schedule(
  'site-agent-trigger',
  '*/30 * * * *',
  $$select net.http_post(
    'https://orsipouxwpxowsgzgjxf.functions.supabase.co/functions/v1/site-agent-trigger',
    '{}'::jsonb,
    '{}'::jsonb,
    jsonb_build_object(
      'Authorization', 'Bearer ai-triage-cron-2026',
      'Content-Type', 'application/json'
    )
  )$$
);
