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
--   4. 生命徵象、I/O、給藥用固定欄位（方便畫圖與統計）；其他照護項目用 jsonb（新增項目不必改表）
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
  ad_signed           boolean not null default false,   -- 已簽署預立醫療決定書
  ad_signed_on        date,
  care_preferences    text[] not null default '{}',     -- 病人價值與照護偏好
  archived_at         timestamptz,          -- 結案（不刪除）
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- 誰可以看哪位病人
create table if not exists public.patient_members (
  patient_id          uuid not null references public.patients(id) on delete cascade,
  user_id             uuid not null references public.profiles(id) on delete cascade,
  relation            text,                 -- 家屬和病人的關係（兒子、女兒…）
  is_primary_contact  boolean not null default false,
  created_at          timestamptz not null default now(),
  primary key (patient_id, user_id)
);
create index if not exists patient_members_user_idx on public.patient_members(user_id);

-- =====================================================================
-- 2. 權限判斷函式（security definer：避免 RLS 互相遞迴）
-- =====================================================================
create or replace function public.my_role() returns public.user_role
language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.profiles where id = auth.uid()), 'pending'::public.user_role)
$$;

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

-- 新帳號註冊時自動建立 profile（角色為 pending，等管理者指定）
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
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
  label       text,                         -- 例：大夜 00-08
  starts_at   timestamptz not null,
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

-- 4-1 生命徵象（每次量測一列；沒量的欄位留空）
create table if not exists public.vitals (
  id             bigint generated always as identity primary key,
  patient_id     uuid not null references public.patients(id) on delete cascade,
  measured_at    timestamptz not null default now(),
  bt             numeric(4,1) check (bt between 30 and 45),          -- 體溫 °C
  hr             smallint     check (hr between 20 and 250),         -- 心率
  rr             smallint     check (rr between 4 and 80),           -- 呼吸
  spo2           smallint     check (spo2 between 50 and 100),       -- 血氧 %
  sbp            smallint     check (sbp between 40 and 300),        -- 收縮壓
  dbp            smallint     check (dbp between 20 and 200),        -- 舒張壓
  glucose        smallint     check (glucose between 10 and 800),    -- 血糖 mg/dL
  insulin_units  numeric(5,1) check (insulin_units between 0 and 200),
  note           text,
  recorded_by    uuid not null default auth.uid() references public.profiles(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  voided_at      timestamptz,
  void_reason    text,
  check (voided_at is null or void_reason is not null)
);
create index if not exists vitals_patient_time_idx on public.vitals(patient_id, measured_at desc);

-- 4-2 攝入／排出
create table if not exists public.intake_output (
  id           bigint generated always as identity primary key,
  patient_id   uuid not null references public.patients(id) on delete cascade,
  occurred_at  timestamptz not null default now(),
  kind         text not null check (kind in (
                 'water', 'milk', 'ivf', 'tube_feed', 'other_in',              -- 攝入
                 'urine', 'stool', 'drain_gastric', 'drain_ptcd', 'vomit', 'other_out')),  -- 排出
  amount_ml    numeric(7,1) not null check (amount_ml >= 0),
  detail       jsonb not null default '{}',  -- 例：尿液顏色、糞便性狀、是否挖肛
  recorded_by  uuid not null default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  voided_at    timestamptz,
  void_reason  text,
  check (voided_at is null or void_reason is not null)
);
create index if not exists io_patient_time_idx on public.intake_output(patient_id, occurred_at desc);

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
  recorded_by   uuid not null default auth.uid() references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  voided_at     timestamptz,
  void_reason   text,
  check (voided_at is null or void_reason is not null)
);
create index if not exists care_records_patient_time_idx on public.care_records(patient_id, performed_at desc);
create index if not exists care_records_item_idx on public.care_records(patient_id, item_key, performed_at desc);

-- 4-5 管路（到期自動算）
create table if not exists public.tubes (
  id                    uuid primary key default gen_random_uuid(),
  patient_id            uuid not null references public.patients(id) on delete cascade,
  kind                  text not null,      -- 例：尿管、鼻胃管、PICC
  inserted_on           date not null,
  change_interval_days  smallint check (change_interval_days > 0),
  next_change_on        date generated always as (inserted_on + change_interval_days) stored,
  removed_on            date,
  cycle_label           text,                 -- 例：每 1 週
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
  updated_at   timestamptz not null default now()
);

