-- ============================================================================
-- Storage: product-images bucket (declarative definition)
-- ============================================================================
-- The product-images bucket was created manually in the Supabase dashboard and
-- was never version-controlled. This migration defines it declaratively so it
-- can be recreated on any branch or environment.
--
-- Bucket settings enforced server-side by Supabase Storage:
--   - public = true  -> customers can view product images (shop, cart, PDP)
--   - file_size_limit = 10 MB
--   - allowed_mime_types = image/jpeg, image/png, image/webp, image/gif
--
-- Storage object RLS policies (who can insert/update/delete objects) are
-- managed through the Supabase dashboard / Storage API, not via direct SQL on
-- the storage.objects system table (it is owned by Supabase, not by this role).
-- Idempotent: re-running is safe — the bucket insert uses ON CONFLICT.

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
