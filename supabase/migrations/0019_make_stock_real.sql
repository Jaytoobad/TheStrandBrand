-- ============================================================================
-- MAKE STOCK REAL — stop defaulting every product to made-to-order
-- ============================================================================
-- `allow_preorder` was introduced in 0002 as `not null default true`, and the
-- admin product form hard-coded the same default. That made it true for every
-- product in the shop, including the two seeded in 0001 with real stock (12 and
-- 8 units).
--
-- The consequences were silent, because `allow_preorder` switches off BOTH
-- halves of the stock system:
--
--   initialize-payment  — `(!product.allow_preorder && quantity > availableStock)`
--                         so the stock ceiling was never enforced at checkout.
--   fulfil-payment      — `if (item.products?.allow_preorder) continue;`
--                         so stock was never decremented when an order was paid.
--
-- A length advertised as "3 in stock" could therefore be sold three hundred
-- times. Nothing was oversold in the database sense — `decrement_stock` and the
-- `stock >= 0` constraints are intact — but the numbers the shop published were
-- fiction, and the inventory and low-stock screens that a merchant relies on to
-- restock were suppressed by their own `allow_preorder = false` filter.
--
-- The fix has to distinguish two very different situations:
--
--   1. A product that TRACKS stock. Its stock number is real and the shop
--      advertises it, so `allow_preorder` must be false for stock to mean
--      anything. That covers a sold-by-length product (the product row carries
--      stock 0 by design and the real counts live on each length in
--      product_variants) and any ordinary product with stock on hand.
--
--   2. A product that is genuinely MADE TO ORDER. These carry stock 0, are not
--      sold by length, and are legitimately orderable at any time. Flipping
--      these to stock-tracked would block them from being bought at all until a
--      stock number was typed in, which would be a regression rather than a
--      fix. They are deliberately left alone.
--
-- Any product left as made-to-order is listed in the verification query at the
-- bottom so the owner can review them by hand — those are the only ones whose
-- "in stock" number now needs to be interpreted as "made to order".
-- ============================================================================

-- 1. Stock-tracking products stop being treated as made-to-order.
with flipped as (
  update public.products p
     set allow_preorder = false
   where p.allow_preorder is true
     and (
       -- Sold by length: the product row holds no stock of its own, so this is
       -- the only way to reach products whose lengths carry the real counts.
       exists (
         select 1
           from public.categories c
          where c.id = p.category_id
            and c.sold_by_inches
       )
       -- Ordinary product with units actually on hand.
       or p.stock > 0
     )
  returning p.id
)
select 'allow_preorder -> false' as change, count(*) as products from flipped;

-- 2. New products default to stock-tracked, matching case 1. Without this the
--    next product created through the admin form is born made-to-order again
--    and the whole problem returns.
alter table public.products
  alter column allow_preorder set default false;

-- ============================================================================
-- Confirm the intended end state, or fail the migration.
-- ============================================================================
do $$
declare
  v_untracked int;
begin
  -- Nothing that advertises a stock number may still be treated as made to
  -- order. This is the invariant the two updates above establish; if it does not
  -- hold, the stock numbers on those products are still fiction.
  if exists (
    select 1
      from public.products p
     where p.allow_preorder is true
       and (
         p.stock > 0
         or exists (
           select 1
             from public.categories c
            where c.id = p.category_id
              and c.sold_by_inches
         )
       )
  ) then
    raise exception 'A product that tracks stock is still flagged allow_preorder';
  end if;

  -- The column must still be NOT NULL: the admin form and the Edge Functions
  -- both branch on it, and a NULL would be read as false and silently re-enable
  -- the stock ceiling for a product meant to be made to order.
  if exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'products'
       and column_name = 'allow_preorder'
       and is_nullable = 'YES'
  ) then
    raise exception 'products.allow_preorder must remain NOT NULL';
  end if;

  select count(*) into v_untracked
    from public.products p
   where p.allow_preorder is true;

  raise notice 'Products still made-to-order (review these by hand): %', v_untracked;
end $$;