create table if not exists public.wound_assessments (
  id           bigint generated always as identity primary key,
  wound_id     uuid not null references public.wounds(id) on delete cascade,
  patient_id   uuid not null references public.patients(id) on delete cascade,
  assessed_at  timestamptz not null default now(),
  recorded_by  uuid not null default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  voided_at    timestamptz,
  void_reason  text,
  check (voided_at is null or void_reason is not null)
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
  written_by    uuid not null default auth.uid() references public.profiles(id),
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
  config      jsonb not null default '{}',  -- ivPresetOptions、extraSymptomOptions、itemCategoryOverrides…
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
    'profiles', 'patients', 'shifts', 'vitals', 'intake_output', 'medication_orders',
    'care_records', 'tubes', 'wounds', 'wound_assessments',
    'handover_notes', 'tasks', 'care_guides', 'patient_config']
  loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;

  foreach t in array array[
    'patients', 'patient_members', 'shifts', 'vitals', 'intake_output', 'medication_orders',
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
  foreach t in array array['vitals', 'intake_output', 'care_records', 'wound_assessments']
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
alter table public.vitals                      enable row level security;
alter table public.intake_output               enable row level security;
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

-- 紀錄類資料表只有醫護人員可讀（家屬頁只透過 family_daily 拿每天的次數，看不到紀錄原文）
do $$
declare t text;
begin
  foreach t in array array['vitals', 'care_guides', 'handover_notes', 'shifts', 'intake_output', 'medication_orders',
                           'care_records', 'tubes', 'wounds', 'wound_assessments', 'tasks', 'patient_config']
  loop
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select to authenticated using (public.is_staff_of(patient_id))', t, t);
  end loop;

  -- 醫護人員可新增、修改（不能刪除）
  foreach t in array array['vitals', 'intake_output', 'care_records', 'wound_assessments',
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

-- 紀錄者欄位不能冒名：新增時 recorded_by 必須是自己
do $$
declare t text;
begin
  foreach t in array array['vitals', 'intake_output', 'care_records', 'wound_assessments']
  loop
    execute format('drop policy if exists %I_own_signature on public.%I', t, t);
    execute format('create policy %I_own_signature on public.%I as restrictive for insert to authenticated with check (recorded_by = auth.uid())', t, t);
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
    foreach t in array array['vitals', 'intake_output', 'care_records',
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
-- 排班：沿用 shifts，加上「排的是誰（姓名）」。人員不一定有帳號，所以存姓名
-- 同一位病人、同一個開始時間只會有一筆
-- ---------------------------------------------------------------------
alter table public.shifts add column if not exists staff_name text;
alter table public.shifts add column if not exists updated_by uuid references public.profiles(id);
create unique index if not exists shifts_patient_start_uq on public.shifts(patient_id, starts_at);

-- ---------------------------------------------------------------------
-- 護理人員名單（排班下拉選單用；不一定要有登入帳號）
-- ---------------------------------------------------------------------
create table if not exists public.staff_roster (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  name        text not null,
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

-- ---------------------------------------------------------------------
-- 採購清單
-- ---------------------------------------------------------------------
create table if not exists public.shopping_items (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.patients(id) on delete cascade,
  item          text not null,
  start_on      date,
  end_on        date,
  done          boolean not null default false,
  done_at       timestamptz,
  done_by       uuid references public.profiles(id),
  added_by_name text,
  created_by    uuid default auth.uid() references public.profiles(id),
  updated_by    uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists shopping_patient_idx on public.shopping_items(patient_id, done, end_on);

-- ---------------------------------------------------------------------
-- 聊天室（訊息只能新增，不能改、不能刪）
-- ---------------------------------------------------------------------
create table if not exists public.chat_messages (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients(id) on delete cascade,
  sender_id    uuid not null default auth.uid() references public.profiles(id),
  sender_name  text not null default '',
  sender_role  text not null default 'nurse' check (sender_role in ('peiya', 'nurse', 'system')),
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
  hour         text not null,               -- "00"～"23"
  kind         text not null,               -- water / milk / notice
  kind_label   text,
  value        text not null,
  assigned_at  text,                        -- 指定當下的時間（畫面顯示用）
  applied_at   timestamptz,                 -- 已套用到當天的紀錄
  created_by   uuid default auth.uid() references public.profiles(id),
  updated_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists hour_assign_idx on public.hour_assignments(patient_id, target_date) where applied_at is null;

-- ---------------------------------------------------------------------
-- 團隊筆記：培雅的補充資訊（kind = supplement）、培雅調整紀錄（kind = adjustment）
-- 只能新增，不能改、不能刪
-- ---------------------------------------------------------------------
create table if not exists public.team_notes (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  kind        text not null,
  body        text,
  data        jsonb not null default '{}',
  written_by  uuid not null default auth.uid() references public.profiles(id),
  created_at  timestamptz not null default now()
);
create index if not exists team_notes_idx on public.team_notes(patient_id, kind, created_at desc);

-- ---------------------------------------------------------------------
-- 護理師也能改的選項清單（例如藥膏清單）。培雅專用的設定還是放 patient_config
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
  with check (public.is_staff_of(patient_id) and sender_id = auth.uid());

drop policy if exists team_notes_insert on public.team_notes;
create policy team_notes_insert on public.team_notes for insert to authenticated
  with check (public.is_staff_of(patient_id) and written_by = auth.uid());

-- 排班：護理師可以在護理師頁調整「今天」的值班人員，所以開放新增／修改；刪除還是只有管理者（schema.sql 的 shifts_admin_write）

-- ---------------------------------------------------------------------
-- 家屬回憶、照護決策（首頁「病人價值與照護偏好」「家庭共享決策」）
-- ---------------------------------------------------------------------
-- ---------- 3. 家屬回憶紀錄 ----------
create table if not exists public.family_memories (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  relation    text not null default '',        -- 誰說的（兒子、女兒…）
  body        text not null,
  written_by  uuid not null default auth.uid() references public.profiles(id),
  created_at  timestamptz not null default now()
);
create index if not exists family_memories_idx on public.family_memories(patient_id, created_at);

-- ---------- 4. 照護決策紀錄 ----------
create table if not exists public.care_decisions (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  decided_at  timestamptz not null default now(),
  topic       text not null,                   -- 議題
  result      text not null default '',        -- 決策結果
  basis       text not null default '',        -- 依據
  created_by  uuid default auth.uid() references public.profiles(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists care_decisions_idx on public.care_decisions(patient_id, decided_at desc);

-- 誰看過哪一筆決策（家屬頁打開時記錄）
create table if not exists public.care_decision_reads (
  decision_id uuid not null references public.care_decisions(id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  read_at     timestamptz not null default now(),
  primary key (decision_id, user_id)
);

-- ---------- 5. 觸發器 ----------
drop trigger if exists care_decisions_touch on public.care_decisions;
create trigger care_decisions_touch before update on public.care_decisions
  for each row execute function public.touch_updated_at();

do $$
declare t text;
begin
  foreach t in array array['family_memories', 'care_decisions']
  loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.write_audit()', t, t);
  end loop;
end $$;

-- ---------- 6. 權限（RLS） ----------
alter table public.family_memories     enable row level security;
alter table public.care_decisions      enable row level security;
alter table public.care_decision_reads enable row level security;

-- 家屬回憶：醫護和家屬都看得到；家屬、醫護都可以用自己的名義新增；只有管理者能刪
drop policy if exists family_memories_select on public.family_memories;
create policy family_memories_select on public.family_memories for select to authenticated
  using (public.can_view_patient(patient_id));
drop policy if exists family_memories_insert on public.family_memories;
create policy family_memories_insert on public.family_memories for insert to authenticated
  with check (public.can_view_patient(patient_id) and written_by = auth.uid());
drop policy if exists family_memories_delete on public.family_memories;
create policy family_memories_delete on public.family_memories for delete to authenticated
  using (public.is_admin());

-- 決策紀錄：醫護和家屬都看得到；只有管理者能新增、修改、刪除
drop policy if exists care_decisions_select on public.care_decisions;
create policy care_decisions_select on public.care_decisions for select to authenticated
  using (public.can_view_patient(patient_id));
drop policy if exists care_decisions_admin_write on public.care_decisions;
create policy care_decisions_admin_write on public.care_decisions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- 已讀：看得到那筆決策的人都看得到誰讀過；只能記自己讀過
drop policy if exists care_decision_reads_select on public.care_decision_reads;
create policy care_decision_reads_select on public.care_decision_reads for select to authenticated
  using (exists (select 1 from public.care_decisions d where d.id = decision_id and public.can_view_patient(d.patient_id)));
drop policy if exists care_decision_reads_insert on public.care_decision_reads;
create policy care_decision_reads_insert on public.care_decision_reads for insert to authenticated
  with check (user_id = auth.uid()
    and exists (select 1 from public.care_decisions d where d.id = decision_id and public.can_view_patient(d.patient_id)));

grant select, insert, update, delete on public.family_memories, public.care_decisions, public.care_decision_reads to authenticated;


-- ---------------------------------------------------------------------
-- 家屬頁用：只回傳每天的「次數」，不回傳護理紀錄原文（家屬看不到詳細紀錄）
--   sleep    ：睡眠紀錄中有熟睡或淺眠的筆數
--   activity ：在客廳、有做活動的紀錄筆數
--   food_ml  ：當天喝水＋牛奶的總量
-- ---------------------------------------------------------------------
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
    where patient_id = pid and kind in ('water', 'milk', 'tube_feed') and voided_at is null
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


-- ---------------------------------------------------------------------
-- 即時同步：一邊改，另一邊馬上看到
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['shifts', 'staff_roster', 'shopping_items', 'chat_messages', 'hour_assignments',
                             'team_notes', 'option_lists', 'wounds', 'wound_assessments', 'tubes', 'care_guides',
                             'medication_orders', 'patients', 'patient_members', 'family_memories',
                             'care_decisions', 'care_decision_reads']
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
