-- =====================================================================================
-- ReqGen 6.4.0 (website) and app 4.3.0 (build 15): DATABASE STEP
-- Run once in Supabase › SQL Editor, BEFORE you deploy the website and the app.
--
-- Adds (nothing is dropped, no data is changed, the Routing Engine is not touched):
--   1. reqgen_paper_views     who opened the full request or voucher paper, and when (A3)
--   2. reqgen_app_bundles     app screens updates over the air, with no reinstall (BAS-1218)
--   3. app-files              a public storage bucket for print fonts and logos used by the app
-- All-or-nothing. Safe to run more than once. Prints a short report at the end.
-- =====================================================================================

begin;

create temp table if not exists v640_report (step text, item text, result text);
truncate v640_report;

-- 1. Paper views (A3) ------------------------------------------------------------------------
-- Each row: one person opened the full paper (every name, signature and comment) of a request or a
-- voucher. The website and the app open Treat, Generate, Check, Sign and Pay only after this.
create table if not exists public.reqgen_paper_views (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('request', 'voucher')),
  record_id uuid not null,
  viewed_by uuid not null default auth.uid(),
  viewer_name text,
  viewed_at timestamptz not null default now()
);
create index if not exists reqgen_paper_views_who on public.reqgen_paper_views (viewed_by, kind, record_id);
create index if not exists reqgen_paper_views_record on public.reqgen_paper_views (kind, record_id, viewed_at desc);

alter table public.reqgen_paper_views enable row level security;

-- you record only your own look; nobody changes or removes a look
drop policy if exists paper_views_insert on public.reqgen_paper_views;
create policy paper_views_insert on public.reqgen_paper_views
  for insert to authenticated
  with check (viewed_by = auth.uid());

-- you see your own looks; the Auditor and the Super Admin see everyone's
drop policy if exists paper_views_read on public.reqgen_paper_views;
create policy paper_views_read on public.reqgen_paper_views
  for select to authenticated
  using (
    viewed_by = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.system_account = 'superadmin')
    or exists (select 1 from public.profile_roles r where r.profile_id = auth.uid() and coalesce(r.is_active, true) and lower(r.role_key) = 'auditor')
  );

revoke all on public.reqgen_paper_views from anon;
grant select, insert on public.reqgen_paper_views to authenticated;

insert into v640_report values ('1', 'reqgen_paper_views', 'ready: insert own, read own (Auditor and Super Admin read all)');

-- 2. App screens updates over the air (BAS-1218) --------------------------------------------
create table if not exists public.reqgen_app_bundles (
  id uuid primary key default gen_random_uuid(),
  version text not null unique,
  min_build int not null,
  path text not null,
  checksum text not null check (checksum ~ '^[0-9a-f]{64}$'),
  size_label text default '',
  notes jsonb not null default '{}'::jsonb,
  released_at timestamptz not null default now(),
  active boolean not null default false
);
alter table public.reqgen_app_bundles enable row level security;
drop policy if exists bundles_read on public.reqgen_app_bundles;
create policy bundles_read on public.reqgen_app_bundles for select to anon, authenticated using (active);
grant select on public.reqgen_app_bundles to anon, authenticated;
-- No insert, update or delete for anyone signed in: bundles are added in the SQL Editor only.
revoke insert, update, delete on public.reqgen_app_bundles from anon, authenticated;

insert into v640_report values ('2', 'reqgen_app_bundles', 'ready: the app reads active rows only; rows are added in the SQL Editor');

-- 3. app-files bucket (public: print fonts and logos only, never people's files) -------------
insert into storage.buckets (id, name, public)
values ('app-files', 'app-files', true)
on conflict (id) do update set public = true;

insert into v640_report values ('3', 'storage bucket app-files', 'ready (public). Upload only fonts and logos here.');

-- 3b. PowerPoint (.pptx) may now be attached. Only if the bucket keeps a list of allowed kinds.
update storage.buckets
set allowed_mime_types = allowed_mime_types || array['application/vnd.openxmlformats-officedocument.presentationml.presentation']
where id in ('request-attachments', 'voucher-attachments')
  and allowed_mime_types is not null
  and not ('application/vnd.openxmlformats-officedocument.presentationml.presentation' = any (allowed_mime_types));
insert into v640_report
select '3b', 'attachments may be .pptx (' || id || ')', case when allowed_mime_types is null then 'yes (no list of kinds)' else 'yes (added to the list)' end
from storage.buckets where id in ('request-attachments', 'voucher-attachments');

-- 3c. WhatsApp log (6.4.0) --------------------------------------------------------------------
-- One row per WhatsApp notice or code: which template, to whom (phone masked), and what Meta said.
-- The code itself and the message words are never stored here. Written by the server only.
create table if not exists public.reqgen_whatsapp_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  intent text not null,
  template text,
  recipient_user_id uuid,
  request_id uuid,
  phone_masked text,
  status text not null,
  wa_message_id text,
  error text,
  sent_by uuid
);
create index if not exists reqgen_whatsapp_log_created on public.reqgen_whatsapp_log (created_at desc);
alter table public.reqgen_whatsapp_log enable row level security;
drop policy if exists whatsapp_log_read on public.reqgen_whatsapp_log;
create policy whatsapp_log_read on public.reqgen_whatsapp_log
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.system_account = 'superadmin'));
revoke all on public.reqgen_whatsapp_log from anon, authenticated;
grant select on public.reqgen_whatsapp_log to authenticated;
insert into v640_report values ('3c', 'reqgen_whatsapp_log', 'ready: server writes, Super Admin reads');

-- 4. Checks ------------------------------------------------------------------------------------
insert into v640_report
select '4', 'app release table', case when to_regclass('public.reqgen_app_releases') is not null then 'found' else 'MISSING: run the 6.0.0 app step first' end;
insert into v640_report
select '4', 'get_requests_ready_for_payment_voucher', case when exists (select 1 from pg_proc where proname = 'get_requests_ready_for_payment_voucher') then 'found' else 'MISSING' end;

-- the read-only review paper (A3) opens before a request is completed: the print function must allow it
insert into v640_report
select '4', 'get_print_request_detail', case
  when not exists (select 1 from pg_proc where proname = 'get_print_request_detail') then 'MISSING'
  when exists (select 1 from pg_proc where proname = 'get_print_request_detail' and pg_get_functiondef(oid) ~* 'complet|paid') then 'CHECK: it mentions Completed or Paid. Send this row to the developer.'
  else 'found' end;

commit;

select step, item, result from v640_report order by step, item;
