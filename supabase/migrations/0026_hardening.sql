-- ============================================================================
-- Phase 6 hardening — indexes on unindexed foreign keys.
-- Already applied to production on 2026-10-11.
--
-- Additive only: CREATE INDEX IF NOT EXISTS. No table, policy, function
-- or existing index is touched. Safe to re-run.
--
-- Why: these FK columns are joined or filtered by the admin dashboards
-- and by cascade lookups, but have no index, so those queries seq-scan
-- the child table. Indexes are never dropped by this migration.
--
-- APPLIED BY THE OWNER ONLY (NEEDS OWNER):
--   supabase db push
-- or paste into the Supabase SQL editor. Nothing in the repo applies it.
-- ============================================================================

-- admin_accounts: who granted / who revoked access (admin Accounts UI).
create index if not exists idx_admin_accounts_granted_by
  on public.admin_accounts (granted_by);

create index if not exists idx_admin_accounts_revoked_by
  on public.admin_accounts (revoked_by);

-- admin_activity: which admin performed an action.
create index if not exists idx_admin_activity_admin_id
  on public.admin_activity (admin_id);

-- admin_audit_log: which user an action targeted.
create index if not exists idx_admin_audit_log_target_user_id
  on public.admin_audit_log (target_user_id);

-- error_reports: reports attributable to a signed-in account.
create index if not exists idx_error_reports_user_id
  on public.error_reports (user_id);

-- order_items: line items for a product / variant (inventory, admin order details).
create index if not exists idx_order_items_product_id
  on public.order_items (product_id);

create index if not exists idx_order_items_variant_id
  on public.order_items (variant_id);

-- wishlists: who wishlisted a product.
create index if not exists idx_wishlists_product_id
  on public.wishlists (product_id);
