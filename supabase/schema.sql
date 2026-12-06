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
--        family（家屬）       ＝只能讀自己家人的部分資料（病人資料、生命徵象、照護指引、交班的 AI 總結）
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
  phone         text,
  title         text,                       -- 例：主治醫師、護理師、兒子
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.patients (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null,
  bed_no              text,
  birth_date          date,
  gender              text check (gender in ('F', 'M', 'other')),
  care_level          text,                 -- 照護等級
  diagnoses           text[] not null default '{}',
  allergies           text[] not null default '{}',   -- 過敏史：前端要放最顯眼的位置
  advance_directive   jsonb not null default '{}',    -- 預立醫療決定 {signed, signed_on, agent, note}
  care_preferences    text[] not null default '{}',   -- 病人價值與照護偏好
  note                text,
  archived_at         timestamptz,          -- 結案（不刪除）
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- 誰可以看哪位病人
create table if not exists public.patient_members (
  patient_id          uuid not null references public.patients(id) on delete cascade,
  user_id             uuid not null references public.profiles(id) on delete cascade,
  relation            text,                 -- 例：值班護理師、兒子、女兒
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
  nurse_id    uuid references public.profiles(id),
  label       text,                         -- 例：大夜 00-08
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  note        text,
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
  consciousness  text check (consciousness in ('A', 'C', 'V', 'P', 'U')),  -- NEWS2 意識（之後算分用）
  on_oxygen      boolean,                                            -- NEWS2 是否使用氧氣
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
  direction    text generated always as (
                 case when kind in ('water', 'milk', 'ivf', 'tube_feed', 'other_in') then 'in' else 'out' end) stored,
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
  route            text,                    -- 例：PO、NG、IV、SC
  frequency        text,                    -- 例：QD、BID、PRN
  scheduled_hours  smallint[] not null default '{}',  -- 例：{8,20}
  category         text,                    -- 例：抗生素、白蛋白、退燒藥
  is_fever_med     boolean not null default false,  -- 圖表上畫星星
  is_prn           boolean not null default false,
  start_date       date,
  end_date         date,
  source           text not null default 'physician' check (source in ('physician', 'peiya')),
  note             text,
  active           boolean not null default true,
  created_by       uuid default auth.uid() references public.profiles(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index if not exists med_orders_patient_idx on public.medication_orders(patient_id, active);

-- 4-4 實際給藥紀錄
create table if not exists public.medication_administrations (
  id           bigint generated always as identity primary key,
  patient_id   uuid not null references public.patients(id) on delete cascade,
  order_id     uuid references public.medication_orders(id),
  med_name     text not null,               -- 冗餘保存，醫囑改名也不影響歷史
  scheduled_at timestamptz,
  given_at     timestamptz,
  dose         text,
  route        text,
  status       text not null default 'given' check (status in ('given', 'skipped', 'delayed', 'refused')),
  reason       text,                        -- 未給／延遲的原因
  recorded_by  uuid not null default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  voided_at    timestamptz,
  void_reason  text,
  check (voided_at is null or void_reason is not null),
  check (status <> 'given' or given_at is not null),
  check (status = 'given' or reason is not null)
);
create index if not exists med_admin_patient_time_idx on public.medication_administrations(patient_id, given_at desc);
create index if not exists med_admin_order_idx on public.medication_administrations(order_id);

-- 4-5 其他照護項目（翻身、清潔、按摩、睡眠、精神、水腫、胸腔、症狀…）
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

-- 4-6 管路（到期自動算）
create table if not exists public.tubes (
  id                    uuid primary key default gen_random_uuid(),
  patient_id            uuid not null references public.patients(id) on delete cascade,
  kind                  text not null,      -- 例：尿管、鼻胃管、PICC
  site                  text,
  size                  text,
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

-- 4-7 傷口與每次評估（照片放 Storage 的 wound-photos bucket）
create table if not exists public.wounds (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients(id) on delete cascade,
  site         text not null,               -- 例：薦椎處、左足跟
  kind         text,                        -- 例：壓傷、手術傷口
  stage        text,                        -- 例：第 2 級
  first_noted  date,
  healed_on    date,
  note         text,
  created_by   uuid default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.wound_assessments (
  id           bigint generated always as identity primary key,
  wound_id     uuid not null references public.wounds(id) on delete cascade,
  patient_id   uuid not null references public.patients(id) on delete cascade,
  assessed_at  timestamptz not null default now(),
  length_cm    numeric(5,1),
  width_cm     numeric(5,1),
  depth_cm     numeric(5,1),
  exudate      text,
  wound_bed    text,
  photo_path   text,                        -- Storage 路徑：{patient_id}/{wound_id}/{檔名}
  note         text,
  recorded_by  uuid not null default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  voided_at    timestamptz,
  void_reason  text,
  check (voided_at is null or void_reason is not null)
);
create index if not exists wound_assess_idx on public.wound_assessments(wound_id, assessed_at desc);

-- =====================================================================
-- 5. 交班、任務、通知
-- =====================================================================
create table if not exists public.handover_notes (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.patients(id) on delete cascade,
  shift_id      uuid references public.shifts(id),
  shift_label   text,                       -- 例：00-08
  note_date     date,                       -- 交班屬於哪一天
  special_note  text,                       -- 護理師手寫的特殊事項
  ai_summary    text,                       -- AI 總結（家屬可看）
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
  item_key     text,                        -- 對應照護項目（可空）
  due_at       timestamptz,
  assigned_to  uuid references public.profiles(id),
  is_urgent    boolean not null default false,
  status       text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  done_at      timestamptz,
  done_by      uuid references public.profiles(id),
  created_by   uuid default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists tasks_patient_idx on public.tasks(patient_id, status, due_at);

create table if not exists public.notifications (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients(id) on delete cascade,
  level        text not null default 'info' check (level in ('urgent', 'important', 'reminder', 'info')),
  title        text not null,
  body         text,
  source       text,                        -- 例：ai、tube_due、task_overdue、manual
  ref          jsonb not null default '{}', -- 關聯資料，例：{"tube_id": "..."}
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  resolved_by  uuid references public.profiles(id)
);
create index if not exists notif_patient_idx on public.notifications(patient_id, resolved_at, created_at desc);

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
    'medication_administrations', 'care_records', 'tubes', 'wounds', 'wound_assessments',
    'handover_notes', 'tasks', 'care_guides', 'patient_config']
  loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;

  foreach t in array array[
    'patients', 'patient_members', 'shifts', 'vitals', 'intake_output', 'medication_orders',
    'medication_administrations', 'care_records', 'tubes', 'wounds', 'wound_assessments',
    'handover_notes', 'tasks', 'notifications', 'care_guides', 'patient_config']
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
  foreach t in array array['vitals', 'intake_output', 'medication_administrations', 'care_records', 'wound_assessments']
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
alter table public.medication_administrations  enable row level security;
alter table public.care_records                enable row level security;
alter table public.tubes                       enable row level security;
alter table public.wounds                      enable row level security;
alter table public.wound_assessments           enable row level security;
alter table public.handover_notes              enable row level security;
alter table public.tasks                       enable row level security;
alter table public.notifications               enable row level security;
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

-- 家屬可讀的表：生命徵象、照護指引、交班（前端只顯示 AI 總結）
do $$
declare t text;
begin
  foreach t in array array['vitals', 'care_guides', 'handover_notes']
  loop
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select to authenticated using (public.can_view_patient(patient_id))', t, t);
  end loop;

  -- 只有醫護人員可讀的表
  foreach t in array array['shifts', 'intake_output', 'medication_orders', 'medication_administrations',
                           'care_records', 'tubes', 'wounds', 'wound_assessments', 'tasks', 'notifications', 'patient_config']
  loop
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select to authenticated using (public.is_staff_of(patient_id))', t, t);
  end loop;

  -- 醫護人員可新增、修改（不能刪除）
  foreach t in array array['vitals', 'intake_output', 'medication_administrations', 'care_records', 'wound_assessments',
                           'tubes', 'wounds', 'handover_notes', 'tasks', 'notifications', 'medication_orders']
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
  foreach t in array array['vitals', 'intake_output', 'medication_administrations', 'care_records', 'wound_assessments']
  loop
    execute format('drop policy if exists %I_own_signature on public.%I', t, t);
    execute format('create policy %I_own_signature on public.%I as restrictive for insert to authenticated with check (recorded_by = auth.uid())', t, t);
  end loop;
end $$;

-- 稽核紀錄：只有管理者能讀；沒有任何寫入 policy（只能由觸發器寫）
drop policy if exists audit_select on public.audit_log;
create policy audit_select on public.audit_log for select to authenticated using (public.is_admin());

-- =====================================================================
-- 10. 方便前端使用的檢視表
-- =====================================================================

-- 每日 I/O 合計（Intake／Output／Total）
create or replace view public.daily_io with (security_invoker = true) as
select patient_id,
       (occurred_at at time zone 'Asia/Taipei')::date as day,
       sum(amount_ml) filter (where direction = 'in')  as intake_ml,
       sum(amount_ml) filter (where direction = 'out') as output_ml,
       coalesce(sum(amount_ml) filter (where direction = 'in'), 0)
         - coalesce(sum(amount_ml) filter (where direction = 'out'), 0) as total_ml
from public.intake_output
where voided_at is null
group by patient_id, (occurred_at at time zone 'Asia/Taipei')::date;

-- 即將到期／已過期的管路
create or replace view public.tubes_due with (security_invoker = true) as
select t.*, (t.next_change_on - (now() at time zone 'Asia/Taipei')::date) as days_left
from public.tubes t
where t.removed_on is null and t.next_change_on is not null;

-- =====================================================================
-- 11. 即時同步（護理師一存檔，培雅端馬上看到）
-- =====================================================================
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['vitals', 'intake_output', 'medication_administrations', 'care_records',
                             'tasks', 'notifications', 'handover_notes', 'patient_config']
    loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- =====================================================================
-- 11-1. 已登入使用者的資料表權限（實際範圍由上面的 RLS 決定；訪客 anon 沒有任何權限）
-- =====================================================================
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke insert, update, delete on public.audit_log from authenticated;

-- =====================================================================
-- 12. 傷口照片儲存空間（私人 bucket；路徑第一層必須是 patient_id）
-- =====================================================================
insert into storage.buckets (id, name, public)
values ('wound-photos', 'wound-photos', false)
on conflict (id) do nothing;

drop policy if exists wound_photos_select on storage.objects;
create policy wound_photos_select on storage.objects for select to authenticated using (
  bucket_id = 'wound-photos' and public.is_staff_of(((storage.foldername(name))[1])::uuid));
drop policy if exists wound_photos_insert on storage.objects;
create policy wound_photos_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'wound-photos' and public.is_staff_of(((storage.foldername(name))[1])::uuid));

-- =====================================================================
-- 13. 排班、人員名單、採購、聊天室、傷口藥膏、預排指定、團隊筆記、家屬統計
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
  cancelled_at  timestamptz,                -- 取消（不刪除）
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
-- 家屬頁用：只回傳每天的「次數」，不回傳護理紀錄原文（家屬看不到詳細紀錄）
--   sleep    ：在臥床、有熟睡或淺眠的紀錄筆數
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
  m as (
    select (performed_at at time zone 'Asia/Taipei')::date as day, data->'rec'->'mental' as mental
    from care_records
    where patient_id = pid and item_key = 'mental' and voided_at is null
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
    (select count(*) from m where m.day = d.day and m.mental->>'place' = '臥床'
       and jsonb_typeof(m.mental->'activities') = 'array' and (m.mental->'activities') ?| array['熟睡', '淺眠'])::integer,
    (select count(*) from m where m.day = d.day and m.mental->>'place' = '客廳'
       and case when jsonb_typeof(m.mental->'activities') = 'array' then jsonb_array_length(m.mental->'activities') else 0 end > 0)::integer,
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
                             'team_notes', 'option_lists', 'wounds', 'wound_assessments', 'tubes', 'care_guides']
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
