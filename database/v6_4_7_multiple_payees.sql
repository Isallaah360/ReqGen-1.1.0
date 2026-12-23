-- ReqGen 6.4.7: Single or Multiple payee on a payment voucher (owner and Mallam Abdulaziz, 23 Dec 2026)
--
-- Multiple: one voucher pays many people from one attached list. No bank details are typed: the voucher reads
-- "MULTIPLE, AS PER ATTACHED" with a reference ReqGen makes (PV-2026-0051/ATT-1). The list is always kept as
-- the voucher's own attachment, so the Auditor, the Counter Signer and the DG can open it. Nobody signs a
-- Multiple voucher before opening that list.
--
-- Adds columns and one small table; replaces nothing that exists; drops no data. Safe to run again.
-- reqgen_pv_generate, reqgen_pv_sign and the Routing Engine are not changed: a guard on the voucher row
-- refuses a signature from anyone who has not opened the list.

begin;

-- 1. The voucher remembers whether it pays one payee or many ------------------------------------------------
alter table public.payment_vouchers add column if not exists payee_mode text not null default 'Single';
alter table public.payment_vouchers add column if not exists multi_people int;
alter table public.payment_vouchers add column if not exists multi_list_id uuid;
alter table public.payment_vouchers add column if not exists multi_ref text;
do $$ begin
  alter table public.payment_vouchers add constraint payment_vouchers_payee_mode_check check (payee_mode in ('Single', 'Multiple'));
exception when duplicate_object then null; end $$;

-- 2. Who has opened the list (one row per person per voucher) ---------------------------------------------------
create table if not exists public.reqgen_pv_list_opens (
  voucher_id uuid not null,
  user_id uuid not null,
  opened_at timestamptz not null default now(),
  primary key (voucher_id, user_id)
);
alter table public.reqgen_pv_list_opens enable row level security;
drop policy if exists reqgen_pv_list_opens_read on public.reqgen_pv_list_opens;
create policy reqgen_pv_list_opens_read on public.reqgen_pv_list_opens for select to authenticated
  using (user_id = auth.uid() or public.reqgen_pv_user_has_role(auth.uid(), array['admin', 'auditor', 'account', 'accounts', 'accountofficer']));
revoke all on public.reqgen_pv_list_opens from anon;
revoke insert, update, delete on public.reqgen_pv_list_opens from authenticated;
grant select on public.reqgen_pv_list_opens to authenticated;

