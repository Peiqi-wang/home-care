-- =====================================================================
-- 006：同一個意思只存一個地方＋補上資料完整性檢查
--
-- A. 照護紀錄只存一份
--    ・每小時照護紀錄（care_records）是唯一來源。
--      生命徵象（vitals）、進出量（intake_output）改成「從照護紀錄即時算出來的檢視表」，
--      不再另外存一份，兩邊永遠一致。舊表裡沒有對應照護紀錄的資料（示範資料）會先搬進照護紀錄。
--    ・照護紀錄裡的「歷史顯示文字」與「操作者姓名」不再存，顯示時從紀錄內容和帳號算出來。
--    ・同一時段、同一項目只能有一筆有效紀錄；存檔改用 save_care_record（作廢舊的＋新增新的一次完成）。
--    ・數值合理範圍（體溫 30–45…）改在照護紀錄存檔時檢查。
--    ・塗藥紀錄的病人一定要和傷口的病人相同；時段只能是 00–23、指定種類只能是固定幾種；
--      主要聯絡人每位病人最多一位；人員名單不能有重複姓名。
--    ・移除用不到的欄位：後台設定的 itemCategoryOverrides、團隊筆記的「培雅調整紀錄」。
-- B. 設定各歸一處
--    ・培雅新增的藥物 → 藥物醫囑（medication_orders，source = 'peiya'）
--    ・IV 選項、症狀選項 → 選項清單（option_lists；只有管理者能改，藥膏清單護理師也能改）
--    ・培雅的電話 → 人員名單（staff_roster，role = 'supervisor'）
-- C. 姓名改用連結、欄位名稱統一
--    ・人員名單連到帳號（profile_id）；排班存「人員名單的哪一位」（staff_id），不再存姓名、時段文字
--    ・聊天、採購不再另存姓名；採購「完成」由完成時間判斷；預排指定不再存顯示用的文字與時間；
--      換管週期文字由天數算
--    ・「誰寫的」一律叫 created_by（原本叫 recorded_by／written_by／sender_id）
--
-- 執行前請先確認 001～005 都跑過。可以重複執行。
-- ★ 網站程式和這支一起更新：推送後請馬上執行，否則網站會存不進去。
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0. 共用：把「36.5」「98%」「120 c.c.」這類文字轉成數字（規則和網站 CareModel 一樣）
-- ---------------------------------------------------------------------
-- 去掉數字以外的字再取開頭的數字（網站的 toNum）
create or replace function public.care_num(v text) returns numeric
language sql immutable as $$
  select ((regexp_match(regexp_replace(coalesce(v, ''), '[^0-9.\-]', '', 'g'), '^-?\d*\.?\d+'))[1])::numeric
$$;
-- 只接受純數字（網站的 pureNum）
create or replace function public.care_pure_num(v text) returns numeric
language sql immutable as $$
  select case when btrim(coalesce(v, '')) ~ '^\d+(\.\d+)?$' then btrim(v)::numeric end
$$;

-- ---------------------------------------------------------------------
-- 1. 「誰寫的」統一叫 created_by
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select * from (values
      ('care_records', 'recorded_by'), ('wound_assessments', 'recorded_by'), ('handover_notes', 'written_by'),
      ('team_notes', 'written_by'), ('family_memories', 'written_by'), ('chat_messages', 'sender_id')) v(t, c)
  loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = r.t and column_name = r.c) then
      execute format('alter table public.%I rename column %I to created_by', r.t, r.c);
    end if;
    if exists (select 1 from pg_constraint where conname = format('%s_%s_fkey', r.t, r.c)) then
      execute format('alter table public.%I rename constraint %I to %I', r.t, format('%s_%s_fkey', r.t, r.c), format('%s_created_by_fkey', r.t));
    end if;
  end loop;
end $$;

-- =====================================================================
-- A. 照護紀錄只存一份
-- =====================================================================

