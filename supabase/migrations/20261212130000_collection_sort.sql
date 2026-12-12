-- Vaste volgorde van de collecties (tabs bij Bestellen): Nuance, Strata, Forma,
-- Terra, Flatwave. Nieuwe collecties komen achteraan.
alter table public.collections add column sort integer not null default 100;

update public.collections set sort = case name
  when 'Nuance' then 1
  when 'Strata' then 2
  when 'Forma' then 3
  when 'Terra' then 4
  when 'Flatwave' then 5
  else 100
end;
