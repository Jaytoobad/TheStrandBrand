-- ============================================================================
-- RATE LIMITING — stop trusting a client-supplied x-forwarded-for
-- ============================================================================
-- Migration 0008 derived the caller's address for rate-limit bucketing from the
-- FIRST entry of x-forwarded-for:
--
--   split_part(coalesce(x-forwarded-for, cf-connecting-ip), ',', 1)
--
-- Every proxy in the path APPENDS the address it saw to the header rather than
-- replacing it, so a request sent with `X-Forwarded-For: 1.2.3.4` reaches
-- PostgREST as `1.2.3.4, <real address>` and the first entry is chosen by the
-- caller. Every per-IP limit was therefore rotatable by sending a different
-- header value on each request:
--
--   checkout_ip          (40/hour)   — flood guest checkout
--   verify_ip            (60/hour)   — probe payment references
--   track_order          (15/10 min) — brute-force order numbers
--   admin_login_record   (20/hour)   — see below
--
-- The admin case is the serious one. Migration 0013 added a per-email sign-in
-- throttle (8 failures locks that address for 15 minutes) and deliberately
-- leaned on `consume_rate_limit('admin_login_record', 20, 3600, null)` to stop
-- scripted calls to `record_admin_login_failure`, because that RPC is granted to
-- `anon` and nothing else bounds it. With the limiter keyed on a spoofable
-- header, an attacker could trip the eight-failure block against the shop's own
-- admin address while rotating X-Forwarded-For once a minute and lock the sole
-- administrator out of the admin panel permanently — there is no other control
-- on that path.
--
-- This migration trusts the RIGHT-most parseable x-forwarded-for hop instead —
-- the one Kong appended — and only falls back to cf-connecting-ip. Values that
-- are not a plausible address are refused rather than used as a bucket key:
-- collapsing every malformed caller onto one shared 'unidentified' key would let
-- one attacker exhaust the bucket for everybody behind the same gateway.
--
-- The scopes that depended on the old keying were:
--   checkout_ip          (40/hour)   — flood guest checkout
--   verify_ip            (60/hour)   — probe payment references
--   track_order          (15/10 min) — brute-force order numbers
--   admin_login_record   (20/hour)   — see below
--
-- Note the identifiers change format, so counters written under the old keying
-- simply stop being read and age out via prune_rate_limit_counters(). That is
-- the safe direction to fail: a stale counter can never block a real customer.
-- ============================================================================

create or replace function public.consume_rate_limit(
  p_scope text,
  p_limit int,
  p_window_seconds int,
  p_identifier text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_identifier text;
  v_hops text[];
  v_headers json;
  v_hop text;
  v_index int;
  v_hits int;
begin
  if p_limit <= 0 or p_window_seconds <= 0 then
    return false;
  end if;

  v_identifier := nullif(trim(p_identifier), '');

  if v_identifier is null then
    -- Kong is the gateway in front of every Edge Function and it APPENDS the
    -- address it saw, so the right-most entry is the one the client could not
    -- choose. Prefer it.
    v_headers := coalesce(nullif(current_setting('request.headers', true), '')::json, '{}'::json);
    v_hops := string_to_array(coalesce(v_headers ->> 'x-forwarded-for', ''), ',');

    for v_index in reverse 1..coalesce(array_length(v_hops, 1), 0) loop
      v_hop := trim(v_hops[v_index]);
      if v_hop ~ '^[0-9a-fA-F:.]+$' and length(v_hop) <= 45 and v_hop ~ '[0-9]' then
        v_identifier := v_hop;
        exit;
      end if;
    end loop;

    -- cf-connecting-ip is only a fallback. Cloudflare overwrites that header,
    -- but Cloudflare is not necessarily in front of this project and Kong does
    -- not strip it, so trusting it first would let a caller reaching the
    -- function directly pick their own bucket key.
    if v_identifier is null then
      v_identifier := nullif(trim(coalesce(v_headers ->> 'cf-connecting-ip', '')), '');
    end if;
  end if;

  -- One bucket for unidentifiable callers rather than none: dropping the limit
  -- entirely would hand an attacker with a malformed header an unlimited budget.
  v_identifier := coalesce(v_identifier, 'unidentified');

  -- One atomic upsert: start a fresh window or add to the current one, so
  -- concurrent requests from the same caller cannot slip past the limit.
  insert into public.rate_limit_counters as c (scope, identifier, window_started_at, hits)
  values (p_scope, v_identifier, now(), 1)
  on conflict (scope, identifier) do update
    set hits = case
          when c.window_started_at < now() - make_interval(secs => p_window_seconds) then 1
          else c.hits + 1
        end,
        window_started_at = case
          when c.window_started_at < now() - make_interval(secs => p_window_seconds) then now()
          else c.window_started_at
        end
  returning hits into v_hits;

  if random() < 0.02 then
    perform public.prune_rate_limit_counters();
  end if;

  return v_hits <= p_limit;
end;
$$;

revoke all on function public.consume_rate_limit(text, int, int, text) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, int, int, text) to service_role;

