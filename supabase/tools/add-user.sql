-- =====================================================================
-- 新增護理師／家屬，並指派給病人
-- 建議直接用網站：培雅頁「後台設定 → 帳號管理」，不用跑這份
-- 一定要從後台加的話：
-- 0. 跑過 010 之後，沒被邀請的 Email 建不了帳號，先執行這行（改 Email）：
--    insert into public.account_invites (patient_id, email, display_name, role)
--    select id, 'nurse@example.com', '陳雅婷', 'nurse' from public.patients where archived_at is null order by created_at limit 1;
-- 1. Authentication → Users → Add user 建立帳號（勾 Auto Confirm User）
-- 2. 改下面三個值，整份執行
-- 護理師的電話請在網站培雅頁「排班」→ 護理人員名單填寫
-- =====================================================================
do $$
declare
  user_email   text := 'nurse@example.com';   -- ← 對方的 email
  user_name    text := '陳雅婷';               -- ← 顯示名稱
  user_role    public.user_role := 'nurse';   -- ← 'nurse'（護理師）／'family'（家屬）／'admin'（管理者）
  patient_name text := '奶奶';
  uid uuid;
  pid uuid;
begin
  select id into uid from auth.users where lower(email) = lower(user_email);
  if uid is null then raise exception '找不到帳號 %', user_email; end if;
  select id into pid from public.patients where name = patient_name and archived_at is null order by created_at limit 1;
  if pid is null then raise exception '找不到病人 %', patient_name; end if;

  insert into public.profiles (id, display_name, role) values (uid, user_name, user_role)
  on conflict (id) do update set display_name = excluded.display_name, role = excluded.role;
  insert into public.patient_members (patient_id, user_id) values (pid, uid)
  on conflict (patient_id, user_id) do nothing;
  -- 護理師同時放進人員名單（姓名從帳號來，排班選得到）
  if user_role = 'nurse' then
    insert into public.staff_roster (patient_id, profile_id)
    select pid, uid where not exists (
      select 1 from public.staff_roster where patient_id = pid and profile_id = uid and removed_at is null);
  end if;
  raise notice '已將 % 設為 %，並指派給 %', user_name, user_role, patient_name;
end $$;
