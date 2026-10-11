-- Site Reliability Agent state (Phase 5a).
-- Already applied to production on 2026-10-11.
--
-- Additive only: new tables + new functions. RLS enabled on both tables with
-- ZERO policies, so anon / authenticated / public can read or write nothing.
-- The site-agent runs with the service-role key, which bypasses RLS and is
-- the only way in. No existing table, policy, or function is touched.
--
-- What lives here (moved off the local JSON state file):
--   site_agent_kv          -> failure counts, daily counters (SMS/AI),
--                             rollback cooldown list, last cleanup stamp
--   site_agent_incidents   -> one row per incident: status, smsSent flags
--                             (admin/customer down/fixed), fix attempts, analysis
--
-- Both tables carry a `version` column for optimistic locking: a writer must
-- pass the version it last read; a stale write raises an exception instead of
-- silently clobbering a concurrent writer.
--
-- APPLIED BY THE OWNER ONLY (NEEDS OWNER):
--   supabase db push
-- or paste this file into the Supabase SQL editor. Nothing in the repo
-- applies it automatically.
-- ----------------------------------------------------------------------------

create table if not exists public.site_agent_kv (
  key text primary key,
  value jsonb not null,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

create table if not exists public.site_agent_incidents (
  id text primary key,
  data jsonb not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.site_agent_kv enable row level security;
alter table public.site_agent_incidents enable row level security;

-- Belt and braces: even if RLS were ever misconfigured, these revokes mean
-- the roles the website uses have no grant on the agent's tables at all.
revoke all on public.site_agent_kv from public, anon, authenticated;
revoke all on public.site_agent_incidents from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Optimistic-locked writers (service_role only).
-- Both raise 'agent_state_conflict' when the caller's expected version is
-- stale, so the agent can reload and retry instead of losing a write.
-- ----------------------------------------------------------------------------

create or replace function public.site_agent_upsert_kv(
  p_key text,
  p_value jsonb,
  p_expected_version integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version integer;
begin
  update public.site_agent_kv
     set value = p_value,
         version = version + 1,
         updated_at = now()
   where key = p_key
     and version = p_expected_version
   returning version into v_version;

  if found then
    return v_version;
  end if;

  -- No row matched: either it does not exist yet, or the version is stale.
  if p_expected_version = 0
     and not exists (select 1 from public.site_agent_kv where key = p_key)
  then
    insert into public.site_agent_kv (key, value)
    values (p_key, p_value)
    returning version into v_version;
    return v_version;
  end if;

  raise exception 'agent_state_conflict kv %', p_key
    using errcode = 'P0001';
end;
$$;

create or replace function public.site_agent_update_incident(
  p_id text,
  p_data jsonb,
  p_expected_version integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version integer;
begin
  update public.site_agent_incidents
     set data = p_data,
         version = version + 1,
         updated_at = now()
   where id = p_id
     and version = p_expected_version
   returning version into v_version;

  if found then
    return v_version;
  end if;

  raise exception 'agent_state_conflict incident %', p_id
    using errcode = 'P0001';
end;
$$;

revoke all on function public.site_agent_upsert_kv(text, jsonb, integer)
  from public, anon, authenticated;
revoke all on function public.site_agent_update_incident(text, jsonb, integer)
  from public, anon, authenticated;
grant execute on function public.site_agent_upsert_kv(text, jsonb, integer)
  to service_role;
grant execute on function public.site_agent_update_incident(text, jsonb, integer)
  to service_role;

comment on table public.site_agent_kv is
  'Site Reliability Agent key/value state (failure counts, daily counters, rollback cooldowns). Service-role only.';
comment on table public.site_agent_incidents is
  'Site Reliability Agent incidents, including SMS-sent flags and fix attempts. Service-role only.';
