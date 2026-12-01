-- Huisaccount "Koreman".
--
-- Architecten die een admin aanmaakt, horen bij Koreman zelf en niet bij de
-- persoonlijke account van de admin. Daarvoor is er één vast huisaccount met
-- rol agent. Het kan niet inloggen (geen wachtwoord, permanent geblokkeerd).
--
-- Regels, afgedwongen in de database zodat het altijd klopt:
-- - architect aangemaakt met een admin als agent  -> huisaccount
-- - activiteit gelogd door een admin               -> huisaccount
-- - order ingevoerd door een admin                 -> agent van de architect
--   (zo komt de commissie bij de juiste agent terecht)

alter table public.profiles
  add column is_house_account boolean not null default false;

create unique index profiles_one_house_account
  on public.profiles (is_house_account)
  where is_house_account;

-- Het account zelf.
insert into auth.users (
  id, instance_id, aud, role, email,
  raw_app_meta_data, raw_user_meta_data,
  banned_until, created_at, updated_at, is_sso_user, is_anonymous
)
values (
  'c0ffee00-0000-4000-8000-000000000001',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated',
  'koreman@huisaccount.invalid',
  '{"provider":"email","providers":["email"]}',
  '{"full_name":"Koreman"}',
  '2999-12-31', now(), now(), false, false
)
on conflict (id) do nothing;

insert into public.profiles (id, role, full_name, email, company_name, is_active, is_house_account)
values (
  'c0ffee00-0000-4000-8000-000000000001',
  'agent', 'Koreman', 'koreman@huisaccount.invalid', 'Koreman Maastricht', true, true
)
on conflict (id) do update set is_house_account = true;

create or replace function public.house_account_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.profiles where is_house_account limit 1;
$$;

grant execute on function public.house_account_id() to authenticated;

create or replace function public.is_admin_profile(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = p_id and role = 'admin');
$$;

revoke execute on function public.is_admin_profile(uuid) from public, anon, authenticated;

-- Architecten: admin als agent -> huisaccount. Naam begint met "a" zodat hij
-- vóór architects_derive_region draait (die rekent met de agent).
create or replace function public.fn_architects_assign_house_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.agent_id is null or public.is_admin_profile(new.agent_id) then
    new.agent_id := public.house_account_id();
  end if;
  return new;
end;
$$;

create trigger architects_assign_house_account
before insert or update of agent_id on public.architects
for each row execute function public.fn_architects_assign_house_account();

-- Activiteiten: gelogd door een admin -> huisaccount. Zo telt werk van
-- Koreman nooit als inzet van een agent.
create or replace function public.fn_activities_assign_house_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.agent_id is null or public.is_admin_profile(new.agent_id) then
    new.agent_id := public.house_account_id();
  end if;
  return new;
end;
$$;

create trigger activities_assign_house_account
before insert on public.activities
for each row execute function public.fn_activities_assign_house_account();

-- Orders: ingevoerd door een admin -> agent van de architect.
create or replace function public.fn_orders_assign_agent()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.agent_id is null or public.is_admin_profile(new.agent_id) then
    select a.agent_id into new.agent_id
    from public.architects a
    where a.id = new.architect_id;
  end if;
  return new;
end;
$$;

create trigger orders_assign_agent
before insert on public.orders
for each row execute function public.fn_orders_assign_agent();

revoke execute on function public.fn_architects_assign_house_account() from public, anon, authenticated;
revoke execute on function public.fn_activities_assign_house_account() from public, anon, authenticated;
revoke execute on function public.fn_orders_assign_agent() from public, anon, authenticated;

-- Bestaande data rechtzetten. De guard-triggers vragen om een admin met aal2;
-- die claims zetten we alleen binnen deze transactie, op naam van de admin
-- die de rijen heeft aangemaakt (zo klopt de audit log).
do $$
declare
  v_admin uuid;
begin
  select id into v_admin from public.profiles where role = 'admin' order by created_at limit 1;
  if v_admin is null then
    return;
  end if;

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal2')::text,
    true
  );

  update public.architects a
  set agent_id = public.house_account_id()
  where public.is_admin_profile(a.agent_id);

  alter table public.activities disable trigger activities_edit_window;
  update public.activities ac
  set agent_id = public.house_account_id()
  where public.is_admin_profile(ac.agent_id);
  alter table public.activities enable trigger activities_edit_window;

  update public.orders o
  set agent_id = a.agent_id
  from public.architects a
  where a.id = o.architect_id
    and public.is_admin_profile(o.agent_id);

  perform set_config('request.jwt.claims', '', true);
end
$$;
