-- =====================================================================
-- 010 資安加強（可重複執行）
-- 1. 沒被培雅邀請的 Email 不能註冊帳號（陌生人連帳號都建不起來）
-- 2. 沒登入的人不能呼叫任何資料庫函式；登入的人能用的維持原樣
-- 3. 稽核紀錄（audit_log）只能看、不能改、不能刪
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. 註冊前先檢查：這個 Email 有沒有還沒用掉的邀請
--    培雅在網站「帳號管理」開帳號就會產生邀請；
--    要在後台 Authentication → Add user 建帳號，也要先用 supabase/tools/add-user.sql 登記 Email
-- ---------------------------------------------------------------------
create or replace function public.block_uninvited_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.account_invites i
     where lower(i.email) = lower(new.email) and i.claimed_at is null
  ) then
    raise exception 'signup_not_invited: 這個 Email 還沒有被邀請';
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_signup_guard on auth.users;
create trigger on_auth_user_signup_guard before insert on auth.users
  for each row execute function public.block_uninvited_signup();

revoke execute on function public.block_uninvited_signup() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. 函式權限：登入的人原本能用的，明確給 authenticated；
--    再把「所有人（public）」和「沒登入（anon）」的權限全部收回
-- ---------------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and has_function_privilege('authenticated', p.oid, 'execute')
  loop
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
  end loop;
end $$;

-- 之後新增的函式，預設也不給沒登入的人（只給登入的人）
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;
alter default privileges in schema public grant execute on functions to authenticated;

-- ---------------------------------------------------------------------
-- 3. 稽核紀錄只能看
-- ---------------------------------------------------------------------
revoke insert, update, delete, truncate on public.audit_log from anon, authenticated;

commit;
