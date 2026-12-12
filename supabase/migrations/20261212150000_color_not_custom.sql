-- Eigen kleuren zijn de normale gang van zaken (wens Koreman, 12-12-2026):
-- kleur telt niet meer als maatwerk. Toeslag alleen nog bij afwijkende maat,
-- vorm of maakwijze. Verder gelijk aan 20261212100200_fix_price_reasons.sql.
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
      v_reasons := array_append(v_reasons, 'maat');
    end if;
  end if;

  if coalesce(new.shape, 'rechthoek') <> 'rechthoek' then
    v_reasons := array_append(v_reasons, 'vorm');
  end if;

  if v_design.standard_construction_id is not null
     and new.construction_id <> v_design.standard_construction_id then
    v_reasons := array_append(v_reasons, 'maakwijze');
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

revoke execute on function public.fn_order_lines_price() from public, anon, authenticated;
