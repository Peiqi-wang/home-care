-- =====================================================================
-- 012 病人備註（總覽上的「病人備註」卡片）
--   醫護人員（培雅、護理師）可以寫、可以置頂；不能刪除，只能標成「不再適用」（留紀錄）
--   家屬看不到
--   要在 011 之後跑；新建的不用跑（schema.sql 已包含）；可以重跑
-- =====================================================================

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
