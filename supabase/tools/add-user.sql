-- =====================================================================
-- 新增護理師／家屬，並指派給病人
-- 1. Authentication → Users → Add user 先建立帳號（勾 Auto Confirm User）
-- 2. 改下面四個值，整份執行
-- =====================================================================
do $$
declare
  user_email   text := 'nurse@example.com';   -- ← 對方的 email
  user_name    text := '陳雅婷';               -- ← 顯示名稱
  user_role    public.user_role := 'nurse';   -- ← 'nurse'（護理師）／'family'（家屬）／'admin'（管理者）
  relation     text := '護理師';               -- ← 例：護理師、兒子、女兒
  patient_name text := '奶奶';
  uid uuid;
  pid uuid;
begin
  select id into uid from auth.users where lower(email) = lower(user_email);
  if uid is null then raise exception '找不到帳號 %', user_email; end if;
  select id into pid from public.patients where name = patient_name and archived_at is null order by created_at limit 1;
  if pid is null then raise exception '找不到病人 %', patient_name; end if;

  insert into public.profiles (id, display_name, role, title) values (uid, user_name, user_role, relation)
  on conflict (id) do update set display_name = excluded.display_name, role = excluded.role, title = excluded.title;
  insert into public.patient_members (patient_id, user_id, relation) values (pid, uid, relation)
  on conflict (patient_id, user_id) do update set relation = excluded.relation;
  raise notice '已將 % 設為 %，並指派給 %', user_name, user_role, patient_name;
end $$;
