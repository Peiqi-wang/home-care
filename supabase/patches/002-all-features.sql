-- =====================================================================
-- 002：把剩下的功能也接上資料庫
--   排班、護理人員名單、採購清單、聊天室、傷口與塗藥紀錄、
--   培雅預排的時段指定、補充資訊／調整紀錄、藥膏清單
--
-- 已經在用的資料庫：到 SQL Editor 貼上整份 → Run。可以重複執行，跑兩次也沒關係。
-- 新建的資料庫不用跑這份，schema.sql 已經包含。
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

select '002 完成' as result;
