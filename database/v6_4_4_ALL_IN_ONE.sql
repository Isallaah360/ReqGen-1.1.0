-- =====================================================================================
-- ReqGen 6.4.4: the whole database step in one file (Registry Watch 6.4.1, DG away 6.4.3,
-- payee and ALLI fix 6.4.4, lighter sign-in, DG summary, Tracking and signatures 6.4.4).
-- Safe to run twice. Nothing is dropped except one check rule, replaced at once.
-- =====================================================================================

-- ---------------- v6_4_1_registry_watch.sql ----------------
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

-- ---------------- v6_4_3_dg_away.sql ----------------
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

-- ---------------- v6_4_4_voucher_payee.sql ----------------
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

-- ---------------- v6_4_4_part2_security_dg.sql ----------------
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