-- A-1 舊示範資料的翻身紀錄格式不對（少了 rec 一層），補成網站讀得到的格式
update public.care_records
set data = jsonb_build_object('rec', jsonb_build_object('turn', jsonb_build_object(
      'position', data->>'position', 'execTime', to_char(performed_at at time zone 'Asia/Taipei', 'HH24:MI'))))
where item_key = 'turn' and voided_at is null and data ? 'position' and not data ? 'rec';

-- A-2 不再存「歷史顯示文字」和「操作者姓名」（顯示時由紀錄內容與 created_by 算出來）
update public.care_records c
set data = jsonb_build_object('rec', coalesce((
      select jsonb_object_agg(e.k, case when jsonb_typeof(e.v) = 'object' then e.v - 'operator' else e.v end)
      from jsonb_each(case when jsonb_typeof(c.data->'rec') = 'object' then c.data->'rec' else '{}'::jsonb end) e(k, v)), '{}'::jsonb))
where c.voided_at is null and (
  c.data ? 'history' or exists (
    select 1 from jsonb_each(case when jsonb_typeof(c.data->'rec') = 'object' then c.data->'rec' else '{}'::jsonb end) e(k, v)
    where jsonb_typeof(e.v) = 'object' and e.v ? 'operator'));

-- A-3 同一時段、同一項目有兩筆以上有效紀錄 → 留最新的，其他作廢
update public.care_records c
set voided_at = now(), void_reason = '同時段重複的有效紀錄（006 整理）'
where c.voided_at is null and exists (
  select 1 from public.care_records d
  where d.patient_id = c.patient_id and d.item_key = c.item_key and d.performed_at = c.performed_at
    and d.voided_at is null and d.id > c.id);

