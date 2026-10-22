-- ============================================================================
-- REVIEW GATING
--
-- One review per customer per product, every new review waiting for an admin,
-- and a verified purchase mark computed from the customer's own orders.
--
-- What is wrong today (migrations 0001, 0003, 0005, 0013):
--
--  1. reviews_owner_insert (0005) makes a DELIVERED order compulsory and ties
--     the review to that one order. A customer who has paid for a wig but has
--     not been "delivered" it yet cannot review it at all, and the same
--     customer can write a second review for the same product from a second
--     order, because 0003's unique index is on (order_id, product_id,
--     user_id) and order_id is part of it.
--  2. There is no length limit on the comment, and no status column, so
--     "waiting for approval" is only implied by is_approved = false.
--  3. Nothing records whether the reviewer bought the product. The storefront
--     calls every review a "Verified Customer" whatever the order history
--     says (src/pages/Reviews.jsx).
--
-- What this migration does:
--
--  1. review_status with 'pending' as the default, so a new review waits for
--     an admin, and the moderation trigger keeps review_status and
--     is_approved in step.
--  2. One review per customer per product. The customer is asked to edit
--     their review instead of writing a second one.
--  3. is_verified_purchase, computed by the database from the customer's own
--     paid orders. A purchase is NOT required to leave a review: the flag
--     marks the reviews that come from a real purchase, it does not gate
--     them.
--  4. A CHECK on the comment length, and the same length enforced on new
--     writes by the insert policy, which leaves any short legacy review
--     alone instead of blocking the migration.
--  5. An update policy for the owner, so a customer can edit their own
--     review. The moderation trigger sends an edited review back to
--     'pending', so an edit cannot slip past approval.
--
-- Nothing here deletes, hides or rewrites an existing review. If the
-- one-review-per-product rule cannot hold on the data that is already
-- there, the migration stops and names the rows that are in the way.
--
-- Apply with:  supabase db push
-- ============================================================================

-- ============================================================================
-- 1. review_status
-- ============================================================================
-- 'pending' is the state a new review lands in. The existing reviews are
-- carried over from is_approved, so approving something today does not
-- silently put it back in the queue.
alter table public.reviews add column if not exists review_status text;

update public.reviews set review_status = 'approved' where is_approved and review_status is null;
update public.reviews set review_status = 'pending'  where review_status is null;

alter table public.reviews alter column review_status set default 'pending';
alter table public.reviews alter column review_status set not null;

alter table public.reviews drop constraint if exists reviews_review_status_check;
alter table public.reviews add constraint reviews_review_status_check
  check (review_status in ('pending', 'approved', 'rejected'));

-- ============================================================================
-- 2. is_verified_purchase
-- ============================================================================
-- The flag is worked out by the database from the customer's own orders. It
-- is never taken from the client: PostgREST would happily accept
-- is_verified_purchase = true from a modified browser.
--
-- The order statuses below are the ones where the customer has paid. A
-- review written before the parcel arrives is still from a real purchase.
alter table public.reviews add column if not exists is_verified_purchase boolean not null default false;

create or replace function public.review_verified_purchase_flag()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.is_verified_purchase := exists (
    select 1
    from public.orders o
    join public.order_items oi on oi.order_id = o.id
    where o.user_id = new.user_id
      and oi.product_id = new.product_id
      and o.payment_status = 'paid'
      and o.status in ('paid','processing','packaged','dispatched','in_transit','delivered')
  );
  return new;
end;
$$;

revoke all on function public.review_verified_purchase_flag() from public, anon, authenticated;

drop trigger if exists reviews_verified_purchase_flag on public.reviews;
create trigger reviews_verified_purchase_flag
  before insert or update on public.reviews
  for each row
  execute function public.review_verified_purchase_flag();

-- ============================================================================
-- 3. The moderation guard, extended
-- ============================================================================
-- 0013 stopped a customer approving their own review. This version also
-- stops them moving a review to another product or another account, and it
-- sends an edited review back to the queue.
--
-- The two columns that say the same thing (review_status and is_approved)
-- are kept in step whichever one the admin changed, so the admin page keeps
-- working by setting is_approved on its own.
create or replace function public.review_moderation_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    -- Only an admin can publish a review, and only an admin can hide one.
    new.is_approved := false;
    new.is_hidden := false;
    new.review_status := 'pending';
    if tg_op = 'UPDATE' then
      -- A review stays with the product and the customer it was written for.
      new.user_id := old.user_id;
      new.product_id := old.product_id;
      new.created_at := old.created_at;
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.review_status := case when new.is_approved then 'approved' else 'pending' end;
  elsif new.review_status is distinct from old.review_status then
    new.is_approved := (new.review_status = 'approved');
  elsif new.is_approved is distinct from old.is_approved then
    new.review_status := case when new.is_approved then 'approved' else 'pending' end;
  end if;
  return new;
