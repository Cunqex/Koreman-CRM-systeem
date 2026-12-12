-- Bestellen via de catalogus: prijsberekening, maatwerktoeslag, orderflow,
-- berichten en commissie bij "betaald".
--
-- Draaien: plak dit hele bestand in de Supabase SQL Editor en klik Run.
-- Alles draait in één transactie die eindigt met rollback.

begin;

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'admin@koreman.test'),
  ('22222222-2222-2222-2222-222222222222', 'agent1@koreman.test')
on conflict (id) do nothing;

insert into public.profiles (id, role, full_name, email) values
  ('11111111-1111-1111-1111-111111111111', 'admin', 'Koreman Beheer', 'admin@koreman.test'),
  ('22222222-2222-2222-2222-222222222222', 'agent', 'Agent Een',      'agent1@koreman.test');

insert into public.contracts
  (id, agent_id, start_date, own_commission_pct, transferred_commission_pct,
   price_tolerance_pct, clawback_enabled)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222',
   current_date - 100, 12.5, 5, 0, true);

insert into public.contract_regions (contract_id, province) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Limburg');

insert into public.architects (id, agent_id, first_name, last_name, postcode, origin) values
  ('55555555-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222',
   'Anna', 'Jansen', '6211 AB', 'agent_signed');

insert into public.designs (id, name, standard_sizes, standard_construction_id)
values ('d0000000-0000-0000-0000-000000000001', 'Testdesign', array['200x300', '250x350'],
        (select id from public.construction_methods where name = 'Handgeknoopt'));

insert into public.design_prices (design_id, construction_id, price_per_m2) values
  ('d0000000-0000-0000-0000-000000000001',
   (select id from public.construction_methods where name = 'Handgeknoopt'), 1000),
  ('d0000000-0000-0000-0000-000000000001',
   (select id from public.construction_methods where name = 'Handgetuft'), 399);

create or replace function pg_temp.as_user(p_id uuid) returns void language sql as $u$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
$u$;

create or replace function pg_temp.run_ordering_tests()
returns table (ok boolean, test text, detail text)
language plpgsql
as $fn$
declare
  v_order uuid;
  l record;
  v_count integer;
  v_text text;
  v_total numeric;
  v_knotted uuid := (select id from public.construction_methods where name = 'Handgeknoopt');
  v_tufted uuid := (select id from public.construction_methods where name = 'Handgetuft');
