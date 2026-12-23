-- =====================================================================================
-- ReqGen 6.4.6: the officer acting for the DG has every right of the DG while the DG is away
-- (owner, 23 Dec 2026). When the DG is marked back, the rights go back to the DG by themselves.
-- Also: changing position works with every spelling of a position, and the DG (or the officer
-- acting for him) can delete a request that is with him, with a reason.
-- Safe to run twice. Nothing is dropped. Replaces the 6.4.6 hotfix run earlier (it is included).
-- =====================================================================================

-- 1. Who really holds a position (unchanged rule, new name) ----------------------------------
create or replace function public.reqgen_role_held(p_user_id uuid, p_keys text[])
returns boolean language sql stable security definer set search_path = public as $fn$
  select exists (select 1 from public.profiles p where p.id = p_user_id and public.pv_role_key(p.role) = any(p_keys))
      or exists (select 1 from public.profile_roles pr where pr.profile_id = p_user_id and coalesce(pr.is_active, true) and public.pv_role_key(pr.role_key) = any(p_keys));
$fn$;
revoke all on function public.reqgen_role_held(uuid, text[]) from public, anon;

-- 2. The DG and the officer acting for him (no loops: uses only reqgen_role_held) --------------
create or replace function public.reqgen_dg_user()
returns uuid language sql stable security definer set search_path = public as $fn$
  select coalesce(
    (select nullif(value, '')::uuid from public.app_settings where key = 'DG_USER_ID' and value ~ '^[0-9a-fA-F-]{36}$'),
    (select p.id from public.profiles p where coalesce(p.is_active, true) and public.reqgen_role_held(p.id, array['dg', 'directorgeneral']) order by p.full_name limit 1));
$fn$;
revoke all on function public.reqgen_dg_user() from public, anon;

