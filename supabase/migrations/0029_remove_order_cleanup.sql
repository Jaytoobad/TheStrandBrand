-- ============================================================================
-- REMOVE THE AUTOMATIC ORDER-CLEANUP CRON
-- (replaced by a manual "Clear Expired & Failed Orders" button on the admin
-- Orders page — see migration 0030_admin_clear_expired_failed.sql)
-- ----------------------------------------------------------------------------
-- Migration 0009 created `public.expire_abandoned_orders()` and scheduled it
-- hourly via pg_cron as the job "expire-abandoned-orders". That job never
-- deleted a single row — it only flipped unpaid `pending_payment` orders to
-- status `expired` (and payment_status `failed`) once they were 3 days old.
--
-- The owner wants order cleanup to be a manual, auditable action rather than a
-- silent background job, so the job and the function it ran are removed here.
-- Orders that were already marked `expired` keep that status; they are cleared
-- by the new manual button when the owner chooses.
--
-- The `prune-expired` pg_cron job (also created by migration 0009) calls
-- public.prune_rate_limit_counters(), which has nothing to do with orders. It
-- is deliberately LEFT IN PLACE — only the order-expiry job is removed.
--
-- Safe to re-run: cron.unschedule() is a no-op when the job is already gone,
-- and `drop function ... if exists` is a no-op when the function is already
-- gone. Nothing here renames or alters surviving objects.
-- ============================================================================

-- 1. Unschedule the hourly "expire-abandoned-orders" job.
--    cron.unschedule() returns normally whether or not the job exists.
select cron.unschedule('expire-abandoned-orders');

-- 2. Drop the function that job called. IF EXISTS keeps this re-runnable.
--    The single `interval` argument matches the function's only parameter.
drop function if exists public.expire_abandoned_orders(interval);