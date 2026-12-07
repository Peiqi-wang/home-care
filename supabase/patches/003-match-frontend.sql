-- =====================================================================
-- 修補 003：資料庫照網站畫面重新整理（可重複執行）
-- 執行方式：先跑完 002，再到 SQL Editor → 貼上全部 → Run
--
-- 原則：網站畫面上有的資料才留欄位；畫面沒有用到的欄位、資料表、檢視表全部刪掉。
--   刪掉的欄位裡如果有資料，會一起消失（目前網站都沒有寫入這些欄位）。
--   稽核紀錄（audit_log）不是畫面資料，但用來追查誰改了什麼，保留。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 新增：護理人員電話（照護團隊的「撥打電話」按鈕要用；培雅在人員名單填寫）
-- ---------------------------------------------------------------------
alter table public.staff_roster add column if not exists phone text;

-- ---------------------------------------------------------------------
-- 2. 刪掉網站沒有用到的檢視表（要先刪，才能刪後面的欄位）
-- ---------------------------------------------------------------------
drop view if exists public.daily_io;     -- 每日 I/O 合計：網站自己算
drop view if exists public.tubes_due;    -- 管路到期：網站自己算

-- ---------------------------------------------------------------------
-- 3. 刪掉網站沒有用到的資料表
-- ---------------------------------------------------------------------
drop table if exists public.medication_administrations;  -- 給藥紀錄：畫面上沒有這個功能
drop table if exists public.notifications;               -- 通知：網站即時算出來，不存

-- ---------------------------------------------------------------------
-- 4. 刪掉網站沒有用到的欄位
-- ---------------------------------------------------------------------
-- 帳號：電話改放在護理人員名單（沒有帳號的護理師也能填）
alter table public.profiles
  drop column if exists phone,
  drop column if exists title;

-- 病人：畫面只用到姓名、床號
alter table public.patients
  drop column if exists birth_date,
  drop column if exists gender,
  drop column if exists care_level,
  drop column if exists diagnoses,
  drop column if exists allergies,
  drop column if exists advance_directive,
  drop column if exists care_preferences,
  drop column if exists note;

alter table public.patient_members
  drop column if exists relation,
  drop column if exists is_primary_contact;

-- 排班：用姓名（staff_name）記錄值班人員
alter table public.shifts
  drop column if exists nurse_id,
  drop column if exists note;

alter table public.vitals
  drop column if exists consciousness,
  drop column if exists on_oxygen;

alter table public.intake_output
  drop column if exists direction;

alter table public.medication_orders
  drop column if exists route,
  drop column if exists category,
  drop column if exists is_fever_med,
  drop column if exists start_date,
  drop column if exists end_date,
  drop column if exists note;

alter table public.tubes
  drop column if exists site,
  drop column if exists size;

alter table public.wounds
  drop column if exists kind,
  drop column if exists stage,
  drop column if exists note;

-- 傷口評估：畫面只記錄塗了哪些藥膏
alter table public.wound_assessments
  drop column if exists length_cm,
  drop column if exists width_cm,
  drop column if exists depth_cm,
  drop column if exists exudate,
  drop column if exists wound_bed,
  drop column if exists photo_path,
  drop column if exists note;

alter table public.handover_notes
  drop column if exists shift_id,
  drop column if exists ai_summary;

alter table public.tasks
  drop column if exists item_key,
  drop column if exists assigned_to;

-- 採購清單：畫面沒有「取消」，只有新增和打勾完成
drop index if exists public.shopping_patient_idx;
alter table public.shopping_items
  drop column if exists cancelled_at;
create index if not exists shopping_patient_idx on public.shopping_items(patient_id, done, end_on);

-- ---------------------------------------------------------------------
-- 5. 傷口照片的存取規則：畫面沒有上傳照片，規則拿掉
--    （空的 wound-photos 儲存空間可以到 Storage 頁面手動刪除，留著也沒影響）
-- ---------------------------------------------------------------------
do $$
begin
  drop policy if exists wound_photos_select on storage.objects;
  drop policy if exists wound_photos_insert on storage.objects;
  drop policy if exists wound_photos_update on storage.objects;
  drop policy if exists wound_photos_delete on storage.objects;
exception when others then
  raise notice '傷口照片規則沒有刪除（%），不影響網站', sqlerrm;
end $$;

-- ---------------------------------------------------------------------
-- 6. 家屬：畫面只有每天的次數統計（family_daily），不再能直接讀
--    生命徵象、照護指引、交班的原文
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['vitals', 'care_guides', 'handover_notes']
  loop
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select to authenticated using (public.is_staff_of(patient_id))', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 7. 藥物：預設 12 項常規藥物
--    weekdays：只有特定星期才給（0=週日…6=週六；例如 Iron 只有二／四／六），空＝每天
--    source 加上 'nurse'：護理師在網站「＋ 新增藥物」加的藥也存進資料庫
--    每位病人缺哪一項就補哪一項（已經有的不重複新增）
-- ---------------------------------------------------------------------
alter table public.medication_orders add column if not exists weekdays smallint[] not null default '{}';
alter table public.medication_orders drop constraint if exists medication_orders_source_check;
alter table public.medication_orders add constraint medication_orders_source_check
  check (source in ('physician', 'peiya', 'nurse'));

insert into public.medication_orders (patient_id, name, dose, frequency, scheduled_hours, weekdays)
select p.id, d.name, d.dose, d.frequency, d.hours::smallint[], d.weekdays::smallint[]
from public.patients p
cross join (values
    ('Tramadol', '1/2#', 'Q6h', '{5,11,17,23}', '{}'),
    ('Transamin', '1#', 'Qid', '{5,11,17,23}', '{}'),
    ('Forlax', '1pk', 'QD', '{9}', '{}'),
    ('Mgo', '2#', 'Tid', '{5,11,17}', '{}'),
    ('Morpride', '1#', 'Tid', '{5,17,23}', '{}'),
    ('Kascoal', '1#', 'Tid', '{5,17,23}', '{}'),
    ('Norvasc', '1#', 'QD', '{11}', '{}'),
    ('Diovan', '1#', 'Q12h', '{11,23}', '{}'),
    ('Actein', '1#', 'QD', '{11}', '{}'),
    ('益生菌', '1pk', 'Q12h', '{11,23}', '{}'),
    ('Trajenta', '1#', 'QDAC', '{5}', '{}'),
    ('Iron', '1bot', 'Q2.4.6W (每週二/四/六 21點)', '{21}', '{2,4,6}')
) as d(name, dose, frequency, hours, weekdays)
where p.archived_at is null
  and not exists (select 1 from public.medication_orders m
                  where m.patient_id = p.id and m.name = d.name and m.active);

select '003 完成' as result;
