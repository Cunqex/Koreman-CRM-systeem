-- Tijdlijn: meerdere statuswijzigingen in één transactie krijgen anders exact
-- dezelfde tijd en komen in willekeurige volgorde terug.
alter table public.order_messages alter column created_at set default clock_timestamp();

-- house_account_id() is alleen voor ingelogde gebruikers nodig.
revoke execute on function public.house_account_id() from public, anon;
grant execute on function public.house_account_id() to authenticated;
