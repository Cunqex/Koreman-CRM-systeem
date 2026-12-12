-- Bestellen via het portaal.
--
-- Catalogus: designs (uit de B2B-site), maakwijzen, en een prijs per m² per
-- design per maakwijze. Koreman beheert alles; agenten zien en bestellen.
--
-- Prijs per orderregel (berekend door de database, niet door de browser):
--   oppervlak = breedte × lengte / 10.000 (m²)
--   prijs     = oppervlak × prijs/m² × aantal × (1 + toeslag)
--   toeslag   = één keer catalog_settings.custom_surcharge_pct (standaard 10%)
--               zodra iets afwijkt van de standaard van dat design: maat, vorm,
--               kleur of maakwijze.
-- De berekende prijs is voorlopig een indicatie; Koreman kan de adviesprijs bij
-- het bevestigen nog aanpassen.
--
-- Orderflow: Aangevraagd (ingediend) → Bevestigd (goedgekeurd) → In productie
-- → Onderweg → Geleverd, met Geannuleerd/Afgekeurd/Retour. "Betaald" is geen
-- stap meer maar een aparte markering (paid_at); de commissie wordt toegekend
-- op het moment dat een order als betaald wordt gemarkeerd.

-- ---------------------------------------------------------------------------
-- Catalogus
-- ---------------------------------------------------------------------------
create table public.construction_methods (
  id uuid primary key default extensions.gen_random_uuid(),
  name text not null unique,
  description text,
  pile_heights text[] not null default '{}',
  materials text[] not null default '{}',
  sort integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null
);

create table public.designs (
  id uuid primary key default extensions.gen_random_uuid(),
  name text not null,
  shopify_handle text unique,
  collection_id uuid references public.collections (id) on delete set null,
  description text,
  images text[] not null default '{}',
  standard_construction_id uuid references public.construction_methods (id) on delete set null,
  -- Standaardmaten als "breedte x lengte" in cm, bijvoorbeeld 200x300.
  standard_sizes text[] not null default '{}',
  standard_color text,
  active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null
);

create index designs_collection_idx on public.designs (collection_id);