-- A-4 舊的 vitals／intake_output 表：只存在那裡、沒有對應照護紀錄的資料先搬進照護紀錄，再把表換成檢視表
do $$
begin
  if exists (select 1 from pg_class where oid = to_regclass('public.vitals') and relkind = 'r') then
    -- 生命徵象（網站存的那些標了 hourly:，照護紀錄裡本來就有）
    insert into public.care_records (patient_id, item_key, performed_at, data, created_by, created_at)
    select distinct on (v.patient_id, v.measured_at) v.patient_id, 'vitals', v.measured_at,
      jsonb_build_object('rec', jsonb_build_object('vitals', jsonb_strip_nulls(jsonb_build_object(
        'bt', trim_scale(v.bt)::text, 'hr', v.hr::text, 'rr', v.rr::text, 'spo2', v.spo2::text,
        'bp', case when v.sbp is not null or v.dbp is not null then coalesce(v.sbp::text, '') || '/' || coalesce(v.dbp::text, '') end,
        'execTime', to_char(v.measured_at at time zone 'Asia/Taipei', 'HH24:MI'))))),
      v.recorded_by, v.created_at
    from public.vitals v
    where v.voided_at is null and coalesce(v.note, '') not like 'hourly:%'
      and num_nonnulls(v.bt, v.hr, v.rr, v.spo2, v.sbp, v.dbp) > 0
      and not exists (select 1 from public.care_records c where c.patient_id = v.patient_id and c.item_key = 'vitals'
                      and c.performed_at = v.measured_at and c.voided_at is null)
    order by v.patient_id, v.measured_at, v.id desc;

    -- 血糖／胰島素
    insert into public.care_records (patient_id, item_key, performed_at, data, created_by, created_at)
    select distinct on (v.patient_id, v.measured_at) v.patient_id, 'sugar', v.measured_at,
      jsonb_build_object('rec', jsonb_build_object('glucose', jsonb_strip_nulls(jsonb_build_object(
        'sugar', v.glucose::text, 'insulin', trim_scale(v.insulin_units)::text,
        'execTime', to_char(v.measured_at at time zone 'Asia/Taipei', 'HH24:MI'))))),
      v.recorded_by, v.created_at
    from public.vitals v
    where v.voided_at is null and coalesce(v.note, '') not like 'hourly:%'
      and num_nonnulls(v.glucose, v.insulin_units) > 0
      and not exists (select 1 from public.care_records c where c.patient_id = v.patient_id and c.item_key = 'sugar'
                      and c.performed_at = v.measured_at and c.voided_at is null)
    order by v.patient_id, v.measured_at, v.id desc;

    drop table public.vitals;
  end if;

  if exists (select 1 from pg_class where oid = to_regclass('public.intake_output') and relkind = 'r') then
    with io as (
      select o.*, to_char(o.occurred_at at time zone 'Asia/Taipei', 'HH24:MI') as hm,
        case o.kind when 'water' then 'water' when 'milk' then 'milk' when 'tube_feed' then 'milk' when 'ivf' then 'iv'
          when 'urine' then 'urine' when 'stool' then 'stool' when 'drain_gastric' then 'drain' when 'drain_ptcd' then 'drain'
          else 'note' end as item
      from public.intake_output o
      where o.voided_at is null and coalesce(o.detail->>'src', '') <> 'hourly'
    ), g as (
      select patient_id, occurred_at, item, min(hm) as hm, (array_agg(recorded_by order by id))[1] as by, min(created_at) as at,
        trim_scale(sum(amount_ml) filter (where kind <> 'drain_gastric'))::text as main,
        trim_scale(sum(amount_ml) filter (where kind = 'drain_gastric'))::text as gastric,
        string_agg(distinct detail->>'性狀', '、') as nature,
        string_agg(case kind when 'vomit' then '嘔吐' when 'other_in' then '其他攝入' else '其他排出' end
                   || ' ' || trim_scale(amount_ml)::text || ' c.c.', '、') as note
      from io group by patient_id, occurred_at, item
    )
    insert into public.care_records (patient_id, item_key, performed_at, data, created_by, created_at)
    select g.patient_id, g.item, g.occurred_at, jsonb_build_object('rec', case g.item
        when 'water' then jsonb_build_object('water', jsonb_build_object('actual', g.main, 'execTime', g.hm))
        when 'milk'  then jsonb_build_object('milk', jsonb_build_object('actual', g.main, 'execTime', g.hm))
        when 'iv'    then jsonb_build_object('iv', jsonb_build_object('ml', g.main, 'execTime', g.hm))
        when 'urine' then jsonb_build_object('urine', jsonb_build_object('amount', g.main, 'execTime', g.hm))
        when 'stool' then jsonb_build_object('stool', jsonb_strip_nulls(jsonb_build_object('amount', g.main, 'nature', g.nature, 'execTime', g.hm)))
        when 'drain' then jsonb_build_object('drainage', jsonb_strip_nulls(jsonb_build_object('amount', g.main,
                            'gastric', case when g.gastric is not null then jsonb_build_object('checked', true, 'amount', g.gastric) end,
                            'execTime', g.hm)))
        else jsonb_build_object('note', g.note, 'noteMeta', jsonb_build_object('execTime', g.hm)) end),
      g.by, g.at
    from g
    where not exists (select 1 from public.care_records c where c.patient_id = g.patient_id and c.item_key = g.item
                      and c.performed_at = g.occurred_at and c.voided_at is null);

    drop table public.intake_output;
  end if;
end $$;

-- A-5 生命徵象、進出量：從照護紀錄即時算出來（檢視表；權限跟著照護紀錄走）
create or replace view public.vitals with (security_invoker = on) as
select c.id as care_record_id, c.patient_id, c.performed_at as measured_at,
       x.bt, x.hr, x.rr, x.spo2, x.sbp, x.dbp, x.glucose, x.insulin_units, c.created_by
