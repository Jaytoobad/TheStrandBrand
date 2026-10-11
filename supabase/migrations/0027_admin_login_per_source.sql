-- ============================================================================
-- ADMIN LOGIN LOCKOUT — per email + caller source address.
--
-- Already applied to production on 2026-10-11. This file records the
-- applied state so the repo matches the database. Nothing in the repo
-- applies it; re-running is a no-op (all statements are idempotent).
--
-- Why: `record_admin_login_failure` is callable by anon, so a stranger
-- could lock the admin out by recording 8 failures for the admin email.
-- The block is now per email + caller address: a failure only counts
-- towards the lockout when it came from the same source address that
-- is asking. The source key is the right-most plausible x-forwarded-for
-- hop (appended by Kong, so the client could not choose it) — the same
-- parsing as consume_rate_limit in migration 0018.
--
-- Additive only: add column if not exists, create index if not exists,
-- create or replace function. Rows written before this migration keep
-- source = NULL and no longer count towards a block — the same safe
-- direction as 0018: a stale counter can never lock anyone out.
-- ============================================================================

alter table public.admin_login_attempts
  add column if not exists source text;

create index if not exists admin_login_attempts_source_idx
  on public.admin_login_attempts (email, source, attempted_at desc);

-- Caller's source address: the right-most plausible x-forwarded-for
-- hop, else cf-connecting-ip, else 'unidentified'. Internal helper —
-- revoked from the roles the website uses; the SECURITY DEFINER
-- functions below run as the owner and may still call it.
create or replace function public.request_source_key()
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_headers json;
  v_hops text[];
  v_hop text;
  v_index int;
  v_source text;
begin
  v_headers := coalesce(nullif(current_setting('request.headers', true), '')::json, '{}'::json);
  v_hops := string_to_array(coalesce(v_headers ->> 'x-forwarded-for', ''), ',');

  for v_index in reverse 1..coalesce(array_length(v_hops, 1), 0) loop
    v_hop := trim(v_hops[v_index]);
    if v_hop ~ '^[0-9a-fA-F:.]+$' and length(v_hop) <= 45 and v_hop ~ '[0-9]' then
      v_source := v_hop;
      exit;
    end if;
  end loop;

  if v_source is null then
    v_source := nullif(trim(coalesce(v_headers ->> 'cf-connecting-ip', '')), '');
  end if;

  return coalesce(v_source, 'unidentified');
end;
$$;

revoke all on function public.request_source_key() from public, anon, authenticated;

-- The block is now per email + caller address: a stranger recording
-- failures for the admin email from their own address no longer locks
-- the admin out. Grants unchanged from migration 0013.
create or replace function public.is_admin_login_blocked(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (
    select count(*)
    from public.admin_login_attempts
    where email = lower(trim(coalesce(p_email, '')))
      and source = public.request_source_key()
      and succeeded = false
      and attempted_at > now() - interval '15 minutes'
  ) >= 8;
$$;

revoke all on function public.is_admin_login_blocked(text) from public, anon, authenticated;
grant execute on function public.is_admin_login_blocked(text) to anon, authenticated, service_role;

-- Same as migration 0018 (both rate-limit ceilings retained), but each
-- recorded failure now also stores the caller's source address, which
-- is what is_admin_login_blocked matches on. Grants unchanged.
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

  if not public.consume_rate_limit('admin_login_record', 20, 3600, null) then
    return not public.is_admin_login_blocked(v_email);
  end if;

  if not public.consume_rate_limit('admin_login_email', 30, 3600, v_email) then
    return not public.is_admin_login_blocked(v_email);
  end if;

  insert into public.admin_login_attempts (email, attempted_at, succeeded, ip, source)
  values (v_email, now(), false, null, public.request_source_key());

  return not public.is_admin_login_blocked(v_email);
end;
$$;

revoke all on function public.record_admin_login_failure(text) from public, anon, authenticated;
grant execute on function public.record_admin_login_failure(text) to anon, service_role;
