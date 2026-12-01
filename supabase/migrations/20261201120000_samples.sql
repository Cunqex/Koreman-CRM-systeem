-- Stalen.
--
-- De Excel-stalenlijst in OneDrive is leidend. Een dagelijkse sync roept
-- sync_samples() aan met alle regels uit het tabblad "Stalenlijst"; het portaal
-- toont ze alleen (niemand bewerkt stalen in het portaal).
--
-- "In bezit van" is vrije tekst in Excel. Die naam wordt gekoppeld aan een
-- agent of architect in het portaal:
--   1. vaste koppeling in sample_holder_aliases (door Koreman ingesteld)
--   2. "Koreman ..." / "Showroom" -> huisaccount Koreman
--   3. agent met dezelfde naam of bedrijfsnaam
--   4. architect met dezelfde bedrijfsnaam of volledige naam
-- Lukt dat niet, dan blijft de staal "nog te koppelen" en ziet alleen Koreman hem.

create table public.sample_holder_aliases (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  agent_id uuid references public.profiles (id) on delete cascade,
  architect_id uuid references public.architects (id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id),
  constraint sample_holder_aliases_one_target
    check (agent_id is null or architect_id is null)
);

create unique index sample_holder_aliases_name_key
  on public.sample_holder_aliases (lower(btrim(name)));