from public.care_records c
cross join lateral (
  select
    case when c.item_key = 'vitals' then public.care_num(c.data->'rec'->'vitals'->>'bt') end as bt,
    case when c.item_key = 'vitals' then public.care_num(c.data->'rec'->'vitals'->>'hr') end as hr,
    case when c.item_key = 'vitals' then public.care_num(c.data->'rec'->'vitals'->>'rr') end as rr,
    case when c.item_key = 'vitals' then public.care_num(c.data->'rec'->'vitals'->>'spo2') end as spo2,
    case when c.item_key = 'vitals' then public.care_num(split_part(c.data->'rec'->'vitals'->>'bp', '/', 1)) end as sbp,
    case when c.item_key = 'vitals' then public.care_num(split_part(c.data->'rec'->'vitals'->>'bp', '/', 2)) end as dbp,
    case when c.item_key = 'sugar' then public.care_num(c.data->'rec'->'glucose'->>'sugar') end as glucose,
    case when c.item_key = 'sugar' then public.care_num(c.data->'rec'->'glucose'->>'insulin') end as insulin_units
) x
where c.voided_at is null and c.item_key in ('vitals', 'sugar')
  and num_nonnulls(x.bt, x.hr, x.rr, x.spo2, x.sbp, x.dbp, x.glucose, x.insulin_units) > 0;

create or replace view public.intake_output with (security_invoker = on) as
select c.id as care_record_id, c.patient_id, c.performed_at as occurred_at, x.kind, x.amount_ml, c.created_by
from public.care_records c
cross join lateral (select c.data->'rec' as r) rr
cross join lateral (
  select 'water'::text as kind, public.care_pure_num(rr.r->'water'->>'actual') as amount_ml where c.item_key = 'water'
  union all
  select 'milk', coalesce(public.care_pure_num(rr.r->'milk'->>'actual'),
    case when public.care_pure_num(rr.r->'milk'->>'actualDM') is not null or public.care_pure_num(rr.r->'milk'->>'actualLowRes') is not null
         then coalesce(public.care_pure_num(rr.r->'milk'->>'actualDM'), 0) + coalesce(public.care_pure_num(rr.r->'milk'->>'actualLowRes'), 0) end)
  where c.item_key = 'milk'
  union all
  select 'ivf', public.care_num(rr.r->'iv'->>'ml') where c.item_key = 'iv'
  union all
  select 'urine', public.care_num(rr.r->'urine'->>'amount') where c.item_key = 'urine'
  union all
  select 'stool', coalesce((regexp_match(rr.r->'stool'->>'amount', '(\d+(?:\.\d+)?)\s*(?:g|c\.?c\.?|ml)', 'i'))[1]::numeric,
                           public.care_pure_num(rr.r->'stool'->>'amount'))
  where c.item_key = 'stool'
  union all
  select 'stool', public.care_num(rr.r->'stool'->'anal'->>'amount')
  where c.item_key = 'stool' and rr.r->'stool'->'anal'->>'checked' = 'true'
  union all
  select 'drain_ptcd', public.care_pure_num(rr.r->'drainage'->>'amount') where c.item_key = 'drain'
  union all
  select 'drain_gastric', public.care_num(rr.r->'drainage'->'gastric'->>'amount')
  where c.item_key = 'drain' and rr.r->'drainage'->'gastric'->>'checked' = 'true'
  union all
  select 'drain_ptcd', public.care_num(rr.r->'drainage'->'ptcd'->>'amount')
  where c.item_key = 'drain' and rr.r->'drainage'->'ptcd'->>'checked' = 'true'
) x
where c.voided_at is null and x.amount_ml is not null and x.amount_ml >= 0;

grant select on public.vitals, public.intake_output to authenticated;

-- A-6 數值合理範圍：照護紀錄存檔時檢查（和網站存檔前的提醒一致）
create or replace function public.check_care_values() returns trigger
language plpgsql as $$
declare
  v jsonb := new.data->'rec'->'vitals';
  g jsonb := new.data->'rec'->'glucose';
  n numeric;
  r record;
