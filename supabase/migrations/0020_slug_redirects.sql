-- ============================================================================
-- SLUG REDIRECTS — keep product and category links alive when a slug changes
-- ============================================================================
-- `slug` is generated from the name on every save (AdminProductForm sends
-- `slug: slugify(form.name)` whether creating or editing), so renaming a product
-- has always silently changed its public URL from /product/<old> to
-- /product/<new>. Any link already shared — a WhatsApp message, an Instagram
-- bio, a customer's bookmark, a search result — became a 404 the moment the name
-- was edited, and nothing recorded the old value.
--
-- That matters more once slugs are cleaned up in bulk. Renaming "Champagne-Blonde
-- Fringe Unit 30”" changes a URL that may already be circulating, and a cosmetic
-- tidy-up should not be the thing that breaks a customer's link.
--
-- This records the old value whenever the slug changes and lets the storefront
-- follow it, so a stale link resolves to the current product instead of the
-- Not Found page. It fixes the underlying bug rather than the one rename.
--
-- Only reads are exposed. The table is written solely by the trigger below, which
-- runs as SECURITY DEFINER, so the storefront can resolve a redirect but cannot
-- invent one. A redirect row is not sensitive: it maps a URL that was already
-- public to the URL that replaced it.
-- ============================================================================

create table if not exists public.slug_redirects (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('product', 'category')),
  old_slug text not null,
  new_slug text not null,
  created_at timestamptz not null default now(),
  unique (kind, old_slug)
);

create index if not exists slug_redirects_lookup_idx
  on public.slug_redirects (kind, old_slug);

alter table public.slug_redirects enable row level security;

-- The storefront resolves redirects with the anonymous key. Reading is safe and
-- necessary; nothing else is granted.
create policy slug_redirects_read
  on public.slug_redirects
  for select
  to anon, authenticated
  using (true);

grant select on public.slug_redirects to anon, authenticated;

-- Records the previous slug on change. Deliberately does not fire on insert: a
-- slug that never went live cannot have been linked to, and capturing it would
-- fill the table with every product ever created.
create or replace function public.record_slug_redirect()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := case when tg_table_name = 'categories' then 'category' else 'product' end;
begin
  if new.slug is distinct from old.slug and new.slug is not null and old.slug is not null then
    -- A slug can be reused after being vacated. If the old value is currently
    -- pointing somewhere else, repoint it rather than leaving it dead.
    insert into public.slug_redirects (kind, old_slug, new_slug)
    values (v_kind, old.slug, new.slug)
    on conflict (kind, old_slug) do update
      set new_slug = excluded.new_slug,
          created_at = now();
  end if;
  return null;
end;
$$;

revoke all on function public.record_slug_redirect() from public, anon, authenticated;

drop trigger if exists products_slug_redirect on public.products;
create trigger products_slug_redirect
  after update of slug on public.products
  for each row
  execute function public.record_slug_redirect();

drop trigger if exists categories_slug_redirect on public.categories;
create trigger categories_slug_redirect
  after update of slug on public.categories
  for each row
  execute function public.record_slug_redirect();