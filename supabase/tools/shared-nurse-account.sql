-- =====================================================================
-- 建立（或重設密碼）護理師共用帳號
--   所有護理師用這一個帳號登入，在護理師頁上方選「這個時段是誰」
--   護理師名單請在網站培雅頁「排班」→ 護理人員名單新增（不用幫每個人開帳號）
-- 用法：改下面的 Email、密碼（密碼不要存進 GitHub），整份貼到 Supabase 的 SQL Editor 執行
--   可以重跑：帳號已經有了就只改密碼
-- =====================================================================
begin;
do $$
declare
  mail text := 'nurse@gmail.com';   -- ← 共用帳號的 Email
  pw   text := 'CHANGE_ME';         -- ← 密碼（至少 8 個字，英文＋數字）
  nm   text := '護理師';
  pid uuid;
  uid uuid;
begin
  if pw = 'CHANGE_ME' or length(pw) < 8 then raise exception '請先把 pw 改成要用的密碼（至少 8 個字）'; end if;
  select id into pid from public.patients where archived_at is null order by created_at limit 1;
  if pid is null then raise exception '找不到病人'; end if;
  select id into uid from auth.users where lower(email) = mail;
  if uid is null then
    -- 先邀請，建立帳號時才不會被擋（010 只讓被邀請的 Email 註冊）
    if not exists (select 1 from public.account_invites where lower(email) = mail and claimed_at is null) then
      insert into public.account_invites (patient_id, email, display_name, role) values (pid, mail, nm, 'nurse');
    end if;
    uid := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change, email_change_token_new)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', mail,
      extensions.crypt(pw, extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', jsonb_build_object('display_name', nm), now(), now(),
      '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', mail, 'email_verified', true),
      'email', now(), now(), now());
    raise notice '已建立 %', mail;
  else
    update auth.users set encrypted_password = extensions.crypt(pw, extensions.gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now()), banned_until = null, updated_at = now() where id = uid;
    raise notice '帳號已存在，已改密碼';
  end if;
  -- 確定是護理師、看得到這位病人
  insert into public.profiles (id, display_name, role) values (uid, nm, 'nurse')
  on conflict (id) do update set role = 'nurse';
  insert into public.patient_members (patient_id, user_id) values (pid, uid) on conflict do nothing;
  -- 共用帳號不是一個人，不放在護理人員名單（也避免名單改成離職時整個帳號被停用）
  delete from public.staff_roster where profile_id = uid;
end $$;
select u.email, p.display_name, p.role from public.profiles p join auth.users u on u.id = p.id where p.role = 'nurse';
commit;
