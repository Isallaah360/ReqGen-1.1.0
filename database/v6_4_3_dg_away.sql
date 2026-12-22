-- =====================================================================================
-- ReqGen 6.4.3: the DG is away (owner's instruction, 22 December 2026)
--
-- The owner asked: while the DG is travelling, Registry (and the Super Admin) can hand
-- everything waiting for the DG to the Acting for the DG (Alhaji Nuru), who approves the
-- requests and signs the payment vouchers in the DG's place until the DG is back.
--
-- What already existed (Routing Engine, since 3.0.5) and is used as it is:
--   * Routing Engine › Backups › DG: the "Acting for DG" backup (a General Secretary).
--   * Marking an officer Away; approve_request_step already accepts a DG backup at the DG
--     step ("acting DG") for a request that is with him.
--   The Routing Engine and approve_request_step are NOT changed.
--
-- What this file adds:
--   1. reqgen_acting_dg_people(): who acts for the DG now (only while the DG is marked away):
--      the active DG backups of the Routing Engine, and the General Secretary set there.
--   2. reqgen_dg_away(): Registry or the Super Admin marks the DG away until a date (or back).
--      Every request waiting at the DG step moves at once to the Acting for the DG, with a
--      history line and an app notice. Payment vouchers need no move: see 3.
--   3. reqgen_pv_sign: while the DG is away, the Acting for the DG may sign, stamp and
--      authorise a voucher waiting for the DG. The voucher and its history say
--      "<name> (for the DG)". Only the DG check is widened; everything else is the live code.
--   4. get_payment_vouchers_assigned_to_me: the Acting for the DG sees those vouchers.
--   5. reqgen_am_acting_dg(): tells the screens whether the person signed in acts for the DG.
--
-- When the DG is back (marked available), all of this stops by itself.
-- Nothing is dropped and no existing row is changed except the requests it hands over.
-- Ends with a table where every row should say OK.
-- =====================================================================================

create temp table if not exists v643_report (step text, item text, detail text, result text);
delete from v643_report;

-- helper: a person's name (the same as in 6.4.1; here too, so this file runs on its own)
create or replace function public.reqgen_rw_name(p_id uuid)
returns text language sql stable security definer set search_path = public as $fn$
  select nullif(trim(full_name), '') from public.profiles where id = p_id;
$fn$;
revoke all on function public.reqgen_rw_name(uuid) from public, anon, authenticated;

-- 1. who is the DG, and who acts for him -----------------------------------------------------
create or replace function public.reqgen_dg_user()
returns uuid language sql stable security definer set search_path = public as $fn$
  select coalesce(
    (select nullif(value, '')::uuid from public.app_settings where key = 'DG_USER_ID' and value ~ '^[0-9a-fA-F-]{36}$'),
    (select p.id from public.profiles p where coalesce(p.is_active, true) and public.reqgen_pv_user_has_role(p.id, array['dg', 'directorgeneral']) order by p.full_name limit 1));
$fn$;
revoke all on function public.reqgen_dg_user() from public, anon;

-- the people set to stand in for the DG (whether or not he is away now)
create or replace function public.reqgen_dg_standins()
returns table (id uuid, full_name text, rank integer)
language sql stable security definer set search_path = public as $fn$
  select p.id, p.full_name, min(x.rank)::int
    from (
      select b.user_id as uid, b.priority + (case when b.dept_id is null then 0 else 10 end) as rank
        from public.reqgen_stage_backups b
       where b.is_active and public.reqgen_key(b.stage) = 'dg'
      union all
      select nullif(s.value, '')::uuid, 50 from public.app_settings s
       where s.key = 'GENSEC_USER_ID' and s.value ~ '^[0-9a-fA-F-]{36}$'
    ) x
    join public.profiles p on p.id = x.uid and coalesce(p.is_active, true)
   where p.id is distinct from public.reqgen_dg_user()
   group by p.id, p.full_name
   order by 3, 2;
$fn$;
revoke all on function public.reqgen_dg_standins() from public, anon;

create or replace function public.reqgen_acting_dg_people()
returns table (id uuid, full_name text)
language sql stable security definer set search_path = public as $fn$
  select s.id, s.full_name from public.reqgen_dg_standins() s
   where public.reqgen_dg_user() is not null and not public.reqgen_is_available(public.reqgen_dg_user());
$fn$;
revoke all on function public.reqgen_acting_dg_people() from public, anon;

create or replace function public.reqgen_is_acting_dg(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $fn$
  select p_user is not null and exists (select 1 from public.reqgen_acting_dg_people() a where a.id = p_user);
$fn$;
revoke all on function public.reqgen_is_acting_dg(uuid) from public, anon;

create or replace function public.reqgen_am_acting_dg()
returns json language sql stable security definer set search_path = public as $fn$
  select json_build_object(
    'acting', public.reqgen_is_acting_dg(auth.uid()),
    'dg_away', public.reqgen_dg_user() is not null and not public.reqgen_is_available(public.reqgen_dg_user()),
    'dg_name', public.reqgen_rw_name(public.reqgen_dg_user()));
$fn$;
revoke all on function public.reqgen_am_acting_dg() from public, anon;
grant execute on function public.reqgen_am_acting_dg() to authenticated;
insert into v643_report values ('1 acting', 'reqgen_acting_dg_people', 'DG backups (Routing Engine) and the General Secretary, only while the DG is away', 'OK');

-- 2. Registry (or the Super Admin): the DG is away / back ------------------------------------
create or replace function public.reqgen_dg_status()
returns json language plpgsql stable security definer set search_path = public as $fn$
declare v_dg uuid := public.reqgen_dg_user(); a record;
begin
  if not public.reqgen_is_registry() then raise exception 'This is for the PA to the DG (Registry) and the Super Admin.'; end if;
  select * into a from public.reqgen_officer_availability where user_id = v_dg;
  return json_build_object(
    'dg_id', v_dg, 'dg_name', public.reqgen_rw_name(v_dg),
    'away', v_dg is not null and not public.reqgen_is_available(v_dg),
    'away_until', a.away_until, 'note', a.note,
    'standins', coalesce((select json_agg(json_build_object('id', s.id, 'name', s.full_name) order by s.rank) from public.reqgen_dg_standins() s), '[]'::json),
    'waiting_requests', (select count(*) from public.requests r where r.current_owner = v_dg and public.reqgen_key(r.current_stage) = 'dg'
                           and coalesce(r.status, '') not in ('Draft', 'Paid', 'Completed', 'Rejected', 'Cancelled', 'Deleted')),
    'with_standin', (select count(*) from public.requests r where public.reqgen_key(r.current_stage) = 'dg'
                           and r.current_owner in (select s.id from public.reqgen_dg_standins() s)
                           and coalesce(r.status, '') not in ('Draft', 'Paid', 'Completed', 'Rejected', 'Cancelled', 'Deleted')),
    'waiting_vouchers', (select count(*) from public.payment_vouchers v where v.status = 'Pending DG Authorisation'));
end;
$fn$;
revoke all on function public.reqgen_dg_status() from public, anon;
grant execute on function public.reqgen_dg_status() to authenticated;

create or replace function public.reqgen_dg_away(p_away boolean, p_until date default null, p_note text default null, p_bring_back boolean default false)
returns json language plpgsql security definer set search_path = public as $fn$
declare
  v_dg uuid := public.reqgen_dg_user(); v_to uuid; v_to_name text; v_me text; v_dg_name text;
  r record; v_moved int := 0; v_ids uuid[] := '{}'; v_pv int;
begin
  if not public.reqgen_is_registry() then raise exception 'Only the PA to the DG (Registry) and the Super Admin can do this.'; end if;
  if v_dg is null then raise exception 'REQGEN_INPUT: No Director General is set (Routing Engine).'; end if;
  v_me := coalesce(public.reqgen_rw_name(auth.uid()), 'Registry');
  v_dg_name := coalesce(public.reqgen_rw_name(v_dg), 'the DG');
  perform set_config('reqgen.dgaway', 'on', true);

  if p_away then
    if p_until is not null and p_until < current_date then raise exception 'REQGEN_INPUT: The return date is already past.'; end if;
    select s.id, s.full_name into v_to, v_to_name from public.reqgen_dg_standins() s
     where exists (select 1 from public.reqgen_stage_backups b where b.is_active and b.user_id = s.id and public.reqgen_key(b.stage) = 'dg')
     order by s.rank limit 1;
    if v_to is null then
      raise exception 'REQGEN_INPUT: Nobody is set to act for the DG. The Super Admin adds him in Routing Engine › Backups › DG (+ Add backup).';
    end if;
    insert into public.reqgen_officer_availability (user_id, is_away, away_from, away_until, note, updated_at, updated_by)
    values (v_dg, true, current_date, p_until, coalesce(nullif(trim(p_note), ''), 'Away'), now(), auth.uid())
    on conflict (user_id) do update set is_away = true, away_from = current_date, away_until = excluded.away_until,
      note = excluded.note, updated_at = now(), updated_by = auth.uid();

    for r in
      select q.id, q.request_no, q.current_stage from public.requests q
       where q.current_owner = v_dg and public.reqgen_key(q.current_stage) = 'dg'
         and coalesce(q.status, '') not in ('Draft', 'Paid', 'Completed', 'Rejected', 'Cancelled', 'Deleted')
       for update
    loop
      update public.requests set current_owner = v_to, updated_at = now() where id = r.id;
      insert into public.request_history (request_id, action_type, action_by, actor_name, actor_role_key, actor_role_name, from_stage, to_stage, comment, created_at)
      values (r.id, 'Reassigned', auth.uid(), v_me, 'registry', 'Registry', r.current_stage, r.current_stage,
              'The DG is away' || coalesce(' until ' || to_char(p_until, 'FMDD Mon YYYY'), '') || '. Handed by ' || v_me || ' to ' || coalesce(v_to_name, 'the officer') || ', acting for the DG.', now());
      insert into public.notifications (user_id, title, message, link, is_read, created_at)
      values (v_to, 'Request for the DG: ' || coalesce(r.request_no, ''), coalesce(r.request_no, 'A request') || ' is now with you, acting for the DG while he is away.', '/requests/' || r.id, false, now());
      v_moved := v_moved + 1; v_ids := v_ids || r.id;
    end loop;

    select count(*) into v_pv from public.payment_vouchers where status = 'Pending DG Authorisation';
    if v_pv > 0 then
      insert into public.notifications (user_id, title, message, link, is_read, created_at)
      values (v_to, v_pv || ' payment voucher(s) for the DG', 'While the DG is away you sign, stamp and authorise them for the DG.', '/approvals/vouchers', false, now());
    end if;
    return json_build_object('away', true, 'acting_id', v_to, 'acting_name', v_to_name, 'moved', v_moved, 'request_ids', v_ids, 'vouchers', v_pv, 'until', p_until);
  end if;

  -- the DG is back
  update public.reqgen_officer_availability set is_away = false, updated_at = now(), updated_by = auth.uid() where user_id = v_dg;
  if p_bring_back then
    for r in
      select q.id, q.request_no, q.current_stage, q.current_owner from public.requests q
       where public.reqgen_key(q.current_stage) = 'dg' and q.current_owner in (select s.id from public.reqgen_dg_standins() s)
         and coalesce(q.status, '') not in ('Draft', 'Paid', 'Completed', 'Rejected', 'Cancelled', 'Deleted')
       for update
    loop
      update public.requests set current_owner = v_dg, updated_at = now() where id = r.id;
      insert into public.request_history (request_id, action_type, action_by, actor_name, actor_role_key, actor_role_name, from_stage, to_stage, comment, created_at)
      values (r.id, 'Reassigned', auth.uid(), v_me, 'registry', 'Registry', r.current_stage, r.current_stage,
              'The DG is back. Handed back to ' || v_dg_name || ' by ' || v_me || '.', now());
      v_moved := v_moved + 1; v_ids := v_ids || r.id;
    end loop;
  end if;
  return json_build_object('away', false, 'moved', v_moved, 'request_ids', v_ids);
end;
$fn$;
revoke all on function public.reqgen_dg_away(boolean, date, text, boolean) from public, anon;
grant execute on function public.reqgen_dg_away(boolean, date, text, boolean) to authenticated;
insert into v643_report values ('2 away', 'reqgen_dg_away, reqgen_dg_status', 'Registry and the Super Admin only; moves only requests waiting at the DG step', 'OK');

-- 3. vouchers: the Acting for the DG signs for the DG while he is away ------------------------
create or replace function public.reqgen_pv_sign(p_voucher_id uuid, p_comment text default null::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor public.profiles%rowtype;
  v_pv public.payment_vouchers%rowtype;
  v_name text;
  v_from text;
  v_to text;
  v_action text;
  v_link text;
  v_role text;
begin
  select * into v_actor from public.profiles where id = auth.uid();
  if not found then
    raise exception 'Profile not found.';
  end if;

  select * into v_pv from public.payment_vouchers where id = p_voucher_id for update;
  if not found then
    raise exception 'Payment voucher not found.';
  end if;

  if nullif(trim(coalesce(v_actor.signature_url, '')), '') is null then
    raise exception 'Your signature is missing. Please upload your signature on your Profile page before signing.';
  end if;

  v_name := coalesce(nullif(trim(v_actor.full_name), ''), v_actor.email, 'Officer');
  v_from := coalesce(v_pv.status, '');
  v_link := '/approvals/vouchers/' || p_voucher_id::text;

  if v_from = 'Pending Check' then
    if not public.reqgen_pv_user_has_role(v_actor.id, array['auditor']) then
      raise exception 'This voucher is waiting for the Auditor''s check.';
    end if;
    if v_pv.prepared_by = v_actor.id then
      raise exception 'The officer who prepared this voucher cannot also check it.';
    end if;
    if v_pv.current_signing_owner is not null and v_pv.current_signing_owner <> v_actor.id then
      raise exception 'This voucher was assigned to % for checking.',
        coalesce((select full_name from public.profiles where id = v_pv.current_signing_owner), 'another Auditor');
    end if;
    update public.payment_vouchers set
      checked_by = v_actor.id, checked_by_name = v_name,
      checked_signature_url = v_actor.signature_url, checked_at = now(),
      status = 'Pending Counter Signature', signing_stage = 'Awaiting Counter Signature',
      current_signing_owner = v_pv.cheque_counter_signed_by, updated_at = now()
    where id = p_voucher_id;
    v_to := 'Pending Counter Signature'; v_action := 'Check';
    if v_pv.cheque_counter_signed_by is not null then
      perform public.reqgen_pv_notify_user(v_pv.cheque_counter_signed_by, 'PV ' || v_pv.voucher_no || ' is waiting for your counter signature', v_link);
    else
      perform public.reqgen_pv_notify_user(v_pv.prepared_by, 'PV ' || v_pv.voucher_no || ' was checked. Please choose the Counter Signer.', v_link);
    end if;

  -- 'Pending Cheque Signature' is the pre-v3.1.14 step; it is handled as the counter signature.
  elsif v_from in ('Pending Counter Signature', 'Pending Cheque Signature') then
    if v_pv.cheque_counter_signed_by is null then
      raise exception 'The Account Officer has not yet chosen the Counter Signer.';
    end if;
    if v_pv.cheque_counter_signed_by is distinct from v_actor.id then
      raise exception 'Only the selected Counter Signer (%) can counter-sign this voucher now.', coalesce(v_pv.cheque_counter_signed_by_name, 'not assigned');
    end if;
    update public.payment_vouchers set
      cheque_counter_signed_by_name = v_name, cheque_counter_signed_signature_url = v_actor.signature_url,
      cheque_counter_signed_at = now(),
      status = 'Pending DG Authorisation', signing_stage = 'Awaiting DG Authorisation',
      current_signing_owner = null, updated_at = now()
    where id = p_voucher_id;
    v_to := 'Pending DG Authorisation'; v_action := 'Counter Sign';
    perform public.reqgen_pv_notify_role(array['dg', 'directorgeneral'], 'PV ' || v_pv.voucher_no || ' is waiting for your signature and authorisation', v_link);
    -- 6.4.3: while the DG is away, the Acting for the DG is told too
    insert into public.notifications (user_id, title, link, is_read)
    select a.id, 'PV ' || v_pv.voucher_no || ' is waiting for your signature and authorisation (for the DG)', v_link, false
      from public.reqgen_acting_dg_people() a;

  elsif v_from = 'Pending DG Authorisation' then
    if not public.reqgen_pv_user_has_role(v_actor.id, array['dg', 'directorgeneral']) then
      -- 6.4.3: while the DG is marked away, the Acting for the DG signs for him
      if not public.reqgen_is_acting_dg(v_actor.id) then
        raise exception 'Only the Director General (or, while he is away, the Acting for the DG) can sign and authorise this voucher.';
      end if;
      v_name := v_name || ' (for the DG)';
      v_role := 'Acting for the DG';
    end if;
    -- v3.1.14: one click — the DG's signature goes on the cheque AND authorises.
    update public.payment_vouchers set
      cheque_signed_by = coalesce(case when v_pv.cheque_signed_at is not null then v_pv.cheque_signed_by end, v_actor.id),
      cheque_signed_by_name = coalesce(case when v_pv.cheque_signed_at is not null then v_pv.cheque_signed_by_name end, v_name),
      cheque_signed_signature_url = coalesce(case when v_pv.cheque_signed_at is not null then v_pv.cheque_signed_signature_url end, v_actor.signature_url),
      cheque_signed_at = coalesce(v_pv.cheque_signed_at, now()),
      authorized_by = v_actor.id, authorized_by_name = v_name,
      authorized_signature_url = v_actor.signature_url, authorized_at = now(),
      status = 'Authorized', signing_stage = 'Fully Signed',
      current_signing_owner = null, updated_at = now()
    where id = p_voucher_id;
    v_to := 'Authorized'; v_action := 'Sign & Authorise';
    perform public.reqgen_pv_notify_user(v_pv.prepared_by, 'PV ' || v_pv.voucher_no || ' is signed and authorised by the DG — ready to pay and print', v_link);

  else
    raise exception 'This voucher is not waiting for a signature (status: %).', coalesce(nullif(v_from, ''), 'unknown');
  end if;

  insert into public.payment_voucher_history (
    voucher_id, request_id, action_by, actor_id, actor_name, actor_role, actor_signature_url,
    action_type, from_status, to_status, comment
  ) values (
    p_voucher_id, v_pv.request_id, v_actor.id, v_actor.id, v_name, coalesce(v_role, v_actor.role, 'Officer'),
    v_actor.signature_url, v_action, v_from, v_to, nullif(trim(coalesce(p_comment, '')), '')
  );

  return json_build_object('ok', true, 'voucher_id', p_voucher_id, 'voucher_no', v_pv.voucher_no,
    'from_status', v_from, 'status', v_to);
end;
$function$;
insert into v643_report values ('3 vouchers', 'reqgen_pv_sign', 'DG check widened to the Acting for the DG while the DG is away; signs as "<name> (for the DG)"', 'OK');

-- 4. the Acting for the DG sees the vouchers waiting for the DG -------------------------------
CREATE OR REPLACE FUNCTION public.get_payment_vouchers_assigned_to_me()
 RETURNS TABLE(id uuid, voucher_no text, request_no text, payee_name text, amount numeric, disbursement_mode text, status text, signing_stage text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return query
  select pv.id, pv.voucher_no, pv.request_no, pv.payee_name, coalesce(pv.total_amount, pv.amount),
         pv.disbursement_mode, pv.status, pv.signing_stage, pv.created_at
  from public.payment_vouchers pv
  where (pv.current_signing_owner = auth.uid() and pv.status like 'Pending%')
     or (pv.status = 'Pending Check' and pv.current_signing_owner is null
         and public.reqgen_pv_user_has_role(auth.uid(), array['auditor'])
         and pv.prepared_by is distinct from auth.uid())
     or (pv.status in ('Pending Counter Signature', 'Pending Cheque Signature') and pv.cheque_counter_signed_by = auth.uid())
     or (pv.status in ('Pending Counter Signature', 'Pending Cheque Signature') and pv.cheque_counter_signed_by is null and pv.prepared_by = auth.uid())
     or (pv.status = 'Pending DG Authorisation' and public.reqgen_pv_user_has_role(auth.uid(), array['dg', 'directorgeneral']))
     or (pv.status = 'Pending DG Authorisation' and public.reqgen_is_acting_dg(auth.uid()))  -- 6.4.3
  order by pv.created_at desc;
end;
$function$;
insert into v643_report values ('4 list', 'get_payment_vouchers_assigned_to_me', 'includes vouchers waiting for the DG, for the Acting for the DG', 'OK');

-- 5. checks ------------------------------------------------------------------------------------
insert into v643_report
select '5 check', 'the DG', coalesce(public.reqgen_rw_name(public.reqgen_dg_user()), 'NOT SET'), case when public.reqgen_dg_user() is null then 'CHECK' else 'OK' end;
insert into v643_report
select '5 check', 'set to act for the DG', coalesce(string_agg(s.full_name, ', ' order by s.rank), 'nobody yet: Routing Engine › Backups › DG › + Add backup'),
       case when count(*) > 0 then 'OK' else 'CHECK' end
  from public.reqgen_dg_standins() s;
insert into v643_report
select '5 check', 'DG away now', case when public.reqgen_dg_user() is not null and not public.reqgen_is_available(public.reqgen_dg_user()) then 'yes' else 'no' end, 'OK';

select * from v643_report order by step, item;
