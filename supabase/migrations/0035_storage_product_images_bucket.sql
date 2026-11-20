-- ============================================================================
-- Storage: product-images bucket with RLS policies
-- ============================================================================
-- The product-images bucket was created manually in the Supabase dashboard and
-- was never version-controlled. This migration defines it declaratively so it
-- can be recreated on any branch or environment.
--
-- Security model:
--   - Bucket is PUBLIC so customers can view product images (shop, cart, PDP).
--   - Only authenticated sessions can INSERT new objects (admin upload path).
--   - Only the object owner can UPDATE/DELETE an existing object.
--   - Service-role Edge Functions bypass RLS entirely (as today).
--
-- Idempotent: re-running is safe — the bucket insert uses ON CONFLICT and the
-- policies use IF NOT EXISTS.

-- 1. Define the bucket: public, 10 MB limit, image MIME types only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 2. Enable RLS on storage.objects (no-op if already enabled).
alter table storage.objects enable row level security;

-- 3. Public read: anyone can view product images (needed for the shop).
create policy if not exists "storage_product_images_public_read"
on storage.objects for select
using (bucket_id = 'product-images');

-- 4. Authenticated upload: any logged-in session can upload to product-images.
--    The admin UI is the only upload path in the frontend, and it is gatekept
--    by the admin route plus RLS on profiles.role.
create policy if not exists "storage_product_images_auth_insert"
on storage.objects for insert
with check (bucket_id = 'product-images' and auth.role() = 'authenticated');

-- 5. Owner-only modify: only the object owner can update or delete an object.
create policy if not exists "storage_product_images_owner_update"
on storage.objects for update
using (bucket_id = 'product-images' and auth.uid() = owner);

create policy if not exists "storage_product_images_owner_delete"
on storage.objects for delete
using (bucket_id = 'product-images' and auth.uid() = owner);