begin
  if new.item_key = 'vitals' and jsonb_typeof(v) = 'object' then
    for r in select * from (values
        ('體溫', public.care_num(v->>'bt'), 30, 45), ('心率', public.care_num(v->>'hr'), 20, 250),
        ('呼吸', public.care_num(v->>'rr'), 4, 80), ('血氧', public.care_num(v->>'spo2'), 50, 100),
        ('收縮壓', public.care_num(split_part(v->>'bp', '/', 1)), 40, 300),
        ('舒張壓', public.care_num(split_part(v->>'bp', '/', 2)), 20, 200)) t(label, val, lo, hi)
    loop
      if r.val is not null and (r.val < r.lo or r.val > r.hi) then
        raise exception '超出合理範圍：% %（%–%）', r.label, r.val, r.lo, r.hi using errcode = 'check_violation';
      end if;
    end loop;
  elsif new.item_key = 'sugar' and jsonb_typeof(g) = 'object' then
    n := public.care_num(g->>'sugar');
    if n is not null and (n < 10 or n > 800) then
      raise exception '超出合理範圍：血糖 %（10–800）', n using errcode = 'check_violation';
    end if;
    n := public.care_num(g->>'insulin');
    if n is not null and (n < 0 or n > 200) then
      raise exception '超出合理範圍：胰島素 %（0–200）', n using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists care_records_check_values on public.care_records;
create trigger care_records_check_values before insert or update of data on public.care_records
  for each row execute function public.check_care_values();

-- A-7 同一時段、同一項目只能有一筆有效紀錄；存檔用 save_care_record 一次完成「作廢舊的＋新增新的」
create unique index if not exists care_records_active_slot_uq
  on public.care_records(patient_id, item_key, performed_at) where voided_at is null;

create or replace function public.save_care_record(p_patient uuid, p_item text, p_at timestamptz, p_data jsonb)
returns bigint
language plpgsql security invoker set search_path = public as $$
declare new_id bigint;
begin
  for i in 1..3 loop
    begin
      update public.care_records set voided_at = now(), void_reason = '更新為新版本'
      where patient_id = p_patient and item_key = p_item and performed_at = p_at and voided_at is null;
      insert into public.care_records (patient_id, item_key, performed_at, data)
      values (p_patient, p_item, p_at, coalesce(p_data, '{}'::jsonb))
      returning id into new_id;
      return new_id;
    exception when unique_violation then
      null;   -- 別人剛好同時存了同一格 → 再來一次
    end;
  end loop;
  raise exception '同一時段同時有人在存檔，請稍後再試';
end $$;

-- A-8 家屬頁統計改讀檢視表（檢視表只有有效紀錄，不用再判斷作廢）
create or replace function public.family_daily(pid uuid, days integer default 7)
returns table (day date, sleep integer, activity integer, food_ml numeric)
language sql stable security definer set search_path = public as $$
  with d as (
    select generate_series((now() at time zone 'Asia/Taipei')::date - (days - 1),
                           (now() at time zone 'Asia/Taipei')::date, interval '1 day')::date as day
  ),
  r as (
    select (performed_at at time zone 'Asia/Taipei')::date as day, item_key, data->'rec' as rec
    from care_records
    where patient_id = pid and item_key in ('mental', 'sleep') and voided_at is null
      and performed_at >= now() - make_interval(days => days + 1)
  ),
  f as (
    select (occurred_at at time zone 'Asia/Taipei')::date as day, sum(amount_ml) as ml
    from intake_output
    where patient_id = pid and kind in ('water', 'milk')
      and occurred_at >= now() - make_interval(days => days + 1)
    group by 1
  )
  select d.day,
    (select count(*) from r where r.day = d.day and r.item_key = 'sleep'
       and jsonb_typeof(r.rec->'sleep'->'states') = 'array' and (r.rec->'sleep'->'states') ?| array['熟睡', '淺眠'])::integer,
    (select count(*) from r where r.day = d.day and r.item_key = 'mental' and r.rec->'mental'->>'place' = '客廳'
       and case when jsonb_typeof(r.rec->'mental'->'activities') = 'array' then jsonb_array_length(r.rec->'mental'->'activities') else 0 end > 0)::integer,
    coalesce((select ml from f where f.day = d.day), 0)
  from d
  where public.can_view_patient(pid)
  order by d.day
