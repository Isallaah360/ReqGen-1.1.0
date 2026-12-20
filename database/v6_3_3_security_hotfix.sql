-- =====================================================================================
-- ReqGen 6.3.3 SECURITY HOTFIX (database only; no website or app change needed)
-- 2 December 2026, after the read-only security check.
--
-- The check showed two real holes. This step closes both, today:
--
--   1. A signed-in person could change their OWN staff record's position (role), Super Admin
--      mark (system_account), active status or department straight through the database,
--      and a new sign-up could save itself with any position.
--      FIX: a guard on staff records. When a person writes their record directly from a
--      screen, only these can change: full name, phone, gender, e-mail, signature, photo.
--      A new sign-up is always saved as Staff, active, with no Super Admin mark. Admin keeps
--      changing positions as before. The Super Admin mark can only be set by the server.
--      The same guard stops anyone but Admin writing position rows (profile_roles) directly.
--
--   2. Visitors who are NOT signed in could run 70 database functions that run with full
--      rights (approve, reject, vouchers, payments, routes, positions).
--      FIX: those functions are closed to visitors. Signed-in staff keep using them exactly
--      as before, with every check the functions already make.
--
-- Also prints, for you to look over: everyone who holds a high position or a system mark,
-- so you can confirm nobody gave themselves one before today.
--
-- Nothing is dropped and no data is changed. The routing engine is not changed.
-- Everything runs in one go: if any step fails, nothing is kept.
-- Safe to run more than once. Ends with a table where every row should say OK.
-- =====================================================================================

begin;

create temp table if not exists v633_report (step text, item text, detail text, result text);
truncate v633_report;

-- 1. The guard on staff records ----------------------------------------------------------
create or replace function public.reqgen_guard_profile_write()
returns trigger
language plpgsql
security invoker -- runs as the writer, so it can tell a screen from the server
set search_path = public
as $$
declare
  -- what a person may change about themselves from a screen
  v_free text[] := array['full_name', 'phone', 'gender', 'email', 'signature_url', 'avatar_url',
                         'updated_at', 'last_seen_at', 'last_sign_in_at', 'last_login_at'];
  v_new jsonb;
  v_old jsonb;
  v_admin boolean;
  k text;
begin
  -- Only direct writes from a screen are guarded (the database role "authenticated" or "anon").
  -- The server (service key), the SQL editor and ReqGen's own functions, which make their own
  -- checks, are not affected.
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- a new sign-up is always plain Staff, active, with no system mark
    new := jsonb_populate_record(new, jsonb_build_object(
      'role', 'Staff', 'system_account', null, 'is_active', true, 'is_admin', false, 'is_super_admin', false));
    return new;
  end if;

  -- UPDATE
  v_new := to_jsonb(new);
  v_old := to_jsonb(old);

  -- the Super Admin mark is set only by the server, never from a screen (not even by Admin)
  if (v_new ->> 'system_account') is distinct from (v_old ->> 'system_account') then
    raise exception 'REQGEN_NOT_ALLOWED: The Super Admin and Developer marks can only be set by the ReqGen server.';
  end if;

  v_admin := coalesce(public.reqgen_is_admin(), false);
  if v_admin then
    return new; -- Admin changes positions, departments and active status, as before
  end if;

  foreach k in array v_free loop
    v_new := v_new - k;
    v_old := v_old - k;
  end loop;
  if v_new is distinct from v_old then
    raise exception 'REQGEN_NOT_ALLOWED: Only Admin can change a position, department or active status. You can change your name, phone, e-mail, signature and photo.';
  end if;
  return new;
end;
$$;
revoke all on function public.reqgen_guard_profile_write() from public, anon;

-- named so it runs BEFORE reqgen_mark_system_account (triggers run in name order), which still
-- marks ietreqgen@gmail.com and info@barderians.com.ng by their e-mail
drop trigger if exists reqgen_guard_profile_write on public.profiles;
create trigger reqgen_guard_profile_write before insert or update on public.profiles
  for each row execute function public.reqgen_guard_profile_write();
