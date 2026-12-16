-- =====================================================================
-- 安心居家照護 — Supabase 資料庫結構
-- 執行方式：Supabase 後台 → SQL Editor → 貼上全部 → Run
-- 可重複執行（已存在的物件會略過或取代）
--
-- 設計原則
--   1. 護理紀錄不可刪除，只能「作廢」（voided_at + void_reason），符合病歷保存要求
--   2. 每一次新增／修改都自動寫入 audit_log（誰、何時、改前改後）
--   3. 資料列層級權限（RLS）：
--        admin（培雅／管理者）＝所有病人可讀寫
--        nurse（護理師）      ＝只能讀寫自己被指派的病人
--        family（家屬）       ＝只能看家屬頁：病人姓名，和每天睡眠、活動、飲食的次數統計
--        pending（新註冊）    ＝什麼都看不到，等管理者指定角色
--   4. 每小時照護紀錄（care_records，jsonb）是唯一來源；生命徵象（vitals）、進出量（intake_output）
--      是從照護紀錄即時算出來的檢視表，不另外存一份
--   5. 同一個意思只存一個地方：姓名由帳號／人員名單提供，可以算出來的不另存
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- 角色 ----------
do $$ begin
  create type public.user_role as enum ('admin', 'nurse', 'family', 'pending');
exception when duplicate_object then null; end $$;