begin
  ------------------------------------------------ 1. bestelling plaatsen als agent
  perform pg_temp.as_user('22222222-2222-2222-2222-222222222222');
  v_order := public.place_order(
    '55555555-0000-0000-0000-000000000001', null, 'TEST-1', 'Graag voor maart',
    jsonb_build_array(
      jsonb_build_object('design_id', 'd0000000-0000-0000-0000-000000000001',
        'construction_id', v_knotted, 'width_cm', 300, 'length_cm', 200,
        'shape', 'rechthoek', 'color_mode', 'standard', 'quantity', 1),
      jsonb_build_object('design_id', 'd0000000-0000-0000-0000-000000000001',
        'construction_id', v_tufted, 'width_cm', 240, 'length_cm', 340,
        'shape', 'rechthoek', 'color_mode', 'custom', 'color_ars', '1234, 5678',
        'pile_height', '12 mm', 'quantity', 1)
    ));

  select * into l from public.order_lines
  where order_id = v_order and construction_id = v_knotted;
  ok := l.advice_price = 6000 and not l.is_custom and l.area_m2 = 6;
  test := 'standaard (300x200 gedraaid, handgeknoopt): 6 m² x 1.000 = 6.000, geen toeslag';
  detail := format('prijs %s, m² %s, maatwerk %s', l.advice_price, l.area_m2, l.is_custom);
  return next;

  select * into l from public.order_lines
  where order_id = v_order and construction_id = v_tufted;
  ok := l.is_custom and l.surcharge_pct = 10
        and l.custom_reasons @> array['maat', 'kleur', 'maakwijze']
        and l.advice_price = round(8.16 * 399 * 1.10, 2);
  test := 'maatwerk (andere maat, kleur, maakwijze): één keer +10%';
  detail := format('prijs %s, redenen %s, toeslag %s',
                   l.advice_price, l.custom_reasons, l.surcharge_pct);
  return next;

  ok := l.design_name = 'Testdesign' and l.construction_name = 'Handgetuft'
        and l.sale_price = l.advice_price and l.color_ars = '1234, 5678';
  test := 'regel krijgt designnaam, maakwijze en verkoopprijs = adviesprijs';
  detail := format('%s / %s / verkoop %s', l.design_name, l.construction_name, l.sale_price);
  return next;

  ------------------------------------------------ 2. agent kan prijs niet verlagen
  update public.order_lines set advice_price = 1 where id = l.id;
  select advice_price into v_total from public.order_lines where id = l.id;
  ok := v_total = l.advice_price;
  test := 'agent kan de adviesprijs niet zelf aanpassen';
  detail := format('na poging: %s', v_total);
  return next;

  ------------------------------------------------ 3. agent kan status niet wijzigen
  begin
    update public.orders set status = 'goedgekeurd' where id = v_order;
    ok := false; detail := 'geen fout';
  exception when others then
    ok := true; detail := sqlerrm;
  end;
  test := 'agent kan de status niet wijzigen';
  return next;

  ------------------------------------------------ 4. agent kan niet op betaald zetten
  begin
    update public.orders set paid_at = now() where id = v_order;
    ok := false; detail := 'geen fout';
  exception when others then
    ok := true; detail := sqlerrm;
  end;
  test := 'agent kan een order niet als betaald markeren';
  return next;

  ------------------------------------------------ 5. bericht van agent → melding admin
  insert into public.order_messages (order_id, author_id, body)
  values (v_order, '22222222-2222-2222-2222-222222222222', 'Kan het iets sneller?');

  select count(*) into v_count from public.notifications
  where user_id = '11111111-1111-1111-1111-111111111111' and type = 'order_message';
  ok := v_count = 1;
  test := 'bericht van de agent geeft Koreman een melding';
  detail := format('%s meldingen', v_count);
  return next;

  ------------------------------------------------ 6. Koreman: status doorlopen
  perform pg_temp.as_user('11111111-1111-1111-1111-111111111111');

  begin
    update public.orders set status = 'geleverd' where id = v_order;
    ok := false; detail := 'geen fout';
  exception when others then
    ok := true; detail := sqlerrm;
  end;
  test := 'overslaan (aangevraagd → geleverd) mag niet';
  return next;

  update public.order_lines set advice_price = 3500, sale_price = 3500 where id = l.id;
  select advice_price into v_total from public.order_lines where id = l.id;
  ok := v_total = 3500;
  test := 'Koreman kan de prijs bij aangevraagd nog aanpassen';
  detail := format('prijs %s', v_total);
  return next;

  update public.orders set status = 'goedgekeurd' where id = v_order;
  update public.orders set status = 'in_productie' where id = v_order;
  update public.orders set status = 'onderweg' where id = v_order;
  update public.orders set status = 'geleverd' where id = v_order;

  select string_agg(body, ' > ' order by created_at, id) into v_text
  from public.order_messages where order_id = v_order and kind = 'status';
  select count(*) into v_count from public.order_messages
  where order_id = v_order and kind = 'status';
  ok := v_count = 5;
  test := 'tijdlijn: aangevraagd > bevestigd > productie > onderweg > geleverd';
  detail := v_text;
  return next;

  select count(*) into v_count from public.notifications
  where user_id = '22222222-2222-2222-2222-222222222222'
    and type in ('order_approved', 'order_status');
  ok := v_count = 4;
  test := 'agent krijgt bij elke statusstap een melding';
  detail := format('%s meldingen', v_count);
  return next;

  ------------------------------------------------ 7. betaald → commissie
  select count(*) into v_count from public.commission_entries where order_id = v_order;
  ok := v_count = 0;
  test := 'nog geen commissie zolang niet betaald';
  detail := format('%s regels', v_count);
  return next;

  update public.orders set paid_at = now() where id = v_order;
  select coalesce(sum(amount), 0) into v_total from public.commission_entries
  where order_id = v_order and kind = 'commission';
  ok := v_total = round((6000 + 3500) * 0.125, 2);
  test := 'betaald: 12,5% van 9.500 = 1.187,50';
  detail := format('commissie %s', v_total);
  return next;

  begin
    update public.orders set paid_at = null where id = v_order;
    ok := false; detail := 'geen fout';
  exception when others then
    ok := true; detail := sqlerrm;
  end;
  test := 'betaald kan niet worden teruggedraaid';
  return next;

  ------------------------------------------------ 8. RLS: agent kan geen statusregel schrijven
  perform pg_temp.as_user('22222222-2222-2222-2222-222222222222');
  set local role authenticated;
  begin
    insert into public.order_messages (order_id, author_id, kind, body)
    values (v_order, '22222222-2222-2222-2222-222222222222', 'status', 'Geleverd');
    ok := false; detail := 'geen fout';
  exception when others then
    ok := true; detail := sqlerrm;
  end;
  test := 'agent kan geen nep-statusregel in de tijdlijn zetten';
  return next;

  select count(*) into v_count from public.designs;
  ok := v_count > 0;
  test := 'agent ziet de catalogus';
  detail := format('%s designs', v_count);
  return next;

  begin
    insert into public.design_prices (design_id, construction_id, price_per_m2)
    values ('d0000000-0000-0000-0000-000000000001',
            (select id from public.construction_methods where name = 'Handloom'), 1);
    ok := false; detail := 'geen fout';
  exception when others then
    ok := true; detail := sqlerrm;
  end;
  test := 'agent kan geen prijzen invoeren';
  return next;

  reset role;
  perform set_config('request.jwt.claims', '', true);
  return;
end
$fn$;

select * from pg_temp.run_ordering_tests();

rollback;
