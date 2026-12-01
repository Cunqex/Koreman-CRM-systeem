-- Triggerfuncties hebben standaard EXECUTE via PUBLIC. Aanroepen buiten een
-- trigger faalt al, maar ze horen ook niet in /rest/v1/rpc te staan.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
  end loop;
end
$$;