-- true only while the DG is away, for the DG backups (Routing Engine) and the General Secretary setting
create or replace function public.reqgen_acting_dg_now(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $fn$
  with dg as (select public.reqgen_dg_user() as id)
  select p_user is not null
     and (select id from dg) is not null
     and p_user is distinct from (select id from dg)
     and not public.reqgen_is_available((select id from dg))
     and (exists (select 1 from public.reqgen_stage_backups b where b.is_active and b.user_id = p_user and public.reqgen_key(b.stage) = 'dg')
          or exists (select 1 from public.app_settings s where s.key = 'GENSEC_USER_ID' and s.value = p_user::text));
$fn$;
revoke all on function public.reqgen_acting_dg_now(uuid) from public, anon;
grant execute on function public.reqgen_acting_dg_now(uuid) to authenticated;

-- 3. Every check for the DG position now also accepts the officer acting for him ----------------
create or replace function public.reqgen_pv_user_has_role(p_user_id uuid, p_keys text[])
returns boolean language sql stable security definer set search_path = public as $fn$
  select public.reqgen_role_held(p_user_id, p_keys)
      or (('dg' = any(p_keys) or 'directorgeneral' = any(p_keys)) and public.reqgen_acting_dg_now(p_user_id));
$fn$;

create or replace function public.current_user_has_any_role(p_role_keys text[])
returns boolean language plpgsql stable security definer set search_path = public as $fn$
declare v_user_id uuid := auth.uid(); v_old_role text; v_has_role boolean;
begin
  if v_user_id is null then return false; end if;
  select lower(replace(replace(coalesce(p.role, ''), ' ', ''), '_', '')) into v_old_role from public.profiles p where p.id = v_user_id;
  if v_old_role = any(p_role_keys) then return true; end if;
  select exists (select 1 from public.profile_roles pr where pr.profile_id = v_user_id and pr.is_active = true and pr.role_key = any(p_role_keys)) into v_has_role;
  if coalesce(v_has_role, false) then return true; end if;
  -- 6.4.6: the officer acting for the DG while he is away
  return ('dg' = any(p_role_keys) or 'directorgeneral' = any(p_role_keys)) and public.reqgen_acting_dg_now(v_user_id);
end;
$fn$;

create or replace function public.reqgen_actor_role_for_stage(p_actor_id uuid, p_stage text)
returns table(actor_role_key text, actor_role_name text)
language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  v_stage text := public.reqgen_key(p_stage);
  v_wanted text[];
  v_profile_role text;
begin
  v_wanted := case
    when v_stage = 'po' then array['po']
    when v_stage = 'dod' then array['dod', 'director']
    when v_stage = 'dinadmin' then array['dinadmin', 'dinadmin1', 'dinadmin2', 'dinadmin3']
    when v_stage = 'registrar' then array['registrar']
    when v_stage = 'hod' then array['hod']
    when v_stage = 'hr' then array['hr', 'hrofficer1', 'hrofficer2', 'hrofficer3']
    when v_stage = 'dg' then array['dg']
    when v_stage = 'account' then array['accountofficer', 'account', 'accounts']
    when v_stage = 'hrfiling' then array['hr', 'hrofficer1', 'hrofficer2', 'hrofficer3']
    else array[]::text[]
  end;

  return query
    select pr.role_key::text, pr.role_name::text
    from public.profile_roles pr
    where pr.profile_id = p_actor_id and coalesce(pr.is_active, true)
      and public.reqgen_key(pr.role_key) = any (v_wanted)
    order by pr.is_primary desc, pr.role_name asc
    limit 1;
  if found then return; end if;

  select p.role into v_profile_role from public.profiles p where p.id = p_actor_id;
  if public.reqgen_key(v_profile_role) = any (v_wanted) then
    actor_role_key := public.reqgen_key(v_profile_role);
    actor_role_name := coalesce(v_profile_role, 'Staff');
    return next; return;
  end if;

  -- 6.4.6: while the DG is away, the officer acting for him signs as "Acting for the DG"
  if v_stage = 'dg' and public.reqgen_acting_dg_now(p_actor_id) then
    actor_role_key := 'dg';
    actor_role_name := 'Acting for the DG';
    return next; return;
  end if;

  if v_stage <> 'account' and (
       exists (select 1 from public.reqgen_stage_backups b
               where b.is_active and b.user_id = p_actor_id
                 and public.reqgen_key(b.stage) = case when v_stage = 'hrfiling' then 'hr' else v_stage end)
    or (v_stage = 'dod' and exists (select 1 from public.departments d where d.director_user_id = p_actor_id))
    or (v_stage = 'hod' and exists (select 1 from public.departments d where d.hod_user_id = p_actor_id))
    or (v_stage = 'po'  and exists (select 1 from public.departments d where d.po_id = p_actor_id))
    or exists (select 1 from public.app_settings s
               where nullif(s.value, '') = p_actor_id::text
                 and s.key = case v_stage when 'dg' then 'DG_USER_ID' when 'hr' then 'HR_USER_ID' when 'hrfiling' then 'HR_USER_ID'
                                          when 'registrar' then 'REGISTRAR_USER_ID' when 'dinadmin' then 'DIN_ADMIN_USER_ID' else '-' end)
  ) then
    actor_role_key := coalesce(nullif(public.reqgen_key(v_profile_role), ''), 'staff');
    actor_role_name := coalesce(nullif(trim(v_profile_role), ''), 'Officer') || ' (acting ' || p_stage || ')';
    return next;
  end if;
end;
$function$;

-- 4. Direct requests at the DG step (the hotfix, kept) -----------------------------------------
create or replace function public.reqgen_direct_act(p_request_id uuid, p_action text, p_comment text default null,
                                                    p_to uuid default null, p_account_officer uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  r public.requests%rowtype;
  mep public.profiles%rowtype;
  t public.profiles%rowtype;
  v_act text := lower(trim(coalesce(p_action, '')));
  v_stage text;
  v_dg uuid;
  v_sig text;
  v_note text := nullif(trim(coalesce(p_comment, '')), '');
  v_lbl text := 'Director General';
  v_dgname text;
  v_alt uuid;
begin
  if me is null then raise exception 'Please sign in again.'; end if;
  select * into r from public.requests where id = p_request_id for update;
  if not found then raise exception 'Request not found.'; end if;
  if r.direct_to is null then raise exception 'This is not a direct request.'; end if;
  if r.current_owner is distinct from me then raise exception 'This request is not with you.'; end if;
  select * into mep from public.profiles where id = me;
  v_sig := nullif(trim(coalesce(mep.signature_url, '')), '');
  v_stage := upper(regexp_replace(coalesce(r.current_stage, ''), '[\s_-]+', '', 'g'));
  if v_sig is null and v_act <> 'resend' then raise exception 'Add your signature in My Account first.'; end if;
  if v_act in ('return', 'decline') and v_note is null then raise exception 'Write the reason.'; end if;

  -- the writer resends after a return
  if v_act = 'resend' then
    if r.created_by <> me or r.status <> 'Returned for correction' then raise exception 'Only the writer resends a returned request.'; end if;
    update public.requests set current_owner = r.direct_to, status = 'Pending Review', current_stage = 'Submitted', updated_at = now() where id = r.id;
    perform public.reqgen_direct_log(r.id, 'Resubmitted', 'Submitted', 'Submitted', coalesce(v_note, 'Corrected and sent again.'), mep.signature_url, 'Staff / Requester');
    perform public.reqgen_direct_notify(r.direct_to, r.id, 'New request awaits your approval', r.request_no || ' was corrected and sent back to you.');
    return jsonb_build_object('ok', true, 'new_stage', 'Submitted', 'new_status', 'Pending Review', 'new_owner', r.direct_to);
  end if;

  if v_stage = 'SUBMITTED' then
    if v_act = 'forward' then
      select * into t from public.profiles where id = p_to;
      if not found or coalesce(t.is_active, true) = false or coalesce(to_jsonb(t)->>'system_account', '') <> '' or p_to in (me, r.created_by) then
        raise exception 'Choose another active staff member.';
      end if;
      update public.requests set current_owner = p_to, direct_to = p_to, updated_at = now() where id = r.id;
      perform public.reqgen_direct_log(r.id, 'Forwarded', 'Submitted', 'Submitted', 'Forwarded to ' || t.full_name || coalesce('. ' || v_note, '.'), v_sig, 'Addressed officer');
      perform public.reqgen_direct_notify(p_to, r.id, 'New request awaits your approval', r.request_no || ': forwarded to you by ' || coalesce(mep.full_name, 'an officer') || '.');
      return jsonb_build_object('ok', true, 'new_stage', 'Submitted', 'new_status', r.status, 'new_owner', p_to);
    elsif v_act = 'to_dg' then
      if coalesce(r.amount, 0) > 0 then
        if p_account_officer is null or not public.reqgen_pv_user_has_role(p_account_officer, array['accountofficer', 'account']) then
          raise exception 'Choose the Account Officer who will treat this money request.';
        end if;
      end if;
      select p.id into v_dg from public.profiles p
       where coalesce(p.is_active, true) and coalesce(to_jsonb(p)->>'system_account', '') = '' and public.reqgen_pv_user_has_role(p.id, array['dg'])
       order by (select coalesce(bool_or(pr.is_primary), false) from public.profile_roles pr where pr.profile_id = p.id and public.pv_role_key(pr.role_key) = 'dg') desc, p.full_name
       limit 1;
      begin select a.id into v_alt from public.reqgen_acting_dg_people() a where a.id <> me limit 1; exception when others then v_alt := null; end;
      if v_alt is not null then v_dg := v_alt; end if;
      if v_dg is null then raise exception 'No active Director General is set up in ReqGen.'; end if;
      if v_dg = me then raise exception 'You are the Director General: approve it from the DG step instead.'; end if;
      update public.requests set current_stage = 'DG', status = 'Pending DG Approval', current_owner = v_dg, direct_forwarded_by = me,
             assigned_account_officer_id = case when coalesce(r.amount, 0) > 0 then p_account_officer else null end,
             assigned_account_officer_name = case when coalesce(r.amount, 0) > 0 then (select full_name from public.profiles where id = p_account_officer) else null end,
             updated_at = now()
       where id = r.id;
      perform public.reqgen_direct_log(r.id, 'Approved', 'Submitted', 'DG', coalesce(v_note, 'Seen and forwarded to the Director General.'), v_sig, 'Addressed officer');
      perform public.reqgen_direct_notify(v_dg, r.id, 'New request awaits your approval', r.request_no || ': forwarded to you by ' || coalesce(mep.full_name, 'an officer') || '.');
      return jsonb_build_object('ok', true, 'new_stage', 'DG', 'new_status', 'Pending DG Approval', 'new_owner', v_dg);
    elsif v_act = 'return' then
      update public.requests set current_owner = r.created_by, status = 'Returned for correction', updated_at = now() where id = r.id;
      perform public.reqgen_direct_log(r.id, 'Return', 'Submitted', 'Submitted', v_note, v_sig, 'Addressed officer');
      perform public.reqgen_direct_notify(r.created_by, r.id, 'Request returned for correction', r.request_no || ': ' || v_note);
      return jsonb_build_object('ok', true, 'new_stage', 'Submitted', 'new_status', 'Returned for correction', 'new_owner', r.created_by);
    elsif v_act = 'decline' then
      update public.requests set current_stage = 'Rejected', status = 'Rejected', current_owner = null, updated_at = now() where id = r.id;
      perform public.reqgen_direct_log(r.id, 'Rejected', 'Submitted', 'Rejected', v_note, v_sig, 'Addressed officer');
      perform public.reqgen_direct_notify(r.created_by, r.id, 'Request declined', r.request_no || ': ' || v_note);
      return jsonb_build_object('ok', true, 'new_stage', 'Rejected', 'new_status', 'Rejected');
    end if;
  elsif v_stage = 'DG' then
    -- 6.4.6: the officer acting for the DG (DG backup in the Routing Engine, or set as DG_USER_ID) acts here too,
    -- as long as the request is with him. He signs as "<name> (for the DG)".
    if public.reqgen_role_held(me, array['dg', 'directorgeneral']) then
      v_dgname := mep.full_name;
    elsif public.reqgen_acting_dg_now(me) or exists (select 1 from public.reqgen_actor_role_for_stage(me, 'DG')) then
      v_lbl := 'Acting for the DG';
      v_dgname := coalesce(mep.full_name, 'Officer') || ' (for the DG)';
    else
      raise exception 'Only the Director General, or the officer acting for him, acts at this step.';
    end if;
    if v_act = 'approve' then
      if coalesce(r.amount, 0) > 0 then
        update public.requests set current_stage = 'Account', status = 'Approved by DG - Pending Account', current_owner = r.assigned_account_officer_id,
               dg_name = v_dgname, dg_signature_url = v_sig, updated_at = now() where id = r.id;
        perform public.reqgen_direct_log(r.id, 'Approved', 'DG', 'Account', coalesce(v_note, 'Approved.'), v_sig, v_lbl);
        perform public.reqgen_direct_notify(r.assigned_account_officer_id, r.id, 'New request awaits your approval', r.request_no || ': approved by the Director General — release the fund.');
        perform public.reqgen_direct_notify(r.created_by, r.id, 'Request approved', r.request_no || ' was approved by the Director General and sent to Account.');
        return jsonb_build_object('ok', true, 'new_stage', 'Account', 'new_status', 'Approved by DG - Pending Account', 'new_owner', r.assigned_account_officer_id);
      else
        update public.requests set current_stage = 'Completed', status = 'Approved', current_owner = null,
               dg_name = v_dgname, dg_signature_url = v_sig, updated_at = now() where id = r.id;
        perform public.reqgen_direct_log(r.id, 'Approved', 'DG', 'Completed', coalesce(v_note, 'Approved.'), v_sig, v_lbl);
        perform public.reqgen_direct_notify(r.created_by, r.id, 'Request approved', r.request_no || ' was approved by the Director General.');
        return jsonb_build_object('ok', true, 'new_stage', 'Completed', 'new_status', 'Approved');
      end if;
    elsif v_act = 'return' then
      update public.requests set current_stage = 'Submitted', status = 'Returned by the Director General', current_owner = coalesce(r.direct_forwarded_by, r.direct_to), updated_at = now() where id = r.id;
      perform public.reqgen_direct_log(r.id, 'Return', 'DG', 'Submitted', v_note, v_sig, v_lbl);
      perform public.reqgen_direct_notify(coalesce(r.direct_forwarded_by, r.direct_to), r.id, 'Request returned for correction', r.request_no || ' was sent back by the Director General: ' || v_note);
      return jsonb_build_object('ok', true, 'new_stage', 'Submitted', 'new_status', 'Returned by the Director General', 'new_owner', coalesce(r.direct_forwarded_by, r.direct_to));
    elsif v_act = 'decline' then
      update public.requests set current_stage = 'Rejected', status = 'Rejected', current_owner = null, updated_at = now() where id = r.id;
      perform public.reqgen_direct_log(r.id, 'Rejected', 'DG', 'Rejected', v_note, v_sig, v_lbl);
      perform public.reqgen_direct_notify(r.created_by, r.id, 'Request declined', r.request_no || ': ' || v_note);
      return jsonb_build_object('ok', true, 'new_stage', 'Rejected', 'new_status', 'Rejected');
    end if;
  elsif v_stage = 'ACCOUNT' then
    if v_act = 'release' then
      if not public.reqgen_pv_user_has_role(me, array['accountofficer', 'account']) then raise exception 'Only the Account Officer releases the fund.'; end if;
      update public.requests set current_stage = 'Completed', status = 'Paid', current_owner = null,
             account_name = mep.full_name, account_signature_url = v_sig, updated_at = now() where id = r.id;
      perform public.reqgen_direct_log(r.id, 'Paid', 'Account', 'Completed', coalesce(v_note, 'Fund released.'), v_sig, 'Account Officer');
      perform public.reqgen_direct_notify(r.created_by, r.id, 'Payment made', r.request_no || ': the fund was released by ' || coalesce(mep.full_name, 'Account') || '.');
      return jsonb_build_object('ok', true, 'new_stage', 'Completed', 'new_status', 'Paid');
    elsif v_act = 'return' then
      update public.requests set current_stage = 'DG', status = 'Pending DG Approval', current_owner = (
               select h.action_by from public.request_history h where h.request_id = r.id and h.to_stage = 'Account' order by h.created_at desc limit 1),
             updated_at = now() where id = r.id;
      perform public.reqgen_direct_log(r.id, 'Return', 'Account', 'DG', v_note, v_sig, 'Account Officer');
      return jsonb_build_object('ok', true, 'new_stage', 'DG', 'new_status', 'Pending DG Approval');
    end if;
  end if;
  raise exception 'That action is not possible at this step.';
end;
$$;

revoke all on function public.reqgen_direct_act(uuid, text, text, uuid, uuid) from public, anon;
grant execute on function public.reqgen_direct_act(uuid, text, text, uuid, uuid) to authenticated;


-- 4b. Payment vouchers: the acting officer signs, stamps and authorises "(for the DG)" (6.4.3, kept)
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
    if not public.reqgen_role_held(v_actor.id, array['dg', 'directorgeneral']) then
      -- 6.4.3 (6.4.6: the real DG checked with reqgen_role_held, so the acting officer is still marked "for the DG"): while the DG is marked away, the Acting for the DG signs for him
      if not (public.reqgen_is_acting_dg(v_actor.id) or public.reqgen_acting_dg_now(v_actor.id)) then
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

-- 5. Changing position: every spelling of a position is the same position ----------------------
-- (the website writes "General Secretary" as "generalsecretary"; the database may hold "gensec")
create or replace function public.reqgen_role_canon(p_role text)
returns text language sql immutable as $fn$
  select case x
           when 'deanadmin' then 'dinadmin'
           when 'gensec' then 'generalsecretary'
           when 'gs' then 'generalsecretary'
           when 'po' then 'pd' when 'programofficer' then 'pd' when 'programmeofficer' then 'pd' when 'programdirector' then 'pd'
           when 'hrboss' then 'hrcoordinator' when 'headofhr' then 'hrcoordinator'
           when 'patothedg' then 'padg' when 'patodg' then 'padg' when 'personalassistanttothedg' then 'padg' when 'pa2dg' then 'padg'
           when 'directorgeneral' then 'dg'
           else x end
  from (select regexp_replace(lower(coalesce(p_role, '')), '[^a-z0-9:]+', '', 'g') as x) s;
$fn$;

create or replace function public.reqgen_role_is_assigned(p_user_id uuid, p_role_key text)
 returns table(role_key text, role_name text, authorization_source text)
 language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  v_key text := public.reqgen_normalize_role(p_role_key);
  v_canon text := public.reqgen_role_canon(p_role_key);
begin
  return query
  select public.reqgen_normalize_role(p.role), coalesce(p.role, 'Staff'), 'profile'
  from public.profiles p
  where p.id = p_user_id and public.reqgen_role_canon(p.role) = v_canon
  limit 1;
  if found then return; end if;

  return query
  select public.reqgen_normalize_role(coalesce(pr.role_key, pr.role_name)),
         coalesce(pr.role_name, pr.role_key, v_key), 'profile_role'
  from public.profile_roles pr
  where pr.profile_id = p_user_id
    and coalesce(pr.is_active, true)
    and (public.reqgen_role_canon(pr.role_key) = v_canon or public.reqgen_role_canon(pr.role_name) = v_canon)
  order by pr.is_primary desc nulls last
  limit 1;
  if found then return; end if;

  if v_canon = 'staff' then
    return query select 'staff'::text, 'Staff'::text, 'profile'::text;
    return;
  end if;

  if left(v_key, 3) = 'hr:' then
    return query
    select 'hr:' || public.reqgen_normalize_role(hoa.section_key),
           initcap(replace(hoa.section_key, '_', ' ')) || ' Officer',
           'hr_assignment'
    from public.hr_officer_assignments hoa
    where hoa.officer_id = p_user_id
      and hoa.is_active = true
      and ('hr:' || public.reqgen_normalize_role(hoa.section_key)) = v_key
    limit 1;
  end if;
end;
$function$;

create or replace function public.set_my_active_role(p_role_key text)
 returns user_active_roles
 language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_user uuid := auth.uid();
  v_old text;
  v_role record;
  v_row public.user_active_roles;
  v_have text;
begin
  if v_user is null then raise exception 'Please sign in again.'; end if;

  select * into v_role from public.reqgen_role_is_assigned(v_user, p_role_key) limit 1;

  if v_role.role_key is null then
    select string_agg(distinct coalesce(pr.role_name, pr.role_key), ', ') into v_have
      from public.profile_roles pr where pr.profile_id = v_user and coalesce(pr.is_active, true);
    raise exception '"%" is not one of your positions. Your positions: %. Ask the Super Admin to add it in Staff.', p_role_key, coalesce(v_have, 'Staff');
  end if;

  select active_role_key into v_old from public.user_active_roles where user_id = v_user;

  insert into public.user_active_roles(user_id, active_role_key, active_role_name, authorization_source, selected_at, selected_by, updated_at)
  values (v_user, v_role.role_key, v_role.role_name, v_role.authorization_source, now(), v_user, now())
  on conflict (user_id) do update set
    active_role_key = excluded.active_role_key, active_role_name = excluded.active_role_name,
    authorization_source = excluded.authorization_source, selected_at = now(), selected_by = v_user, updated_at = now()
  returning * into v_row;

  begin
    insert into public.user_role_switch_history(user_id, previous_role_key, new_role_key, new_role_name, authorization_source, switched_by)
    values (v_user, v_old, v_row.active_role_key, v_row.active_role_name, v_row.authorization_source, v_user);
  exception when others then null; -- the history line never blocks the change
  end;

  return v_row;
end;
$function$;
revoke all on function public.set_my_active_role(text) from public, anon;
grant execute on function public.set_my_active_role(text) to authenticated;

-- 6. Delete a request, with a reason -------------------------------------------------------------
-- The requester (early, as before), the DG or the officer acting for him (a request that is with him,
-- e.g. a route test), and the Super Admin (any request not yet paid). Reserved funds are restored.
create or replace function public.reqgen_delete_request(p_request_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  me uuid := auth.uid();
  r public.requests%rowtype;
  v_name text;
  v_stage text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_who text;
  v_funds text;
  v_res numeric; v_exp numeric; v_alloc numeric;
begin
  if me is null then raise exception 'Please sign in again.'; end if;
  select * into r from public.requests where id = p_request_id for update;
  if not found then raise exception 'Request not found.'; end if;
  if coalesce(r.status, '') in ('Deleted', 'Paid', 'Closed') or lower(coalesce(r.current_stage, '')) = 'completed' then
    raise exception 'This request is already closed or paid, so it cannot be deleted.';
  end if;
  if exists (select 1 from public.payment_voucher_items i join public.payment_vouchers v on v.id = i.voucher_id
              where i.request_id = r.id and coalesce(v.status, '') <> 'Cancelled') then
    raise exception 'This request is on a payment voucher. Cancel the voucher first.';
  end if;
  select nullif(trim(full_name), '') into v_name from public.profiles where id = me;
  v_stage := upper(replace(coalesce(r.current_stage, ''), ' ', ''));

  if public.reqgen_is_admin() then
    v_who := 'the Super Admin';
  elsif r.current_owner = me and public.reqgen_role_held(me, array['dg', 'directorgeneral']) then
    v_who := 'the Director General';
  elsif r.current_owner = me and public.reqgen_acting_dg_now(me) then
    v_who := 'the officer acting for the DG';
  elsif r.created_by = me and v_stage in ('DIRECTOR', 'HOD') then
    v_who := 'the requester';
  else
    raise exception 'Only the requester (before the HOD acts), the DG or the officer acting for him (when it is with him), or the Super Admin can delete this request.';
  end if;
  if v_who <> 'the requester' and v_reason is null then raise exception 'Write the reason, for example: testing the route.'; end if;

  v_funds := coalesce(r.funds_state, 'None');
  if r.subhead_id is not null and lower(coalesce(r.funds_state, '')) = 'reserved' then
    select coalesce(reserved_amount, 0), coalesce(expenditure, 0), coalesce(approved_allocation, 0) into v_res, v_exp, v_alloc
      from public.subheads where id = r.subhead_id for update;
    update public.subheads set reserved_amount = greatest(v_res - coalesce(r.amount, 0), 0),
           balance = v_alloc - greatest(v_res - coalesce(r.amount, 0), 0) - v_exp, updated_at = now()
     where id = r.subhead_id;
    v_funds := 'Released';
  end if;

  update public.requests set status = 'Deleted', current_owner = null, funds_state = v_funds, updated_at = now() where id = r.id;
  insert into public.request_history (request_id, action_by, actor_name, from_stage, to_stage, action_type, comment, created_at)
  values (r.id, me, coalesce(v_name, 'Officer'), r.current_stage, r.current_stage, 'Delete',
          'Deleted by ' || coalesce(v_name, 'an officer') || ' (' || v_who || ')' || coalesce('. Reason: ' || v_reason, '.')
          || case when v_funds = 'Released' then ' Reserved funds were restored.' else '' end, now());
  if r.subhead_id is not null then
    begin perform public.recalculate_subhead_finance(r.subhead_id); exception when undefined_function then null; end;
  end if;
  if r.created_by is distinct from me then
    begin
      insert into public.notifications (user_id, title, message, request_id, created_at)
      values (r.created_by, 'Request deleted', coalesce(r.request_no, 'Your request') || ' was deleted by ' || coalesce(v_name, 'an officer') || coalesce('. Reason: ' || v_reason, '.'), r.id, now());
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('ok', true, 'request_id', r.id, 'status', 'Deleted', 'funds_state', v_funds);
end;
$fn$;
revoke all on function public.reqgen_delete_request(uuid, text) from public, anon;
grant execute on function public.reqgen_delete_request(uuid, text) to authenticated;

-- While the DG is away, Direct requests waiting at the DG step move to the officer acting for him.
do $$
declare v_alt uuid; v_dg uuid; n int := 0;
begin
  begin select a.id into v_alt from public.reqgen_acting_dg_people() a limit 1; exception when others then v_alt := null; end;
  if v_alt is null then return; end if;
  update public.requests r set current_owner = v_alt, updated_at = now()
   where r.direct_to is not null and upper(coalesce(r.current_stage, '')) = 'DG'
     and coalesce(r.status, '') not in ('Approved', 'Rejected', 'Paid', 'Completed')
     and r.current_owner is distinct from v_alt
     and public.reqgen_pv_user_has_role(r.current_owner, array['dg']);
  get diagnostics n = row_count;
  raise notice 'Direct requests handed to the officer acting for the DG: %', n;
end $$;


-- 7. Report ----------------------------------------------------------------------------------------
select 'the DG' as item, coalesce(public.reqgen_rw_name(public.reqgen_dg_user()), 'not set') as detail,
       case when public.reqgen_dg_user() is null then 'CHECK: set the DG' when public.reqgen_is_available(public.reqgen_dg_user()) then 'available' else 'away' end as result
union all
select 'acting for the DG now', p.full_name, 'OK: has every DG right until the DG is back'
  from public.profiles p where public.reqgen_acting_dg_now(p.id)
union all
select 'waiting at the DG step', r.request_no || ' with ' || coalesce(p.full_name, '-') || case when r.direct_to is not null then ' (Direct)' else '' end, 'OK'
  from public.requests r left join public.profiles p on p.id = r.current_owner
 where upper(coalesce(r.current_stage, '')) = 'DG' and coalesce(r.status, '') not in ('Approved', 'Rejected', 'Paid', 'Completed', 'Deleted');
