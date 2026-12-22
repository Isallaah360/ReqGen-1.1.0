-- =====================================================================================
-- ReqGen 6.4.4: the payee on a voucher made from requests (owner's instruction, 22 December 2026)
--
-- Account chooses who receives the money BEFORE the voucher is made:
--   * the requesting officer (default, as before);
--   * another staff member on ReqGen;
--   * someone outside IET (a vendor), typed by hand with their bank details.
-- The voucher's Payee, Cash paid to and Received By show that person; the requester stays on the
-- voucher's requests. Bank details are now saved under the PAYEE's name (before 6.4.4 they were saved
-- under the requester's name even when the account belonged to someone else).
--
-- Only reqgen_pv_generate is replaced: the 4.3.0 code with the payee added. The website and the app
-- send payee_kind and payee_profile_id with each payee line; older screens that do not, still work
-- (the requester is paid, as before). Nothing is dropped. Safe to run more than once.
-- =====================================================================================

create or replace function public.reqgen_pv_generate(
  p_request_ids uuid[],
  p_mode text,
  p_preparing_as text,
  p_counter_signer text,
  p_schedule jsonb default '[]'::jsonb,
  p_cash_payee text default null,
  p_cheque_no text default null,
  p_cheque_date date default null,
  p_cheque_bank text default null,
  p_narration text default null,
  p_reissue_of uuid default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text := trim(coalesce(p_mode, ''));
  v_section text := nullif(trim(coalesce(p_preparing_as, '')), '');
  v_count int;
  v_payees int;
  v_official int;
  v_result json;
  v_voucher uuid;
  v_line record;
  v_n int := 0;
  v_first jsonb;
  v_missing text;
  v_total numeric;
  v_sched_total numeric := 0;
  v_cancelled public.payment_vouchers;
  -- 6.4.4: the payee Account chose (the requester, another staff member, or someone outside IET)
  v_payee text;
  v_kind text;
  v_pprof uuid;
  v_requester text;
  v_bad text;
begin
  if not public.reqgen_pv_user_has_role(auth.uid(), array['admin', 'account', 'accounts', 'accountofficer']) then
    raise exception 'Only an Account Officer prepares payment vouchers.';
  end if;
  if v_section is null or v_section not in ('General Admin', 'DIN', 'ASAP-ALLI') then
    raise exception 'Choose who you are preparing as: General Admin, DIN or ASAP-ALLI.';
  end if;
  if v_mode not in ('Transfer', 'Cash', 'Cheque') then raise exception 'Choose Transfer, Cheque or Cash.'; end if;
  select count(*), count(distinct public.normalize_person_name(r.requester_name)),
         count(*) filter (where lower(coalesce(r.request_type, '')) = 'official'), coalesce(sum(r.amount), 0)
    into v_count, v_payees, v_official, v_total
  from unnest(p_request_ids) rid join public.requests r on r.id = rid;
  if v_count = 0 then raise exception 'Choose at least one request.'; end if;
  if v_count > 10 then raise exception 'A voucher holds at most 10 requests. Start another voucher for the rest.'; end if;
  if v_official < v_count and v_count > 1 then raise exception 'A personal request gets a voucher of its own.'; end if;
  if v_payees > 1 and v_mode <> 'Transfer' then raise exception 'Cash and cheque are for one payee only. Pay several people by transfer.'; end if;

  -- 6.4.4: every payee line says who receives the money. A staff payee must be an active person on ReqGen;
  -- an outside payee needs a real name. Old screens send no payee_kind: that means the requester, as before.
  if jsonb_typeof(coalesce(p_schedule, '[]'::jsonb)) = 'array' then
    select string_agg(coalesce(nullif(trim(e->>'payee_name'), ''), '(no name)'), ', ') into v_bad
      from jsonb_array_elements(p_schedule) e
     where coalesce(e->>'payee_kind', 'requester') not in ('requester', 'staff', 'outside')
        or (e->>'payee_kind' = 'outside' and length(regexp_replace(coalesce(e->>'payee_name', ''), '[^A-Za-z]', '', 'g')) < 2)
        or (e->>'payee_kind' = 'staff' and not exists (
              select 1 from public.profiles p where p.id::text = e->>'payee_profile_id' and coalesce(p.is_active, true)));
    if v_bad is not null then raise exception 'Choose the payee again, or type the full name of the person outside IET, for: %', v_bad; end if;
  end if;
  select upper(trim(r.requester_name)) into v_requester from public.requests r where r.id = p_request_ids[1];
  if v_payees = 1 and jsonb_typeof(coalesce(p_schedule, '[]'::jsonb)) = 'array' and jsonb_array_length(coalesce(p_schedule, '[]'::jsonb)) > 0 then
    v_kind := coalesce(p_schedule->0->>'payee_kind', 'requester');
    if v_kind = 'staff' then
      v_pprof := (p_schedule->0->>'payee_profile_id')::uuid;
      select upper(trim(full_name)) into v_payee from public.profiles where id = v_pprof;
    elsif v_kind = 'outside' then
      v_payee := upper(regexp_replace(trim(p_schedule->0->>'payee_name'), '\s+', ' ', 'g'));
    end if;
  end if;
  if v_mode = 'Cash' and v_payee is not null then p_cash_payee := v_payee; end if;

  if p_reissue_of is not null then
    select * into v_cancelled from public.payment_vouchers where id = p_reissue_of;
    if not found or coalesce(v_cancelled.status, '') <> 'Cancelled' then
      raise exception 'Only a cancelled voucher can be reissued.';
    end if;
  end if;

  if v_mode = 'Transfer' then
    if jsonb_typeof(coalesce(p_schedule, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_schedule, '[]'::jsonb)) = 0 then
      raise exception 'Add the bank details of every payee (the Transfer Schedule).';
    end if;
    select string_agg(distinct r.requester_name, ', ') into v_missing
    from unnest(p_request_ids) rid join public.requests r on r.id = rid
    where not exists (
      select 1 from jsonb_array_elements(p_schedule) e
      where (e->>'request_ids')::jsonb ? r.id::text
        and length(trim(coalesce(e->>'account_name', ''))) > 1
        and length(regexp_replace(coalesce(e->>'account_number', ''), '\D', '', 'g')) = 10
        and length(trim(coalesce(e->>'bank_name', ''))) > 1);
    if v_missing is not null then
      raise exception 'Complete the bank details (account name, 10-digit account number, bank) for: %', v_missing;
    end if;
    v_first := p_schedule->0;
  end if;

  v_result := public.reqgen_pv_generate_core(
    p_request_ids, v_mode,
    case when v_mode = 'Transfer' then case when v_payees > 1 then 'See Transfer Schedule' else v_first->>'account_name' end end,
    case when v_mode = 'Transfer' then case when v_payees > 1 then 'Schedule' else regexp_replace(v_first->>'account_number', '\D', '', 'g') end end,
    case when v_mode = 'Transfer' then case when v_payees > 1 then 'Several banks' else v_first->>'bank_name' end end,
    p_cash_payee, p_cheque_no, p_cheque_date, p_cheque_bank, p_counter_signer, v_payees > 1);
  v_voucher := (v_result->>'voucher_id')::uuid;

  update public.payment_vouchers
  set prepared_section = v_section,
      reissue_of = p_reissue_of,
      payee_count = v_payees,
      payee_name = case when v_payees > 1 then v_payees::text || ' PAYEES' else coalesce(v_payee, payee_name) end,
      cash_payee_name = case when v_mode = 'Cash' and v_payee is not null then v_payee else cash_payee_name end,
      narration = coalesce(nullif(trim(coalesce(p_narration, '')), ''), narration),
      updated_at = now()
  where id = v_voucher;

  if v_mode = 'Transfer' then
    for v_line in
      select e->>'payee_name' as payee_name, coalesce(e->>'payee_kind', 'requester') as payee_kind,
             case when coalesce(e->>'payee_profile_id', '') ~ '^[0-9a-fA-F-]{36}$' then (e->>'payee_profile_id')::uuid end as payee_profile_id,
             e->>'account_name' as account_name,
             regexp_replace(e->>'account_number', '\D', '', 'g') as account_number, e->>'bank_name' as bank_name,
             array(select (x)::uuid from jsonb_array_elements_text(e->'request_ids') x where (x)::uuid = any(p_request_ids)) as ids
      from jsonb_array_elements(p_schedule) e
    loop
      continue when coalesce(array_length(v_line.ids, 1), 0) = 0;
      v_n := v_n + 1;
      insert into public.reqgen_pv_transfer_schedule (voucher_id, payee_name, account_name, account_number, bank_name, amount, request_ids, line_no)
      values (v_voucher, coalesce(nullif(trim(v_line.payee_name), ''), v_line.account_name), upper(trim(v_line.account_name)), v_line.account_number,
              trim(v_line.bank_name), (select coalesce(sum(r.amount), 0) from public.requests r where r.id = any(v_line.ids)), v_line.ids, v_n);
      insert into public.reqgen_payee_bank_accounts (payee_key, profile_id, payee_name, account_name, account_number, bank_name, updated_by_label, updated_at)
      -- 6.4.4: the bank details are saved under the PAYEE (the requester only when the requester is paid)
      select case when v_line.payee_kind = 'requester' then public.normalize_person_name(r.requester_name) else public.normalize_person_name(v_line.payee_name) end,
             case when v_line.payee_kind = 'requester' then r.created_by when v_line.payee_kind = 'staff' then v_line.payee_profile_id end,
             case when v_line.payee_kind = 'requester' then r.requester_name else upper(trim(v_line.payee_name)) end,
             upper(trim(v_line.account_name)), v_line.account_number,
             trim(v_line.bank_name), public.reqgen_actor_label(auth.uid()), now()
      from public.requests r where r.id = v_line.ids[1]
      on conflict (payee_key) do update set account_name = excluded.account_name, account_number = excluded.account_number,
        bank_name = excluded.bank_name, profile_id = excluded.profile_id, updated_by_label = excluded.updated_by_label, updated_at = now();
    end loop;
    select coalesce(sum(amount), 0) into v_sched_total from public.reqgen_pv_transfer_schedule where voucher_id = v_voucher;
    if v_sched_total <> v_total then
      raise exception 'The Transfer Schedule (%) does not add up to the voucher total (%).', v_sched_total, v_total;
    end if;
  end if;

  insert into public.payment_voucher_history (voucher_id, request_id, action_by, actor_id, actor_name, actor_role, action_type, from_status, to_status, comment)
  values (v_voucher, p_request_ids[1], auth.uid(), auth.uid(), public.reqgen_actor_label(auth.uid()), 'Account Officer', 'Prepared as',
          'Pending Check', 'Pending Check',
          'Prepared as Account Officer, ' || v_section || case when v_payees > 1 then '. ' || v_payees || ' payees on the Transfer Schedule' else '' end
          || case when v_payee is not null and v_payee is distinct from v_requester
                  then '. Payee: ' || v_payee || case when v_kind = 'outside' then ' (outside IET)' else ' (staff)' end || ', requested by ' || coalesce(v_requester, 'the requester') else '' end
          || case when p_reissue_of is not null then '. Reissue of ' || coalesce(v_cancelled.voucher_no, '') else '' end);

  -- 6.4.4: a staff payee who is not the requester is told too
  if v_pprof is not null then
    insert into public.notifications (user_id, title, message, link, is_read, created_at)
    select v_pprof, 'You will be paid on voucher ' || (v_result->>'voucher_no'),
           'You are the payee for ' || coalesce(v_requester, 'a') || '''s request. It will be paid once the voucher is signed and authorised.', '/payment-vouchers', false, now()
     where not exists (select 1 from unnest(p_request_ids) rid join public.requests r on r.id = rid where r.created_by = v_pprof);
  end if;

  -- tell each payee their request is on a voucher
  insert into public.notifications (user_id, title, message, link, is_read, created_at)
  select distinct r.created_by, 'Your request is on voucher ' || (v_result->>'voucher_no'),
         coalesce(r.request_no, '') || ' will be paid once the voucher is signed and authorised.', '/requests/' || r.id::text, false, now()
  from unnest(p_request_ids) rid join public.requests r on r.id = rid where r.created_by is not null;

  return v_result;
end;
$$;

select 'reqgen_pv_generate' as item, 'the payee is chosen before the voucher is made; bank details saved under the payee' as detail,
       case when exists (select 1 from pg_proc where proname = 'reqgen_pv_generate' and prosrc like '%payee_kind%') then 'OK' else 'CHECK' end as result;

-- =====================================================================================
-- A5 fix (6.4.4): treated requests missing from "Generate from Requests".
-- The list only looked at the old single role on the profile (profiles.role). Account
-- Officers who hold the position through their roles (profile_roles), like the ASAP-ALLI
-- Account Officer, were refused, so the list came back empty. It now uses the same role
-- check as generating the voucher (reqgen_pv_user_has_role). What the list shows is unchanged.
-- =====================================================================================
create or replace function public.get_requests_ready_for_payment_voucher()
 returns table(id uuid, request_no text, title text, details text, amount numeric, status text, current_stage text, created_at timestamp with time zone, request_type text, personal_category text, requester_name text, dept_id uuid, dept_name text, subhead_id uuid, subhead_code text, subhead_name text, account_name text)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if auth.uid() is null
     or not public.reqgen_pv_user_has_role(auth.uid(), array['admin', 'auditor', 'account', 'accounts', 'accountofficer']) then
    raise exception 'Access denied. Only Admin, Auditor and Account Officers can view voucher-ready requests.';
  end if;

  return query
  select r.id, r.request_no, r.title, r.details, r.amount, r.status, r.current_stage, r.created_at,
         r.request_type, r.personal_category, r.requester_name,
         r.dept_id, d.name as dept_name,
         r.subhead_id, s.code as subhead_code, s.name as subhead_name,
         r.account_name
  from public.requests r
  left join public.departments d on d.id = r.dept_id
  left join public.subheads s on s.id = r.subhead_id
  where (
      lower(coalesce(r.request_type, '')) = 'official'
      or (lower(coalesce(r.request_type, '')) = 'personal'
          and regexp_replace(lower(coalesce(r.personal_category, '')), '[^a-z]', '', 'g') = 'fund'))
    and (lower(coalesce(r.status, '')) like '%paid%' or lower(coalesce(r.status, '')) like '%completed%')
    and coalesce(r.amount, 0) > 0
    and not public.request_has_active_payment_voucher(r.id)
  order by r.created_at desc;
end;
$function$;

grant execute on function public.get_requests_ready_for_payment_voucher() to authenticated;

select 'get_requests_ready_for_payment_voucher' as item, 'Account Officers holding the role through their positions see treated requests' as detail,
       case when exists (select 1 from pg_proc where proname = 'get_requests_ready_for_payment_voucher' and prosrc like '%reqgen_pv_user_has_role%') then 'OK' else 'CHECK' end as result;
