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

  insert into public.profiles (id, display_name, role)
  values (admin_id, '培雅', 'admin')
  on conflict (id) do update set role = 'admin', display_name = '培雅';

  -- ---------- 病人 ----------
  insert into public.patients (name, bed_no, care_level, next_visit_at, ad_signed, ad_signed_on, care_preferences)
  values ('奶奶', 'VIP-01', '居家全日照護',
          ((now() at time zone tz)::date + 8 + time '14:00') at time zone tz,
          true, date '2023-08-15',
          array['希望以舒適照護為優先', '不希望長期插管或侵入性治療', '希望家人共同參與決策', '偏好居家照顧與熟悉環境', '重視清醒與生活品質'])
  returning id into pid;

  insert into public.patient_members (patient_id, user_id) values (pid, admin_id);

  -- ---------- 後台設定（原本存在瀏覽器 localStorage 的 CareShared） ----------
  insert into public.patient_config (patient_id, config) values (pid, jsonb_build_object(
    'ivPresetOptions', jsonb_build_array('白蛋白', '抗生素'),
    'extraSymptomOptions', '[]'::jsonb,
    'itemCategoryOverrides', '{}'::jsonb));

  -- ---------- 家屬回憶、照護決策 ----------
  insert into public.family_memories (patient_id, relation, body, written_by) values
    (pid, '兒子', '媽媽以前很怕侵入性治療。', admin_id),
    (pid, '女兒', '她常說希望最後能在家，不要在醫院插管。', admin_id),
    (pid, '配偶', '她重視尊嚴，不希望成為別人的負擔。', admin_id);
  insert into public.care_decisions (patient_id, decided_at, topic, result, basis, created_by) values
    (pid, ((now() at time zone tz)::date - 1 + time '10:30') at time zone tz, '是否啟動住院治療',
     '以舒適照護為優先，目前先以居家觀察與抗生素治療。', '病人意願、醫師建議、家屬共識', admin_id);

  -- ---------- 照護指引 ----------
  insert into public.care_guides (patient_id, content, sort_order, created_by) values
    (pid, '輪椅坐墊擦拭與消毒', 1, admin_id),
    (pid, '製氧機濾網清潔', 2, admin_id),
    (pid, '奶奶臥室紫外線燈照射消毒 30 分鐘', 3, admin_id);

  -- ---------- 藥物醫囑 ----------
  -- 預設 12 項常規藥物；給藥時間（整點、星期）由培雅在網站「後台設定」指定
  insert into public.medication_orders (patient_id, name, dose, frequency, created_by) values
    (pid, 'Tramadol', '1/2#', 'Q6h', admin_id),
    (pid, 'Transamin', '1#', 'Qid', admin_id),
    (pid, 'Forlax', '1pk', 'QD', admin_id),
    (pid, 'Mgo', '2#', 'Tid', admin_id),
    (pid, 'Morpride', '1#', 'Tid', admin_id),
    (pid, 'Kascoal', '1#', 'Tid', admin_id),
    (pid, 'Norvasc', '1#', 'QD', admin_id),
    (pid, 'Diovan', '1#', 'Q12h', admin_id),
    (pid, 'Actein', '1#', 'QD', admin_id),
    (pid, '益生菌', '1pk', 'Q12h', admin_id),
    (pid, 'Trajenta', '1#', 'QDAC', admin_id),
    (pid, 'Iron', '1bot', 'Q2.4.6W (每週二/四/六 21點)', admin_id);

  -- ---------- 管路 ----------
  insert into public.tubes (patient_id, kind, inserted_on, change_interval_days, created_by) values
    (pid, '尿管',   current_date - 8,  7,  admin_id),
    (pid, '鼻胃管', current_date - 20, 30, admin_id),
    (pid, 'PICC',   current_date - 40, 90, admin_id);

  -- ---------- 傷口 ----------
  insert into public.wounds (patient_id, site, first_noted, created_by) values
    (pid, '薦椎處', current_date - 30, admin_id),
    (pid, '左足跟', current_date - 30, admin_id);

  -- ---------- 7 天的生命徵象與 I/O（數值與網站上的假資料相近） ----------
  for d in select generate_series(current_date - 6, current_date, interval '1 day')::date loop
    i := i + 1;
    foreach h in array array[6, 12, 18, 22] loop
      insert into public.vitals (patient_id, measured_at, bt, hr, rr, spo2, sbp, dbp, glucose, insulin_units, recorded_by)
      values (pid, (d + make_time(h, 0, 0)) at time zone tz,
              36.0 + ((i * 7 + h) % 6) / 10.0,
              68 + (i * 3 + h) % 10,
              18 + (i + h) % 4,
              96 + (i + h) % 4,
              100 + (i * 5 + h) % 15,
              80 + (i * 3 + h) % 12,
              case when h in (6, 18) then 120 + (i * 11 + h) % 40 end,
              case when h = 6 and i % 2 = 0 then 2 end,
              admin_id);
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

  -- 某天發燒（圖表示範）
  update public.vitals set bt = 38.4
  where patient_id = pid and measured_at = ((current_date - 3) + time '18:00') at time zone tz;

  -- ---------- 交班、任務 ----------
  insert into public.handover_notes (patient_id, shift_label, note_date, special_note, written_by) values
    (pid, '08-20', current_date, '下午 15:00 預計安排下床坐輪椅 30 分鐘，請接班同仁留意抽血 CBC 檢驗值與補水', admin_id);

  insert into public.tasks (patient_id, title, detail, due_at, created_by) values
    (pid, '協助抽血檢查 CBC/DC', '檢體請放置冰箱 2 號保鮮盒', (current_date + time '14:00') at time zone tz, admin_id),
    (pid, '加強左腳水腫按摩與抬高', '順時鐘由下往上塗乳液', (current_date + time '16:00') at time zone tz, admin_id);


  raise notice '完成：病人 id = %', pid;
end $$;
