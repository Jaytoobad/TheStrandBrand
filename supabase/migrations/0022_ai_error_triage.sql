-- ============================================================================
-- AI Error Triage: adds classification and resolution tracking columns so the
-- ai-error-triage Edge Function can record its decisions. Each run scans
-- unresolved reports, classifies them, and either resolves low-priority items
-- or escalates critical ones to the admin via SMS.
-- ============================================================================

alter table public.error_reports
  add column if not exists ai_classification text check (ai_classification in ('critical', 'low_priority', 'auto_resolvable', 'unknown')),
  add column if not exists ai_resolution_note text,
  add column if not exists ai_last_checked timestamptz;

create index if not exists error_reports_ai_unresolved_idx
  on public.error_reports (last_seen desc)
  where resolved_at is null and ai_last_checked is null;

create index if not exists error_reports_ai_stale_idx
  on public.error_reports (ai_last_checked)
  where resolved_at is null;