create table public.design_prices (
  id uuid primary key default extensions.gen_random_uuid(),
  design_id uuid not null references public.designs (id) on delete cascade,
  construction_id uuid not null references public.construction_methods (id) on delete cascade,
  price_per_m2 numeric(10, 2) not null check (price_per_m2 >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (design_id, construction_id)
);

create table public.catalog_settings (
  id boolean primary key default true check (id),
  custom_surcharge_pct numeric(5, 2) not null default 10 check (custom_surcharge_pct >= 0),
  prices_binding boolean not null default false,
  updated_at timestamptz not null default now()
);

insert into public.catalog_settings (id) values (true) on conflict do nothing;

insert into public.construction_methods (name, sort) values
  ('Handgeknoopt', 1),
  ('Handgetuft', 2),
  ('Handloom', 3),
  ('Handgeweven', 4)
on conflict (name) do nothing;

create trigger construction_methods_set_updated_at before update on public.construction_methods
for each row execute function public.set_updated_at();
create trigger designs_set_updated_at before update on public.designs
for each row execute function public.set_updated_at();
create trigger design_prices_set_updated_at before update on public.design_prices
for each row execute function public.set_updated_at();
create trigger catalog_settings_set_updated_at before update on public.catalog_settings
for each row execute function public.set_updated_at();

create trigger designs_audit after insert or update on public.designs
for each row execute function public.fn_audit();
create trigger design_prices_audit after insert or update on public.design_prices
for each row execute function public.fn_audit();
create trigger construction_methods_audit after insert or update on public.construction_methods
for each row execute function public.fn_audit();

alter table public.construction_methods enable row level security;
alter table public.designs enable row level security;
alter table public.design_prices enable row level security;
alter table public.catalog_settings enable row level security;

create policy construction_methods_select on public.construction_methods
for select to authenticated using (active or public.is_admin());
create policy construction_methods_admin on public.construction_methods
for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy designs_select on public.designs
for select to authenticated using (active or public.is_admin());
create policy designs_admin on public.designs
for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy design_prices_select on public.design_prices
for select to authenticated using (true);
create policy design_prices_admin on public.design_prices
for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy catalog_settings_select on public.catalog_settings
for select to authenticated using (true);
create policy catalog_settings_admin on public.catalog_settings
for update to authenticated using (public.is_admin()) with check (public.is_admin());

grant select on public.construction_methods, public.designs, public.design_prices,
  public.catalog_settings to authenticated;
grant insert, update, delete on public.construction_methods, public.designs,
  public.design_prices to authenticated;
grant update on public.catalog_settings to authenticated;

-- ---------------------------------------------------------------------------
-- Orderregels: configuratie + berekende prijs
-- ---------------------------------------------------------------------------
alter table public.order_lines
  add column design_id uuid references public.designs (id) on delete set null,
  add column construction_id uuid references public.construction_methods (id) on delete set null,
  add column construction_name text,
  add column pile_height text,
  add column material text,
  add column color_mode text check (color_mode in ('standard', 'custom')),
  add column color_ars text,
  add column color_koreman text,
  add column price_per_m2 numeric(10, 2),
  add column area_m2 numeric(10, 2),
  add column calculated_price numeric(12, 2),
  add column is_custom boolean not null default false,
  add column custom_reasons text[] not null default '{}',
  add column surcharge_pct numeric(5, 2) not null default 0;

create index order_lines_design_idx on public.order_lines (design_id);

-- "200x300", "200 x 300", "200×300" → {200,300}
create or replace function public.parse_size(p_size text)
returns numeric[]
language sql
immutable
set search_path = public
as $$
  select case
    when m is null then null
    else array[least(m[1]::numeric, m[2]::numeric), greatest(m[1]::numeric, m[2]::numeric)]
  end
  from (select regexp_match(coalesce(p_size, ''), '(\d+(?:[.,]\d+)?)\s*[x×X*]\s*(\d+(?:[.,]\d+)?)') as m) s;
$$;

create or replace function public.fn_order_lines_price()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_design public.designs;
  v_price numeric;
  v_method public.construction_methods;
  v_surcharge numeric;
  v_reasons text[] := '{}';
  v_size numeric[];
  v_is_standard_size boolean := false;
  v_s text;
  v_calc numeric;
begin
  if new.design_id is null then
    return new;
  end if;

  select * into v_design from public.designs where id = new.design_id;
  if not found then
    raise exception 'Onbekend design.' using errcode = '23503';
  end if;

  if new.construction_id is null then
    new.construction_id := v_design.standard_construction_id;
  end if;

  select dp.price_per_m2 into v_price
  from public.design_prices dp
  where dp.design_id = new.design_id and dp.construction_id = new.construction_id;
  if v_price is null then
    raise exception 'Voor % is (nog) geen prijs voor deze maakwijze ingesteld.', v_design.name
      using errcode = '23514';
  end if;

  if new.width_cm is null or new.length_cm is null then
    raise exception 'Geef de breedte en lengte op.' using errcode = '23514';
  end if;

  select * into v_method from public.construction_methods where id = new.construction_id;

  new.design_name := v_design.name;
  new.collection_id := coalesce(v_design.collection_id, new.collection_id);
  new.construction_name := v_method.name;
  new.price_per_m2 := v_price;
  new.area_m2 := round(new.width_cm * new.length_cm / 10000.0, 2);

  -- Wat wijkt af van de standaard van dit design?
  v_size := array[least(new.width_cm, new.length_cm), greatest(new.width_cm, new.length_cm)];
  if coalesce(array_length(v_design.standard_sizes, 1), 0) > 0 then
    foreach v_s in array v_design.standard_sizes loop
      if public.parse_size(v_s) = v_size then
        v_is_standard_size := true;
      end if;
    end loop;
    if not v_is_standard_size then
      v_reasons := v_reasons || 'maat';
    end if;
  end if;

  if coalesce(new.shape, 'rechthoek') <> 'rechthoek' then
    v_reasons := v_reasons || 'vorm';
  end if;

  if coalesce(new.color_mode, 'standard') = 'custom' then
    v_reasons := v_reasons || 'kleur';
  end if;

  if v_design.standard_construction_id is not null
     and new.construction_id <> v_design.standard_construction_id then
    v_reasons := v_reasons || 'maakwijze';
  end if;

  select custom_surcharge_pct into v_surcharge from public.catalog_settings where id;

  new.custom_reasons := v_reasons;
  new.is_custom := coalesce(array_length(v_reasons, 1), 0) > 0;
  new.surcharge_pct := case when new.is_custom then coalesce(v_surcharge, 10) else 0 end;

  v_calc := round(new.area_m2 * v_price * new.quantity * (1 + new.surcharge_pct / 100.0), 2);
  new.calculated_price := v_calc;

  -- Adviesprijs: altijd de berekening, tenzij Koreman zelf een andere prijs
  -- invult (bij het bevestigen).
  if not public.is_admin() then
    new.advice_price := v_calc;
  elsif tg_op = 'INSERT' and coalesce(new.advice_price, 0) = 0 then
    new.advice_price := v_calc;
  elsif tg_op = 'UPDATE' and new.advice_price is not distinct from old.advice_price then
    new.advice_price := v_calc;
  end if;

  -- Verkoopprijs aan de architect: standaard gelijk aan de adviesprijs.
  if coalesce(new.sale_price, 0) = 0 then
    new.sale_price := new.advice_price;
  end if;

  return new;
end;
$$;

-- Naam begint met "a_": BEFORE-triggers lopen alfabetisch, en deze moet de
-- collectie van het design invullen vóór order_lines_check_collection.
create trigger order_lines_a_price
before insert or update on public.order_lines
for each row execute function public.fn_order_lines_price();

-- ---------------------------------------------------------------------------
-- Orders: nieuwe statusflow, betaald als aparte markering
-- ---------------------------------------------------------------------------
alter table public.orders add column paid_by uuid references public.profiles (id) on delete set null;

create or replace function public.fn_orders_status_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allowed boolean;
begin
  -- Betaald markeren: alleen Koreman, alleen voor een lopende order, en niet
  -- terug te draaien (een fout herstel je met annuleren/retour + verrekening).
  if new.paid_at is distinct from old.paid_at then
    if not public.is_admin() then
      raise exception 'Alleen Koreman kan een order als betaald markeren.' using errcode = '42501';
    end if;
    if old.paid_at is not null then
      raise exception 'Een betaalde order kan niet terug naar onbetaald.' using errcode = '23514';
    end if;
    if new.status not in ('goedgekeurd', 'in_productie', 'onderweg', 'geleverd', 'betaald') then
      raise exception 'Alleen een bevestigde order kan als betaald worden gemarkeerd.'
        using errcode = '23514';
    end if;
    new.paid_by := auth.uid();
  end if;

  if new.status is distinct from old.status then
    if not public.is_admin() then
      raise exception 'Alleen Koreman kan de status van een order wijzigen.' using errcode = '42501';
    end if;

    v_allowed := case old.status
      when 'ingediend'    then new.status in ('goedgekeurd', 'afgekeurd', 'geannuleerd')
      when 'afgekeurd'    then new.status in ('ingediend', 'geannuleerd')
      when 'goedgekeurd'  then new.status in ('in_productie', 'afgekeurd', 'geannuleerd')
      when 'in_productie' then new.status in ('onderweg', 'geannuleerd')
      when 'onderweg'     then new.status in ('geleverd', 'geannuleerd')
      when 'geleverd'     then new.status in ('retour')
      when 'betaald'      then new.status in ('retour', 'geannuleerd')
      else false
    end;

    if not v_allowed then
      raise exception 'Statusovergang van % naar % is niet toegestaan.', old.status, new.status
        using errcode = '23514';
    end if;

    if new.status = 'goedgekeurd' then
      new.approved_by := auth.uid();
      new.approved_at := now();
    elsif new.status in ('geannuleerd', 'retour') then
      new.cancelled_at := now();
    end if;

    return new;
  end if;

  if not public.is_admin() then
    if old.status <> 'ingediend' then
      raise exception 'Een order kan alleen worden aangepast zolang die is aangevraagd.'
        using errcode = '42501';
    end if;

    if new.agent_id is distinct from old.agent_id
       or new.admin_notes is distinct from old.admin_notes
       or new.rejection_reason is distinct from old.rejection_reason
       or new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at
       or new.cancelled_at is distinct from old.cancelled_at
       or new.paid_by is distinct from old.paid_by then
      raise exception 'Deze velden kunnen alleen door Koreman worden gewijzigd.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.fn_orders_insert_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() and (new.status <> 'ingediend' or new.paid_at is not null) then
    raise exception 'Een nieuwe order wordt altijd als aangevraagd vastgelegd.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Commissie: toegekend bij "betaald markeren" (of de oude status betaald).
create or replace function public.fn_orders_commission_ledger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_clawback_enabled boolean;
  v_entry record;
  v_became_paid boolean;
  v_was_paid boolean;
begin
  v_became_paid := (new.paid_at is not null and old.paid_at is null)
                or (new.status = 'betaald' and old.status is distinct from 'betaald');
  v_was_paid := old.paid_at is not null or old.status = 'betaald';

  if v_became_paid and new.status not in ('geannuleerd', 'retour', 'afgekeurd') then
    if exists (
      select 1 from public.commission_entries e
      where e.order_id = new.id and e.kind in ('commission', 'subagent_share')
    ) then
      return null;
    end if;

    select * into c from public.calculate_commission(new.id);

    if c is null or not c.eligible or c.commission is null or c.commission = 0 then
      return null;
    end if;

    insert into public.commission_entries (
      agent_id, order_id, architect_id, kind, payable_by,
      base_amount, pct, discount_deduction, amount, contract_id, contract_year
    ) values (
      c.payable_agent_id, new.id, new.architect_id, 'commission', 'koreman',
      c.advice_total, c.pct, c.discount_deduction, c.commission, c.contract_id, c.contract_year
    );

    if c.subagent_agent_id is not null and c.subagent_amount is not null and c.subagent_amount > 0 then
      insert into public.commission_entries (
        agent_id, order_id, architect_id, kind, payable_by,
        base_amount, pct, discount_deduction, amount, contract_id, contract_year
      ) values (
        c.subagent_agent_id, new.id, new.architect_id, 'subagent_share', 'parent_agent',
        c.advice_total, c.subagent_pct,
        round(c.discount_deduction * c.subagent_pct / nullif(c.pct, 0), 2),
        c.subagent_amount, c.subagent_contract_id, c.subagent_contract_year
      );
    end if;

    return null;
  end if;

  -- Annuleren of retour van een betaalde order: verrekenen als het contract dat zegt.
  if v_was_paid
     and new.status in ('retour', 'geannuleerd')
     and old.status not in ('retour', 'geannuleerd') then
    for v_entry in
      select * from public.commission_entries e
      where e.order_id = new.id and e.kind in ('commission', 'subagent_share')
    loop
      select coalesce(ct.clawback_enabled, true) into v_clawback_enabled
      from public.contracts ct where ct.id = v_entry.contract_id;

      if coalesce(v_clawback_enabled, true) then
        insert into public.commission_entries (
          agent_id, order_id, architect_id, kind, payable_by,
          base_amount, pct, discount_deduction, amount, contract_id, contract_year, note
        ) values (
          v_entry.agent_id, new.id, new.architect_id, 'clawback', v_entry.payable_by,
          v_entry.base_amount, v_entry.pct, v_entry.discount_deduction, -v_entry.amount,
          v_entry.contract_id, v_entry.contract_year,
          format('Verrekening na status %s', new.status)
        );
      end if;
    end loop;
  end if;

  return null;
end;
$$;

drop trigger if exists orders_commission_ledger on public.orders;
create trigger orders_commission_ledger
after update of status, paid_at on public.orders
for each row execute function public.fn_orders_commission_ledger();

-- ---------------------------------------------------------------------------
-- Berichten en tijdlijn per order
-- ---------------------------------------------------------------------------
create table public.order_messages (
  id uuid primary key default extensions.gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  kind text not null default 'message' check (kind in ('message', 'status')),
  status public.order_status,
  body text not null check (length(btrim(body)) > 0),
  created_at timestamptz not null default now()
);

create index order_messages_order_idx on public.order_messages (order_id, created_at);

alter table public.order_messages enable row level security;

create policy order_messages_select on public.order_messages
for select to authenticated
using (
  exists (
    select 1 from public.orders o
    where o.id = order_messages.order_id
      and (public.is_admin() or o.agent_id in (select public.visible_agent_ids()))
  )
);

create policy order_messages_insert on public.order_messages
for insert to authenticated
with check (
  kind = 'message'
  and author_id = auth.uid()
  and exists (
    select 1 from public.orders o
    where o.id = order_messages.order_id
      and (public.is_admin() or o.agent_id in (select public.visible_agent_ids()))
  )
);

grant select, insert on public.order_messages to authenticated;

-- Statuswijzigingen en "betaald" komen als regel in de tijdlijn.
create or replace function public.fn_orders_timeline()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.order_messages (order_id, author_id, kind, status, body)
    values (new.id, auth.uid(), 'status', new.status, 'Bestelling aangevraagd');
    return null;
  end if;

  if new.status is distinct from old.status then
    insert into public.order_messages (order_id, author_id, kind, status, body)
    values (
      new.id, auth.uid(), 'status', new.status,
      case new.status
        when 'goedgekeurd' then 'Bestelling bevestigd'
        when 'in_productie' then 'In productie'
        when 'onderweg' then 'Onderweg naar Nederland'
        when 'geleverd' then 'Geleverd'
        when 'afgekeurd' then 'Afgekeurd' || coalesce(': ' || new.rejection_reason, '')
        when 'geannuleerd' then 'Geannuleerd'
        when 'retour' then 'Retour'
        when 'ingediend' then 'Opnieuw aangevraagd'
        else new.status::text
      end
    );
  end if;

  if new.paid_at is not null and old.paid_at is null then
    insert into public.order_messages (order_id, author_id, kind, status, body)
    values (new.id, auth.uid(), 'status', new.status, 'Als betaald gemarkeerd');
  end if;

  return null;
end;
$$;

create trigger orders_timeline
after insert or update of status, paid_at on public.orders
for each row execute function public.fn_orders_timeline();

-- Meldingen bij statuswijziging (vervangt de oude versie).
create or replace function public.fn_orders_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_link text := '/orders/' || new.id;
  v_ref text := coalesce(nullif(new.reference, ''), left(new.id::text, 8));
  v_agent text;
begin
  if tg_op = 'INSERT' then
    select p.full_name into v_agent from public.profiles p where p.id = new.agent_id;
    perform public.notify_admins(
      'order_submitted',
      'Nieuwe bestelling: ' || v_ref,
      coalesce(v_agent, 'Een agent') || ' heeft een bestelling aangevraagd.',
      v_link
    );
    return null;
  end if;

  if new.status is distinct from old.status then
    case new.status
      when 'goedgekeurd' then
        perform public.notify_user(new.agent_id, 'order_approved',
          'Bestelling bevestigd: ' || v_ref, null, v_link);
      when 'afgekeurd' then
        perform public.notify_user(new.agent_id, 'order_rejected',
          'Bestelling afgekeurd: ' || v_ref, new.rejection_reason, v_link);
      when 'in_productie' then
        perform public.notify_user(new.agent_id, 'order_status',
          'In productie: ' || v_ref, null, v_link);
      when 'onderweg' then
        perform public.notify_user(new.agent_id, 'order_status',
          'Onderweg naar Nederland: ' || v_ref, null, v_link);
      when 'geleverd' then
        perform public.notify_user(new.agent_id, 'order_status',
          'Geleverd: ' || v_ref, null, v_link);
      when 'geannuleerd' then
        perform public.notify_user(new.agent_id, 'order_status',
          'Geannuleerd: ' || v_ref, null, v_link);
      else
        null;
    end case;
  end if;

  if new.paid_at is not null and old.paid_at is null then
    perform public.notify_user(new.agent_id, 'order_paid',
      'Betaald: ' || v_ref, 'De commissie is toegekend.', v_link);
  end if;

  return null;
end;
$$;

drop trigger if exists orders_notify on public.orders;
create trigger orders_notify
after insert or update of status, paid_at on public.orders
for each row execute function public.fn_orders_notify();

-- Nieuw bericht → melding naar de andere kant.
create or replace function public.fn_order_messages_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_ref text;
  v_author text;
  v_author_is_admin boolean;
begin
  if new.kind <> 'message' then
    return null;
  end if;

  select * into v_order from public.orders where id = new.order_id;
  v_ref := coalesce(nullif(v_order.reference, ''), left(v_order.id::text, 8));
  select p.full_name, p.role = 'admin' into v_author, v_author_is_admin
  from public.profiles p where p.id = new.author_id;

  if coalesce(v_author_is_admin, false) then
    perform public.notify_user(v_order.agent_id, 'order_message',
      'Bericht van Koreman over ' || v_ref, left(new.body, 200), '/orders/' || v_order.id);
  else
    perform public.notify_admins('order_message',
      'Bericht van ' || coalesce(v_author, 'agent') || ' over ' || v_ref,
      left(new.body, 200), '/orders/' || v_order.id);
  end if;

  return null;
end;
$$;

create trigger order_messages_notify
after insert on public.order_messages
for each row execute function public.fn_order_messages_notify();

-- ---------------------------------------------------------------------------
-- Omzet telt vanaf "betaald gemarkeerd" (in plaats van de status betaald)
-- ---------------------------------------------------------------------------
create or replace view public.v_agent_revenue with (security_invoker = true) as
with contract_years as (
  select
    c.id as contract_id,
    c.agent_id,
    gs.n as contract_year,
    (c.start_date + make_interval(years => gs.n - 1))::date as year_start,
    ((c.start_date + make_interval(years => gs.n))::date - 1) as year_end
  from public.contracts c
  cross join lateral generate_series(
    1,
    greatest(
      1,
      coalesce(
        public.contract_year_for(
          c.start_date,
          least(coalesce(c.end_date, current_date), current_date)
        ),
        1
      )
    )
  ) as gs(n)
),
paid_orders as (
  select
    o.id,
    o.agent_id,
    o.order_date,
    a.origin,
    coalesce(sum(l.sale_price), 0) as sale_total
  from public.orders o
  join public.architects a on a.id = o.architect_id
  left join public.order_lines l on l.order_id = o.id
  where (o.paid_at is not null or o.status = 'betaald')
    and o.status not in ('geannuleerd', 'retour', 'afgekeurd')
  group by o.id, o.agent_id, o.order_date, a.origin
)
select
  cy.agent_id,
  cy.contract_id,
  cy.contract_year,
  cy.year_start,
  cy.year_end,
  coalesce(sum(po.sale_total) filter (where po.origin = 'agent_signed'), 0)::numeric(12, 2)
    as own_revenue,
  coalesce(sum(po.sale_total) filter (where po.origin = 'koreman_transferred'), 0)::numeric(12, 2)
    as transferred_revenue,
  coalesce(sum(po.sale_total), 0)::numeric(12, 2) as total_revenue
from contract_years cy
left join paid_orders po
  on po.agent_id = cy.agent_id
 and po.order_date between cy.year_start and cy.year_end
group by cy.agent_id, cy.contract_id, cy.contract_year, cy.year_start, cy.year_end;

-- ---------------------------------------------------------------------------
-- Rechten op de nieuwe functies
-- ---------------------------------------------------------------------------
revoke execute on function public.fn_order_lines_price() from public, anon, authenticated;
revoke execute on function public.fn_orders_timeline() from public, anon, authenticated;
revoke execute on function public.fn_order_messages_notify() from public, anon, authenticated;
revoke execute on function public.fn_orders_status_guard() from public, anon, authenticated;
revoke execute on function public.fn_orders_insert_guard() from public, anon, authenticated;
revoke execute on function public.fn_orders_commission_ledger() from public, anon, authenticated;
revoke execute on function public.fn_orders_notify() from public, anon, authenticated;
revoke execute on function public.parse_size(text) from anon;

-- ---------------------------------------------------------------------------
-- Bestelling plaatsen: order + regels in één transactie. Security invoker:
-- de RLS-policies van de besteller gelden gewoon.
-- ---------------------------------------------------------------------------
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
      color_mode, color_ars, color_koreman, pile_height, material, quantity, custom_edits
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
      nullif(btrim(v_line ->> 'notes'), '')
    );
  end loop;

  return v_order_id;
end;
$$;

revoke execute on function public.place_order(uuid, uuid, text, text, jsonb) from public, anon;
grant execute on function public.place_order(uuid, uuid, text, text, jsonb) to authenticated;
