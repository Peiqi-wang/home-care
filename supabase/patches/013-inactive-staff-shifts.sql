-- =====================================================================
-- 013 離職的人不能再被排班
--   1. 還沒結束的班（含正在上的班）不能排離職或已移出名單的人
--   2. 有人改成離職或移出名單時，他還沒結束的班自動改成未排班（過去的班保留他的名字）
--   要在 011 之後跑；新建的不用跑（schema.sql 已包含）；可以重跑
-- =====================================================================

-- 1. 排班時檢查：要排的人必須在職
create or replace function public.guard_shift_staff_active() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.staff_id is null or new.ends_at <= now() then return new; end if;
  if tg_op = 'UPDATE' and new.staff_id is not distinct from old.staff_id and new.ends_at = old.ends_at then return new; end if;
  if exists (select 1 from public.staff_roster r
             where r.id = new.staff_id and (not r.active or r.removed_at is not null)) then
    raise exception 'staff_inactive: 這位人員已離職或不在名單上，不能排班' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function public.guard_shift_staff_active() from public, anon, authenticated;
drop trigger if exists shifts_staff_active on public.shifts;
create trigger shifts_staff_active before insert or update on public.shifts
  for each row execute function public.guard_shift_staff_active();

-- 2. 改成離職／移出名單：還沒結束的班改成未排班
create or replace function public.clear_shifts_of_inactive_staff() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (old.active and not new.active) or (old.removed_at is null and new.removed_at is not null) then
    update public.shifts set staff_id = null where staff_id = new.id and ends_at > now();
  end if;
  return new;
end $$;
revoke execute on function public.clear_shifts_of_inactive_staff() from public, anon, authenticated;
drop trigger if exists staff_roster_clear_shifts on public.staff_roster;
create trigger staff_roster_clear_shifts after update on public.staff_roster
  for each row execute function public.clear_shifts_of_inactive_staff();

-- 3. 之前已經離職、卻還排在之後的班：現在清掉
update public.shifts s set staff_id = null
  from public.staff_roster r
 where r.id = s.staff_id and s.ends_at > now() and (not r.active or r.removed_at is not null);
