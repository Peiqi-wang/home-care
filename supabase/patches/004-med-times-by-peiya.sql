-- =====================================================================
-- 修補 004：給藥時間只由培雅指定（可重複執行）
-- 執行方式：跑完 003 之後，SQL Editor → 貼上全部 → Run
--
-- 1. 預設 12 項藥物原本帶著示範用的時間（例如 Tramadol 05-11-17-23），
--    這些不是培雅指定的，清空。只清「建立後從沒改過、還是當初預設值」的那幾筆：
--    培雅之後在網站上改過的時間（就算剛好跟預設一樣）不會被這個檔案清掉，跑幾次都安全。
-- 2. 藥物醫囑加入即時同步：培雅在後台改給藥時間，護理師頁馬上更新。
-- =====================================================================

update public.medication_orders m
set scheduled_hours = '{}', weekdays = '{}'
from (values
    ('Tramadol', '{5,11,17,23}', '{}'),
    ('Transamin', '{5,11,17,23}', '{}'),
    ('Forlax', '{9}', '{}'),
    ('Mgo', '{5,11,17}', '{}'),
    ('Morpride', '{5,17,23}', '{}'),
    ('Kascoal', '{5,17,23}', '{}'),
    ('Norvasc', '{11}', '{}'),
    ('Diovan', '{11,23}', '{}'),
    ('Actein', '{11}', '{}'),
    ('益生菌', '{11,23}', '{}'),
    ('Trajenta', '{5}', '{}'),
    ('Iron', '{21}', '{2,4,6}')
) as d(name, hours, weekdays)
where m.name = d.name
  and m.source = 'physician'
  and m.scheduled_hours = d.hours::smallint[]
  and m.weekdays = d.weekdays::smallint[]
  and m.updated_at = m.created_at;          -- 建立後從沒改過（培雅在網站改過就會不一樣）

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'medication_orders') then
    alter publication supabase_realtime add table public.medication_orders;
  end if;
end $$;

select '004 完成' as result;
