-- 新增一個管理者帳號（跟培雅一樣最高權限）
-- 這份要跑兩次：
--   第 1 次：先登記這個 Email（沒登記的 Email 連後台都建不了帳號）
--   接著到 Authentication → Users → Add user 建帳號（勾 Auto Confirm User，密碼不要存進 GitHub）
--   第 2 次：把它升成管理者、指派給病人
-- 改下面的 Email 和名字再執行；可以重跑
do $$
declare
  user_email text := 'CHANGE_ME@gmail.com';     -- ← Email
  user_name  text := '測試帳號';                 -- ← 顯示名稱
  uid uuid; pid uuid;
begin
  select id into pid from public.patients where archived_at is null order by created_at limit 1;
  if pid is null then raise exception '找不到病人'; end if;
  select id into uid from auth.users where lower(email) = lower(user_email);

  -- 第 1 次：帳號還不存在 → 先登記
  if uid is null then
    if not exists (select 1 from public.account_invites where lower(email) = lower(user_email) and claimed_at is null) then
      insert into public.account_invites (patient_id, email, display_name, role) values (pid, lower(user_email), user_name, 'family');
    end if;
    raise notice '已登記 %。請到 Authentication → Users → Add user 建立帳號（勾 Auto Confirm User），再執行一次這份', user_email;
    return;
  end if;

  -- 第 2 次：升成管理者
  insert into public.profiles (id, display_name, role) values (uid, user_name, 'admin')
  on conflict (id) do update set display_name = excluded.display_name, role = 'admin';
  insert into public.patient_members (patient_id, user_id) values (pid, uid) on conflict (patient_id, user_id) do nothing;
  update public.account_invites set claimed_by = uid, claimed_at = now() where lower(email) = lower(user_email) and claimed_at is null;
  raise notice '% 已經是管理者，可以登入了', user_email;
end $$;
