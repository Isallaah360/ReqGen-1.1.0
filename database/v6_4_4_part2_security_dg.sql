-- =====================================================================================
-- ReqGen 6.4.4, part 2: lighter sign-in and the DG's one-glance approval.
-- Safe to run twice. Nothing is dropped except one check rule that is replaced at once.
-- =====================================================================================

-- 1. Idle sign-out: 60 minutes (the owner's choice, 22 Dec 2026) -----------------------
alter table public.reqgen_security_rules drop constraint if exists reqgen_security_rules_idle_minutes_check;
alter table public.reqgen_security_rules add constraint reqgen_security_rules_idle_minutes_check check (idle_minutes in (10, 15, 20, 30, 60));
alter table public.reqgen_security_rules alter column idle_minutes set default 60;
update public.reqgen_security_rules set idle_minutes = 60, updated_at = now(), updated_by_label = 'ReqGen 6.4.4' where id = 1 and idle_minutes <> 60;

create or replace function public.reqgen_security_rules_save(p_stay_hours int, p_idle_minutes int, p_passcode_tries int)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare v_old record;
begin
  if not public.reqgen_is_admin() then raise exception 'Only the Super Admin or the Developer can change sign-in rules.'; end if;
  if p_stay_hours not in (8, 12) then raise exception 'Stay signed in for 8 or 12 hours.'; end if;
  if p_idle_minutes not in (10, 15, 20, 30, 60) then raise exception 'Sign out after 10, 15, 20, 30 or 60 minutes of no activity.'; end if;
  if p_passcode_tries not in (3, 5) then raise exception 'Allow 3 or 5 wrong passcode tries.'; end if;
  select * into v_old from public.reqgen_security_rules where id = 1;
  update public.reqgen_security_rules
     set stay_hours = p_stay_hours, idle_minutes = p_idle_minutes, passcode_tries = p_passcode_tries,
         updated_at = now(), updated_by_label = public.reqgen_actor_label(auth.uid())
   where id = 1;
  perform public.reqgen_audit_write('settings', 'Administration', 'Sign-in rules changed', null, null,
    jsonb_build_object('stay_hours', jsonb_build_array(v_old.stay_hours, p_stay_hours), 'idle_minutes', jsonb_build_array(v_old.idle_minutes, p_idle_minutes),
                       'passcode_tries', jsonb_build_array(v_old.passcode_tries, p_passcode_tries)));
  return json_build_object('ok', true);
end;
$$;
revoke all on function public.reqgen_security_rules_save(int, int, int) from public, anon;
grant execute on function public.reqgen_security_rules_save(int, int, int) to authenticated;

-- 2. The DG's one-glance summary of a request ----------------------------------------
-- For the DG, the officer acting for him, the officer now holding the request, and the Super Admin.
-- Shows the request in short, the subhead it is paid from, the trail with each comment, and similar
-- earlier requests (same subhead or same requester, last 12 months). It changes nothing.
create or replace function public.reqgen_dg_brief(p_request_id uuid)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r record; s record; v_me uuid := auth.uid(); v_ok boolean;
  v_trail json; v_hist json; v_files int := 0; v_dept text;
begin
  if v_me is null then raise exception 'Please sign in.'; end if;
  select * into r from public.requests where id = p_request_id;
  if not found then raise exception 'This request could not be found.'; end if;
  v_ok := r.current_owner = v_me or public.reqgen_is_admin();
  if not v_ok then begin v_ok := public.reqgen_dg_user() = v_me or public.reqgen_am_acting_dg(); exception when others then v_ok := false; end; end if;
  if not v_ok then raise exception 'Only the officer holding this request can see its summary.'; end if;

  select name into v_dept from public.departments where id = r.dept_id;
  if r.subhead_id is not null then
    select code, name, approved_allocation, expenditure, reserved_amount, balance into s from public.subheads where id = r.subhead_id;
  end if;
  begin select count(*) into v_files from public.request_attachments where request_id = r.id; exception when others then v_files := 0; end;

  select coalesce(json_agg(json_build_object(
           'who', coalesce(nullif(h.actor_name, ''), 'ReqGen'), 'role', h.actor_role_name, 'action', h.action_type,
           'comment', nullif(btrim(coalesce(h.comment, '')), ''), 'at', h.created_at) order by h.created_at), '[]'::json)
    into v_trail
    from public.request_history h where h.request_id = r.id;

  select coalesce(json_agg(x order by x.created_at desc), '[]'::json) into v_hist from (
    select q.id, q.request_no, q.title, q.amount, q.status, q.created_at,
           (q.subhead_id is not distinct from r.subhead_id and r.subhead_id is not null) as same_subhead,
           (q.created_by = r.created_by) as same_person
      from public.requests q
     where q.id <> r.id
       and q.created_at > now() - interval '12 months'
       and ((r.subhead_id is not null and q.subhead_id = r.subhead_id) or q.created_by = r.created_by)
       and coalesce(q.status, '') not ilike '%draft%'
       and q.direct_to is null
     order by q.created_at desc
     limit 6) x;

  return json_build_object(
    'id', r.id, 'request_no', r.request_no, 'title', r.title, 'details', left(coalesce(r.details, ''), 600),
    'amount', r.amount, 'type', r.request_type, 'category', r.personal_category, 'status', r.status, 'stage', r.current_stage,
    'requester', r.requester_name, 'office', v_dept, 'created_at', r.created_at, 'files', v_files,
    'subhead', case when r.subhead_id is null then null else json_build_object('code', s.code, 'name', s.name,
                 'allocation', s.approved_allocation, 'spent', s.expenditure, 'reserved', s.reserved_amount, 'balance', s.balance) end,
    'trail', v_trail, 'history', v_hist);
end;
$$;
revoke all on function public.reqgen_dg_brief(uuid) from public, anon;
grant execute on function public.reqgen_dg_brief(uuid) to authenticated;

select 'reqgen_dg_brief' as item, 'the DG sees a request at a glance: amount, subhead, trail, similar requests' as detail,
       case when exists (select 1 from pg_proc where proname = 'reqgen_dg_brief') then 'OK' else 'CHECK' end as result;
select 'idle sign-out' as item, 'minutes without activity before sign-out' as detail,
       (select idle_minutes::text from public.reqgen_security_rules where id = 1) as result;

-- 3. Request Tracking: Direct requests --------------------------------------------------
-- A Direct request has no route, so it has no "holder". It now shows as "Direct request" with the
-- person it was sent to, and an answered or declined one leaves the waiting list (nothing to remind).
create or replace function public.reqgen_registry_tracking()
returns table(id uuid, request_no text, office text, request_type text, stage text, owner_id uuid, owner_name text, waiting_since timestamptz,
              status text, created_at timestamptz, last_reminder timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (public.reqgen_is_registry() or public.reqgen_report_tier() in ('all', 'finance')) then
    raise exception 'Request Tracking is for Registry, Finance, the Auditor and the Super Admin.';
  end if;
  return query
  select r.id, r.request_no, coalesce(d.name, ''), coalesce(r.request_type, ''),
         (case when coalesce(r.status, '') ilike 'returned%' then 'Returned to requester'
               when r.direct_to is not null and r.current_owner is null then 'Direct request'
               else coalesce(r.current_stage, '') end),
         coalesce(r.current_owner, r.assigned_account_officer_user_id, r.direct_to),
         coalesce((select p.full_name from public.profiles p where p.id = coalesce(r.current_owner, r.assigned_account_officer_user_id, r.direct_to)), r.assigned_account_officer_name, ''),
         coalesce((select max(h.created_at) from public.request_history h where h.request_id = r.id), r.created_at),
         coalesce(r.status, ''), r.created_at,
         (select max(l.created_at) from public.reqgen_reminder_log l where l.request_id = r.id)
  from public.requests r left join public.departments d on d.id = r.dept_id
  where coalesce(r.status, '') not in ('Draft', 'Paid', 'Completed', 'Rejected', 'Cancelled', 'Deleted', 'Answered', 'Declined')
    and lower(coalesce(r.current_stage, '')) not in ('completed', 'rejected', 'cancelled', 'deleted')
    and coalesce(r.status, '') not ilike 'withdrawn%';
end;
$$;
revoke all on function public.reqgen_registry_tracking() from public, anon;
grant execute on function public.reqgen_registry_tracking() to authenticated;

-- 4. Missing signatures on vouchers ---------------------------------------------------
-- Fills ONLY empty signature boxes on vouchers already signed, from the signer's saved signature.
-- A box that already has a signature is never changed.
do $$
declare n int := 0; m int;
begin
  begin
  update public.payment_vouchers v set prepared_signature_url = p.signature_url
    from public.profiles p where p.id = v.prepared_by and v.prepared_by is not null and coalesce(v.prepared_signature_url, '') = '' and coalesce(p.signature_url, '') <> '';
  get diagnostics m = row_count; n := n + m;
  exception when undefined_column or undefined_table then null; end;
  begin
  update public.payment_vouchers v set checked_signature_url = p.signature_url
    from public.profiles p where p.id = v.checked_by and v.checked_at is not null and coalesce(v.checked_signature_url, '') = '' and coalesce(p.signature_url, '') <> '';
  get diagnostics m = row_count; n := n + m;
  exception when undefined_column or undefined_table then null; end;
  begin
  update public.payment_vouchers v set cheque_counter_signed_signature_url = p.signature_url
    from public.profiles p where p.id = v.cheque_counter_signed_by and v.cheque_counter_signed_at is not null and coalesce(v.cheque_counter_signed_signature_url, '') = '' and coalesce(p.signature_url, '') <> '';
  get diagnostics m = row_count; n := n + m;
  exception when undefined_column or undefined_table then null; end;
  begin
  update public.payment_vouchers v set authorized_signature_url = p.signature_url
    from public.profiles p where p.id = v.authorized_by and v.authorized_at is not null and coalesce(v.authorized_signature_url, '') = '' and coalesce(p.signature_url, '') <> '';
  get diagnostics m = row_count; n := n + m;
  exception when undefined_column or undefined_table then null; end;
  perform set_config('reqgen.sigfix', n::text, false);
end $$;
select 'voucher signatures' as item, 'empty signature boxes filled from the signer''s saved signature' as detail, current_setting('reqgen.sigfix', true) as result;