$$;

-- A-9 塗藥紀錄的病人一定是那個傷口的病人
alter table public.wound_assessments disable trigger wound_assessments_guard_voided;
update public.wound_assessments a set patient_id = w.patient_id
from public.wounds w where w.id = a.wound_id and a.patient_id <> w.patient_id;
alter table public.wound_assessments enable trigger wound_assessments_guard_voided;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'wounds_id_patient_uq') then
    alter table public.wounds add constraint wounds_id_patient_uq unique (id, patient_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wound_assessments_wound_patient_fkey') then
    alter table public.wound_assessments add constraint wound_assessments_wound_patient_fkey
      foreign key (wound_id, patient_id) references public.wounds(id, patient_id) on delete cascade;
  end if;
end $$;
alter table public.wound_assessments drop constraint if exists wound_assessments_wound_id_fkey;

-- A-10 預排指定：時段只能是 00–23，種類只能是 水／牛奶／IV／藥物／提醒（不合格的舊資料無法套用，直接刪除）
delete from public.hour_assignments
where hour !~ '^([01][0-9]|2[0-3])$' or kind not in ('water', 'milk', 'iv', 'meds', 'notice');
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'hour_assignments_hour_check') then
    alter table public.hour_assignments add constraint hour_assignments_hour_check check (hour ~ '^([01][0-9]|2[0-3])$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'hour_assignments_kind_check') then
    alter table public.hour_assignments add constraint hour_assignments_kind_check check (kind in ('water', 'milk', 'iv', 'meds', 'notice'));
  end if;
end $$;

-- A-11 主要聯絡人每位病人最多一位（多的只留最早設定的那位）
update public.patient_members m set is_primary_contact = false
where m.is_primary_contact and exists (
  select 1 from public.patient_members o
  where o.patient_id = m.patient_id and o.is_primary_contact
    and (o.created_at, o.user_id::text) < (m.created_at, m.user_id::text));
create unique index if not exists patient_members_one_primary_uq on public.patient_members(patient_id) where is_primary_contact;

-- A-12 移除用不到的資料：照護項目歸類設定、培雅調整紀錄（網站已經不寫、也不讀）
update public.patient_config set config = config - 'itemCategoryOverrides' where config ? 'itemCategoryOverrides';
delete from public.team_notes where kind <> 'supplement';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'team_notes_kind_check') then
    alter table public.team_notes add constraint team_notes_kind_check check (kind in ('supplement'));
  end if;
end $$;

-- =====================================================================
-- B. 設定各歸一處
-- =====================================================================

-- B-1 培雅在後台新增的藥物 → 藥物醫囑（source = 'peiya'）
insert into public.medication_orders (patient_id, name, frequency, scheduled_hours, source, created_by)
select c.patient_id, m->>'name', nullif(m->>'freq', ''),
       coalesce((select array_agg(h::smallint order by h::smallint) from jsonb_array_elements_text(
         case when jsonb_typeof(m->'hours') = 'array' then m->'hours' else '[]'::jsonb end) h where h ~ '^\d{1,2}$'), '{}'),
       'peiya', c.updated_by
from public.patient_config c, jsonb_array_elements(c.config->'peiyaMedications') m
where jsonb_typeof(c.config->'peiyaMedications') = 'array' and coalesce(m->>'name', '') <> '';
update public.patient_config set config = config - 'peiyaMedications' where config ? 'peiyaMedications';

-- B-2 IV 選項、症狀選項 → 選項清單
insert into public.option_lists (patient_id, list_key, items, updated_by)
select patient_id, 'ivPresets', config->'ivPresetOptions', updated_by from public.patient_config
where jsonb_typeof(config->'ivPresetOptions') = 'array'
on conflict (patient_id, list_key) do nothing;
insert into public.option_lists (patient_id, list_key, items, updated_by)
select patient_id, 'extraSymptoms', config->'extraSymptomOptions', updated_by from public.patient_config
where jsonb_typeof(config->'extraSymptomOptions') = 'array'
on conflict (patient_id, list_key) do nothing;
update public.patient_config set config = config - 'ivPresetOptions' - 'extraSymptomOptions'
where config ?| array['ivPresetOptions', 'extraSymptomOptions'];

