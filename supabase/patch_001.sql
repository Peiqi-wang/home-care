-- =====================================================================
-- 修補 001：網站接上資料庫需要的權限與欄位（可重複執行）
-- 執行方式：SQL Editor → 貼上全部 → Run
-- =====================================================================

-- 1. 讓「已登入的使用者」可以透過網站讀寫資料表
--    （實際能看到／改到哪些資料仍由 RLS 決定；未登入的訪客 anon 一律沒有權限）
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke insert, update, delete on public.audit_log from authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;

-- 2. 網站需要的欄位
alter table public.tubes add column if not exists cycle_label text;                   -- 例：每 1 週
alter table public.tubes add column if not exists verb text not null default '更換';  -- 洗頭＝執行
alter table public.tasks add column if not exists is_urgent boolean not null default false;
alter table public.handover_notes add column if not exists note_date date;            -- 交班屬於哪一天

-- 3. 固定處置：換成網站上的 10 項（尿管、鼻胃管、造口、PICC、PICC CD、PICC Cap、洗頭、床單、被子、枕套）
--    只在「還沒有任何更換紀錄」時執行，避免覆蓋真實資料
do $$
declare p record;
begin
  for p in select id from public.patients loop
    if (select count(*) from public.tubes where patient_id = p.id) <= 3
       and not exists (select 1 from public.tubes where patient_id = p.id and removed_on is not null) then
      delete from public.tubes where patient_id = p.id;
      insert into public.tubes (patient_id, kind, inserted_on, change_interval_days, cycle_label, verb) values
        (p.id, '尿管',     current_date - 8,   7,   '每 1 週',     '更換'),
        (p.id, '鼻胃管',   current_date - 25,  45,  '每 1.5 個月', '更換'),
        (p.id, '造口',     current_date - 4,   6,   '每 6 天',     '更換'),
        (p.id, 'PICC',     current_date - 295, 365, '每 1 年',     '更換'),
        (p.id, 'PICC CD',  current_date - 1,   3,   '每 3 天',     '更換'),
        (p.id, 'PICC Cap', current_date - 1,   4,   '每 4 天',     '更換'),
        (p.id, '洗頭',     current_date - 2,   3,   '每 3 天',     '執行'),
        (p.id, '床單',     current_date - 12,  30,  '每 30 天',    '更換'),
        (p.id, '被子',     current_date - 12,  30,  '每 30 天',    '更換'),
        (p.id, '枕套',     current_date - 12,  30,  '每 30 天',    '更換');
    end if;
  end loop;
end $$;

select '修補 001 完成' as result;
