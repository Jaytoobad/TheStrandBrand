-- ============================================================================
-- Reorder categories: assigns fresh sort_order values 0..N based on the order
-- of UUIDs passed in. Called from the admin panel when the owner drags
-- categories into a new sequence.
-- ============================================================================

create or replace function public.reorder_categories(p_ordered_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  i int := 0;
begin
  foreach p_ordered_ids[i]
  loop
    update public.categories
      set sort_order = i,
          updated_at = now()
    where id = p_ordered_ids[i];
    i := i + 1;
  end loop;
end;
$$;

revoke all on function public.reorder_categories(uuid[]) from public, anon, authenticated;
grant execute on function public.reorder_categories(uuid[]) to service_role;