-- 藥膏清單護理師也能改；IV、症狀選項只有管理者能改
drop policy if exists option_lists_admin_keys_insert on public.option_lists;
create policy option_lists_admin_keys_insert on public.option_lists as restrictive for insert to authenticated
  with check (list_key = 'ointments' or public.is_admin());
drop policy if exists option_lists_admin_keys_update on public.option_lists;
create policy option_lists_admin_keys_update on public.option_lists as restrictive for update to authenticated
  using (list_key = 'ointments' or public.is_admin()) with check (list_key = 'ointments' or public.is_admin());

-- B-3 人員名單：連到帳號、分出照護主管；培雅的電話移進名單
alter table public.staff_roster add column if not exists profile_id uuid references public.profiles(id) on delete cascade;
alter table public.staff_roster add column if not exists role text not null default 'nurse';
alter table public.staff_roster alter column name drop not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'staff_roster_role_check') then
    alter table public.staff_roster add constraint staff_roster_role_check check (role in ('nurse', 'supervisor'));
  end if;
end $$;

-- 名單上的姓名和某位成員的帳號名稱一樣 → 連到那個帳號（姓名改由帳號提供）
update public.staff_roster s set profile_id = p.id, name = null
from public.patient_members m join public.profiles p on p.id = m.user_id
where s.profile_id is null and s.name is not null and m.patient_id = s.patient_id
  and p.role in ('nurse', 'admin') and btrim(p.display_name) = btrim(s.name)
  and not exists (select 1 from public.staff_roster o where o.patient_id = s.patient_id and o.profile_id = p.id
                  and o.removed_at is null and o.id <> s.id);

-- 有帳號、但還沒在名單上的護理師 → 補進名單（之前網站是自動顯示在名單上，沒有存）
insert into public.staff_roster (patient_id, profile_id, sort_order)
select m.patient_id, m.user_id, 1000
from public.patient_members m join public.profiles p on p.id = m.user_id
where p.role = 'nurse'
  and not exists (select 1 from public.staff_roster s where s.patient_id = m.patient_id and s.profile_id = m.user_id and s.removed_at is null);

-- 同一個人在名單上重複 → 留最早的一筆，其他標記移除
update public.staff_roster s set removed_at = now()
where s.removed_at is null and exists (
  select 1 from public.staff_roster o
  where o.patient_id = s.patient_id and o.removed_at is null and o.id <> s.id
    and ((s.profile_id is not null and o.profile_id = s.profile_id)
      or (s.name is not null and lower(btrim(o.name)) = lower(btrim(s.name))))
    and (o.created_at, o.id::text) < (s.created_at, s.id::text));

-- 培雅的電話 → 名單上的照護主管（病人的第一位管理者成員）
insert into public.staff_roster (patient_id, profile_id, role, phone, active)
select c.patient_id, a.user_id, 'supervisor', nullif(btrim(c.config->>'supervisorPhone'), ''), true
from public.patient_config c
cross join lateral (
  select m.user_id from public.patient_members m join public.profiles p on p.id = m.user_id
  where m.patient_id = c.patient_id and p.role = 'admin' order by m.created_at, m.user_id limit 1) a
where coalesce(btrim(c.config->>'supervisorPhone'), '') <> ''
  and not exists (select 1 from public.staff_roster s where s.patient_id = c.patient_id and s.role = 'supervisor' and s.removed_at is null);
update public.patient_config set config = config - 'supervisorPhone' where config ? 'supervisorPhone';

-- =====================================================================
-- C. 姓名改用連結、可以算出來的不另存
-- =====================================================================

