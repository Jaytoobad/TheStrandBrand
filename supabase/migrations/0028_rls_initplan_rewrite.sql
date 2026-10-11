-- Already applied to production 2026-10-11; access rules identical, only performance.

alter policy addresses_owner on public.addresses
  using (((select auth.uid()) = user_id) or (select public.is_admin()))
  with check ((select auth.uid()) = user_id);
alter policy notifications_owner on public.notifications
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy wishlists_owner on public.wishlists
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy order_items_owner_select on public.order_items
  using ((select public.is_admin()) or exists (select 1 from public.orders o where o.id = order_items.order_id and o.user_id = (select auth.uid())));
alter policy status_history_owner_select on public.order_status_history
  using ((select public.is_admin()) or exists (select 1 from public.orders o where o.id = order_status_history.order_id and o.user_id = (select auth.uid())));
alter policy orders_owner_select on public.orders
  using (((select auth.uid()) = user_id) or (select public.is_admin()));
alter policy profiles_select_own on public.profiles
  using (((select auth.uid()) = id) or (select public.is_admin()));
alter policy profiles_update_own on public.profiles
  using ((select auth.uid()) = id)
  with check (((select auth.uid()) = id) and (role = (select p.role from public.profiles p where p.id = (select auth.uid()))));
alter policy reviews_public_read on public.reviews
  using ((is_approved and not is_hidden) or ((select auth.uid()) = user_id) or (select public.is_admin()));
alter policy reviews_admin_delete on public.reviews
  using ((select public.is_admin()) or ((select auth.uid()) = user_id));