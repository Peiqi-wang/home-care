-- =====================================================================
-- 005：首頁「病人資料／照護意願／家庭共享決策」改從資料庫讀
--
-- 之前這幾塊是寫死在網頁上的示意文字（照護等級、下次返診、預立醫療意願、
-- 照護偏好、家屬回憶、家庭成員、最新決策紀錄），護理師頁和培雅頁各寫一份。
-- 這支把它們變成資料庫欄位，由培雅在「後台設定」填寫，兩邊畫面一起讀。
--
-- 另外修正：家屬頁「睡得好嗎」改讀護理師的「睡眠」紀錄（之前還在讀精神活動）。
--
-- 可以重複執行，不會刪掉已經填好的資料。
-- =====================================================================

-- ---------- 1. 病人基本資料 ----------
alter table public.patients add column if not exists care_level          text;
alter table public.patients add column if not exists next_visit_at       timestamptz;   -- 下一次返診
alter table public.patients add column if not exists ad_signed           boolean not null default false;  -- 預立醫療決定書
alter table public.patients add column if not exists ad_signed_on        date;
alter table public.patients add column if not exists care_preferences    text[] not null default '{}';

-- ---------- 2. 家庭成員：和病人的關係、主要聯絡人 ----------
alter table public.patient_members add column if not exists relation           text;
alter table public.patient_members add column if not exists is_primary_contact boolean not null default false;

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

-- ---------- 7. 家屬頁每日統計：睡眠改讀「睡眠」紀錄 ----------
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

-- ---------- 8. 即時同步 ----------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['patients', 'patient_members', 'family_memories', 'care_decisions', 'care_decision_reads']
    loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

select '005 完成' as result;
