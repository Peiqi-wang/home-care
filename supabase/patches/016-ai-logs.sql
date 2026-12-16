-- =====================================================================
-- 016 AI 問答紀錄
--   培雅頁的 AI 問答改成真的 AI（Edge Function「ai-ask」呼叫 Groq 或 Claude）。
--   每一題的問題、回答、用量都記在 ai_logs，只有管理者看得到，也用來限制每人每小時的題數。
--   要在 010 之後跑；新建的不用跑（schema.sql 已包含）；可以重跑
-- =====================================================================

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
