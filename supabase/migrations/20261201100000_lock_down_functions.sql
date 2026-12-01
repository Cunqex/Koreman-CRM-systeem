-- Functierechten dichtzetten.
--
-- Supabase geeft anon en authenticated standaard EXECUTE op elke nieuwe
-- functie in public. Een `revoke ... from public` haalt dat niet weg, want die
-- rechten staan per rol. Gevolg: iedereen zonder login kon via
-- /rest/v1/rpc/... functies als notify_admins, notify_user of
-- run_daily_notifications aanroepen.
--
-- - anon: nergens meer bij. Alle RLS-policies zijn `to authenticated`.
-- - authenticated: alleen de helpers die RLS en de frontend nodig hebben.
--   Triggerfuncties en meldingsfuncties zijn intern; triggers vuren ook zonder
--   EXECUTE-recht van de gebruiker.

revoke execute on all functions in schema public from anon;
alter default privileges in schema public revoke execute on functions from anon;

do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and (
        p.proname like 'fn\_%'
        or p.proname in (
          'notify_admins',
          'notify_user',
          'notify_inactive_architects',
          'notify_due_follow_ups',
          'notify_contract_year_end',
          'run_daily_notifications'
        )
      )
  loop
    execute format('revoke execute on function %s from authenticated', r.sig);
  end loop;
end
$$;

-- Vaste search_path op de functies die de linter aanwijst.
alter function public.set_updated_at() set search_path = public;
alter function public.storage_architect_id(text) set search_path = public;
alter function public.storage_agent_id(text) set search_path = public;

do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname = 'contract_year_for'
  loop
    execute format('alter function %s set search_path = public', r.sig);
  end loop;
end
$$;
