-- =====================================================================
-- 017 家務打勾存進資料庫
--   護理師頁「家務」（照護指引）打勾以前只記在那台裝置，重新整理就不見，別台也看不到。
--   改成每天一筆記在 guide_checks：哪一天、哪一項、誰勾的；隔天自動變回沒勾。
--   要在 016 之後跑；新建的不用跑（schema.sql 已包含）；可以重跑
-- =====================================================================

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
