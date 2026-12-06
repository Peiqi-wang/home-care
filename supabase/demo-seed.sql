-- =====================================================================
-- 安心居家照護 — 示範資料（跟目前網站上的假資料相同：奶奶、VIP-01）
--
-- 執行前：
--   1. 先執行 schema.sql
--   2. 到 Authentication → Users → Add user 建立你自己的帳號（勾 Auto Confirm User）
--   3. 把下面 admin_email 改成那個 email，再整份執行
--
-- 這份會把該帳號設成 admin（管理者），並建立病人「奶奶」與 7 天的示範紀錄
-- 重複執行會再建立一位新的「奶奶」，要重來請先執行 tools/reset-demo.sql
-- =====================================================================
do $$
declare
  admin_email text := 'CHANGE_ME@example.com';   -- ← 改成你的 email
  admin_id    uuid;
  pid         uuid;
  d           date;
  h           int;
  i           int := 0;
  tz          text := 'Asia/Taipei';
begin
  select id into admin_id from auth.users where lower(email) = lower(admin_email);
  if admin_id is null then
    raise exception '找不到帳號 %，請先在 Authentication → Users 建立，並把 admin_email 改成正確的 email', admin_email;
  end if;

  insert into public.profiles (id, display_name, role, title)
  values (admin_id, '培雅', 'admin', '護理主管')
  on conflict (id) do update set role = 'admin', display_name = '培雅', title = '護理主管';

  -- ---------- 病人 ----------
  insert into public.patients (name, bed_no, gender, care_level, diagnoses, allergies, advance_directive, care_preferences)
  values ('奶奶', 'VIP-01', 'F', '居家全日照護',
          array['高血壓', '第二型糖尿病', '薦椎壓傷'],
          array[]::text[],
          '{"signed": true, "signed_on": "2023-08-15", "agent": "兒子", "note": "預立醫療決定書已簽署"}',
          array['希望以舒適照護為優先', '不希望長期插管或侵入性治療', '希望家人共同參與決策',
                '偏好居家照顧與熟悉環境', '重視清醒與生活品質'])
  returning id into pid;

  insert into public.patient_members (patient_id, user_id, relation) values (pid, admin_id, '護理主管');

  -- ---------- 後台設定（原本存在瀏覽器 localStorage 的 CareShared） ----------
  insert into public.patient_config (patient_id, config) values (pid, jsonb_build_object(
    'ivPresetOptions', jsonb_build_array('白蛋白', '抗生素'),
    'extraSymptomOptions', '[]'::jsonb,
    'itemCategoryOverrides', '{}'::jsonb));

  -- ---------- 照護指引 ----------
  insert into public.care_guides (patient_id, content, sort_order, created_by) values
    (pid, '輪椅坐墊擦拭與消毒', 1, admin_id),
    (pid, '製氧機濾網清潔', 2, admin_id),
    (pid, '奶奶臥室紫外線燈照射消毒 30 分鐘', 3, admin_id);

  -- ---------- 藥物醫囑 ----------
  insert into public.medication_orders (patient_id, name, dose, route, frequency, scheduled_hours, category, created_by) values
    (pid, 'Tramadol', '1/2#', 'PO', 'Q6h',  '{5,11,17,23}', '止痛', admin_id),
    (pid, 'Transamin', '1#', 'PO', 'QID',  '{5,11,17,23}', null, admin_id),
    (pid, 'Forlax', '1pk', 'PO', 'QD',     '{9}', '腸胃藥物', admin_id),
    (pid, 'Mgo', '2#', 'PO', 'TID',        '{5,11,17}', '腸胃藥物', admin_id),
    (pid, 'Morpride', '1#', 'PO', 'TID',   '{5,17,23}', '腸胃藥物', admin_id),
    (pid, 'Kascoal', '1#', 'PO', 'TID',    '{5,17,23}', '腸胃藥物', admin_id),
    (pid, 'Norvasc', '1#', 'PO', 'QD',     '{11}', '降血壓', admin_id),
    (pid, 'Diovan', '1#', 'PO', 'Q12h',    '{11,23}', '降血壓', admin_id),
    (pid, 'Actein', '1#', 'PO', 'QD',      '{11}', null, admin_id),
    (pid, '益生菌', '1pk', 'PO', 'Q12h',   '{11,23}', '腸胃藥物', admin_id),
    (pid, 'Trajenta', '1#', 'PO', 'QDAC',  '{5}', '降血糖', admin_id);
  insert into public.medication_orders (patient_id, name, dose, route, frequency, category, is_fever_med, is_prn, created_by)
  values (pid, 'Panadol', '500 mg', 'PO', 'PRN BT>38', '退燒藥', true, true, admin_id);

  -- ---------- 管路 ----------
  insert into public.tubes (patient_id, kind, inserted_on, change_interval_days, created_by) values
    (pid, '尿管',   current_date - 8,  7,  admin_id),
    (pid, '鼻胃管', current_date - 20, 30, admin_id),
    (pid, 'PICC',   current_date - 40, 90, admin_id);

  -- ---------- 傷口 ----------
  insert into public.wounds (patient_id, site, kind, stage, first_noted, created_by) values
    (pid, '薦椎處', '壓傷', '第 2 級', current_date - 30, admin_id),
    (pid, '左足跟', '壓傷', '第 1 級', current_date - 30, admin_id);

  -- ---------- 7 天的生命徵象與 I/O（數值與網站上的假資料相近） ----------
  for d in select generate_series(current_date - 6, current_date, interval '1 day')::date loop
    i := i + 1;
    foreach h in array array[6, 12, 18, 22] loop
      insert into public.vitals (patient_id, measured_at, bt, hr, rr, spo2, sbp, dbp, glucose, insulin_units, consciousness, on_oxygen, recorded_by)
      values (pid, (d + make_time(h, 0, 0)) at time zone tz,
              36.0 + ((i * 7 + h) % 6) / 10.0,
              68 + (i * 3 + h) % 10,
              18 + (i + h) % 4,
              96 + (i + h) % 4,
              100 + (i * 5 + h) % 15,
              80 + (i * 3 + h) % 12,
              case when h in (6, 18) then 120 + (i * 11 + h) % 40 end,
              case when h = 6 and i % 2 = 0 then 2 end,
              'A', false, admin_id);
    end loop;

    insert into public.intake_output (patient_id, occurred_at, kind, amount_ml, recorded_by) values
      (pid, (d + time '08:00') at time zone tz, 'water', 300 + (i * 37) % 100, admin_id),
      (pid, (d + time '12:00') at time zone tz, 'milk',  250, admin_id),
      (pid, (d + time '16:00') at time zone tz, 'water', 250 + (i * 23) % 80, admin_id),
      (pid, (d + time '20:00') at time zone tz, 'milk',  250, admin_id),
      (pid, (d + time '10:00') at time zone tz, 'ivf',   100 + (i % 3) * 50, admin_id),
      (pid, (d + time '07:00') at time zone tz, 'urine', 450 + (i * 41) % 150, admin_id),
      (pid, (d + time '15:00') at time zone tz, 'urine', 400 + (i * 29) % 120, admin_id),
      (pid, (d + time '23:00') at time zone tz, 'urine', 300 + (i * 17) % 100, admin_id);
    if i % 2 = 1 then
      insert into public.intake_output (patient_id, occurred_at, kind, amount_ml, detail, recorded_by)
      values (pid, (d + time '09:30') at time zone tz, 'stool', 150, '{"性狀": "軟便"}', admin_id);
    end if;

    -- 照護項目示範：翻身每 2 小時
    insert into public.care_records (patient_id, item_key, performed_at, data, recorded_by)
    select pid, 'turn', (d + make_time(hh, 0, 0)) at time zone tz,
           jsonb_build_object('position', (array['左側臥', '平躺', '右側臥'])[1 + (hh / 2) % 3]), admin_id
    from generate_series(0, 22, 2) hh;
  end loop;

  -- 某天發燒並給退燒藥（圖表星星標記示範）
  update public.vitals set bt = 38.4
  where patient_id = pid and measured_at = ((current_date - 3) + time '18:00') at time zone tz;
  insert into public.medication_administrations (patient_id, order_id, med_name, given_at, dose, route, recorded_by)
  select pid, id, name, ((current_date - 3) + time '18:15') at time zone tz, dose, route, admin_id
  from public.medication_orders where patient_id = pid and is_fever_med limit 1;

  -- ---------- 交班、任務、通知 ----------
  insert into public.handover_notes (patient_id, shift_label, special_note, ai_summary, written_by) values
    (pid, '08-20 白班', '下午 15:00 預計安排下床坐輪椅 30 分鐘，請接班同仁留意抽血 CBC 檢驗值與補水',
     '上午已完成洗頭與薦椎傷口換藥，奶奶精神狀況良好；薦椎處、左足跟兩處傷口持續追蹤中。', admin_id);

  insert into public.tasks (patient_id, title, detail, due_at, created_by) values
    (pid, '協助抽血檢查 CBC/DC', '檢體請放置冰箱 2 號保鮮盒', (current_date + time '14:00') at time zone tz, admin_id),
    (pid, '加強左腳水腫按摩與抬高', '順時鐘由下往上塗乳液', (current_date + time '16:00') at time zone tz, admin_id);

  insert into public.notifications (patient_id, level, title, body, source) values
    (pid, 'important', '固定處置即將到期：尿管', '已逾期 1 天需更換（週期 每 1 週）', 'tube_due');

  raise notice '完成：病人 id = %', pid;
end $$;
