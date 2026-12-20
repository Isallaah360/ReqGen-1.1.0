-- =====================================================================================
-- ReqGen 6.4.0, item A5: why some treated requests do not reach Generate from Requests
-- for the ALLI Account Officer. READ ONLY: this changes nothing.
--
-- Run it in Supabase > SQL Editor, then download each result (the small "Download" button
-- above the results, CSV) and send the files to the developer, with two or three request
-- numbers that are missing.
-- =====================================================================================

-- 1. The code of the voucher list and the voucher functions, as they are live today
select p.proname as function_name, pg_get_function_identity_arguments(p.oid) as arguments, pg_get_functiondef(p.oid) as code
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('get_requests_ready_for_payment_voucher', 'reqgen_pv_generate', 'generate_payment_voucher',
                    'generate_multi_payment_voucher', 'reqgen_pv_record', 'get_payment_vouchers', 'reqgen_pv_list')
order by 1;

-- 2. Treated (paid or completed) requests of the last 120 days that are on no live voucher,
--    with their office and the Account Officer they were sent to
select r.request_no, r.status, r.current_stage, r.request_type, r.personal_category, r.amount,
       d.name as office, r.assigned_account_officer_name,
       r.assigned_account_officer_id, r.assigned_account_officer_user_id,
       r.subhead_id is not null as has_subhead,
       r.updated_at
from public.requests r
left join public.departments d on d.id = r.dept_id
where r.updated_at > now() - interval '120 days'
  and (r.status ilike '%paid%' or r.status ilike '%complet%' or r.current_stage ilike '%hr%filing%')
  and not exists (
    select 1 from public.payment_voucher_items i
    join public.payment_vouchers v on v.id = i.voucher_id
    where i.request_id = r.id and coalesce(v.status, '') not ilike '%cancel%')
order by d.name, r.updated_at desc
limit 200;

-- 3. The Account Officers and the offices they look after
select p.full_name, pr.role_key, pr.role_name, pr.is_active, d.name as office
from public.profile_roles pr
join public.profiles p on p.id = pr.profile_id
left join public.departments d on d.id = p.dept_id
where lower(pr.role_key) in ('account', 'accounts', 'accountofficer')
order by 1;

-- 4. Which office sends its requests to which Account Officer
select d.name as office, r.*
from public.department_account_routing r
left join public.departments d on d.id = r.dept_id
order by 1;