-- 3. Inner helper: write the Multiple face of a voucher (payee line, disbursement box, one schedule line) ----
create or replace function public.reqgen_pv_multi_face(p_voucher_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v public.payment_vouchers; v_ids uuid[]; v_total numeric; v_ref text;
begin
  select * into v from public.payment_vouchers where id = p_voucher_id;
  if not found or v.payee_mode <> 'Multiple' then return; end if;
  v_ref := coalesce(v.multi_ref, 'AS PER ATTACHED');
  select coalesce(array_agg(i.request_id) filter (where i.request_id is not null), '{}'), coalesce(sum(i.amount), 0)
    into v_ids, v_total from public.payment_voucher_items i where i.voucher_id = p_voucher_id;
  if v_total = 0 then v_total := coalesce(v.total_amount, v.amount, 0); end if;
  update public.payment_vouchers
     set payee_name = 'MULTIPLE PAYEES (' || v.multi_people || '), AS PER ATTACHED' || case when v.multi_ref is not null then ', REF ' || v.multi_ref else '' end,
         payee_count = v.multi_people,
         disbursement_mode = 'Transfer',
         cash_payee_name = null,
         transfer_account_name = 'MULTIPLE, AS PER ATTACHED (' || v.multi_people || ' PEOPLE)',
         transfer_account_number = v_ref,
         transfer_bank_name = 'AS PER ATTACHED',
         updated_at = now()
   where id = p_voucher_id;
  delete from public.reqgen_pv_transfer_schedule where voucher_id = p_voucher_id;
  insert into public.reqgen_pv_transfer_schedule (voucher_id, payee_name, account_name, account_number, bank_name, amount, request_ids, line_no)
  values (p_voucher_id, 'MULTIPLE PAYEES (' || v.multi_people || ')', 'MULTIPLE, AS PER ATTACHED (' || v.multi_people || ' PEOPLE)', v_ref, 'AS PER ATTACHED', v_total, v_ids, 1);
end;
$$;
revoke all on function public.reqgen_pv_multi_face(uuid) from public, anon, authenticated;

-- 4. Generate from Requests, Multiple ------------------------------------------------------------------------
create or replace function public.reqgen_pv_generate_multiple(
  p_request_ids uuid[],
  p_preparing_as text,
  p_counter_signer text,
  p_people int,
  p_narration text default null,
  p_reissue_of uuid default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_section text := nullif(trim(coalesce(p_preparing_as, '')), '');
  v_count int; v_official int; v_result json; v_voucher uuid; v_cancelled public.payment_vouchers;
begin
  if not public.reqgen_pv_user_has_role(auth.uid(), array['admin', 'account', 'accounts', 'accountofficer']) then
    raise exception 'Only an Account Officer prepares payment vouchers.';
  end if;
  if v_section is null or v_section not in ('General Admin', 'DIN', 'ASAP-ALLI') then
    raise exception 'Choose who you are preparing as: General Admin, DIN or ASAP-ALLI.';
  end if;
  if p_people is null or p_people < 2 or p_people > 5000 then
    raise exception 'Type the number of people on the list (at least 2).';
  end if;
  select count(*), count(*) filter (where lower(coalesce(r.request_type, '')) = 'official')
    into v_count, v_official from unnest(p_request_ids) rid join public.requests r on r.id = rid;
  if v_count = 0 then raise exception 'Choose at least one request.'; end if;
  if v_count > 10 then raise exception 'A voucher holds at most 10 requests. Start another voucher for the rest.'; end if;
  if v_official < v_count and v_count > 1 then raise exception 'A personal request gets a voucher of its own.'; end if;
  if p_reissue_of is not null then
    select * into v_cancelled from public.payment_vouchers where id = p_reissue_of;
    if not found or coalesce(v_cancelled.status, '') <> 'Cancelled' then raise exception 'Only a cancelled voucher can be reissued.'; end if;
  end if;

  v_result := public.reqgen_pv_generate_core(
    p_request_ids, 'Transfer', 'MULTIPLE, AS PER ATTACHED', 'AS PER ATTACHED', 'AS PER ATTACHED',
    null, null, null, null, p_counter_signer, true);
  v_voucher := (v_result->>'voucher_id')::uuid;

  update public.payment_vouchers
     set prepared_section = v_section, reissue_of = p_reissue_of, payee_mode = 'Multiple', multi_people = p_people,
         narration = coalesce(nullif(trim(coalesce(p_narration, '')), ''), narration), updated_at = now()
   where id = v_voucher;
  perform public.reqgen_pv_multi_face(v_voucher);

  insert into public.payment_voucher_history (voucher_id, request_id, action_by, actor_id, actor_name, actor_role, action_type, from_status, to_status, comment)
  values (v_voucher, p_request_ids[1], auth.uid(), auth.uid(), public.reqgen_actor_label(auth.uid()), 'Account Officer', 'Prepared as',
          'Pending Check', 'Pending Check',
          'Prepared as Account Officer, ' || v_section || '. Multiple payees: ' || p_people || ' people, as per the attached list'
          || case when p_reissue_of is not null then '. Reissue of ' || coalesce(v_cancelled.voucher_no, '') else '' end);

  insert into public.notifications (user_id, title, message, link, is_read, created_at)
  select distinct r.created_by, 'Your request is on voucher ' || (v_result->>'voucher_no'),
         coalesce(r.request_no, '') || ' will be paid once the voucher is signed and authorised.', '/requests/' || r.id::text, false, now()
  from unnest(p_request_ids) rid join public.requests r on r.id = rid where r.created_by is not null;

  return v_result;
end;
$$;
revoke all on function public.reqgen_pv_generate_multiple(uuid[], text, text, int, text, uuid) from public, anon;
grant execute on function public.reqgen_pv_generate_multiple(uuid[], text, text, int, text, uuid) to authenticated;

-- 5. Manual voucher (and correcting a voucher before the Auditor checks): Single or Multiple ------------------
-- p_people 2 or more: Multiple. Null or 0: back to Single (the Account Officer types the payee again).
create or replace function public.reqgen_pv_set_multiple(p_voucher_id uuid, p_people int)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare v public.payment_vouchers;
begin
  if not public.reqgen_pv_user_has_role(auth.uid(), array['admin', 'account', 'accounts', 'accountofficer']) then
    raise exception 'Only an Account Officer changes the payee of a voucher.';
  end if;
  select * into v from public.payment_vouchers where id = p_voucher_id for update;
  if not found then raise exception 'Voucher not found.'; end if;
  if v.checked_at is not null and coalesce(v.status, '') <> 'Returned to Account' then
    raise exception 'The Auditor has checked this voucher. Cancel it and prepare a new one to change the payee.';
  end if;
  if coalesce(v.status, '') in ('Paid', 'Cancelled') then raise exception 'This voucher is %.', lower(v.status); end if;

  if coalesce(p_people, 0) = 0 then
    if v.payee_mode = 'Multiple' then
      update public.payment_vouchers set payee_mode = 'Single', multi_people = null, multi_list_id = null, multi_ref = null,
             payee_count = 1, transfer_account_name = null, transfer_account_number = null, transfer_bank_name = null, updated_at = now()
       where id = p_voucher_id;
      delete from public.reqgen_pv_transfer_schedule where voucher_id = p_voucher_id and account_name like 'MULTIPLE, AS PER ATTACHED%';
    end if;
    return json_build_object('ok', true, 'mode', 'Single');
  end if;
  if p_people < 2 or p_people > 5000 then raise exception 'Type the number of people on the list (at least 2).'; end if;

  update public.payment_vouchers set payee_mode = 'Multiple', multi_people = p_people, updated_at = now() where id = p_voucher_id;
  perform public.reqgen_pv_multi_face(p_voucher_id);
  if v.payee_mode is distinct from 'Multiple' or v.multi_people is distinct from p_people then
    insert into public.payment_voucher_history (voucher_id, action_by, actor_id, actor_name, actor_role, action_type, from_status, to_status, comment)
    values (p_voucher_id, auth.uid(), auth.uid(), public.reqgen_actor_label(auth.uid()), 'Account Officer', 'Multiple payees', v.status, v.status,
            'Multiple payees: ' || p_people || ' people, as per the attached list');
  end if;
  return json_build_object('ok', true, 'mode', 'Multiple', 'people', p_people);
end;
$$;
revoke all on function public.reqgen_pv_set_multiple(uuid, int) from public, anon;
grant execute on function public.reqgen_pv_set_multiple(uuid, int) to authenticated;

-- 6. Which attached file is the list; ReqGen makes the reference ----------------------------------------------
create or replace function public.reqgen_pv_set_list(p_voucher_id uuid, p_attachment_id uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare v public.payment_vouchers; a public.reqgen_pv_attachments; v_n int; v_ref text;
begin
  if not public.reqgen_pv_user_has_role(auth.uid(), array['admin', 'account', 'accounts', 'accountofficer']) then
    raise exception 'Only an Account Officer attaches the list.';
  end if;
  select * into v from public.payment_vouchers where id = p_voucher_id for update;
  if not found then raise exception 'Voucher not found.'; end if;
  if v.payee_mode <> 'Multiple' then raise exception 'This voucher pays a single payee.'; end if;
  if v.checked_at is not null and coalesce(v.status, '') <> 'Returned to Account' then
    raise exception 'The Auditor has checked this voucher, so its list cannot change.';
  end if;
  select * into a from public.reqgen_pv_attachments where id = p_attachment_id and voucher_id = p_voucher_id;
  if not found then raise exception 'That file is not attached to this voucher.'; end if;
  select n into v_n from (select id, row_number() over (order by created_at, id) as n from public.reqgen_pv_attachments where voucher_id = p_voucher_id) x
   where x.id = p_attachment_id;
  v_ref := coalesce(v.voucher_no, 'PV') || '/ATT-' || v_n;

  update public.payment_vouchers set multi_list_id = p_attachment_id, multi_ref = v_ref, updated_at = now() where id = p_voucher_id;
  perform public.reqgen_pv_multi_face(p_voucher_id);
  -- a new list must be opened again by everyone
  delete from public.reqgen_pv_list_opens where voucher_id = p_voucher_id;
  insert into public.payment_voucher_history (voucher_id, action_by, actor_id, actor_name, actor_role, action_type, from_status, to_status, comment)
  values (p_voucher_id, auth.uid(), auth.uid(), public.reqgen_actor_label(auth.uid()), 'Account Officer', 'List attached', v.status, v.status,
          'List of ' || v.multi_people || ' people attached: ' || a.file_name || ', reference ' || v_ref);
  return json_build_object('ok', true, 'ref', v_ref);
end;
$$;
revoke all on function public.reqgen_pv_set_list(uuid, uuid) from public, anon;
grant execute on function public.reqgen_pv_set_list(uuid, uuid) to authenticated;

-- 7. A signer opened the list -------------------------------------------------------------------------------
create or replace function public.reqgen_pv_list_opened(p_voucher_id uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare v public.payment_vouchers; v_rows int;
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  if not exists (select 1 from public.reqgen_pv_record(p_voucher_id)) then raise exception 'You cannot open this voucher.'; end if;
  select * into v from public.payment_vouchers where id = p_voucher_id;
  if v.payee_mode <> 'Multiple' or v.multi_list_id is null then return json_build_object('ok', true, 'needed', false); end if;
  insert into public.reqgen_pv_list_opens (voucher_id, user_id) values (p_voucher_id, auth.uid())
  on conflict (voucher_id, user_id) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows > 0 then
    insert into public.payment_voucher_history (voucher_id, action_by, actor_id, actor_name, actor_role, action_type, from_status, to_status, comment)
    values (p_voucher_id, auth.uid(), auth.uid(), public.reqgen_actor_label(auth.uid()), null, 'List opened', v.status, v.status,
            'Opened the attached list ' || coalesce(v.multi_ref, ''));
  end if;
  return json_build_object('ok', true, 'needed', true);
end;
$$;
revoke all on function public.reqgen_pv_list_opened(uuid) from public, anon;
grant execute on function public.reqgen_pv_list_opened(uuid) to authenticated;

-- 8. The guard: no signature on a Multiple voucher before the list is attached and opened ------------------------
create or replace function public.reqgen_pv_multi_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_me uuid := auth.uid();
begin
  if new.payee_mode is distinct from 'Multiple' or v_me is null then return new; end if;
  if (old.checked_at is null and new.checked_at is not null)
     or (old.cheque_counter_signed_at is null and new.cheque_counter_signed_at is not null)
     or (old.authorized_at is null and new.authorized_at is not null)
     or (old.cheque_signed_at is null and new.cheque_signed_at is not null) then
    if new.multi_list_id is null then
      raise exception 'The list of payees is not attached yet. The Account Officer must attach it before anyone signs.';
    end if;
    if not exists (select 1 from public.reqgen_pv_list_opens o where o.voucher_id = new.id and o.user_id = v_me) then
      raise exception 'Open the attached list (%) first, and check that it adds up to the voucher amount.', coalesce(new.multi_ref, 'ATT');
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists reqgen_pv_multi_guard on public.payment_vouchers;
create trigger reqgen_pv_multi_guard before update on public.payment_vouchers
  for each row execute function public.reqgen_pv_multi_guard();

commit;

-- Report
select 'payee_mode column' as item, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'payment_vouchers' and column_name = 'payee_mode') then 'OK' else 'MISSING' end as result
union all select 'functions installed', count(*)::text || ' of 6' from pg_proc where pronamespace = 'public'::regnamespace
  and proname in ('reqgen_pv_multi_face', 'reqgen_pv_generate_multiple', 'reqgen_pv_set_multiple', 'reqgen_pv_set_list', 'reqgen_pv_list_opened', 'reqgen_pv_multi_guard')
union all select 'signing guard', case when exists (select 1 from pg_trigger where tgname = 'reqgen_pv_multi_guard') then 'ON' else 'MISSING' end
union all select 'Multiple vouchers so far', count(*)::text from public.payment_vouchers where payee_mode = 'Multiple';
