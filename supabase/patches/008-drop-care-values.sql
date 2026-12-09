-- =====================================================================
-- 008：拿掉「病人價值與照護偏好」（照護偏好、家屬回憶紀錄、預立醫療意願）
--
-- 這一塊不在原本的需求裡，首頁和後台都已經拿掉，這裡把資料庫對應的欄位和表一起刪掉：
--   patients.care_preferences、patients.ad_signed、patients.ad_signed_on、family_memories 整張表
-- 「家庭共享決策」（care_decisions、care_decision_reads）、照護等級、下一次返診都保留
--
-- 要先跑過 005。整支可以重複執行。刪掉的資料無法復原。
-- =====================================================================
begin;

alter table public.patients drop constraint if exists patients_ad_signed_on_check;
alter table public.patients
  drop column if exists care_preferences,
  drop column if exists ad_signed,
  drop column if exists ad_signed_on;

drop table if exists public.family_memories;

commit;
