-- =====================================================================================
-- ReqGen 6.4.6 hotfix: the officer acting for the DG can act on Direct requests at the DG step,
-- and changing position shows the real reason when it fails. Safe to run twice. Nothing dropped.
-- =====================================================================================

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
    if public.reqgen_pv_user_has_role(me, array['dg']) then
      v_dgname := mep.full_name;
    elsif exists (select 1 from public.reqgen_actor_role_for_stage(me, 'DG')) then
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

-- A position held through profile_roles is recognised by its key or by its name (e.g. "General Secretary").
create or replace function public.reqgen_role_is_assigned(p_user_id uuid, p_role_key text)
 returns table(role_key text, role_name text, authorization_source text)
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_key text := public.reqgen_normalize_role(p_role_key);
begin
  return query
  select public.reqgen_normalize_role(p.role), coalesce(p.role, 'Staff'), 'profile'
  from public.profiles p
  where p.id = p_user_id and public.reqgen_normalize_role(p.role) = v_key
  limit 1;
  if found then return; end if;

  return query
  select public.reqgen_normalize_role(coalesce(pr.role_key, pr.role_name)),
         coalesce(pr.role_name, pr.role_key, v_key), 'profile_role'
  from public.profile_roles pr
  where pr.profile_id = p_user_id
    and coalesce(pr.is_active, true)
    and (public.reqgen_normalize_role(coalesce(pr.role_key, pr.role_name)) = v_key
         or public.reqgen_normalize_role(pr.role_name) = v_key
         or public.reqgen_normalize_role(pr.role_key) = v_key)
  limit 1;
  if found then return; end if;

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

-- Report: who can act for the DG now, and what is waiting at the DG step
select 'acting for the DG' as item, string_agg(p.full_name, ', ') as detail, case when count(*) > 0 then 'OK' else 'CHECK: add a DG backup in Routing Engine' end as result
  from public.reqgen_stage_backups b join public.profiles p on p.id = b.user_id
 where b.is_active and public.reqgen_key(b.stage) = 'dg';
select 'waiting at the DG step' as item, r.request_no || ' with ' || coalesce(p.full_name, '-') || case when r.direct_to is not null then ' (Direct)' else '' end as detail, 'OK' as result
  from public.requests r left join public.profiles p on p.id = r.current_owner
 where upper(coalesce(r.current_stage, '')) = 'DG' and coalesce(r.status, '') not in ('Approved', 'Rejected', 'Paid', 'Completed');