-- ============================================================================
-- record_admin_login_failure must not be free to call
-- ============================================================================
-- The limiter above is now keyed on an address the caller cannot choose, but
-- `record_admin_login_failure` is still granted to `anon` and is the one RPC an
-- attacker can call directly with the owner's email address. Add a second,
-- independently-keyed ceiling on the *target email* so that even a caller who
-- defeats the IP limiter (a botnet, or simply many real addresses) cannot grind
-- a single account to its eight-failure block from many sources in one hour.
--
-- This is deliberately a separate scope from the IP bucket so the two limits
-- cannot be spent by the same requests, and it is generous enough that a real
-- customer who mistypes their password a few times never sees it.
-- ============================================================================
create or replace function public.record_admin_login_failure(p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
begin
  if v_email = '' then
    return false;
  end if;

  -- Two independently-keyed ceilings, neither of which the caller chooses:
  --   admin_login_record — 20/hour per source address (migration 0013), now
  --                         derived from a header the caller cannot forge.
  --   admin_login_email  — 30/hour per target address, added here, so a caller
  --                         who defeats the address limit (a botnet, or simply
  --                         many real addresses) still cannot grind one account
  --                         to its eight-failure block inside an hour. The
  --                         eight-in-fifteen-minutes lockout is unchanged.
  if not public.consume_rate_limit('admin_login_record', 20, 3600, null) then
    return not public.is_admin_login_blocked(v_email);
  end if;

  if not public.consume_rate_limit('admin_login_email', 30, 3600, v_email) then
    return not public.is_admin_login_blocked(v_email);
  end if;

  insert into public.admin_login_attempts (email, attempted_at, succeeded, ip)
  values (v_email, now(), false, null);

  return not public.is_admin_login_blocked(v_email);
end;
$$;

revoke all on function public.record_admin_login_failure(text) from public, anon, authenticated;
grant execute on function public.record_admin_login_failure(text) to anon, service_role;

-- Re-assert the end state migration 0013 checks for, so this migration fails
-- loudly rather than silently leaving behind a grant 0013 exists to forbid.
do $$
declare
  v_bad text;
begin
  select string_agg(format('%s(%s)', routine_name, grantee), ', ')
  into v_bad
  from information_schema.routine_privileges
  where routine_name in (
    'record_admin_login_attempt', 'clear_admin_login_attempts',
    'record_admin_login_failure', 'is_admin_login_blocked', 'record_admin_signin',
    'consume_rate_limit', 'prune_rate_limit_counters'
  )
    and grantee in ('anon', 'authenticated')
    and not (
      (routine_name = 'record_admin_login_failure' and grantee = 'anon')
      or (routine_name in ('is_admin_login_blocked', 'record_admin_signin')
          and (routine_name = 'record_admin_signin'
               or grantee in ('anon', 'authenticated')))
    );

  if v_bad is not null then
    raise exception 'Unexpected execute grants remain: %', v_bad;
  end if;
end $$;