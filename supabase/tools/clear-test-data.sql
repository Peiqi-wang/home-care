-- =====================================================================
-- 清掉測試期間的假資料，準備讓學姊補登以前的真資料
--
-- 會刪掉：
--   照護紀錄（生命徵象、血糖、飲食、排泄…全部）、交班、待辦、臨時指定、家務打勾、
--   聊天室訊息、傷口和塗藥紀錄、採購清單、管路的換管歷史和日期（管路和週期留著）、
--   病人備註、補充資訊、AI 規則、通知「已處理」的勾選、推播和 AI 的使用紀錄
--
-- 會留著：
--   藥膏／點滴／症狀等選項、藥物清單、照護指引、人員名單、排班、管路種類和更換週期、
--   帳號、病人資料、後台其他設定
--
-- 刪了就救不回來，確定再執行。整份一起跑，中間出錯會全部取消、什麼都不會刪。
-- =====================================================================
begin;

-- 照護紀錄、交班、待辦、臨時指定、家務打勾
delete from public.care_records;
delete from public.handover_notes;
delete from public.tasks;
delete from public.hour_assignments;
delete from public.guide_checks;

-- 聊天、傷口（連塗藥紀錄）、採購
delete from public.chat_messages;
delete from public.wound_assessments;
delete from public.wounds;
delete from public.shopping_items;

-- 管路：舊的換管紀錄刪掉；每條管路和更換週期留著，只把日期清空（學姊再填真正的日期）
alter table public.tubes alter column inserted_on drop not null;
delete from public.tubes where removed_on is not null;
update public.tubes set inserted_on = null, note = null, staff_name = null;

-- 病人備註、補充資訊
delete from public.patient_notes;
delete from public.team_notes;

-- AI 規則清空（牛奶備註等其他設定不動）
update public.patient_config
set config = jsonb_set(config, '{aiTrainingRules}', '[]'::jsonb)
where config ? 'aiTrainingRules';

-- 通知「已處理」的勾選（藥膏、點滴、症狀等選項不動）
delete from public.option_lists where list_key = 'notifChecked';

-- 推播去重和 AI 次數的紀錄
delete from public.push_sent;
delete from public.ai_logs;

commit;

-- 跑完看一下：上面刪的應該都是 0，留著的有數字
select '照護紀錄（應為 0）' as 項目, count(*) from public.care_records
union all select '聊天（應為 0）', count(*) from public.chat_messages
union all select '藥物清單（留著）', count(*) from public.medication_orders where active
union all select '藥膏等選項（留著）', count(*) from public.option_lists
union all select '照護指引（留著）', count(*) from public.care_guides
union all select '人員名單（留著）', count(*) from public.staff_roster where removed_at is null
union all select '管路（留著，日期清空）', count(*) from public.tubes;
