-- =====================================================================================
-- ReqGen 6.4.1: Registry Watch (owner's instruction, 21 December 2026)
--
-- What the owner asked for:
--   * From the moment a request is sent, Registry is told: which request, who sent it and
--     who it is now with. Every time it moves, Registry is told where it is now, until it is
--     finally treated. The same for every payment voucher (from requests or manual).
--   * Registry is told in the app (bell), by WhatsApp, SMS and e-mail.
--   * Registry can remind whoever holds it (requests already; vouchers added here).
--   * Registry still never sees what is inside a request: the messages carry only the request
--     or voucher NUMBER, people's names and the step. Never titles, amounts or payees.
--
-- How it works:
--   1. Two AFTER triggers (on requests and payment_vouchers) write one short line to
--      reqgen_registry_outbox whenever something is sent, moves, is returned, or is closed.
--      They can never stop or slow the request: any problem inside them is ignored.
--      The Routing Engine, approve_request_step and every voucher function are NOT changed.
--   2. Every minute (pg_cron), reqgen_registry_watch_tick() puts the notices in Registry's
--      bell and asks the Edge Function reqgen-office to send WhatsApp, SMS and e-mail
--      (the same route the backup handover uses, with the same secret).
--   3. reqgen_registry_voucher_tracking() lists the vouchers that are waiting, for Registry,
--      with numbers, steps and people only.
--
-- Settings (Super Admin, app_settings): REGISTRY_WATCH_ON (true), REGISTRY_WATCH_EMAIL (true).
-- Nothing is dropped and no existing row is changed. Safe to run more than once.
-- Ends with a table where every row should say OK.
-- =====================================================================================

create temp table if not exists v641_report (step text, item text, detail text, result text);
delete from v641_report;

-- 1. settings -----------------------------------------------------------------------------------
insert into public.app_settings (key, value)
select k, v from (values ('REGISTRY_WATCH_ON', 'true'), ('REGISTRY_WATCH_EMAIL', 'true'),
                         ('FUNCTIONS_URL', 'https://ikfuclsqxcrqpxtuuhnf.supabase.co/functions/v1')) as s(k, v)
where not exists (select 1 from public.app_settings a where a.key = s.k);
insert into v641_report values ('1 settings', 'REGISTRY_WATCH_ON, REGISTRY_WATCH_EMAIL', 'on (only added when missing)', 'OK');

-- 2. the outbox: one line per event, closed to staff ---------------------------------------------
create table if not exists public.reqgen_registry_outbox (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  item_kind text not null check (item_kind in ('request', 'voucher')),
  item_id uuid not null,
  item_no text,
  event text not null,
  holder_id uuid,
  holder_name text,
  step text,
  actor_id uuid,
  actor_name text,
  title text not null,
  summary text not null,
  tx bigint,
  watchers uuid[],
  notified_at timestamptz,
  sent_at timestamptz,
  result text
);
alter table public.reqgen_registry_outbox enable row level security;
revoke all on public.reqgen_registry_outbox from anon, authenticated;
create index if not exists reqgen_registry_outbox_open on public.reqgen_registry_outbox (created_at) where sent_at is null;
create index if not exists reqgen_registry_outbox_item on public.reqgen_registry_outbox (item_id, tx);
insert into v641_report values ('2 outbox', 'reqgen_registry_outbox', 'closed to staff; only the database and the Edge Function read it', 'OK');

-- helper: a person's name
create or replace function public.reqgen_rw_name(p_id uuid)
returns text language sql stable security definer set search_path = public as $fn$
  select nullif(trim(full_name), '') from public.profiles where id = p_id;
$fn$;
revoke all on function public.reqgen_rw_name(uuid) from public, anon, authenticated;

-- helper: write (or, inside the same save, update) the line for this item
create or replace function public.reqgen_rw_put(p_kind text, p_id uuid, p_no text, p_event text, p_holder uuid, p_holder_name text,
                                                p_step text, p_title text, p_summary text)
returns void language plpgsql security definer set search_path = public as $fn$
declare v_tx bigint := txid_current(); v_actor uuid; v_actor_name text;
begin
  begin v_actor := auth.uid(); exception when others then v_actor := null; end;
  v_actor_name := coalesce(public.reqgen_rw_name(v_actor), case when v_actor is null then 'ReqGen' else 'an officer' end);
  -- one save can touch a row more than once: keep only its final state
  update public.reqgen_registry_outbox
     set event = p_event, holder_id = p_holder, holder_name = p_holder_name, step = p_step, title = p_title, summary = p_summary
   where item_id = p_id and tx = v_tx and notified_at is null;
  if found then return; end if;
  insert into public.reqgen_registry_outbox (item_kind, item_id, item_no, event, holder_id, holder_name, step, actor_id, actor_name, title, summary, tx)
  values (p_kind, p_id, p_no, p_event, p_holder, p_holder_name, p_step, v_actor, v_actor_name, p_title, p_summary, v_tx);
end;
$fn$;
revoke all on function public.reqgen_rw_put(text, uuid, text, text, uuid, text, text, text, text) from public, anon, authenticated;

-- 3. requests: sent, moved, returned, sent again, completed, not approved, withdrawn -----------
create or replace function public.reqgen_registry_watch_request()
returns trigger language plpgsql security definer set search_path = public as $fn$
declare
  v_event text; v_holder uuid; v_hname text; v_step text; v_no text; v_by text; v_actor text; v_title text; v_sum text;
  v_old text := case when tg_op = 'UPDATE' then coalesce(old.status, '') else '' end;
  v_new text := coalesce(new.status, '');
begin
  begin
    if lower(coalesce((select value from public.app_settings where key = 'REGISTRY_WATCH_ON'), 'true')) <> 'true' then return null; end if;
    if v_new in ('Draft', 'Deleted', '') then return null; end if;

    if tg_op = 'INSERT' or v_old in ('Draft', '') then v_event := 'submitted';
    elsif v_new is distinct from v_old and v_new ilike 'returned%' then v_event := 'returned';
    elsif v_new is distinct from v_old and v_new in ('Completed', 'Paid') then v_event := 'completed';
    elsif v_new is distinct from v_old and v_new = 'Rejected' then v_event := 'rejected';
    elsif v_new is distinct from v_old and (v_new = 'Cancelled' or v_new ilike 'withdrawn%') then v_event := 'withdrawn';
    elsif v_old ilike 'returned%' and v_new not ilike 'returned%' then v_event := 'resubmitted';
    elsif new.current_owner is distinct from old.current_owner or new.current_stage is distinct from old.current_stage
       or new.assigned_account_officer_user_id is distinct from old.assigned_account_officer_user_id then v_event := 'moved';
    else return null;
    end if;
    -- created and routed in the same save: still a new request
    if v_event = 'moved' and exists (select 1 from public.reqgen_registry_outbox o
        where o.item_id = new.id and o.tx = txid_current() and o.event = 'submitted' and o.notified_at is null) then
      v_event := 'submitted';
    end if;

    v_no := coalesce(new.request_no, 'A request');
    v_by := coalesce(nullif(trim(new.requester_name), ''), public.reqgen_rw_name(new.created_by), 'a staff member');
    begin v_actor := public.reqgen_rw_name(auth.uid()); exception when others then v_actor := null; end;
    v_actor := coalesce(v_actor, case when coalesce(current_setting('reqgen.handover', true), '') = 'on' then 'the backup rule' else 'an officer' end);
    if v_event = 'returned' then
      v_holder := coalesce(new.current_owner, new.created_by); v_step := 'correction';
    else
      v_holder := coalesce(new.current_owner, new.assigned_account_officer_user_id, new.direct_to);
      v_step := nullif(trim(coalesce(new.current_stage, '')), '');
      if new.direct_to is not null and lower(coalesce(v_step, 'submitted')) = 'submitted' then v_step := 'Direct request'; end if;
    end if;
    v_hname := coalesce(public.reqgen_rw_name(v_holder), case when v_holder is null and lower(coalesce(v_step, '')) like 'account%' then 'the Account Office' end, 'the next officer');

    case v_event
      when 'submitted' then v_title := 'New request ' || v_no;
        v_sum := 'sent by ' || v_by || ', now with ' || v_hname || coalesce(' (' || v_step || ')', '') || '.';
      when 'resubmitted' then v_title := 'Sent again: ' || v_no;
        v_sum := 'corrected and sent again by ' || v_by || ', now with ' || v_hname || coalesce(' (' || v_step || ')', '') || '.';
      when 'moved' then v_title := v_no || ' moved';
        v_sum := case when coalesce(current_setting('reqgen.dgaway', true), '') = 'on'
                      then 'handed by ' || v_actor || ' to ' || v_hname || ', acting for the DG while the DG is away.'
                      else 'treated by ' || v_actor || ', now with ' || v_hname || coalesce(' (' || v_step || ')', '') || '.' end;
      when 'returned' then v_title := v_no || ' returned';
        v_sum := 'returned to ' || v_hname || ' for correction by ' || v_actor || '.';
      when 'completed' then v_title := v_no || ' completed';
        v_sum := 'finally treated and completed. Nothing more to follow up.';
      when 'rejected' then v_title := v_no || ' not approved';
        v_sum := 'not approved by ' || v_actor || '. It is closed.';
      else v_title := v_no || ' withdrawn';
        v_sum := 'withdrawn. It is closed.';
    end case;
    perform public.reqgen_rw_put('request', new.id, new.request_no, v_event, v_holder, v_hname, v_step, v_title, v_sum);
  exception when others then
    null; -- Registry Watch never stops or slows a request
  end;
  return null;
end;
$fn$;
drop trigger if exists reqgen_registry_watch_request on public.requests;
create trigger reqgen_registry_watch_request
  after insert or update of status, current_owner, current_stage, assigned_account_officer_user_id on public.requests
  for each row execute function public.reqgen_registry_watch_request();
insert into v641_report values ('3 requests', 'trigger reqgen_registry_watch_request', 'sent, moved, returned, sent again, completed, not approved, withdrawn; never blocks a request', 'OK');

-- 4. payment vouchers (from requests and manual) ------------------------------------------------
create or replace function public.reqgen_registry_watch_voucher()
returns trigger language plpgsql security definer set search_path = public as $fn$
declare
  v_s text := coalesce(new.status, ''); v_event text; v_holder uuid; v_hname text; v_step text; v_no text; v_title text; v_sum text; v_kind text;
begin
  begin
    if lower(coalesce((select value from public.app_settings where key = 'REGISTRY_WATCH_ON'), 'true')) <> 'true' then return null; end if;
    if v_s in ('', 'Draft', 'Prepared') then return null; end if;
    if tg_op = 'UPDATE' and v_s is not distinct from coalesce(old.status, '')
       and new.current_signing_owner is not distinct from old.current_signing_owner
       and new.cheque_counter_signed_by is not distinct from old.cheque_counter_signed_by then return null; end if;

    v_no := coalesce(new.voucher_no, 'A payment voucher');
    v_kind := case when coalesce(new.voucher_type, '') ilike 'manual%' then 'Manual payment voucher ' else 'Payment voucher ' end;
    if v_s = 'Pending Check' then
      v_event := 'check'; v_holder := new.current_signing_owner; v_step := 'check';
      v_hname := coalesce(public.reqgen_rw_name(v_holder), 'the Auditor');
    elsif v_s in ('Pending Counter Signature', 'Pending Cheque Signature') then
      v_event := 'counter'; v_holder := new.cheque_counter_signed_by; v_step := 'counter signature';
      v_hname := coalesce(public.reqgen_rw_name(v_holder), 'the Counter Signer (not chosen yet)');
    elsif v_s = 'Pending DG Authorisation' then
      v_event := 'dg'; v_step := 'signature and authorisation';
      select p.id, p.full_name into v_holder, v_hname from public.profiles p
       where coalesce(p.is_active, true) and public.reqgen_pv_user_has_role(p.id, array['dg', 'directorgeneral']) order by p.full_name limit 1;
      v_hname := coalesce(nullif(trim(v_hname), ''), 'the Director General');
    elsif v_s in ('Approved', 'Authorised') then
      v_event := 'authorised'; v_holder := new.prepared_by; v_step := 'payment';
      v_hname := coalesce(public.reqgen_rw_name(v_holder), 'the Account Officer');
    elsif v_s ilike 'returned%' then
      v_event := 'returned'; v_holder := new.prepared_by; v_step := 'correction';
      v_hname := coalesce(public.reqgen_rw_name(v_holder), 'the Account Officer');
    elsif v_s = 'Paid' then v_event := 'paid';
    elsif v_s = 'Rejected' then v_event := 'rejected';
    elsif v_s = 'Cancelled' then v_event := 'cancelled';
    else v_event := 'update'; v_holder := new.current_signing_owner; v_hname := public.reqgen_rw_name(v_holder); v_step := v_s;
    end if;

    v_title := case v_event when 'paid' then v_no || ' paid' when 'rejected' then v_no || ' rejected' when 'cancelled' then v_no || ' cancelled'
                            when 'returned' then v_no || ' returned' else v_no || ': ' || v_step end;
    v_sum := case v_event
      when 'paid' then 'paid. Nothing more to follow up.'
      when 'rejected' then 'rejected. It is closed.'
      when 'cancelled' then 'cancelled. It is closed.'
      when 'returned' then 'returned to ' || v_hname || ' for correction.'
      when 'authorised' then 'authorised, now with ' || v_hname || ' for payment.'
      else 'now with ' || coalesce(v_hname, 'the next officer') || ' for ' || coalesce(v_step, 'the next step') || '.'
    end;
    perform public.reqgen_rw_put('voucher', new.id, new.voucher_no, v_event, v_holder, v_hname, v_step, v_kind || v_title, v_sum);
  exception when others then
    null; -- Registry Watch never stops or slows a voucher
  end;
  return null;
end;
$fn$;
drop trigger if exists reqgen_registry_watch_voucher on public.payment_vouchers;
create trigger reqgen_registry_watch_voucher
  after insert or update of status, current_signing_owner, cheque_counter_signed_by on public.payment_vouchers
  for each row execute function public.reqgen_registry_watch_voucher();
insert into v641_report values ('4 vouchers', 'trigger reqgen_registry_watch_voucher', 'check, counter signature, DG, authorised, returned, paid, rejected, cancelled; never blocks a voucher', 'OK');

-- 5. who is told: everyone holding Registry (the PA to the DG holds it too) ----------------------
create or replace function public.reqgen_registry_watchers()
returns setof uuid language sql stable security definer set search_path = public as $fn$
  select p.id from public.profiles p
   where coalesce(p.is_active, true) and public.reqgen_pv_user_has_role(p.id, array['registry']);
$fn$;
revoke all on function public.reqgen_registry_watchers() from public, anon, authenticated;

-- 6. the timer: the bell now, then WhatsApp, SMS and e-mail through the Edge Function -------------
create or replace function public.reqgen_registry_watch_tick()
returns integer language plpgsql security definer set search_path = public as $fn$
declare v_ids uuid[]; v_n int := 0; r record; v_url text; v_secret text;
begin
  select coalesce(array_agg(w), '{}') into v_ids from public.reqgen_registry_watchers() w;
  for r in
    select * from public.reqgen_registry_outbox
     where notified_at is null and created_at < now() - interval '3 seconds'
     order by created_at limit 500 for update skip locked
  loop
    update public.reqgen_registry_outbox set watchers = v_ids, notified_at = now(),
           sent_at = case when cardinality(v_ids) = 0 then now() end,
           result = case when cardinality(v_ids) = 0 then 'nobody holds Registry' end
     where id = r.id;
    insert into public.notifications (user_id, title, message, link, is_read, created_at)
    select w, r.title, coalesce(r.item_no, '') || case when r.item_no is null then '' else ': ' end || r.summary, '/registry/tracking', false, now()
      from unnest(v_ids) w where w is distinct from r.actor_id;
    v_n := v_n + 1;
  end loop;
  if exists (select 1 from public.reqgen_registry_outbox where notified_at is not null and sent_at is null)
     and exists (select 1 from pg_extension where extname = 'pg_net') then
    select nullif(value, '') into v_url from public.app_settings where key = 'FUNCTIONS_URL';
    select secret into v_secret from public.reqgen_cron_secret where id = 1;
    if v_url is not null and v_secret is not null then
      execute 'select net.http_post(url := $1, headers := $2, body := $3)'
        using v_url || '/reqgen-office?route=registry_watch',
              jsonb_build_object('Content-Type', 'application/json', 'x-reqgen-cron', v_secret), '{}'::jsonb;
    end if;
  end if;
  return v_n;
end;
$fn$;
revoke all on function public.reqgen_registry_watch_tick() from public, anon, authenticated;
insert into v641_report values ('6 timer', 'reqgen_registry_watch_tick', 'bell first, then WhatsApp, SMS and e-mail', 'OK');

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    begin
      create extension if not exists pg_net;
    exception when others then
      insert into v641_report values ('6 timer', 'pg_net', 'could not switch on: ' || sqlerrm || '. Supabase > Database > Extensions > pg_net > Enable, then run this file again', 'CHECK');
    end;
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_net') then
    insert into v641_report values ('6 timer', 'pg_net', 'on', 'OK');
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule(jobid) from cron.job where jobname = 'reqgen_registry_watch';
      perform cron.schedule('reqgen_registry_watch', '* * * * *', 'select public.reqgen_registry_watch_tick()');
      insert into v641_report values ('6 timer', 'pg_cron job reqgen_registry_watch', 'every minute', 'OK');
    exception when others then
      insert into v641_report values ('6 timer', 'pg_cron job', 'not scheduled: ' || sqlerrm, 'CHECK');
    end;
  else
    insert into v641_report values ('6 timer', 'pg_cron', 'off. Supabase > Database > Extensions > pg_cron > Enable, then run this file again', 'CHECK');
  end if;
  if not exists (select 1 from public.reqgen_cron_secret where id = 1) then
    insert into v641_report values ('6 timer', 'reqgen_cron_secret', 'missing: run database/v6_3_0_backup_handover.sql first', 'CHECK');
  end if;
end $$;

-- 7. Registry's voucher list: numbers, steps and people only (never amounts or payees) ----------
create or replace function public.reqgen_registry_voucher_tracking()
returns table (id uuid, voucher_no text, voucher_kind text, section text, status text, step text, holder_id uuid, holder_name text,
               waiting_since timestamptz, last_reminder timestamptz)
language plpgsql stable security definer set search_path = public as $fn$
begin
  if not public.reqgen_is_registry() then
    raise exception 'Voucher tracking is for the PA to the DG (Registry) and the Super Admin.';
  end if;
  return query
  select v.id, coalesce(v.voucher_no, ''),
         case when coalesce(v.voucher_type, '') ilike 'manual%' then 'Manual' else 'From requests' end,
         coalesce(v.prepared_section, ''), coalesce(v.status, ''),
         case when v.status = 'Pending Check' then 'Check (Auditor)'
              when v.status in ('Pending Counter Signature', 'Pending Cheque Signature') then 'Counter signature'
              when v.status = 'Pending DG Authorisation' then 'DG signature'
              when v.status in ('Approved', 'Authorised') then 'Payment (Account Officer)'
              else 'Correction (Account Officer)' end,
         h.holder, coalesce(public.reqgen_rw_name(h.holder),
              case when v.status = 'Pending Check' then 'the Auditor' when v.status = 'Pending DG Authorisation' then 'the Director General' else '' end),
         coalesce((select max(x.created_at) from public.payment_voucher_history x where x.voucher_id = v.id and x.action_type <> 'Reminder'), v.updated_at, v.created_at),
         (select max(x.created_at) from public.payment_voucher_history x where x.voucher_id = v.id and x.action_type = 'Reminder')
    from public.payment_vouchers v
    cross join lateral (select case
         when v.status = 'Pending Check' then v.current_signing_owner
         when v.status in ('Pending Counter Signature', 'Pending Cheque Signature') then v.cheque_counter_signed_by
         when v.status = 'Pending DG Authorisation' then (select p.id from public.profiles p where coalesce(p.is_active, true) and public.reqgen_pv_user_has_role(p.id, array['dg', 'directorgeneral']) order by p.full_name limit 1)
         else v.prepared_by end as holder) h
   where coalesce(v.status, '') like 'Pending%' or v.status in ('Approved', 'Authorised') or coalesce(v.status, '') ilike 'returned%'
   order by 9 asc;
end;
$fn$;
revoke all on function public.reqgen_registry_voucher_tracking() from public, anon;
grant execute on function public.reqgen_registry_voucher_tracking() to authenticated;
insert into v641_report values ('7 vouchers', 'reqgen_registry_voucher_tracking', 'Registry and the Super Admin only; numbers, steps and people, never amounts or payees', 'OK');

-- 8. checks ------------------------------------------------------------------------------------
insert into v641_report
select '8 check', 'people who will be told', count(*)::text || ' holder(s) of Registry',
       case when count(*) > 0 then 'OK' else 'CHECK' end
  from public.reqgen_registry_watchers();
insert into v641_report
select '8 check', 'triggers', string_agg(tgname, ', '), case when count(*) = 2 then 'OK' else 'CHECK' end
  from pg_trigger where tgname in ('reqgen_registry_watch_request', 'reqgen_registry_watch_voucher') and not tgisinternal;

select * from v641_report order by step, item;