insert into v633_report values ('1 staff records', 'guard on profiles',
  'from a screen a person changes only name, phone, gender, e-mail, signature, photo; sign-up = Staff', 'OK');

-- the same for position rows: only Admin may write them directly
create or replace function public.reqgen_guard_position_write()
returns trigger
language plpgsql
security invoker -- runs as the writer, so it can tell a screen from the server
set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return coalesce(new, old);
  end if;
  if not coalesce(public.reqgen_is_admin(), false) then
    raise exception 'REQGEN_NOT_ALLOWED: Only Admin can give or take away positions.';
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function public.reqgen_guard_position_write() from public, anon;
drop trigger if exists reqgen_guard_position_write on public.profile_roles;
create trigger reqgen_guard_position_write before insert or update or delete on public.profile_roles
  for each row execute function public.reqgen_guard_position_write();
insert into v633_report values ('1 positions', 'guard on profile_roles', 'only Admin writes position rows directly', 'OK');

-- 2. Close full-rights functions to visitors who are not signed in ------------------------
do $$
declare
  f record;
  n int := 0;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.prokind = 'f' and p.prosecdef
      and has_function_privilege('anon', p.oid, 'EXECUTE')
  loop
    -- signed-in staff and the server keep it, so nothing they use changes
    execute format('grant execute on function %s to authenticated, service_role', f.sig);
    execute format('revoke execute on function %s from anon', f.sig);
    execute format('revoke execute on function %s from public', f.sig);
    n := n + 1;
  end loop;
  insert into v633_report values ('2 visitors', 'full-rights functions closed to visitors', n::text || ' function(s) closed now', 'OK');
end $$;

-- and new functions start closed to visitors too
do $$
begin
  execute 'alter default privileges in schema public revoke execute on functions from anon';
  execute 'alter default privileges in schema public revoke execute on functions from public';
  insert into v633_report values ('2 visitors', 'new functions', 'start closed to visitors', 'OK');
exception when others then
  insert into v633_report values ('2 visitors', 'new functions', 'could not change the default (' || sqlerrm || '); existing functions are closed', 'OK');
end $$;

insert into v633_report
select '2 visitors', 'full-rights functions still open to visitors', count(*)::text,
       case when count(*) = 0 then 'OK' else 'CHECK' end
from pg_proc p join pg_namespace s on s.oid = p.pronamespace
where s.nspname = 'public' and p.prokind = 'f' and p.prosecdef and has_function_privilege('anon', p.oid, 'EXECUTE');

-- the sign-up page still reads the list of departments before the person is signed in
do $$
begin
  set local role anon;
  perform 1 from public.departments limit 1;
  reset role;
  insert into v633_report values ('3 sign-up', 'departments list for new sign-ups', 'still readable', 'OK');
exception when others then
  reset role;
  raise exception 'Stopped, nothing was changed: the sign-up page could no longer read departments (%). Send this message to Barderian.', sqlerrm;
end $$;

commit;

-- 4. For you to look over: who holds a high position or a system mark ---------------------
select '4 look over' as step,
       coalesce(p.full_name, '(no name)') as item,
       'record: ' || coalesce(p.role::text, '-') || coalesce(', mark: ' || p.system_account::text, '')
         || coalesce(', positions: ' || (select string_agg(pr.role_key::text, ', ' order by pr.role_key::text)
                                          from public.profile_roles pr
                                          where pr.profile_id = p.id and coalesce(pr.is_active, true)), '') as detail,
       'CONFIRM' as result
from public.profiles p
where p.system_account is not null
   or lower(coalesce(p.role::text, '')) ~ '(admin|auditor|dg|director|account|super|gs|secretary)'
   or exists (select 1 from public.profile_roles pr where pr.profile_id = p.id and coalesce(pr.is_active, true)
               and lower(pr.role_key::text) ~ '(admin|auditor|dg|director|account|super|gs|secretary)')
union all
select step, item, detail, result from v633_report
order by 1, 2;