-- ---------- 共用：updated_at 自動更新 ----------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- =====================================================================
-- 1. 人員與病人
-- =====================================================================
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  display_name  text not null default '',
  role          public.user_role not null default 'pending',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.patients (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null,
  bed_no              text,
  care_level          text,                 -- 照護等級
  next_visit_at       timestamptz,          -- 下一次返診
  archived_at         timestamptz,          -- 結案（不刪除）
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- 誰可以看哪位病人
create table if not exists public.patient_members (
  patient_id          uuid not null references public.patients(id) on delete cascade,
  user_id             uuid not null references public.profiles(id) on delete cascade,
  created_at          timestamptz not null default now(),
  primary key (patient_id, user_id)
);
create index if not exists patient_members_user_idx on public.patient_members(user_id);

-- =====================================================================
-- 2. 權限判斷函式（security definer：避免 RLS 互相遞迴）
-- =====================================================================
-- 目前登入者的角色；離職的護理師當成「未開通」，所有資料權限一起關掉（staff_disabled 在第 12 節）
create or replace function public.my_role() returns public.user_role
language plpgsql stable security definer set search_path = public as $$
declare r public.user_role;
begin
  select role into r from public.profiles where id = auth.uid();
  if r is null then return 'pending'; end if;
  if r = 'nurse' and public.staff_disabled(auth.uid()) then return 'pending'; end if;
  return r;
end $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() = 'admin'
$$;

-- 可寫入臨床資料：管理者，或被指派到該病人的護理師
create or replace function public.is_staff_of(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or (
    public.my_role() = 'nurse' and exists (
      select 1 from public.patient_members m where m.patient_id = pid and m.user_id = auth.uid()))
$$;

-- 可讀取基本資料：上面那些人 + 該病人的家屬
create or replace function public.can_view_patient(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_staff_of(pid) or (
    public.my_role() = 'family' and exists (
      select 1 from public.patient_members m where m.patient_id = pid and m.user_id = auth.uid()))
$$;

-- 新帳號註冊時自動建立 profile（角色為 pending）；Email 已驗證就兌現培雅的邀請（claim_account_invites 在第 12 節 D）
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  if new.email_confirmed_at is not null then
    perform public.claim_account_invites(new.id, new.email);
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 只有管理者能改角色（避免自己把自己升成 admin）
create or replace function public.guard_profile_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role and not public.is_admin()
     and auth.uid() is not null then          -- auth.uid() 為空＝後台 SQL Editor，允許
    raise exception '只有管理者可以變更角色';
  end if;
  return new;
end $$;

drop trigger if exists profiles_guard_role on public.profiles;
create trigger profiles_guard_role before update on public.profiles
  for each row execute function public.guard_profile_role();

-- =====================================================================
-- 3. 排班
-- =====================================================================
create table if not exists public.shifts (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  starts_at   timestamptz not null,           -- 時段（大夜／白班／小夜）由開始時間算
  ends_at     timestamptz not null,
  created_by  uuid default auth.uid() references public.profiles(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists shifts_patient_time_idx on public.shifts(patient_id, starts_at);

-- =====================================================================
-- 4. 臨床紀錄（皆可作廢、不可刪除）
-- =====================================================================

-- 4-1 生命徵象、4-2 進出量：從照護紀錄算出來的檢視表，放在 4-4 照護紀錄後面

-- 4-3 藥物醫囑（醫師開立或培雅新增）
create table if not exists public.medication_orders (
  id               uuid primary key default gen_random_uuid(),
  patient_id       uuid not null references public.patients(id) on delete cascade,
  name             text not null,
  dose             text,                    -- 例：1 tab、500 mg
  frequency        text,                    -- 例：QD、BID、PRN
  scheduled_hours  smallint[] not null default '{}',  -- 培雅指定的給藥整點，例：{8,20}；空＝還沒指定
  weekdays         smallint[] not null default '{}',  -- 只有特定星期才給（0=週日…6=週六）；空＝每天
  is_prn           boolean not null default false,
  source           text not null default 'physician' check (source in ('physician', 'peiya', 'nurse')),
  active           boolean not null default true,
  created_by       uuid default auth.uid() references public.profiles(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists med_orders_patient_idx on public.medication_orders(patient_id, active);

-- 4-4 其他照護項目（翻身、清潔、按摩、睡眠、精神、水腫、胸腔、症狀…）
--     item_key 對應前端 CARE_ITEM_KEYS；data 存該項目的表單內容
create table if not exists public.care_records (
  id            bigint generated always as identity primary key,
  patient_id    uuid not null references public.patients(id) on delete cascade,
  item_key      text not null,
  performed_at  timestamptz not null default now(),
  data          jsonb not null default '{}',
  created_by    uuid not null default auth.uid() references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  voided_at     timestamptz,
  void_reason   text,
  check (voided_at is null or void_reason is not null)
);
create index if not exists care_records_patient_time_idx on public.care_records(patient_id, performed_at desc);
create index if not exists care_records_item_idx on public.care_records(patient_id, item_key, performed_at desc);
-- 同一時段、同一項目只能有一筆有效紀錄（改內容＝作廢舊的、新增新的，用 save_care_record 一次完成）
create unique index if not exists care_records_active_slot_uq
  on public.care_records(patient_id, item_key, performed_at) where voided_at is null;

-- 4-1／4-2 生命徵象、進出量：從照護紀錄即時算出來（檢視表；權限跟著照護紀錄走）
--   規則和網站 CareModel.IO_ITEMS 一樣：「36.5」「98%」「120 c.c.」這類文字取數字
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

-- 數值合理範圍：照護紀錄存檔時檢查（和網站存檔前的提醒一致）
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

-- 存檔用 save_care_record 一次完成「作廢舊的＋新增新的」（權限照一般規則：只能存自己被指派的病人）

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


-- 4-5 管路（到期自動算）
create table if not exists public.tubes (
  id                    uuid primary key default gen_random_uuid(),
  patient_id            uuid not null references public.patients(id) on delete cascade,
  kind                  text not null,      -- 例：尿管、鼻胃管、PICC
  inserted_on           date not null,
  change_interval_days  smallint check (change_interval_days > 0),
  next_change_on        date generated always as (inserted_on + change_interval_days) stored,
  removed_on            date,                 -- 「每 1 週」這種文字由天數算
  verb                  text not null default '更換',  -- 洗頭＝執行
  note                  text,
  created_by            uuid default auth.uid() references public.profiles(id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index if not exists tubes_patient_idx on public.tubes(patient_id) where removed_on is null;

-- 4-6 傷口與每次塗藥紀錄
create table if not exists public.wounds (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients(id) on delete cascade,
  site         text not null,               -- 例：薦椎處、左足跟
  first_noted  date,
  healed_on    date,
  created_by   uuid default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint wounds_id_patient_uq unique (id, patient_id)
);

create table if not exists public.wound_assessments (
  id           bigint generated always as identity primary key,
  wound_id     uuid not null,
  patient_id   uuid not null references public.patients(id) on delete cascade,
  assessed_at  timestamptz not null default now(),
  created_by   uuid not null default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  voided_at    timestamptz,
  void_reason  text,
  check (voided_at is null or void_reason is not null),
  -- 塗藥紀錄的病人一定是那個傷口的病人
  constraint wound_assessments_wound_patient_fkey
    foreign key (wound_id, patient_id) references public.wounds(id, patient_id) on delete cascade
);
create index if not exists wound_assess_idx on public.wound_assessments(wound_id, assessed_at desc);

-- =====================================================================
-- 5. 交班、任務
-- =====================================================================
create table if not exists public.handover_notes (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.patients(id) on delete cascade,
  shift_label   text,                       -- 例：00-08
  note_date     date,                       -- 交班屬於哪一天
  special_note  text,                       -- 護理師手寫的特殊事項
  created_by    uuid not null default auth.uid() references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists handover_patient_idx on public.handover_notes(patient_id, created_at desc);

create table if not exists public.tasks (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients(id) on delete cascade,
  title        text not null,
  detail       text,
  due_at       timestamptz,
  is_urgent    boolean not null default false,
  status       text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  done_at      timestamptz,
  done_by      uuid references public.profiles(id),
  created_by   uuid default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists tasks_patient_idx on public.tasks(patient_id, status, due_at);



-- =====================================================================
-- 6. 照護指引與後台設定（取代目前 localStorage 的 CareShared）
-- =====================================================================
create table if not exists public.care_guides (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  content     text not null,
  sort_order  integer not null default 0,
  created_by  uuid default auth.uid() references public.profiles(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.patient_config (
  patient_id  uuid primary key references public.patients(id) on delete cascade,
  config      jsonb not null default '{}',  -- aiTrainingRules、milkNote（選項清單在 option_lists、藥物在 medication_orders）
  updated_by  uuid default auth.uid() references public.profiles(id),
  updated_at  timestamptz not null default now()
);

-- =====================================================================
-- 7. 稽核紀錄（只能由觸發器寫入；只有管理者能讀）
-- =====================================================================
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  table_name  text not null,
  row_id      text,
  patient_id  uuid,
  action      text not null,                -- INSERT / UPDATE / DELETE
  old_data    jsonb,
  new_data    jsonb,
  changed_by  uuid,
  changed_at  timestamptz not null default now()
);
create index if not exists audit_patient_idx on public.audit_log(patient_id, changed_at desc);
create index if not exists audit_row_idx on public.audit_log(table_name, row_id);

create or replace function public.write_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  n jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
begin
  insert into public.audit_log (table_name, row_id, patient_id, action, old_data, new_data, changed_by)
  values (tg_table_name, r->>'id',
          coalesce(nullif(r->>'patient_id', ''), case when tg_table_name = 'patients' then r->>'id' end)::uuid,
          tg_op, o, n, auth.uid());
  return coalesce(new, old);
end $$;

-- =====================================================================
-- 8. 掛上觸發器（updated_at、稽核）
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'patients', 'shifts', 'medication_orders',
    'care_records', 'tubes', 'wounds', 'wound_assessments',
    'handover_notes', 'tasks', 'care_guides', 'patient_config']
  loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;

  foreach t in array array[
    'patients', 'patient_members', 'shifts', 'medication_orders',
    'care_records', 'tubes', 'wounds', 'wound_assessments',
    'handover_notes', 'tasks', 'care_guides', 'patient_config']
  loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.write_audit()', t, t);
  end loop;
end $$;

-- 作廢後不可再改內容（只能看）；已作廢的紀錄不能「取消作廢」
create or replace function public.guard_voided() returns trigger
language plpgsql as $$
begin
  if old.voided_at is not null then
    raise exception '此紀錄已作廢，不能再修改';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['care_records', 'wound_assessments']
  loop
    execute format('drop trigger if exists %I_guard_voided on public.%I', t, t);
    execute format('create trigger %I_guard_voided before update on public.%I for each row execute function public.guard_voided()', t, t);
  end loop;
end $$;

-- =====================================================================
-- 9. 資料列層級權限（RLS）
--    沒有寫 delete policy 的表＝任何人都不能刪除（管理者在後台 SQL Editor 仍可處理）
-- =====================================================================
alter table public.profiles                    enable row level security;
alter table public.patients                    enable row level security;
alter table public.patient_members             enable row level security;
alter table public.shifts                      enable row level security;
alter table public.medication_orders           enable row level security;
alter table public.care_records                enable row level security;
alter table public.tubes                       enable row level security;
alter table public.wounds                      enable row level security;
alter table public.wound_assessments           enable row level security;
alter table public.handover_notes              enable row level security;
alter table public.tasks                       enable row level security;
alter table public.care_guides                 enable row level security;
alter table public.patient_config              enable row level security;
alter table public.audit_log                   enable row level security;

-- profiles：自己、管理者、以及和自己照顧同一位病人的人看得到（顯示簽名／照護團隊用）
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid() or public.is_admin() or exists (
    select 1 from public.patient_members a
    join public.patient_members b on a.patient_id = b.patient_id
    where a.user_id = auth.uid() and b.user_id = profiles.id));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

-- patients
drop policy if exists patients_select on public.patients;
create policy patients_select on public.patients for select to authenticated using (public.can_view_patient(id));
drop policy if exists patients_insert on public.patients;
create policy patients_insert on public.patients for insert to authenticated with check (public.is_admin());
drop policy if exists patients_update on public.patients;
create policy patients_update on public.patients for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- patient_members：成員看得到同一位病人的成員；只有管理者能改
drop policy if exists members_select on public.patient_members;
create policy members_select on public.patient_members for select to authenticated using (public.can_view_patient(patient_id));
drop policy if exists members_write on public.patient_members;
create policy members_write on public.patient_members for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- 紀錄類資料表只有醫護人員可讀（家屬頁只透過 family_vitals、family_io 拿數據，看不到紀錄原文）
do $$
declare t text;
begin
  foreach t in array array['care_guides', 'handover_notes', 'shifts', 'medication_orders',
                           'care_records', 'tubes', 'wounds', 'wound_assessments', 'tasks', 'patient_config']
  loop
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select to authenticated using (public.is_staff_of(patient_id))', t, t);
  end loop;

  -- 醫護人員可新增、修改（不能刪除）
  foreach t in array array['care_records', 'wound_assessments',
                           'tubes', 'wounds', 'handover_notes', 'tasks', 'medication_orders']
  loop
    execute format('drop policy if exists %I_insert on public.%I', t, t);
    execute format('create policy %I_insert on public.%I for insert to authenticated with check (public.is_staff_of(patient_id))', t, t);
    execute format('drop policy if exists %I_update on public.%I', t, t);
    execute format('create policy %I_update on public.%I for update to authenticated using (public.is_staff_of(patient_id)) with check (public.is_staff_of(patient_id))', t, t);
  end loop;

  -- 只有管理者可新增、修改、刪除：排班、照護指引、後台設定
  foreach t in array array['shifts', 'care_guides', 'patient_config']
  loop
    execute format('drop policy if exists %I_admin_write on public.%I', t, t);
    execute format('create policy %I_admin_write on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t, t);
  end loop;
end $$;

-- 紀錄者欄位不能冒名：新增時 created_by 必須是自己
do $$
declare t text;
begin
  foreach t in array array['care_records', 'wound_assessments', 'handover_notes']
  loop
    execute format('drop policy if exists %I_own_signature on public.%I', t, t);
    execute format('create policy %I_own_signature on public.%I as restrictive for insert to authenticated with check (created_by = auth.uid())', t, t);
  end loop;
end $$;

-- 稽核紀錄：只有管理者能讀；沒有任何寫入 policy（只能由觸發器寫）
drop policy if exists audit_select on public.audit_log;
create policy audit_select on public.audit_log for select to authenticated using (public.is_admin());

-- =====================================================================
-- 10. 即時同步（護理師一存檔，培雅端馬上看到）
-- =====================================================================
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['care_records',
                             'tasks', 'handover_notes', 'patient_config']
    loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- =====================================================================
-- 10-1. 已登入使用者的資料表權限（實際範圍由上面的 RLS 決定；訪客 anon 沒有任何權限）
-- =====================================================================
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke insert, update, delete on public.audit_log from authenticated;

-- =====================================================================
-- 11. 排班、人員名單、採購、聊天室、傷口藥膏、預排指定、團隊筆記、家屬統計
--     （跟 patches/002-all-features.sql 內容一樣）
-- =====================================================================
-- 誰最後改的：新增、修改時自動填登入的人（即時同步用來判斷「是不是我自己改的」）
create or replace function public.stamp_updated_by() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null then new.updated_by := auth.uid(); end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 排班：同一位病人、同一個開始時間只會有一筆（排的是誰：下面的 staff_id）
-- ---------------------------------------------------------------------
alter table public.shifts add column if not exists updated_by uuid references public.profiles(id);
create unique index if not exists shifts_patient_start_uq on public.shifts(patient_id, starts_at);

-- ---------------------------------------------------------------------
-- 人員名單（排班下拉選單、照護團隊電話用）
--   有帳號的人連到帳號（profile_id，姓名由帳號提供）；沒有帳號的才填 name，兩者二選一
--   role：nurse（護理人員）／supervisor（照護主管，也就是培雅；電話存這裡）
-- ---------------------------------------------------------------------
create table if not exists public.staff_roster (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  name        text,
  profile_id  uuid references public.profiles(id) on delete cascade,
  role        text not null default 'nurse',
  phone       text,                         -- 照護團隊「撥打電話」用
  active      boolean not null default true,
  sort_order  integer not null default 0,
  removed_at  timestamptz,                  -- 移除名單（不刪資料，舊排班上的名字還看得到）
  created_by  uuid default auth.uid() references public.profiles(id),
  updated_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists staff_roster_patient_idx on public.staff_roster(patient_id) where removed_at is null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'staff_roster_role_check') then
    alter table public.staff_roster add constraint staff_roster_role_check check (role in ('nurse', 'supervisor'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'staff_roster_name_or_profile_check') then
    alter table public.staff_roster add constraint staff_roster_name_or_profile_check
      check ((profile_id is null) <> (nullif(btrim(name), '') is null));
  end if;
end $$;
-- 每個人只出現一次；照護主管只有一位
create unique index if not exists staff_roster_name_uq on public.staff_roster(patient_id, lower(btrim(name)))
  where removed_at is null and name is not null;
create unique index if not exists staff_roster_profile_uq on public.staff_roster(patient_id, profile_id)
  where removed_at is null and profile_id is not null;
create unique index if not exists staff_roster_one_supervisor_uq on public.staff_roster(patient_id)
  where removed_at is null and role = 'supervisor';

-- 排班排的是名單上的哪一位（姓名從名單／帳號來）
alter table public.shifts add column if not exists staff_id uuid references public.staff_roster(id) on delete set null;

-- ---------------------------------------------------------------------
-- 採購清單
-- ---------------------------------------------------------------------
create table if not exists public.shopping_items (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.patients(id) on delete cascade,
  item          text not null,
  start_on      date,
  end_on        date,
  done_at       timestamptz,                -- 有完成時間＝已完成
  done_by       uuid references public.profiles(id),
  created_by    uuid default auth.uid() references public.profiles(id),
  updated_by    uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists shopping_patient_idx on public.shopping_items(patient_id, done_at, end_on);

-- ---------------------------------------------------------------------
-- 聊天室（訊息只能新增，不能改、不能刪；姓名、角色由帳號提供）
-- ---------------------------------------------------------------------
create table if not exists public.chat_messages (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients(id) on delete cascade,
  created_by   uuid not null default auth.uid() references public.profiles(id),
  body         text not null,
  created_at   timestamptz not null default now()
);
create index if not exists chat_patient_idx on public.chat_messages(patient_id, created_at desc);

-- ---------------------------------------------------------------------
-- 培雅預先指定「某天某個時段」的水量、牛奶量或提醒；到那天護理師頁打開時套用
-- ---------------------------------------------------------------------
create table if not exists public.hour_assignments (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients(id) on delete cascade,
  target_date  date not null,
  hour         text not null constraint hour_assignments_hour_check check (hour ~ '^([01][0-9]|2[0-3])$'),   -- "00"～"23"
  kind         text not null constraint hour_assignments_kind_check
                 check (kind in ('water', 'milk', 'iv', 'meds', 'notice')),   -- 顯示文字由種類算
  value        text not null,
  applied_at   timestamptz,                 -- 已套用到當天的紀錄
  created_by   uuid default auth.uid() references public.profiles(id),
  updated_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists hour_assign_idx on public.hour_assignments(patient_id, target_date) where applied_at is null;

-- ---------------------------------------------------------------------
-- 團隊筆記：培雅的補充資訊（kind = supplement）
-- 只能新增，不能改、不能刪
-- ---------------------------------------------------------------------
create table if not exists public.team_notes (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  kind        text not null constraint team_notes_kind_check check (kind in ('supplement')),
  body        text,
  data        jsonb not null default '{}',
  created_by  uuid not null default auth.uid() references public.profiles(id),
  created_at  timestamptz not null default now()
);
create index if not exists team_notes_idx on public.team_notes(patient_id, kind, created_at desc);

-- ---------------------------------------------------------------------
-- 選項清單：ointments（藥膏，護理師也能改）、ivPresets（IV 選項）、extraSymptoms（症狀選項）
-- ---------------------------------------------------------------------
create table if not exists public.option_lists (
  patient_id  uuid not null references public.patients(id) on delete cascade,
  list_key    text not null,                -- 例：ointments
  items       jsonb not null default '[]',
  updated_by  uuid references public.profiles(id),
  updated_at  timestamptz not null default now(),
  primary key (patient_id, list_key)
);

-- ---------------------------------------------------------------------
-- 傷口：記目前用哪些藥膏；每次塗藥記在 wound_assessments
-- ---------------------------------------------------------------------
alter table public.wounds add column if not exists ointments text[] not null default '{}';
alter table public.wounds add column if not exists updated_by uuid references public.profiles(id);
alter table public.wound_assessments add column if not exists ointments text[] not null default '{}';

-- ---------------------------------------------------------------------
-- 觸發器：updated_at、updated_by、稽核
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['staff_roster', 'shopping_items', 'hour_assignments', 'option_lists']
  loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;

  foreach t in array array['shifts', 'staff_roster', 'shopping_items', 'hour_assignments', 'option_lists', 'wounds']
  loop
    execute format('drop trigger if exists %I_stamp on public.%I', t, t);
    execute format('create trigger %I_stamp before insert or update on public.%I for each row execute function public.stamp_updated_by()', t, t);
  end loop;

  foreach t in array array['staff_roster', 'shopping_items', 'chat_messages', 'hour_assignments', 'team_notes', 'option_lists']
  loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.write_audit()', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 權限（RLS）：聊天和筆記只能用自己的名義新增，不能改、不能刪
-- ---------------------------------------------------------------------
alter table public.staff_roster      enable row level security;
alter table public.shopping_items    enable row level security;
alter table public.chat_messages     enable row level security;
alter table public.hour_assignments  enable row level security;
alter table public.team_notes        enable row level security;
alter table public.option_lists      enable row level security;

do $$
declare t text;
begin
  -- 醫護人員看得到
  foreach t in array array['staff_roster', 'shopping_items', 'chat_messages', 'hour_assignments', 'team_notes', 'option_lists']
  loop
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select to authenticated using (public.is_staff_of(patient_id))', t, t);
  end loop;

  -- 醫護人員可以新增、修改（不能刪除）
  foreach t in array array['shopping_items', 'hour_assignments', 'option_lists', 'shifts']
  loop
    execute format('drop policy if exists %I_insert on public.%I', t, t);
    execute format('create policy %I_insert on public.%I for insert to authenticated with check (public.is_staff_of(patient_id))', t, t);
    execute format('drop policy if exists %I_update on public.%I', t, t);
    execute format('create policy %I_update on public.%I for update to authenticated using (public.is_staff_of(patient_id)) with check (public.is_staff_of(patient_id))', t, t);
  end loop;

  -- 人員名單只有管理者能改
  drop policy if exists staff_roster_admin_write on public.staff_roster;
  create policy staff_roster_admin_write on public.staff_roster for all to authenticated
    using (public.is_admin()) with check (public.is_admin());
end $$;

drop policy if exists chat_messages_insert on public.chat_messages;
create policy chat_messages_insert on public.chat_messages for insert to authenticated
  with check (public.is_staff_of(patient_id) and created_by = auth.uid());

drop policy if exists team_notes_insert on public.team_notes;
create policy team_notes_insert on public.team_notes for insert to authenticated
  with check (public.is_staff_of(patient_id) and created_by = auth.uid());

-- 藥膏清單護理師也能改；IV、症狀選項只有管理者能改
drop policy if exists option_lists_admin_keys_insert on public.option_lists;
create policy option_lists_admin_keys_insert on public.option_lists as restrictive for insert to authenticated
  with check (list_key = 'ointments' or public.is_admin());
drop policy if exists option_lists_admin_keys_update on public.option_lists;
create policy option_lists_admin_keys_update on public.option_lists as restrictive for update to authenticated
  using (list_key = 'ointments' or public.is_admin()) with check (list_key = 'ointments' or public.is_admin());

-- 排班：護理師可以在護理師頁調整「今天」的值班人員，所以開放新增／修改；刪除還是只有管理者（schema.sql 的 shifts_admin_write）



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


-- ---------------------------------------------------------------------
-- 即時同步：一邊改，另一邊馬上看到
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['shifts', 'staff_roster', 'shopping_items', 'chat_messages', 'hour_assignments',
                             'team_notes', 'option_lists', 'wounds', 'wound_assessments', 'tubes', 'care_guides',
                             'medication_orders', 'patients', 'patient_members']
    loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 新資料表的使用權限（實際範圍由上面的 RLS 決定）
-- ---------------------------------------------------------------------
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke insert, update, delete on public.audit_log from authenticated;
revoke update, delete on public.chat_messages from authenticated;
revoke update, delete on public.team_notes from authenticated;

-- =====================================================================
-- 12. 人員在職／離職（離職登不進來）、手機推播、常規水量和牛奶時段
--     推播真正送出的是 Edge Function「push」（supabase/functions/push/index.ts）
-- =====================================================================
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;


-- 這位護理師是不是已經離職：名單上有他，但沒有任何一筆「在職」
create or replace function public.staff_disabled(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff_roster r where r.profile_id = uid and r.role = 'nurse')
     and not exists (select 1 from public.staff_roster r
                     where r.profile_id = uid and r.role = 'nurse' and r.active and r.removed_at is null)
$$;


-- 改一個人的登入狀態：離職 → 封鎖帳號並踢下線；在職 → 解除封鎖
create or replace function public.apply_staff_login(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if uid is null then return; end if;
  begin
    if public.staff_disabled(uid) then
      update auth.users set banned_until = '2999-12-31' where id = uid;
      delete from auth.sessions where user_id = uid;
    else
      update auth.users set banned_until = null where id = uid and banned_until is not null;
    end if;
  exception when others then
    -- 就算改不到登入狀態，上面 my_role() 一樣會擋掉所有資料
    raise warning '無法變更登入狀態：%', sqlerrm;
  end;
end $$;

-- 名單一有變動（在職、離職、刪除、重新加回）就更新登入狀態
create or replace function public.sync_staff_login() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.apply_staff_login(new.profile_id);
  elsif tg_op = 'DELETE' then
    perform public.apply_staff_login(old.profile_id);
  else
    perform public.apply_staff_login(old.profile_id);
    if new.profile_id is distinct from old.profile_id then perform public.apply_staff_login(new.profile_id); end if;
  end if;
  return null;
end $$;
drop trigger if exists staff_roster_login on public.staff_roster;
create trigger staff_roster_login after insert or update of active, removed_at, profile_id or delete on public.staff_roster
  for each row execute function public.sync_staff_login();

-- =====================================================================
-- B. 推播
-- =====================================================================

-- 每台手機／平板的推播訂閱（一個人可以有好幾台）
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_subscriptions_own on public.push_subscriptions;
create policy push_subscriptions_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- 推播的設定和金鑰：只有資料庫和 Edge Function 看得到，網頁讀不到
create table if not exists public.push_settings (
  id            integer primary key default 1 check (id = 1),
  function_url  text not null,
  hook_secret   text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  vapid_public  text,                       -- Edge Function 第一次執行時自動產生
  vapid_private jsonb
);
alter table public.push_settings enable row level security;
revoke all on public.push_settings from public, anon, authenticated;
insert into public.push_settings (id, function_url)
values (1, 'https://gdtraptwrjsmkceulvpi.supabase.co/functions/v1/push')
on conflict (id) do nothing;

-- 已經送過的提醒（同一件事只通知一次）
create table if not exists public.push_sent (
  key      text primary key,
  sent_at  timestamptz not null default now()
);
alter table public.push_sent enable row level security;
revoke all on public.push_sent from public, anon, authenticated;

-- 網頁訂閱推播要用的公開金鑰（還沒產生時回傳空值，網頁會請 Edge Function 產生）
create or replace function public.push_public_key() returns text
language sql stable security definer set search_path = public as $$
  select vapid_public from public.push_settings where id = 1
$$;

-- 請 Edge Function 送通知給這些人（預設不送給自己；沒裝 pg_net 時安靜略過，不影響存檔）
drop function if exists public.push_send(uuid[], text, text, text, text);
create or replace function public.push_send(p_users uuid[], p_title text, p_body text, p_url text, p_tag text,
                                            p_include_self boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare s public.push_settings; u uuid[];
begin
  select array_agg(distinct x) into u from unnest(p_users) x
  where x is not null and (p_include_self or x is distinct from auth.uid());
  if u is null then return; end if;
  if not exists (select 1 from public.push_subscriptions where user_id = any(u)) then return; end if;
  select * into s from public.push_settings where id = 1;
  if s is null then return; end if;
  begin
    perform net.http_post(
      url := s.function_url,
      body := jsonb_build_object('secret', s.hook_secret, 'users', to_jsonb(u),
                                 'title', p_title, 'body', p_body, 'url', p_url, 'tag', p_tag),
      headers := '{"Content-Type": "application/json"}'::jsonb);
  exception when others then
    raise warning '推播送出失敗：%', sqlerrm;
  end;
end $$;

-- 這台裝置要收誰的通知：同一台手機換人登入時，改成收目前登入者的
create or replace function public.claim_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.my_role() = 'pending' then raise exception '沒有權限'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id <> auth.uid();
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
end $$;

-- 送一則測試通知給自己（「開啟手機通知」按鈕用）
create or replace function public.push_test() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception '沒有權限'; end if;
  perform public.push_send(array[auth.uid()], '🔔 通知已開啟', '之後聊天、異常、臨時指定、到點提醒都會出現在這裡',
    case when public.my_role() = 'admin' then 'peiya.html' else 'nurse.html' end, 'test', true);
end $$;

-- 管理者（培雅）
create or replace function public.push_admins() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from public.profiles where role = 'admin'
$$;

-- 某個時間的值班護理師；排班上的人沒有帳號或沒排班時，通知所有在職護理師
create or replace function public.push_duty_nurses(pid uuid, at timestamptz) returns uuid[]
language sql stable security definer set search_path = public as $$
  with duty as (
    select r.profile_id from public.shifts s
    join public.staff_roster r on r.id = s.staff_id
    where s.patient_id = pid and s.starts_at <= at and at < s.ends_at
      and r.profile_id is not null and r.active and r.removed_at is null
  ), everyone as (
    select m.user_id from public.patient_members m
    join public.profiles p on p.id = m.user_id
    where m.patient_id = pid and p.role = 'nurse' and not public.staff_disabled(p.id)
  )
  select case when exists (select 1 from duty) then (select array_agg(profile_id) from duty)
              else coalesce((select array_agg(user_id) from everyone), '{}') end
$$;

-- B-1 聊天新訊息：培雅傳的通知值班護理師，護理師傳的通知培雅
create or replace function public.push_on_chat() returns trigger
language plpgsql security definer set search_path = public as $$
declare who public.profiles;
begin
  select * into who from public.profiles where id = new.created_by;
  if who.role = 'admin' then
    perform public.push_send(public.push_duty_nurses(new.patient_id, now()),
      '💬 培雅傳來訊息', left(new.body, 140), 'nurse.html', 'chat');
  else
    perform public.push_send(public.push_admins(),
      '💬 ' || coalesce(nullif(who.display_name, ''), '護理師') || ' 傳來訊息', left(new.body, 140), 'peiya.html', 'chat');
  end if;
  return null;
end $$;
drop trigger if exists chat_messages_push on public.chat_messages;
create trigger chat_messages_push after insert on public.chat_messages
  for each row execute function public.push_on_chat();

-- B-2 生命徵象異常（只通知「過高／過低」這種要馬上處理的，偏高偏低不通知）
--     門檻和培雅頁 js/peiya/risks.js 的 VITAL_THRESHOLDS 一樣，改的話兩邊要一起改
create or replace function public.push_on_vitals() returns trigger
language plpgsql security definer set search_path = public as $$
declare v record; msgs text[] := '{}'; hh text;
begin
  if new.voided_at is not null or new.item_key not in ('vitals', 'sugar') then return null; end if;
  select * into v from public.vitals where care_record_id = new.id;
  if not found then return null; end if;
  if v.bt >= 39 then msgs := msgs || ('體溫 ' || v.bt || '°C 過高'); end if;
  if v.spo2 < 90 then msgs := msgs || ('血氧 ' || v.spo2 || '% 過低'); end if;
  if v.sbp >= 160 then msgs := msgs || ('收縮壓 ' || v.sbp || ' 過高'); end if;
  if v.glucose >= 180 then msgs := msgs || ('血糖 ' || v.glucose || ' 過高'); end if;
  if v.glucose <= 70 then msgs := msgs || ('血糖 ' || v.glucose || ' 過低'); end if;
  if v.hr < 50 or v.hr > 120 then msgs := msgs || ('脈搏 ' || v.hr || ' 異常'); end if;
  if v.rr < 10 or v.rr > 40 then msgs := msgs || ('呼吸 ' || v.rr || ' 異常'); end if;
  if cardinality(msgs) = 0 then return null; end if;
  -- 同一個時段改了又存，數值一樣就不重複通知
  insert into public.push_sent (key) values ('abn:' || new.patient_id || ':' || new.performed_at || ':' || array_to_string(msgs, ','))
  on conflict do nothing;
  if not found then return null; end if;
  hh := to_char(new.performed_at at time zone 'Asia/Taipei', 'HH24:MI');
  perform public.push_send(public.push_admins(), '⚠️ 生命徵象異常（' || hh || '）',
    array_to_string(msgs, '、') || '，請盡快確認', 'peiya.html', 'abnormal');
  return null;
end $$;
drop trigger if exists care_records_push on public.care_records;
create trigger care_records_push after insert on public.care_records
  for each row execute function public.push_on_vitals();

-- B-3 培雅臨時指定：通知那個時段的值班護理師
create or replace function public.push_on_assignment() returns trigger
language plpgsql security definer set search_path = public as $$
declare at timestamptz := (new.target_date + (new.hour || ':00')::time) at time zone 'Asia/Taipei';
begin
  perform public.push_send(public.push_duty_nurses(new.patient_id, at),
    '📢 培雅臨時指定 ' || to_char(new.target_date, 'MM/DD') || ' ' || new.hour || ':00',
    case new.kind when 'water' then '水 ' || new.value || ' c.c.'
                  when 'milk' then '牛奶 ' || new.value
                  when 'iv' then '點滴 ' || new.value
                  when 'meds' then '藥物 ' || new.value
                  else new.value end,
    'nurse.html', 'assign-' || new.id);
  return null;
end $$;
drop trigger if exists hour_assignments_push on public.hour_assignments;
create trigger hour_assignments_push after insert on public.hour_assignments
  for each row execute function public.push_on_assignment();

-- B-4 到點照護提醒：每 5 分鐘檢查一次，這個小時該做還沒做的、翻身超過 2 小時、待辦時間到了
-- 這個時段這個項目有沒有存過（有填執行時間才算）
create or replace function public.care_done(pid uuid, item text, slot timestamptz, field text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.care_records c
                 where c.patient_id = pid and c.item_key = item and c.performed_at = slot and c.voided_at is null
                   and coalesce(c.data->'rec'->field->>'execTime', '') <> '')
$$;

-- 找出現在要提醒的事（送過的會記在 push_sent，不會重複）
create or replace function public.push_due_reminders(p_now timestamptz default now())
returns table (patient_id uuid, title text, body text, tag text)
language plpgsql security definer set search_path = public as $$
declare
  p record; plan jsonb; local_now timestamp := p_now at time zone 'Asia/Taipei';
  d date := local_now::date; h text := to_char(local_now, 'HH24');
  slot timestamptz := (local_now::date + (to_char(local_now, 'HH24') || ':00')::time) at time zone 'Asia/Taipei';
  items text[]; meds text; a record; last_turn timestamptz; t record;
begin
  for p in select id from public.patients where archived_at is null loop
    items := '{}';
    select o.items into plan from public.option_lists o where o.patient_id = p.id and o.list_key = 'regularPlan';
    -- 水：常規水量或培雅指定
    if (coalesce((plan->'water'->>h)::numeric, 0) > 0
        or exists (select 1 from public.hour_assignments x where x.patient_id = p.id and x.target_date = d and x.hour = h and x.kind = 'water'))
       and not public.care_done(p.id, 'water', slot, 'water') then
      items := items || ('水' || coalesce(' ' || nullif(plan->'water'->>h, '') || ' c.c.', ''));
    end if;
    -- 牛奶：常規灌食時段或培雅指定
    if (coalesce(plan->'milk', '[]') ? h
        or exists (select 1 from public.hour_assignments x where x.patient_id = p.id and x.target_date = d and x.hour = h and x.kind = 'milk'))
       and not public.care_done(p.id, 'milk', slot, 'milk') then
      items := items || '牛奶'::text;
    end if;
    -- 藥物：醫囑的給藥時間（有指定星期的只算那幾天）或培雅指定
    select string_agg(m.name, '、' order by m.name) into meds from public.medication_orders m
    where m.patient_id = p.id and m.active and not m.is_prn and h::int = any(m.scheduled_hours)
      and (cardinality(m.weekdays) = 0 or extract(dow from d)::int = any(m.weekdays));
    if (meds is not null
        or exists (select 1 from public.hour_assignments x where x.patient_id = p.id and x.target_date = d and x.hour = h and x.kind = 'meds'))
       and not public.care_done(p.id, 'meds', slot, 'meds') then
      items := items || ('藥物' || coalesce('（' || meds || '）', ''));
    end if;
    -- 點滴：培雅指定
    if exists (select 1 from public.hour_assignments x where x.patient_id = p.id and x.target_date = d and x.hour = h and x.kind = 'iv')
       and not public.care_done(p.id, 'iv', slot, 'iv') then
      items := items || '點滴'::text;
    end if;
    if cardinality(items) > 0 then
      insert into public.push_sent (key) values ('due:' || p.id || ':' || d || ':' || h) on conflict do nothing;
      if found then
        patient_id := p.id; title := '⏰ ' || h || ':00 照護提醒'; body := '尚待執行：' || array_to_string(items, '、');
        tag := 'due-' || h; return next;
      end if;
    end if;

    -- 翻身：最後一次翻身超過 2 小時（只看最近一天內的紀錄）
    select max((((c.performed_at at time zone 'Asia/Taipei')::date) + (c.data->'rec'->'turn'->>'execTime')::time) at time zone 'Asia/Taipei')
      into last_turn
    from public.care_records c
    where c.patient_id = p.id and c.item_key = 'turn' and c.voided_at is null
      and c.performed_at > p_now - interval '1 day' and c.performed_at <= p_now
      and coalesce(c.data->'rec'->'turn'->>'execTime', '') ~ '^\d{1,2}:\d{2}';
    if last_turn is not null and p_now - last_turn >= interval '2 hours' then
      insert into public.push_sent (key) values ('turn:' || p.id || ':' || last_turn) on conflict do nothing;
      if found then
        patient_id := p.id; title := '🔄 翻身提醒';
        body := '已超過 2 小時沒有翻身紀錄（上次 ' || to_char(last_turn at time zone 'Asia/Taipei', 'HH24:MI') || '）';
        tag := 'turn'; return next;
      end if;
    end if;

    -- 待辦：指定時間到了還沒完成
    for t in select x.id, x.title, x.detail, x.due_at from public.tasks x
             where x.patient_id = p.id and x.status = 'open' and x.due_at <= p_now and x.due_at > p_now - interval '1 day' loop
      insert into public.push_sent (key) values ('task:' || t.id) on conflict do nothing;
      if found then
        patient_id := p.id; title := '📌 ' || t.title;
        body := to_char(t.due_at at time zone 'Asia/Taipei', 'HH24:MI') || coalesce(' ・ ' || nullif(t.detail, ''), '');
        tag := 'task-' || t.id; return next;
      end if;
    end loop;
  end loop;
end $$;

-- 排程每 5 分鐘跑一次：把該提醒的送給現在值班的護理師
create or replace function public.push_tick() returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  delete from public.push_sent where sent_at < now() - interval '7 days';
  for r in select * from public.push_due_reminders(now()) loop
    perform public.push_send(public.push_duty_nurses(r.patient_id, now()), r.title, r.body, 'nurse.html', r.tag);
  end loop;
end $$;

do $$ begin
  perform cron.schedule('push-reminders', '*/5 * * * *', 'select public.push_tick()');
exception when others then
  raise warning '排程沒有建立（到點提醒不會在 App 關著時通知）：%', sqlerrm;
end $$;

-- =====================================================================
-- C. 常規水量、牛奶時段（原本寫死在 js/shared/demo-data.js）
--    water：哪個整點喝多少水；milk：哪幾個整點灌牛奶；milkDM／milkLowRes：每次的量
-- =====================================================================
insert into public.option_lists (patient_id, list_key, items)
select id, 'regularPlan', '{
  "water": {"05": 60, "09": 250, "11": 60, "14": 60, "17": 60, "21": 250, "23": 60},
  "milk": ["05", "11", "14", "17", "23"],
  "milkDM": 40, "milkLowRes": 150
}'::jsonb
from public.patients
on conflict (patient_id, list_key) do nothing;


-- =====================================================================
-- D. 培雅在網站上開帳號（護理師／家屬）
--    培雅建立邀請 → 對方用同一個 Email 設密碼並完成驗證 → 自動開通、指派病人、接上人員名單
-- =====================================================================

-- 邀請：還沒用掉的（claimed_at 為空）同一位病人同一個 Email 只能有一筆
create table if not exists public.account_invites (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.patients(id) on delete cascade,
  email         text not null,
  display_name  text not null,
  role          public.user_role not null,
  roster_id     uuid references public.staff_roster(id) on delete set null,   -- 護理師對應的人員名單那一列
  claimed_by    uuid references public.profiles(id) on delete set null,
  claimed_at    timestamptz,
  created_by    uuid default auth.uid() references public.profiles(id),
  created_at    timestamptz not null default now()
);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'account_invites_role_check') then
    alter table public.account_invites add constraint account_invites_role_check check (role in ('nurse', 'family'));
  end if;
end $$;
create unique index if not exists account_invites_open_uq on public.account_invites(patient_id, lower(email))
  where claimed_at is null;
create index if not exists account_invites_email_idx on public.account_invites(lower(email)) where claimed_at is null;

alter table public.account_invites enable row level security;
drop policy if exists account_invites_admin on public.account_invites;
create policy account_invites_admin on public.account_invites for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.account_invites to authenticated;

-- 把某個 Email 的邀請兌現給這個帳號：設定身分、指派病人、護理師接上人員名單
create or replace function public.claim_account_invites(uid uuid, mail text) returns void
language plpgsql security definer set search_path = public as $$
declare inv record;
begin
  if uid is null or mail is null then return; end if;
  for inv in select * from public.account_invites
             where lower(email) = lower(btrim(mail)) and claimed_at is null order by created_at loop
    insert into public.profiles (id, display_name, role) values (uid, inv.display_name, inv.role)
    on conflict (id) do update set
      display_name = case when public.profiles.role = 'pending' then excluded.display_name else public.profiles.display_name end,
      role         = case when public.profiles.role = 'pending' then excluded.role else public.profiles.role end;
    insert into public.patient_members (patient_id, user_id) values (inv.patient_id, uid)
    on conflict (patient_id, user_id) do nothing;
    if inv.role = 'nurse' and not exists (select 1 from public.staff_roster
        where patient_id = inv.patient_id and profile_id = uid and removed_at is null) then
      if inv.roster_id is not null and exists (select 1 from public.staff_roster
          where id = inv.roster_id and profile_id is null and removed_at is null) then
        update public.staff_roster set profile_id = uid, name = null where id = inv.roster_id;
      else
        insert into public.staff_roster (patient_id, profile_id, role) values (inv.patient_id, uid, 'nurse');
      end if;
    end if;
    update public.account_invites set claimed_by = uid, claimed_at = now() where id = inv.id;
  end loop;
end $$;
revoke execute on function public.claim_account_invites(uuid, text) from public, anon, authenticated;

-- 點了驗證信之後才兌現（避免別人搶先用這個 Email 註冊）
create or replace function public.handle_user_confirmed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    perform public.claim_account_invites(new.id, new.email);
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users
  for each row execute function public.handle_user_confirmed();

-- 培雅建立邀請；Email 已經有驗證過的帳號就直接開通
create or replace function public.create_account_invite(pid uuid, mail text, nm text, r public.user_role)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  inv_id uuid;
  rid uuid;
  u record;
begin
  if not public.is_admin() then raise exception '只有管理者可以新增帳號'; end if;
  mail := lower(btrim(coalesce(mail, '')));
  nm := btrim(coalesce(nm, ''));
  if mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Email 格式不對'; end if;
  if nm = '' then raise exception '請填姓名'; end if;
  if r not in ('nurse', 'family') then raise exception '身分只能是護理師或家屬'; end if;
  if exists (select 1 from public.account_invites where patient_id = pid and lower(email) = mail and claimed_at is null) then
    raise exception '這個 Email 已經邀請過了，等對方設定密碼即可';
  end if;
  select id, email_confirmed_at into u from auth.users where lower(email) = mail;
  if u.id is not null and exists (select 1 from public.patient_members where patient_id = pid and user_id = u.id) then
    raise exception '這個 Email 已經有帳號了';
  end if;
  -- 護理師先放進人員名單（同名而且還沒接帳號的那一列就沿用），之後開通時接上帳號
  if r = 'nurse' then
    select id into rid from public.staff_roster
     where patient_id = pid and removed_at is null and profile_id is null and lower(btrim(name)) = lower(nm)
     limit 1;
    if rid is null then
      insert into public.staff_roster (patient_id, name, role) values (pid, nm, 'nurse') returning id into rid;
    end if;
  end if;
  insert into public.account_invites (patient_id, email, display_name, role, roster_id)
  values (pid, mail, nm, r, rid) returning id into inv_id;
  if u.id is not null and u.email_confirmed_at is not null then
    perform public.claim_account_invites(u.id, mail);
  end if;
  return inv_id;
end $$;

-- 帳號管理列表：這位病人的所有帳號（含 Email）＋還沒設定密碼的邀請
create or replace function public.patient_accounts(pid uuid)
returns table (user_id uuid, invite_id uuid, display_name text, email text, role public.user_role, status text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '只有管理者可以查看帳號'; end if;
  return query
    select p.id, null::uuid, p.display_name, u.email::text, p.role,
           case when p.role = 'nurse' and public.staff_disabled(p.id) then 'disabled' else 'active' end,
           m.created_at
      from public.patient_members m
      join public.profiles p on p.id = m.user_id
      left join auth.users u on u.id = p.id
     where m.patient_id = pid
    union all
    select null::uuid, i.id, i.display_name, i.email, i.role, 'invited', i.created_at
      from public.account_invites i
     where i.patient_id = pid and i.claimed_at is null
    order by 7;
end $$;

-- 移除家屬帳號（不能再看這位病人）；護理師請用排班的「離職」
create or replace function public.remove_family_account(pid uuid, uid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '只有管理者可以移除帳號'; end if;
  if (select role from public.profiles where id = uid) <> 'family' then
    raise exception '只有家屬帳號可以在這裡移除；護理師請到排班的人員名單設成離職';
  end if;
  delete from public.patient_members where patient_id = pid and user_id = uid;
end $$;

revoke execute on function public.create_account_invite(uuid, text, text, public.user_role) from public, anon;
revoke execute on function public.patient_accounts(uuid) from public, anon;
revoke execute on function public.remove_family_account(uuid, uuid) from public, anon;
grant execute on function public.create_account_invite(uuid, text, text, public.user_role) to authenticated;
grant execute on function public.patient_accounts(uuid) to authenticated;
grant execute on function public.remove_family_account(uuid, uuid) to authenticated;

-- =====================================================================
-- E. 資安加強（同 patches/010-security.sql）
-- =====================================================================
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

-- 這些是資料庫內部用的，網頁不能直接呼叫（Supabase 預設會開放新函式，這裡收回）
revoke execute on function public.apply_staff_login(uuid) from public, anon, authenticated;
revoke execute on function public.push_send(uuid[], text, text, text, text, boolean) from public, anon, authenticated;
revoke execute on function public.claim_push_subscription(text, text, text, text) from public, anon;
revoke execute on function public.push_test() from public, anon;
grant execute on function public.claim_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.push_test() to authenticated;
revoke execute on function public.push_admins() from public, anon, authenticated;
revoke execute on function public.push_duty_nurses(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.care_done(uuid, text, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.push_due_reminders(timestamptz) from public, anon, authenticated;
revoke execute on function public.push_tick() from public, anon, authenticated;
revoke execute on function public.push_public_key() from public, anon;
grant execute on function public.push_public_key() to authenticated;
grant execute on function public.my_role() to authenticated;
grant execute on function public.staff_disabled(uuid) to authenticated;

-- 資安加強（同 patches/010-security.sql）：函式權限、稽核紀錄只能看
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

-- =====================================================================
-- F. 護理師共用一個帳號（大家用同一個帳號登入，在頁面上選這個時段是誰；培雅排的班優先）
-- =====================================================================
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

-- =====================================================================
-- 病人備註（跟 patches/012-patient-notes.sql 內容一樣）
create table if not exists public.patient_notes (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients(id) on delete cascade,
  category     text not null default 'care'
               check (category in ('care', 'allergy', 'communication', 'preference', 'other')),
  content      text not null check (char_length(btrim(content)) between 1 and 500),
  pinned       boolean not null default false,       -- 重要：排在最上面
  staff_name   text,                                 -- 護理師共用帳號：是哪位護理師寫的
  created_by   uuid not null default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_by   uuid,
  updated_at   timestamptz not null default now(),
  archived_at  timestamptz,                          -- 標成「不再適用」的時間
  archived_by  uuid
);
create index if not exists patient_notes_patient_idx on public.patient_notes(patient_id, archived_at, pinned desc, created_at desc);

-- 內容寫好就不能改（要改就標不再適用、再寫一則新的）；只能改置頂、標不再適用
create or replace function public.guard_patient_note() returns trigger
language plpgsql as $$
begin
  if new.content is distinct from old.content or new.category is distinct from old.category
     or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
     or new.staff_name is distinct from old.staff_name or new.patient_id is distinct from old.patient_id then
    raise exception '備註內容不能修改，請標成不再適用後再寫一則新的';
  end if;
  if old.archived_at is not null and new.archived_at is null then
    raise exception '已標成不再適用的備註不能恢復';
  end if;
  if new.archived_at is not null and old.archived_at is null then
    new.archived_by := auth.uid();
  end if;
  if auth.uid() is not null then new.updated_by := auth.uid(); end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.guard_patient_note() from public, anon, authenticated;
drop trigger if exists patient_notes_guard on public.patient_notes;
create trigger patient_notes_guard before update on public.patient_notes
  for each row execute function public.guard_patient_note();

drop trigger if exists patient_notes_audit on public.patient_notes;
create trigger patient_notes_audit after insert or update or delete on public.patient_notes
  for each row execute function public.write_audit();

-- 權限：醫護人員看得到、可以新增（只能用自己的名義）、可以改置頂／標不再適用；沒有人能刪
alter table public.patient_notes enable row level security;
drop policy if exists patient_notes_select on public.patient_notes;
create policy patient_notes_select on public.patient_notes for select to authenticated
  using (public.is_staff_of(patient_id));
drop policy if exists patient_notes_insert on public.patient_notes;
create policy patient_notes_insert on public.patient_notes for insert to authenticated
  with check (public.is_staff_of(patient_id) and created_by = auth.uid() and archived_at is null);
drop policy if exists patient_notes_update on public.patient_notes;
create policy patient_notes_update on public.patient_notes for update to authenticated
  using (public.is_staff_of(patient_id)) with check (public.is_staff_of(patient_id));

grant select, insert, update on public.patient_notes to authenticated;
revoke delete on public.patient_notes from authenticated;
revoke all on public.patient_notes from anon;

-- 即時同步：一個人寫了，別的裝置馬上看到
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'patient_notes') then
    alter publication supabase_realtime add table public.patient_notes;
  end if;
end $$;

-- =====================================================================
-- 離職的人不能再被排班（跟 patches/013-inactive-staff-shifts.sql 內容一樣）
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

-- ===== 015 手機通知函式（service_role）要讀得到推播設定 =====
-- 推播金鑰：函式要讀，第一次要寫入自動產生的金鑰
grant select, update on public.push_settings to service_role;
-- 每台裝置的訂閱：函式要讀、記錄最後成功時間、刪掉已失效的
grant select, update, delete on public.push_subscriptions to service_role;

-- ===== 016 AI 問答紀錄（Edge Function「ai-ask」寫入） =====
-- AI 問答紀錄：每一題誰問的、AI 怎麼回、用了多少字數（算費用用）
create table if not exists public.ai_logs (
  id                 bigint generated always as identity primary key,
  patient_id         uuid not null references public.patients(id) on delete cascade,
  asked_by           uuid not null references public.profiles(id),
  question           text not null,
  answer             text,
  model              text,
  input_tokens       integer,
  output_tokens      integer,
  cache_read_tokens  integer,
  created_at         timestamptz not null default now()
);
create index if not exists ai_logs_asker_idx on public.ai_logs(asked_by, created_at desc);
create index if not exists ai_logs_patient_idx on public.ai_logs(patient_id, created_at desc);

alter table public.ai_logs enable row level security;
-- 只有管理者看得到；寫入只能由 AI 函式（service_role）來，網頁不能自己寫
drop policy if exists ai_logs_select on public.ai_logs;
create policy ai_logs_select on public.ai_logs for select to authenticated using (public.is_admin());
revoke all on public.ai_logs from anon, authenticated;
grant select on public.ai_logs to authenticated;
grant select, insert on public.ai_logs to service_role;

-- ---------------------------------------------------------------------
-- 家務打勾：每天一筆，誰勾的（017）
-- ---------------------------------------------------------------------
create table if not exists public.guide_checks (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  guide_id    uuid not null references public.care_guides(id) on delete cascade,
  check_date  date not null,                          -- 台灣日期
  staff_name  text,                                   -- 護理師共用帳號：是哪位護理師勾的
  created_by  uuid not null default auth.uid() references public.profiles(id),
  created_at  timestamptz not null default now(),
  unique (guide_id, check_date)
);
create index if not exists guide_checks_patient_idx on public.guide_checks(patient_id, check_date);

drop trigger if exists guide_checks_audit on public.guide_checks;
create trigger guide_checks_audit after insert or update or delete on public.guide_checks
  for each row execute function public.write_audit();

-- 權限：醫護人員看得到、可以勾（只能用自己的名義、只能勾這位病人的指引）、可以取消；家屬看不到
alter table public.guide_checks enable row level security;
drop policy if exists guide_checks_select on public.guide_checks;
create policy guide_checks_select on public.guide_checks for select to authenticated
  using (public.is_staff_of(patient_id));
drop policy if exists guide_checks_insert on public.guide_checks;
create policy guide_checks_insert on public.guide_checks for insert to authenticated
  with check (public.is_staff_of(patient_id) and created_by = auth.uid()
              and exists (select 1 from public.care_guides g where g.id = guide_id and g.patient_id = guide_checks.patient_id));
drop policy if exists guide_checks_delete on public.guide_checks;
create policy guide_checks_delete on public.guide_checks for delete to authenticated
  using (public.is_staff_of(patient_id));

revoke all on public.guide_checks from anon, authenticated;
grant select, insert, delete on public.guide_checks to authenticated;

-- 即時同步：一台勾了，別台馬上看到
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'guide_checks') then
    alter publication supabase_realtime add table public.guide_checks;
  end if;
end $$;
