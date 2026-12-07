/* 護理師端｜切換時段時把紀錄填回表單
 *
 * loadHourData(h)：點了某個時段後，把那個小時已經存過的內容一格一格填回畫面上的表單，
 * 沒存過的就清空。這支很長，因為 20 個照護項目每個都有自己的欄位。
 */

// 2. 切換小時時，載入當前時段資料
function loadHourData(h) {
  const rec = CareMasterDB.hourlyRecords[h];
  if (!rec) return;

  document.getElementById("topSelectedHourText").innerText = `${h}:00`;
  document.getElementById("formTitleHour").innerText = `${h}:00`;
  
  // 這個小時所屬的「當日紀錄人員時段」與該時段上班護理師（不是班別）
  renderHourSlotLabel(h);

  // 培雅指定提示（僅切換視覺權重與文字，判斷依據仍為 rec.peiyaNotice）
  const noticeBox = document.getElementById("peiyaNoticeBox");
  const noticeText = document.getElementById("peiyaNoticeText");
  const noticeBadge = document.getElementById("peiyaNoticeBadge");
  const noticeAssignedAt = document.getElementById("peiyaNoticeAssignedAt");
  if (rec.peiyaNotice) {
    noticeBox.classList.remove("hidden");
    noticeBox.className = PEIYA_NOTICE_CLASS_ON;
    noticeBadge.classList.remove("hidden");
    noticeAssignedAt.classList.remove("hidden");
    noticeText.className = "text-xs text-walnut-700 font-medium";
    noticeText.innerText = rec.peiyaNotice;
    const at = rec.water.peiyaAssignedAt;
    noticeAssignedAt.innerText = at ? `培雅於 ${at} 指定` : "指定數值保留中";
  } else {
    noticeBox.classList.remove("hidden");
    noticeBox.className = PEIYA_NOTICE_CLASS_OFF;
    noticeBadge.classList.add("hidden");
    noticeAssignedAt.classList.add("hidden");
    noticeText.className = "text-xs text-walnut-400 font-medium";
    noticeText.innerText = "本時段無培雅指定";
  }

  // 水分（固定時段常規量：05/11/14/17/23 = 60 c.c.、09/21 = 250 c.c.；非固定時段顯示「常規未設定」）
  const waterPlanSet = rec.water.plan !== null && rec.water.plan !== undefined && rec.water.plan !== "";
  document.getElementById("waterPlanBadge").innerText = waterPlanSet ? `常規: ${rec.water.plan}cc` : "常規未設定";
  if (rec.water.peiyaAssigned) {
    document.getElementById("waterPeiyaBadge").innerText = `培雅指定: ${rec.water.peiyaAssigned} cc`;
    document.getElementById("waterPeiyaVal").innerHTML = `${rec.water.peiyaAssigned} c.c.` + (rec.water.peiyaAssignedAt ? `<span class="block text-xs font-normal text-peiyaGray mt-0.5">於 ${rec.water.peiyaAssignedAt} 指定</span>` : '');
  } else {
    document.getElementById("waterPeiyaBadge").innerText = "無指定";
    document.getElementById("waterPeiyaVal").innerText = "無指定";
  }
  document.getElementById("inputActualWater").value = rec.water.actual !== null ? rec.water.actual : "";
  document.getElementById("waterExecTime").value = rec.water.execTime || `${h}:08`;
  syncWaterSameAsPlanUI(rec);   // 依已儲存的實際量決定勾選狀態，不覆蓋既有紀錄
  // 未消化：勾選狀態、量與顏色依這個時段的資料還原
  {
    const ud = rec.water.undigested || { checked: false, amount: "", color: "" };
    document.getElementById("chkWaterUndigested").checked = !!ud.checked;
    document.getElementById("inputWaterUndigestedAmt").value = hasVal(ud.amount) ? ud.amount : "";
    document.getElementById("inputWaterUndigestedColor").value = ud.color || "";
    onWaterUndigestedToggle(true);   // 只同步 disabled，不清空剛回填的值
  }
  updateWaterSummary(rec.water);

  // 牛奶（常規內容 DM 40／D+ 150；固定時段 05／11／14／17／23 由 demo-data.js 的 isRegular 判定）
  if (parseFloat(rec.milk.peiyaAssigned) > 0) {
    document.getElementById("milkPlanBadge").innerText = `培雅指定: ${rec.milk.peiyaAssigned} c.c.${rec.milk.peiyaAssignedAt ? `（${rec.milk.peiyaAssignedAt} 指定）` : ""}`;
  } else if (rec.milk.isRegular) {
    document.getElementById("milkPlanBadge").innerText = `常規: DM ${rec.milk.planDM} c.c. + D+ ${rec.milk.planLowRes} c.c.`;
  } else {
    document.getElementById("milkPlanBadge").innerText = `此時段非固定灌食時段（常規內容: DM ${rec.milk.planDM} c.c. + D+ ${rec.milk.planLowRes} c.c.）`;
  }
  // 牛奶實際量：新資料讀 actual，舊資料 fallback 為 actualDM + actualLowRes
  {
    const total = getMilkActualTotal(rec.milk);
    document.getElementById("inputMilkActual").value = total === null ? "" : total;
    const pp = rec.milk.proteinPowder || { checked: false, scoops: null };
    document.getElementById("chkMilkProtein").checked = !!pp.checked;
    document.getElementById("inputMilkScoops").value = hasVal(pp.scoops) ? pp.scoops : "";
    onMilkProteinToggle();
  }
  document.getElementById("milkExecTime").value = rec.milk.execTime || `${h}:15`;
  syncMilkSameAsPlanUI(rec);   // 依已儲存的 actualDM／actualLowRes 決定勾選狀態，不覆蓋既有紀錄
  updateMilkSummary(rec.milk);
  renderMilkPeiyaNote();

  // 藥物清單＋備註
  renderMedsListForHour(h);
  document.getElementById("inputMedsNote").value = (rec.meds && rec.meds.note) || "";

  // 血糖／胰島素
  // 血糖：存檔格式固定是「數值1/數值2」（例如 128/90），這裡拆開回填到兩個純數字輸入框，
  // 中間的「/」是固定顯示的分隔符號，護理師不用自己打
  {
    // 血糖已改為單一數值；舊資料若仍是「128/90」格式，只把第一個值帶入新欄位（不回頭改寫歷史）
    const sugarParts = (rec.glucose.sugar || "").split("/");
    document.getElementById("inputSugar1").value = (sugarParts[0] || "").trim();
  }
  // 胰島素儲存時已經自動補上「U」（例如「2U」），但這裡是數字輸入框，只能放純數字，
  // 所以回填時要把尾巴的 U 去掉，不然瀏覽器的 number input 會直接把值清空、看起來像沒存到
  document.getElementById("inputInsulin").value = (rec.glucose.insulin || "").toString().replace(/U$/i, "");

  // IV（點滴）：PICC 固定 40 ML；其他為自訂名稱＋ML依資料還原選擇，不沿用上一時段
  // IV 公版只剩「其他」：內容取 custom；舊資料只有 type（例如 "PICC 40ML"）時，直接把它顯示在內容欄，
  // 讓舊紀錄看得到也不會被清掉（不預選任何固定選項）
  renderIvPresetOptions(rec.iv.preset || "其他");
  document.getElementById("inputIvCustom").value = hasVal(rec.iv.custom) ? rec.iv.custom : (hasVal(rec.iv.preset) ? "" : (rec.iv.type || ""));
  document.getElementById("inputIvStart").value = rec.iv.startDate || "";
  document.getElementById("inputIvEnd").value = rec.iv.endDate || "";
  document.getElementById("inputIvML").value = rec.iv.ml || "";
  // 培雅指定的 IV 內容（唯讀顯示，與護理師實際紀錄分開）
  const ivPeiyaBox = document.getElementById("ivPeiyaBox");
  if (ivPeiyaBox) {
    const has = hasVal(rec.iv.peiyaAssigned);
    ivPeiyaBox.classList.toggle("hidden", !has);
    if (has) document.getElementById("ivPeiyaVal").textContent =
      `${rec.iv.peiyaAssigned}${rec.iv.peiyaAssignedAt ? `（培雅於 ${rec.iv.peiyaAssignedAt} 指定）` : ''}`;
  }
  // 培雅臨時調整的藥物／INHL（唯讀顯示，不影響常規醫囑）
  const medsPeiyaBox = document.getElementById("medsPeiyaBox");
  if (medsPeiyaBox) {
    const hasM = hasVal(rec.meds.peiyaAssigned);
    medsPeiyaBox.classList.toggle("hidden", !hasM);
    if (hasM) document.getElementById("medsPeiyaVal").textContent =
      `${rec.meds.peiyaAssigned}${rec.meds.peiyaAssignedAt ? `（培雅於 ${rec.meds.peiyaAssignedAt} 指定）` : ''}`;
  }

  // 排尿：尿量＋時間／顏色／沈澱物／其他
  document.getElementById("inputUrineAmt").value = rec.urine.amount || "";
  document.getElementById("inputUrineTime").value = rec.urine.execTime || rec.urine.time || `${h}:00`;
  document.getElementById("selectUrineColor").value = rec.urine.color || "";
  document.getElementById("selectUrineSed").value = rec.urine.sediment || "";
  document.getElementById("inputUrineCustom").value = rec.urine.custom || "";

  // 排便：便量＋時間／性質／排氣量／其他皆依這個時段的既有資料還原
  document.getElementById("inputStoolAmt").value = rec.stool.amount || "";
  document.getElementById("inputStoolTime").value = rec.stool.time || rec.stool.execTime || `${h}:00`;
  document.getElementById("selectStoolNat").value = rec.stool.nature || "";
  document.getElementById("selectStoolGas").value = rec.stool.gas || "";
  document.getElementById("inputStoolCustom").value = rec.stool.custom || "";
  document.getElementById("chkStoolMassage").checked = !!rec.stool.abdominalMassage;
  document.getElementById("chkStoolAnal").checked = !!(rec.stool.anal && rec.stool.anal.checked);
  document.getElementById("inputStoolAnalAmt").value = (rec.stool.anal && rec.stool.anal.amount) || "";
  onStoolAnalToggle(true);

  // 引流（通用引流內容／量，與胃液引流、PTCD 同屬一筆引流紀錄）
  document.getElementById("inputDrainVal").value = rec.drainage.amount || "";
  // 畫面上目前沒有「性狀/顏色」欄位，加存在檢查；不然每次切換時段都會在這裡整個當掉，
  // 導致下面所有欄位（含翻身時間）都跟著沒更新——這是先前發生過的真實 bug，故意保留這行註解提醒
  const drainNatureEl = document.getElementById("inputDrainNature");
  if (drainNatureEl) drainNatureEl.value = rec.drainage.nature || "";
  document.getElementById("inputDrainTime").value = rec.drainage.execTime || rec.drainage.time || `${h}:00`;
  // 胃液引流／PTCD：依資料還原勾選、顏色與量（未勾選的欄位維持停用並清空）
  {
    const g = rec.drainage.gastric || { checked: false, color: "", amount: "" };
    const pt = rec.drainage.ptcd || { checked: false, color: "", amount: "" };
    document.getElementById("chkDrainGastric").checked = !!g.checked;
    document.getElementById("inputDrainGastricColor").value = g.color || "";
    document.getElementById("inputDrainGastricAmt").value = hasVal(g.amount) ? g.amount : "";
    document.getElementById("chkDrainPtcd").checked = !!pt.checked;
    document.getElementById("inputDrainPtcdColor").value = pt.color || "";
    document.getElementById("inputDrainPtcdAmt").value = hasVal(pt.amount) ? pt.amount : "";
    onDrainTypeToggle();
  }

  // 睡眠：起迄時間、狀態複選與「其他」內容
  {
    const sl = rec.sleep || { startTime: "", endTime: "", states: [], other: "" };
    document.getElementById("inputSleepStart").value = sl.startTime || "";
    document.getElementById("inputSleepEnd").value = sl.endTime || "";
    const states = Array.isArray(sl.states) ? sl.states : [];
    document.querySelectorAll('#sleepStatesBox input[type="checkbox"]').forEach(cb => {
      cb.checked = states.includes(cb.value);
    });
    document.getElementById("inputSleepOther").value = sl.other || "";
    onSleepOtherToggle();
  }

  // 症狀：六項固定症狀 + 這個時段專屬的自訂症狀
  restoreSymptomsInputs(rec.symptoms);

  // 翻身：左／右／坐／平，依資料還原被選中的按鈕
  document.getElementById("inputTurnTime").value = rec.turn.execTime || rec.turn.time || `${h}:00`;
  setTurnPos(rec.turn.position || "");

  // 生命徵象
  // BP 存檔格式固定是「收縮壓/舒張壓」（例如 120/80），這裡只是把它拆開回填到兩個純數字輸入框，
  // 護理師不用自己找「/」在哪裡、也不會不小心打錯格式
  {
    const bpParts = (rec.vitals.bp || "").split("/");
    document.getElementById("inputBPSys").value = (bpParts[0] || "").trim();
    document.getElementById("inputBPDia").value = (bpParts[1] || "").trim();
  }
  document.getElementById("inputHR").value = rec.vitals.hr || "";
  document.getElementById("inputBT").value = rec.vitals.bt || "";
  document.getElementById("inputRR").value = rec.vitals.rr || "";
  document.getElementById("inputSPO2").value = rec.vitals.spo2 || "";
  document.getElementById("vitalsExecTime").value = rec.vitals.execTime || `${h}:00`;

  // 身體清潔：7 項複選一律依這個時段已儲存的項目重新勾選
  const cleanItems = (rec.clean && Array.isArray(rec.clean.items)) ? rec.clean.items : [];
  document.querySelectorAll('#cleanCheckboxes input[type="checkbox"]').forEach(cb => {
    cb.checked = cleanItems.includes(cb.value);
  });

  // 傷口：清單一律由 CareMasterDB.wounds 重新渲染（多傷口／癒合／歷史機制不變）
  document.getElementById("woundExecTime").value = rec.wounds.execTime || `${h}:00`;
  renderWoundsList();

  // 精神活動：活動時間點、地點單選、地點對應的活動複選都依這個時段的資料還原
  // 時間點跟其他卡片一樣改成「本時段固定小時，只能調整分鐘」，沒存過就預設 h:00（跟水/牛奶/翻身等一致）
  // 精神活動：優先回填新的起迄時間，舊資料只有 activityTime 時以它作為開始時間
  document.getElementById("inputMentalStart").value = rec.mental.startTime || rec.mental.activityTime || "";
  document.getElementById("inputMentalEnd").value = rec.mental.endTime || "";
  const mentalPlace = rec.mental.place || "客廳";
  document.querySelectorAll('input[name="mPlace"]').forEach(r => { r.checked = (r.value === mentalPlace); });
  renderMentalActivities(mentalPlace, rec.mental.activities || []);

  // 按摩：還原勾選部位（沒有是／否欄位，也沒有排氣量）
  document.querySelectorAll('#bellyPartsBox input[type="checkbox"]').forEach(c => { c.checked = Array.isArray(rec.belly.parts) && rec.belly.parts.includes(c.value); });
  // 處置按摩：部位＋腹部才有的排氣量
  const pm = rec.procMassage || {};
  document.querySelectorAll('#procMassagePartsBox input[type="checkbox"]').forEach(c => { c.checked = Array.isArray(pm.parts) && pm.parts.includes(c.value); });
  document.getElementById("selectProcMassageGas").value = pm.gas || "";
  onProcMassagePartToggle(true);
  // 水腫：先清除上一時段的勾選與程度，再依資料還原被勾選的部位
  restoreEdemaInputs(rec.edema);

  // 胸腔治療：蒸氣／拍背／抽痰勾選與抽痰內容全部依資料還原，不殘留上一時段
  const steamList = (rec.chest && Array.isArray(rec.chest.steam)) ? rec.chest.steam : [];
  document.getElementById("chkChestSteam").checked = steamList.includes("A+E+H/S");
  document.getElementById("chkChestHS").checked = steamList.includes("H/S");
  document.getElementById("chkChestBack").checked = steamList.includes("拍背");
  document.getElementById("chkChestSuction").checked = steamList.includes("抽痰");
  document.getElementById("selectSuctionAmt").value = rec.chest.suctionAmount || "";
  document.getElementById("selectSuctionColor").value = rec.chest.suctionColor || "";
  document.getElementById("selectSuctionDensity").value = rec.chest.suctionDensity || "";
  document.getElementById("inputSuctionNote").value = rec.chest.note || "";

  // 其他備註
  document.getElementById("inputHourNote").value = rec.note || "";

  // 各卡片摘要文字：一律依這個時段的資料重建，避免顯示上一個時段的儲存結果
  renderItemSummaries(rec);

  // 依這個時段重新判斷要顯示哪些照護項目（每次切換小時都會重算）
  renderHourCareItems(h);

  // 切換時段後重新顯示各卡片的儲存狀態（純 UI；上一時段的「尚未儲存」不會被保存）
  renderAllItemSaveStatus();

  // 執行時間選擇器：小時固定為這個時段（純畫面同步，不更動任何紀錄資料）
  syncExecTimePickers(h);

  lucide.createIcons();
}

// 培雅在後台寫的牛奶備註，顯示在牛奶卡片標題下
function renderMilkPeiyaNote() {
  const el = document.getElementById("milkPeiyaNote");
  if (!el) return;
  const note = String(CareMasterDB.milkNote || "").trim();
  el.textContent = note ? `培雅備註：${note}` : "";
  el.classList.toggle("hidden", !note);
}
