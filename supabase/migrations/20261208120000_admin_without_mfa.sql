-- Tweestapsverificatie voor admins uitgezet (op verzoek van Koreman).
-- is_admin() eist niet langer een aal2-token; rol 'admin' + actief is genoeg.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.is_active
  );
$$;
