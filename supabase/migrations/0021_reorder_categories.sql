-- ============================================================================
-- Reorder categories: assigns fresh sort_order values 0..N based on the order
-- of UUIDs passed in. Called from the admin panel when the owner reorders
-- categories via the move-up / move-down buttons.
-- ============================================================================

create or replace function public.reorder_categories(p_ordered_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  cat_id uuid;
  i int := 0;
begin
  foreach cat_id in array p_ordered_ids
  loop
    update public.categories
      set sort_order = i,
          updated_at = now()
    where id = cat_id;
    i := i + 1;
  end loop;
end;
$$;

revoke all on function public.reorder_categories(uuid[]) from public, anon, authenticated;
grant execute on function public.reorder_categories(uuid[]) to service_role;
