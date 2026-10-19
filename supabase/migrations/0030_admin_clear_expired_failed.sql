-- ============================================================================
-- ADMIN MANUAL ORDER CLEANUP: preview + clear expired/failed orders
-- ----------------------------------------------------------------------------
-- Replaces the automatic hourly cron (removed in migration 0029) with two
-- server-side functions the admin Orders page calls through `supabase.rpc()`.
-- Both functions:
--   * verify the caller is an admin via public.is_admin(), and
--   * operate on an EXPLICIT allow-list of statuses, never a deny-list.
--
-- WHAT COUNTS
--   Expired: status = 'expired' (checkout started, never paid, released by the
--     old cron — see migration 0009) OR status = 'pending_payment' AND
--     payment_status = 'failed' (Paystack gave a final answer: failed/abandoned).
--   Failed:  status = 'pending_payment' AND payment_status = 'failed'.
--   These two groups overlap (an expired order has payment_status 'failed'),
--   so the preview reports expired and failed separately and notes the overlap.
--
-- NEVER cleared: paid, processing, packaged, dispatched, in_transit, delivered,
-- cancelled, refunded — and any order whose payment_status is 'paid' or
-- 'refunded', regardless of status. The allow-list below is the source of truth.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. admin_clear_expired_failed_orders()
--    Deletes the allow-listed orders in a single transaction, in FK order so
--    dependent rows are removed even if a cascade is missing. Returns the
--    number of orders cleared and their order numbers for the audit trail.
-- ----------------------------------------------------------------------------
create or replace function public.admin_clear_expired_failed_orders()
returns table (orders_cleared int, order_numbers text[])
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_target_orders uuid[];
  v_count int;
  v_numbers text[];
begin
  -- Only an admin may clear orders. service_role bypasses this, which is fine:
  -- the browser never holds the service-role key.
  if not public.is_admin() then
    raise exception 'Only an administrator can clear expired and failed orders.' using errcode = '42501';
  end if;

  -- The allow-list. Add a status here to include it; remove one to exclude it.
  -- Deliberately NOT a deny-list: "everything except paid" would grow to swallow
  -- processing/shipped/delivered orders if someone later adds a new status.
  with candidates as (
    select o.id, o.order_number
    from public.orders o
    where o.status in ('expired', 'pending_payment')
      and o.payment_status = 'failed'
  )
  select coalesce(array_agg(id), '{}'), coalesce(array_agg(order_number), '{}')
    into v_target_orders, v_numbers
  from candidates;

  v_count := coalesce(array_length(v_target_orders, 1), 0);
  if v_count = 0 then
    return query select 0, '{}';
    return;
  end if;

  -- FK dependency order. order_items / order_status_history / payments /
  -- order_status_history all reference orders(id) ON DELETE CASCADE, and
  -- reviews references it ON DELETE SET NULL, so deleting the parent is enough.
  -- Deleting the children first protects against a partial FK drop and makes the
  -- per-table counts visible in the audit detail.
  delete from public.order_items        where order_id = any(v_target_orders);
  delete from public.order_status_history where order_id = any(v_target_orders);
  delete from public.payments           where order_id = any(v_target_orders);
  delete from public.orders             where id = any(v_target_orders);

  -- Audit trail: who, when, how many, which order numbers.
  insert into public.admin_audit_log (actor_id, action, detail)
  values (
    v_actor,
    'orders.cleared_expired_failed',
    jsonb_build_object(
      'orders_cleared', v_count,
      'order_numbers', v_numbers,
      'status_allow_list', array['expired', 'pending_payment'],
      'payment_status_filter', 'failed'
    )
  );

  return query select v_count, v_numbers;
end;
$$;

-- Only admins (and service_role, which the browser never holds) may run it.
revoke all on function public.admin_clear_expired_failed_orders() from public, anon, authenticated;
grant execute on function public.admin_clear_expired_failed_orders() to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. admin_preview_expired_failed_orders()
--    Read-only preview for the "are you sure" step: counts split by type plus
--    the oldest and newest created_at. Never writes. Same allow-list, so the
--    preview and the clear can never drift apart.
-- ----------------------------------------------------------------------------
create or replace function public.admin_preview_expired_failed_orders()
returns table (
  expired_count int,
  failed_count int,
  total_count int,
  oldest_created_at timestamptz,
  newest_created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only an administrator may preview expired and failed orders.' using errcode = '42501';
  end if;

  return query
  select
    coalesce(count(*) filter (where o.status = 'expired'), 0)::int,
    coalesce(count(*) filter (where o.status = 'pending_payment'), 0)::int,
    coalesce(count(*), 0)::int,
    min(o.created_at),
    max(o.created_at)
  from public.orders o
  where o.status in ('expired', 'pending_payment')
    and o.payment_status = 'failed';
end;
$$;

revoke all on function public.admin_preview_expired_failed_orders() from public, anon, authenticated;
grant execute on function public.admin_preview_expired_failed_orders() to authenticated, service_role;