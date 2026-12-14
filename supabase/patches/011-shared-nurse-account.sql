-- =====================================================================
-- 011 護理師共用一個帳號
--   護理師不再一人一個帳號：大家用同一個護理師帳號登入，在護理師頁上方選「這個時段是誰」
--   培雅在排班排好的時段優先（護理師不能改）；沒排的時段護理師自己選
--   要在 010 之後跑；新建的不用跑；可以重跑
--   共用帳號怎麼建：supabase/tools/shared-nurse-account.sql
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. 誰做的：共用帳號看不出是哪位護理師，另外存「值班護理師的名字」
--    （照護紀錄存在內容的 by 欄位，不用改資料表）
-- ---------------------------------------------------------------------
alter table public.chat_messages     add column if not exists staff_name text;
alter table public.tubes             add column if not exists staff_name text;
alter table public.wound_assessments add column if not exists staff_name text;

-- ---------------------------------------------------------------------
-- 2. 培雅排的班優先：培雅排好的時段，護理師帳號不能改、不能刪
--    （沒排或護理師自己選的時段，護理師可以改；培雅永遠可以改）
-- ---------------------------------------------------------------------
create or replace function public.guard_admin_shift() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return coalesce(new, old); end if;
  if exists (select 1 from public.profiles p
             where p.id = coalesce(old.updated_by, old.created_by) and p.role = 'admin') then
    raise exception 'shift_locked: 這個時段培雅已經排班，護理師不能改' using errcode = 'insufficient_privilege';
  end if;
  return coalesce(new, old);
end $$;
revoke execute on function public.guard_admin_shift() from public, anon, authenticated;
drop trigger if exists shifts_guard_admin on public.shifts;
create trigger shifts_guard_admin before update or delete on public.shifts
  for each row execute function public.guard_admin_shift();

commit;
