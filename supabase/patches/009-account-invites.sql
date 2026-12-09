-- =====================================================================
-- 009：培雅在網站上開帳號（護理師／家屬），不用再進 Supabase
--
-- 流程：
--   1. 培雅在培雅頁「設定 → 帳號管理」填姓名、Email、身分 → 建立一筆邀請
--      （護理師會馬上出現在排班的人員名單，可以先排班）
--   2. 對方打開網站「帳號登入 → 第一次使用？設定密碼」，用同一個 Email 設密碼
--   3. Email 驗證完成的那一刻，自動變成護理師／家屬，並可以看這位病人
--
-- 要在 008 之後跑；可以重複跑。
-- =====================================================================
begin;

-- 邀請：還沒用掉的（claimed_at 為空）同一位病人同一個 Email 只能有一筆
create table if not exists public.account_invites (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.patients(id) on delete cascade,
  email         text not null,
  display_name  text not null,
  role          public.user_role not null,
  roster_id     uuid references public.staff_roster(id) on delete set null,   -- 護理師對應的人員名單那一列
  claimed_by    uuid references public.profiles(id) on delete set null,
  claimed_at    timestamptz,
  created_by    uuid default auth.uid() references public.profiles(id),
  created_at    timestamptz not null default now()
);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'account_invites_role_check') then
    alter table public.account_invites add constraint account_invites_role_check check (role in ('nurse', 'family'));
  end if;
end $$;
create unique index if not exists account_invites_open_uq on public.account_invites(patient_id, lower(email))
  where claimed_at is null;
create index if not exists account_invites_email_idx on public.account_invites(lower(email)) where claimed_at is null;

alter table public.account_invites enable row level security;
drop policy if exists account_invites_admin on public.account_invites;
create policy account_invites_admin on public.account_invites for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.account_invites to authenticated;

-- 把某個 Email 的邀請兌現給這個帳號：設定身分、指派病人、護理師接上人員名單
create or replace function public.claim_account_invites(uid uuid, mail text) returns void
language plpgsql security definer set search_path = public as $$
declare inv record;
begin
  if uid is null or mail is null then return; end if;
  for inv in select * from public.account_invites
             where lower(email) = lower(btrim(mail)) and claimed_at is null order by created_at loop
    insert into public.profiles (id, display_name, role) values (uid, inv.display_name, inv.role)
    on conflict (id) do update set
      display_name = case when public.profiles.role = 'pending' then excluded.display_name else public.profiles.display_name end,
      role         = case when public.profiles.role = 'pending' then excluded.role else public.profiles.role end;
    insert into public.patient_members (patient_id, user_id) values (inv.patient_id, uid)
    on conflict (patient_id, user_id) do nothing;
    if inv.role = 'nurse' and not exists (select 1 from public.staff_roster
        where patient_id = inv.patient_id and profile_id = uid and removed_at is null) then
      if inv.roster_id is not null and exists (select 1 from public.staff_roster
          where id = inv.roster_id and profile_id is null and removed_at is null) then
        update public.staff_roster set profile_id = uid, name = null where id = inv.roster_id;
      else
        insert into public.staff_roster (patient_id, profile_id, role) values (inv.patient_id, uid, 'nurse');
      end if;
    end if;
    update public.account_invites set claimed_by = uid, claimed_at = now() where id = inv.id;
  end loop;
end $$;
revoke execute on function public.claim_account_invites(uuid, text) from public, anon, authenticated;

-- 新帳號建立時建 profile；Email 已驗證（或專案不需要驗證）就直接兌現邀請
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  if new.email_confirmed_at is not null then
    perform public.claim_account_invites(new.id, new.email);
  end if;
  return new;
end $$;

-- 點了驗證信之後才兌現（避免別人搶先用這個 Email 註冊）
create or replace function public.handle_user_confirmed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    perform public.claim_account_invites(new.id, new.email);
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users
  for each row execute function public.handle_user_confirmed();

-- 培雅建立邀請；Email 已經有驗證過的帳號就直接開通
create or replace function public.create_account_invite(pid uuid, mail text, nm text, r public.user_role)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  inv_id uuid;
  rid uuid;
  u record;
begin
  if not public.is_admin() then raise exception '只有管理者可以新增帳號'; end if;
  mail := lower(btrim(coalesce(mail, '')));
  nm := btrim(coalesce(nm, ''));
  if mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Email 格式不對'; end if;
  if nm = '' then raise exception '請填姓名'; end if;
  if r not in ('nurse', 'family') then raise exception '身分只能是護理師或家屬'; end if;
  if exists (select 1 from public.account_invites where patient_id = pid and lower(email) = mail and claimed_at is null) then
    raise exception '這個 Email 已經邀請過了，等對方設定密碼即可';
  end if;
  select id, email_confirmed_at into u from auth.users where lower(email) = mail;
  if u.id is not null and exists (select 1 from public.patient_members where patient_id = pid and user_id = u.id) then
    raise exception '這個 Email 已經有帳號了';
  end if;
  -- 護理師先放進人員名單（同名而且還沒接帳號的那一列就沿用），之後開通時接上帳號
  if r = 'nurse' then
    select id into rid from public.staff_roster
     where patient_id = pid and removed_at is null and profile_id is null and lower(btrim(name)) = lower(nm)
     limit 1;
    if rid is null then
      insert into public.staff_roster (patient_id, name, role) values (pid, nm, 'nurse') returning id into rid;
    end if;
  end if;
  insert into public.account_invites (patient_id, email, display_name, role, roster_id)
  values (pid, mail, nm, r, rid) returning id into inv_id;
  if u.id is not null and u.email_confirmed_at is not null then
    perform public.claim_account_invites(u.id, mail);
  end if;
  return inv_id;
end $$;

-- 帳號管理列表：這位病人的所有帳號（含 Email）＋還沒設定密碼的邀請
create or replace function public.patient_accounts(pid uuid)
returns table (user_id uuid, invite_id uuid, display_name text, email text, role public.user_role, status text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '只有管理者可以查看帳號'; end if;
  return query
    select p.id, null::uuid, p.display_name, u.email::text, p.role,
           case when p.role = 'nurse' and public.staff_disabled(p.id) then 'disabled' else 'active' end,
           m.created_at
      from public.patient_members m
      join public.profiles p on p.id = m.user_id
      left join auth.users u on u.id = p.id
     where m.patient_id = pid
    union all
    select null::uuid, i.id, i.display_name, i.email, i.role, 'invited', i.created_at
      from public.account_invites i
     where i.patient_id = pid and i.claimed_at is null
    order by 7;
end $$;

-- 移除家屬帳號（不能再看這位病人）；護理師請用排班的「離職」
create or replace function public.remove_family_account(pid uuid, uid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '只有管理者可以移除帳號'; end if;
  if (select role from public.profiles where id = uid) <> 'family' then
    raise exception '只有家屬帳號可以在這裡移除；護理師請到排班的人員名單設成離職';
  end if;
  delete from public.patient_members where patient_id = pid and user_id = uid;
end $$;

revoke execute on function public.create_account_invite(uuid, text, text, public.user_role) from public, anon;
revoke execute on function public.patient_accounts(uuid) from public, anon;
revoke execute on function public.remove_family_account(uuid, uuid) from public, anon;
grant execute on function public.create_account_invite(uuid, text, text, public.user_role) to authenticated;
grant execute on function public.patient_accounts(uuid) to authenticated;
grant execute on function public.remove_family_account(uuid, uuid) to authenticated;

commit;
