-- =====================================================================
-- 007：人員在職／離職連動登入、手機推播通知、常規水量和牛奶時段存進資料庫
--
-- 要先跑過 006。整支可以重複執行。
--
-- A. 培雅在名單上把人改成「離職」或刪掉 → 這個人馬上不能用（資料都看不到），
--    帳號也被封鎖登不進來；改回「在職」或用同一個名字重新新增 → 可以再登入
-- B. 推播（iPhone／iPad 加到主畫面後，App 關著也會在通知列跳出）：
--    聊天新訊息、生命徵象異常、培雅臨時指定、到點照護提醒
--    真正送出通知的是 Supabase Edge Function「push」（supabase/functions/push/index.ts），
--    這支 SQL 只負責決定「什麼時候、通知誰、說什麼」
-- C. 常規水量、牛奶時段原本寫死在網頁裡，改存在 option_lists 的 regularPlan，
--    網頁和到點提醒都讀這一份
-- =====================================================================

-- 推播要用的兩個 Supabase 內建擴充：pg_net（從資料庫發 HTTP）、pg_cron（排程）
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

begin;

-- =====================================================================
-- A. 人員在職／離職
-- =====================================================================

-- 這位護理師是不是已經離職：名單上有他，但沒有任何一筆「在職」
create or replace function public.staff_disabled(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff_roster r where r.profile_id = uid and r.role = 'nurse')
     and not exists (select 1 from public.staff_roster r
                     where r.profile_id = uid and r.role = 'nurse' and r.active and r.removed_at is null)
$$;

-- 目前登入者的角色；離職的護理師當成「未開通」，所有資料權限一起關掉
create or replace function public.my_role() returns public.user_role
language plpgsql stable security definer set search_path = public as $$
declare r public.user_role;
begin
  select role into r from public.profiles where id = auth.uid();
  if r is null then return 'pending'; end if;
  if r = 'nurse' and public.staff_disabled(auth.uid()) then return 'pending'; end if;
  return r;
end $$;

