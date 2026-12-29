-- Een hoofdagent mag ook bestellen voor architecten van zijn subagenten. De
-- order komt op naam van de agent van de architect (de subagent), zodat de
-- commissieverdeling klopt. Daarom draait place_order nu als security definer
-- en controleert hij zelf wie waarvoor mag bestellen.
create or replace function public.place_order(
  p_architect_id uuid,
  p_project_id uuid,
  p_reference text,
  p_notes text,
  p_lines jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role public.user_role;
  v_architect_agent uuid;
  v_agent_id uuid;
  v_order_id uuid;
  v_line jsonb;
begin
  select p.role into v_role from public.profiles p where p.id = v_uid and p.is_active;
  if v_role is null then
    raise exception 'Je account is niet actief.' using errcode = '42501';
  end if;

  select a.agent_id into v_architect_agent from public.architects a where a.id = p_architect_id;
  if not found then
    raise exception 'Onbekende architect.' using errcode = '23503';
  end if;

  if public.is_admin() then
    v_agent_id := null; -- fn_orders_assign_agent zet de agent van de architect
  elsif v_architect_agent = v_uid then
    v_agent_id := v_uid;
  elsif v_role = 'agent' and exists (
    select 1 from public.profiles s
    where s.id = v_architect_agent and s.parent_agent_id = v_uid
  ) then
    v_agent_id := v_architect_agent;
  else
    raise exception 'Je kunt alleen bestellen voor je eigen architecten of die van je subagenten.'
      using errcode = '42501';
  end if;

  if p_project_id is not null and not exists (
    select 1 from public.projects pr
    where pr.id = p_project_id and pr.architect_id = p_architect_id
  ) then
    raise exception 'Dit project hoort niet bij deze architect.' using errcode = '23514';
  end if;

  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'De bestelling heeft geen regels.' using errcode = '23514';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    where not exists (
      select 1 from public.designs d
      where d.id = (l ->> 'design_id')::uuid and (d.active or public.is_admin())
    )
  ) then
    raise exception 'Een van de designs is niet (meer) beschikbaar.' using errcode = '23514';
  end if;

  insert into public.orders (architect_id, project_id, agent_id, order_date, reference, agent_notes, status, created_by)
  values (p_architect_id, p_project_id, v_agent_id, current_date,
          nullif(btrim(p_reference), ''), nullif(btrim(p_notes), ''), 'ingediend', v_uid)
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
