-- =====================================================================================
-- ReqGen security check (READ-ONLY: it changes nothing). 2 December 2026.
--
-- Run it in the Supabase SQL editor, then Export CSV (or take a screenshot) and send it
-- to Barderian. It answers the questions the code alone cannot answer, because some
-- rules were set in Supabase directly in the early versions:
--
--   A. Can a staff member change their OWN position (role), Super Admin mark, department
--      or active status through the database? (the most important check)
--   B. Does every table have row security switched on?
--   C. Can someone who is NOT signed in run database functions?
--   D. Which storage folders are public (anyone with the link can open the file)?
--   E. Who can read staff e-mails and phone numbers?
--
-- Each row ends with RESULT: OK, CHECK (needs a look) or RISK (needs fixing).
-- =====================================================================================

with
-- A. the rules on the staff records (profiles)
prof_policies as (
  select policyname, cmd, array_to_string(roles, ',') as roles, coalesce(qual, '') as using_rule, coalesce(with_check, '') as check_rule
  from pg_policies where schemaname = 'public' and tablename = 'profiles'
),
prof_update_cols as (
  -- columns a signed-in person may change directly (table-wide grant = every column)
  select c.column_name,
         has_column_privilege('authenticated', 'public.profiles', c.column_name, 'UPDATE') as can_update,
         has_column_privilege('authenticated', 'public.profiles', c.column_name, 'INSERT') as can_insert
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = 'profiles'
),
prof_guard as (
  select count(*) as n from pg_trigger t
  where t.tgrelid = 'public.profiles'::regclass and not t.tgisinternal
    and pg_get_triggerdef(t.oid) ilike '%before%'
)
select 'A1 staff records: rule' as check_item, policyname || ' (' || cmd || ', ' || roles || ')' as detail,
       left('USING ' || using_rule || ' CHECK ' || check_rule, 300) as rule,
       case when cmd in ('UPDATE', 'INSERT', 'ALL') and roles ~ '(authenticated|public)' then 'CHECK' else 'OK' end as result
from prof_policies
union all
select 'A2 staff records: sensitive column a person can change about themselves', column_name,
       case when can_update then 'UPDATE allowed' else '' end || case when can_insert then ' INSERT allowed' else '' end,
       case when column_name in ('role', 'system_account', 'is_active', 'dept_id') and (can_update or can_insert) then 'RISK' else 'OK' end
from prof_update_cols
where column_name in ('role', 'system_account', 'is_active', 'dept_id', 'email', 'phone', 'signature_url')
union all
select 'A3 staff records: before-save guard triggers', n::text || ' trigger(s)', 'a guard should block changes to role, system_account, is_active, dept_id',
       'CHECK'
from prof_guard
union all
-- A4. position rows (profile_roles) and "acting as" (user_active_roles)
select 'A4 positions: rule on ' || tablename, policyname || ' (' || cmd || ', ' || array_to_string(roles, ',') || ')',
       left('USING ' || coalesce(qual, '') || ' CHECK ' || coalesce(with_check, ''), 300),
       case when tablename = 'profile_roles' and cmd in ('INSERT', 'UPDATE', 'ALL') and coalesce(with_check, qual, '') ~ 'auth\.uid\(\)\s*=\s*profile_id' then 'RISK' else 'CHECK' end
from pg_policies where schemaname = 'public' and tablename in ('profile_roles', 'user_active_roles')

union all
-- B. tables without row security
select 'B  table without row security', c.relname, 'anyone with the public key could read or change it', 'RISK'
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
union all
select 'B  tables with row security', count(*)::text || ' tables', '', 'OK'
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity

union all
-- C. functions a person who is NOT signed in can run (SECURITY DEFINER runs with full rights)
select 'C  function open to visitors (not signed in)', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
       case when p.prosecdef then 'runs with full rights' else 'runs with the visitor''s rights' end,
       case when p.prosecdef then 'RISK' else 'CHECK' end
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f'
  and p.prorettype <> 'trigger'::regtype
  and has_function_privilege('anon', p.oid, 'EXECUTE')

union all
-- D. public storage folders
select 'D  public storage folder', b.id, 'anyone with a file''s link can open it',
       case when b.id in ('app-releases') then 'OK' when b.id in ('avatars') then 'CHECK' else 'RISK' end
from storage.buckets b where b.public

union all
-- E. who can read e-mails and phone numbers
select 'E  e-mail and phone column readable by every signed-in person', c.column_name,
       'protected only by the row rules on profiles (see A1)',
       case when has_column_privilege('authenticated', 'public.profiles', c.column_name, 'SELECT') then 'CHECK' else 'OK' end
from information_schema.columns c
where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name in ('email', 'phone')

union all
-- F. 2FA is enforced by the screens; is it also enforced by the database?
select 'F  database rules that require 2FA (aal2)', count(*)::text || ' rule(s)',
       'without these, a stolen password alone can read data through the database link',
       case when count(*) > 0 then 'OK' else 'RISK' end
from pg_policies where qual ilike '%aal2%' or with_check ilike '%aal2%'

order by 1, 2;
