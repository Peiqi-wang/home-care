-- =====================================================================
-- 019 補登以前的資料不發手機通知
--   照護登錄可以選以前的日期補登。補登的生命徵象如果有異常，
--   不要再發「生命徵象異常」通知給培雅（量測時間超過 6 小時前就不通知）。
--   要在 007 之後跑；新建的不用跑（schema.sql 已包含）；可以重跑
-- =====================================================================
create or replace function public.push_on_vitals() returns trigger
language plpgsql security definer set search_path = public as $$
declare v record; msgs text[] := '{}'; hh text;
begin
  if new.voided_at is not null or new.item_key not in ('vitals', 'sugar') then return null; end if;
  -- 補登以前的資料（量測時間超過 6 小時前）不通知
  if new.performed_at < now() - interval '6 hours' then return null; end if;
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