-- 改一個人的登入狀態：離職 → 封鎖帳號並踢下線；在職 → 解除封鎖
create or replace function public.apply_staff_login(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if uid is null then return; end if;
  begin
    if public.staff_disabled(uid) then
      update auth.users set banned_until = '2999-12-31' where id = uid;
      delete from auth.sessions where user_id = uid;
    else
      update auth.users set banned_until = null where id = uid and banned_until is not null;
    end if;
  exception when others then
    -- 就算改不到登入狀態，上面 my_role() 一樣會擋掉所有資料
    raise warning '無法變更登入狀態：%', sqlerrm;
  end;
end $$;

-- 名單一有變動（在職、離職、刪除、重新加回）就更新登入狀態
create or replace function public.sync_staff_login() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.apply_staff_login(new.profile_id);
  elsif tg_op = 'DELETE' then
    perform public.apply_staff_login(old.profile_id);
  else
    perform public.apply_staff_login(old.profile_id);
    if new.profile_id is distinct from old.profile_id then perform public.apply_staff_login(new.profile_id); end if;
  end if;
  return null;
end $$;
drop trigger if exists staff_roster_login on public.staff_roster;
create trigger staff_roster_login after insert or update of active, removed_at, profile_id or delete on public.staff_roster
  for each row execute function public.sync_staff_login();

-- 已經是離職狀態的人，現在補封鎖
do $$
declare u uuid;
begin
  for u in select distinct profile_id from public.staff_roster where profile_id is not null loop
    perform public.apply_staff_login(u);
  end loop;
end $$;

-- =====================================================================
-- B. 推播
-- =====================================================================

-- 每台手機／平板的推播訂閱（一個人可以有好幾台）
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_subscriptions_own on public.push_subscriptions;
create policy push_subscriptions_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- 推播的設定和金鑰：只有資料庫和 Edge Function 看得到，網頁讀不到
create table if not exists public.push_settings (
  id            integer primary key default 1 check (id = 1),
  function_url  text not null,
  hook_secret   text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  vapid_public  text,                       -- Edge Function 第一次執行時自動產生
  vapid_private jsonb
);
alter table public.push_settings enable row level security;
revoke all on public.push_settings from public, anon, authenticated;
insert into public.push_settings (id, function_url)
values (1, 'https://gdtraptwrjsmkceulvpi.supabase.co/functions/v1/push')
on conflict (id) do nothing;

-- 已經送過的提醒（同一件事只通知一次）
create table if not exists public.push_sent (
  key      text primary key,
  sent_at  timestamptz not null default now()
);
alter table public.push_sent enable row level security;
revoke all on public.push_sent from public, anon, authenticated;

-- 網頁訂閱推播要用的公開金鑰（還沒產生時回傳空值，網頁會請 Edge Function 產生）
create or replace function public.push_public_key() returns text
language sql stable security definer set search_path = public as $$
  select vapid_public from public.push_settings where id = 1
$$;

-- 請 Edge Function 送通知給這些人（預設不送給自己；沒裝 pg_net 時安靜略過，不影響存檔）
drop function if exists public.push_send(uuid[], text, text, text, text);
create or replace function public.push_send(p_users uuid[], p_title text, p_body text, p_url text, p_tag text,
                                            p_include_self boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare s public.push_settings; u uuid[];
begin
  select array_agg(distinct x) into u from unnest(p_users) x
  where x is not null and (p_include_self or x is distinct from auth.uid());
  if u is null then return; end if;
  if not exists (select 1 from public.push_subscriptions where user_id = any(u)) then return; end if;
  select * into s from public.push_settings where id = 1;
  if s is null then return; end if;
  begin
    perform net.http_post(
      url := s.function_url,
      body := jsonb_build_object('secret', s.hook_secret, 'users', to_jsonb(u),
                                 'title', p_title, 'body', p_body, 'url', p_url, 'tag', p_tag),
      headers := '{"Content-Type": "application/json"}'::jsonb);
  exception when others then
    raise warning '推播送出失敗：%', sqlerrm;
  end;
end $$;

-- 這台裝置要收誰的通知：同一台手機換人登入時，改成收目前登入者的
create or replace function public.claim_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.my_role() = 'pending' then raise exception '沒有權限'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id <> auth.uid();
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
end $$;

-- 送一則測試通知給自己（「開啟手機通知」按鈕用）
create or replace function public.push_test() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception '沒有權限'; end if;
  perform public.push_send(array[auth.uid()], '🔔 通知已開啟', '之後聊天、異常、臨時指定、到點提醒都會出現在這裡',
    case when public.my_role() = 'admin' then 'peiya.html' else 'nurse.html' end, 'test', true);
end $$;

-- 管理者（培雅）
create or replace function public.push_admins() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from public.profiles where role = 'admin'
$$;

-- 某個時間的值班護理師；排班上的人沒有帳號或沒排班時，通知所有在職護理師
create or replace function public.push_duty_nurses(pid uuid, at timestamptz) returns uuid[]
language sql stable security definer set search_path = public as $$
  with duty as (
    select r.profile_id from public.shifts s
    join public.staff_roster r on r.id = s.staff_id
    where s.patient_id = pid and s.starts_at <= at and at < s.ends_at
      and r.profile_id is not null and r.active and r.removed_at is null
  ), everyone as (
    select m.user_id from public.patient_members m
    join public.profiles p on p.id = m.user_id
    where m.patient_id = pid and p.role = 'nurse' and not public.staff_disabled(p.id)
  )
  select case when exists (select 1 from duty) then (select array_agg(profile_id) from duty)
              else coalesce((select array_agg(user_id) from everyone), '{}') end
$$;

-- B-1 聊天新訊息：培雅傳的通知值班護理師，護理師傳的通知培雅
create or replace function public.push_on_chat() returns trigger
language plpgsql security definer set search_path = public as $$
declare who public.profiles;
begin
  select * into who from public.profiles where id = new.created_by;
  if who.role = 'admin' then
    perform public.push_send(public.push_duty_nurses(new.patient_id, now()),
      '💬 培雅傳來訊息', left(new.body, 140), 'nurse.html', 'chat');
  else
    perform public.push_send(public.push_admins(),
      '💬 ' || coalesce(nullif(who.display_name, ''), '護理師') || ' 傳來訊息', left(new.body, 140), 'peiya.html', 'chat');
  end if;
  return null;
end $$;
drop trigger if exists chat_messages_push on public.chat_messages;
create trigger chat_messages_push after insert on public.chat_messages
  for each row execute function public.push_on_chat();

-- B-2 生命徵象異常（只通知「過高／過低」這種要馬上處理的，偏高偏低不通知）
--     門檻和培雅頁 js/peiya/risks.js 的 VITAL_THRESHOLDS 一樣，改的話兩邊要一起改
create or replace function public.push_on_vitals() returns trigger
language plpgsql security definer set search_path = public as $$
declare v record; msgs text[] := '{}'; hh text;
begin
  if new.voided_at is not null or new.item_key not in ('vitals', 'sugar') then return null; end if;
  select * into v from public.vitals where care_record_id = new.id;
  if not found then return null; end if;
  if v.bt >= 39 then msgs := msgs || ('體溫 ' || v.bt || '°C 過高'); end if;
  if v.spo2 < 90 then msgs := msgs || ('血氧 ' || v.spo2 || '% 過低'); end if;
  if v.sbp >= 160 then msgs := msgs || ('收縮壓 ' || v.sbp || ' 過高'); end if;
  if v.glucose >= 180 then msgs := msgs || ('血糖 ' || v.glucose || ' 過高'); end if;
  if v.glucose <= 70 then msgs := msgs || ('血糖 ' || v.glucose || ' 過低'); end if;
  if v.hr < 50 or v.hr > 120 then msgs := msgs || ('脈搏 ' || v.hr || ' 異常'); end if;
  if v.rr < 10 or v.rr > 40 then msgs := msgs || ('呼吸 ' || v.rr || ' 異常'); end if;
  if cardinality(msgs) = 0 then return null; end if;
  -- 同一個時段改了又存，數值一樣就不重複通知
  insert into public.push_sent (key) values ('abn:' || new.patient_id || ':' || new.performed_at || ':' || array_to_string(msgs, ','))
  on conflict do nothing;
  if not found then return null; end if;
  hh := to_char(new.performed_at at time zone 'Asia/Taipei', 'HH24:MI');
  perform public.push_send(public.push_admins(), '⚠️ 生命徵象異常（' || hh || '）',
    array_to_string(msgs, '、') || '，請盡快確認', 'peiya.html', 'abnormal');
  return null;
end $$;
drop trigger if exists care_records_push on public.care_records;
create trigger care_records_push after insert on public.care_records
  for each row execute function public.push_on_vitals();

-- B-3 培雅臨時指定：通知那個時段的值班護理師
create or replace function public.push_on_assignment() returns trigger
language plpgsql security definer set search_path = public as $$
declare at timestamptz := (new.target_date + (new.hour || ':00')::time) at time zone 'Asia/Taipei';
begin
  perform public.push_send(public.push_duty_nurses(new.patient_id, at),
    '📢 培雅臨時指定 ' || to_char(new.target_date, 'MM/DD') || ' ' || new.hour || ':00',
    case new.kind when 'water' then '水 ' || new.value || ' c.c.'
                  when 'milk' then '牛奶 ' || new.value
                  when 'iv' then '點滴 ' || new.value
                  when 'meds' then '藥物 ' || new.value
                  else new.value end,
    'nurse.html', 'assign-' || new.id);
  return null;
end $$;
drop trigger if exists hour_assignments_push on public.hour_assignments;
create trigger hour_assignments_push after insert on public.hour_assignments
  for each row execute function public.push_on_assignment();

-- B-4 到點照護提醒：每 5 分鐘檢查一次，這個小時該做還沒做的、翻身超過 2 小時、待辦時間到了
-- 這個時段這個項目有沒有存過（有填執行時間才算）
create or replace function public.care_done(pid uuid, item text, slot timestamptz, field text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.care_records c
                 where c.patient_id = pid and c.item_key = item and c.performed_at = slot and c.voided_at is null
                   and coalesce(c.data->'rec'->field->>'execTime', '') <> '')
$$;

-- 找出現在要提醒的事（送過的會記在 push_sent，不會重複）
create or replace function public.push_due_reminders(p_now timestamptz default now())
returns table (patient_id uuid, title text, body text, tag text)
language plpgsql security definer set search_path = public as $$
declare
  p record; plan jsonb; local_now timestamp := p_now at time zone 'Asia/Taipei';
  d date := local_now::date; h text := to_char(local_now, 'HH24');
  slot timestamptz := (local_now::date + (to_char(local_now, 'HH24') || ':00')::time) at time zone 'Asia/Taipei';
  items text[]; meds text; a record; last_turn timestamptz; t record;
begin
  for p in select id from public.patients where archived_at is null loop
    items := '{}';
    select o.items into plan from public.option_lists o where o.patient_id = p.id and o.list_key = 'regularPlan';
    -- 水：常規水量或培雅指定
    if (coalesce((plan->'water'->>h)::numeric, 0) > 0
        or exists (select 1 from public.hour_assignments x where x.patient_id = p.id and x.target_date = d and x.hour = h and x.kind = 'water'))
       and not public.care_done(p.id, 'water', slot, 'water') then
      items := items || ('水' || coalesce(' ' || nullif(plan->'water'->>h, '') || ' c.c.', ''));
    end if;
    -- 牛奶：常規灌食時段或培雅指定
    if (coalesce(plan->'milk', '[]') ? h
        or exists (select 1 from public.hour_assignments x where x.patient_id = p.id and x.target_date = d and x.hour = h and x.kind = 'milk'))
       and not public.care_done(p.id, 'milk', slot, 'milk') then
      items := items || '牛奶'::text;
    end if;
    -- 藥物：醫囑的給藥時間（有指定星期的只算那幾天）或培雅指定
    select string_agg(m.name, '、' order by m.name) into meds from public.medication_orders m
    where m.patient_id = p.id and m.active and not m.is_prn and h::int = any(m.scheduled_hours)
      and (cardinality(m.weekdays) = 0 or extract(dow from d)::int = any(m.weekdays));
    if (meds is not null
        or exists (select 1 from public.hour_assignments x where x.patient_id = p.id and x.target_date = d and x.hour = h and x.kind = 'meds'))
       and not public.care_done(p.id, 'meds', slot, 'meds') then
      items := items || ('藥物' || coalesce('（' || meds || '）', ''));
    end if;
    -- 點滴：培雅指定
    if exists (select 1 from public.hour_assignments x where x.patient_id = p.id and x.target_date = d and x.hour = h and x.kind = 'iv')
       and not public.care_done(p.id, 'iv', slot, 'iv') then
      items := items || '點滴'::text;
    end if;
    if cardinality(items) > 0 then
      insert into public.push_sent (key) values ('due:' || p.id || ':' || d || ':' || h) on conflict do nothing;
      if found then
        patient_id := p.id; title := '⏰ ' || h || ':00 照護提醒'; body := '尚待執行：' || array_to_string(items, '、');
        tag := 'due-' || h; return next;
      end if;
    end if;

    -- 翻身：最後一次翻身超過 2 小時（只看最近一天內的紀錄）
    select max((((c.performed_at at time zone 'Asia/Taipei')::date) + (c.data->'rec'->'turn'->>'execTime')::time) at time zone 'Asia/Taipei')
      into last_turn
    from public.care_records c
    where c.patient_id = p.id and c.item_key = 'turn' and c.voided_at is null
      and c.performed_at > p_now - interval '1 day' and c.performed_at <= p_now
      and coalesce(c.data->'rec'->'turn'->>'execTime', '') ~ '^\d{1,2}:\d{2}';
    if last_turn is not null and p_now - last_turn >= interval '2 hours' then
      insert into public.push_sent (key) values ('turn:' || p.id || ':' || last_turn) on conflict do nothing;
      if found then
        patient_id := p.id; title := '🔄 翻身提醒';
        body := '已超過 2 小時沒有翻身紀錄（上次 ' || to_char(last_turn at time zone 'Asia/Taipei', 'HH24:MI') || '）';
        tag := 'turn'; return next;
      end if;
    end if;

    -- 待辦：指定時間到了還沒完成
    for t in select x.id, x.title, x.detail, x.due_at from public.tasks x
             where x.patient_id = p.id and x.status = 'open' and x.due_at <= p_now and x.due_at > p_now - interval '1 day' loop
      insert into public.push_sent (key) values ('task:' || t.id) on conflict do nothing;
      if found then
        patient_id := p.id; title := '📌 ' || t.title;
        body := to_char(t.due_at at time zone 'Asia/Taipei', 'HH24:MI') || coalesce(' ・ ' || nullif(t.detail, ''), '');
        tag := 'task-' || t.id; return next;
      end if;
    end loop;
  end loop;
end $$;

-- 排程每 5 分鐘跑一次：把該提醒的送給現在值班的護理師
create or replace function public.push_tick() returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  delete from public.push_sent where sent_at < now() - interval '7 days';
  for r in select * from public.push_due_reminders(now()) loop
    perform public.push_send(public.push_duty_nurses(r.patient_id, now()), r.title, r.body, 'nurse.html', r.tag);
  end loop;
end $$;

do $$ begin
  perform cron.schedule('push-reminders', '*/5 * * * *', 'select public.push_tick()');
exception when others then
  raise warning '排程沒有建立（到點提醒不會在 App 關著時通知）：%', sqlerrm;
end $$;

-- =====================================================================
-- C. 常規水量、牛奶時段（原本寫死在 js/shared/demo-data.js）
--    water：哪個整點喝多少水；milk：哪幾個整點灌牛奶；milkDM／milkLowRes：每次的量
-- =====================================================================
insert into public.option_lists (patient_id, list_key, items)
select id, 'regularPlan', '{
  "water": {"05": 60, "09": 250, "11": 60, "14": 60, "17": 60, "21": 250, "23": 60},
  "milk": ["05", "11", "14", "17", "23"],
  "milkDM": 40, "milkLowRes": 150
}'::jsonb
from public.patients
on conflict (patient_id, list_key) do nothing;

-- 這些是資料庫內部用的，網頁不能直接呼叫（Supabase 預設會開放新函式，這裡收回）
revoke execute on function public.apply_staff_login(uuid) from public, anon, authenticated;
revoke execute on function public.push_send(uuid[], text, text, text, text, boolean) from public, anon, authenticated;
revoke execute on function public.claim_push_subscription(text, text, text, text) from public, anon;
revoke execute on function public.push_test() from public, anon;
grant execute on function public.claim_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.push_test() to authenticated;
revoke execute on function public.push_admins() from public, anon, authenticated;
revoke execute on function public.push_duty_nurses(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.care_done(uuid, text, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.push_due_reminders(timestamptz) from public, anon, authenticated;
revoke execute on function public.push_tick() from public, anon, authenticated;
revoke execute on function public.push_public_key() from public, anon;
grant execute on function public.push_public_key() to authenticated;
grant execute on function public.my_role() to authenticated;
grant execute on function public.staff_disabled(uuid) to authenticated;

commit;