-- C-1 排班：存「名單上的哪一位」，不存姓名；時段文字由開始時間算
alter table public.shifts add column if not exists staff_id uuid references public.staff_roster(id) on delete set null;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'shifts' and column_name = 'staff_name') then
    -- 舊排班上的名字：名單上（含已移除）或帳號裡找得到就連過去；找不到就補一筆「已移除」的名單（舊排班仍看得到名字）
    insert into public.staff_roster (patient_id, name, active, removed_at)
    select distinct s.patient_id, btrim(s.staff_name), false, now()
    from public.shifts s
    where coalesce(btrim(s.staff_name), '') <> ''
      and not exists (select 1 from public.staff_roster r left join public.profiles p on p.id = r.profile_id
                      where r.patient_id = s.patient_id and btrim(coalesce(r.name, p.display_name)) = btrim(s.staff_name));
    update public.shifts s set staff_id = (
      select r.id from public.staff_roster r left join public.profiles p on p.id = r.profile_id
      where r.patient_id = s.patient_id and btrim(coalesce(r.name, p.display_name)) = btrim(s.staff_name)
      order by (r.removed_at is null) desc, r.created_at limit 1)
    where s.staff_id is null and coalesce(btrim(s.staff_name), '') <> '';
    alter table public.shifts drop column staff_name;
  end if;
end $$;
alter table public.shifts drop column if exists label;

-- C-2 人員名單：每個人只出現一次；姓名和帳號二選一
create unique index if not exists staff_roster_name_uq on public.staff_roster(patient_id, lower(btrim(name)))
  where removed_at is null and name is not null;
create unique index if not exists staff_roster_profile_uq on public.staff_roster(patient_id, profile_id)
  where removed_at is null and profile_id is not null;
create unique index if not exists staff_roster_one_supervisor_uq on public.staff_roster(patient_id)
  where removed_at is null and role = 'supervisor';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'staff_roster_name_or_profile_check') then
    alter table public.staff_roster add constraint staff_roster_name_or_profile_check
      check ((profile_id is null) <> (nullif(btrim(name), '') is null));
  end if;
end $$;

-- C-3 聊天：姓名、角色由帳號提供
--     （順便清掉培雅頁「示範訊息」在登入模式下被誤存的假訊息）
delete from public.chat_messages where body = '培雅，奶奶剛剛量測血氧偏低（94%），請問是否需要立即處理？';
alter table public.chat_messages drop column if exists sender_name;
alter table public.chat_messages drop column if exists sender_role;
drop policy if exists chat_messages_insert on public.chat_messages;
create policy chat_messages_insert on public.chat_messages for insert to authenticated
  with check (public.is_staff_of(patient_id) and created_by = auth.uid());

-- C-4 採購：誰加的看 created_by；「完成」就是有完成時間
alter table public.shopping_items drop column if exists added_by_name;
alter table public.shopping_items drop column if exists done;
create index if not exists shopping_patient_idx on public.shopping_items(patient_id, done_at, end_on);

-- C-5 預排指定：顯示文字由種類算、指定時間看 created_at
alter table public.hour_assignments drop column if exists kind_label;
alter table public.hour_assignments drop column if exists assigned_at;

-- C-6 換管：「每 1 週」這種文字由天數算
alter table public.tubes drop column if exists cycle_label;

-- C-7 預立醫療決定書：沒簽就不會有簽署日期
update public.patients set ad_signed_on = null where not ad_signed and ad_signed_on is not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'patients_ad_signed_on_check') then
    alter table public.patients add constraint patients_ad_signed_on_check check (ad_signed or ad_signed_on is null);
  end if;
end $$;

-- C-8 紀錄者不能冒名：照護紀錄、塗藥紀錄、交班都只能用自己的名義新增
do $$
declare t text;
begin
  foreach t in array array['care_records', 'wound_assessments', 'handover_notes']
  loop
    execute format('drop policy if exists %I_own_signature on public.%I', t, t);
    execute format('create policy %I_own_signature on public.%I as restrictive for insert to authenticated with check (created_by = auth.uid())', t, t);
  end loop;
end $$;

grant execute on all functions in schema public to authenticated;

commit;
