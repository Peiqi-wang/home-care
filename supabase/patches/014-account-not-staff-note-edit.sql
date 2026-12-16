-- =====================================================================
-- 014 護理師共用帳號不是一個人、病人備註可以修改
--   1. 名單上連到登入帳號的那一列（護理師共用帳號）不能被排班；之前排給它、還沒結束的班改成未排班
--   2. 病人備註可以改內容和分類（改之前的內容會留在異動紀錄 audit_log）
--   要在 013 之後跑；新建的不用跑（schema.sql 已包含）；可以重跑
-- =====================================================================

-- 1. 排班時檢查：要排的人必須在職、而且是名單上的人（不是共用登入帳號）
create or replace function public.guard_shift_staff_active() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.staff_id is null or new.ends_at <= now() then return new; end if;
  if tg_op = 'UPDATE' and new.staff_id is not distinct from old.staff_id and new.ends_at = old.ends_at then return new; end if;
  if exists (select 1 from public.staff_roster r
             where r.id = new.staff_id and (not r.active or r.removed_at is not null)) then
    raise exception 'staff_inactive: 這位人員已離職或不在名單上，不能排班' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.staff_roster r
             where r.id = new.staff_id and r.role = 'nurse' and r.profile_id is not null) then
    raise exception 'staff_is_account: 這是護理師共用的登入帳號，不是一個人，請排名單上的人' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function public.guard_shift_staff_active() from public, anon, authenticated;
drop trigger if exists shifts_staff_active on public.shifts;
create trigger shifts_staff_active before insert or update on public.shifts
  for each row execute function public.guard_shift_staff_active();

-- 之前排給共用登入帳號、還沒結束的班：改成未排班（過去的班不動）
update public.shifts s set staff_id = null
  from public.staff_roster r
 where r.id = s.staff_id and s.ends_at > now() and r.role = 'nurse' and r.profile_id is not null;

-- 2. 病人備註：內容和分類可以改；誰寫的、什麼時候寫的不能改；標成不再適用後不能恢復
create or replace function public.guard_patient_note() returns trigger
language plpgsql as $$
begin
  if new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
     or new.staff_name is distinct from old.staff_name or new.patient_id is distinct from old.patient_id then
    raise exception '備註是誰寫的、什麼時候寫的不能修改';
  end if;
  if old.archived_at is not null and new.archived_at is null then
    raise exception '已刪除的備註不能恢復';
  end if;
  if old.archived_at is not null and (new.content is distinct from old.content or new.category is distinct from old.category) then
    raise exception '已刪除的備註不能修改';
  end if;
  if new.archived_at is not null and old.archived_at is null then
    new.archived_by := auth.uid();
  end if;
  if auth.uid() is not null then new.updated_by := auth.uid(); end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.guard_patient_note() from public, anon, authenticated;
