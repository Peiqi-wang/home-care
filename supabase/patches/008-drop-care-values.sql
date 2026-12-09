-- =====================================================================
-- 008：拿掉不需要的家屬功能，家屬頁改成只看病人數據
--
-- 這些不在原本的需求裡，網頁已經拿掉，這裡把資料庫對應的部分一起刪掉：
--   「病人價值與照護偏好」：patients.care_preferences、ad_signed、ad_signed_on、family_memories 表
--   「家庭共享決策」：care_decisions、care_decision_reads 表、patient_members 的 relation、is_primary_contact
--   家屬頁舊的每日次數統計 family_daily
-- 新增家屬頁要用的 family_vitals、family_io（生命徵象、血糖、進出量；看不到護理紀錄原文）
-- 照護等級、下一次返診保留
--
-- 要先跑過 007。整支可以重複執行。刪掉的資料無法復原。
-- =====================================================================
begin;

-- ---------- 刪掉不需要的欄位和表 ----------
alter table public.patients drop constraint if exists patients_ad_signed_on_check;
alter table public.patients
  drop column if exists care_preferences,
  drop column if exists ad_signed,
  drop column if exists ad_signed_on;

drop table if exists public.family_memories;
drop table if exists public.care_decision_reads;
drop table if exists public.care_decisions;

drop index if exists public.patient_members_one_primary_uq;
alter table public.patient_members
  drop column if exists relation,
  drop column if exists is_primary_contact;

drop function if exists public.family_daily(uuid, integer);

-- ---------------------------------------------------------------------
-- 家屬頁用：只回傳病人數據（生命徵象、血糖、進出量），不回傳護理紀錄原文
--   family_vitals：最近 days 天每一次量測；family_io：最近 days 天每一筆攝取／排出
--   只有看得到這位病人的人（醫護、這位病人的家屬）拿得到
-- ---------------------------------------------------------------------
create or replace function public.family_vitals(pid uuid, days integer default 7)
returns table (measured_at timestamptz, bt numeric, hr numeric, rr numeric, spo2 numeric, sbp numeric, dbp numeric, glucose numeric)
language sql stable security definer set search_path = public as $$
  select v.measured_at, v.bt, v.hr, v.rr, v.spo2, v.sbp, v.dbp, v.glucose
  from vitals v
  where v.patient_id = pid and public.can_view_patient(pid)
    and v.measured_at >= (((now() at time zone 'Asia/Taipei')::date - (least(greatest(days, 1), 366) - 1))::timestamp at time zone 'Asia/Taipei')
    and num_nonnulls(v.bt, v.hr, v.rr, v.spo2, v.sbp, v.dbp, v.glucose) > 0
  order by v.measured_at
$$;

create or replace function public.family_io(pid uuid, days integer default 7)
returns table (occurred_at timestamptz, kind text, amount_ml numeric)
language sql stable security definer set search_path = public as $$
  select x.occurred_at, x.kind, x.amount_ml
  from intake_output x
  where x.patient_id = pid and public.can_view_patient(pid)
    and x.occurred_at >= (((now() at time zone 'Asia/Taipei')::date - (least(greatest(days, 1), 366) - 1))::timestamp at time zone 'Asia/Taipei')
  order by x.occurred_at
$$;

revoke execute on function public.family_vitals(uuid, integer) from public, anon;
revoke execute on function public.family_io(uuid, integer) from public, anon;
grant execute on function public.family_vitals(uuid, integer) to authenticated;
grant execute on function public.family_io(uuid, integer) to authenticated;

commit;