end;
$$;

revoke all on function public.review_moderation_guard() from public, anon, authenticated;

drop trigger if exists reviews_moderation_guard on public.reviews;
create trigger reviews_moderation_guard
  before insert or update on public.reviews
  for each row
  execute function public.review_moderation_guard();

-- ============================================================================
-- 4. One review per customer per product
-- ============================================================================
-- Stop before touching the data if the rule cannot hold. The old rules let a
-- customer review the same product twice, once per order, and this index
-- would fail on those rows. Nothing is deleted here: the rows are named so
-- they can be merged by hand (the customer keeps the newest one).
do $$
declare
  v_duplicates text;
begin
  select string_agg(
           r.user_id::text || ' / ' || r.product_id::text || ' (' || r.review_count::text || ' reviews)',
           ', '
         )
    into v_duplicates
  from (
    select user_id, product_id, count(*) as review_count
    from public.reviews
    group by user_id, product_id
    having count(*) > 1
  ) r;

  if v_duplicates is not null then
    raise exception
      'Cannot add the one-review-per-product rule. These customers already have more than one review for the same product: %',
      v_duplicates;
  end if;
end $$;

create unique index if not exists reviews_user_product_unique
  on public.reviews (user_id, product_id);

-- 0003's index (order_id, product_id, user_id) is left in place. It is now
-- covered by the wider index above, but dropping it is not worth the risk.

-- ============================================================================
-- 5. How long a review may be
-- ============================================================================
-- The comment is the customer's own words, so it is capped. The minimum
-- length is enforced on new writes by the insert policy below, which keeps
-- any short legacy review from blocking this migration.
alter table public.reviews drop constraint if exists reviews_comment_length_check;
alter table public.reviews add constraint reviews_comment_length_check
  check (comment is null or char_length(comment) <= 1000);

-- ============================================================================
-- 6. The policies
-- ============================================================================
-- A customer may write a review for themselves, and nobody else may write
-- one for them. Buying the product is not required: the is_verified_purchase
-- flag marks the reviews that come from a real purchase instead of gating
-- them.
--
-- The comment has to be long enough to say something and short enough to
-- read. This is checked here rather than only by the browser, because the
-- browser is not the thing that has to be believed.
drop policy if exists reviews_owner_insert on public.reviews;

create policy reviews_owner_insert on public.reviews
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and comment is not null
    and char_length(btrim(comment)) between 10 and 1000
  );

-- A customer may edit their own review. The moderation trigger puts an
-- edited review back in the queue, so an edit still has to be approved
-- before it is published.
drop policy if exists reviews_owner_update on public.reviews;

create policy reviews_owner_update on public.reviews
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant insert, update on public.reviews to authenticated;

-- ============================================================================
-- 7. Confirm the intended end state
-- ============================================================================
do $$
declare
  v_missing text;
begin
  select string_agg(what, ', ') into v_missing
  from (
    select 'reviews.review_status column' as what
      where not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'reviews' and column_name = 'review_status'
      )
    union all
    select 'reviews.is_verified_purchase column'
      where not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'reviews' and column_name = 'is_verified_purchase'
      )
    union all
    select 'reviews_user_product_unique index'
      where not exists (
        select 1 from pg_indexes
        where schemaname = 'public' and indexname = 'reviews_user_product_unique'
      )
    union all
    select 'reviews_comment_length_check constraint'
      where not exists (
        select 1 from pg_constraint where conname = 'reviews_comment_length_check'
      )
    union all
    select 'reviews_owner_insert policy'
      where not exists (
        select 1 from pg_policies
        where schemaname = 'public' and tablename = 'reviews' and policyname = 'reviews_owner_insert'
      )
    union all
    select 'reviews_owner_update policy'
      where not exists (
        select 1 from pg_policies
        where schemaname = 'public' and tablename = 'reviews' and policyname = 'reviews_owner_update'
      )
    union all
    select 'reviews_moderation_guard trigger'
      where not exists (
        select 1 from pg_trigger where not tgisinternal and tgname = 'reviews_moderation_guard'
      )
    union all
    select 'reviews_verified_purchase_flag trigger'
      where not exists (
        select 1 from pg_trigger where not tgisinternal and tgname = 'reviews_verified_purchase_flag'
      )
  ) missing;

  if v_missing is not null then
    raise exception 'Review gating did not reach the intended end state: %', v_missing;
  end if;
end $$;
