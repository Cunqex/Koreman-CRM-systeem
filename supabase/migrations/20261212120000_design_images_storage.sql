-- Foto's van designs: publieke bucket (de foto's staan ook op de B2B-site),
-- alleen Koreman kan uploaden of verwijderen.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'design-images',
  'design-images',
  true,
  15728640, -- 15 MB
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy design_images_admin_insert on storage.objects
for insert to authenticated
with check (bucket_id = 'design-images' and public.is_admin());

create policy design_images_admin_update on storage.objects
for update to authenticated
using (bucket_id = 'design-images' and public.is_admin())
with check (bucket_id = 'design-images' and public.is_admin());

create policy design_images_admin_delete on storage.objects
for delete to authenticated
using (bucket_id = 'design-images' and public.is_admin());
