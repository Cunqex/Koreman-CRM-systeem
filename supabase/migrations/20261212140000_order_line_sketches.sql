-- Schetsen en foto's bij een bestelregel (bv. organische of afwijkende vorm).
--
-- Bestanden staan in de private bucket 'order-sketches' onder
-- <user_id>/<uuid>-<bestandsnaam>. De eerste map is de agent die uploadt;
-- zien mag die agent, wie diens orders mag zien (visible_agent_ids) en Koreman.
-- De bestelregel bewaart de lijst in order_lines.attachments:
-- [{"path": "...", "name": "...", "type": "image/png", "size": 12345}]

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'order-sketches',
  'order-sketches',
  false,
  20971520, -- 20 MB
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'application/pdf'
  ]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- De uploader uit het pad halen; null bij een pad zonder uuid-map.
create or replace function public.storage_owner_id(p_name text)
returns uuid
language plpgsql
immutable
as $$
declare
  v_first text;
begin
  v_first := split_part(coalesce(p_name, ''), '/', 1);
  if v_first !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return null;
  end if;
  return v_first::uuid;
end;
$$;

grant execute on function public.storage_owner_id(text) to authenticated;

create policy order_sketches_select on storage.objects
for select to authenticated
using (
  bucket_id = 'order-sketches'
  and (
    public.is_admin()
    or public.storage_owner_id(name) = auth.uid()
    or public.storage_owner_id(name) in (select public.visible_agent_ids())
  )
);

create policy order_sketches_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'order-sketches'
  and public.storage_owner_id(name) = auth.uid()
);

create policy order_sketches_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'order-sketches'
  and (public.is_admin() or public.storage_owner_id(name) = auth.uid())
);

alter table public.order_lines
  add column if not exists attachments jsonb not null default '[]'::jsonb
  check (jsonb_typeof(attachments) = 'array');

comment on column public.order_lines.attachments is
  'Schetsen/foto''s bij deze regel: [{path,name,type,size}] in bucket order-sketches.';

-- Alleen eigen bestanden (map = auth.uid()) en alleen de bekende velden
-- komen in de bestelregel terecht.
create or replace function public.order_line_attachments_clean(p jsonb)
returns jsonb
language sql
stable
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'path', a ->> 'path',
           'name', left(coalesce(nullif(btrim(a ->> 'name'), ''), 'bestand'), 200),
           'type', a ->> 'type',
           'size', case when (a ->> 'size') ~ '^[0-9]+$' then (a ->> 'size')::bigint end
         )), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) a
  where jsonb_typeof(a) = 'object'
    and public.storage_owner_id(a ->> 'path') = auth.uid();
$$;

grant execute on function public.order_line_attachments_clean(jsonb) to authenticated;

create or replace function public.place_order(
  p_architect_id uuid,
  p_project_id uuid,
  p_reference text,
  p_notes text,
  p_lines jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_order_id uuid;
  v_line jsonb;
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'De bestelling heeft geen regels.' using errcode = '23514';
  end if;

  insert into public.orders (architect_id, project_id, agent_id, order_date, reference, agent_notes, status, created_by)
  values (p_architect_id, p_project_id, auth.uid(), current_date,
          nullif(btrim(p_reference), ''), nullif(btrim(p_notes), ''), 'ingediend', auth.uid())
  returning id into v_order_id;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    insert into public.order_lines (
      order_id, design_id, construction_id, width_cm, length_cm, shape,
      color_mode, color_ars, color_koreman, pile_height, material, quantity, custom_edits,
      attachments
    ) values (
      v_order_id,
      (v_line ->> 'design_id')::uuid,
      (v_line ->> 'construction_id')::uuid,
      (v_line ->> 'width_cm')::numeric,
      (v_line ->> 'length_cm')::numeric,
      coalesce(nullif(v_line ->> 'shape', ''), 'rechthoek')::public.order_line_shape,
      coalesce(nullif(v_line ->> 'color_mode', ''), 'standard'),
      nullif(btrim(v_line ->> 'color_ars'), ''),
      nullif(btrim(v_line ->> 'color_koreman'), ''),
      nullif(btrim(v_line ->> 'pile_height'), ''),
      nullif(btrim(v_line ->> 'material'), ''),
      greatest(1, coalesce((v_line ->> 'quantity')::integer, 1)),
      nullif(btrim(v_line ->> 'notes'), ''),
      public.order_line_attachments_clean(v_line -> 'attachments')
    );
  end loop;

  return v_order_id;
end;
$$;

revoke execute on function public.place_order(uuid, uuid, text, text, jsonb) from public, anon;
grant execute on function public.place_order(uuid, uuid, text, text, jsonb) to authenticated;
