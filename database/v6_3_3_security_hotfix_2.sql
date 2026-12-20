-- =====================================================================================
-- ReqGen 6.3.3 SECURITY HOTFIX, PART 2 (database only; no website or app change needed)
-- 2 December 2026. Run AFTER v6_3_3_security_hotfix.sql.
--
-- The function code you sent showed that four routing functions take the acting person's id
-- from the caller and believe it:
--   approve_request_step(p_actor_id), reject_request_step(p_actor_id),
--   assign_request_subhead_and_reserve(p_actor_id), submit_request_with_reservation(p_created_by)
-- So a signed-in staff member could approve or reject a request in the name of the officer
-- holding it (with that officer's signature), or send a request in someone else's name.
-- create_manual_payment_voucher already refuses this; the finance functions check the caller
-- but write whatever id they are given into the bank ledger.
--
-- FIX (the routing engine itself is NOT changed): guards on the records those functions write.
--   1. Request history: a step can only be written in the name of the person signed in.
--   2. New requests: a request can only be created in the name of the person signed in.
--   3. Bank ledger: the "done by" is always the person signed in.
-- The server, the SQL editor and the timed jobs (backup officers) have no signed-in person and
-- are not affected. Everyone acting in their own name, which is every normal use, works as before.
--
-- Also lists the DG and Account steps of the last 60 days, so the DG and Account can confirm
-- each one was really theirs.
--
-- Nothing is dropped and no data is changed. All-or-nothing. Safe to run more than once.
-- =====================================================================================

begin;

create temp table if not exists v633b_report (step text, item text, detail text, result text);
truncate v633b_report;

-- 1. Request history: only in your own name -----------------------------------------------
create or replace function public.reqgen_guard_history_actor()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is not null and new.action_by is not null and new.action_by <> v_me then
    raise exception 'REQGEN_NOT_YOURS: You can only approve, reject or act on a request in your own name.';
  end if;
  return new;
end;
$$;
revoke all on function public.reqgen_guard_history_actor() from public, anon;
drop trigger if exists reqgen_guard_history_actor on public.request_history;
create trigger reqgen_guard_history_actor before insert on public.request_history
  for each row execute function public.reqgen_guard_history_actor();
insert into v633b_report values ('1 request steps', 'guard on request_history', 'a step is written only in the name of the person signed in', 'OK');

-- 2. New requests: only in your own name ---------------------------------------------------
create or replace function public.reqgen_guard_request_owner()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is not null and new.created_by is not null and new.created_by <> v_me then
    raise exception 'REQGEN_NOT_YOURS: You can only send a request in your own name.';
  end if;
  return new;
end;
$$;
revoke all on function public.reqgen_guard_request_owner() from public, anon;
drop trigger if exists reqgen_guard_request_owner on public.requests;
create trigger reqgen_guard_request_owner before insert on public.requests
  for each row execute function public.reqgen_guard_request_owner();
insert into v633b_report values ('2 new requests', 'guard on requests', 'a request is created only in the name of the person signed in', 'OK');

-- 3. Bank ledger: "done by" is always the person signed in -----------------------------------
do $$
begin
  if to_regclass('public.iet_bank_ledger') is null then
    insert into v633b_report values ('3 bank ledger', 'iet_bank_ledger', 'not in this database', 'OK');
    return;
  end if;
  execute $f$
    create or replace function public.reqgen_stamp_ledger_actor()
    returns trigger
    language plpgsql
    security invoker
    set search_path = public
    as $b$
    begin
      if auth.uid() is not null then
        new.created_by := auth.uid();
      end if;
      return new;
    end;
    $b$;
  $f$;
  execute 'revoke all on function public.reqgen_stamp_ledger_actor() from public, anon';
  execute 'drop trigger if exists reqgen_stamp_ledger_actor on public.iet_bank_ledger';
  execute 'create trigger reqgen_stamp_ledger_actor before insert on public.iet_bank_ledger for each row execute function public.reqgen_stamp_ledger_actor()';
  insert into v633b_report values ('3 bank ledger', 'iet_bank_ledger', '"done by" is always the person signed in', 'OK');
end $$;

commit;

-- 4. For the DG and Account to confirm: their steps in the last 60 days ---------------------
select '4 confirm' as step,
       coalesce(r.request_no, '-') || '  ' || to_char(h.created_at at time zone 'Africa/Lagos', 'DD Mon YYYY HH12:MI AM') as item,
       coalesce(h.actor_name, '-') || ' (' || coalesce(h.actor_role_name, h.actor_role_key, '-') || '): '
         || coalesce(h.action_type, '-') || ' at ' || coalesce(h.from_stage, '-') || ', amount ' || coalesce(r.amount::text, '-') as detail,
       'CONFIRM' as result
from public.request_history h
join public.requests r on r.id = h.request_id
where h.created_at > now() - interval '60 days'
  and public.reqgen_key(h.from_stage) in ('dg', 'account')
  and public.reqgen_key(h.action_type) in ('approve', 'approved', 'reject', 'rejected')
union all
select step, item, detail, result from v633b_report
order by 1, 2;