create table public.samples (
  id uuid primary key default gen_random_uuid(),
  sample_no text not null unique,
  design text,
  collection text,
  color text,
  size_cm text,
  price text,
  material text,
  quality text,
  quantity integer not null default 1,
  status text not null default 'Op voorraad',
  holder_name text,
  holder_type text,
  agent_id uuid references public.profiles (id) on delete set null,
  architect_id uuid references public.architects (id) on delete set null,
  lent_at date,
  return_expected date,
  notes text,
  photo_front text,
  photo_back text,
  sheet_row integer,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index samples_agent_id_idx on public.samples (agent_id);
create index samples_architect_id_idx on public.samples (architect_id);

create trigger samples_set_updated_at
before update on public.samples
for each row execute function public.set_updated_at();

-- Naam -> (agent, architect).
create or replace function public.resolve_sample_holder(p_name text)
returns table (agent_id uuid, architect_id uuid)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_name text := lower(btrim(coalesce(p_name, '')));
  v_alias public.sample_holder_aliases;
  v_agent uuid;
  v_arch uuid;
begin
  if v_name = '' then
    return;
  end if;

  select * into v_alias from public.sample_holder_aliases s
  where lower(btrim(s.name)) = v_name;
  if found then
    if v_alias.architect_id is not null then
      return query
        select a.agent_id, a.id from public.architects a where a.id = v_alias.architect_id;
    elsif v_alias.agent_id is not null then
      return query select v_alias.agent_id, null::uuid;
    end if;
    -- Alias zonder doel: bewust nog niet gekoppeld.
    return;
  end if;

  if v_name like 'koreman%' or v_name like '%showroom%' then
    return query select public.house_account_id(), null::uuid;
    return;
  end if;

  select p.id into v_agent from public.profiles p
  where p.role in ('agent', 'subagent')
    and (lower(btrim(p.full_name)) = v_name or lower(btrim(coalesce(p.company_name, ''))) = v_name)
  limit 1;
  if v_agent is not null then
    return query select v_agent, null::uuid;
    return;
  end if;

  select a.id, a.agent_id into v_arch, v_agent from public.architects a
  where lower(btrim(coalesce(a.company_name, ''))) = v_name
     or lower(btrim(a.first_name || ' ' || a.last_name)) = v_name
  order by a.created_at
  limit 1;
  if v_arch is not null then
    return query select v_agent, v_arch;
  end if;
end;
$$;

create or replace function public.resolve_all_samples()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.samples s
  set agent_id = r.agent_id,
      architect_id = r.architect_id
  from (
    select s2.id, h.agent_id, h.architect_id
    from public.samples s2
    left join lateral public.resolve_sample_holder(s2.holder_name) h on true
  ) r
  where r.id = s.id
    and (s.agent_id is distinct from r.agent_id or s.architect_id is distinct from r.architect_id);
end;
$$;

create or replace function public.fn_sample_aliases_resolve()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.resolve_all_samples();
  return null;
end;
$$;

create trigger sample_holder_aliases_resolve
after insert or update or delete on public.sample_holder_aliases
for each statement execute function public.fn_sample_aliases_resolve();

-- Volledige sync: p_rows is een JSON-array met één object per staal. Stalen
-- die niet meer in de lijst staan, worden verwijderd. Een lege lijst wordt
-- geweigerd, zodat een mislukte read nooit alles wist.
create or replace function public.sync_samples(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_deleted integer;
  v_unmatched integer;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'sync_samples: lege of ongeldige lijst, niets gewijzigd';
  end if;

  with input as (
    select
      btrim(r ->> 'sample_no') as sample_no,
      nullif(btrim(r ->> 'design'), '') as design,
      nullif(btrim(r ->> 'collection'), '') as collection,
      nullif(btrim(r ->> 'color'), '') as color,
      nullif(btrim(r ->> 'size_cm'), '') as size_cm,
      nullif(btrim(r ->> 'price'), '') as price,
      nullif(btrim(r ->> 'material'), '') as material,
      nullif(btrim(r ->> 'quality'), '') as quality,
      coalesce(nullif(r ->> 'quantity', '')::numeric::integer, 1) as quantity,
      coalesce(nullif(btrim(r ->> 'status'), ''), 'Op voorraad') as status,
      nullif(btrim(r ->> 'holder'), '') as holder_name,
      nullif(btrim(r ->> 'holder_type'), '') as holder_type,
      nullif(r ->> 'lent_at', '')::date as lent_at,
      nullif(r ->> 'return_expected', '')::date as return_expected,
      nullif(btrim(r ->> 'notes'), '') as notes,
      nullif(r ->> 'photo_front', '') as photo_front,
      nullif(r ->> 'photo_back', '') as photo_back,
      nullif(r ->> 'sheet_row', '')::integer as sheet_row
    from jsonb_array_elements(p_rows) r
    where nullif(btrim(r ->> 'sample_no'), '') is not null
  )
  insert into public.samples as s (
    sample_no, design, collection, color, size_cm, price, material, quality,
    quantity, status, holder_name, holder_type, lent_at, return_expected,
    notes, photo_front, photo_back, sheet_row, synced_at
  )
  select
    sample_no, design, collection, color, size_cm, price, material, quality,
    quantity, status, holder_name, holder_type, lent_at, return_expected,
    notes, photo_front, photo_back, sheet_row, now()
  from input
  on conflict (sample_no) do update set
    design = excluded.design,
    collection = excluded.collection,
    color = excluded.color,
    size_cm = excluded.size_cm,
    price = excluded.price,
    material = excluded.material,
    quality = excluded.quality,
    quantity = excluded.quantity,
    status = excluded.status,
    holder_name = excluded.holder_name,
    holder_type = excluded.holder_type,
    lent_at = excluded.lent_at,
    return_expected = excluded.return_expected,
    notes = excluded.notes,
    -- De dagelijkse sync leest geen foto's; bestaande foto's blijven staan.
    photo_front = coalesce(excluded.photo_front, s.photo_front),
    photo_back = coalesce(excluded.photo_back, s.photo_back),
    sheet_row = excluded.sheet_row,
    synced_at = now();

  get diagnostics v_count = row_count;

  delete from public.samples s
  where not exists (
    select 1 from jsonb_array_elements(p_rows) r
    where btrim(r ->> 'sample_no') = s.sample_no
  );
  get diagnostics v_deleted = row_count;

  perform public.resolve_all_samples();

  select count(*) into v_unmatched from public.samples
  where agent_id is null and architect_id is null;

  return jsonb_build_object(
    'upserted', v_count,
    'deleted', v_deleted,
    'unmatched', v_unmatched,
    'synced_at', now()
  );
end;
$$;

-- Rechten: sync alleen via de service role / SQL (dagelijkse taak).
revoke execute on function public.sync_samples(jsonb) from public, anon, authenticated;
revoke execute on function public.resolve_all_samples() from public, anon, authenticated;
revoke execute on function public.resolve_sample_holder(text) from public, anon, authenticated;
revoke execute on function public.fn_sample_aliases_resolve() from public, anon, authenticated;

alter table public.samples enable row level security;
alter table public.sample_holder_aliases enable row level security;

-- Koreman ziet alles; een agent ziet stalen bij zichzelf, zijn subagenten en
-- hun architecten.
create policy samples_select on public.samples
for select to authenticated
using (
  public.is_admin()
  or agent_id in (select public.visible_agent_ids())
  or (architect_id is not null and public.can_see_architect(architect_id))
);

create policy sample_holder_aliases_select on public.sample_holder_aliases
for select to authenticated
using (public.is_admin());

create policy sample_holder_aliases_insert on public.sample_holder_aliases
for insert to authenticated
with check (public.is_admin());

create policy sample_holder_aliases_update on public.sample_holder_aliases
for update to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy sample_holder_aliases_delete on public.sample_holder_aliases
for delete to authenticated
using (public.is_admin());

grant select on public.samples to authenticated;
grant select, insert, update, delete on public.sample_holder_aliases to authenticated;

-- LVM is een agent (La Vie Maison) maar heeft nog geen account. Tot Koreman
-- die koppelt, blijven de LVM-stalen "nog te koppelen" in plaats van per
-- ongeluk aan een architect met dezelfde naam te hangen.
insert into public.sample_holder_aliases (name) values ('LVM')
on conflict do nothing;
