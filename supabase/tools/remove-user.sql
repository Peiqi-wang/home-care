-- 刪除一個帳號（例如測試帳號）：Supabase 後台直接刪會失敗，因為很多資料記著「是誰建立／修改的」
-- 做法：這個帳號留下的測試資料刪掉，還在用的資料改成記在接手的人名下，最後刪帳號
-- 用法：改下面要刪的 Email（接手的人預設是「培雅」）再整段執行；可以重跑
begin;

create temp table _who on commit drop as
select (select id from auth.users where email = 'claude-test@example.com') as gone,   -- 要刪的帳號
       (select id from public.profiles where display_name = '培雅' and role = 'admin' limit 1) as heir;   -- 接手的人

do $$
declare g uuid; h uuid; r record; n int;
begin
  select gone, heir into g, h from _who;
  if g is null then raise notice '找不到要刪的帳號（可能已經刪掉了）'; return; end if;
  if h is null then raise exception '找不到接手的人（名字叫「培雅」的管理者）'; end if;

  -- 1. 測試資料：作廢的照護紀錄、測試交班、取消的任務
  delete from public.care_records   where created_by = g and voided_at is not null;
  delete from public.handover_notes where created_by = g and (special_note like '測試%' or coalesce(special_note, '') = '');
  delete from public.tasks          where created_by = g and status = 'cancelled';

  -- 2. 其他還在用的資料：「誰建立／修改」改成接手的人（只在這裡暫時關掉「作者不能改」的檢查）
  alter table public.patient_notes disable trigger patient_notes_guard;
  alter table public.care_records disable trigger care_records_guard_voided;
  for r in
    select c.conrelid::regclass as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
     where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and c.confdeltype in ('a', 'r')
  loop
    execute format('update %s set %I = $1 where %I = $2', r.tbl, r.col, r.col) using h, g;
    get diagnostics n = row_count;
    if n > 0 then raise notice '% 的 %：% 筆改成接手的人', r.tbl, r.col, n; end if;
  end loop;
  alter table public.patient_notes enable trigger patient_notes_guard;
  alter table public.care_records enable trigger care_records_guard_voided;

  -- 3. 刪帳號（profiles、病人成員、推播訂閱會一起刪掉）
  delete from auth.users where id = g;
  raise notice '帳號已刪除';
end $$;

commit;
